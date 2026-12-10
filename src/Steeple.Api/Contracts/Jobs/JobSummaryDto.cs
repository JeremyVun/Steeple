namespace Steeple.Api.Contracts.Jobs;

/// <summary>A role as one row of the board, with every field the page filters on.</summary>
/// <param name="HoursPerWeek">1 to 80, or null when not stated; always null for a full-time role.</param>
/// <param name="Place">Null only for a remote role that names no town.</param>
/// <param name="Pay">Null when the role states no figure.</param>
/// <param name="Housing">Null when the employer did not say.</param>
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
    DateOnly? ClosingDate,
    bool NoClosingDate,
    DateTimeOffset PublishedAtUtc);

/// <summary>Who is hiring, as a board row names them.</summary>
public record JobEmployerDto(string Name, string Kind, string? Tradition);

/// <summary>Where a role is: its town, and its street address when the employer chose one.</summary>
/// <param name="Lat">The role's own point when it has an address, otherwise the town's centre.</param>
/// <param name="AreaKey">A named area's key, the region key <c>va-dc-md</c>, or null outside the region.</param>
/// <param name="AddressLine">Null when the role is placed by its town alone.</param>
/// <param name="TownLat">The town's centre, which every role in the town shares.</param>
public record JobPlaceDto(
    string Town,
    string State,
    double Lat,
    double Lng,
    string? AreaKey,
    string? AddressLine,
    string? Postcode,
    double TownLat,
    double TownLng);

/// <summary>A town and its centre: the whole answer of <c>GET /api/v1/jobs/where</c>.</summary>
/// <param name="AreaKey">A named area's key, the region key <c>va-dc-md</c>, or null outside the region.</param>
public record JobTownDto(string Town, string State, double Lat, double Lng, string? AreaKey);

/// <summary>
/// One row of <c>GET /api/v1/jobs/place-suggestions</c>: a street address or a town in the United States.
/// </summary>
/// <param name="Label">What the row reads: <c>21 Church St, Leesburg, VA 20175</c> or <c>Leesburg, VA</c>.</param>
/// <param name="AddressLine">Null for a town.</param>
/// <param name="State">Two-letter state code.</param>
/// <param name="Postcode">Null for a town, and for an address the provider gave none for.</param>
public record JobPlaceSuggestionDto(
    string Label, string? AddressLine, string Town, string State, string? Postcode, double Lat, double Lng);

/// <summary>Stated pay. <paramref name="Max"/> is null for a single figure or a floor.</summary>
/// <param name="Text">The employer's own words about pay, when given.</param>
public record JobPayDto(decimal Min, decimal? Max, string Period, string? Text);
