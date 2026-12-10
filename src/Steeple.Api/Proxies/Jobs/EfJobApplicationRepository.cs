using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Steeple.Api.Proxies.Jobs;

/// <summary>EF adapter for applications to roles. The row lock is raw SQL, which EF cannot say.</summary>
public sealed class EfJobApplicationRepository(SteepleDbContext db) : IJobApplicationRepository
{
    private const string OnePerPersonIndex = "UX_job_applications_JobId_ApplicantUserId";

    /// <inheritdoc />
    public Task<User?> FindActiveUserAsync(Guid userId, CancellationToken ct = default) =>
        db.Users.AsNoTracking().FirstOrDefaultAsync(user => user.Id == userId && user.DeletedAtUtc == null, ct);

    /// <inheritdoc />
    public Task<bool> HasAppliedAsync(Guid jobId, Guid applicantUserId, CancellationToken ct = default) =>
        db.JobApplications.AnyAsync(
            application => application.JobId == jobId && application.ApplicantUserId == applicantUserId, ct);

    /// <inheritdoc />
    public async Task AddAsync(JobApplication application, CancellationToken ct = default)
    {
        db.JobApplications.Add(application);
        try
        {
            await db.SaveChangesAsync(ct).ConfigureAwait(false);
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: OnePerPersonIndex,
        })
        {
            throw new DuplicateJobApplicationException(exception);
        }
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<JobApplication>> GetByApplicantAsync(
        Guid applicantUserId, int limit, CancellationToken ct = default) =>
        await db.JobApplications
            .AsNoTracking()
            .Include(application => application.Job!.Organization)
            .Include(application => application.Job!.Place)
            .Where(application => application.ApplicantUserId == applicantUserId)
            .OrderByDescending(application => application.CreatedAtUtc)
            .ThenBy(application => application.Id)
            .Take(limit)
            .ToListAsync(ct)
            .ConfigureAwait(false);

    /// <inheritdoc />
    public Task<bool> OwnsJobAsync(Guid jobId, Guid ownerUserId, CancellationToken ct = default) =>
        db.Jobs.AnyAsync(job => job.Id == jobId && job.Organization!.OwnerUserId == ownerUserId, ct);

    /// <inheritdoc />
    public async Task<(IReadOnlyList<JobApplication> Applications, int TotalCount)> GetForJobAsync(
        Guid jobId, int limit, CancellationToken ct = default)
    {
        var received = db.JobApplications.AsNoTracking().Where(application => application.JobId == jobId);
        var total = await received.CountAsync(ct).ConfigureAwait(false);
        var newest = await received
            .OrderByDescending(application => application.CreatedAtUtc)
            .ThenBy(application => application.Id)
            .Take(limit)
            .ToListAsync(ct)
            .ConfigureAwait(false);
        return (newest, total);
    }

    /// <inheritdoc />
    public Task<JobApplication?> FindForPartyAsync(Guid applicationId, Guid userId, CancellationToken ct = default) =>
        db.JobApplications
            .AsNoTracking()
            .FirstOrDefaultAsync(
                application => application.Id == applicationId
                    && (application.ApplicantUserId == userId || application.Job!.Organization!.OwnerUserId == userId),
                ct);

    /// <inheritdoc />
    public Task<bool> IsSenderAsync(Guid applicationId, Guid applicantUserId, CancellationToken ct = default) =>
        db.JobApplications.AnyAsync(
            application => application.Id == applicationId && application.ApplicantUserId == applicantUserId, ct);

    /// <inheritdoc />
    public async Task<JobApplication?> LockSentAsync(Guid applicationId, Guid applicantUserId, CancellationToken ct = default)
    {
        await LockAsync(applicationId, ct).ConfigureAwait(false);
        return await db.JobApplications
            .Include(application => application.Job!.Organization)
            .Include(application => application.Job!.Place)
            .FirstOrDefaultAsync(
                application => application.Id == applicationId && application.ApplicantUserId == applicantUserId, ct)
            .ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<JobApplication?> LockReceivedAsync(
        Guid applicationId, Guid jobId, Guid ownerUserId, CancellationToken ct = default)
    {
        await LockAsync(applicationId, ct).ConfigureAwait(false);
        return await db.JobApplications
            .FirstOrDefaultAsync(
                application => application.Id == applicationId && application.JobId == jobId
                    && application.Job!.Organization!.OwnerUserId == ownerUserId,
                ct)
            .ConfigureAwait(false);
    }

    /// <inheritdoc />
    public Task SaveChangesAsync(CancellationToken ct = default) => db.SaveChangesAsync(ct);

    /// <inheritdoc />
    public Task<int> CloseOwnedJobsAsync(Guid ownerUserId, DateTimeOffset now, CancellationToken ct = default) =>
        db.Jobs
            .Where(job => job.Organization!.OwnerUserId == ownerUserId && job.Status == JobStatus.Open)
            .ExecuteUpdateAsync(
                setters => setters
                    .SetProperty(job => job.Status, JobStatus.Closed)
                    .SetProperty(job => job.ClosedAtUtc, now)
                    .SetProperty(job => job.UpdatedAtUtc, now),
                ct);

    /// <inheritdoc />
    public async Task<IReadOnlyList<StoredResume>> GetResumesOfAccountAsync(Guid userId, CancellationToken ct = default) =>
        await db.JobApplications
            .Where(application => application.ApplicantUserId == userId || application.Job!.Organization!.OwnerUserId == userId)
            .Select(application => new StoredResume(application.Id, application.ResumeKey))
            .ToListAsync(ct)
            .ConfigureAwait(false);

    /// <inheritdoc />
    public Task DeleteAsync(IReadOnlyCollection<Guid> applicationIds, CancellationToken ct = default) =>
        db.JobApplications.Where(application => applicationIds.Contains(application.Id)).ExecuteDeleteAsync(ct);

    // A change, a withdrawal and the owner's mark each wait here for the one before, then read what it left.
    private Task LockAsync(Guid applicationId, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync(
            $"""SELECT 1 FROM job_applications WHERE "Id" = {applicationId} FOR UPDATE""", ct);
}
