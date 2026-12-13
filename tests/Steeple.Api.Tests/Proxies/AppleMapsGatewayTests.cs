using System.Net;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Steeple.Api.Tests.Proxies;

public class AppleMapsGatewayTests
{
    private sealed class MapsHandler : HttpMessageHandler, IHttpClientFactory
    {
        public List<Uri> Calls { get; } = [];
        public HttpStatusCode Status { get; init; } = HttpStatusCode.OK;
        public string Autocomplete { get; init; } = """{"results":[{"displayLines":["25 W Market St"]}]}""";

        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var uri = request.RequestUri!;
            var token = uri.AbsolutePath == "/v1/token";
            if (!token) Calls.Add(uri);
            var body = uri.AbsolutePath switch
            {
                "/v1/token" => """{"accessToken":"test","expiresInSeconds":3600}""",
                "/v1/searchAutocomplete" => Autocomplete,
                "/v1/geocode" => """
                    {"results":[
                      {"countryCode":"US","coordinate":{"latitude":39.115,"longitude":-77.565},
                       "structuredAddress":{"subThoroughfare":"25","thoroughfare":"W Market St","locality":"Leesburg",
                           "administrativeAreaCode":"VA","postCode":"20176"}},
                      {"countryCode":"US","coordinate":{"latitude":39,"longitude":-77},
                       "structuredAddress":{"locality":"Leesburg","administrativeAreaCode":"VA"}}
                    ]}
                    """,
                _ => throw new InvalidOperationException(uri.AbsolutePath),
            };
            return Task.FromResult(new HttpResponseMessage(token ? HttpStatusCode.OK : Status)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json"),
            });
        }
    }

    private static async Task<IReadOnlyList<Steeple.Api.Contracts.Jobs.JobPlaceSuggestionDto>> Search(MapsHandler handler, string text)
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var options = Options.Create(new GeocodingOptions { ApplePrivateKey = key.ExportPkcs8PrivateKeyPem() });
        using var tokens = new AppleMapsTokenProvider(handler, options, NullLogger<AppleMapsTokenProvider>.Instance);
        using var client = handler.CreateClient("test");
        var gateway = new AppleMapsGeocodingGateway(client, tokens, Options.Create(new GeofenceOptions()), options,
            NullLogger<AppleMapsGeocodingGateway>.Instance);
        return await new JobPlaceSuggestions(gateway).SuggestAsync(text);
    }

    [Fact]
    public async Task JobAddress_UsesApplesUsDisplayLinesWhenStructuredAddressIsAbsent()
    {
        using var handler = new MapsHandler
        {
            Autocomplete = """
                {"results":[
                  {"displayLines":["11 Maryland Ave","Annapolis, MD, United States"],
                   "location":{"latitude":38.981407165527344,"longitude":-76.4881591796875}},
                  {"displayLines":["11 Maryland Ave","Gaithersburg, MD, United States"],
                   "location":{"latitude":39.146018981933594,"longitude":-77.200927734375}},
                  {"displayLines":["Leesburg, VA","United States"],
                   "location":{"latitude":39.115692138671875,"longitude":-77.56541442871094}},
                  {"displayLines":["Ontario","Canada"],"location":{"latitude":50,"longitude":-80}},
                  {"displayLines":["Virginia","United States"],"location":{"latitude":38,"longitude":-77}}
                ]}
                """,
        };
        var street = await Search(handler, "11 mary");
        Assert.Equal(["11 Maryland Ave, Annapolis, MD", "11 Maryland Ave, Gaithersburg, MD"], street.Select(row => row.Label));
        Assert.Equal("11 Maryland Ave", street[0].AddressLine);
        Assert.Equal(38.981407165527344, street[0].Lat);
        Assert.Single(handler.Calls);
        var town = Assert.Single(await Search(handler, "lees"), row => row.AddressLine is null);
        Assert.Equal("Leesburg, VA", town.Label);
        Assert.Equal(2, handler.Calls.Count);
    }

    [Theory]
    [InlineData("25 w market st, leesburg, VA 20176", 1)]
    [InlineData("25 w mar", 2)]
    public async Task JobAddress_ResolvesFullAddressesAndIncompleteSuggestions(string query, int calls)
    {
        using var handler = new MapsHandler();
        var row = Assert.Single(await Search(handler, query));
        Assert.Equal("25 W Market St, Leesburg, VA 20176", row.Label);
        Assert.Equal(39.115, row.Lat);
        Assert.Equal(calls, handler.Calls.Count);
        Assert.Equal("/v1/geocode", handler.Calls.Last().AbsolutePath);
        Assert.All(handler.Calls, uri => Assert.Contains("limitToCountries=US", uri.Query));
    }

    [Fact]
    public async Task JobAddress_NeverReplacesANumberWithTheTownOrAnotherBuilding()
    {
        using var handler = new MapsHandler();
        Assert.Empty(await Search(handler, "11 Mary"));
    }

    [Fact]
    public async Task JobAddress_DistinguishesAnOutageFromNoMatches()
    {
        using var outage = new MapsHandler { Status = HttpStatusCode.ServiceUnavailable };
        await Assert.ThrowsAsync<HttpRequestException>(() => Search(outage, "lees"));
        using var noMatch = new MapsHandler { Autocomplete = """{"results":[]}""" };
        Assert.Empty(await Search(noMatch, "nowhere"));
        Assert.Single(noMatch.Calls);
    }

    [Fact]
    public void CreateAuthorizationToken_MintsAVerifiableEs256TeamJwt()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var now = DateTimeOffset.FromUnixTimeSeconds(1_700_000_000);

        var token = AppleMapsTokenProvider.CreateAuthorizationToken(key, "TEAM123456", "KEY9876543", now, TimeSpan.FromMinutes(20));

        var parts = token.Split('.');
        Assert.Equal(3, parts.Length);

        using var header = JsonDocument.Parse(FromBase64Url(parts[0]));
        Assert.Equal("ES256", header.RootElement.GetProperty("alg").GetString());
        Assert.Equal("KEY9876543", header.RootElement.GetProperty("kid").GetString());
        Assert.Equal("JWT", header.RootElement.GetProperty("typ").GetString());

        using var payload = JsonDocument.Parse(FromBase64Url(parts[1]));
        Assert.Equal("TEAM123456", payload.RootElement.GetProperty("iss").GetString());
        Assert.Equal("server_api", payload.RootElement.GetProperty("scope").GetString());
        Assert.Equal(1_700_000_000, payload.RootElement.GetProperty("iat").GetInt64());
        Assert.Equal(1_700_000_000 + 1200, payload.RootElement.GetProperty("exp").GetInt64());

        // JWS ES256 signatures are the raw r||s form — verifiable with the same key.
        var signingInput = Encoding.UTF8.GetBytes($"{parts[0]}.{parts[1]}");
        Assert.True(key.VerifyData(signingInput, FromBase64Url(parts[2]), HashAlgorithmName.SHA256));
    }

    [Fact]
    public void ImportPrivateKey_AcceptsPemAndBareBase64()
    {
        using var original = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var pkcs8 = original.ExportPkcs8PrivateKey();
        var pem = $"-----BEGIN PRIVATE KEY-----\n{Convert.ToBase64String(pkcs8)}\n-----END PRIVATE KEY-----";

        using var fromPem = AppleMapsTokenProvider.ImportPrivateKey(pem);
        using var fromBase64 = AppleMapsTokenProvider.ImportPrivateKey(Convert.ToBase64String(pkcs8));

        var payload = Encoding.UTF8.GetBytes("steeple");
        Assert.True(original.VerifyData(payload, fromPem.SignData(payload, HashAlgorithmName.SHA256), HashAlgorithmName.SHA256));
        Assert.True(original.VerifyData(payload, fromBase64.SignData(payload, HashAlgorithmName.SHA256), HashAlgorithmName.SHA256));
    }

    [Fact]
    public void ParseSuggestions_KeepsResolvedAddressesAndDropsQueryCompletions()
    {
        var json = """
        {
          "results": [
            { "completionUrl": "/v1/search?q=Museums", "displayLines": ["Museums", "Search Nearby"] },
            {
              "displayLines": ["151 3rd St", "San Francisco, CA 94103, United States"],
              "location": { "latitude": 37.7857, "longitude": -122.4011 },
              "structuredAddress": {
                "locality": "San Francisco",
                "administrativeArea": "California",
                "administrativeAreaCode": "CA",
                "postCode": "94103",
                "thoroughfare": "3rd St",
                "subThoroughfare": "151",
                "fullThoroughfare": "151 3rd St"
              }
            },
            {
              "displayLines": ["Leesburg", "VA, United States"],
              "location": { "latitude": 39.1157, "longitude": -77.5636 },
              "structuredAddress": { "locality": "Leesburg", "administrativeAreaCode": "VA" }
            },
            { "displayLines": ["No structured address"], "location": { "lat": 1.5, "lng": 2.5 } },
            { "displayLines": ["Incomplete coordinate"], "location": {} }
          ]
        }
        """;

        var suggestions = AppleMapsGeocodingGateway.ParseSuggestions(json);

        Assert.Equal(3, suggestions.Count);
        var first = suggestions[0];
        Assert.Equal("151 3rd St, San Francisco, CA 94103, United States", first.Label);
        Assert.Equal(37.7857, first.Latitude);
        Assert.Equal(-122.4011, first.Longitude);
        Assert.Equal("151 3rd St", first.AddressLine);
        Assert.Equal("San Francisco", first.Suburb);
        Assert.Equal("94103", first.Postcode);
        Assert.Equal("CA", first.State);

        Assert.Equal(
            new AddressSuggestion("Leesburg, VA, United States", 39.1157, -77.5636, null, "Leesburg", null, "VA"), suggestions[1]);

        var second = suggestions[2];
        Assert.Equal("No structured address", second.Label);
        Assert.Equal(1.5, second.Latitude);
        Assert.Equal(2.5, second.Longitude);
        Assert.Null(second.AddressLine);
        Assert.Null(second.Suburb);
        Assert.Null(second.Postcode);
        Assert.Null(second.State);
    }

    [Fact]
    public void ParseTown_TakesTheFirstUnitedStatesResultThatNamesATownAndState()
    {
        var json = """
        {
          "results": [
            {
              "coordinate": { "latitude": 51.5, "longitude": -0.12 },
              "structuredAddress": { "locality": "Ashburn", "administrativeAreaCode": "EN" },
              "countryCode": "GB"
            },
            {
              "coordinate": { "latitude": 37.4316, "longitude": -78.6569 },
              "structuredAddress": { "administrativeArea": "Virginia", "administrativeAreaCode": "VA" },
              "countryCode": "US"
            },
            {
              "coordinate": { "latitude": 39.0437, "longitude": -77.4875 },
              "name": "Ashburn",
              "formattedAddressLines": ["Ashburn, VA", "United States"],
              "structuredAddress": {
                "administrativeArea": "Virginia",
                "administrativeAreaCode": "va",
                "locality": "Ashburn"
              },
              "country": "United States",
              "countryCode": "US"
            },
            {
              "coordinate": { "latitude": 31.7, "longitude": -83.65 },
              "structuredAddress": { "administrativeAreaCode": "GA", "locality": "Ashburn" },
              "countryCode": "US"
            }
          ]
        }
        """;

        var town = AppleMapsGeocodingGateway.ParseTown(json);

        Assert.Equal(new GeocodedTown("Ashburn", "VA", new GeoPoint(39.0437, -77.4875)), town);
    }

    [Fact]
    public void ParseTown_PrefersATownInTheBoardsRegion()
    {
        var json = """
        {
          "results": [
            {
              "coordinate": { "latitude": 32.7356, "longitude": -97.1083 },
              "structuredAddress": { "locality": "Arlington", "administrativeAreaCode": "TX" },
              "countryCode": "US"
            },
            {
              "coordinate": { "latitude": 38.8816, "longitude": -77.091 },
              "structuredAddress": { "locality": "Arlington", "administrativeAreaCode": "VA" },
              "countryCode": "US"
            }
          ]
        }
        """;

        Assert.Equal("VA", AppleMapsGeocodingGateway.ParseTown(json)!.State);
    }

    [Theory]
    [InlineData("""{ "results": [] }""")]
    [InlineData("""{ "results": [ { "structuredAddress": { "locality": "Ashburn", "administrativeAreaCode": "VA" }, "countryCode": "US" } ] }""")]
    [InlineData("""{ "results": [ { "coordinate": { "latitude": 1, "longitude": 2 }, "structuredAddress": { "locality": "Ashburn", "administrativeAreaCode": "VA" } } ] }""")]
    public void ParseTown_WithoutAPointATownAStateAndTheUnitedStates_IsNull(string json) =>
        Assert.Null(AppleMapsGeocodingGateway.ParseTown(json));

    private static byte[] FromBase64Url(string value)
    {
        var padded = value.Replace('-', '+').Replace('_', '/');
        return Convert.FromBase64String(padded.PadRight(padded.Length + (4 - padded.Length % 4) % 4, '='));
    }
}
