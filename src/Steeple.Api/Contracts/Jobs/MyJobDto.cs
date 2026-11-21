namespace Steeple.Api.Contracts.Jobs;

/// <summary>
/// A role as its owner reads it: the answer of every posting route and a row of
/// <c>GET /api/v1/me/jobs</c>. The fields it shares with <see cref="JobDetailDto"/> mean the same
/// thing there; it adds what only the owner may know.
/// </summary>
/// <param name="Id">Addresses the role on owner routes; public routes take <paramref name="Slug"/>.</param>
/// <param name="Status">A <c>jobStatuses</c> token.</param>
/// <param name="ExpiresAtUtc">When an open role leaves the board unless it is reopened.</param>
/// <param name="ClosedAtUtc">When the owner closed it; null unless closed.</param>
public record MyJobDto(
    Guid Id,
    string Slug,
    string Status,
    int ApplicationCount,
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
    IReadOnlyDictionary<string, string> Extra,
    string? SourceUrl,
    DateTimeOffset ExpiresAtUtc,
    DateTimeOffset? ClosedAtUtc,
    DateTimeOffset UpdatedAtUtc);

/// <summary><c>GET /api/v1/me/jobs</c>: the caller's roles in any status, newest first, and the employers they have posted for.</summary>
public record MyJobsDto(IReadOnlyList<MyJobDto> Items, IReadOnlyList<MyJobOrganizationDto> Organizations);

/// <summary>An employer the caller has posted for.</summary>
/// <param name="StatementConfirmed">False means the next role for this employer must carry <c>statementVersion</c>.</param>
public record MyJobOrganizationDto(
    string Name, string Kind, string? Tradition, string? Website, string? About, bool StatementConfirmed);
