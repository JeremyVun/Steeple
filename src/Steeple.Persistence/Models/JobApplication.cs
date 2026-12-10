namespace Steeple.Persistence.Models;
/// <summary>
/// One person's application to one role (027-jobs.sql). The résumé itself lives in the private
/// document store under <see cref="ResumeKey"/>; this row is its only owner.
/// </summary>
public class JobApplication
{
    public Guid Id { get; set; }

    public Guid JobId { get; set; }

    public Guid ApplicantUserId { get; set; }

    public string ApplicantName { get; set; } = "";

    /// <summary>The reply address the applicant gave on the form, which may differ from the account's.</summary>
    public string ApplicantEmail { get; set; } = "";

    public string Note { get; set; } = "";

    public string ResumeKey { get; set; } = "";

    public string ResumeFileName { get; set; } = "";

    public string ResumeContentType { get; set; } = "";

    public int ResumeSizeBytes { get; set; }

    /// <summary>JSON object of answers to apply questions that have no column, keyed by question id.</summary>
    public string Extra { get; set; } = "{}";

    /// <summary>The statement of faith's version the applicant agreed to; null when the role did not ask.</summary>
    public string? StatementVersion { get; set; }

    /// <summary>The employer's own mark; never shown to the applicant.</summary>
    public JobApplicationStatus Status { get; set; }

    /// <summary>
    /// When the role's owner last opened it unread. It is unread again while earlier than
    /// <see cref="UpdatedAtUtc"/>; a change never clears it.
    /// </summary>
    public DateTimeOffset? OpenedAtUtc { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }

    /// <summary>When its sender last changed it; null until then.</summary>
    public DateTimeOffset? UpdatedAtUtc { get; set; }

    public Job? Job { get; set; }

    public User? Applicant { get; set; }
}
