using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Tests.Services;

public class JobPlaceSuggestionsTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData(" le ")]
    public async Task Suggest_FewerThanThreeCharacters_AnswersNothing_AndNeverAsksTheProvider(string? text)
    {
        var geocoding = new FixedGeocoding([new("Leesburg, VA", 39.1, -77.5, null, "Leesburg", null, "VA")]);

        Assert.Empty(await new JobPlaceSuggestions(geocoding).SuggestAsync(text));
        Assert.Empty(geocoding.Asked);
    }

    [Fact]
    public async Task Suggest_TextOverTheLimit_AnswersNothing_AndNeverAsksTheProvider()
    {
        var geocoding = new FixedGeocoding([]);

        Assert.Empty(await new JobPlaceSuggestions(geocoding).SuggestAsync(new string('x', JobPlaceSuggestions.MaxLength + 1)));
        Assert.Empty(geocoding.Asked);
    }

    [Fact]
    public async Task Suggest_AsksForTheUnitedStatesOnly_WithTheTextTrimmedAndItsSpacesCollapsed()
    {
        var geocoding = new FixedGeocoding([]);

        Assert.Empty(await new JobPlaceSuggestions(geocoding).SuggestAsync("  25  w\tmarket "));

        Assert.Equal([("25 w market", true)], geocoding.Asked);
    }

    [Fact]
    public async Task Suggest_AnAddressAndATown_AreRowsInTheBoardsOwnWords_WhateverTheProvidersLabelSays()
    {
        var geocoding = new FixedGeocoding(
        [
            new("25 W Market St, Leesburg, VA 20176, United States", 39.1154, -77.5653, " 25 W Market St ", "Leesburg", "20176", "va"),
            new("Leesburg, VA, United States", 39.1157, -77.5636, null, "Leesburg", "20175", "VA"),
            new("Church St, Vienna, VA, United States", 38.9, -77.26, "Church St", "Vienna", null, "VA"),
        ]);

        var rows = await new JobPlaceSuggestions(geocoding).SuggestAsync("leesburg");

        Assert.Equal(
            [
                new JobPlaceSuggestionDto("25 W Market St, Leesburg, VA 20176", "25 W Market St", "Leesburg", "VA", "20176", 39.1154, -77.5653),
                new JobPlaceSuggestionDto("Leesburg, VA", null, "Leesburg", "VA", null, 39.1157, -77.5636),
                new JobPlaceSuggestionDto("Church St, Vienna, VA", "Church St", "Vienna", "VA", null, 38.9, -77.26),
            ],
            rows);
    }

    [Fact]
    public async Task Suggest_DropsARowWithNoTown_NoStateOfTheUnitedStates_OrALineTooLongToStore_AndARepeat()
    {
        var geocoding = new FixedGeocoding(
        [
            new("No structured address", 1.5, 2.5),
            new("Somewhere, VA", 38, -78, null, " ", null, "VA"),
            new("Varese, VA, Italy", 45.8, 8.8, null, "Varese", null, "ZZ"),
            new("Toronto, ON", 43.6, -79.4, null, "Toronto", null, "ON"),
            new("Leesburg, Virginia", 39.1, -77.5, null, "Leesburg", null, "Virginia"),
            new("A long line", 39.1, -77.5, new string('x', 201), "Leesburg", "20176", "VA"),
            new("Leesburg, VA", 39.1157, -77.5636, null, "Leesburg", null, "VA"),
            new("Leesburg, VA, United States", 39.2, -77.6, null, "leesburg", null, "va"),
        ]);

        var rows = await new JobPlaceSuggestions(geocoding).SuggestAsync("leesburg");

        Assert.Equal([new JobPlaceSuggestionDto("Leesburg, VA", null, "Leesburg", "VA", null, 39.1157, -77.5636)], rows);
    }

    [Fact]
    public async Task Suggest_AnswersAtMostSixRows_AndAPostcodeTooLongToStoreIsLeftOff()
    {
        var geocoding = new FixedGeocoding(
            Enumerable.Range(1, 9)
                .Select(n => new AddressSuggestion($"{n} Main St", 39, -77, $"{n} Main St", "Leesburg", "20176-1234-5", "VA"))
                .ToList());

        var rows = await new JobPlaceSuggestions(geocoding).SuggestAsync("main st");

        Assert.Equal(JobPlaceSuggestions.MaxRows, rows.Count);
        Assert.Equal(new JobPlaceSuggestionDto("1 Main St, Leesburg, VA", "1 Main St", "Leesburg", "VA", null, 39, -77), rows[0]);
    }

    private sealed class FixedGeocoding(IReadOnlyList<AddressSuggestion> answer) : IGeocodingGateway
    {
        public List<(string Text, bool UnitedStatesOnly)> Asked { get; } = [];

        public Task<GeoPoint?> GeocodeAsync(string address, CancellationToken ct = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<AddressSuggestion>> AutocompleteAsync(
            string text, bool unitedStatesOnly = false, CancellationToken ct = default)
        {
            Asked.Add((text, unitedStatesOnly));
            return Task.FromResult(answer);
        }
    }
}
