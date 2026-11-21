namespace Steeple.Api.Contracts.Jobs;

/// <summary>
/// <c>GET /api/v1/jobs</c>: the board. The page filters and groups <see cref="Items"/> itself, so
/// there are no query parameters.
/// </summary>
/// <param name="Items">Listed roles, newest first, capped at 500.</param>
/// <param name="TotalCount">How many roles are listed, which exceeds <paramref name="Items"/> only past the cap.</param>
/// <param name="Areas">The named areas of the opening region, in display order.</param>
public record JobBoardDto(IReadOnlyList<JobSummaryDto> Items, int TotalCount, IReadOnlyList<JobAreaDto> Areas);

/// <summary>A named area: towns within <paramref name="RadiusKm"/> of the centre, in <paramref name="States"/>, carry its key.</summary>
public record JobAreaDto(string Key, string Name, double Lat, double Lng, double RadiusKm, IReadOnlyList<string> States);
