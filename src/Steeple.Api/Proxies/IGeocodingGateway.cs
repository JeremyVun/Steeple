
namespace Steeple.Api.Proxies;
/// <summary>
/// External gateway port for forward geocoding and address autocomplete.
/// </summary>
public interface IGeocodingGateway
{
    /// <summary>
    /// Resolves a free-text address to a coordinate, or <c>null</c> when it cannot be geocoded.
    /// </summary>
    Task<GeoPoint?> GeocodeAsync(string address, CancellationToken ct = default);

    /// <summary>
    /// Returns address suggestions for partial input (autocomplete).
    /// </summary>
    /// <param name="unitedStatesOnly">
    /// True for the job board, whose places are United States towns keyed by state: only results there,
    /// towns as well as street addresses, whatever <c>Geocoding:LimitToCountries</c> says.
    /// </param>
    Task<IReadOnlyList<AddressSuggestion>> AutocompleteAsync(
        string text, bool unitedStatesOnly = false, CancellationToken ct = default);
}

/// <summary>
/// A single address autocomplete suggestion with its resolved coordinate. The structured parts
/// are null when the provider doesn't break the address down — clients fall back to the label.
/// </summary>
/// <param name="Label">Human-readable address label.</param>
/// <param name="Latitude">Latitude in decimal degrees.</param>
/// <param name="Longitude">Longitude in decimal degrees.</param>
/// <param name="AddressLine">Street address part (number + street).</param>
/// <param name="Suburb">Suburb / town / locality part.</param>
/// <param name="Postcode">Postal code part.</param>
/// <param name="State">State or region code as the provider gives it (two letters in the United States).</param>
public record AddressSuggestion(
    string Label,
    double Latitude,
    double Longitude,
    string? AddressLine = null,
    string? Suburb = null,
    string? Postcode = null,
    string? State = null);
