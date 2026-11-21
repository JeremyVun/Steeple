namespace Steeple.Persistence.Models;
/// <summary>
/// A town that has had a role, geocoded once to its centre (027-jobs.sql). Two roles in one town
/// share this row and therefore one point on the map.
/// </summary>
public class JobPlace
{
    public Guid Id { get; set; }

    public string Town { get; set; } = "";

    /// <summary>Two-letter US state code.</summary>
    public string State { get; set; } = "";

    public double Latitude { get; set; }

    public double Longitude { get; set; }

    /// <summary>A named area's key, the region key, or null outside Virginia, DC and Maryland.</summary>
    public string? AreaKey { get; set; }

    public DateTimeOffset CreatedAtUtc { get; set; }
}
