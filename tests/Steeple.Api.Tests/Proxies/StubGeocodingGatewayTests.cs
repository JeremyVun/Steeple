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

    [Theory]
    [InlineData("lees", "25 W Market St, Leesburg, VA 20176|750 Miller Dr SE, Leesburg, VA 20175|Leesburg, VA")]
    [InlineData("  LEESBURG   va ", "25 W Market St, Leesburg, VA 20176|750 Miller Dr SE, Leesburg, VA 20175|Leesburg, VA")]
    [InlineData("25 w market", "25 W Market St, Leesburg, VA 20176")]
    [InlineData("Rockville, MD", "111 Maryland Ave, Rockville, MD 20850|Rockville, MD")]
    [InlineData("Leesburg, Virginia", "")]
    [InlineData("zzqx", "")]
    [InlineData(" , ", "")]
    public async Task AutocompleteAsync_ForTheJobBoard_AnswersItsFixedPlacesWhoseLabelHoldsTheText(string text, string labels) =>
        Assert.Equal(labels, string.Join('|', (await Gateway.AutocompleteAsync(text, unitedStatesOnly: true)).Select(place => place.Label)));

    [Fact]
    public async Task AutocompleteAsync_ForTheJobBoard_EveryPlaceHasATownAndState_AndAnAddressItsPostcode()
    {
        var places = await Gateway.AutocompleteAsync("a", unitedStatesOnly: true);

        Assert.True(places.Count > 10);
        Assert.All(places, place =>
        {
            Assert.False(string.IsNullOrEmpty(place.Suburb));
            Assert.Contains(place.State, new[] { "VA", "DC", "MD" });
            Assert.Equal(place.AddressLine is null, place.Postcode is null);
        });
    }

    [Fact]
    public async Task AutocompleteAsync_ForTheVenueForm_KeepsItsThreeCannedRowsWhateverIsTyped() =>
        Assert.Equal(3, (await Gateway.AutocompleteAsync("zzqx")).Count);
}
