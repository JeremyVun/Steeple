using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Steeple.Integration.Tests.Fixtures;
using SocketHost = Steeple.Integration.Tests.Proxies.NotificationStreamHttpTests.SocketHost;

namespace Steeple.Integration.Tests.Proxies;

/// <summary>
/// Adversarial probes of the job board over real HTTP and a real Postgres (review of 21 November
/// 2026). Each test states a promise the product makes and fails while the product breaks it.
/// </summary>
[Collection(PostgresCollection.Name)]
public sealed class JobBoardProbeAccountTests(PostgresDatabaseFixture database) : IAsyncLifetime
{
    private static readonly byte[] Pdf = Encoding.ASCII.GetBytes(
        "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n"
        + "trailer\n<< /Root 1 0 R >>\n%%EOF\n");

    private readonly string _documentRoot = Directory.CreateTempSubdirectory("steeple-probe-resumes-").FullName;
    private readonly List<User> _accounts = [];

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        var ids = _accounts.Select(account => account.Id).ToList();
        await using var db = CreateContext();
        await db.JobApplications
            .Where(application => ids.Contains(application.ApplicantUserId) || ids.Contains(application.Job!.Organization!.OwnerUserId))
            .ExecuteDeleteAsync();
        var work = await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationReceived).ToListAsync();
        db.NotificationOutbox.RemoveRange(work.Where(row => _accounts.Any(account =>
            row.PayloadJson.Contains(account.Id.ToString()) || row.PayloadJson.Contains(account.DisplayName))));
        await db.SaveChangesAsync();
        await db.Users.Where(user => ids.Contains(user.Id)).ExecuteDeleteAsync();
        Directory.Delete(_documentRoot, recursive: true);
    }

    // privacy.html: "Roles you posted are closed" when the account is deleted.
    [Fact]
    public async Task DeletedAccount_CannotPutItsRoleBackOnTheBoard_WithAnAccessTokenIssuedBeforeDeletion()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var token = host.Token(userId: owner.Id);
        var job = await NewJobAsync(owner);
        using var deleted = await host.Send(HttpMethod.Delete, "/api/v1/me", token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);

        using var reopened = await host.Send(HttpMethod.Post, $"/api/v1/jobs/{job.Id}/reopen", token);
        using var listed = await host.Send(HttpMethod.Get, $"/api/v1/jobs/{job.Slug}");

        Assert.NotEqual(HttpStatusCode.OK, reopened.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, listed.StatusCode);
        await using var db = CreateContext();
        Assert.Equal(JobStatus.Closed, (await db.Jobs.SingleAsync(role => role.Id == job.Id)).Status);
    }

    // The same promise: a deleted account changes nothing about a role afterwards.
    [Fact]
    public async Task DeletedAccount_CannotEditItsRole_WithAnAccessTokenIssuedBeforeDeletion()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var token = host.Token(userId: owner.Id);
        var job = await NewJobAsync(owner);
        using var deleted = await host.Send(HttpMethod.Delete, "/api/v1/me", token);

        using var edited = await host.Send(HttpMethod.Patch, $"/api/v1/jobs/{job.Id}", token, new { title = "Edited after deletion" });

        Assert.NotEqual(HttpStatusCode.OK, edited.StatusCode);
        await using var db = CreateContext();
        Assert.Equal("Organist", (await db.Jobs.SingleAsync(role => role.Id == job.Id)).Title);
    }

    // jobs.md: every field problem is a 4xx with a sentence; no text a person can type is a server error.
    [Theory]
    [InlineData("title")]
    [InlineData("summary")]
    [InlineData("extra")]
    public async Task ARoleCarryingANulCharacter_IsNotAServerError(string field)
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var body = new Dictionary<string, object?>
        {
            ["title"] = field == "title" ? "Organ\u0000ist" : "Organist",
            ["organization"] = new { name = $"Probe Chapel {Guid.NewGuid():N}"[..24], kind = "church" },
            ["roleType"] = "worship", ["employment"] = "partTime", ["isRemote"] = true,
            ["summary"] = field == "summary" ? "Play\u0000 for services." : "Play for services.",
            ["extra"] = new Dictionary<string, string> { ["relocation"] = field == "extra" ? "No\u0000ne." : "None." },
            ["statementVersion"] = JobStatement.CurrentVersion,
        };

        using var response = await host.Send(HttpMethod.Post, "/api/v1/jobs", host.Token(userId: owner.Id), body);

        Assert.True((int)response.StatusCode < 500, $"POST /jobs answered {(int)response.StatusCode} for a NUL in {field}");
    }

    // The same rule for an application's note.
    [Fact]
    public async Task AnApplicationWhoseNoteCarriesANulCharacter_IsNotAServerError_AndLeavesNoFile()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var job = await NewJobAsync(owner);

        using var response = await host.Send(HttpMethod.Post, $"/api/v1/jobs/{job.Slug}/applications",
            host.Token(userId: seeker.Id), Form(note: "I would\u0000 like to apply."));

        Assert.True((int)response.StatusCode < 500, $"applying answered {(int)response.StatusCode} for a NUL in the note");
        if (response.StatusCode != HttpStatusCode.Created)
        {
            Assert.Empty(Directory.EnumerateFiles(_documentRoot, "*", SearchOption.AllDirectories));
        }
    }

    // jobs.md, pay: "min (above zero)". A figure that rounds to zero is stored as 0.00 and then every later edit is refused.
    [Fact]
    public async Task PayThatRoundsToZero_IsRefused_OrTheRoleCanStillBeEdited()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var token = host.Token(userId: owner.Id);
        var body = new
        {
            title = "Organist", organization = new { name = $"Probe Chapel {Guid.NewGuid():N}"[..24], kind = "church" },
            roleType = "worship", employment = "partTime", isRemote = true, summary = "Play for services.",
            pay = new { min = 0.004m, period = "hour" }, statementVersion = JobStatement.CurrentVersion,
        };

        using var posted = await host.Send(HttpMethod.Post, "/api/v1/jobs", token, body);

        if (posted.StatusCode == HttpStatusCode.UnprocessableEntity)
        {
            return;
        }

        Assert.Equal(HttpStatusCode.Created, posted.StatusCode);
        using var role = JsonDocument.Parse(await posted.Content.ReadAsStringAsync());
        Assert.True(role.RootElement.GetProperty("pay").GetProperty("min").GetDecimal() > 0, "pay.min was stored as zero");
        using var edited = await host.Send(
            HttpMethod.Patch, $"/api/v1/jobs/{role.RootElement.GetProperty("id").GetGuid()}", token, new { hoursNote = "Sundays." });
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
    }

    // Design §14a. privacy.html: deleting your account "deletes the applications you sent"; the
    // employer's inbox row and the queued email still name the applicant afterwards.
    [Fact]
    public async Task ApplicantsName_DoesNotStayInTheEmployersInbox_AfterTheApplicantDeletesTheAccount()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync($"Ruth Probe {Guid.NewGuid():N}"[..28]);
        var job = await NewJobAsync(owner);
        using var applied = await host.Send(
            HttpMethod.Post, $"/api/v1/jobs/{job.Slug}/applications", host.Token(userId: seeker.Id), Form());
        Assert.Equal(HttpStatusCode.Created, applied.StatusCode);

        using var deleted = await host.Send(HttpMethod.Delete, "/api/v1/me", host.Token(userId: seeker.Id));

        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        await using var db = CreateContext();
        var inbox = await db.Notifications.Where(row => row.UserId == owner.Id).Select(row => row.PayloadJson).ToListAsync();
        Assert.DoesNotContain(inbox, payload => payload.Contains(seeker.DisplayName));
        var queued = await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationReceived)
            .Select(row => row.PayloadJson).ToListAsync();
        Assert.DoesNotContain(queued, payload => payload.Contains(seeker.DisplayName));
    }

    private static MultipartFormDataContent Form(string note = "I would like to apply.")
    {
        var form = new MultipartFormDataContent
        {
            { new StringContent(note), "note" },
            { new StringContent("seeker@example.org"), "replyEmail" },
        };
        var resume = new ByteArrayContent(Pdf);
        resume.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
        form.Add(resume, "resume", "cv.pdf");
        return form;
    }

    private Task<SocketHost> StartHostAsync() =>
        SocketHost.Start(database.ConnectionString, settings: new Dictionary<string, string?>
        {
            ["Jobs:PrivateDocumentRoot"] = _documentRoot,
        });

    private async Task<Job> NewJobAsync(User owner)
    {
        var now = DateTimeOffset.UtcNow;
        await using var db = CreateContext();
        var organization = new JobOrganization
        {
            Id = Guid.NewGuid(), OwnerUserId = owner.Id, Name = $"Probe Chapel {Guid.NewGuid():N}"[..24],
            Kind = JobEmployerKind.Church, StatementVersion = JobStatement.CurrentVersion, AffirmedAtUtc = now,
            AffirmedByUserId = owner.Id, CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        db.JobOrganizations.Add(organization);
        var id = Guid.NewGuid();
        var job = new Job
        {
            Id = id, OrganizationId = organization.Id, Slug = JobSlug.For("Organist", organization.Name, id),
            Title = "Organist", RoleType = JobRoleType.Worship, Employment = JobEmployment.PartTime, IsRemote = true,
            Summary = "Play for Sunday services.", Status = JobStatus.Open, PublishedAtUtc = now,
            ExpiresAtUtc = now + JobListingRule.OpenFor, CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        db.Jobs.Add(job);
        await db.SaveChangesAsync();
        return job;
    }

    private async Task<User> NewAccountAsync(string displayName = "Probe Person")
    {
        var account = new User
        {
            Id = Guid.NewGuid(), DisplayName = displayName, Email = $"{Guid.NewGuid():N}@example.com",
            CreatedAtUtc = DateTimeOffset.UtcNow,
        };
        await using var db = CreateContext();
        db.Users.Add(account);
        db.UserAgreements.AddRange(new[] { AgreementDocType.Tos, AgreementDocType.Privacy }.Select(document =>
            new UserAgreement
            {
                Id = Guid.NewGuid(), UserId = account.Id, DocType = document, Version = CurrentAgreements.Version,
                AcceptedAtUtc = DateTimeOffset.UtcNow,
            }));
        await db.SaveChangesAsync();
        _accounts.Add(account);
        return account;
    }

    private SteepleDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<SteepleDbContext>().UseNpgsql(database.ConnectionString).Options);
}
