using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Applying for a role and reading applications (docs/contracts/jobs.md). An application and its
/// résumé are shown to two people only: whoever sent it and the role's owner. Anyone else is
/// answered as if it did not exist.
/// </summary>
public interface IJobApplicationService
{
    /// <summary>Sends one application to a listed role, tells the role's owner, and emails the applicant a confirmation.</summary>
    Task<JobPostingResult<MyJobApplicationDto>> ApplyAsync(
        Guid callerId, string slug, JobApplicationSubmission submission, string? remoteIp, CancellationToken ct = default);

    /// <summary>
    /// Replaces what the caller sent, whatever the role's status: the form's fields, and the résumé when one
    /// is attached. Stamps when it changed, which makes it unread again for the employer; sends nothing.
    /// </summary>
    Task<JobPostingResult<MyJobApplicationDto>> ChangeAsync(
        Guid callerId, Guid applicationId, JobApplicationSubmission submission, CancellationToken ct = default);

    /// <summary>
    /// Deletes the caller's application as account deletion does and tells the role's owner, in one
    /// transaction. False when the caller has no such application.
    /// </summary>
    Task<bool> WithdrawAsync(Guid callerId, Guid applicationId, CancellationToken ct = default);

    /// <summary>
    /// The role owner marks an application opened, sets their own status on it, or both. Either marks an
    /// unread application opened now; one already read keeps its time.
    /// </summary>
    Task<JobPostingResult<ReceivedJobApplicationDto>> MarkAsync(
        Guid callerId, Guid jobId, Guid applicationId, MarkJobApplicationRequest mark, CancellationToken ct = default);

    /// <summary>What the caller applied for, newest first, whether or not each role is still listed.</summary>
    Task<MyJobApplicationsDto> GetMineAsync(Guid callerId, CancellationToken ct = default);

    /// <summary>The applications to a role, newest first, or null unless the caller owns it.</summary>
    Task<ReceivedJobApplicationsDto?> GetReceivedAsync(Guid callerId, Guid jobId, CancellationToken ct = default);

    /// <summary>The résumé of an application, or null unless the caller sent it or owns the role.</summary>
    Task<ResumeDownload?> OpenResumeAsync(Guid callerId, Guid applicationId, CancellationToken ct = default);
}

/// <summary>The apply form as it arrived. <paramref name="Extra"/> is the text of a JSON object of string answers.</summary>
/// <param name="Resume">The uploaded file's bytes from their start, or null when none was attached.</param>
/// <param name="TurnstileToken">Read when applying; a change does not read it.</param>
/// <param name="Name">The name the applicant typed, or null when the form sent none and the account's name is used.</param>
/// <param name="StatementVersion">The statement of faith's version the applicant agreed to; read only when applying to a role that asks.</param>
public sealed record JobApplicationSubmission(
    string? Note, string? ReplyEmail, string? Extra, Stream? Resume, string? ResumeFileName, string? TurnstileToken,
    string? Name = null, string? StatementVersion = null);

/// <summary>A résumé on its way out. The caller disposes <paramref name="Content"/>.</summary>
/// <param name="Inline">True when it may open on the page; false when it must be saved.</param>
public sealed record ResumeDownload(Stream Content, string ContentType, string FileName, bool Inline);

/// <summary>Stable ProblemDetails <c>code</c> values for applying; the rest are <see cref="JobPostingErrorCodes"/>.</summary>
public static class JobApplicationErrorCodes
{
    public const string AlreadyApplied = "already_applied";

    public const string OwnRole = "own_role";

    /// <summary>The résumé is not a PDF or a Word document by its own bytes.</summary>
    public const string UnsupportedFile = "unsupported_file";
}
