using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging.Abstractions;

namespace Steeple.Api.Tests.Services;

public class JobApplicationServiceTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 21, 15, 0, 0, TimeSpan.Zero);
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
    private static readonly Guid Owner = Guid.Parse("11111111-1111-4111-8111-111111111111");
    private static readonly Guid Seeker = Guid.Parse("22222222-2222-4222-8222-222222222222");
    private static readonly Guid Stranger = Guid.Parse("33333333-3333-4333-8333-333333333333");

    [Fact]
    public async Task Apply_StoresTheFileThenTheRow_WithTheAccountsNameAndTheAddressGiven()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with
        {
            Note = "  I have led a youth group for five years.  ", ReplyEmail = " ruth@elsewhere.example ",
            ResumeFileName = @"C:\docs\Ruth CV.pdf",
        });

        Assert.Null(result.Error);
        var row = Assert.Single(scenario.Applications.Rows);
        Assert.Equal((job.Id, Seeker, "Ruth Seeker", "ruth@elsewhere.example", "I have led a youth group for five years."),
            (row.JobId, row.ApplicantUserId, row.ApplicantName, row.ApplicantEmail, row.Note));
        Assert.Equal(("Ruth CV.pdf", "application/pdf", Pdf.Length, "{}", Now),
            (row.ResumeFileName, row.ResumeContentType, row.ResumeSizeBytes, row.Extra, row.CreatedAtUtc));
        Assert.Matches(new Regex($"^resumes/{row.Id}/[0-9a-f]{{32}}$"), row.ResumeKey);
        var stored = Assert.Single(scenario.Documents.Files);
        Assert.Equal((row.ResumeKey, "application/pdf"), (stored.Key, stored.Value.ContentType));
        Assert.Equal(Pdf, stored.Value.Bytes);
        Assert.Equal(["put", "add", "notify"], scenario.Order);
    }

    [Fact]
    public async Task Apply_AnswersTheApplicantsViewOfIt_InTheFrozenWireShape()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var application = (await scenario.ApplyAsync(job.Slug, Form())).Value!;

        var json = JsonSerializer.SerializeToElement(application, Web);
        Assert.Equal(
            ["id", "appliedAtUtc", "replyEmail", "resume", "listed", "job"],
            json.EnumerateObject().Select(property => property.Name));
        Assert.Equal(
            ["fileName", "contentType", "sizeBytes"],
            json.GetProperty("resume").EnumerateObject().Select(property => property.Name));
        Assert.Equal(scenario.Applications.Rows[0].Id, application.Id);
        Assert.Equal((Now, "ruth@example.org", true), (application.AppliedAtUtc, application.ReplyEmail, application.Listed));
        Assert.Equal(new JobResumeDto("cv.pdf", "application/pdf", Pdf.Length), application.Resume);
        Assert.Equal((job.Slug, "Youth Minister", "Round Chapel"),
            (application.Job.Slug, application.Job.Title, application.Job.Employer.Name));
        Assert.DoesNotContain(job.Id.ToString(), json.GetRawText());
    }

    [Fact]
    public async Task Apply_TellsTheRolesOwnerOnce_AndTheEmailCarriesNoNoteAddressOrFileName()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        await scenario.ApplyAsync(job.Slug, Form() with { Note = "A private note.", ResumeFileName = "secret-name.pdf" });

        var sent = Assert.Single(scenario.Notifications.Sent);
        var row = scenario.Applications.Rows[0];
        Assert.Equal([new NotificationRecipient(Owner, "owner@example.org")], sent.Recipients);
        Assert.Equal(NotificationType.JobApplicationReceived, sent.Type);
        var payload = JsonSerializer.SerializeToElement(sent.Payload, Web);
        Assert.Equal(
            ["jobId", "applicationId", "jobTitle", "employerName", "applicantName", "deepLink"],
            payload.EnumerateObject().Select(property => property.Name));
        Assert.Equal($"/posted/{job.Id}/applications/{row.Id}", payload.GetProperty("deepLink").GetString());
        Assert.Equal(("Youth Minister", "Round Chapel", "Ruth Seeker"),
            (payload.GetProperty("jobTitle").GetString(), payload.GetProperty("employerName").GetString(),
                payload.GetProperty("applicantName").GetString()));
        Assert.Equal("New application: Youth Minister", sent.Email!.Subject);
        Assert.Contains("Ruth Seeker applied for Youth Minister at Round Chapel.", sent.Email.TextBody);
        var everything = sent.Email.Subject + sent.Email.TextBody + sent.Email.HtmlBody + payload.GetRawText();
        Assert.DoesNotContain("A private note.", everything);
        Assert.DoesNotContain("ruth@example.org", everything);
        Assert.DoesNotContain("secret-name", everything);
    }

    [Fact]
    public async Task Apply_OwnerWithNoEmailAddress_StillGetsTheInboxRow()
    {
        var scenario = new Scenario();
        scenario.Applications.Users.Single(user => user.Id == Owner).Email = null;
        var job = scenario.SeedJob();

        await scenario.ApplyAsync(job.Slug, Form());

        Assert.Equal([new NotificationRecipient(Owner, null)], Assert.Single(scenario.Notifications.Sent).Recipients);
    }

    [Fact]
    public async Task Apply_RecordsOneEvent_WithNoNoteNameOrAddressInIt()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        await scenario.ApplyAsync(job.Slug, Form());

        var (name, payload) = Assert.Single(scenario.Analytics.Events);
        Assert.Equal("job_application_submitted", name);
        var props = JsonSerializer.SerializeToElement(payload, Web);
        Assert.Equal(["jobId", "organizationId", "resumeType"], props.EnumerateObject().Select(property => property.Name));
        Assert.Equal((job.Id, "pdf"), (props.GetProperty("jobId").GetGuid(), props.GetProperty("resumeType").GetString()));
    }

    [Theory]
    [InlineData("unknown")]
    [InlineData("closed")]
    [InlineData("expired")]
    [InlineData("takenDown")]
    public async Task Apply_RoleThatIsNotListed_Is404_AndStoresNothing(string state)
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var slug = job.Slug;
        switch (state)
        {
            case "unknown": slug = "no-such-role-000000"; break;
            case "closed": job.Status = JobStatus.Closed; job.ClosedAtUtc = Now.AddDays(-1); break;
            case "expired": job.ExpiresAtUtc = Now; break;
            default: job.TakenDownAtUtc = Now.AddDays(-1); break;
        }

        var result = await scenario.ApplyAsync(slug, Form());

        Assert.Equal((JobPostingErrorCodes.NotFound, "Role not found."), (result.Error!.Code, result.Error.Detail));
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_ByADeletedAccount_Is404()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        scenario.Applications.Users.Single(user => user.Id == Seeker).DeletedAtUtc = Now.AddMinutes(-1);

        var result = await scenario.ApplyAsync(job.Slug, Form());

        Assert.Equal(JobPostingErrorCodes.NotFound, result.Error!.Code);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_ToOnesOwnRole_Is422OwnRole()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form(), caller: Owner);

        Assert.Equal(JobApplicationErrorCodes.OwnRole, result.Error!.Code);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_ASecondTime_Is409AlreadyApplied_AndKeepsTheFirst()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        await scenario.ApplyAsync(job.Slug, Form());

        var again = await scenario.ApplyAsync(job.Slug, Form() with { Note = "A second note." });

        Assert.Equal(JobApplicationErrorCodes.AlreadyApplied, again.Error!.Code);
        Assert.Equal("I would like to apply.", Assert.Single(scenario.Applications.Rows).Note);
        Assert.Single(scenario.Documents.Files);
        Assert.Single(scenario.Notifications.Sent);
    }

    [Fact]
    public async Task Apply_LosingARaceWithOnesOwnOtherRequest_Is409_AndItsFileIsDeleted()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        scenario.Applications.AddLosesTheRace = true;

        var result = await scenario.ApplyAsync(job.Slug, Form());

        Assert.Equal(JobApplicationErrorCodes.AlreadyApplied, result.Error!.Code);
        Assert.Empty(scenario.Documents.Files);
        Assert.Single(scenario.Documents.Deleted);
        Assert.Empty(scenario.Analytics.Events);
    }

    [Fact]
    public async Task Apply_WhenTheNotificationCannotBeWritten_DeletesTheFile_AndFails()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        scenario.Notifications.Fails = true;

        await Assert.ThrowsAsync<InvalidOperationException>(() => scenario.ApplyAsync(job.Slug, Form()));

        Assert.Empty(scenario.Documents.Files);
        Assert.Single(scenario.Documents.Deleted);
        Assert.Empty(scenario.Analytics.Events);
    }

    [Fact]
    public async Task Apply_TurnstileRefusal_Is403_BeforeAnythingIsRead()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        scenario.Turnstile.Passes = false;

        var result = await scenario.ApplyAsync(job.Slug, Form() with { TurnstileToken = "spent" }, remoteIp: "203.0.113.9");

        Assert.Equal(JobPostingErrorCodes.TurnstileFailed, result.Error!.Code);
        Assert.Equal(("spent", "203.0.113.9"), scenario.Turnstile.Seen);
        scenario.AssertNothingStored();
    }

    [Theory]
    [InlineData(null, "Write a note to the employer.")]
    [InlineData("   ", "Write a note to the employer.")]
    public async Task Apply_WithoutANote_Is422OnNote(string? note, string message)
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Note = note });

        Assert.Equal([message], Errors(result)["note"]);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_NoteOf4000CharactersIsTaken_AndOf4001IsRefused()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var tooLong = await scenario.ApplyAsync(job.Slug, Form() with { Note = new string('n', 4001) });
        var atLimit = await scenario.ApplyAsync(job.Slug, Form() with { Note = new string('n', 4000) });

        Assert.Equal(["Keep your note to 4,000 characters or fewer."], Errors(tooLong)["note"]);
        Assert.Null(atLimit.Error);
    }

    [Theory]
    [InlineData(null, "Give an email address the employer can reply to.")]
    [InlineData(" ", "Give an email address the employer can reply to.")]
    [InlineData("ruth", "That doesn't look like an email address. Check it.")]
    [InlineData("ruth@localhost", "That doesn't look like an email address. Check it.")]
    [InlineData("ruth@example.", "That doesn't look like an email address. Check it.")]
    [InlineData("ruth smith@example.org", "That doesn't look like an email address. Check it.")]
    [InlineData("Ruth <ruth@example.org>", "That doesn't look like an email address. Check it.")]
    [InlineData("ruth@example.org, sam@example.org", "That doesn't look like an email address. Check it.")]
    public async Task Apply_WithoutAUsableReplyAddress_Is422OnReplyEmail(string? replyEmail, string message)
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { ReplyEmail = replyEmail });

        Assert.Equal([message], Errors(result)["replyEmail"]);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_ReplyAddressLongerThanItsColumn_IsRefused()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { ReplyEmail = new string('a', 243) + "@example.org" });

        Assert.Contains("replyEmail", Errors(result).Keys);
    }

    [Fact]
    public async Task Apply_WithNoFile_Is422OnResume()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Resume = null, ResumeFileName = null });

        Assert.Equal(JobPostingErrorCodes.ValidationFailed, result.Error!.Code);
        Assert.Equal(["Attach your résumé."], Errors(result)["resume"]);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_WithAnEmptyFile_Is422OnResume()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Resume = new MemoryStream() });

        Assert.Equal(["That file is empty. Choose your résumé again."], Errors(result)["resume"]);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_WithAFileOneByteOverFiveMegabytes_Is422OnResume_AndStopsReadingThere()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var upload = new CountingStream(PdfOfLength(ResumeFileRule.MaxBytes + 4096));

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Resume = upload });

        Assert.Equal(JobPostingErrorCodes.ValidationFailed, result.Error!.Code);
        Assert.Equal(["That file is larger than 5 MB. Choose a smaller one."], Errors(result)["resume"]);
        Assert.Equal(ResumeFileRule.MaxBytes + 1, upload.BytesRead);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_WithAFileOfExactlyFiveMegabytes_IsTaken()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Resume = new MemoryStream(PdfOfLength(ResumeFileRule.MaxBytes)) });

        Assert.Null(result.Error);
        Assert.Equal(ResumeFileRule.MaxBytes, scenario.Applications.Rows[0].ResumeSizeBytes);
    }

    [Fact]
    public async Task Apply_WithAPictureNamedAsAPdf_Is422UnsupportedFile_SaidOnResume()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with
        {
            Resume = new MemoryStream(ResumeFileRuleTests.Fixture("picture.png")), ResumeFileName = "cv.pdf",
        });

        const string message = "That file isn't a PDF or a Word document. Choose a PDF, .docx or .doc file.";
        Assert.Equal((JobApplicationErrorCodes.UnsupportedFile, message), (result.Error!.Code, result.Error.Detail));
        var errors = Assert.IsAssignableFrom<IReadOnlyDictionary<string, string[]>>(result.Error.Extensions!["errors"]);
        Assert.Equal([message], Assert.Single(errors).Value);
        Assert.Equal("resume", errors.Keys.Single());
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_WithTheWrongFileAndAnotherFieldToFix_Is422ValidationFailedNamingBoth()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with
        {
            Note = "", Resume = new MemoryStream(ResumeFileRuleTests.Fixture("picture.png")),
        });

        Assert.Equal(JobPostingErrorCodes.ValidationFailed, result.Error!.Code);
        Assert.Equal(["note", "resume"], Errors(result).Keys.Order());
    }

    [Theory]
    [InlineData("sample.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx")]
    [InlineData("sample.doc", "application/msword", "doc")]
    public async Task Apply_WithAWordFile_StoresItUnderItsOwnType(string file, string contentType, string resumeType)
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        // The name claims a PDF; the bytes decide.
        var result = await scenario.ApplyAsync(job.Slug, Form() with
        {
            Resume = new MemoryStream(ResumeFileRuleTests.Fixture(file)), ResumeFileName = "cv.pdf",
        });

        Assert.Null(result.Error);
        Assert.Equal((contentType, "cv." + resumeType),
            (scenario.Applications.Rows[0].ResumeContentType, scenario.Applications.Rows[0].ResumeFileName));
        Assert.Equal(contentType, scenario.Documents.Files.Single().Value.ContentType);
        Assert.Contains($"\"resumeType\":\"{resumeType}\"", JsonSerializer.Serialize(scenario.Analytics.Events.Single().Payload, Web));
    }

    [Fact]
    public async Task Apply_KeepsExtraAnswersByQuestionId_AndDropsBlankOnes()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        await scenario.ApplyAsync(job.Slug, Form() with { Extra = """{"startDate":" From January. ","blank":"  ","skipped":null}""" });

        Assert.Equal("""{"startDate":"From January."}""", scenario.Applications.Rows[0].Extra);
    }

    [Theory]
    [InlineData("not json")]
    [InlineData("[\"a\"]")]
    [InlineData("{\"count\":3}")]
    [InlineData("{\"nested\":{\"a\":\"b\"}}")]
    public async Task Apply_ExtraThatIsNotAnObjectOfText_Is400InvalidRequest(string extra)
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Extra = extra });

        Assert.Equal(JobPostingErrorCodes.InvalidRequest, result.Error!.Code);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_ExtraAnswerLongerThanTheLimit_Is422OnExtra()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var extra = JsonSerializer.Serialize(new Dictionary<string, string> { ["startDate"] = new string('x', 2001) });

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Extra = extra });

        Assert.Equal(["Keep each answer to 2,000 characters or fewer."], Errors(result)["extra"]);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Mine_ListsWhatTheCallerSent_NewestFirst_AndSaysWhichRolesLeftTheBoard()
    {
        var scenario = new Scenario();
        var open = scenario.SeedJob("Youth Minister");
        var closed = scenario.SeedJob("Organist");
        var others = scenario.SeedJob("Sexton");
        await scenario.ApplyAsync(closed.Slug, Form());
        scenario.Clock.Advance(TimeSpan.FromDays(2));
        await scenario.ApplyAsync(open.Slug, Form() with { ReplyEmail = "second@example.org" });
        await scenario.ApplyAsync(others.Slug, Form(), caller: Stranger);
        closed.Status = JobStatus.Closed;
        closed.ClosedAtUtc = scenario.Clock.GetUtcNow();

        var mine = await scenario.Service.GetMineAsync(Seeker);

        Assert.Equal(["Youth Minister", "Organist"], mine.Items.Select(item => item.Job.Title));
        Assert.Equal([true, false], mine.Items.Select(item => item.Listed));
        Assert.Equal([Now.AddDays(2), Now], mine.Items.Select(item => item.AppliedAtUtc));
        Assert.Equal("second@example.org", mine.Items[0].ReplyEmail);
        Assert.Equal(["items"], JsonSerializer.SerializeToElement(mine, Web).EnumerateObject().Select(property => property.Name));
        Assert.Equal((Seeker, JobApplicationService.MyApplicationsCap), scenario.Applications.ByApplicantCall);
    }

    [Fact]
    public async Task Received_GivesTheOwnerEveryApplication_NewestFirst_InTheFrozenWireShape()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        await scenario.ApplyAsync(job.Slug, Form() with { Extra = """{"startDate":"From January."}""" });
        scenario.Clock.Advance(TimeSpan.FromHours(3));
        await scenario.ApplyAsync(job.Slug, Form() with { Note = "Second." }, caller: Stranger);

        var received = (await scenario.Service.GetReceivedAsync(Owner, job.Id))!;

        Assert.Equal(2, received.TotalCount);
        Assert.Equal(["Sam Stranger", "Ruth Seeker"], received.Items.Select(item => item.ApplicantName));
        var first = received.Items[1];
        Assert.Equal(("ruth@example.org", "I would like to apply.", "From January."),
            (first.ReplyEmail, first.Note, first.Extra["startDate"]));
        Assert.Equal(new JobResumeDto("cv.pdf", "application/pdf", Pdf.Length), first.Resume);
        var json = JsonSerializer.SerializeToElement(received, Web);
        Assert.Equal(["items", "totalCount"], json.EnumerateObject().Select(property => property.Name));
        Assert.Equal(
            ["id", "appliedAtUtc", "applicantName", "replyEmail", "note", "extra", "resume"],
            json.GetProperty("items")[0].EnumerateObject().Select(property => property.Name));
        Assert.Equal((job.Id, JobApplicationService.ReceivedCap), scenario.Applications.ForJobCall);
    }

    [Fact]
    public async Task Received_ForAnyoneButTheOwner_IsNull_EvenTheApplicant()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        await scenario.ApplyAsync(job.Slug, Form());

        Assert.Null(await scenario.Service.GetReceivedAsync(Seeker, job.Id));
        Assert.Null(await scenario.Service.GetReceivedAsync(Stranger, job.Id));
        Assert.Null(await scenario.Service.GetReceivedAsync(Owner, Guid.NewGuid()));
        Assert.Null(scenario.Applications.ForJobCall);
    }

    [Fact]
    public async Task Resume_OpensForTheApplicantAndTheOwner_AndForNobodyElse()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var id = (await scenario.ApplyAsync(job.Slug, Form())).Value!.Id;

        await using var applicants = (await scenario.Service.OpenResumeAsync(Seeker, id))!.Content;
        var owners = await scenario.Service.OpenResumeAsync(Owner, id);
        var strangers = await scenario.Service.OpenResumeAsync(Stranger, id);
        var unknown = await scenario.Service.OpenResumeAsync(Owner, Guid.NewGuid());

        Assert.Equal(Pdf, ((MemoryStream)applicants).ToArray());
        Assert.Equal(("application/pdf", "cv.pdf", true), (owners!.ContentType, owners.FileName, owners.Inline));
        Assert.Null(strangers);
        Assert.Null(unknown);
        Assert.Equal(2, scenario.Documents.Opened);
    }

    [Fact]
    public async Task Resume_ThatIsAWordFile_IsToBeSaved_NotOpened()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var id = (await scenario.ApplyAsync(job.Slug, Form() with
        {
            Resume = new MemoryStream(ResumeFileRuleTests.Fixture("sample.docx")), ResumeFileName = "cv.docx",
        })).Value!.Id;

        var resume = await scenario.Service.OpenResumeAsync(Owner, id);

        Assert.Equal((ResumeFileRule.DocxContentType, "cv.docx", false), (resume!.ContentType, resume.FileName, resume.Inline));
    }

    [Fact]
    public async Task Resume_WhoseFileIsGone_IsNull()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var id = (await scenario.ApplyAsync(job.Slug, Form())).Value!.Id;
        scenario.Documents.Files.Clear();

        Assert.Null(await scenario.Service.OpenResumeAsync(Owner, id));
    }

    [Fact]
    public async Task AccountCleanup_ClosesItsRoles_AndDeletesWhatItSentAndReceived_FilesBeforeRows()
    {
        var scenario = new Scenario();
        var owned = scenario.SeedJob("Youth Minister");
        var elsewhere = scenario.SeedJob("Organist", owner: Stranger);
        var received = (await scenario.ApplyAsync(owned.Slug, Form())).Value!.Id;
        var sent = (await scenario.ApplyAsync(elsewhere.Slug, Form(), caller: Owner)).Value!.Id;
        var unrelated = (await scenario.ApplyAsync(elsewhere.Slug, Form())).Value!.Id;
        scenario.Order.Clear();

        await scenario.Cleanup.RemoveAsync(Owner);

        Assert.Equal([unrelated], scenario.Applications.Rows.Select(row => row.Id));
        Assert.Equal([scenario.Applications.Rows[0].ResumeKey], scenario.Documents.Files.Keys);
        Assert.Equal(2, scenario.Documents.Deleted.Count);
        Assert.Equal(["close", "delete-files", "delete-notifications", "delete-rows"], scenario.Order);
        var (type, property, about) = Assert.Single(scenario.Inbox.Deleted);
        Assert.Equal((NotificationType.JobApplicationReceived, "applicationId"), (type, property));
        Assert.Equal(new[] { received, sent }.Order(), about.Order());
        Assert.Equal((JobStatus.Closed, Now), (owned.Status, owned.ClosedAtUtc));
        Assert.Equal(JobStatus.Open, elsewhere.Status);
        Assert.DoesNotContain(scenario.Applications.Rows, row => row.Id == received || row.Id == sent);
    }

    [Fact]
    public async Task AccountCleanup_WhenTheFilesCannotBeDeleted_KeepsTheRows()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        await scenario.ApplyAsync(job.Slug, Form());
        scenario.Documents.DeleteFails = true;

        await Assert.ThrowsAsync<IOException>(() => scenario.Cleanup.RemoveAsync(Owner));

        Assert.Single(scenario.Applications.Rows);
        Assert.Empty(scenario.Inbox.Deleted);
    }

    private static readonly byte[] Pdf = ResumeFileRuleTests.Fixture("sample.pdf");

    private static JobApplicationSubmission Form() =>
        new("I would like to apply.", "ruth@example.org", null, new MemoryStream(Pdf), "cv.pdf", "token");

    private static byte[] PdfOfLength(int length)
    {
        var bytes = new byte[length];
        "%PDF-1.4\n"u8.CopyTo(bytes);
        return bytes;
    }

    private static IReadOnlyDictionary<string, string[]> Errors(JobPostingResult<MyJobApplicationDto> result)
    {
        Assert.Equal(JobPostingErrorCodes.ValidationFailed, result.Error?.Code);
        Assert.Equal("Some details are missing or need changing.", result.Error!.Detail);
        return Assert.IsAssignableFrom<IReadOnlyDictionary<string, string[]>>(result.Error.Extensions!["errors"]);
    }

    private sealed class Scenario
    {
        public List<string> Order { get; } = [];
        public FakeJobs Jobs { get; } = new();
        public FakeApplications Applications { get; }
        public MemoryDocuments Documents { get; }
        public RecordingNotifications Notifications { get; }
        public StubTurnstile Turnstile { get; } = new();
        public RecordingAnalytics Analytics { get; } = new();
        public SteppableClock Clock { get; } = new(Now);
        public JobApplicationService Service { get; }
        public JobAccountCleanup Cleanup { get; }
        public RecordingInbox Inbox { get; }

        public Scenario()
        {
            Applications = new FakeApplications(Jobs, Order);
            Documents = new MemoryDocuments(Order);
            Notifications = new RecordingNotifications(Order);
            Inbox = new RecordingInbox(Order);
            Applications.Users.AddRange(
            [
                new User { Id = Owner, DisplayName = "Olive Owner", Email = "owner@example.org" },
                new User { Id = Seeker, DisplayName = "Ruth Seeker", Email = "ruth@example.org" },
                new User { Id = Stranger, DisplayName = "Sam Stranger", Email = "sam@example.org" },
            ]);
            Service = new JobApplicationService(
                Jobs, Applications, Documents, Notifications, Turnstile, Analytics, new PassThroughServiceTransaction(),
                Clock, NullLogger<JobApplicationService>.Instance);
            Cleanup = new JobAccountCleanup(
                Applications, new JobApplicationRemoval(Applications, Documents, Inbox), new PassThroughServiceTransaction(), Clock);
        }

        public Task<JobPostingResult<MyJobApplicationDto>> ApplyAsync(
            string slug, JobApplicationSubmission form, Guid? caller = null, string? remoteIp = null) =>
            Service.ApplyAsync(caller ?? Seeker, slug, form, remoteIp);

        public Job SeedJob(string title = "Youth Minister", Guid? owner = null)
        {
            var organization = new JobOrganization
            {
                Id = Guid.NewGuid(), OwnerUserId = owner ?? Owner, Name = "Round Chapel", Kind = JobEmployerKind.Church,
            };
            var id = Guid.NewGuid();
            var job = new Job
            {
                Id = id, OrganizationId = organization.Id, Organization = organization,
                Slug = JobSlug.For(title, organization.Name, id), Title = title, RoleType = JobRoleType.Youth,
                Employment = JobEmployment.FullTime, IsRemote = true, Summary = "A role.", Status = JobStatus.Open,
                PublishedAtUtc = Now.AddDays(-3), ExpiresAtUtc = Now + JobListingRule.OpenFor,
                CreatedAtUtc = Now.AddDays(-3), UpdatedAtUtc = Now.AddDays(-3),
            };
            Jobs.All.Add(job);
            return job;
        }

        public void AssertNothingStored()
        {
            Assert.Empty(Applications.Rows);
            Assert.Empty(Documents.Files);
            Assert.Empty(Notifications.Sent);
            Assert.Empty(Analytics.Events);
        }
    }

    private sealed class FakeJobs : IJobRepository
    {
        public List<Job> All { get; } = [];

        public Task<ListedJobs> GetListedAsync(DateTimeOffset now, int limit, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<Job?> FindListedBySlugAsync(string slug, DateTimeOffset now, CancellationToken ct = default) =>
            Task.FromResult(All.FirstOrDefault(job => job.Slug == slug && JobListingRule.IsListed(job, now)));

        public Task<IReadOnlyList<ListedJobAddress>> GetListedAddressesAsync(DateTimeOffset now, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    private sealed class FakeApplications(FakeJobs jobs, List<string> order) : IJobApplicationRepository
    {
        public List<User> Users { get; } = [];
        public List<JobApplication> Rows { get; } = [];
        public bool AddLosesTheRace { get; set; }
        public (Guid Applicant, int Limit)? ByApplicantCall { get; private set; }
        public (Guid Job, int Limit)? ForJobCall { get; private set; }

        public Task<User?> FindActiveUserAsync(Guid userId, CancellationToken ct = default) =>
            Task.FromResult(Users.FirstOrDefault(user => user.Id == userId && user.DeletedAtUtc is null));

        public Task<bool> HasAppliedAsync(Guid jobId, Guid applicantUserId, CancellationToken ct = default) =>
            Task.FromResult(Rows.Any(row => row.JobId == jobId && row.ApplicantUserId == applicantUserId));

        public Task AddAsync(JobApplication application, CancellationToken ct = default)
        {
            if (AddLosesTheRace)
            {
                throw new DuplicateJobApplicationException(new InvalidOperationException("23505"));
            }

            order.Add("add");
            application.Job = jobs.All.Single(job => job.Id == application.JobId);
            Rows.Add(application);
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<JobApplication>> GetByApplicantAsync(Guid applicantUserId, int limit, CancellationToken ct = default)
        {
            ByApplicantCall = (applicantUserId, limit);
            return Task.FromResult<IReadOnlyList<JobApplication>>(
                Rows.Where(row => row.ApplicantUserId == applicantUserId).OrderByDescending(row => row.CreatedAtUtc).Take(limit).ToList());
        }

        public Task<bool> OwnsJobAsync(Guid jobId, Guid ownerUserId, CancellationToken ct = default) =>
            Task.FromResult(jobs.All.Any(job => job.Id == jobId && job.Organization!.OwnerUserId == ownerUserId));

        public Task<(IReadOnlyList<JobApplication> Applications, int TotalCount)> GetForJobAsync(
            Guid jobId, int limit, CancellationToken ct = default)
        {
            ForJobCall = (jobId, limit);
            var received = Rows.Where(row => row.JobId == jobId).OrderByDescending(row => row.CreatedAtUtc).ToList();
            return Task.FromResult<(IReadOnlyList<JobApplication>, int)>((received.Take(limit).ToList(), received.Count));
        }

        public Task<JobApplication?> FindForPartyAsync(Guid applicationId, Guid userId, CancellationToken ct = default) =>
            Task.FromResult(Rows.FirstOrDefault(row =>
                row.Id == applicationId && (row.ApplicantUserId == userId || row.Job!.Organization!.OwnerUserId == userId)));

        public Task<int> CloseOwnedJobsAsync(Guid ownerUserId, DateTimeOffset now, CancellationToken ct = default)
        {
            order.Add("close");
            var open = jobs.All.Where(job => job.Organization!.OwnerUserId == ownerUserId && job.Status == JobStatus.Open).ToList();
            foreach (var job in open)
            {
                job.Status = JobStatus.Closed;
                job.ClosedAtUtc = now;
            }

            return Task.FromResult(open.Count);
        }

        public Task<IReadOnlyList<StoredResume>> GetResumesOfAccountAsync(Guid userId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<StoredResume>>(
                Rows.Where(row => row.ApplicantUserId == userId || row.Job!.Organization!.OwnerUserId == userId)
                    .Select(row => new StoredResume(row.Id, row.ResumeKey)).ToList());

        public Task DeleteAsync(IReadOnlyCollection<Guid> applicationIds, CancellationToken ct = default)
        {
            order.Add("delete-rows");
            Rows.RemoveAll(row => applicationIds.Contains(row.Id));
            return Task.CompletedTask;
        }
    }

    private sealed class MemoryDocuments(List<string> order) : IPrivateDocumentStore
    {
        public Dictionary<string, (byte[] Bytes, string ContentType)> Files { get; } = [];
        public List<string> Deleted { get; } = [];
        public bool DeleteFails { get; set; }
        public int Opened { get; private set; }

        public Task PutAsync(string key, byte[] bytes, string contentType, CancellationToken ct = default)
        {
            order.Add("put");
            Files.Add(key, (bytes, contentType));
            return Task.CompletedTask;
        }

        public Task<Stream?> OpenReadAsync(string key, CancellationToken ct = default)
        {
            if (!Files.TryGetValue(key, out var file))
            {
                return Task.FromResult<Stream?>(null);
            }

            Opened++;
            return Task.FromResult<Stream?>(new MemoryStream(file.Bytes));
        }

        public Task DeleteAsync(IReadOnlyList<string> keys, CancellationToken ct = default)
        {
            if (DeleteFails)
            {
                throw new IOException("The file store is down.");
            }

            order.Add("delete-files");
            foreach (var key in keys)
            {
                Files.Remove(key);
                Deleted.Add(key);
            }

            return Task.CompletedTask;
        }
    }

    private sealed class RecordingInbox(List<string> order) : INotificationRepository
    {
        public List<(NotificationType Type, string Property, IReadOnlyCollection<Guid> Ids)> Deleted { get; } = [];

        public Task DeleteAboutAsync(
            NotificationType type, string payloadProperty, IReadOnlyCollection<Guid> ids, CancellationToken ct = default)
        {
            order.Add("delete-notifications");
            Deleted.Add((type, payloadProperty, ids));
            return Task.CompletedTask;
        }

        public Task AddRangeAsync(
            IReadOnlyList<Notification> notifications, IReadOnlyList<NotificationOutbox> deliveries, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<NotificationOutbox>> ClaimDueAsync(
            DateTimeOffset nowUtc, int limit, TimeSpan lease, CancellationToken ct = default) => throw new NotSupportedException();

        public Task MarkDeliveredAsync(Guid id, DateTimeOffset deliveredAtUtc, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task RecordFailureAsync(
            Guid id, string error, DateTimeOffset nextAttemptAtUtc, DateTimeOffset? failedAtUtc, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<Notification>> GetPageAsync(
            Guid userId, DateTimeOffset? beforeCreatedAtUtc, Guid? beforeId, int limit, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task MarkReadAsync(Guid userId, IReadOnlyList<Guid> ids, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    private sealed class RecordingNotifications(List<string> order) : INotificationDispatcher
    {
        public bool Fails { get; set; }
        public List<(IReadOnlyList<NotificationRecipient> Recipients, NotificationType Type, object Payload, EmailContent? Email)> Sent { get; } = [];

        public Task NotifyAsync(
            IReadOnlyList<NotificationRecipient> recipients, NotificationType type, object payload, EmailContent? email,
            CancellationToken ct = default)
        {
            if (Fails)
            {
                throw new InvalidOperationException("The inbox row could not be written.");
            }

            order.Add("notify");
            Sent.Add((recipients, type, payload, email));
            return Task.CompletedTask;
        }
    }

    private sealed class StubTurnstile : ITurnstileVerifier
    {
        public bool Passes { get; set; } = true;
        public (string? Token, string? RemoteIp)? Seen { get; private set; }

        public Task<bool> VerifyAsync(string? token, string? remoteIp, CancellationToken ct = default)
        {
            Seen = (token, remoteIp);
            return Task.FromResult(Passes);
        }
    }

    private sealed class RecordingAnalytics : IAnalyticsSink
    {
        public List<(string Name, object? Payload)> Events { get; } = [];

        public Task TrackAsync(string eventType, object? payload = null, string? sessionId = null, CancellationToken ct = default)
        {
            Events.Add((eventType, payload));
            return Task.CompletedTask;
        }
    }

    private sealed class SteppableClock(DateTimeOffset now) : TimeProvider
    {
        private DateTimeOffset _now = now;

        public override DateTimeOffset GetUtcNow() => _now;

        public void Advance(TimeSpan by) => _now += by;
    }

    private sealed class CountingStream(byte[] bytes) : MemoryStream(bytes)
    {
        public long BytesRead { get; private set; }

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            var read = await base.ReadAsync(buffer, cancellationToken);
            BytesRead += read;
            return read;
        }
    }
}
