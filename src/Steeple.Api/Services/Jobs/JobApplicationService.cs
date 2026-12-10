using System.Net.Mail;
using System.Security.Cryptography;
using System.Text.Json;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <inheritdoc cref="IJobApplicationService" />
public sealed class JobApplicationService(
    IJobRepository jobs,
    IJobApplicationRepository applications,
    IPrivateDocumentStore documents,
    JobApplicationRemoval removal,
    INotificationDispatcher notifications,
    IEmailOutbox emails,
    ITurnstileVerifier turnstile,
    IAnalyticsSink analytics,
    IServiceTransaction transactions,
    TimeProvider clock,
    ILogger<JobApplicationService> logger) : IJobApplicationService
{
    public const int MaxNoteLength = 4000;

    /// <summary>The longest name an applicant may type in place of the account's.</summary>
    public const int MaxNameLength = 100;

    /// <summary>The longest reply address stored (<c>job_applications.ApplicantEmail</c>).</summary>
    public const int MaxEmailLength = 254;

    /// <summary>The most applications <c>GET /me/job-applications</c> returns, newest first.</summary>
    public const int MyApplicationsCap = 200;

    /// <summary>The most applications <c>GET /me/jobs/{id}/applications</c> returns, newest first.</summary>
    public const int ReceivedCap = 500;

    private const string ResumeKeyPrefix = "resumes";

    /// <inheritdoc />
    public async Task<JobPostingResult<MyJobApplicationDto>> ApplyAsync(
        Guid callerId, string slug, JobApplicationSubmission submission, string? remoteIp, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow();
        if (!await turnstile.VerifyAsync(submission.TurnstileToken, remoteIp, ct).ConfigureAwait(false))
        {
            return Fail(JobPostingErrorCodes.TurnstileFailed, "Turnstile verification failed.");
        }

        // A role that left the board answers exactly as one that never existed.
        if (await jobs.FindListedBySlugAsync(slug, now, ct).ConfigureAwait(false) is not { } job
            || await applications.FindActiveUserAsync(callerId, ct).ConfigureAwait(false) is not { } applicant)
        {
            return Fail(JobPostingErrorCodes.NotFound, "Role not found.");
        }

        var ownerId = job.Organization!.OwnerUserId;
        if (ownerId == callerId)
        {
            return Fail(JobApplicationErrorCodes.OwnRole, "This is your own role, so you can't apply for it.");
        }

        if (await applications.HasAppliedAsync(job.Id, callerId, ct).ConfigureAwait(false))
        {
            return AlreadyApplied();
        }

        var (form, formProblem) = await ReadFormAsync(submission, resumeRequired: true, ct).ConfigureAwait(false);
        if (formProblem is not null)
        {
            return JobPostingResult<MyJobApplicationDto>.Fail(formProblem);
        }

        var resume = form!.Resume!;
        var asksStatement = job.StatementOfFaith == true;
        if (asksStatement
            && JobStatement.Problem(submission.StatementVersion, "To apply, you need to agree with this statement.") is { } statementProblem)
        {
            return JobPostingResult<MyJobApplicationDto>.Fail(statementProblem);
        }

        var owner = await applications.FindActiveUserAsync(ownerId, ct).ConfigureAwait(false);
        var id = Guid.NewGuid();
        var application = new JobApplication
        {
            Id = id,
            JobId = job.Id,
            ApplicantUserId = callerId,
            ApplicantName = form.Name ?? applicant.DisplayName,
            ApplicantEmail = form.ReplyEmail,
            Note = form.Note,
            ResumeKey = NewResumeKey(id),
            ResumeFileName = resume.FileName,
            ResumeContentType = resume.ContentType,
            ResumeSizeBytes = form.ResumeBytes.Length,
            Extra = form.Extra,
            StatementVersion = asksStatement ? JobStatement.CurrentVersion : null,
            CreatedAtUtc = now,
        };

        // The file goes first: a row must never point at a résumé that is not there.
        await documents.PutAsync(application.ResumeKey, form.ResumeBytes, resume.ContentType, ct).ConfigureAwait(false);
        try
        {
            await transactions.RunAsync(
                async () =>
                {
                    await applications.AddAsync(application, ct).ConfigureAwait(false);
                    await notifications.NotifyAsync(
                        [new NotificationRecipient(ownerId, owner?.Email)],
                        NotificationType.JobApplicationReceived,
                        new
                        {
                            jobId = job.Id,
                            applicationId = id,
                            jobTitle = job.Title,
                            employerName = job.Organization.Name,
                            applicantName = application.ApplicantName,
                            deepLink = $"/posted/{job.Id}/applications/{id}",
                        },
                        ReceivedEmail(application, job),
                        ct).ConfigureAwait(false);

                    // The account's address, which the sign-in provider vouched for; the typed reply address is not.
                    if (!string.IsNullOrWhiteSpace(applicant.Email))
                    {
                        await emails.EnqueueAsync(
                            applicant.Email, NotificationType.JobApplicationSent, SentEmail(application, job),
                            $"/applied?role={job.Slug}", id, ct).ConfigureAwait(false);
                    }
                },
                ct).ConfigureAwait(false);
        }
        catch (Exception exception)
        {
            await DeleteOrphanAsync(application.ResumeKey).ConfigureAwait(false);
            if (exception is DuplicateJobApplicationException)
            {
                return AlreadyApplied();
            }

            throw;
        }

        await TrackSafelyAsync("job_application_submitted", new
        {
            jobId = job.Id,
            organizationId = job.OrganizationId,
            resumeType = JobPresentation.Token(resume.Kind),
            statementVersion = application.StatementVersion,
        }).ConfigureAwait(false);

        return JobPostingResult<MyJobApplicationDto>.Ok(ToMineDto(application, job, now));
    }

    /// <inheritdoc />
    public async Task<JobPostingResult<MyJobApplicationDto>> ChangeAsync(
        Guid callerId, Guid applicationId, JobApplicationSubmission submission, CancellationToken ct = default)
    {
        if (!await applications.IsSenderAsync(applicationId, callerId, ct).ConfigureAwait(false)
            || await applications.FindActiveUserAsync(callerId, ct).ConfigureAwait(false) is not { } applicant)
        {
            return ApplicationNotFound();
        }

        var (form, formProblem) = await ReadFormAsync(submission, resumeRequired: false, ct).ConfigureAwait(false);
        if (formProblem is not null)
        {
            return JobPostingResult<MyJobApplicationDto>.Fail(formProblem);
        }

        var now = clock.GetUtcNow();
        var newKey = form!.Resume is null ? null : NewResumeKey(applicationId);
        if (newKey is not null)
        {
            await documents.PutAsync(newKey, form.ResumeBytes, form.Resume!.ContentType, ct).ConfigureAwait(false);
        }

        string? replacedKey = null;
        JobApplication? changed;
        var replacedAnOpenedVersion = false;
        try
        {
            changed = await transactions.RunAsync(
                async () =>
                {
                    if (await applications.LockSentAsync(applicationId, callerId, ct).ConfigureAwait(false) is not { } application)
                    {
                        return null;
                    }

                    replacedAnOpenedVersion = !IsUnopened(application);
                    application.ApplicantName = form.Name ?? applicant.DisplayName;
                    application.ApplicantEmail = form.ReplyEmail;
                    application.Note = form.Note;
                    application.Extra = form.Extra;
                    if (newKey is not null)
                    {
                        replacedKey = application.ResumeKey;
                        application.ResumeKey = newKey;
                        application.ResumeFileName = form.Resume!.FileName;
                        application.ResumeContentType = form.Resume.ContentType;
                        application.ResumeSizeBytes = form.ResumeBytes.Length;
                    }

                    // Timed under the lock, so an open that follows is later and one that came before is earlier.
                    now = clock.GetUtcNow();
                    application.UpdatedAtUtc = now;
                    await applications.SaveChangesAsync(ct).ConfigureAwait(false);
                    return application;
                },
                ct).ConfigureAwait(false);
        }
        catch
        {
            if (newKey is not null)
            {
                await DeleteOrphanAsync(newKey).ConfigureAwait(false);
            }

            throw;
        }

        if (changed is null)
        {
            if (newKey is not null)
            {
                await DeleteOrphanAsync(newKey).ConfigureAwait(false);
            }

            return ApplicationNotFound();
        }

        if (replacedKey is not null)
        {
            await DeleteOrphanAsync(replacedKey).ConfigureAwait(false);
        }

        var job = changed.Job!;
        if (replacedAnOpenedVersion)
        {
            await NotifyChangedSafelyAsync(changed.Id, callerId).ConfigureAwait(false);
        }

        await TrackSafelyAsync("job_application_changed", new
        {
            jobId = job.Id,
            organizationId = job.OrganizationId,
            resumeReplaced = newKey is not null,
        }).ConfigureAwait(false);
        return JobPostingResult<MyJobApplicationDto>.Ok(ToMineDto(changed, job, now));
    }

    /// <inheritdoc />
    public async Task<bool> WithdrawAsync(Guid callerId, Guid applicationId, CancellationToken ct = default)
    {
        var outcome = await transactions.RunAsync<(Job Job, string ResumeKey)?>(
            async () =>
            {
                if (await applications.LockSentAsync(applicationId, callerId, ct).ConfigureAwait(false) is not { } application)
                {
                    return null;
                }

                var job = application.Job!;
                var ownerId = job.Organization!.OwnerUserId;
                var owner = await applications.FindActiveUserAsync(ownerId, ct).ConfigureAwait(false);
                await notifications.NotifyAsync(
                    [new NotificationRecipient(ownerId, owner?.Email, application.ApplicantUserId)],
                    NotificationType.JobApplicationWithdrawn,
                    new
                    {
                        jobId = job.Id,
                        jobTitle = job.Title,
                        employerName = job.Organization.Name,
                        applicantName = application.ApplicantName,
                        deepLink = $"/posted/{job.Id}/applications",
                    },
                    WithdrawnEmail(application, job),
                    ct).ConfigureAwait(false);
                await removal.RemoveRowsAsync([application.Id], ct).ConfigureAwait(false);
                return (job, application.ResumeKey);
            },
            ct).ConfigureAwait(false);
        if (outcome is not { } withdrawn)
        {
            return false;
        }

        var (job, resumeKey) = withdrawn;

        // Only now: had the commit failed, the application would still be there and need its file.
        await DeleteOrphanAsync(resumeKey).ConfigureAwait(false);
        await TrackSafelyAsync("job_application_withdrawn", new
        {
            jobId = job.Id,
            organizationId = job.OrganizationId,
        }).ConfigureAwait(false);
        return true;
    }

    /// <inheritdoc />
    public async Task<JobPostingResult<ReceivedJobApplicationDto>> MarkAsync(
        Guid callerId, Guid jobId, Guid applicationId, MarkJobApplicationRequest mark, CancellationToken ct = default)
    {
        var status = FlagEnumExtensions.ParseToken<JobApplicationStatus>(mark.Status);
        if (mark.Status is not null && status is null)
        {
            return JobPostingResult<ReceivedJobApplicationDto>.Fail(new JobPostingError(
                JobPostingErrorCodes.InvalidRequest, "Send status as new, contacted or notAFit."));
        }

        if (mark.Opened is not true && status is null)
        {
            return JobPostingResult<ReceivedJobApplicationDto>.Fail(new JobPostingError(
                JobPostingErrorCodes.InvalidRequest, "Send opened as true, a status, or both."));
        }

        var outcome = await transactions.RunAsync<(JobApplication Application, bool StatusChanged)?>(
            async () =>
            {
                if (await applications.LockReceivedAsync(applicationId, jobId, callerId, ct).ConfigureAwait(false) is not { } application)
                {
                    return null;
                }

                var statusChanged = status is { } chosen && chosen != application.Status;
                application.Status = status ?? application.Status;
                if (IsUnopened(application))
                {
                    var now = clock.GetUtcNow();

                    // A host whose clock lags the one that saved the change still marks it opened.
                    application.OpenedAtUtc = application.UpdatedAtUtc > now ? application.UpdatedAtUtc : now;
                }

                await applications.SaveChangesAsync(ct).ConfigureAwait(false);
                return (application, statusChanged);
            },
            ct).ConfigureAwait(false);
        if (outcome is not { } marked)
        {
            return JobPostingResult<ReceivedJobApplicationDto>.Fail(
                new JobPostingError(JobPostingErrorCodes.NotFound, "Application not found."));
        }

        if (marked.StatusChanged)
        {
            await TrackSafelyAsync("job_application_status_set", new
            {
                jobId,
                status = JobPresentation.Token(marked.Application.Status),
            }).ConfigureAwait(false);
        }

        return JobPostingResult<ReceivedJobApplicationDto>.Ok(ToReceivedDto(marked.Application));
    }

    /// <inheritdoc />
    public async Task<MyJobApplicationsDto> GetMineAsync(Guid callerId, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow();
        var sent = await applications.GetByApplicantAsync(callerId, MyApplicationsCap, ct).ConfigureAwait(false);
        return new MyJobApplicationsDto(sent.Select(application => ToMineDto(application, application.Job!, now)).ToList());
    }

    /// <inheritdoc />
    public async Task<ReceivedJobApplicationsDto?> GetReceivedAsync(Guid callerId, Guid jobId, CancellationToken ct = default)
    {
        if (!await applications.OwnsJobAsync(jobId, callerId, ct).ConfigureAwait(false))
        {
            return null;
        }

        var (received, total) = await applications.GetForJobAsync(jobId, ReceivedCap, ct).ConfigureAwait(false);
        return new ReceivedJobApplicationsDto(
            received.Select(ToReceivedDto).ToList(),
            total);
    }

    /// <inheritdoc />
    public async Task<ResumeDownload?> OpenResumeAsync(Guid callerId, Guid applicationId, CancellationToken ct = default)
    {
        if (await applications.FindForPartyAsync(applicationId, callerId, ct).ConfigureAwait(false) is not { } application)
        {
            return null;
        }

        if (await documents.OpenReadAsync(application.ResumeKey, ct).ConfigureAwait(false) is not { } content)
        {
            logger.LogError("Application {ApplicationId} has no stored résumé under its key.", applicationId);
            return null;
        }

        return new ResumeDownload(
            content, application.ResumeContentType, application.ResumeFileName,
            ResumeFileRule.OpensInline(application.ResumeContentType));
    }

    /// <summary>
    /// Never opened, or changed since it last was: <c>OpenedAtUtc</c> null or earlier than <c>UpdatedAtUtc</c>.
    /// Both clients read the two wire fields by the same rule (<c>jobs.md</c>, "Opened").
    /// </summary>
    private static bool IsUnopened(JobApplication application) =>
        application.OpenedAtUtc is not { } opened || application.UpdatedAtUtc > opened;

    private static MyJobApplicationDto ToMineDto(JobApplication application, Job job, DateTimeOffset now) =>
        new(
            application.Id,
            application.CreatedAtUtc,
            application.ApplicantName,
            application.ApplicantEmail,
            application.Note,
            ToResumeDto(application),
            application.OpenedAtUtc,
            application.UpdatedAtUtc,
            JobListingRule.IsListed(job, now),
            job.ToSummaryDto());

    private static ReceivedJobApplicationDto ToReceivedDto(JobApplication application) =>
        new(
            application.Id,
            application.CreatedAtUtc,
            application.ApplicantName,
            application.ApplicantEmail,
            application.Note,
            JsonSerializer.Deserialize<Dictionary<string, string>>(application.Extra) ?? new Dictionary<string, string>(),
            ToResumeDto(application),
            JobPresentation.Token(application.Status),
            application.OpenedAtUtc,
            application.UpdatedAtUtc);

    // Never the sender's file name: a key is an address, and only the server chooses those.
    private static string NewResumeKey(Guid applicationId) =>
        $"{ResumeKeyPrefix}/{applicationId}/{Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16))}";

    private static JobResumeDto ToResumeDto(JobApplication application) =>
        new(application.ResumeFileName, application.ResumeContentType, application.ResumeSizeBytes);

    /// <summary>Says who applied and for what. The note, the reply address and the résumé stay on Steeple.</summary>
    private static EmailContent ReceivedEmail(JobApplication application, Job job) =>
        new(
            $"New application: {job.Title}",
            $"{application.ApplicantName} applied for {job.Title} at {job.Organization!.Name}.\n\n"
            + "Their note and résumé are on Steeple, under Roles you posted.");

    /// <summary>Copy deck §0, Round 5. Who withdrew and from what; never the note, the reply address or the résumé.</summary>
    private static EmailContent WithdrawnEmail(JobApplication application, Job job) =>
        new(
            $"Application withdrawn: {job.Title}",
            $"{application.ApplicantName} withdrew their application for {job.Title} at {job.Organization!.Name}.\n\n"
            + "Their note and résumé are no longer on Steeple.");

    /// <summary>Copy deck §0, Round 9. Who changed which application; never the note, the reply address or the résumé.</summary>
    private static EmailContent ChangedEmail(JobApplication application, Job job) =>
        new(
            $"Application updated: {job.Title}",
            $"{application.ApplicantName} updated their application for {job.Title} at {job.Organization!.Name}.\n\n"
            + "Their latest note and résumé are on Steeple, under Roles you posted.");

    /// <summary>The applicant's confirmation. The note and the résumé stay on Steeple.</summary>
    private static EmailContent SentEmail(JobApplication application, Job job)
    {
        var organization = job.Organization!.Name;
        return new(
            $"Application sent: {job.Title} at {organization}",
            $"You applied for {job.Title} at {organization} on {RoleText.Date(JobListingRule.ClosingDay(application.CreatedAtUtc))}.\n\n"
            + $"{organization} has your note and résumé. If they want to talk, they will email {application.ApplicantEmail}.");
    }

    /// <summary>
    /// The apply form's fields checked together, so one answer names everything wrong with it. A change
    /// may leave the résumé out, which keeps the stored one.
    /// </summary>
    private static async Task<(ApplicationForm? Form, JobPostingError? Problem)> ReadFormAsync(
        JobApplicationSubmission submission, bool resumeRequired, CancellationToken ct)
    {
        if (ReadExtra(submission.Extra) is not { } extra)
        {
            return (null, new JobPostingError(JobPostingErrorCodes.InvalidRequest, "Send extra as a JSON object whose values are text."));
        }

        var errors = new Dictionary<string, string[]>(StringComparer.Ordinal);
        var note = TypedText.Strip(submission.Note)?.Trim() ?? "";
        if (note.Length == 0)
        {
            errors["note"] = ["Write a note."];
        }
        else if (note.Length > MaxNoteLength)
        {
            errors["note"] = [$"Keep your note to {MaxNoteLength:N0} characters or fewer."];
        }

        var replyEmail = TypedText.Strip(submission.ReplyEmail)?.Trim() ?? "";
        if (replyEmail.Length == 0)
        {
            errors["replyEmail"] = ["Enter an email address for replies."];
        }
        else if (!IsEmailAddress(replyEmail))
        {
            errors["replyEmail"] = ["Enter a valid email address."];
        }

        var typedName = TypedText.Strip(submission.Name)?.Trim();
        if (typedName is not null && (typedName.Length is 0 or > MaxNameLength || typedName.Contains('\n')))
        {
            errors["name"] = ["Enter your name."];
        }

        if (extra.Problem is not null)
        {
            errors["extra"] = [extra.Problem];
        }

        byte[] bytes = [];
        AcceptedResume? resume = null;
        ResumeProblem? resumeProblem = null;
        if (submission.Resume is not null || resumeRequired)
        {
            bytes = submission.Resume is null
                ? []
                : await ReadAtMostAsync(submission.Resume, ResumeFileRule.MaxBytes + 1, ct).ConfigureAwait(false);
            (resume, resumeProblem) = ResumeFileRule.Check(bytes, submission.ResumeFileName);
        }

        if (resumeProblem is { } problem)
        {
            errors["resume"] =
            [
                problem switch
                {
                    ResumeProblem.Empty when submission.Resume is null => "Add your résumé.",
                    ResumeProblem.Empty => "That file is empty. Choose another file.",
                    ResumeProblem.TooLarge => "That file is over 5 MB. Choose a smaller one.",
                    _ => "That file isn’t a PDF or Word document.",
                },
            ];
        }

        if (errors.Count > 0)
        {
            // A wrong kind of file has its own code only when nothing else needs fixing.
            var unsupportedAlone = errors.Count == 1 && resumeProblem == ResumeProblem.Unsupported;
            return (null, new JobPostingError(
                unsupportedAlone ? JobApplicationErrorCodes.UnsupportedFile : JobPostingErrorCodes.ValidationFailed,
                unsupportedAlone ? errors["resume"][0] : "Some details are missing or need changing.",
                new Dictionary<string, object?> { ["errors"] = errors }));
        }

        return (new ApplicationForm(note, replyEmail, typedName, extra.Json, resume, bytes), null);
    }

    /// <summary>The answers as stored JSON, or null when the text is not a JSON object of text values.</summary>
    private static (string Json, string? Problem)? ReadExtra(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return JobPostingRules.ReadExtra(null);
        }

        try
        {
            using var document = JsonDocument.Parse(text);
            if (document.RootElement.ValueKind != JsonValueKind.Object)
            {
                return null;
            }

            var answers = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var answer in document.RootElement.EnumerateObject())
            {
                if (answer.Value.ValueKind == JsonValueKind.Null)
                {
                    continue;
                }

                if (answer.Value.ValueKind != JsonValueKind.String)
                {
                    return null;
                }

                answers[answer.Name] = answer.Value.GetString()!;
            }

            return JobPostingRules.ReadExtra(answers);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static bool IsEmailAddress(string text) =>
        text.Length <= MaxEmailLength
        && !text.Any(character => char.IsWhiteSpace(character) || char.IsControl(character))
        && MailAddress.TryCreate(text, out var parsed)
        && parsed.Address == text
        && parsed.Host.Contains('.')
        && !parsed.Host.StartsWith('.')
        && !parsed.Host.EndsWith('.');

    private static async Task<byte[]> ReadAtMostAsync(Stream content, int limit, CancellationToken ct)
    {
        using var read = new MemoryStream();
        var chunk = new byte[81920];
        while (read.Length < limit)
        {
            var wanted = (int)Math.Min(chunk.Length, limit - read.Length);
            var count = await content.ReadAsync(chunk.AsMemory(0, wanted), ct).ConfigureAwait(false);
            if (count == 0)
            {
                break;
            }

            read.Write(chunk, 0, count);
        }

        return read.ToArray();
    }

    /// <summary>
    /// Tells the role's owner that an application they had opened has changed. The change is already
    /// committed and stands whatever happens here.
    /// </summary>
    private async Task NotifyChangedSafelyAsync(Guid applicationId, Guid applicantId)
    {
        try
        {
            await transactions.RunAsync(
                async () =>
                {
                    // Under the row lock, so a withdrawal either came first (nothing to tell) or removes this notice with the application.
                    if (await applications.LockSentAsync(applicationId, applicantId, CancellationToken.None).ConfigureAwait(false) is not { } application)
                    {
                        return;
                    }

                    var job = application.Job!;
                    var ownerId = job.Organization!.OwnerUserId;
                    var owner = await applications.FindActiveUserAsync(ownerId, CancellationToken.None).ConfigureAwait(false);
                    await notifications.NotifyAsync(
                        [new NotificationRecipient(ownerId, owner?.Email, application.ApplicantUserId)],
                        NotificationType.JobApplicationChanged,
                        new
                        {
                            jobId = job.Id,
                            applicationId = application.Id,
                            jobTitle = job.Title,
                            employerName = job.Organization.Name,
                            applicantName = application.ApplicantName,
                            deepLink = $"/posted/{job.Id}/applications/{application.Id}",
                        },
                        ChangedEmail(application, job),
                        CancellationToken.None).ConfigureAwait(false);
                },
                CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Application {ApplicationId} changed, but its role's owner could not be told.", applicationId);
        }
    }

    private async Task DeleteOrphanAsync(string key)
    {
        try
        {
            // Not the request's token: the row was not saved, so the file must go even if the caller has left.
            await documents.DeleteAsync([key], CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "A résumé stored under {ResumeKey} has no application and could not be deleted.", key);
        }
    }

    private static JobPostingResult<MyJobApplicationDto> ApplicationNotFound() =>
        Fail(JobPostingErrorCodes.NotFound, "Application not found.");

    private static JobPostingResult<MyJobApplicationDto> AlreadyApplied() =>
        Fail(JobApplicationErrorCodes.AlreadyApplied, "You have already applied for this role.");

    private static JobPostingResult<MyJobApplicationDto> Fail(string code, string detail) =>
        JobPostingResult<MyJobApplicationDto>.Fail(new JobPostingError(code, detail));

    private async Task TrackSafelyAsync(string eventType, object payload)
    {
        try
        {
            await analytics.TrackAsync(eventType, payload).ConfigureAwait(false);
        }
        catch
        {
            // Best-effort: analytics must never fail an application.
        }
    }

    /// <summary>An apply form that passed its checks. <paramref name="Resume"/> is null when a change kept the stored file.</summary>
    private sealed record ApplicationForm(
        string Note, string ReplyEmail, string? Name, string Extra, AcceptedResume? Resume, byte[] ResumeBytes);
}
