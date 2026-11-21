namespace Steeple.Persistence.Models;
/// <summary>
/// Who is hiring: one owner's use of one employer name (027-jobs.sql). The name is the identity,
/// so the same person posting under another name is another organization.
/// </summary>
public class JobOrganization
{
    public Guid Id { get; set; }

    public Guid OwnerUserId { get; set; }

    public string Name { get; set; } = "";

    public JobEmployerKind Kind { get; set; }

    public string? Tradition { get; set; }

    public string? Website { get; set; }

    public string? About { get; set; }

    /// <summary>The statement version this organization confirmed; null until it confirms.</summary>
    public string? StatementVersion { get; set; }

    public DateTimeOffset? AffirmedAtUtc { get; set; }

    public Guid? AffirmedByUserId { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }

    public DateTimeOffset UpdatedAtUtc { get; set; }

    public User? Owner { get; set; }
}
