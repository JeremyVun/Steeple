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

    public DateTimeOffset CreatedAtUtc { get; set; }

    public Job? Job { get; set; }

    public User? Applicant { get; set; }
}
