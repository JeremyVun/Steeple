namespace Steeple.Api.Contracts.Jobs;

/// <summary>Body of <c>POST /api/v1/jobs/import</c>: the address of a public job listing.</summary>
public record ImportJobRequest(string? Url, string? TurnstileToken);

/// <summary>
/// What was read from a listing, named as <see cref="SaveJobRequest"/> names it so a form can be
/// filled from it. It holds only parsed fields: no markup and nothing else from the page.
/// </summary>
/// <param name="Organization">Its <c>name</c> and <c>website</c> only; the other members are always null.</param>
/// <param name="HoursPerWeek">One plain weekly figure the page states, never for a full-time role; null for a range or anything unclear.</param>
/// <param name="Missing">
/// What the page did not say, for the employer to supply: <c>organization.name</c>,
/// <c>organization.kind</c>, <c>roleType</c>, <c>employment</c>, <c>place</c>, <c>summary</c>,
/// and the posting questions <c>pay</c>, <c>closes</c> and <c>sof</c>.
/// </param>
public record JobImportDto(
    string Title,
    JobOrganizationRequest? Organization,
    string? RoleType,
    string? Employment,
    int? HoursPerWeek,
    bool IsRemote,
    JobPlaceRequest? Place,
    JobPayRequest? Pay,
    DateOnly? ClosingDate,
    string? Summary,
    string? SourceUrl,
    IReadOnlyList<string> Missing);
