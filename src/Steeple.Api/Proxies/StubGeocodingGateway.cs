using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Steeple.Api.Proxies;
/// <summary>
/// Development stub for <see cref="IGeocodingGateway"/>. Resolves any non-empty address to the
/// beachhead center and returns a small set of canned suggestions. A real provider
/// (Google Places / Apple MapKit) drops in later behind this same port.
/// </summary>
public class StubGeocodingGateway : IGeocodingGateway, ITownGeocoder
{
    private readonly GeofenceOptions _geofence;
    private readonly ILogger<StubGeocodingGateway> _logger;

    /// <summary>Creates the stub gateway using the configured geofence center.</summary>
    public StubGeocodingGateway(IOptions<GeofenceOptions> geofence, ILogger<StubGeocodingGateway> logger)
    {
        _geofence = geofence.Value;
        _logger = logger;
    }

    /// <inheritdoc />
    public Task<GeoPoint?> GeocodeAsync(string address, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(address))
        {
            return Task.FromResult<GeoPoint?>(null);
        }

        _logger.LogInformation(
            "StubGeocodingGateway: dev stub resolving address {Address} to beachhead center ({Lat}, {Lng}).",
            address, _geofence.CenterLatitude, _geofence.CenterLongitude);

        var center = new GeoPoint(_geofence.CenterLatitude, _geofence.CenterLongitude);
        return Task.FromResult<GeoPoint?>(center);
    }

    /// <summary>
    /// Answers any text that has a letter with the beachhead center, echoing the typed town and
    /// the state after a comma ("Ashburn, VA"), else DC. Text with no letter is "not found", so
    /// the dev loop can reach that path too.
    /// </summary>
    public Task<GeocodedTown?> GeocodeTownAsync(string text, CancellationToken ct = default)
    {
        if (!text.Any(char.IsLetter))
        {
            return Task.FromResult<GeocodedTown?>(null);
        }

        var parts = text.Split(',', 2, StringSplitOptions.TrimEntries);
        var state = parts.Length == 2 && parts[1].Length == 2 && parts[1].All(char.IsAsciiLetter)
            ? parts[1].ToUpperInvariant()
            : "DC";
        var center = new GeoPoint(_geofence.CenterLatitude, _geofence.CenterLongitude);
        return Task.FromResult<GeocodedTown?>(new GeocodedTown(parts[0], state, center));
    }

    /// <summary>
    /// For the job board, real addresses and towns in Virginia, DC and Maryland whose label holds the
    /// text typed (commas and capitals aside), so a browser test gets the same rows every run. The
    /// venue form gets its three canned rows whatever is typed.
    /// </summary>
    public Task<IReadOnlyList<AddressSuggestion>> AutocompleteAsync(
        string text, bool unitedStatesOnly = false, CancellationToken ct = default)
    {
        if (unitedStatesOnly)
        {
            var typed = Plain(text);
            return Task.FromResult<IReadOnlyList<AddressSuggestion>>(
                typed.Length == 0 ? [] : JobBoardPlaces.Where(place => Plain(place.Label).Contains(typed, StringComparison.Ordinal)).ToList());
        }

        _logger.LogInformation(
            "StubGeocodingGateway: dev stub returning canned suggestions for {Text}.", text);

        var lat = _geofence.CenterLatitude;
        var lng = _geofence.CenterLongitude;

        IReadOnlyList<AddressSuggestion> suggestions = new List<AddressSuggestion>
        {
            new("120 Church St NE, Vienna, VA 22180", lat, lng, "120 Church St NE", "Vienna", "22180"),
            new("2911 Hunter Mill Rd, Oakton, VA 22124", lat + 0.02, lng - 0.04, "2911 Hunter Mill Rd", "Oakton", "22124"),
            new("2200 Westmoreland St, Falls Church, VA 22043", lat - 0.03, lng + 0.07, "2200 Westmoreland St", "Falls Church", "22043"),
        };

        return Task.FromResult(suggestions);
    }

    private static readonly IReadOnlyList<AddressSuggestion> JobBoardPlaces =
    [
        new("25 W Market St, Leesburg, VA 20176", 39.1154, -77.5653, "25 W Market St", "Leesburg", "20176", "VA"),
        new("750 Miller Dr SE, Leesburg, VA 20175", 39.0903, -77.5385, "750 Miller Dr SE", "Leesburg", "20175", "VA"),
        new("301 King St, Alexandria, VA 22314", 38.8049, -77.0430, "301 King St", "Alexandria", "22314", "VA"),
        new("2100 Clarendon Blvd, Arlington, VA 22201", 38.8904, -77.0855, "2100 Clarendon Blvd", "Arlington", "22201", "VA"),
        new("120 Church St NE, Vienna, VA 22180", 38.9020, -77.2640, "120 Church St NE", "Vienna", "22180", "VA"),
        new("900 E Broad St, Richmond, VA 23219", 37.5413, -77.4332, "900 E Broad St", "Richmond", "23219", "VA"),
        new("101 Independence Ave SE, Washington, DC 20540", 38.8887, -77.0047, "101 Independence Ave SE", "Washington", "20540", "DC"),
        new("111 Maryland Ave, Rockville, MD 20850", 39.0834, -77.1505, "111 Maryland Ave", "Rockville", "20850", "MD"),
        new("100 N Holliday St, Baltimore, MD 21202", 39.2909, -76.6107, "100 N Holliday St", "Baltimore", "21202", "MD"),
        new("Leesburg, VA", 39.1157, -77.5636, null, "Leesburg", null, "VA"),
        new("Alexandria, VA", 38.8048, -77.0469, null, "Alexandria", null, "VA"),
        new("Arlington, VA", 38.8799, -77.1068, null, "Arlington", null, "VA"),
        new("Vienna, VA", 38.9012, -77.2653, null, "Vienna", null, "VA"),
        new("Richmond, VA", 37.5407, -77.4360, null, "Richmond", null, "VA"),
        new("Fredericksburg, VA", 38.3032, -77.4605, null, "Fredericksburg", null, "VA"),
        new("Washington, DC", 38.9072, -77.0369, null, "Washington", null, "DC"),
        new("Rockville, MD", 39.0840, -77.1528, null, "Rockville", null, "MD"),
        new("Silver Spring, MD", 38.9907, -77.0261, null, "Silver Spring", null, "MD"),
        new("Baltimore, MD", 39.2904, -76.6122, null, "Baltimore", null, "MD"),
    ];

    private static string Plain(string text) =>
        string.Join(' ', text.ToLowerInvariant().Split([' ', ','], StringSplitOptions.RemoveEmptyEntries));
}
