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
using Steeple.Api.Services;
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
        var work = await db.NotificationOutbox
            .Where(row => row.Kind == NotificationType.JobApplicationReceived || row.Kind == NotificationType.JobApplicationWithdrawn
                || row.Kind == NotificationType.JobApplicationChanged)
            .ToListAsync();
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
        Assert.Single(await ConfirmationsAsync(db, seeker));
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
        Assert.Empty(await ConfirmationsAsync(db, seeker));
        Assert.Empty(StoredFiles());
    }

    [Fact]
    public async Task Application_EmailsTheApplicantsAccountAddress_InItsTransaction_WithALinkToTheApplicationAndNothingPrivate()
    {
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync("Ruth Seeker");
        var job = await NewJobAsync(owner);

        var result = await ApplyAsync(seeker, job.Slug, webBaseUrl: "https://jobs.steeple.example", replyEmail: "ruth@elsewhere.example");

        await using var db = CreateContext();
        var row = Assert.Single(await ConfirmationsAsync(db, seeker));
        Assert.Equal(NotificationOutboxChannel.Email, row.Channel);
        Assert.False(await db.Notifications.AnyAsync(notification => notification.UserId == seeker.Id));
        using var payload = JsonDocument.Parse(row.PayloadJson);
        var mail = payload.RootElement;
        Assert.Equal((seeker.Email, result.Value!.Id.ToString()), (mail.GetProperty("toEmail").GetString(), mail.GetProperty("aboutId").GetString()));
        var organization = await db.JobOrganizations.Where(known => known.Id == job.OrganizationId).Select(known => known.Name).SingleAsync();
        Assert.Equal($"Application sent: Organist at {organization}", mail.GetProperty("subject").GetString());
        var body = mail.GetProperty("textBody").GetString()!;
        Assert.StartsWith($"You applied for Organist at {organization} on ", body);
        Assert.Contains($"{organization} has your note and résumé. If they want to talk, they will email ruth@elsewhere.example.", body);
        Assert.EndsWith($"\n\nSee what you sent on Steeple: https://jobs.steeple.example/?goto=%2Fapplied%3Frole%3D{job.Slug}", body);
        Assert.DoesNotContain("I would like to apply.", row.PayloadJson);
        Assert.DoesNotContain("cv.pdf", row.PayloadJson);
    }

    [Fact]
    public async Task Application_ByAnAccountWithNoEmailAddress_SendsNoConfirmation()
    {
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync(email: null);
        var job = await NewJobAsync(owner);

        var result = await ApplyAsync(seeker, job.Slug, replyEmail: "ruth@elsewhere.example");

        Assert.Null(result.Error);
        await using var db = CreateContext();
        Assert.Empty(await ConfirmationsAsync(db, seeker));
        Assert.True(await db.Notifications.AnyAsync(notification => notification.UserId == owner.Id));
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
            ["id", "appliedAtUtc", "applicantName", "replyEmail", "note", "resume", "openedAtUtc", "updatedAtUtc", "listed", "job"],
            mine.RootElement.EnumerateObject().Select(property => property.Name));
        Assert.Equal(job.Slug, mine.RootElement.GetProperty("job").GetProperty("slug").GetString());
        Assert.Equal("application/pdf", mine.RootElement.GetProperty("resume").GetProperty("contentType").GetString());

        using (var list = await host.Send(HttpMethod.Get, "/api/v1/me/job-applications", seekerToken))
        {
            using var items = JsonDocument.Parse(await list.Content.ReadAsStringAsync());
            var item = Assert.Single(items.RootElement.GetProperty("items").EnumerateArray());
            Assert.Equal((id, true), (item.GetProperty("id").GetGuid(), item.GetProperty("listed").GetBoolean()));
            Assert.Equal("I have played for ten years.", item.GetProperty("note").GetString());
            Assert.False(item.TryGetProperty("extra", out _));
        }

        using (var received = await host.Send(HttpMethod.Get, $"/api/v1/me/jobs/{job.Id}/applications", ownerToken))
        {
            Assert.Equal(HttpStatusCode.OK, received.StatusCode);
            using var items = JsonDocument.Parse(await received.Content.ReadAsStringAsync());
            Assert.Equal(1, items.RootElement.GetProperty("totalCount").GetInt32());
            var item = Assert.Single(items.RootElement.GetProperty("items").EnumerateArray());
            Assert.Equal(
                ["id", "appliedAtUtc", "applicantName", "replyEmail", "note", "extra", "resume", "status", "openedAtUtc", "updatedAtUtc"],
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
            "That file isn’t a PDF or Word document.",
            wrongType.RootElement.GetProperty("errors").GetProperty("resume")[0].GetString());

        var tooLarge = new byte[ResumeFileRule.MaxBytes + 1];
        "%PDF-1.4\n"u8.CopyTo(tooLarge);
        using var large = await AssertProblemAsync(
            await host.Send(HttpMethod.Post, path, seeker, Form(file: tooLarge)), HttpStatusCode.UnprocessableEntity, "validation_failed");
        Assert.Equal(
            "That file is over 5 MB. Choose a smaller one.",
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
    public async Task Http_ANameTyped_IsTheNameTheEmployerReads_AnEmptyOneIs422_AndNoneKeepsTheAccountsName()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var nameless = await NewAccountAsync(displayName: "k7x2m9qp4z");
        var named = await NewAccountAsync(displayName: "Sam Named");
        var job = await NewJobAsync(owner);
        var path = $"/api/v1/jobs/{job.Slug}/applications";

        using var blank = await AssertProblemAsync(
            await host.Send(HttpMethod.Post, path, host.Token(userId: nameless.Id), Form(name: "")),
            HttpStatusCode.UnprocessableEntity, "validation_failed");
        using var typed = await host.Send(HttpMethod.Post, path, host.Token(userId: nameless.Id), Form(name: " Ruth Seeker "));
        using var untyped = await host.Send(HttpMethod.Post, path, host.Token(userId: named.Id), Form());

        Assert.Equal("Enter your name.", blank.RootElement.GetProperty("errors").GetProperty("name")[0].GetString());
        Assert.Equal((HttpStatusCode.Created, HttpStatusCode.Created), (typed.StatusCode, untyped.StatusCode));
        await using var db = CreateContext();
        var names = await db.JobApplications.Where(application => application.JobId == job.Id)
            .OrderBy(application => application.ApplicantName).Select(application => application.ApplicantName).ToListAsync();
        Assert.Equal(["Ruth Seeker", "Sam Named"], names);
        Assert.Equal("k7x2m9qp4z", (await db.Users.SingleAsync(user => user.Id == nameless.Id)).DisplayName);
    }

    [Fact]
    public async Task Http_ARoleThatAsksForAgreement_TakesTheCurrentVersionOnly_AndStoresIt()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var asking = await NewJobAsync(owner, role => role.StatementOfFaith = true);
        var notAsking = await NewJobAsync(owner, role => role.StatementOfFaith = false);
        var token = host.Token(userId: seeker.Id);
        var path = $"/api/v1/jobs/{asking.Slug}/applications";

        using var missing = await AssertProblemAsync(
            await host.Send(HttpMethod.Post, path, token, Form()), HttpStatusCode.UnprocessableEntity, "affirmation_required");
        using var old = await AssertProblemAsync(
            await host.Send(HttpMethod.Post, path, token, Form(statementVersion: "2025-01-01")), HttpStatusCode.BadRequest, "invalid_statement");
        using var fieldsFirst = await AssertProblemAsync(
            await host.Send(HttpMethod.Post, path, token, Form(note: null)), HttpStatusCode.UnprocessableEntity, "validation_failed");
        using var agreed = await host.Send(HttpMethod.Post, path, token, Form(statementVersion: JobStatement.CurrentVersion));
        using var ignored = await host.Send(
            HttpMethod.Post, $"/api/v1/jobs/{notAsking.Slug}/applications", token, Form(statementVersion: "2025-01-01"));

        Assert.Equal("To apply, you need to agree with this statement.", missing.RootElement.GetProperty("detail").GetString());
        Assert.Equal(
            "The statement of faith has changed. Reload the page and read it again.", old.RootElement.GetProperty("detail").GetString());
        Assert.All([missing, old], problem =>
            Assert.Equal(JobStatement.CurrentVersion, problem.RootElement.GetProperty("statementVersion").GetString()));
        Assert.Equal((HttpStatusCode.Created, HttpStatusCode.Created), (agreed.StatusCode, ignored.StatusCode));
        Assert.DoesNotContain("statementVersion", await agreed.Content.ReadAsStringAsync());
        await using var db = CreateContext();
        var stored = await db.JobApplications.Where(application => application.ApplicantUserId == seeker.Id)
            .ToDictionaryAsync(application => application.JobId, application => application.StatementVersion);
        Assert.Equal(JobStatement.CurrentVersion, stored[asking.Id]);
        Assert.Null(stored[notAsking.Id]);
        using var received = await host.Send(HttpMethod.Get, $"/api/v1/me/jobs/{asking.Id}/applications", host.Token(userId: owner.Id));
        Assert.DoesNotContain("statementVersion", await received.Content.ReadAsStringAsync());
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
        Assert.Empty(await ConfirmationsAsync(db, seeker));
        Assert.Equal(JobStatus.Open, (await db.Jobs.SingleAsync(role => role.Id == job.Id)).Status);
    }

    [Fact]
    public async Task WithdrawingTwice_ChangingAndMarking_AllAtTheSameMoment_WithdrawOnce_AndLeaveNoRowFileOrSecondNotice()
    {
        for (var round = 0; round < 6; round++)
        {
            var owner = await NewAccountAsync();
            var seeker = await NewAccountAsync();
            var job = await NewJobAsync(owner);
            var sent = (await ApplyAsync(seeker, job.Slug)).Value!;

            var withdrawals = Enumerable.Range(0, 3)
                .Select(_ => WithServiceAsync(service => service.WithdrawAsync(seeker.Id, sent.Id))).ToList();
            var change = WithServiceAsync(service => service.ChangeAsync(seeker.Id, sent.Id, Changed(Pdf)));
            var mark = WithServiceAsync(service => service.MarkAsync(
                owner.Id, job.Id, sent.Id, new MarkJobApplicationRequest(null, "contacted")));
            var withdrawn = await Task.WhenAll(withdrawals);
            var changed = await change;
            var marked = await mark;

            Assert.Single(withdrawn, done => done);
            Assert.True(changed.Error is null || changed.Error.Code == JobPostingErrorCodes.NotFound, changed.Error?.Code);
            Assert.True(marked.Error is null || marked.Error.Code == JobPostingErrorCodes.NotFound, marked.Error?.Code);
            await using var db = CreateContext();
            Assert.False(await db.JobApplications.AnyAsync(application => application.Id == sent.Id));
            Assert.Empty(StoredFiles());
            var inbox = await db.Notifications.Where(notification => notification.UserId == owner.Id)
                .Select(notification => notification.Type).ToListAsync();
            Assert.Equal([NotificationType.JobApplicationWithdrawn], inbox);
            Assert.Empty(await ConfirmationsAsync(db, seeker));
        }
    }

    [Fact]
    public async Task ChangingAndOpeningAtTheSameMoment_EndAsOneOrderOrTheOther_KeepingTheFirstOpeningOrMovingItPastTheChange()
    {
        var orders = new HashSet<bool>();

        // A mark stores no file, so started together it nearly always wins; later starts let the change win too.
        foreach (var (markDelay, openedBefore) in new[] { 0, 0, 5, 15, 30, 60, 120, 240, 500 }
                     .SelectMany(delay => new[] { (delay, true), (delay, false) }))
        {
            var owner = await NewAccountAsync();
            var seeker = await NewAccountAsync();
            var job = await NewJobAsync(owner);
            var sent = (await ApplyAsync(seeker, job.Slug)).Value!;
            DateTimeOffset? first = null;
            if (openedBefore)
            {
                await WithServiceAsync(service => service.MarkAsync(owner.Id, job.Id, sent.Id, new MarkJobApplicationRequest(true, null)));
                await using var before = CreateContext();
                first = (await before.JobApplications.SingleAsync(application => application.Id == sent.Id)).OpenedAtUtc;
            }

            var change = WithServiceAsync(service => service.ChangeAsync(seeker.Id, sent.Id, Changed(Pdf)));
            var mark = Task.Delay(markDelay).ContinueWith(_ => WithServiceAsync(service => service.MarkAsync(
                owner.Id, job.Id, sent.Id, new MarkJobApplicationRequest(true, "notAFit")))).Unwrap();
            var (changed, marked) = (await change, await mark);

            Assert.Null(changed.Error);
            Assert.Null(marked.Error);
            await using var db = CreateContext();
            var row = await db.JobApplications.SingleAsync(application => application.Id == sent.Id);
            Assert.Equal(("A changed note.", JobApplicationStatus.NotAFit), (row.Note, row.Status));
            var (opened, updated) = (row.OpenedAtUtc!.Value, row.UpdatedAtUtc!.Value);
            var seen = marked.Value!;
            var changedThenOpened = seen.Note == "A changed note.";
            Assert.Equal(changedThenOpened, seen.UpdatedAtUtc is not null);
            if (changedThenOpened)
            {
                Assert.True(opened >= updated && (first is null || opened > first), $"first {first:O}, opened {opened:O}, updated {updated:O}");
                Assert.True((seen.OpenedAtUtc!.Value - opened).Duration() < TimeSpan.FromMicroseconds(1));
            }
            else
            {
                Assert.True(updated > opened, $"opened {opened:O}, updated {updated:O}");
                Assert.True((seen.OpenedAtUtc!.Value - (first ?? opened)).Duration() < TimeSpan.FromMicroseconds(1));
                Assert.Equal(first ?? opened, opened);
            }

            Assert.Equal([StoredPath(row.ResumeKey)], StoredFiles());
            orders.Add(changedThenOpened);
            await WithServiceAsync(service => service.WithdrawAsync(seeker.Id, sent.Id));
        }

        Assert.Equal([false, true], orders.Order());
    }

    [Fact]
    public async Task Withdrawal_TellsTheOwnerInItsTransaction_WithTheCopyDecksWords_AndTheLinkToTheApplications()
    {
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync("Ruth Seeker");
        var job = await NewJobAsync(owner);
        var sent = (await ApplyAsync(seeker, job.Slug)).Value!;

        Assert.True(await WithServiceAsync(service => service.WithdrawAsync(seeker.Id, sent.Id), "https://steeple.example"));

        await using var db = CreateContext();
        var inbox = await db.Notifications.Where(notification => notification.UserId == owner.Id).ToListAsync();
        var notice = Assert.Single(inbox);
        Assert.Equal(NotificationType.JobApplicationWithdrawn, notice.Type);
        using var payload = JsonDocument.Parse(notice.PayloadJson);
        Assert.Equal($"/posted/{job.Id}/applications", payload.RootElement.GetProperty("deepLink").GetString());
        var work = (await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationWithdrawn).ToListAsync())
            .Where(row => row.PayloadJson.Contains(owner.Email!) || row.PayloadJson.Contains(owner.Id.ToString())).ToList();
        Assert.Equal([NotificationOutboxChannel.Email, NotificationOutboxChannel.Push], work.Select(row => row.Channel).Order());
        using var email = JsonDocument.Parse(work.Single(row => row.Channel == NotificationOutboxChannel.Email).PayloadJson);
        Assert.Equal($"Application withdrawn: Organist", email.RootElement.GetProperty("subject").GetString());
        var organization = await db.JobOrganizations.Where(known => known.Id == job.OrganizationId).Select(known => known.Name).SingleAsync();
        Assert.Equal(
            $"Ruth Seeker withdrew their application for Organist at {organization}.\n\n"
            + "Their note and résumé are no longer on Steeple.\n\n"
            + $"See applications: https://steeple.example/?goto=%2Fposted%2F{job.Id}%2Fapplications",
            email.RootElement.GetProperty("textBody").GetString());
        Assert.DoesNotContain(
            await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationReceived).ToListAsync(),
            row => row.PayloadJson.Contains(sent.Id.ToString()));
        Assert.Empty(StoredFiles());
    }

    [Fact]
    public async Task Http_ChangeWithdrawAndMark_AnswerTheirParties_AndNobodyElse()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync("Ruth Seeker");
        var (ownerToken, seekerToken) = (host.Token(userId: owner.Id), host.Token(userId: seeker.Id));
        var third = host.Token(userId: (await NewAccountAsync()).Id);
        var job = await NewJobAsync(owner);
        var id = await ApplyOverHttpAsync(host, seeker, job);
        var mine = $"/api/v1/me/job-applications/{id}";
        var theirs = $"/api/v1/me/jobs/{job.Id}/applications/{id}";

        using (var opened = await host.Send(HttpMethod.Patch, theirs, ownerToken, Json("""{"opened":true}""")))
        {
            Assert.Equal(HttpStatusCode.OK, opened.StatusCode);
            using var body = JsonDocument.Parse(await opened.Content.ReadAsStringAsync());
            Assert.Equal("new", body.RootElement.GetProperty("status").GetString());
            Assert.Equal(JsonValueKind.String, body.RootElement.GetProperty("openedAtUtc").ValueKind);
        }

        using (var list = await host.Send(HttpMethod.Get, "/api/v1/me/job-applications", seekerToken))
        {
            using var items = JsonDocument.Parse(await list.Content.ReadAsStringAsync());
            var item = items.RootElement.GetProperty("items")[0];
            Assert.Equal(JsonValueKind.String, item.GetProperty("openedAtUtc").ValueKind);
            Assert.False(item.TryGetProperty("status", out _));
        }

        var changeForm = Form(note: "A changed note.", file: WordDocument(), fileName: "new cv.docx");
        using (var changed = await host.Send(HttpMethod.Put, mine, seekerToken, changeForm))
        {
            Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
            using var body = JsonDocument.Parse(await changed.Content.ReadAsStringAsync());
            Assert.Equal("A changed note.", body.RootElement.GetProperty("note").GetString());
            Assert.True(
                body.RootElement.GetProperty("openedAtUtc").GetDateTimeOffset() < body.RootElement.GetProperty("updatedAtUtc").GetDateTimeOffset(),
                "a change keeps the opening, which is now earlier than the change");
            Assert.Equal("new cv.docx", body.RootElement.GetProperty("resume").GetProperty("fileName").GetString());
        }

        using (var withoutFile = new MultipartFormDataContent { { new StringContent("No file this time."), "note" }, { new StringContent("seeker@example.org"), "replyEmail" } })
        using (var kept = await host.Send(HttpMethod.Put, mine, seekerToken, withoutFile))
        {
            Assert.Equal(HttpStatusCode.OK, kept.StatusCode);
            Assert.Contains("\"fileName\":\"new cv.docx\"", await kept.Content.ReadAsStringAsync());
        }

        using (var marked = await host.Send(HttpMethod.Patch, theirs, ownerToken, Json("""{"status":"notAFit"}""")))
        {
            using var body = JsonDocument.Parse(await marked.Content.ReadAsStringAsync());
            Assert.Equal("notAFit", body.RootElement.GetProperty("status").GetString());
            Assert.True(
                body.RootElement.GetProperty("openedAtUtc").GetDateTimeOffset() >= body.RootElement.GetProperty("updatedAtUtc").GetDateTimeOffset(),
                "a mark on a changed application opens it again");
        }

        await AssertProblemAsync(
            await host.Send(HttpMethod.Patch, theirs, ownerToken, Json("""{"status":"hired"}""")), HttpStatusCode.BadRequest, "invalid_request");
        await AssertProblemAsync(
            await host.Send(HttpMethod.Patch, theirs, ownerToken, Json("{}")), HttpStatusCode.BadRequest, "invalid_request");
        await AssertProblemAsync(await host.Send(HttpMethod.Put, mine, ownerToken, Form()), HttpStatusCode.NotFound, "not_found");
        await AssertProblemAsync(await host.Send(HttpMethod.Put, mine, third, Form()), HttpStatusCode.NotFound, "not_found");
        await AssertProblemAsync(
            await host.Send(HttpMethod.Patch, theirs, seekerToken, Json("""{"opened":true}""")), HttpStatusCode.NotFound, "not_found");
        await AssertProblemAsync(
            await host.Send(HttpMethod.Patch, theirs, third, Json("""{"opened":true}""")), HttpStatusCode.NotFound, "not_found");
        await AssertProblemAsync(await host.Send(HttpMethod.Delete, mine, ownerToken), HttpStatusCode.NotFound, "not_found");
        await AssertProblemAsync(await host.Send(HttpMethod.Delete, mine, third), HttpStatusCode.NotFound, "not_found");
        using (var anonymous = await host.Send(HttpMethod.Delete, mine))
        {
            Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        }

        using (var withdrawn = await host.Send(HttpMethod.Delete, mine, seekerToken))
        {
            Assert.Equal(HttpStatusCode.NoContent, withdrawn.StatusCode);
        }

        using (var received = await host.Send(HttpMethod.Get, $"/api/v1/me/jobs/{job.Id}/applications", ownerToken))
        {
            Assert.Equal("""{"items":[],"totalCount":0}""", await received.Content.ReadAsStringAsync());
        }

        Assert.Empty(StoredFiles());
        using var again = await host.Send(HttpMethod.Post, $"/api/v1/jobs/{job.Slug}/applications", seekerToken, Form());
        Assert.Equal(HttpStatusCode.Created, again.StatusCode);
    }

    [Fact]
    public async Task Withdrawal_WhoseCommitFails_KeepsTheApplicationAndItsFile_AndTellsNobody()
    {
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var job = await NewJobAsync(owner);
        var sent = (await ApplyAsync(seeker, job.Slug)).Value!;

        await using (var db = CreateContext())
        {
            await Assert.ThrowsAsync<InvalidOperationException>(
                () => NewService(db, failToCommit: true).WithdrawAsync(seeker.Id, sent.Id));
        }

        await using (var db = CreateContext())
        {
            var row = await db.JobApplications.SingleAsync(application => application.Id == sent.Id);
            Assert.Equal([StoredPath(row.ResumeKey)], StoredFiles());
            Assert.False(await db.Notifications.AnyAsync(notification => notification.UserId == owner.Id
                && notification.Type == NotificationType.JobApplicationWithdrawn));
        }

        Assert.True(await WithServiceAsync(service => service.WithdrawAsync(seeker.Id, sent.Id)));
        Assert.Empty(StoredFiles());
    }

    [Fact]
    public async Task Http_DeletingAnAccount_TakesTheWithdrawalNoticesNamingIt_AndThoseItWasSent()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var leaving = await NewAccountAsync("Ruth Leaving");
        var staying = await NewAccountAsync("Sam Staying");
        var ownerToken = host.Token(userId: owner.Id);
        var job = await NewJobAsync(owner);
        foreach (var applicant in new[] { leaving, staying })
        {
            var id = await ApplyOverHttpAsync(host, applicant, job);
            using var withdrawn = await host.Send(HttpMethod.Delete, $"/api/v1/me/job-applications/{id}", host.Token(userId: applicant.Id));
            Assert.Equal(HttpStatusCode.NoContent, withdrawn.StatusCode);
        }

        var before = await InboxTextAsync();
        Assert.Contains("Ruth Leaving", before);
        Assert.Contains("Sam Staying", before);
        Assert.DoesNotContain(leaving.Id.ToString(), before);
        Assert.Equal(4, (await WithdrawalDeliveriesAsync()).Count);

        using (var deleted = await host.Send(HttpMethod.Delete, "/api/v1/me", host.Token(userId: leaving.Id)))
        {
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        }

        var after = await InboxTextAsync();
        Assert.DoesNotContain("Ruth Leaving", after);
        Assert.Contains("Sam Staying", after);
        var left = await WithdrawalDeliveriesAsync();
        Assert.Equal(2, left.Count);
        Assert.All(left, row => Assert.DoesNotContain("Ruth Leaving", row.PayloadJson));

        using (var deleted = await host.Send(HttpMethod.Delete, "/api/v1/me", ownerToken))
        {
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        }

        await using var db = CreateContext();
        Assert.False(await db.Notifications.AnyAsync(notification => notification.UserId == owner.Id
            && notification.Type == NotificationType.JobApplicationWithdrawn));
        Assert.Empty(await WithdrawalDeliveriesAsync());

        async Task<string> InboxTextAsync()
        {
            using var inbox = await host.Send(HttpMethod.Get, "/api/v1/me/notifications", ownerToken);
            Assert.Equal(HttpStatusCode.OK, inbox.StatusCode);
            return await inbox.Content.ReadAsStringAsync();
        }

        async Task<List<NotificationOutbox>> WithdrawalDeliveriesAsync()
        {
            await using var db = CreateContext();
            return (await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationWithdrawn).ToListAsync())
                .Where(row => row.PayloadJson.Contains(owner.Email!) || row.PayloadJson.Contains(owner.Id.ToString())).ToList();
        }
    }

    [Fact]
    public async Task Http_AChangeTellsTheOwnerOnlyWhenTheyHadOpenedTheVersionItReplaces_OnceAnOpening()
    {
        await using var host = await StartHostAsync("https://steeple.example");
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync("Ruth Seeker");
        var (ownerToken, seekerToken) = (host.Token(userId: owner.Id), host.Token(userId: seeker.Id));
        var job = await NewJobAsync(owner);
        var id = await ApplyOverHttpAsync(host, seeker, job);

        await ChangeAsync("Changed before anyone opened it.");
        Assert.Empty(await NoticesAsync());

        await OpenAsync();
        await ChangeAsync("Changed after it was opened.");
        var notice = Assert.Single(await NoticesAsync());
        Assert.Equal(seeker.Id, notice.NamedUserId);
        using (var payload = JsonDocument.Parse(notice.PayloadJson))
        {
            Assert.Equal(
                ["jobId", "applicationId", "jobTitle", "employerName", "applicantName", "deepLink"],
                payload.RootElement.EnumerateObject().Select(property => property.Name));
            Assert.Equal($"/posted/{job.Id}/applications/{id}", payload.RootElement.GetProperty("deepLink").GetString());
            Assert.Equal("Ruth Seeker", payload.RootElement.GetProperty("applicantName").GetString());
        }

        var work = await DeliveriesAsync();
        Assert.Equal([NotificationOutboxChannel.Email, NotificationOutboxChannel.Push], work.Select(row => row.Channel).Order());
        using (var email = JsonDocument.Parse(work.Single(row => row.Channel == NotificationOutboxChannel.Email).PayloadJson))
        {
            await using var db = CreateContext();
            var organization = await db.JobOrganizations.Where(known => known.Id == job.OrganizationId).Select(known => known.Name).SingleAsync();
            Assert.Equal(owner.Email, email.RootElement.GetProperty("toEmail").GetString());
            Assert.Equal("Application updated: Organist", email.RootElement.GetProperty("subject").GetString());
            Assert.Equal(
                $"Ruth Seeker updated their application for Organist at {organization}.\n\n"
                + "Their latest note and résumé are on Steeple, under Roles you posted.\n\n"
                + $"Read the application: https://steeple.example/?goto=%2Fposted%2F{job.Id}%2Fapplications%2F{id}",
                email.RootElement.GetProperty("textBody").GetString());
        }

        Assert.DoesNotContain("after it was opened", notice.PayloadJson + string.Concat(work.Select(row => row.PayloadJson)));
        Assert.DoesNotContain("seeker@example.org", notice.PayloadJson + string.Concat(work.Select(row => row.PayloadJson)));

        await ChangeAsync("Changed again before another opening.");
        Assert.Single(await NoticesAsync());

        await OpenAsync();
        await ChangeAsync("Changed after the second opening.");
        Assert.Equal(2, (await NoticesAsync()).Count);
        Assert.Equal(2, (await DeliveriesAsync()).Count(row => row.Channel == NotificationOutboxChannel.Email));

        async Task ChangeAsync(string note)
        {
            using var changed = await host.Send(HttpMethod.Put, $"/api/v1/me/job-applications/{id}", seekerToken, Form(note: note));
            Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        }

        async Task OpenAsync()
        {
            using var opened = await host.Send(HttpMethod.Patch, $"/api/v1/me/jobs/{job.Id}/applications/{id}", ownerToken, Json("""{"opened":true}"""));
            Assert.Equal(HttpStatusCode.OK, opened.StatusCode);
        }

        async Task<List<Notification>> NoticesAsync()
        {
            await using var db = CreateContext();
            return await db.Notifications
                .Where(notification => notification.UserId == owner.Id && notification.Type == NotificationType.JobApplicationChanged)
                .ToListAsync();
        }

        async Task<List<NotificationOutbox>> DeliveriesAsync()
        {
            await using var db = CreateContext();
            var ids = (await NoticesAsync()).Select(row => row.Id.ToString()).ToList();
            return (await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationChanged).ToListAsync())
                .Where(row => ids.Any(row.PayloadJson.Contains)).ToList();
        }
    }

    [Fact]
    public async Task Http_AChangeToAnOpenedApplication_StillSucceeds_WhenTheOwnerHasNoEmailAddress()
    {
        await using var host = await StartHostAsync("https://steeple.example");
        var owner = await NewAccountAsync(email: null);
        var seeker = await NewAccountAsync();
        var job = await NewJobAsync(owner);
        var id = await ApplyOverHttpAsync(host, seeker, job);
        using (var opened = await host.Send(
            HttpMethod.Patch, $"/api/v1/me/jobs/{job.Id}/applications/{id}", host.Token(userId: owner.Id), Json("""{"opened":true}""")))
        {
            Assert.Equal(HttpStatusCode.OK, opened.StatusCode);
        }

        using var changed = await host.Send(
            HttpMethod.Put, $"/api/v1/me/job-applications/{id}", host.Token(userId: seeker.Id), Form(note: "Changed all the same."));

        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        await using var db = CreateContext();
        Assert.Equal("Changed all the same.", await db.JobApplications.Where(row => row.Id == id).Select(row => row.Note).SingleAsync());
        var notice = await db.Notifications.SingleAsync(notification =>
            notification.UserId == owner.Id && notification.Type == NotificationType.JobApplicationChanged);
        var work = (await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationChanged).ToListAsync())
            .Where(row => row.PayloadJson.Contains(notice.Id.ToString())).ToList();
        Assert.Equal([NotificationOutboxChannel.Push], work.Select(row => row.Channel));
    }

    [Fact]
    public async Task Http_DeletingTheApplicantsAccount_TakesTheChangeNoticesNamingIt()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync("Ruth Leaving");
        var seekerToken = host.Token(userId: seeker.Id);
        var job = await NewJobAsync(owner);
        var id = await ApplyOverHttpAsync(host, seeker, job);
        using (var opened = await host.Send(
            HttpMethod.Patch, $"/api/v1/me/jobs/{job.Id}/applications/{id}", host.Token(userId: owner.Id), Json("""{"opened":true}""")))
        {
            Assert.Equal(HttpStatusCode.OK, opened.StatusCode);
        }

        using (var changed = await host.Send(HttpMethod.Put, $"/api/v1/me/job-applications/{id}", seekerToken, Form()))
        {
            Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        }

        Assert.Equal(1, await CountAsync());
        using (var deleted = await host.Send(HttpMethod.Delete, "/api/v1/me", seekerToken))
        {
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        }

        Assert.Equal(0, await CountAsync());
        await using var db = CreateContext();
        Assert.DoesNotContain(
            await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationChanged).ToListAsync(),
            row => row.PayloadJson.Contains(owner.Email!) || row.PayloadJson.Contains(owner.Id.ToString()));

        async Task<int> CountAsync()
        {
            await using var db = CreateContext();
            return await db.Notifications.CountAsync(notification =>
                notification.UserId == owner.Id && notification.Type == NotificationType.JobApplicationChanged);
        }
    }

    [Fact]
    public async Task Http_ChangeAndWithdraw_ShareTheApplyRateLimit()
    {
        await using var host = await StartHostAsync();
        var owner = await NewAccountAsync();
        var seeker = await NewAccountAsync();
        var token = host.Token(userId: seeker.Id);
        var job = await NewJobAsync(owner);
        var id = await ApplyOverHttpAsync(host, seeker, job);

        for (var attempt = 2; attempt <= 5; attempt++)
        {
            using var changed = await host.Send(HttpMethod.Put, $"/api/v1/me/job-applications/{id}", token, Form());
            Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        }

        await AssertProblemAsync(
            await host.Send(HttpMethod.Delete, $"/api/v1/me/job-applications/{id}", token), HttpStatusCode.TooManyRequests, "rate_limited");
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
        byte[]? file = null, string fileName = "my cv.pdf", string claimedType = "application/pdf", string? name = null,
        string? statementVersion = null)
    {
        var form = new MultipartFormDataContent();
        if (statementVersion is not null)
        {
            form.Add(new StringContent(statementVersion), "statementVersion");
        }

        if (name is not null)
        {
            form.Add(new StringContent(name), "name");
        }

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

    private static StringContent Json(string json) => new(json, Encoding.UTF8, "application/json");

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

    private Task<SocketHost> StartHostAsync(string? webBaseUrl = null)
    {
        var settings = new Dictionary<string, string?> { ["Jobs:PrivateDocumentRoot"] = _documentRoot };
        if (webBaseUrl is not null)
        {
            settings["Email:WebBaseUrl"] = webBaseUrl;
        }

        return SocketHost.Start(database.ConnectionString, settings: settings);
    }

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
        User applicant, string slug, string webBaseUrl = "", bool failAfterNotifying = false, string? replyEmail = null)
    {
        await using var db = CreateContext();
        var service = NewService(db, webBaseUrl, failAfterNotifying);
        return await service.ApplyAsync(
            applicant.Id, slug,
            new JobApplicationSubmission(
                "I would like to apply.", replyEmail ?? applicant.Email ?? "seeker@example.org", null, new MemoryStream(Pdf), "cv.pdf", "token"),
            remoteIp: null);
    }

    /// <summary>Runs one request's work on its own connection, as a request would.</summary>
    private async Task<T> WithServiceAsync<T>(Func<JobApplicationService, Task<T>> act, string webBaseUrl = "")
    {
        await using var db = CreateContext();
        return await act(NewService(db, webBaseUrl));
    }

    private JobApplicationService NewService(
        SteepleDbContext db, string webBaseUrl = "", bool failAfterNotifying = false, bool failToCommit = false)
    {
        var transactions = new EfServiceTransaction(db, NullLogger<EfServiceTransaction>.Instance);
        var dispatcher = new NotificationDispatcher(
            new EfNotificationRepository(db), new SilentAnalytics(), TimeProvider.System,
            Options.Create(new EmailOptions { WebBaseUrl = webBaseUrl }), transactions);
        var applications = new EfJobApplicationRepository(db);
        return new JobApplicationService(
            new EfJobRepository(db),
            applications,
            Documents(),
            new JobApplicationRemoval(applications, Documents(), new EfNotificationRepository(db)),
            failAfterNotifying ? new FailsAfterNotifying(dispatcher) : dispatcher,
            dispatcher,
            new PassingTurnstile(),
            new SilentAnalytics(),
            failToCommit ? new FailsToCommit(transactions) : transactions,
            TimeProvider.System,
            NullLogger<JobApplicationService>.Instance);
    }

    private static JobApplicationSubmission Changed(byte[]? file = null) =>
        new("A changed note.", "changed@example.org", null, file is null ? null : new MemoryStream(file), "new cv.pdf", null);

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

    /// <summary>The confirmation emails written for <paramref name="applicant"/>'s applications.</summary>
    private static async Task<List<NotificationOutbox>> ConfirmationsAsync(SteepleDbContext db, User applicant)
    {
        var sent = await db.JobApplications.Where(application => application.ApplicantUserId == applicant.Id)
            .Select(application => application.Id.ToString()).ToListAsync();
        var rows = await db.NotificationOutbox.Where(row => row.Kind == NotificationType.JobApplicationSent).ToListAsync();
        return rows.Where(row => (applicant.Email is { } email && row.PayloadJson.Contains(email))
            || sent.Any(id => row.PayloadJson.Contains(id))).ToList();
    }

    private async Task<User> NewAccountAsync(string displayName = "Applying Test", bool agreed = true, string? email = "")
    {
        var account = new User
        {
            Id = Guid.NewGuid(), DisplayName = displayName, Email = email == "" ? $"{Guid.NewGuid():N}@example.com" : email,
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

    private sealed class FailsToCommit(IServiceTransaction inner) : IServiceTransaction
    {
        public Task<T> RunAsync<T>(Func<Task<T>> operation, CancellationToken ct = default) =>
            inner.RunAsync<T>(
                async () =>
                {
                    await operation();
                    throw new InvalidOperationException("The commit failed.");
                },
                ct);

        public Task RunAsync(Func<Task> operation, CancellationToken ct = default) =>
            RunAsync(async () =>
            {
                await operation();
                return true;
            }, ct);

        public Task AfterCommitAsync(Func<Task> action) => inner.AfterCommitAsync(action);
    }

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
