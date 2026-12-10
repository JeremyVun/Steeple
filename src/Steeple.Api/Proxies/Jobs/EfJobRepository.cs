using Microsoft.EntityFrameworkCore;

namespace Steeple.Api.Proxies.Jobs;

/// <summary>EF adapter for job-board reads; the listed rule runs in SQL.</summary>
public sealed class EfJobRepository(SteepleDbContext db) : IJobRepository
{
    /// <inheritdoc />
    public async Task<ListedJobs> GetListedAsync(DateTimeOffset now, int limit, CancellationToken ct = default)
    {
        var listed = db.Jobs.AsNoTracking().Where(JobListingRule.Listed(now));
        var total = await listed.CountAsync(ct).ConfigureAwait(false);
        var rows = await listed
            .OrderByDescending(job => job.PublishedAtUtc)
            .ThenBy(job => job.Id)
            .Take(limit)
            .Select(job => new ListedJob(
                job.Slug,
                job.Title,
                job.Organization!.Name,
                job.Organization.Kind,
                job.Organization.Tradition,
                job.RoleType,
                job.Employment,
                job.HoursNote,
                job.HoursPerWeek,
                job.Place == null
                    ? null
                    : new ListedJobPlace(
                        job.Place.Town, job.Place.State, job.Place.Latitude, job.Place.Longitude, job.Place.AreaKey,
                        job.AddressLine, job.Postcode, job.Latitude, job.Longitude),
                job.IsRemote,
                job.PayMin,
                job.PayMax,
                job.PayPeriod,
                job.PayText,
                job.Housing,
                job.ClosingDate,
                job.NoClosingDate,
                job.PublishedAtUtc))
            .ToListAsync(ct)
            .ConfigureAwait(false);

        return new ListedJobs(rows, total);
    }

    /// <inheritdoc />
    public Task<Job?> FindListedBySlugAsync(string slug, DateTimeOffset now, CancellationToken ct = default) =>
        db.Jobs
            .AsNoTracking()
            .Include(job => job.Organization)
            .Include(job => job.Place)
            .Where(JobListingRule.Listed(now))
            .FirstOrDefaultAsync(job => job.Slug == slug, ct);

    /// <inheritdoc />
    public async Task<IReadOnlyList<ListedJobAddress>> GetListedAddressesAsync(
        DateTimeOffset now, CancellationToken ct = default) =>
        await db.Jobs
            .AsNoTracking()
            .Where(JobListingRule.Listed(now))
            .OrderByDescending(job => job.PublishedAtUtc)
            .ThenBy(job => job.Id)
            // The role page prints the employer's own text too, so lastmod is whichever changed last.
            .Select(job => new ListedJobAddress(
                job.Slug,
                job.UpdatedAtUtc > job.Organization!.UpdatedAtUtc ? job.UpdatedAtUtc : job.Organization.UpdatedAtUtc))
            .ToListAsync(ct)
            .ConfigureAwait(false);
}
