namespace Steeple.Api.Tests.Services;

public class JobListingRuleTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 21, 15, 0, 0, TimeSpan.Zero);

    [Fact]
    public void OpenRoleWithExpiryAhead_IsListed() =>
        AssertStatus(JobListingStatus.Open, NewJob());

    [Fact]
    public void ClosedRole_IsNotListed() =>
        AssertStatus(JobListingStatus.Closed, NewJob(status: JobStatus.Closed));

    [Fact]
    public void RolePastItsExpiry_IsNotListed() =>
        AssertStatus(JobListingStatus.Expired, NewJob(expiresAt: Now.AddDays(-1)));

    [Fact]
    public void TakenDownRole_IsNotListed() =>
        AssertStatus(JobListingStatus.TakenDown, NewJob(takenDownAt: Now.AddMinutes(-1)));

    [Fact]
    public void RoleExpiringAtThisInstant_IsNotListed() =>
        AssertStatus(JobListingStatus.Expired, NewJob(expiresAt: Now));

    [Fact]
    public void RoleExpiringOneTickFromNow_IsListed() =>
        AssertStatus(JobListingStatus.Open, NewJob(expiresAt: Now.AddTicks(1)));

    [Fact]
    public void RoleOneTickPastItsExpiry_IsNotListed() =>
        AssertStatus(JobListingStatus.Expired, NewJob(expiresAt: Now.AddTicks(-1)));

    [Fact]
    public void StatusFor_TakedownOutranksClosingAndClosingOutranksExpiry()
    {
        Assert.Equal(
            JobListingStatus.TakenDown,
            JobListingRule.StatusFor(NewJob(JobStatus.Closed, Now.AddDays(-1), Now.AddDays(-2)), Now));
        Assert.Equal(
            JobListingStatus.Closed,
            JobListingRule.StatusFor(NewJob(JobStatus.Closed, Now.AddDays(-1)), Now));
    }

    public static TheoryData<JobStatus, int, bool> EveryCombination()
    {
        var data = new TheoryData<JobStatus, int, bool>();
        foreach (var status in Enum.GetValues<JobStatus>())
        {
            foreach (var expiryOffsetTicks in new[] { -1, 0, 1 })
            {
                data.Add(status, expiryOffsetTicks, false);
                data.Add(status, expiryOffsetTicks, true);
            }
        }

        return data;
    }

    [Theory]
    [MemberData(nameof(EveryCombination))]
    public void QueryFilter_AgreesWithStatusFor(JobStatus status, int expiryOffsetTicks, bool takenDown)
    {
        var job = NewJob(status, Now.AddTicks(expiryOffsetTicks), takenDown ? Now.AddDays(-1) : null);
        var filter = JobListingRule.Listed(Now).Compile();

        Assert.Equal(JobListingRule.StatusFor(job, Now) == JobListingStatus.Open, filter(job));
        Assert.Equal(filter(job), JobListingRule.IsListed(job, Now));
    }

    [Fact]
    public void ExpiresAt_WithNoClosingDate_IsSixtyDaysAfterOpening() =>
        Assert.Equal(Now.AddDays(60), JobListingRule.ExpiresAt(null, Now));

    [Theory]
    [InlineData("2026-12-10", "2026-12-11T05:00:00Z")]
    [InlineData("2026-07-04", "2026-07-05T04:00:00Z")]
    [InlineData("2027-03-13", "2027-03-14T05:00:00Z")]
    [InlineData("2027-03-14", "2027-03-15T04:00:00Z")]
    [InlineData("2026-10-31", "2026-11-01T04:00:00Z")]
    [InlineData("2026-11-01", "2026-11-02T05:00:00Z")]
    public void ExpiresAt_WithAClosingDate_IsTheEndOfThatDayInNewYork(string closingDate, string expected)
    {
        var expiresAt = JobListingRule.ExpiresAt(DateOnly.Parse(closingDate), Now);

        Assert.Equal(DateTimeOffset.Parse(expected), expiresAt);
        Assert.Equal(TimeSpan.Zero, expiresAt.Offset);
    }

    [Fact]
    public void RoleIsListedThroughItsClosingDateInNewYorkAndNotAfter()
    {
        var job = NewJob(expiresAt: JobListingRule.ExpiresAt(new DateOnly(2026, 12, 10), Now));
        var lastMinute = new DateTimeOffset(2026, 12, 10, 23, 59, 0, TimeSpan.FromHours(-5));

        Assert.True(JobListingRule.IsListed(job, lastMinute));
        Assert.False(JobListingRule.IsListed(job, lastMinute.AddMinutes(1)));
    }

    [Fact]
    public void NotListedSince_CountsFromTheEarliestOfExpiryClosingAndTakedown()
    {
        var cutoff = Now.AddDays(-180);
        bool Since(Job job) => JobListingRule.NotListedSince(cutoff).Compile()(job);

        Assert.False(Since(NewJob(expiresAt: Now.AddDays(30))));
        Assert.True(Since(NewJob(expiresAt: cutoff)));
        Assert.False(Since(NewJob(expiresAt: cutoff.AddSeconds(1))));

        Assert.True(Since(Closed(at: cutoff, expiresAt: Now.AddDays(30))));
        Assert.False(Since(Closed(at: cutoff.AddSeconds(1), expiresAt: Now.AddDays(30))));
        // Closed long after it had already expired: off the board since the expiry.
        Assert.True(Since(Closed(at: Now.AddDays(-1), expiresAt: cutoff.AddDays(-1))));

        Assert.True(Since(NewJob(expiresAt: Now.AddDays(30), takenDownAt: cutoff)));
        Assert.False(Since(NewJob(expiresAt: Now.AddDays(30), takenDownAt: cutoff.AddSeconds(1))));
    }

    [Fact]
    public void NotListedSince_NeverNamesARoleThatIsListed()
    {
        var listed = NewJob(expiresAt: Now.AddSeconds(1));
        // A reopened role keeps no closing stamp; one left behind must not count while the role is open.
        var staleStamp = NewJob(expiresAt: Now.AddDays(30));
        staleStamp.ClosedAtUtc = Now.AddDays(-400);

        Assert.False(JobListingRule.NotListedSince(Now).Compile()(listed));
        Assert.False(JobListingRule.NotListedSince(Now).Compile()(staleStamp));
        Assert.True(JobListingRule.IsListed(staleStamp, Now));
    }

    private static Job Closed(DateTimeOffset at, DateTimeOffset expiresAt)
    {
        var job = NewJob(JobStatus.Closed, expiresAt);
        job.ClosedAtUtc = at;
        return job;
    }

    private static void AssertStatus(JobListingStatus expected, Job job)
    {
        Assert.Equal(expected, JobListingRule.StatusFor(job, Now));
        Assert.Equal(expected == JobListingStatus.Open, JobListingRule.IsListed(job, Now));
        Assert.Equal(expected == JobListingStatus.Open, JobListingRule.Listed(Now).Compile()(job));
    }

    private static Job NewJob(
        JobStatus status = JobStatus.Open, DateTimeOffset? expiresAt = null, DateTimeOffset? takenDownAt = null) =>
        new() { Status = status, ExpiresAtUtc = expiresAt ?? Now.AddDays(30), TakenDownAtUtc = takenDownAt };
}
