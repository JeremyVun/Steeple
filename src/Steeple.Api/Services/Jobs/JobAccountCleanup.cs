namespace Steeple.Api.Services.Jobs;

/// <summary>What the job board removes when an account is deleted (docs/contracts/jobs.md).</summary>
public interface IJobAccountCleanup
{
    /// <summary>
    /// Closes the roles the account posted and deletes, with their résumés, every application
    /// it sent and every application sent to those roles. Safe to run again.
    /// </summary>
    Task RemoveAsync(Guid userId, CancellationToken ct = default);
}

/// <inheritdoc cref="IJobAccountCleanup" />
public sealed class JobAccountCleanup(
    IJobApplicationRepository applications,
    JobApplicationRemoval removal,
    IServiceTransaction transactions,
    TimeProvider clock) : IJobAccountCleanup
{
    /// <inheritdoc />
    public Task RemoveAsync(Guid userId, CancellationToken ct = default) =>
        transactions.RunAsync(
            async () =>
            {
                // Closed first, so the roles take no new application while the old ones are removed.
                await applications.CloseOwnedJobsAsync(userId, clock.GetUtcNow(), ct).ConfigureAwait(false);
                var resumes = await applications.GetResumesOfAccountAsync(userId, ct).ConfigureAwait(false);
                await removal.RemoveAsync(resumes, ct).ConfigureAwait(false);
            },
            ct);
}
