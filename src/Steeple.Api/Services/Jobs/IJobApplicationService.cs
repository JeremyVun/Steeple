using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Applying for a role and reading applications (docs/contracts/jobs.md). An application and its
/// résumé are shown to two people only: whoever sent it and the role's owner. Anyone else is
/// answered as if it did not exist.
/// </summary>
public interface IJobApplicationService
{
    /// <summary>Sends one application to a listed role and tells the role's owner.</summary>
    Task<JobPostingResult<MyJobApplicationDto>> ApplyAsync(
        Guid callerId, string slug, JobApplicationSubmission submission, string? remoteIp, CancellationToken ct = default);

    /// <summary>What the caller applied for, newest first, whether or not each role is still listed.</summary>
    Task<MyJobApplicationsDto> GetMineAsync(Guid callerId, CancellationToken ct = default);

    /// <summary>The applications to a role, newest first, or null unless the caller owns it.</summary>
    Task<ReceivedJobApplicationsDto?> GetReceivedAsync(Guid callerId, Guid jobId, CancellationToken ct = default);

    /// <summary>The résumé of an application, or null unless the caller sent it or owns the role.</summary>
    Task<ResumeDownload?> OpenResumeAsync(Guid callerId, Guid applicationId, CancellationToken ct = default);
}

/// <summary>The apply form as it arrived. <paramref name="Extra"/> is the text of a JSON object of string answers.</summary>
/// <param name="Resume">The uploaded file's bytes from their start, or null when none was attached.</param>
public sealed record JobApplicationSubmission(
    string? Note, string? ReplyEmail, string? Extra, Stream? Resume, string? ResumeFileName, string? TurnstileToken);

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
