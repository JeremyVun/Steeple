using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Steeple.Api.Tests.Proxies;

public class StubGeocodingGatewayTests
{
    private static readonly StubGeocodingGateway Gateway = new(
        Options.Create(new GeofenceOptions { CenterLatitude = 38.9072, CenterLongitude = -77.0369 }),
        NullLogger<StubGeocodingGateway>.Instance);

    [Theory]
    [InlineData("Ashburn, va", "Ashburn", "VA")]
    [InlineData("Ashburn", "Ashburn", "DC")]
    [InlineData("Front Royal, Virginia", "Front Royal", "DC")]
    public async Task GeocodeTownAsync_EchoesTheTypedTownAtTheBeachheadCenter(string text, string town, string state) =>
        Assert.Equal(
            new GeocodedTown(town, state, new GeoPoint(38.9072, -77.0369)),
            await Gateway.GeocodeTownAsync(text));

    [Fact]
    public async Task GeocodeTownAsync_TextWithNoLetter_IsNotFound() =>
        Assert.Null(await Gateway.GeocodeTownAsync("0000"));
}
