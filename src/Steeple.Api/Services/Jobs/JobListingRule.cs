using System.Linq.Expressions;

namespace Steeple.Api.Services.Jobs;

/// <summary>A role's state as its owner reads it; only <see cref="Open"/> is publicly listed.</summary>
public enum JobListingStatus
{
    Open,
    Closed,
    Expired,
    TakenDown,
}

/// <summary>
/// The one definition of "listed" (docs/contracts/jobs.md): open, not yet expired, not taken
/// down. Expiry is judged on read; nothing flips a stored status. Every read that shows a role to
/// someone other than its owner goes through <see cref="Listed"/> or <see cref="IsListed"/>.
/// </summary>
public static class JobListingRule
{
    /// <summary>How long a role with no closing date stays listed after publishing or reopening.</summary>
    public static readonly TimeSpan OpenFor = TimeSpan.FromDays(60);

    private static readonly TimeZoneInfo ClosingDateZone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");

    /// <summary>The rule as a query filter. JobListingRuleTests holds it equal to <see cref="StatusFor"/>.</summary>
    public static Expression<Func<Job, bool>> Listed(DateTimeOffset now) =>
        job => job.Status == JobStatus.Open && job.ExpiresAtUtc > now && job.TakenDownAtUtc == null;

    /// <summary>
    /// Roles that have been off the board since <paramref name="cutoff"/> or longer: the earliest
    /// of expiry, closing and takedown is when a role stopped being listed, and reopening or
    /// restoring it moves or clears each. The retention clock for applications runs from there.
    /// </summary>
    public static Expression<Func<Job, bool>> NotListedSince(DateTimeOffset cutoff) =>
        job => job.ExpiresAtUtc <= cutoff
            || (job.Status != JobStatus.Open && job.ClosedAtUtc <= cutoff)
            || job.TakenDownAtUtc <= cutoff;

    public static bool IsListed(Job job, DateTimeOffset now) => StatusFor(job, now) == JobListingStatus.Open;

    /// <summary>A takedown outranks closing, and closing outranks expiry, so an owner sees the cause that needs acting on.</summary>
    public static JobListingStatus StatusFor(Job job, DateTimeOffset now)
    {
        if (job.TakenDownAtUtc is not null)
        {
            return JobListingStatus.TakenDown;
        }

        if (job.Status != JobStatus.Open)
        {
            return JobListingStatus.Closed;
        }

        return job.ExpiresAtUtc > now ? JobListingStatus.Open : JobListingStatus.Expired;
    }

    /// <summary>
    /// When a role published or reopened at <paramref name="openedAt"/> leaves the board: the end
    /// of its closing date in New York, or <see cref="OpenFor"/> later when it has none.
    /// </summary>
    public static DateTimeOffset ExpiresAt(DateOnly? closingDate, DateTimeOffset openedAt)
    {
        if (closingDate is not { } date)
        {
            return openedAt + OpenFor;
        }

        var endOfDay = date.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        return new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(endOfDay, ClosingDateZone), TimeSpan.Zero);
    }

    /// <summary>The calendar day an instant falls on in New York, where closing dates are judged.</summary>
    public static DateOnly ClosingDay(DateTimeOffset instant) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(instant, ClosingDateZone).DateTime);
}
