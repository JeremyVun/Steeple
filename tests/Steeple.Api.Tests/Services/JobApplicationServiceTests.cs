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
        Assert.Equal(["put", "add", "notify", "email"], scenario.Order);
    }

    [Fact]
    public async Task Apply_AnswersTheApplicantsViewOfIt_InTheFrozenWireShape()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var application = (await scenario.ApplyAsync(job.Slug, Form())).Value!;

        var json = JsonSerializer.SerializeToElement(application, Web);
        Assert.Equal(
            ["id", "appliedAtUtc", "applicantName", "replyEmail", "note", "resume", "openedAtUtc", "updatedAtUtc", "listed", "job"],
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
    public async Task Apply_WithATypedName_ShowsTheEmployerThatName_AndLeavesTheAccountsAlone()
    {
        var scenario = new Scenario();
        var seeker = scenario.Applications.Users.Single(user => user.Id == Seeker);
        seeker.DisplayName = "k7x2m9qp4z";
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Name = "  Ruth Seeker  " });

        Assert.Null(result.Error);
        Assert.Equal("Ruth Seeker", Assert.Single(scenario.Applications.Rows).ApplicantName);
        var sent = Assert.Single(scenario.Notifications.Sent);
        Assert.Equal("Ruth Seeker", JsonSerializer.SerializeToElement(sent.Payload, Web).GetProperty("applicantName").GetString());
        Assert.StartsWith("Ruth Seeker applied for Youth Minister", sent.Email!.TextBody);
        Assert.Equal("k7x2m9qp4z", seeker.DisplayName);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("Ruth\nSeeker")]
    [InlineData("Ruth\r\nSeeker")]
    [InlineData("Ruth\rSeeker")]
    public async Task Apply_WithANameThatIsBlankOrHasALineBreak_Is422OnName(string name)
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Name = name });

        Assert.Equal(JobPostingErrorCodes.ValidationFailed, result.Error!.Code);
        Assert.Equal(new Dictionary<string, string[]> { ["name"] = ["Enter your name."] }, Errors(result));
        Assert.Empty(scenario.Applications.Rows);
    }

    [Fact]
    public async Task Apply_WithANameOfAHundredCharacters_IsTaken_AndOneMoreIsNot()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var other = scenario.SeedJob();

        var longest = await scenario.ApplyAsync(job.Slug, Form() with { Name = new string('r', JobApplicationService.MaxNameLength) });
        var tooLong = await scenario.ApplyAsync(other.Slug, Form() with { Name = new string('r', JobApplicationService.MaxNameLength + 1) });

        Assert.Null(longest.Error);
        Assert.Equal(["Enter your name."], Errors(tooLong)["name"]);
    }

    [Fact]
    public async Task Apply_EmailsTheApplicantOnce_AtTheAccountsAddress_NotTheReplyAddress()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        await scenario.ApplyAsync(job.Slug, Form() with
        {
            Note = "A private note.", ReplyEmail = "ruth@elsewhere.example", ResumeFileName = "secret-name.pdf",
        });

        var row = scenario.Applications.Rows[0];
        var (to, kind, email, deepLink, about) = Assert.Single(scenario.Emails.Sent);
        Assert.Equal(("ruth@example.org", NotificationType.JobApplicationSent, $"/applied?role={job.Slug}", row.Id), (to, kind, deepLink, about));
        Assert.Equal("Application sent: Youth Minister at Round Chapel", email.Subject);
        Assert.Equal(
            "You applied for Youth Minister at Round Chapel on November 21, 2026.\n\n"
            + "Round Chapel has your note and résumé. If they want to talk, they will email ruth@elsewhere.example.",
            email.TextBody);
        Assert.Null(email.HtmlBody);
        Assert.DoesNotContain("A private note.", email.Subject + email.TextBody);
        Assert.DoesNotContain("secret-name", email.Subject + email.TextBody);
    }

    [Fact]
    public async Task Apply_DatesTheConfirmationInNewYork()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        scenario.Clock.Advance(TimeSpan.FromHours(10));

        await scenario.ApplyAsync(job.Slug, Form());

        Assert.StartsWith("You applied for Youth Minister at Round Chapel on November 21, 2026.", Assert.Single(scenario.Emails.Sent).Email.TextBody);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public async Task Apply_ByAnAccountWithNoEmailAddress_SendsNoConfirmation_AndStillApplies(string? email)
    {
        var scenario = new Scenario();
        scenario.Applications.Users.Single(user => user.Id == Seeker).Email = email;
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form());

        Assert.Null(result.Error);
        Assert.Single(scenario.Notifications.Sent);
        Assert.Empty(scenario.Emails.Sent);
    }

    [Fact]
    public async Task Apply_ThatIsRefused_SendsNoConfirmation()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        await scenario.ApplyAsync(job.Slug, Form());
        scenario.Emails.Sent.Clear();

        var again = await scenario.ApplyAsync(job.Slug, Form());
        var unfinished = await scenario.ApplyAsync(scenario.SeedJob("Organist").Slug, Form() with { Note = null });

        Assert.Equal(JobApplicationErrorCodes.AlreadyApplied, again.Error?.Code);
        Assert.Equal(JobPostingErrorCodes.ValidationFailed, unfinished.Error?.Code);
        Assert.Empty(scenario.Emails.Sent);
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
        Assert.Equal(
            ["jobId", "organizationId", "resumeType", "statementVersion"], props.EnumerateObject().Select(property => property.Name));
        Assert.Equal((job.Id, "pdf"), (props.GetProperty("jobId").GetGuid(), props.GetProperty("resumeType").GetString()));
        Assert.Equal(JsonValueKind.Null, props.GetProperty("statementVersion").ValueKind);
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
        Assert.Empty(scenario.Emails.Sent);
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
    [InlineData(null, "Write a note.")]
    [InlineData("   ", "Write a note.")]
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
    [InlineData(null, "Enter an email address for replies.")]
    [InlineData(" ", "Enter an email address for replies.")]
    [InlineData("ruth", "Enter a valid email address.")]
    [InlineData("ruth@localhost", "Enter a valid email address.")]
    [InlineData("ruth@example.", "Enter a valid email address.")]
    [InlineData("ruth smith@example.org", "Enter a valid email address.")]
    [InlineData("Ruth <ruth@example.org>", "Enter a valid email address.")]
    [InlineData("ruth@example.org, sam@example.org", "Enter a valid email address.")]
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
        Assert.Equal(["Add your résumé."], Errors(result)["resume"]);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_WithAnEmptyFile_Is422OnResume()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Resume = new MemoryStream() });

        Assert.Equal(["That file is empty. Choose another file."], Errors(result)["resume"]);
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
        Assert.Equal(["That file is over 5 MB. Choose a smaller one."], Errors(result)["resume"]);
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

        const string message = "That file isn’t a PDF or Word document.";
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
    public async Task Apply_ToARoleThatAsksForAgreement_StoresTheVersionAgreedTo()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(statementOfFaith: true);

        var result = await scenario.ApplyAsync(job.Slug, Form() with { StatementVersion = $" {JobStatement.CurrentVersion} " });

        Assert.Null(result.Error);
        Assert.Equal(JobStatement.CurrentVersion, Assert.Single(scenario.Applications.Rows).StatementVersion);
        Assert.DoesNotContain("statementVersion", JsonSerializer.Serialize(result.Value, Web), StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Apply_ToARoleThatAsksForAgreement_WithoutTheVersion_Is422AffirmationRequired(string? version)
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(statementOfFaith: true);

        var result = await scenario.ApplyAsync(job.Slug, Form() with { StatementVersion = version });

        Assert.Equal(
            (JobPostingErrorCodes.AffirmationRequired, "To apply, you need to agree with this statement."),
            (result.Error!.Code, result.Error.Detail));
        Assert.Equal(JobStatement.CurrentVersion, result.Error.Extensions!["statementVersion"]);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_ToARoleThatAsksForAgreement_WithAnotherVersion_Is400InvalidStatement()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(statementOfFaith: true);

        var result = await scenario.ApplyAsync(job.Slug, Form() with { StatementVersion = "2025-01-01" });

        Assert.Equal(
            (JobPostingErrorCodes.InvalidStatement, "The statement of faith has changed. Reload the page and read it again."),
            (result.Error!.Code, result.Error.Detail));
        Assert.Equal(JobStatement.CurrentVersion, result.Error.Extensions!["statementVersion"]);
        scenario.AssertNothingStored();
    }

    [Fact]
    public async Task Apply_ToARoleThatAsksForAgreement_NamesTheFieldsToFixBeforeTheStatement()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(statementOfFaith: true);

        var result = await scenario.ApplyAsync(job.Slug, Form() with { Note = " ", StatementVersion = null });

        Assert.Equal(["note"], Errors(result).Keys);
    }

    [Theory]
    [InlineData(false, null)]
    [InlineData(false, "2025-01-01")]
    [InlineData(null, null)]
    [InlineData(null, "anything")]
    public async Task Apply_ToARoleThatDoesNotAsk_IgnoresTheVersion_AndStoresNone(bool? statementOfFaith, string? version)
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(statementOfFaith: statementOfFaith);

        var result = await scenario.ApplyAsync(job.Slug, Form() with { StatementVersion = version });

        Assert.Null(result.Error);
        Assert.Null(Assert.Single(scenario.Applications.Rows).StatementVersion);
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
            ["id", "appliedAtUtc", "applicantName", "replyEmail", "note", "extra", "resume", "status", "openedAtUtc", "updatedAtUtc"],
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
    public async Task AccountCleanup_ClosesItsRoles_AndDeletesWhatItSentAndReceived_FilesBeforeRows_ThenItsWithdrawalNotices()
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
        Assert.Equal(
            ["close", "delete-files", "delete-notifications", "delete-notifications", "delete-emails", "delete-rows", "delete-involving"],
            scenario.Order);
        Assert.Equal([(NotificationType.JobApplicationWithdrawn, Owner)], scenario.Inbox.DeletedInvolving);
        Assert.Equal(
            [(NotificationType.JobApplicationReceived, "applicationId"), (NotificationType.JobApplicationChanged, "applicationId")],
            scenario.Inbox.Deleted.Select(deleted => (deleted.Type, deleted.Property)));
        Assert.All(scenario.Inbox.Deleted, deleted => Assert.Equal(new[] { received, sent }.Order(), deleted.Ids.Order()));
        var (kind, emailedAbout) = Assert.Single(scenario.Inbox.DeletedEmails);
        Assert.Equal(NotificationType.JobApplicationSent, kind);
        Assert.Equal(new[] { received, sent }.Order(), emailedAbout.Order());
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

    [Fact]
    public async Task Change_ReplacesWhatWasSent_KeepsTheFileWhenNoneIsSent_AndKeepsOpenedAndTheMark()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var row = scenario.Applications.Rows[0];
        var key = row.ResumeKey;
        row.Status = JobApplicationStatus.Contacted;
        row.OpenedAtUtc = Now;
        scenario.Clock.Advance(TimeSpan.FromHours(2));
        var notified = scenario.Notifications.Sent.Count;
        var emailed = scenario.Emails.Sent.Count;

        var changed = await scenario.Service.ChangeAsync(Seeker, sent.Id, new JobApplicationSubmission(
            " A better note. ", "ruth@elsewhere.example", """{"startDate":"March"}""", null, null, null, Name: "Ruth S."));

        Assert.Null(changed.Error);
        Assert.Equal(("A better note.", "ruth@elsewhere.example", "Ruth S.", """{"startDate":"March"}"""),
            (row.Note, row.ApplicantEmail, row.ApplicantName, row.Extra));
        Assert.Equal((key, JobApplicationStatus.Contacted, (DateTimeOffset?)Now, (DateTimeOffset?)Now.AddHours(2)),
            (row.ResumeKey, row.Status, row.OpenedAtUtc, row.UpdatedAtUtc));
        Assert.Equal([key], scenario.Documents.Files.Keys);
        Assert.Equal((notified + 1, emailed), (scenario.Notifications.Sent.Count, scenario.Emails.Sent.Count));
        Assert.Equal(("Ruth S.", (DateTimeOffset?)Now, (DateTimeOffset?)Now.AddHours(2)),
            (changed.Value!.ApplicantName, changed.Value.OpenedAtUtc, changed.Value.UpdatedAtUtc));
        Assert.Single(scenario.Analytics.Events, e => e.Name == "job_application_changed");
    }

    [Fact]
    public async Task Change_WithANewFile_StoresItThenDeletesTheOldOneOnlyAfterTheSave()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var oldKey = scenario.Applications.Rows[0].ResumeKey;
        scenario.Order.Clear();
        var word = ResumeFileRuleTests.Fixture("sample.docx");

        var changed = await scenario.Service.ChangeAsync(
            Seeker, sent.Id, Form() with { Resume = new MemoryStream(word), ResumeFileName = "New CV.docx" });

        Assert.Null(changed.Error);
        var row = scenario.Applications.Rows[0];
        Assert.NotEqual(oldKey, row.ResumeKey);
        Assert.Matches(new Regex($"^resumes/{row.Id}/[0-9a-f]{{32}}$"), row.ResumeKey);
        Assert.Equal(("New CV.docx", ResumeFileRule.DocxContentType, word.Length),
            (row.ResumeFileName, row.ResumeContentType, row.ResumeSizeBytes));
        Assert.Equal([row.ResumeKey], scenario.Documents.Files.Keys);
        Assert.Equal(["put", "save", "delete-files"], scenario.Order);
        Assert.Equal(new JobResumeDto("New CV.docx", ResumeFileRule.DocxContentType, word.Length), changed.Value!.Resume);
    }

    [Fact]
    public async Task Change_WhoseSaveFails_KeepsTheOldFile_AndRemovesTheNewOne()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var oldKey = scenario.Applications.Rows[0].ResumeKey;
        scenario.Applications.SaveFails = true;

        await Assert.ThrowsAsync<InvalidOperationException>(() => scenario.Service.ChangeAsync(Seeker, sent.Id, Form()));

        Assert.Equal([oldKey], scenario.Documents.Files.Keys);
        Assert.DoesNotContain(scenario.Analytics.Events, e => e.Name == "job_application_changed");
    }

    [Fact]
    public async Task Change_IsCheckedAsApplying_WithoutTheStatementOrTurnstile_AndTheResumeOptional()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(statementOfFaith: true);
        var sent = (await scenario.ApplyAsync(job.Slug, Form() with { StatementVersion = JobStatement.CurrentVersion })).Value!;
        scenario.Turnstile.Passes = false;

        var refused = await scenario.Service.ChangeAsync(Seeker, sent.Id, new JobApplicationSubmission(
            "", "not an address", null, new MemoryStream([]), "empty.pdf", null, Name: ""));
        var kept = await scenario.Service.ChangeAsync(Seeker, sent.Id, new JobApplicationSubmission(
            "Still keen.", "ruth@example.org", null, null, null, null));

        Assert.Equal(["name", "note", "replyEmail", "resume"], Errors(refused).Keys.Order(StringComparer.Ordinal));
        Assert.Equal(["That file is empty. Choose another file."], Errors(refused)["resume"]);
        Assert.Null(kept.Error);
        Assert.Equal(("Still keen.", "Ruth Seeker"), (kept.Value!.Note, kept.Value.ApplicantName));
    }

    [Fact]
    public async Task Change_IsAllowedWhateverTheRolesStatus_ButOnlyToItsSender()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        job.Status = JobStatus.Closed;
        var filesBefore = scenario.Documents.Files.Count;

        var byOwner = await scenario.Service.ChangeAsync(Owner, sent.Id, Form());
        var byStranger = await scenario.Service.ChangeAsync(Stranger, sent.Id, Form());
        var unknown = await scenario.Service.ChangeAsync(Seeker, Guid.NewGuid(), Form());
        var bySender = await scenario.Service.ChangeAsync(Seeker, sent.Id, Form() with { Resume = null });

        Assert.All([byOwner, byStranger, unknown], result =>
            Assert.Equal((JobPostingErrorCodes.NotFound, "Application not found."), (result.Error?.Code, result.Error?.Detail)));
        Assert.Equal(filesBefore, scenario.Documents.Files.Count);
        Assert.Null(bySender.Error);
        Assert.False(bySender.Value!.Listed);
    }

    [Fact]
    public async Task Change_ToTheVersionTheOwnerOpened_TellsThemOnce_NamingTheSender_WithoutTheNoteAddressOrFile()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(true, null));
        scenario.Clock.Advance(TimeSpan.FromHours(1));
        var emailed = scenario.Emails.Sent.Count;
        scenario.Order.Clear();

        var changed = await scenario.Service.ChangeAsync(Seeker, sent.Id, Form() with
        {
            Note = "A private new note.", ReplyEmail = "ruth@elsewhere.example",
            Resume = new MemoryStream(ResumeFileRuleTests.Fixture("sample.docx")), ResumeFileName = "secret-name.docx",
        });

        Assert.Null(changed.Error);
        Assert.Equal(["put", "save", "delete-files", "notify"], scenario.Order);
        Assert.Equal(emailed, scenario.Emails.Sent.Count);
        var notice = scenario.Notifications.Sent[^1];
        Assert.Equal(NotificationType.JobApplicationChanged, notice.Type);
        Assert.Equal([new NotificationRecipient(Owner, "owner@example.org", Seeker)], notice.Recipients);
        var payload = JsonSerializer.SerializeToElement(notice.Payload, Web);
        Assert.Equal(
            ["jobId", "applicationId", "jobTitle", "employerName", "applicantName", "deepLink"],
            payload.EnumerateObject().Select(property => property.Name));
        Assert.Equal($"/posted/{job.Id}/applications/{sent.Id}", payload.GetProperty("deepLink").GetString());
        Assert.Equal(("Youth Minister", "Round Chapel", "Ruth Seeker"),
            (payload.GetProperty("jobTitle").GetString(), payload.GetProperty("employerName").GetString(),
                payload.GetProperty("applicantName").GetString()));
        Assert.Equal(
            new EmailContent(
                "Application updated: Youth Minister",
                "Ruth Seeker updated their application for Youth Minister at Round Chapel.\n\n"
                + "Their latest note and résumé are on Steeple, under Roles you posted."),
            notice.Email);
        var everything = payload.GetRawText() + notice.Email!.Subject + notice.Email.TextBody;
        Assert.DoesNotContain("A private new note.", everything);
        Assert.DoesNotContain("elsewhere", everything);
        Assert.DoesNotContain("secret-name", everything);
    }

    [Fact]
    public async Task Change_ToAnApplicationNeverOpened_SendsNothing()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var (notified, emailed) = (scenario.Notifications.Sent.Count, scenario.Emails.Sent.Count);

        var changed = await scenario.Service.ChangeAsync(Seeker, sent.Id, Form() with { Resume = null });

        Assert.Null(changed.Error);
        Assert.Equal((notified, emailed), (scenario.Notifications.Sent.Count, scenario.Emails.Sent.Count));
    }

    [Fact]
    public async Task Change_SendsOneNoticeForEachOpening_HoweverManyChangesFollowIt()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var open = new MarkJobApplicationRequest(true, null);
        int Changes() => scenario.Notifications.Sent.Count(notice => notice.Type == NotificationType.JobApplicationChanged);
        async Task ChangeLaterAsync()
        {
            scenario.Clock.Advance(TimeSpan.FromMinutes(5));
            Assert.Null((await scenario.Service.ChangeAsync(Seeker, sent.Id, Form() with { Resume = null })).Error);
        }

        await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, open);
        await ChangeLaterAsync();
        await ChangeLaterAsync();
        Assert.Equal(1, Changes());

        scenario.Clock.Advance(TimeSpan.FromMinutes(5));
        await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, open);
        await ChangeLaterAsync();
        Assert.Equal(2, Changes());
    }

    [Fact]
    public async Task Change_ToAnApplicationOpenedAtTheMomentOfTheLastChange_CountsAsOpened()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var row = scenario.Applications.Rows[0];
        row.UpdatedAtUtc = Now;
        row.OpenedAtUtc = Now;

        await scenario.Service.ChangeAsync(Seeker, sent.Id, Form() with { Resume = null });

        Assert.Equal(NotificationType.JobApplicationChanged, scenario.Notifications.Sent[^1].Type);
    }

    [Fact]
    public async Task Change_WithdrawnBeforeItsNoticeIsWritten_TellsNobody()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(true, null));
        scenario.Clock.Advance(TimeSpan.FromHours(1));
        scenario.Applications.AfterSave = () => scenario.Applications.Rows.Clear();

        var changed = await scenario.Service.ChangeAsync(Seeker, sent.Id, Form() with { Resume = null });

        Assert.Null(changed.Error);
        Assert.DoesNotContain(scenario.Notifications.Sent, notice => notice.Type == NotificationType.JobApplicationChanged);
    }

    [Fact]
    public async Task Change_WhenTheOwnerCannotBeTold_IsStillDone()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(true, null));
        scenario.Clock.Advance(TimeSpan.FromHours(1));
        scenario.Notifications.Fails = true;

        var changed = await scenario.Service.ChangeAsync(Seeker, sent.Id, Form() with { Note = "Changed anyway.", Resume = null });

        Assert.Null(changed.Error);
        Assert.Equal(("Changed anyway.", (DateTimeOffset?)Now.AddHours(1)), (changed.Value!.Note, changed.Value.UpdatedAtUtc));
        Assert.Equal("Changed anyway.", scenario.Applications.Rows[0].Note);
        Assert.Single(scenario.Analytics.Events, e => e.Name == "job_application_changed");
    }

    [Fact]
    public async Task Withdraw_DeletesItsRowsThenItsFile_TellsTheOwnerNamingTheSender_AndThePersonMayApplyAgain()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var key = scenario.Applications.Rows[0].ResumeKey;
        scenario.Order.Clear();

        var withdrawn = await scenario.Service.WithdrawAsync(Seeker, sent.Id);

        Assert.True(withdrawn);
        Assert.Empty(scenario.Applications.Rows);
        Assert.Equal([key], scenario.Documents.Deleted);
        Assert.Equal(["notify", "delete-notifications", "delete-notifications", "delete-emails", "delete-rows", "delete-files"], scenario.Order);
        Assert.Equal(
            [(NotificationType.JobApplicationReceived, "applicationId", sent.Id), (NotificationType.JobApplicationChanged, "applicationId", sent.Id)],
            scenario.Inbox.Deleted.Select(deleted => (deleted.Type, deleted.Property, Assert.Single(deleted.Ids))));
        Assert.Equal(NotificationType.JobApplicationSent, scenario.Inbox.DeletedEmails[0].Kind);
        var notice = scenario.Notifications.Sent[^1];
        Assert.Equal(NotificationType.JobApplicationWithdrawn, notice.Type);
        Assert.Equal([new NotificationRecipient(Owner, "owner@example.org", Seeker)], notice.Recipients);
        var payload = JsonSerializer.SerializeToElement(notice.Payload, Web);
        Assert.Equal(["jobId", "jobTitle", "employerName", "applicantName", "deepLink"],
            payload.EnumerateObject().Select(property => property.Name));
        Assert.Equal($"/posted/{job.Id}/applications", payload.GetProperty("deepLink").GetString());
        Assert.Equal(
            new EmailContent(
                "Application withdrawn: Youth Minister",
                "Ruth Seeker withdrew their application for Youth Minister at Round Chapel.\n\n"
                + "Their note and résumé are no longer on Steeple."),
            notice.Email);
        Assert.DoesNotContain("ruth@example.org", payload.GetRawText() + notice.Email!.TextBody);
        Assert.DoesNotContain("I would like to apply.", payload.GetRawText() + notice.Email.TextBody);
        Assert.Single(scenario.Analytics.Events, e => e.Name == "job_application_withdrawn");
        Assert.Null((await scenario.ApplyAsync(job.Slug, Form())).Error);
    }

    [Fact]
    public async Task Withdraw_WhenTheFileCannotBeDeletedAfterwards_IsStillDone()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        scenario.Documents.DeleteFails = true;

        Assert.True(await scenario.Service.WithdrawAsync(Seeker, sent.Id));

        Assert.Empty(scenario.Applications.Rows);
        Assert.Single(scenario.Documents.Files);
        Assert.Single(scenario.Analytics.Events, e => e.Name == "job_application_withdrawn");
    }

    [Fact]
    public async Task Withdraw_ByAnyoneButItsSender_OrTwice_IsNotFound_AndSendsNothing()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var notified = scenario.Notifications.Sent.Count;

        Assert.False(await scenario.Service.WithdrawAsync(Owner, sent.Id));
        Assert.False(await scenario.Service.WithdrawAsync(Stranger, sent.Id));
        Assert.Single(scenario.Applications.Rows);
        Assert.True(await scenario.Service.WithdrawAsync(Seeker, sent.Id));
        Assert.False(await scenario.Service.WithdrawAsync(Seeker, sent.Id));

        Assert.Equal(notified + 1, scenario.Notifications.Sent.Count);
    }

    [Fact]
    public async Task Mark_OpenedIsSetOnce_AndAStatusAlsoMarksItOpened()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var row = scenario.Applications.Rows[0];

        var opened = await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(true, null));
        scenario.Clock.Advance(TimeSpan.FromHours(1));
        var again = await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(true, null));
        var contacted = await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(null, "contacted"));
        await scenario.Service.ChangeAsync(Seeker, sent.Id, Form() with { Resume = null });
        scenario.Clock.Advance(TimeSpan.FromHours(1));
        var notAFit = await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(null, "notAFit"));

        Assert.Equal(("new", (DateTimeOffset?)Now), (opened.Value!.Status, opened.Value.OpenedAtUtc));
        Assert.Equal((DateTimeOffset?)Now, again.Value!.OpenedAtUtc);
        Assert.Equal(("contacted", (DateTimeOffset?)Now), (contacted.Value!.Status, contacted.Value.OpenedAtUtc));
        Assert.Equal(("notAFit", (DateTimeOffset?)Now.AddHours(2)), (notAFit.Value!.Status, notAFit.Value.OpenedAtUtc));
        Assert.Equal(JobApplicationStatus.NotAFit, row.Status);
        Assert.Equal(
            ["contacted", "notAFit"],
            scenario.Analytics.Events.Where(e => e.Name == "job_application_status_set")
                .Select(e => JsonSerializer.SerializeToElement(e.Payload, Web).GetProperty("status").GetString()));
    }

    [Fact]
    public async Task Mark_OpensAChangedApplicationAgain_OnlyWhileItIsUnread_AndNeverMovesBack()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        var row = scenario.Applications.Rows[0];
        var open = new MarkJobApplicationRequest(true, null);

        await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, open);
        scenario.Clock.Advance(TimeSpan.FromHours(1));
        var changed = (await scenario.Service.ChangeAsync(Seeker, sent.Id, Form() with { Resume = null })).Value!;
        scenario.Clock.Advance(TimeSpan.FromHours(1));
        var reopened = (await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, open)).Value!;
        scenario.Clock.Advance(TimeSpan.FromHours(1));
        var again = (await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(null, "contacted"))).Value!;

        Assert.Equal(((DateTimeOffset?)Now, (DateTimeOffset?)Now.AddHours(1)), (changed.OpenedAtUtc, changed.UpdatedAtUtc));
        Assert.Equal(((DateTimeOffset?)Now.AddHours(2), (DateTimeOffset?)Now.AddHours(1)), (reopened.OpenedAtUtc, reopened.UpdatedAtUtc));
        Assert.Equal(((DateTimeOffset?)Now.AddHours(2), "contacted"), (again.OpenedAtUtc, again.Status));

        row.UpdatedAtUtc = Now.AddHours(9);
        var behind = (await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, open)).Value!;
        Assert.Equal((DateTimeOffset?)Now.AddHours(9), behind.OpenedAtUtc);
    }

    [Fact]
    public async Task Mark_IsTheOwnersOnly_AndABodyWithNothingToDoIsRefused()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var other = scenario.SeedJob("Organist");
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;

        var bySeeker = await scenario.Service.MarkAsync(Seeker, job.Id, sent.Id, new MarkJobApplicationRequest(true, null));
        var wrongRole = await scenario.Service.MarkAsync(Owner, other.Id, sent.Id, new MarkJobApplicationRequest(true, null));
        var nothing = await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(false, null));
        var unknownStatus = await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(true, "hired"));

        Assert.Equal(JobPostingErrorCodes.NotFound, bySeeker.Error?.Code);
        Assert.Equal(JobPostingErrorCodes.NotFound, wrongRole.Error?.Code);
        Assert.Equal(JobPostingErrorCodes.InvalidRequest, nothing.Error?.Code);
        Assert.Equal(JobPostingErrorCodes.InvalidRequest, unknownStatus.Error?.Code);
        Assert.Null(scenario.Applications.Rows[0].OpenedAtUtc);
    }

    [Fact]
    public async Task TheApplicantsViewNeverCarriesTheEmployersMark()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob();
        var sent = (await scenario.ApplyAsync(job.Slug, Form())).Value!;
        await scenario.Service.MarkAsync(Owner, job.Id, sent.Id, new MarkJobApplicationRequest(null, "notAFit"));

        var mine = JsonSerializer.Serialize(await scenario.Service.GetMineAsync(Seeker), Web);

        Assert.DoesNotContain("notAFit", mine);
        Assert.DoesNotContain("\"status\"", mine);
        Assert.Contains("\"openedAtUtc\":\"2026-11-21T15:00:00+00:00\"", mine);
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
        public RecordingEmails Emails { get; }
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
            Emails = new RecordingEmails(Order);
            Inbox = new RecordingInbox(Order);
            Applications.Users.AddRange(
            [
                new User { Id = Owner, DisplayName = "Olive Owner", Email = "owner@example.org" },
                new User { Id = Seeker, DisplayName = "Ruth Seeker", Email = "ruth@example.org" },
                new User { Id = Stranger, DisplayName = "Sam Stranger", Email = "sam@example.org" },
            ]);
            var removal = new JobApplicationRemoval(Applications, Documents, Inbox);
            Service = new JobApplicationService(
                Jobs, Applications, Documents, removal, Notifications, Emails, Turnstile, Analytics,
                new PassThroughServiceTransaction(), Clock, NullLogger<JobApplicationService>.Instance);
            Cleanup = new JobAccountCleanup(Applications, removal, Inbox, new PassThroughServiceTransaction(), Clock);
        }

        public Task<JobPostingResult<MyJobApplicationDto>> ApplyAsync(
            string slug, JobApplicationSubmission form, Guid? caller = null, string? remoteIp = null) =>
            Service.ApplyAsync(caller ?? Seeker, slug, form, remoteIp);

        public Job SeedJob(string title = "Youth Minister", Guid? owner = null, bool? statementOfFaith = null)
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
                StatementOfFaith = statementOfFaith,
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
            Assert.Empty(Emails.Sent);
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

        public bool SaveFails { get; set; }

        public Task<bool> IsSenderAsync(Guid applicationId, Guid applicantUserId, CancellationToken ct = default) =>
            Task.FromResult(Rows.Any(row => row.Id == applicationId && row.ApplicantUserId == applicantUserId));

        /// <summary>Runs after the next save, as another request's withdrawal would between a change and its notice.</summary>
        public Action? AfterSave { get; set; }

        public Task<JobApplication?> LockSentAsync(Guid applicationId, Guid applicantUserId, CancellationToken ct = default) =>
            Task.FromResult(Rows.FirstOrDefault(row => row.Id == applicationId && row.ApplicantUserId == applicantUserId));

        public Task<JobApplication?> LockReceivedAsync(
            Guid applicationId, Guid jobId, Guid ownerUserId, CancellationToken ct = default) =>
            Task.FromResult(Rows.FirstOrDefault(row =>
                row.Id == applicationId && row.JobId == jobId && row.Job!.Organization!.OwnerUserId == ownerUserId));

        public Task SaveChangesAsync(CancellationToken ct = default)
        {
            if (SaveFails)
            {
                throw new InvalidOperationException("The save failed.");
            }

            order.Add("save");
            var after = AfterSave;
            AfterSave = null;
            after?.Invoke();
            return Task.CompletedTask;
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
        public List<(NotificationType Kind, IReadOnlyCollection<Guid> Ids)> DeletedEmails { get; } = [];
        public List<(NotificationType Type, Guid UserId)> DeletedInvolving { get; } = [];

        public Task DeleteAboutAsync(
            NotificationType type, string payloadProperty, IReadOnlyCollection<Guid> ids, CancellationToken ct = default)
        {
            order.Add("delete-notifications");
            Deleted.Add((type, payloadProperty, ids));
            return Task.CompletedTask;
        }

        public Task DeleteEmailsAboutAsync(NotificationType kind, IReadOnlyCollection<Guid> aboutIds, CancellationToken ct = default)
        {
            order.Add("delete-emails");
            DeletedEmails.Add((kind, aboutIds));
            return Task.CompletedTask;
        }

        public Task DeleteInvolvingAsync(NotificationType type, Guid userId, CancellationToken ct = default)
        {
            order.Add("delete-involving");
            DeletedInvolving.Add((type, userId));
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

    private sealed class RecordingEmails(List<string> order) : IEmailOutbox
    {
        public List<(string To, NotificationType Kind, EmailContent Email, string DeepLink, Guid About)> Sent { get; } = [];

        public Task EnqueueAsync(
            string toEmail, NotificationType kind, EmailContent email, string deepLink, Guid aboutId, CancellationToken ct = default)
        {
            order.Add("email");
            Sent.Add((toEmail, kind, email, deepLink, aboutId));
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
