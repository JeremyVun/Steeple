using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// What the posting form's Location box offers as an employer types (docs/contracts/jobs.md):
/// street addresses and towns in the United States, each with its town and state.
/// </summary>
public interface IJobPlaceSuggestions
{
    /// <summary>At most <see cref="JobPlaceSuggestions.MaxRows"/> places; none for short text or when the provider cannot be reached.</summary>
    Task<IReadOnlyList<JobPlaceSuggestionDto>> SuggestAsync(string? text, CancellationToken ct = default);
}
