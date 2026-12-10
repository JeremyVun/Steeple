namespace Steeple.Persistence.Models;
/// <summary>
/// A role on the job board (027-jobs.sql). Whether it is publicly listed is decided on read from
/// <see cref="Status"/>, <see cref="ExpiresAtUtc"/> and <see cref="TakenDownAtUtc"/> together.
/// </summary>
public class Job
{
    public Guid Id { get; set; }

    public Guid OrganizationId { get; set; }

    /// <summary>Public address segment; set once and never changed.</summary>
    public string Slug { get; set; } = "";

    public string Title { get; set; } = "";

    public JobRoleType RoleType { get; set; }

    public JobEmployment Employment { get; set; }

    public string? HoursNote { get; set; }

    /// <summary>1 to 80; always null for a full-time role.</summary>
    public short? HoursPerWeek { get; set; }

    /// <summary>Null only when <see cref="IsRemote"/>; a remote role may still name a town.</summary>
    public Guid? PlaceId { get; set; }

    /// <summary>The street address in the role's town, when the employer chose one; null places the role by its town alone.</summary>
    public string? AddressLine { get; set; }

    public string? Postcode { get; set; }

    /// <summary>The address's own point; set with <see cref="AddressLine"/> and null without it.</summary>
    public double? Latitude { get; set; }

    public double? Longitude { get; set; }

    public bool IsRemote { get; set; }

    public decimal? PayMin { get; set; }

    public decimal? PayMax { get; set; }

    public JobPayPeriod? PayPeriod { get; set; }

    public string? PayText { get; set; }

    public bool? Housing { get; set; }

    public DateOnly? ClosingDate { get; set; }

    /// <summary>The employer said the role stays open until filled, as distinct from stating no date.</summary>
    public bool NoClosingDate { get; set; }

    /// <summary>The one description: a line is a paragraph, a line starting "- " a bullet.</summary>
    public string Summary { get; set; } = "";

    public string? SourceUrl { get; set; }

    /// <summary>JSON object of answers to posting questions that have no column, keyed by question id.</summary>
    public string Extra { get; set; } = "{}";

    public JobStatus Status { get; set; }

    public DateTimeOffset PublishedAtUtc { get; set; }

    public DateTimeOffset ExpiresAtUtc { get; set; }

    public DateTimeOffset? ClosedAtUtc { get; set; }

    public DateTimeOffset? TakenDownAtUtc { get; set; }

    /// <summary>The operator name Admin recorded with the takedown.</summary>
    public string? TakenDownBy { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }

    public DateTimeOffset UpdatedAtUtc { get; set; }

    public JobOrganization? Organization { get; set; }

    public JobPlace? Place { get; set; }
}
