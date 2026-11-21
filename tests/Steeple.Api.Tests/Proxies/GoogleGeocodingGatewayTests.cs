using System.Net;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Steeple.Api.Tests.Proxies;

public class GoogleGeocodingGatewayTests
{
    [Fact]
    public async Task GeocodeAsync_DeserializesResolvedLocation()
    {
        var gateway = CreateGateway("""
        {
          "status": "OK",
          "results": [
            {
              "geometry": {
                "location": { "lat": 38.8816, "lng": -77.0910 }
              }
            }
          ]
        }
        """);

        var point = await gateway.GeocodeAsync("400 Maple Avenue West");

        Assert.NotNull(point);
        Assert.Equal(38.8816, point.Value.Latitude);
        Assert.Equal(-77.0910, point.Value.Longitude);
    }

    [Theory]
    [InlineData("{\"status\":\"ZERO_RESULTS\",\"results\":[]}")]
    [InlineData("{\"status\":\"OK\",\"results\":[{\"geometry\":{\"location\":{}}}]}")]
    public async Task GeocodeAsync_UnresolvedResponse_ReturnsNull(string json)
    {
        var gateway = CreateGateway(json);

        Assert.Null(await gateway.GeocodeAsync("unknown"));
    }

    [Fact]
    public async Task GeocodeTownAsync_ReadsTheTownStateAndPointOfAUnitedStatesResult()
    {
        var gateway = CreateGateway("""
        {
          "status": "OK",
          "results": [
            {
              "address_components": [
                { "long_name": "Purcellville", "short_name": "Purcellville", "types": ["locality", "political"] },
                { "long_name": "Loudoun County", "short_name": "Loudoun County", "types": ["administrative_area_level_2", "political"] },
                { "long_name": "Virginia", "short_name": "VA", "types": ["administrative_area_level_1", "political"] },
                { "long_name": "United States", "short_name": "US", "types": ["country", "political"] }
              ],
              "geometry": { "location": { "lat": 39.1368, "lng": -77.7147 } }
            }
          ]
        }
        """);

        var town = await gateway.GeocodeTownAsync("purcellville");

        Assert.Equal(new GeocodedTown("Purcellville", "VA", new GeoPoint(39.1368, -77.7147)), town);
    }

    [Theory]
    [InlineData("{\"status\":\"ZERO_RESULTS\",\"results\":[]}")]
    [InlineData("{\"status\":\"OK\",\"results\":[{\"geometry\":{\"location\":{\"lat\":38.0,\"lng\":-78.5}},\"address_components\":[{\"long_name\":\"Virginia\",\"short_name\":\"VA\",\"types\":[\"administrative_area_level_1\"]},{\"long_name\":\"United States\",\"short_name\":\"US\",\"types\":[\"country\"]}]}]}")]
    [InlineData("{\"status\":\"OK\",\"results\":[{\"geometry\":{\"location\":{\"lat\":43.7,\"lng\":-79.4}},\"address_components\":[{\"long_name\":\"Toronto\",\"short_name\":\"Toronto\",\"types\":[\"locality\"]},{\"long_name\":\"Ontario\",\"short_name\":\"ON\",\"types\":[\"administrative_area_level_1\"]},{\"long_name\":\"Canada\",\"short_name\":\"CA\",\"types\":[\"country\"]}]}]}")]
    public async Task GeocodeTownAsync_NoResultNoTownOrAnotherCountry_ReturnsNull(string json)
    {
        var gateway = CreateGateway(json);

        Assert.Null(await gateway.GeocodeTownAsync("somewhere"));
    }

    private static GoogleGeocodingGateway CreateGateway(string json)
    {
        var http = new HttpClient(new JsonHandler(json));
        return new GoogleGeocodingGateway(
            http,
            Options.Create(new GeocodingOptions { GoogleApiKey = "test-key" }),
            NullLogger<GoogleGeocodingGateway>.Instance);
    }

    private sealed class JsonHandler(string json) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(json, System.Text.Encoding.UTF8, "application/json"),
            });
    }
}
