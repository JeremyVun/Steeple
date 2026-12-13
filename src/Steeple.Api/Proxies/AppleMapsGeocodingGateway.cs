using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;

namespace Steeple.Api.Proxies;
/// <summary>
/// Apple Maps Server adapter for <see cref="IGeocodingGateway"/> (SYSTEM_DESIGN §10): forward
/// geocoding plus address autocomplete, both biased to the beachhead. Job suggestions distinguish an outage
/// from an empty response so the employer can keep going with a town and state.
/// </summary>
public sealed class AppleMapsGeocodingGateway : IGeocodingGateway, ITownGeocoder
{
    private const string BaseUrl = "https://maps-api.apple.com";

    private readonly HttpClient _http;
    private readonly AppleMapsTokenProvider _tokens;
    private readonly GeofenceOptions _geofence;
    private readonly string _countryParam;
    private readonly ILogger<AppleMapsGeocodingGateway> _logger;

    /// <summary>Creates the gateway over its typed HttpClient and the shared token cache.</summary>
    public AppleMapsGeocodingGateway(
        HttpClient http,
        AppleMapsTokenProvider tokens,
        IOptions<GeofenceOptions> geofence,
        IOptions<GeocodingOptions> geocoding,
        ILogger<AppleMapsGeocodingGateway> logger)
    {
        _http = http;
        _tokens = tokens;
        _geofence = geofence.Value;
        _countryParam = CountryParam(geocoding.Value.LimitToCountries);
        _logger = logger;
    }

    /// <summary>The <c>limitToCountries</c> query fragment, or empty for worldwide results.</summary>
    private static string CountryParam(string limitToCountries)
    {
        var codes = string.Join(",", limitToCountries
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
        return codes.Length == 0 ? "" : $"&limitToCountries={Uri.EscapeDataString(codes)}";
    }

    /// <inheritdoc />
    public async Task<GeoPoint?> GeocodeAsync(string address, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(address))
        {
            return null;
        }

        var url = $"{BaseUrl}/v1/geocode?q={Uri.EscapeDataString(address)}{_countryParam}&lang=en-US";
        var response = await GetAsync<GeocodeResponse>(url, ct).ConfigureAwait(false);
        if (response?.Results is not [var first, ..])
        {
            return null;
        }

        return first.Coordinate is { Latitude: double latitude, Longitude: double longitude }
            ? new GeoPoint(latitude, longitude)
            : null;
    }

    /// <inheritdoc />
    public async Task<GeocodedTown?> GeocodeTownAsync(string text, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        // Always the United States, whatever Geocoding:LimitToCountries says: the job board's
        // places are US towns keyed by state. The hint makes "Arlington" the one near the board.
        var searchLocation = FormattableString.Invariant($"{_geofence.CenterLatitude},{_geofence.CenterLongitude}");
        var url = $"{BaseUrl}/v1/geocode?q={Uri.EscapeDataString(text)}&limitToCountries=US&lang=en-US" +
            $"&searchLocation={searchLocation}";
        var response = await GetAsync<GeocodeResponse>(url, ct).ConfigureAwait(false);
        return response is null ? null : ParseTown(response);
    }

    /// <summary>
    /// Reads a <c>geocode</c> fixture through the production wire model: of the United States
    /// results that name a locality and a two-letter state, the first in the board's region, else
    /// the first; or null.
    /// </summary>
    public static GeocodedTown? ParseTown(string json) =>
        ParseTown(JsonSerializer.Deserialize<GeocodeResponse>(json)
            ?? throw new JsonException("Apple Maps geocode response was null."));

