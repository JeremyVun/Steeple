namespace Steeple.Admin.Services.Admin;

/// <summary>A role's state as the API reports it to its owner; only <see cref="Open"/> is on the board.</summary>
public enum AdminJobStatus
{
    Open,
    Closed,
    Expired,
    TakenDown,
}

/// <summary>
/// Admin's copy of the API's listed rule (docs/contracts/jobs.md, <c>JobListingRule.StatusFor</c>).
/// Admin cannot reference the API project, so <c>AdminJobsIntegrationTests</c> holds the two equal.
/// </summary>
public static class AdminJobRule
{
    public static AdminJobStatus StatusFor(Job job, DateTimeOffset now)
    {
        if (job.TakenDownAtUtc is not null)
        {
            return AdminJobStatus.TakenDown;
        }

        if (job.Status != JobStatus.Open)
        {
            return AdminJobStatus.Closed;
        }

        return job.ExpiresAtUtc > now ? AdminJobStatus.Open : AdminJobStatus.Expired;
    }
}
