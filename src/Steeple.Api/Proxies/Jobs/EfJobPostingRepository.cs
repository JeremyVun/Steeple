using Microsoft.EntityFrameworkCore;

namespace Steeple.Api.Proxies.Jobs;

/// <summary>
/// EF adapter for an employer's writes and own reads. The two things EF cannot say are raw SQL
/// here: the per-owner advisory lock, and the town insert that yields to a concurrent one (the
/// unique key on lower("Town") exists only in 027-jobs.sql).
/// </summary>
public sealed class EfJobPostingRepository(SteepleDbContext db) : IJobPostingRepository
{
    /// <inheritdoc />
    public async Task LockOwnerAsync(Guid ownerUserId, CancellationToken ct = default)
    {
        var key = $"jobs-post:{ownerUserId:N}";
        await db.Database
            .ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct)
            .ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<Guid?> FindIdempotentJobIdAsync(Guid ownerUserId, Guid key, CancellationToken ct = default)
    {
        var record = await db.IdempotencyRecords
            .AsNoTracking()
            .FirstOrDefaultAsync(r => r.UserId == ownerUserId && r.Scope == IdempotencyScopes.JobPost && r.Key == key, ct)
            .ConfigureAwait(false);
        return record?.ResourceId;
    }

    /// <inheritdoc />
    public Task<JobOrganization?> FindOrganizationAsync(Guid ownerUserId, string name, CancellationToken ct = default) =>
        db.JobOrganizations.FirstOrDefaultAsync(
            organization => organization.OwnerUserId == ownerUserId && organization.Name.ToLower() == name.ToLower(), ct);

    /// <inheritdoc />
    public Task<bool> HasOtherRolesAsync(Guid organizationId, Guid exceptJobId, CancellationToken ct = default) =>
        db.Jobs.AnyAsync(job => job.OrganizationId == organizationId && job.Id != exceptJobId, ct);

    /// <inheritdoc />
    public Task DeleteOrganizationIfUnusedAsync(Guid organizationId, CancellationToken ct = default) =>
        db.JobOrganizations
            .Where(organization => organization.Id == organizationId && !db.Jobs.Any(job => job.OrganizationId == organizationId))
            .ExecuteDeleteAsync(ct);

    /// <inheritdoc />
    public async Task<IReadOnlyList<JobOrganization>> GetOrganizationsAsync(Guid ownerUserId, CancellationToken ct = default) =>
        await db.JobOrganizations
            .AsNoTracking()
            .Where(organization => organization.OwnerUserId == ownerUserId)
            .OrderBy(organization => organization.Name)
            .ThenBy(organization => organization.Id)
            .ToListAsync(ct)
            .ConfigureAwait(false);

    /// <inheritdoc />
    public Task<int> CountListedAsync(Guid ownerUserId, DateTimeOffset now, CancellationToken ct = default) =>
        db.Jobs
            .Where(JobListingRule.Listed(now))
            .CountAsync(job => job.Organization!.OwnerUserId == ownerUserId, ct);

    /// <inheritdoc />
    public Task<JobPlace?> FindPlaceAsync(string town, string state, CancellationToken ct = default) =>
        db.JobPlaces.FirstOrDefaultAsync(place => place.Town.ToLower() == town.ToLower() && place.State == state, ct);

    /// <inheritdoc />
    public async Task<JobPlace> AddPlaceIfAbsentAsync(JobPlace place, CancellationToken ct = default)
    {
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO job_places ("Id", "Town", "State", "Latitude", "Longitude", "AreaKey", "CreatedAtUtc")
            VALUES ({place.Id}, {place.Town}, {place.State}, {place.Latitude}, {place.Longitude}, {place.AreaKey}, {place.CreatedAtUtc})
            ON CONFLICT (lower("Town"), "State") DO NOTHING
            """,
            ct).ConfigureAwait(false);

        return await FindPlaceAsync(place.Town, place.State, ct).ConfigureAwait(false)
            ?? throw new InvalidOperationException("The town vanished between insert and read-back.");
    }

    /// <inheritdoc />
    public async Task AddAsync(Job job, IdempotencyRecord? idempotency, CancellationToken ct = default)
    {
        db.Jobs.Add(job);
        if (idempotency is not null)
        {
            db.IdempotencyRecords.Add(idempotency);
        }

        await db.SaveChangesAsync(ct).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public Task<Job?> FindOwnedAsync(Guid jobId, Guid ownerUserId, CancellationToken ct = default) =>
        db.Jobs
            .Include(job => job.Organization)
            .Include(job => job.Place)
            .FirstOrDefaultAsync(job => job.Id == jobId && job.Organization!.OwnerUserId == ownerUserId, ct);

    /// <inheritdoc />
    public async Task<IReadOnlyList<Job>> GetOwnedAsync(Guid ownerUserId, int limit, CancellationToken ct = default) =>
        await db.Jobs
            .AsNoTracking()
            .Include(job => job.Organization)
            .Include(job => job.Place)
            .Where(job => job.Organization!.OwnerUserId == ownerUserId)
            .OrderByDescending(job => job.PublishedAtUtc)
            .ThenBy(job => job.Id)
            .Take(limit)
            .ToListAsync(ct)
            .ConfigureAwait(false);

    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<Guid, int>> CountApplicationsAsync(
        IReadOnlyCollection<Guid> jobIds, CancellationToken ct = default) =>
        await db.JobApplications
            .Where(application => jobIds.Contains(application.JobId))
            .GroupBy(application => application.JobId)
            .Select(group => new { JobId = group.Key, Count = group.Count() })
            .ToDictionaryAsync(row => row.JobId, row => row.Count, ct)
            .ConfigureAwait(false);

    /// <inheritdoc />
    public Task SaveChangesAsync(CancellationToken ct = default) => db.SaveChangesAsync(ct);
}