    private static GeocodedTown? ParseTown(GeocodeResponse response)
    {
        var towns = new List<GeocodedTown>();
        foreach (var result in response.Results ?? [])
        {
            if (result is
                {
                    CountryCode: "US",
                    Coordinate: { Latitude: double latitude, Longitude: double longitude },
                    StructuredAddress: { Locality: { Length: > 0 } town, AdministrativeAreaCode: { Length: 2 } state },
                })
            {
                towns.Add(new GeocodedTown(town, state.ToUpperInvariant(), new GeoPoint(latitude, longitude)));
            }
        }

        return towns.FirstOrDefault(t => JobAreas.RegionStates.Contains(t.State)) ?? towns.FirstOrDefault();
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<AddressSuggestion>> AutocompleteAsync(
        string text, bool unitedStatesOnly = false, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return [];
        }

        var searchLocation = FormattableString.Invariant($"{_geofence.CenterLatitude},{_geofence.CenterLongitude}");
        var country = unitedStatesOnly ? "&limitToCountries=US" : _countryParam;
        var url = $"{BaseUrl}/v1/searchAutocomplete?q={Uri.EscapeDataString(text)}" +
            $"&resultTypeFilter=address{country}&lang=en-US&searchLocation={searchLocation}";

        if (!unitedStatesOnly)
        {
            var venue = await GetAsync<AutocompleteResponse>(url, ct).ConfigureAwait(false);
            return venue is null ? [] : ParseSuggestions(venue);
        }

        var numbered = char.IsDigit(text[0]) && text.Contains(' ');
        var fullAddress = numbered && text.Count(c => c == ',') >= 2;
        if (!fullAddress)
        {
            var response = await GetAsync<AutocompleteResponse>(url, ct).ConfigureAwait(false);
            ct.ThrowIfCancellationRequested();
            if (response?.Results is null)
            {
                throw new HttpRequestException("Address suggestions unavailable.");
            }

            var rows = ParseSuggestions(response)
                .Where(row => !string.IsNullOrWhiteSpace(row.Suburb) && JobPostingRules.IsState(row.State?.ToUpperInvariant())
                    && (!numbered || !string.IsNullOrWhiteSpace(row.AddressLine)))
                .ToList();
            if (rows.Count > 0 || !numbered || response.Results.Count == 0)
            {
                return rows;
            }
        }

        // Some completions are labels without coordinates. Resolve the typed address once, never one call per label.
        var lookup = $"{BaseUrl}/v1/geocode?q={Uri.EscapeDataString(text)}{country}&lang=en-US&searchLocation={searchLocation}";
        var resolved = await GetAsync<GeocodeResponse>(lookup, ct).ConfigureAwait(false);
        ct.ThrowIfCancellationRequested();
        if (resolved?.Results is null)
        {
            throw new HttpRequestException("Address lookup unavailable.");
        }

        var suggestions = new List<AddressSuggestion>();
        foreach (var result in resolved.Results)
        {
            if (result is not { CountryCode: "US", Coordinate: { Latitude: double lat, Longitude: double lng },
                    StructuredAddress: { Locality: { Length: > 0 } town, AdministrativeAreaCode: { Length: 2 } state } address })
            {
                continue;
            }

            var line = address.Street;
            if (numbered && !string.Equals(line?.Split(' ')[0], text.Split(' ')[0], StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            suggestions.Add(new AddressSuggestion(line ?? town, lat, lng, line, town, address.PostCode, state));
        }

        return suggestions;
    }

    /// <summary>
    /// Deserializes a <c>searchAutocomplete</c> fixture through the same typed wire model used in
    /// production. Results without a coordinate are dropped because the port promises a
    /// resolvable place.
    /// </summary>
    public static IReadOnlyList<AddressSuggestion> ParseSuggestions(string json) =>
        ParseSuggestions(JsonSerializer.Deserialize<AutocompleteResponse>(json)
            ?? throw new JsonException("Apple Maps autocomplete response was null."));

    private static IReadOnlyList<AddressSuggestion> ParseSuggestions(AutocompleteResponse response)
    {
        var suggestions = new List<AddressSuggestion>();
        foreach (var result in response.Results ?? [])
        {
            var latitude = result.Location?.Latitude ?? result.Location?.Lat;
            var longitude = result.Location?.Longitude ?? result.Location?.Lng;
            if (latitude is null || longitude is null || result.DisplayLines is null)
            {
                continue;
            }

            var label = string.Join(", ", result.DisplayLines
                .Where(line => !string.IsNullOrWhiteSpace(line)));
            if (label.Length == 0)
            {
                continue;
            }

            string? addressLine = null, suburb = null, postcode = null, state = null;
            if (result.StructuredAddress is { } address)
            {
                addressLine = address.Street;
                suburb = address.Locality;
                postcode = address.PostCode;
                state = address.AdministrativeAreaCode;
            }

            if (string.IsNullOrWhiteSpace(suburb) || string.IsNullOrWhiteSpace(state))
            {
                var parts = label.Split(',', StringSplitOptions.TrimEntries);
                if (parts.Length is 3 or 4 && parts[^1] == "United States" && parts[^3].Length > 0)
                {
                    var region = parts[^2].Split(' ', StringSplitOptions.RemoveEmptyEntries);
                    if (region.Length is 1 or 2 && JobPostingRules.IsState(region[0]))
                    {
                        suburb = parts[^3];
                        state = region[0];
                        if (parts.Length == 4) addressLine ??= parts[0];
                        if (region.Length == 2) postcode ??= region[1];
                    }
                }
            }

            suggestions.Add(new AddressSuggestion(
                label,
                latitude.Value,
                longitude.Value,
                addressLine,
                suburb,
                postcode,
                state));
        }

        return suggestions;
    }

    private async Task<T?> GetAsync<T>(string url, CancellationToken ct) where T : class
    {
        var accessToken = await _tokens.GetAccessTokenAsync(ct).ConfigureAwait(false);
        if (accessToken is null)
        {
            return null;
        }

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", accessToken);

            using var response = await _http.SendAsync(request, ct).ConfigureAwait(false);
            if (!response.IsSuccessStatusCode)
            {
                // 429 means the 25k/day team quota is spent — worth a distinct signal in logs.
                _logger.LogWarning("Apple Maps answered {Status} for {Path}.", (int)response.StatusCode, new Uri(url).AbsolutePath);
                return null;
            }

            return await response.Content.ReadFromJsonAsync<T>(cancellationToken: ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or TaskCanceledException)
        {
            _logger.LogWarning(ex, "Apple Maps call failed for {Path}.", new Uri(url).AbsolutePath);
            return null;
        }
    }

    private sealed class GeocodeResponse
    {
        [JsonPropertyName("results")]
        public List<GeocodeResult>? Results { get; init; }
    }

    private sealed class GeocodeResult
    {
        [JsonPropertyName("coordinate")]
        public Coordinate? Coordinate { get; init; }

        [JsonPropertyName("structuredAddress")]
        public StructuredAddress? StructuredAddress { get; init; }

        [JsonPropertyName("countryCode")]
        public string? CountryCode { get; init; }
    }

    private sealed class Coordinate
    {
        [JsonPropertyName("latitude")]
        public double? Latitude { get; init; }

        [JsonPropertyName("longitude")]
        public double? Longitude { get; init; }
    }

    private sealed class AutocompleteResponse
    {
        [JsonPropertyName("results")]
        public List<AutocompleteResult>? Results { get; init; }
    }

    private sealed class AutocompleteResult
    {
        [JsonPropertyName("displayLines")]
        public List<string?>? DisplayLines { get; init; }

        [JsonPropertyName("location")]
        public AutocompleteLocation? Location { get; init; }

        [JsonPropertyName("structuredAddress")]
        public StructuredAddress? StructuredAddress { get; init; }
    }

    private sealed class AutocompleteLocation
    {
        // Apple's Location schema uses the long names, while its searchAutocomplete example and
        // some responses use lat/lng. Keep that provider inconsistency inside this wire model.
        [JsonPropertyName("latitude")]
        public double? Latitude { get; init; }

        [JsonPropertyName("longitude")]
        public double? Longitude { get; init; }

        [JsonPropertyName("lat")]
        public double? Lat { get; init; }

        [JsonPropertyName("lng")]
        public double? Lng { get; init; }
    }

    private sealed class StructuredAddress
    {
        [JsonPropertyName("fullThoroughfare")]
        public string? FullThoroughfare { get; init; }

        [JsonPropertyName("thoroughfare")]
        public string? Thoroughfare { get; init; }

        [JsonPropertyName("subThoroughfare")]
        public string? SubThoroughfare { get; init; }

        public string? Street => !string.IsNullOrWhiteSpace(FullThoroughfare) ? FullThoroughfare
            : !string.IsNullOrWhiteSpace(Thoroughfare) ? $"{SubThoroughfare} {Thoroughfare}".Trim() : null;

        [JsonPropertyName("locality")]
        public string? Locality { get; init; }

        [JsonPropertyName("administrativeAreaCode")]
        public string? AdministrativeAreaCode { get; init; }

        [JsonPropertyName("postCode")]
        public string? PostCode { get; init; }
    }
}
