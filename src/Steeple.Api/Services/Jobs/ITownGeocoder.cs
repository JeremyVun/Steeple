namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Resolves free text to one United States town. Separate from <c>IGeocodingGateway</c>, which
/// answers only a point: the Where box needs the town's own name and state to say where it looked.
/// </summary>
public interface ITownGeocoder
{
    /// <summary>The town the text names, or null when the provider finds none or cannot be reached.</summary>
    Task<GeocodedTown?> GeocodeTownAsync(string text, CancellationToken ct = default);
}

/// <param name="State">Two-letter state code.</param>
public sealed record GeocodedTown(string Town, string State, GeoPoint Point);
