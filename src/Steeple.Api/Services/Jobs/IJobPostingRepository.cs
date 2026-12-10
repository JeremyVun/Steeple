namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Persistence port for an employer's writes and own reads. Entities it returns are tracked, so
/// the service changes them and calls <see cref="SaveChangesAsync"/>.
/// </summary>
public interface IJobPostingRepository
{
    /// <summary>
    /// Makes this owner's publishes and reopens take turns until the surrounding transaction ends,
    /// so the role cap cannot be raced past and two publishes under a new name make one organization.
    /// </summary>
    Task LockOwnerAsync(Guid ownerUserId, CancellationToken ct = default);

    /// <summary>The role this owner already published with this <c>Idempotency-Key</c>, or null.</summary>
    Task<Guid?> FindIdempotentJobIdAsync(Guid ownerUserId, Guid key, CancellationToken ct = default);

    /// <summary>The owner's organization of this name, whatever its capitals.</summary>
    Task<JobOrganization?> FindOrganizationAsync(Guid ownerUserId, string name, CancellationToken ct = default);

    /// <summary>Whether a role other than <paramref name="exceptJobId"/> is posted under the organization.</summary>
    Task<bool> HasOtherRolesAsync(Guid organizationId, Guid exceptJobId, CancellationToken ct = default);

    /// <summary>Deletes the organization when no role is posted under it.</summary>
    Task DeleteOrganizationIfUnusedAsync(Guid organizationId, CancellationToken ct = default);

    Task<IReadOnlyList<JobOrganization>> GetOrganizationsAsync(Guid ownerUserId, CancellationToken ct = default);

    /// <summary>How many of the owner's roles <see cref="JobListingRule"/> counts as listed at <paramref name="now"/>.</summary>
    Task<int> CountListedAsync(Guid ownerUserId, DateTimeOffset now, CancellationToken ct = default);

    /// <summary>The stored town of this name, whatever its capitals, in this state.</summary>
    Task<JobPlace?> FindPlaceAsync(string town, string state, CancellationToken ct = default);

    /// <summary>Stores the town unless another request already has, and returns the stored row either way.</summary>
    Task<JobPlace> AddPlaceIfAbsentAsync(JobPlace place, CancellationToken ct = default);

    /// <summary>Saves a new role with its organization, when that is new too, and the key that bought it.</summary>
    Task AddAsync(Job job, IdempotencyRecord? idempotency, CancellationToken ct = default);

    /// <summary>The role with its organization and place, or null when it is unknown or another owner's.</summary>
    Task<Job?> FindOwnedAsync(Guid jobId, Guid ownerUserId, CancellationToken ct = default);

    /// <summary>The owner's newest <paramref name="limit"/> roles in any status, newest first, with organization and place.</summary>
    Task<IReadOnlyList<Job>> GetOwnedAsync(Guid ownerUserId, int limit, CancellationToken ct = default);

    /// <summary>Applications received per role; a role with none is absent.</summary>
    Task<IReadOnlyDictionary<Guid, int>> CountApplicationsAsync(
        IReadOnlyCollection<Guid> jobIds, CancellationToken ct = default);

    Task SaveChangesAsync(CancellationToken ct = default);
}
