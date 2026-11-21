using System.Text.RegularExpressions;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <inheritdoc cref="IJobReadService" />
public sealed partial class JobReadService(
    IJobRepository jobs, ITownGeocoder towns, JobWhereCache whereCache, TimeProvider clock) : IJobReadService
{
    /// <summary>The most roles one board read returns; the page holds them all in memory.</summary>
    public const int BoardCap = 500;

    private const int WhereMinLength = 2;
    private const int WhereMaxLength = 80;

    private static readonly IReadOnlyList<JobAreaDto> Areas = JobAreas.All.Select(area => area.ToDto()).ToList();

    /// <inheritdoc />
    public async Task<JobBoardDto> GetBoardAsync(CancellationToken ct = default)
    {
        var listed = await jobs.GetListedAsync(clock.GetUtcNow(), BoardCap, ct).ConfigureAwait(false);
        return new JobBoardDto(listed.Jobs.Select(job => job.ToSummaryDto()).ToList(), listed.TotalCount, Areas);
    }

    /// <inheritdoc />
    public async Task<JobDetailDto?> GetBySlugAsync(string slug, CancellationToken ct = default)
    {
        var job = await jobs.FindListedBySlugAsync(slug, clock.GetUtcNow(), ct).ConfigureAwait(false);
        return job?.ToDetailDto();
    }

    /// <inheritdoc />
    public async Task<JobRolePage?> GetRolePageAsync(string slug, CancellationToken ct = default)
    {
        var job = await jobs.FindListedBySlugAsync(slug, clock.GetUtcNow(), ct).ConfigureAwait(false);
        return job is null ? null : new JobRolePage(job.ToDetailDto(), job.ExpiresAtUtc);
    }

    /// <inheritdoc />
    public Task<IReadOnlyList<ListedJobAddress>> GetListedAddressesAsync(CancellationToken ct = default) =>
        jobs.GetListedAddressesAsync(clock.GetUtcNow(), ct);

    /// <inheritdoc />
    public async Task<JobPlaceDto?> FindWhereAsync(string? text, CancellationToken ct = default)
    {
        var query = Whitespace().Replace(text ?? "", " ").Trim();
        if (query.Length is < WhereMinLength or > WhereMaxLength)
        {
            return null;
        }

        var key = query.ToLowerInvariant();
        if (whereCache.TryGet(key, out var remembered))
        {
            return remembered;
        }

        var town = await towns.GeocodeTownAsync(query, ct).ConfigureAwait(false);
        if (town is null || !TownMatch.Names(query, town.Town))
        {
            // Not remembered: the port cannot tell "no such town" from a provider outage.
            return null;
        }

        var answer = new JobPlaceDto(
            town.Town,
            town.State,
            town.Point.Latitude,
            town.Point.Longitude,
            JobAreas.KeyFor(town.State, town.Point.Latitude, town.Point.Longitude));
        whereCache.Set(key, answer);
        return answer;
    }

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
