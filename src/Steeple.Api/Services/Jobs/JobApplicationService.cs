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
    INotificationDispatcher notifications,
    ITurnstileVerifier turnstile,
    IAnalyticsSink analytics,
    IServiceTransaction transactions,
    TimeProvider clock,
    ILogger<JobApplicationService> logger) : IJobApplicationService
{
    public const int MaxNoteLength = 4000;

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

        if (ReadExtra(submission.Extra) is not { } extra)
        {
            return Fail(JobPostingErrorCodes.InvalidRequest, "Send extra as a JSON object whose values are text.");
        }

        var errors = new Dictionary<string, string[]>(StringComparer.Ordinal);
        var note = TypedText.Strip(submission.Note)?.Trim() ?? "";
        if (note.Length == 0)
        {
            errors["note"] = ["Write a note to the employer."];
        }
        else if (note.Length > MaxNoteLength)
        {
            errors["note"] = [$"Keep your note to {MaxNoteLength:N0} characters or fewer."];
        }

        var replyEmail = TypedText.Strip(submission.ReplyEmail)?.Trim() ?? "";
        if (replyEmail.Length == 0)
        {
            errors["replyEmail"] = ["Give an email address the employer can reply to."];
        }
        else if (!IsEmailAddress(replyEmail))
        {
            errors["replyEmail"] = ["That doesn't look like an email address. Check it."];
        }

        if (extra.Problem is not null)
        {
            errors["extra"] = [extra.Problem];
        }

        var bytes = submission.Resume is null
            ? []
            : await ReadAtMostAsync(submission.Resume, ResumeFileRule.MaxBytes + 1, ct).ConfigureAwait(false);
        var (resume, resumeProblem) = ResumeFileRule.Check(bytes, submission.ResumeFileName);
        if (resumeProblem is { } problem)
        {
            errors["resume"] =
            [
                problem switch
                {
                    ResumeProblem.Empty when submission.Resume is null => "Attach your résumé.",
                    ResumeProblem.Empty => "That file is empty. Choose your résumé again.",
                    ResumeProblem.TooLarge => "That file is larger than 5 MB. Choose a smaller one.",
                    _ => "That file isn't a PDF or a Word document. Choose a PDF, .docx or .doc file.",
                },
            ];
        }

        if (errors.Count > 0)
        {
            // A wrong kind of file has its own code only when nothing else needs fixing.
            var unsupportedAlone = errors.Count == 1 && resumeProblem == ResumeProblem.Unsupported;
            return JobPostingResult<MyJobApplicationDto>.Fail(new JobPostingError(
                unsupportedAlone ? JobApplicationErrorCodes.UnsupportedFile : JobPostingErrorCodes.ValidationFailed,
                unsupportedAlone ? errors["resume"][0] : "Some details are missing or need changing.",
                new Dictionary<string, object?> { ["errors"] = errors }));
        }

        var owner = await applications.FindActiveUserAsync(ownerId, ct).ConfigureAwait(false);
        var id = Guid.NewGuid();
        var application = new JobApplication
        {
            Id = id,
            JobId = job.Id,
            ApplicantUserId = callerId,
            ApplicantName = applicant.DisplayName,
            ApplicantEmail = replyEmail,
            Note = note,
            // Never the sender's file name: a key is an address, and only the server chooses those.
            ResumeKey = $"{ResumeKeyPrefix}/{id}/{Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16))}",
            ResumeFileName = resume!.FileName,
            ResumeContentType = resume.ContentType,
            ResumeSizeBytes = bytes.Length,
            Extra = extra.Json,
            CreatedAtUtc = now,
        };

        // The file goes first: a row must never point at a résumé that is not there.
        await documents.PutAsync(application.ResumeKey, bytes, resume.ContentType, ct).ConfigureAwait(false);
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
        }).ConfigureAwait(false);

        return JobPostingResult<MyJobApplicationDto>.Ok(ToMineDto(application, job, now));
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
            received.Select(application => new ReceivedJobApplicationDto(
                application.Id,
                application.CreatedAtUtc,
                application.ApplicantName,
                application.ApplicantEmail,
                application.Note,
                JsonSerializer.Deserialize<Dictionary<string, string>>(application.Extra) ?? new Dictionary<string, string>(),
                ToResumeDto(application))).ToList(),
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

    private static MyJobApplicationDto ToMineDto(JobApplication application, Job job, DateTimeOffset now) =>
        new(
            application.Id,
            application.CreatedAtUtc,
            application.ApplicantEmail,
            ToResumeDto(application),
            JobListingRule.IsListed(job, now),
            job.ToSummaryDto());

    private static JobResumeDto ToResumeDto(JobApplication application) =>
        new(application.ResumeFileName, application.ResumeContentType, application.ResumeSizeBytes);

    /// <summary>Says who applied and for what. The note, the reply address and the résumé stay on Steeple.</summary>
    private static EmailContent ReceivedEmail(JobApplication application, Job job) =>
        new(
            $"New application: {job.Title}",
            $"{application.ApplicantName} applied for {job.Title} at {job.Organization!.Name}.\n\n"
            + "Their note and résumé are on Steeple, under Roles you posted.");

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
}
