namespace Steeple.Api.Contracts.Jobs;

/// <summary>
/// <c>GET /api/v1/jobs/{slug}</c>: a role in full. The fields it shares with
/// <see cref="JobSummaryDto"/> mean the same thing there.
/// </summary>
/// <param name="Responsibilities">One entry per item; empty when none were given.</param>
/// <param name="Qualifications">One entry per item; empty when none were given.</param>
/// <param name="Extra">Answers to posting questions that have no field of their own, keyed by question id.</param>
public record JobDetailDto(
    string Slug,
    string Title,
    JobEmployerDetailDto Employer,
    string RoleType,
    string Employment,
    string? HoursNote,
    JobPlaceDto? Place,
    bool IsRemote,
    JobPayDto? Pay,
    bool? Housing,
    bool? StatementOfFaith,
    DateOnly? ClosingDate,
    bool NoClosingDate,
    DateTimeOffset PublishedAtUtc,
    string Summary,
    IReadOnlyList<string> Responsibilities,
    IReadOnlyList<string> Qualifications,
    string? BenefitsText,
    string? Attendance,
    IReadOnlyDictionary<string, string> Extra);

/// <summary>Who is hiring, with what the role page says about them.</summary>
public record JobEmployerDetailDto(string Name, string Kind, string? Tradition, string? Website, string? About);
