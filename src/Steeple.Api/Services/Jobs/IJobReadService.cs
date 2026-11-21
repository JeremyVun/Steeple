using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>The public, anonymous reads of the job board (docs/contracts/jobs.md).</summary>
public interface IJobReadService
{
    /// <summary>Every listed role up to the board cap, newest first, with the areas and the true total.</summary>
    Task<JobBoardDto> GetBoardAsync(CancellationToken ct = default);

    /// <summary>One listed role in full, or null when the slug is unknown or the role is not listed.</summary>
    Task<JobDetailDto?> GetBySlugAsync(string slug, CancellationToken ct = default);

    /// <summary>The United States town the Where-box text names, or null when there is none.</summary>
    Task<JobPlaceDto?> FindWhereAsync(string? text, CancellationToken ct = default);

    /// <summary>What the server-rendered role page needs, or null when the slug is unknown or the role is not listed.</summary>
    Task<JobRolePage?> GetRolePageAsync(string slug, CancellationToken ct = default);

    /// <summary>Every listed role's address and last change, for the sitemap.</summary>
    Task<IReadOnlyList<ListedJobAddress>> GetListedAddressesAsync(CancellationToken ct = default);
}

/// <summary>A listed role as the wire carries it, with the instant it leaves the board.</summary>
public sealed record JobRolePage(JobDetailDto Role, DateTimeOffset ExpiresAtUtc);
