namespace Steeple.Api.Services.Jobs;

/// <summary>A named area of the opening region: a centre, and the radius inside which a town belongs to it.</summary>
public sealed record JobArea(
    string Key, string Name, double Latitude, double Longitude, double RadiusKm, IReadOnlyList<string> States);

/// <summary>
/// The owned list of named areas in Virginia, DC and Maryland, and the one rule that assigns a
/// town to an area (docs/contracts/jobs.md). <c>job_places.AreaKey</c> stores what
/// <see cref="KeyFor"/> returned when the town was first seen.
/// </summary>
public static class JobAreas
{
    /// <summary>The key of a town in the region that no named area claims.</summary>
    public const string RegionKey = "va-dc-md";

    public static readonly IReadOnlyList<string> RegionStates = ["VA", "DC", "MD"];

    // Each radius is the smallest round figure that keeps every town of the design prototype in
    // the area the prototype drew it in; JobAreasTests lists those towns.
    public static readonly IReadOnlyList<JobArea> All =
    [
        new("dc-metro", "Washington, DC area", 38.907, -77.037, 55, ["DC", "VA", "MD"]),
        new("richmond", "Richmond area", 37.541, -77.436, 45, ["VA"]),
        new("hampton-roads", "Hampton Roads", 36.851, -76.286, 65, ["VA"]),
        new("lynchburg", "Lynchburg area", 37.414, -79.142, 40, ["VA"]),
        new("shenandoah-charlottesville", "Shenandoah Valley and Charlottesville", 38.45, -78.65, 70, ["VA"]),
        new("fredericksburg", "Fredericksburg area", 38.303, -77.461, 45, ["VA"]),
        new("baltimore", "Baltimore area", 39.29, -76.612, 38, ["MD"]),
    ];

    /// <summary>
    /// The nearest area that lists the town's state and whose radius contains the point; the
    /// region key for any other town in the region; null outside the region.
    /// </summary>
    public static string? KeyFor(string state, double latitude, double longitude)
    {
        if (!RegionStates.Contains(state))
        {
            return null;
        }

        return All
            .Where(area => area.States.Contains(state))
            .Select(area => (area.Key, Km: GeoMath.DistanceMeters(area.Latitude, area.Longitude, latitude, longitude) / 1000d, area.RadiusKm))
            .Where(candidate => candidate.Km <= candidate.RadiusKm)
            .OrderBy(candidate => candidate.Km)
            .Select(candidate => candidate.Key)
            .FirstOrDefault() ?? RegionKey;
    }
}
