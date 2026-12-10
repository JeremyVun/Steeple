namespace Steeple.Api.Services.Jobs;

/// <summary>Persistence port for applications to roles and the two reads that scope them to a party.</summary>
public interface IJobApplicationRepository
{
    /// <summary>The account, or null when it is unknown or deleted.</summary>
    Task<User?> FindActiveUserAsync(Guid userId, CancellationToken ct = default);

    Task<bool> HasAppliedAsync(Guid jobId, Guid applicantUserId, CancellationToken ct = default);

    /// <summary>
    /// Saves the application. Throws <see cref="DuplicateJobApplicationException"/> when the same
    /// person's application to the role committed first.
    /// </summary>
    Task AddAsync(JobApplication application, CancellationToken ct = default);

    /// <summary>The applicant's newest <paramref name="limit"/> applications, each with its role, organization and place.</summary>
    Task<IReadOnlyList<JobApplication>> GetByApplicantAsync(Guid applicantUserId, int limit, CancellationToken ct = default);

    Task<bool> OwnsJobAsync(Guid jobId, Guid ownerUserId, CancellationToken ct = default);

    /// <summary>A role's newest <paramref name="limit"/> applications, and how many it has in all.</summary>
    Task<(IReadOnlyList<JobApplication> Applications, int TotalCount)> GetForJobAsync(
        Guid jobId, int limit, CancellationToken ct = default);

    Task<bool> IsSenderAsync(Guid applicationId, Guid applicantUserId, CancellationToken ct = default);

    /// <summary>
    /// The application <paramref name="applicantUserId"/> sent, tracked with its role, organization and
    /// place, and locked until the transaction ends; null when there is none, or none left once the lock is held.
    /// </summary>
    Task<JobApplication?> LockSentAsync(Guid applicationId, Guid applicantUserId, CancellationToken ct = default);

    /// <summary>
    /// The application to role <paramref name="jobId"/>, when <paramref name="ownerUserId"/> owns that role,
    /// tracked and locked until the transaction ends; otherwise null.
    /// </summary>
    Task<JobApplication?> LockReceivedAsync(Guid applicationId, Guid jobId, Guid ownerUserId, CancellationToken ct = default);

    Task SaveChangesAsync(CancellationToken ct = default);

    /// <summary>The application, when <paramref name="userId"/> sent it or owns the role it is for; otherwise null.</summary>
    Task<JobApplication?> FindForPartyAsync(Guid applicationId, Guid userId, CancellationToken ct = default);

    /// <summary>Closes every role the account owns that is still open, and returns how many it closed.</summary>
    Task<int> CloseOwnedJobsAsync(Guid ownerUserId, DateTimeOffset now, CancellationToken ct = default);

    /// <summary>The id and résumé key of every application the account sent or received.</summary>
    Task<IReadOnlyList<StoredResume>> GetResumesOfAccountAsync(Guid userId, CancellationToken ct = default);

    Task DeleteAsync(IReadOnlyCollection<Guid> applicationIds, CancellationToken ct = default);
}

/// <summary>An application row and the stored file only it owns.</summary>
public sealed record StoredResume(Guid ApplicationId, string ResumeKey);

/// <summary>
/// An insert lost to the same person's other application for the role: the unique key on
/// (JobId, ApplicantUserId) rejected it, which the check before the insert cannot rule out.
/// </summary>
public sealed class DuplicateJobApplicationException(Exception inner)
    : Exception("This person's application to the role already exists.", inner);
