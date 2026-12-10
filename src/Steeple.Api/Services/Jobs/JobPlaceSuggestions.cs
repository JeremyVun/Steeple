using System.Text.RegularExpressions;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <inheritdoc cref="IJobPlaceSuggestions" />
public sealed partial class JobPlaceSuggestions(IGeocodingGateway geocoding) : IJobPlaceSuggestions
{
    public const int MinLength = 3;
    public const int MaxLength = 120;
    public const int MaxRows = 6;

    private const int MaxTownLength = 120;

    /// <inheritdoc />
    public async Task<IReadOnlyList<JobPlaceSuggestionDto>> SuggestAsync(string? text, CancellationToken ct = default)
    {
        var query = Whitespace().Replace(text ?? "", " ").Trim();
        if (query.Length is < MinLength or > MaxLength)
        {
            return [];
        }

        var found = await geocoding.AutocompleteAsync(query, unitedStatesOnly: true, ct).ConfigureAwait(false);
        return found
            .Select(ToRow)
            .OfType<JobPlaceSuggestionDto>()
            .DistinctBy(row => row.Label, StringComparer.OrdinalIgnoreCase)
            .Take(MaxRows)
            .ToList();
    }

    /// <summary>A row the posting rules would take as a place, or null: every row has a town and a state.</summary>
    private static JobPlaceSuggestionDto? ToRow(AddressSuggestion found)
    {
        var town = Clean(found.Suburb);
        var state = Clean(found.State)?.ToUpperInvariant();
        var line = Clean(found.AddressLine);
        if (town is null || town.Length > MaxTownLength || !JobPostingRules.IsState(state)
            || line?.Length > JobPostingRules.MaxAddressLineLength)
        {
            return null;
        }

        if (line is null)
        {
            return new JobPlaceSuggestionDto($"{town}, {state}", null, town, state!, null, found.Latitude, found.Longitude);
        }

        var postcode = Clean(found.Postcode) is { Length: <= JobPostingRules.MaxPostcodeLength } code ? code : null;
        var label = postcode is null ? $"{line}, {town}, {state}" : $"{line}, {town}, {state} {postcode}";
        return new JobPlaceSuggestionDto(label, line, town, state!, postcode, found.Latitude, found.Longitude);
    }

    private static string? Clean(string? value) =>
        TypedText.Strip(value) is { } text && !string.IsNullOrWhiteSpace(text) ? text.Trim() : null;

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
