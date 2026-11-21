using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Steeple.Api.Contracts.Jobs;
using Steeple.Integration.Tests.Fixtures;
using SocketHost = Steeple.Integration.Tests.Proxies.NotificationStreamHttpTests.SocketHost;

namespace Steeple.Integration.Tests.Proxies;

/// <summary>
/// Applying against a real Postgres and real files on disk: what only they can settle (one
/// application per person per role, the application committing with its notification, the
/// retention sweep and account deletion removing rows and files together) and the routes over
/// real HTTP. Every account and role a test makes is its own and is removed afterwards.
/// </summary>
[Collection(PostgresCollection.Name)]
public sealed class JobApplicationIntegrationTests(PostgresDatabaseFixture database) : IAsyncLifetime
{
    // The retention tests elsewhere run their sweeps at this instant too, so nothing here is swept by them.
    private static readonly DateTimeOffset RetentionNow = new(2000, 1, 1, 0, 0, 0, TimeSpan.Zero);

    private static readonly byte[] Pdf = Encoding.ASCII.GetBytes(
        "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n"
        + "trailer\n<< /Root 1 0 R >>\n%%EOF\n");

    private readonly string _documentRoot = Directory.CreateTempSubdirectory("steeple-resumes-").FullName;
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
            row.PayloadJson.Contains(account.Id.ToString()) || row.PayloadJson.Contains(account.Email!))));
        await db.SaveChangesAsync();
        await db.Users.Where(user => ids.Contains(user.Id)).ExecuteDeleteAsync();
        Directory.Delete(_documentRoot, recursive: true);
    }

    [Fact]
    public async Task TwoApplicationsAtOnceFromOnePersonToOneRole_StoreOneRowAndOneFile()
    {
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var job = await NewJobAsync(owner);

        var results = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => ApplyAsync(seeker, job.Slug)));
        var later = await ApplyAsync(seeker, job.Slug);

        Assert.Single(results, result => result.Error is null);
        Assert.All(results.Where(result => result.Error is not null),
            result => Assert.Equal(JobApplicationErrorCodes.AlreadyApplied, result.Error!.Code));
        Assert.Equal(JobApplicationErrorCodes.AlreadyApplied, later.Error?.Code);
        await using var db = CreateContext();
        var row = await db.JobApplications.SingleAsync(application => application.JobId == job.Id);
        Assert.Equal([StoredPath(row.ResumeKey)], StoredFiles());
        Assert.Equal(1, await db.Notifications.CountAsync(notification => notification.UserId == owner.Id));
    }

    [Fact]
    public async Task Application_CommitsWithItsInboxRowAndEmailWork_AndTheEmailCarriesOnlyTheTitleAndName()
    {
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync("Ruth Seeker");
        var job = await NewJobAsync(owner);

        var result = await ApplyAsync(seeker, job.Slug, webBaseUrl: "https://steeple.example");

        var applicationId = result.Value!.Id;
        await using var db = CreateContext();
        var inbox = await db.Notifications.SingleAsync(notification => notification.UserId == owner.Id);
        Assert.Equal(NotificationType.JobApplicationReceived, inbox.Type);
        using var payload = JsonDocument.Parse(inbox.PayloadJson);
        Assert.Equal($"/posted/{job.Id}/applications/{applicationId}", payload.RootElement.GetProperty("deepLink").GetString());
        var work = (await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationReceived).ToListAsync())
            .Where(row => row.PayloadJson.Contains(owner.Email!) || row.PayloadJson.Contains(owner.Id.ToString())).ToList();
        Assert.Equal([NotificationOutboxChannel.Email, NotificationOutboxChannel.Push], work.Select(row => row.Channel).Order());
        var email = work.Single(row => row.Channel == NotificationOutboxChannel.Email).PayloadJson;
        Assert.Contains("New application: Organist", email);
        Assert.Contains("Ruth Seeker applied for Organist", email);
        Assert.Contains($"Read the application: https://steeple.example/?goto=%2Fposted%2F{job.Id}%2Fapplications%2F{applicationId}", email);
        Assert.DoesNotContain("I would like to apply.", email + inbox.PayloadJson);
        Assert.DoesNotContain(seeker.Email!, email + inbox.PayloadJson);
        Assert.DoesNotContain("cv.pdf", email + inbox.PayloadJson);
    }

    [Fact]
    public async Task Application_WhoseNotificationFails_LeavesNoRowAndNoFile()
    {
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var job = await NewJobAsync(owner);

        await Assert.ThrowsAsync<InvalidOperationException>(() => ApplyAsync(seeker, job.Slug, failAfterNotifying: true));

        await using var db = CreateContext();
        Assert.False(await db.JobApplications.AnyAsync(application => application.JobId == job.Id));
        Assert.False(await db.Notifications.AnyAsync(notification => notification.UserId == owner.Id));
        Assert.Empty(StoredFiles());
    }

    [Fact]
    public async Task RetentionSweep_DeletesApplicationsAndFiles180DaysAfterTheRoleLeftTheBoard_AndNoSooner()
    {
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var longAgo = RetentionNow.AddDays(-181);
        var lately = RetentionNow.AddDays(-179);
        var expired = await SeedAppliedJobAsync(owner, seeker, job => job.ExpiresAtUtc = longAgo);
        var closed = await SeedAppliedJobAsync(owner, seeker, job => (job.Status, job.ClosedAtUtc) = (JobStatus.Closed, longAgo));
        var takenDown = await SeedAppliedJobAsync(owner, seeker, job => job.TakenDownAtUtc = longAgo);
        var expiredLately = await SeedAppliedJobAsync(owner, seeker, job => job.ExpiresAtUtc = lately);
        var closedLately = await SeedAppliedJobAsync(owner, seeker, job => (job.Status, job.ClosedAtUtc) = (JobStatus.Closed, lately));
        var listed = await SeedAppliedJobAsync(owner, seeker, _ => { });

        var result = await SweepAsync(new DataRetentionOptions { BatchSize = 50 });

        Assert.Equal(3, result.JobApplications);
        await using var db = CreateContext();
        var kept = await db.JobApplications.Where(application => application.ApplicantUserId == seeker.Id)
            .Select(application => application.Id).ToListAsync();
        Assert.Equal(new[] { expiredLately.Id, closedLately.Id, listed.Id }.Order(), kept.Order());
        Assert.Equal(
            new[] { expiredLately, closedLately, listed }.Select(application => StoredPath(application.ResumeKey)).Order(),
            StoredFiles().Order());
        Assert.DoesNotContain(StoredPath(expired.ResumeKey), StoredFiles());
        Assert.DoesNotContain(StoredPath(closed.ResumeKey), StoredFiles());
        Assert.DoesNotContain(StoredPath(takenDown.ResumeKey), StoredFiles());
        // The roles stay: only what applicants sent is removed.
        Assert.Equal(6, await db.Jobs.CountAsync(job => job.Organization!.OwnerUserId == owner.Id));
    }

    [Fact]
    public async Task RetentionSweep_TakesOneBatchAPass_OldestFirst()
    {
        var owner = await NewAccountAsync();
        var seekers = new[] { await NewAccountAsync(), await NewAccountAsync(), await NewAccountAsync() };
        var job = await NewJobAsync(owner, role => role.ExpiresAtUtc = RetentionNow.AddDays(-200));
        var sent = new List<JobApplication>();
        foreach (var (seeker, age) in seekers.Zip([230, 220, 210]))
        {
            sent.Add(await SeedApplicationAsync(job, seeker, RetentionNow.AddDays(-age)));
        }

        var first = await SweepAsync(new DataRetentionOptions { BatchSize = 2 });

        Assert.Equal(2, first.JobApplications);
        await using (var db = CreateContext())
        {
            Assert.Equal(sent[2].Id, (await db.JobApplications.SingleAsync(application => application.JobId == job.Id)).Id);
        }

        Assert.Equal([StoredPath(sent[2].ResumeKey)], StoredFiles());
        Assert.Equal(1, (await SweepAsync(new DataRetentionOptions { BatchSize = 2 })).JobApplications);
        Assert.Empty(StoredFiles());
    }

    [Fact]
    public async Task RetentionSweep_WhenTheFileStoreIsDown_KeepsTheRows_AndStillFinishesTheOtherClasses()
    {
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var application = await SeedAppliedJobAsync(owner, seeker, job => job.ExpiresAtUtc = RetentionNow.AddDays(-181));
        var oldNotification = new Notification
        {
            Id = Guid.NewGuid(), UserId = seeker.Id, Type = NotificationType.BookingReminder, PayloadJson = "{}",
            CreatedAtUtc = RetentionNow.AddDays(-400),
        };
        await using (var db = CreateContext())
        {
            db.Notifications.Add(oldNotification);
            await db.SaveChangesAsync();
        }

        await Assert.ThrowsAsync<IOException>(() => SweepAsync(new DataRetentionOptions { BatchSize = 50 }, new BrokenDocuments()));

        await using var verify = CreateContext();
        Assert.True(await verify.JobApplications.AnyAsync(row => row.Id == application.Id));
        Assert.False(await verify.Notifications.AnyAsync(row => row.Id == oldNotification.Id));
    }

    [Fact]
    public async Task Http_Apply_ThenBothPartiesReadIt_AndNobodyElseCan()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync("Ruth Seeker");
        var third = host.Token(userId: (await NewAccountAsync()).Id);
        var (ownerToken, seekerToken) = (host.Token(userId: owner.Id), host.Token(userId: seeker.Id));
        var job = await NewJobAsync(owner);

        using var applied = await host.Send(HttpMethod.Post, $"/api/v1/jobs/{job.Slug}/applications", seekerToken,
            Form(note: "I have played for ten years.", replyEmail: "ruth@elsewhere.example", extra: """{"startDate":"January"}"""));

        Assert.Equal(HttpStatusCode.Created, applied.StatusCode);
        using var mine = JsonDocument.Parse(await applied.Content.ReadAsStringAsync());
        var id = mine.RootElement.GetProperty("id").GetGuid();
        Assert.Equal(
            ["id", "appliedAtUtc", "replyEmail", "resume", "listed", "job"],
            mine.RootElement.EnumerateObject().Select(property => property.Name));
        Assert.Equal(job.Slug, mine.RootElement.GetProperty("job").GetProperty("slug").GetString());
        Assert.Equal("application/pdf", mine.RootElement.GetProperty("resume").GetProperty("contentType").GetString());

        using (var list = await host.Send(HttpMethod.Get, "/api/v1/me/job-applications", seekerToken))
        {
            using var items = JsonDocument.Parse(await list.Content.ReadAsStringAsync());
            var item = Assert.Single(items.RootElement.GetProperty("items").EnumerateArray());
            Assert.Equal((id, true), (item.GetProperty("id").GetGuid(), item.GetProperty("listed").GetBoolean()));
        }

        using (var received = await host.Send(HttpMethod.Get, $"/api/v1/me/jobs/{job.Id}/applications", ownerToken))
        {
            Assert.Equal(HttpStatusCode.OK, received.StatusCode);
            using var items = JsonDocument.Parse(await received.Content.ReadAsStringAsync());
            Assert.Equal(1, items.RootElement.GetProperty("totalCount").GetInt32());
            var item = Assert.Single(items.RootElement.GetProperty("items").EnumerateArray());
            Assert.Equal(
                ["id", "appliedAtUtc", "applicantName", "replyEmail", "note", "extra", "resume"],
                item.EnumerateObject().Select(property => property.Name));
            Assert.Equal(("Ruth Seeker", "ruth@elsewhere.example", "I have played for ten years.", "January"),
                (item.GetProperty("applicantName").GetString(), item.GetProperty("replyEmail").GetString(),
                    item.GetProperty("note").GetString(), item.GetProperty("extra").GetProperty("startDate").GetString()));
            Assert.Equal("my cv.pdf", item.GetProperty("resume").GetProperty("fileName").GetString());
        }

        foreach (var token in new[] { ownerToken, seekerToken })
        {
            using var resume = await host.Send(HttpMethod.Get, $"/api/v1/me/job-applications/{id}/resume", token);
            Assert.Equal(HttpStatusCode.OK, resume.StatusCode);
            Assert.Equal(Pdf, await resume.Content.ReadAsByteArrayAsync());
            Assert.Equal("application/pdf", resume.Content.Headers.ContentType?.ToString());
            Assert.Equal(Pdf.Length, resume.Content.Headers.ContentLength);
            Assert.Equal(
                "inline; filename=\"my cv.pdf\"; filename*=UTF-8''my%20cv.pdf",
                Assert.Single(resume.Content.Headers.GetValues("Content-Disposition")));
            Assert.Equal("nosniff", Assert.Single(resume.Headers.GetValues("X-Content-Type-Options")));
            Assert.Equal("no-store, private", resume.Headers.CacheControl?.ToString());
        }

        foreach (var (path, token) in new[]
        {
            ($"/api/v1/me/job-applications/{id}/resume", third),
            ($"/api/v1/me/jobs/{job.Id}/applications", third),
            ($"/api/v1/me/jobs/{job.Id}/applications", seekerToken),
            ($"/api/v1/me/job-applications/{Guid.NewGuid()}/resume", ownerToken),
        })
        {
            using var refused = await host.Send(HttpMethod.Get, path, token);
            Assert.Equal(HttpStatusCode.NotFound, refused.StatusCode);
            Assert.Contains("\"code\":\"not_found\"", await refused.Content.ReadAsStringAsync());
        }

        using var thirds = await host.Send(HttpMethod.Get, "/api/v1/me/job-applications", third);
        Assert.Equal("""{"items":[]}""", await thirds.Content.ReadAsStringAsync());
        foreach (var path in new[]
        {
            "/api/v1/me/job-applications", $"/api/v1/me/jobs/{job.Id}/applications", $"/api/v1/me/job-applications/{id}/resume",
        })
        {
            using var anonymous = await host.Send(HttpMethod.Get, path);
            Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        }

        using var count = await host.Send(HttpMethod.Get, "/api/v1/me/jobs", ownerToken);
        Assert.Contains("\"applicationCount\":1", await count.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Http_AWordResume_IsServedToBeSaved_UnderTheTypeItsBytesHave()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var job = await NewJobAsync(owner);
        var docx = WordDocument();

        // The browser's claims are a PDF name and an HTML type; neither is believed.
        using var applied = await host.Send(HttpMethod.Post, $"/api/v1/jobs/{job.Slug}/applications", host.Token(userId: seeker.Id),
            Form(file: docx, fileName: "cv.pdf", claimedType: "text/html"));
        using var mine = JsonDocument.Parse(await applied.Content.ReadAsStringAsync());
        var id = mine.RootElement.GetProperty("id").GetGuid();
        using var resume = await host.Send(HttpMethod.Get, $"/api/v1/me/job-applications/{id}/resume", host.Token(userId: owner.Id));

        Assert.Equal(HttpStatusCode.Created, applied.StatusCode);
        Assert.Equal(ResumeFileRule.DocxContentType, resume.Content.Headers.ContentType?.ToString());
        Assert.Equal(
            "attachment; filename=cv.docx; filename*=UTF-8''cv.docx",
            Assert.Single(resume.Content.Headers.GetValues("Content-Disposition")));
        Assert.Equal(docx, await resume.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task Http_RefusalsAreProblemDetailsWithACode_AndFileProblemsAreSaidOnResume()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = host.Token(userId: (await NewAccountAsync()).Id);
        var unagreed = host.Token(userId: (await NewAccountAsync(agreed: false)).Id);
        var job = await NewJobAsync(owner);
        var closed = await NewJobAsync(owner, role => (role.Status, role.ClosedAtUtc) = (JobStatus.Closed, DateTimeOffset.UtcNow));
        var path = $"/api/v1/jobs/{job.Slug}/applications";

        await AssertProblemAsync(await host.Send(HttpMethod.Post, path, token: null, Form()), HttpStatusCode.Unauthorized, null);
        await AssertProblemAsync(await host.Send(HttpMethod.Post, path, unagreed, Form()), HttpStatusCode.Forbidden, "agreements_required");
        await AssertProblemAsync(
            await host.Send(HttpMethod.Post, $"/api/v1/jobs/{closed.Slug}/applications", seeker, Form()), HttpStatusCode.NotFound, "not_found");
        await AssertProblemAsync(
            await host.Send(HttpMethod.Post, "/api/v1/jobs/no-such-role-000000/applications", seeker, Form()),
            HttpStatusCode.NotFound, "not_found");
        await AssertProblemAsync(
            await host.Send(HttpMethod.Post, path, host.Token(userId: owner.Id), Form()), HttpStatusCode.UnprocessableEntity, "own_role");

        var png = new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0 };
        using var wrongType = await AssertProblemAsync(
            await host.Send(HttpMethod.Post, path, seeker, Form(file: png, fileName: "cv.pdf", claimedType: "application/pdf")),
            HttpStatusCode.UnprocessableEntity, "unsupported_file");
        Assert.Equal(
            "That file isn't a PDF or a Word document. Choose a PDF, .docx or .doc file.",
            wrongType.RootElement.GetProperty("errors").GetProperty("resume")[0].GetString());

        var tooLarge = new byte[ResumeFileRule.MaxBytes + 1];
        "%PDF-1.4\n"u8.CopyTo(tooLarge);
        using var large = await AssertProblemAsync(
            await host.Send(HttpMethod.Post, path, seeker, Form(file: tooLarge)), HttpStatusCode.UnprocessableEntity, "validation_failed");
        Assert.Equal(
            "That file is larger than 5 MB. Choose a smaller one.",
            large.RootElement.GetProperty("errors").GetProperty("resume")[0].GetString());

        using var empty = await AssertProblemAsync(
            await host.Send(HttpMethod.Post, path, seeker, Form(note: " ", replyEmail: "nobody", file: [])),
            HttpStatusCode.UnprocessableEntity, "validation_failed");
        Assert.Equal(
            ["note", "replyEmail", "resume"],
            empty.RootElement.GetProperty("errors").EnumerateObject().Select(property => property.Name).Order());

        await using var db = CreateContext();
        Assert.False(await db.JobApplications.AnyAsync(application => application.JobId == job.Id));
        Assert.Empty(StoredFiles());
    }

    [Fact]
    public async Task Http_SecondApplication_Is409_AndTheSixthAttemptInAMinuteIsRateLimited()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = host.Token(userId: (await NewAccountAsync()).Id);
        var other = host.Token(userId: (await NewAccountAsync()).Id);
        var job = await NewJobAsync(owner);
        var path = $"/api/v1/jobs/{job.Slug}/applications";

        using (var first = await host.Send(HttpMethod.Post, path, seeker, Form()))
        {
            Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        }

        for (var attempt = 2; attempt <= 5; attempt++)
        {
            await AssertProblemAsync(await host.Send(HttpMethod.Post, path, seeker, Form()), HttpStatusCode.Conflict, "already_applied");
        }

        await AssertProblemAsync(await host.Send(HttpMethod.Post, path, seeker, Form()), HttpStatusCode.TooManyRequests, "rate_limited");
        using var others = await host.Send(HttpMethod.Post, path, other, Form());
        Assert.Equal(HttpStatusCode.Created, others.StatusCode);
    }

    [Fact]
    public async Task Http_DeletingAnAccount_RemovesWhatItSentAndReceived_WithTheFiles_AndClosesItsRoles()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var bystander = await NewAccountAsync();
        var owned = await NewJobAsync(owner);
        var elsewhere = await NewJobAsync(bystander);
        var received = await ApplyOverHttpAsync(host, seeker, owned);
        var sent = await ApplyOverHttpAsync(host, owner, elsewhere);
        var unrelated = await ApplyOverHttpAsync(host, seeker, elsewhere);
        Assert.Equal(3, StoredFiles().Count);

        using var deleted = await host.Send(HttpMethod.Delete, "/api/v1/me", host.Token(userId: owner.Id));

        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        await using var db = CreateContext();
        Assert.Equal([unrelated], await db.JobApplications
            .Where(application => new[] { received, sent, unrelated }.Contains(application.Id))
            .Select(application => application.Id).ToListAsync());
        var keptKey = await db.JobApplications.Where(application => application.Id == unrelated)
            .Select(application => application.ResumeKey).SingleAsync();
        Assert.Equal([StoredPath(keptKey)], StoredFiles());
        var role = await db.Jobs.SingleAsync(job => job.Id == owned.Id);
        Assert.Equal(JobStatus.Closed, role.Status);
        Assert.NotNull(role.ClosedAtUtc);
        Assert.Equal(JobStatus.Open, (await db.Jobs.SingleAsync(job => job.Id == elsewhere.Id)).Status);
        Assert.NotNull((await db.Users.SingleAsync(user => user.Id == owner.Id)).DeletedAtUtc);
        using var gone = await host.Send(HttpMethod.Get, $"/api/v1/jobs/{owned.Slug}");
        Assert.Equal(HttpStatusCode.NotFound, gone.StatusCode);
    }

    [Fact]
    public async Task Http_DeletingAnApplicantsAccount_RemovesItsApplicationFromTheEmployersList()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var job = await NewJobAsync(owner);
        await ApplyOverHttpAsync(host, seeker, job);

        using var deleted = await host.Send(HttpMethod.Delete, "/api/v1/me", host.Token(userId: seeker.Id));
        using var received = await host.Send(HttpMethod.Get, $"/api/v1/me/jobs/{job.Id}/applications", host.Token(userId: owner.Id));

        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Equal("""{"items":[],"totalCount":0}""", await received.Content.ReadAsStringAsync());
        Assert.Empty(StoredFiles());
        await using var db = CreateContext();
        Assert.Equal(JobStatus.Open, (await db.Jobs.SingleAsync(role => role.Id == job.Id)).Status);
    }

    private static async Task<JsonDocument> AssertProblemAsync(HttpResponseMessage response, HttpStatusCode status, string? code)
    {
        using (response)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(status == response.StatusCode, $"Expected {status}, got {response.StatusCode}: {body}");
            if (code is null)
            {
                return JsonDocument.Parse("{}");
            }

            var problem = JsonDocument.Parse(body);
            Assert.Equal(code, problem.RootElement.GetProperty("code").GetString());
            return problem;
        }
    }

    private static MultipartFormDataContent Form(
        string? note = "I would like to apply.", string? replyEmail = "seeker@example.org", string? extra = null,
        byte[]? file = null, string fileName = "my cv.pdf", string claimedType = "application/pdf")
    {
        var form = new MultipartFormDataContent();
        if (note is not null)
        {
            form.Add(new StringContent(note), "note");
        }

        if (replyEmail is not null)
        {
            form.Add(new StringContent(replyEmail), "replyEmail");
        }

        if (extra is not null)
        {
            form.Add(new StringContent(extra), "extra");
        }

        form.Add(new StringContent("token"), "turnstileToken");
        var resume = new ByteArrayContent(file ?? Pdf);
        resume.Headers.ContentType = new MediaTypeHeaderValue(claimedType);
        form.Add(resume, "resume", fileName);
        return form;
    }

    private static byte[] WordDocument()
    {
        using var buffer = new MemoryStream();
        using (var archive = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var entry in new[] { "[Content_Types].xml", "word/document.xml" })
            {
                using var writer = new StreamWriter(archive.CreateEntry(entry).Open());
                writer.Write("<x/>");
            }
        }

        return buffer.ToArray();
    }

    private Task<SocketHost> StartHostAsync() =>
        SocketHost.Start(database.ConnectionString, settings: new Dictionary<string, string?>
        {
            ["Jobs:PrivateDocumentRoot"] = _documentRoot,
        });

    private static async Task<Guid> ApplyOverHttpAsync(SocketHost host, User applicant, Job job)
    {
        using var applied = await host.Send(
            HttpMethod.Post, $"/api/v1/jobs/{job.Slug}/applications", host.Token(userId: applicant.Id), Form());
        var body = await applied.Content.ReadAsStringAsync();
        Assert.True(applied.StatusCode == HttpStatusCode.Created, body);
        using var application = JsonDocument.Parse(body);
        return application.RootElement.GetProperty("id").GetGuid();
    }

    private async Task<JobPostingResult<MyJobApplicationDto>> ApplyAsync(
        User applicant, string slug, string webBaseUrl = "", bool failAfterNotifying = false)
    {
        await using var db = CreateContext();
        var transactions = new EfServiceTransaction(db, NullLogger<EfServiceTransaction>.Instance);
        INotificationDispatcher dispatcher = new NotificationDispatcher(
            new EfNotificationRepository(db), new SilentAnalytics(), TimeProvider.System,
            Options.Create(new EmailOptions { WebBaseUrl = webBaseUrl }), transactions);
        var service = new JobApplicationService(
            new EfJobRepository(db),
            new EfJobApplicationRepository(db),
            Documents(),
            failAfterNotifying ? new FailsAfterNotifying(dispatcher) : dispatcher,
            new PassingTurnstile(),
            new SilentAnalytics(),
            transactions,
            TimeProvider.System,
            NullLogger<JobApplicationService>.Instance);
        return await service.ApplyAsync(
            applicant.Id, slug,
            new JobApplicationSubmission("I would like to apply.", applicant.Email, null, new MemoryStream(Pdf), "cv.pdf", "token"),
            remoteIp: null);
    }

    private async Task<DataRetentionSweepResult> SweepAsync(DataRetentionOptions options, IPrivateDocumentStore? documents = null)
    {
        var services = new ServiceCollection();
        services.AddDbContext<SteepleDbContext>(builder => builder.UseNpgsql(database.ConnectionString));
        services.AddSingleton<IOptions<DataRetentionOptions>>(Options.Create(options));
        services.AddSingleton(documents ?? Documents());
        services.AddScoped<IJobApplicationRepository, EfJobApplicationRepository>();
        services.AddScoped<INotificationRepository, EfNotificationRepository>();
        services.AddScoped<JobApplicationRemoval>();
        services.AddScoped<IDataRetentionService, DataRetentionService>();
        await using var provider = services.BuildServiceProvider();
        var worker = new DataRetentionWorker(
            provider.GetRequiredService<IServiceScopeFactory>(), new FixedClock(RetentionNow), Options.Create(options),
            NullLogger<DataRetentionWorker>.Instance);
        return await worker.RunOnceAsync();
    }

    private async Task<JobApplication> SeedAppliedJobAsync(User owner, User applicant, Action<Job> shape)
    {
        var job = await NewJobAsync(owner, role =>
        {
            role.PublishedAtUtc = role.CreatedAtUtc = role.UpdatedAtUtc = RetentionNow.AddDays(-300);
            role.ExpiresAtUtc = RetentionNow.AddDays(30);
            shape(role);
        });
        return await SeedApplicationAsync(job, applicant, RetentionNow.AddDays(-250));
    }

    private async Task<JobApplication> SeedApplicationAsync(Job job, User applicant, DateTimeOffset sentAt)
    {
        var id = Guid.NewGuid();
        var application = new JobApplication
        {
            Id = id, JobId = job.Id, ApplicantUserId = applicant.Id, ApplicantName = applicant.DisplayName,
            ApplicantEmail = applicant.Email!, Note = "A note.", ResumeKey = $"resumes/{id}/{Guid.NewGuid():N}",
            ResumeFileName = "cv.pdf", ResumeContentType = ResumeFileRule.PdfContentType, ResumeSizeBytes = Pdf.Length,
            CreatedAtUtc = sentAt,
        };
        await Documents().PutAsync(application.ResumeKey, Pdf, application.ResumeContentType);
        await using var db = CreateContext();
        db.JobApplications.Add(application);
        await db.SaveChangesAsync();
        return application;
    }

    private async Task<Job> NewJobAsync(User owner, Action<Job>? shape = null)
    {
        var now = DateTimeOffset.UtcNow;
        await using var db = CreateContext();
        var organization = await db.JobOrganizations.FirstOrDefaultAsync(known => known.OwnerUserId == owner.Id);
        if (organization is null)
        {
            organization = new JobOrganization
            {
                Id = Guid.NewGuid(), OwnerUserId = owner.Id, Name = $"Applied Chapel {Guid.NewGuid():N}"[..23],
                Kind = JobEmployerKind.Church, StatementVersion = JobStatement.CurrentVersion, AffirmedAtUtc = now,
                AffirmedByUserId = owner.Id, CreatedAtUtc = now, UpdatedAtUtc = now,
            };
            db.JobOrganizations.Add(organization);
        }

        var id = Guid.NewGuid();
        var job = new Job
        {
            Id = id, OrganizationId = organization.Id, Slug = JobSlug.For("Organist", organization.Name, id),
            Title = "Organist", RoleType = JobRoleType.Worship, Employment = JobEmployment.PartTime, IsRemote = true,
            Summary = "Play for Sunday services.", Status = JobStatus.Open, PublishedAtUtc = now,
            ExpiresAtUtc = now + JobListingRule.OpenFor, CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        shape?.Invoke(job);
        db.Jobs.Add(job);
        await db.SaveChangesAsync();
        return job;
    }

    private async Task<User> NewAccountAsync(string displayName = "Applying Test", bool agreed = true)
    {
        var account = new User
        {
            Id = Guid.NewGuid(), DisplayName = displayName, Email = $"{Guid.NewGuid():N}@example.com",
            CreatedAtUtc = DateTimeOffset.UtcNow,
        };
        await using var db = CreateContext();
        db.Users.Add(account);
        if (agreed)
        {
            db.UserAgreements.AddRange(new[] { AgreementDocType.Tos, AgreementDocType.Privacy }.Select(document =>
                new UserAgreement
                {
                    Id = Guid.NewGuid(), UserId = account.Id, DocType = document, Version = CurrentAgreements.Version,
                    AcceptedAtUtc = DateTimeOffset.UtcNow,
                }));
        }

        await db.SaveChangesAsync();
        _accounts.Add(account);
        return account;
    }

    private LocalDiskPrivateDocumentStore Documents() =>
        new(Options.Create(new JobsOptions { PrivateDocumentRoot = _documentRoot }), new ContentRoot(_documentRoot));

    private string StoredPath(string key) => Path.Combine(_documentRoot, key.Replace('/', Path.DirectorySeparatorChar));

    private List<string> StoredFiles() => [.. Directory.EnumerateFiles(_documentRoot, "*", SearchOption.AllDirectories)];

    private SteepleDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<SteepleDbContext>().UseNpgsql(database.ConnectionString).Options);

    private sealed class FailsAfterNotifying(INotificationDispatcher inner) : INotificationDispatcher
    {
        public async Task NotifyAsync(
            IReadOnlyList<NotificationRecipient> recipients, NotificationType type, object payload, EmailContent? email,
            CancellationToken ct = default)
        {
            await inner.NotifyAsync(recipients, type, payload, email, ct);
            throw new InvalidOperationException("The transaction fails after the inbox row is written.");
        }
    }

    private sealed class BrokenDocuments : IPrivateDocumentStore
    {
        public Task PutAsync(string key, byte[] bytes, string contentType, CancellationToken ct = default) =>
            throw new IOException("The file store is down.");

        public Task<Stream?> OpenReadAsync(string key, CancellationToken ct = default) =>
            throw new IOException("The file store is down.");

        public Task DeleteAsync(IReadOnlyList<string> keys, CancellationToken ct = default) =>
            throw new IOException("The file store is down.");
    }

    private sealed class ContentRoot(string path) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "Steeple.Integration.Tests";
        public string ContentRootPath { get; set; } = path;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private sealed class PassingTurnstile : ITurnstileVerifier
    {
        public Task<bool> VerifyAsync(string? token, string? remoteIp, CancellationToken ct = default) => Task.FromResult(true);
    }

    private sealed class SilentAnalytics : IAnalyticsSink
    {
        public Task TrackAsync(string eventType, object? payload = null, string? sessionId = null, CancellationToken ct = default) =>
            Task.CompletedTask;
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
