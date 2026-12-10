namespace Steeple.Api.Contracts.Jobs;

/// <summary>A role as one row of the board, with every field the page filters on.</summary>
/// <param name="HoursPerWeek">1 to 80, or null when not stated; always null for a full-time role.</param>
/// <param name="Place">Null only for a remote role with no head-office town.</param>
/// <param name="Pay">Null when the role states no figure.</param>
/// <param name="Housing">Null when the employer did not say.</param>
/// <param name="StatementOfFaith">Null when the employer did not say.</param>
/// <param name="NoClosingDate">True when the role is open until filled, as distinct from stating no date.</param>
public record JobSummaryDto(
    string Slug,
    string Title,
    JobEmployerDto Employer,
    string RoleType,
    string Employment,
    string? HoursNote,
    int? HoursPerWeek,
    JobPlaceDto? Place,
    bool IsRemote,
    JobPayDto? Pay,
    bool? Housing,
    bool? StatementOfFaith,
    DateOnly? ClosingDate,
    bool NoClosingDate,
    DateTimeOffset PublishedAtUtc);

/// <summary>Who is hiring, as a board row names them.</summary>
public record JobEmployerDto(string Name, string Kind, string? Tradition);

/// <summary>
/// A town and its centre. Also the whole answer of <c>GET /api/v1/jobs/where</c>.
/// </summary>
/// <param name="AreaKey">A named area's key, the region key <c>va-dc-md</c>, or null outside the region.</param>
public record JobPlaceDto(string Town, string State, double Lat, double Lng, string? AreaKey);

/// <summary>Stated pay. <paramref name="Max"/> is null for a single figure or a floor.</summary>
/// <param name="Text">The employer's own words about pay, when given.</param>
public record JobPayDto(decimal Min, decimal? Max, string Period, string? Text);
