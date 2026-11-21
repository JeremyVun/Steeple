using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Steeple.Admin.Services.Admin;
using Steeple.Admin.ViewModels.Admin;
using Steeple.Integration.Tests.Fixtures;

namespace Steeple.Integration.Tests.Proxies;

/// <summary>
/// Admin's Jobs page against the real schema: the status it shows is the one the API's listed
/// rule gives, a takedown fails that rule and a restore passes it, and the list is paged and
/// searched in the database. Each test removes the rows it wrote, so the dev seed the read tests
/// count and the retention sweeps other suites run are left alone.
/// </summary>
[Collection(PostgresCollection.Name)]
public sealed class AdminJobsIntegrationTests(PostgresDatabaseFixture database)
{
    [Fact]
    public void Status_IsTheApisStatus_ForEveryMixOfStoredStatusExpiryAndTakedown()
    {
        var now = new DateTimeOffset(2026, 11, 21, 15, 0, 0, TimeSpan.Zero);

        foreach (var status in Enum.GetValues<JobStatus>())
        foreach (var expires in new[] { now.AddDays(-1), now, now.AddDays(1) })
        foreach (var takenDown in new DateTimeOffset?[] { null, now.AddHours(-1) })
        {
            var job = new Job { Status = status, ExpiresAtUtc = expires, TakenDownAtUtc = takenDown };

            Assert.Equal(JobListingRule.StatusFor(job, now).ToString(), AdminJobRule.StatusFor(job, now).ToString());
        }

        Assert.Equal(Enum.GetNames<JobListingStatus>(), Enum.GetNames<AdminJobStatus>());
    }

    [Fact]
    public async Task Page_ShowsOpenClosedExpiredAndTakenDownRoles_AsTheApisRuleReadsThem()
    {
        var graph = await SeedAsync(4);
        try
        {
            var now = DateTimeOffset.UtcNow;
            await using (var db = CreateContext())
            {
                var jobs = await db.Jobs.Where(job => job.OrganizationId == graph.Organization.Id)
                    .OrderByDescending(job => job.PublishedAtUtc).ToListAsync();
                jobs[1].Status = JobStatus.Closed;
                jobs[1].ClosedAtUtc = now.AddDays(-1);
                jobs[2].ExpiresAtUtc = now.AddMinutes(-1);
                jobs[3].TakenDownAtUtc = now.AddHours(-2);
                jobs[3].TakenDownBy = "operator";
                await db.SaveChangesAsync();
            }

            var page = CreateWorkspace().Jobs(graph.Marker, 1);

            Assert.Equal(
                [AdminJobStatus.Open, AdminJobStatus.Closed, AdminJobStatus.Expired, AdminJobStatus.TakenDown],
                page.Jobs.Select(row => row.Status));
            await using var read = CreateContext();
            var listed = await read.Jobs.Where(JobListingRule.Listed(DateTimeOffset.UtcNow))
                .Where(job => job.OrganizationId == graph.Organization.Id).Select(job => job.Id).ToListAsync();
            Assert.Equal(page.Jobs.Where(row => row.Status == AdminJobStatus.Open).Select(row => row.Id), listed);
            foreach (var row in page.Jobs)
            {
                var stored = await read.Jobs.SingleAsync(job => job.Id == row.Id);
                Assert.Equal(JobListingRule.StatusFor(stored, DateTimeOffset.UtcNow).ToString(), row.Status.ToString());
            }
        }
        finally
        {
            await RemoveAsync(graph);
        }
    }

    [Fact]
    public async Task TakeDown_FailsTheListedRuleAndStampsTheOperator_RestorePassesItAndClearsBoth()
    {
        var graph = await SeedAsync(1);
        try
        {
            var jobId = graph.JobIds[0];
            var workspace = CreateWorkspace();
            Assert.True(await IsListedAsync(jobId));

            Assert.Null(workspace.TakeDownJob(jobId, "jeremy"));

            Assert.False(await IsListedAsync(jobId));
            await using (var db = CreateContext())
            {
                var job = await db.Jobs.SingleAsync(j => j.Id == jobId);
                Assert.NotNull(job.TakenDownAtUtc);
                Assert.Equal("jeremy", job.TakenDownBy);
                Assert.Equal(job.TakenDownAtUtc, job.UpdatedAtUtc);
                Assert.Equal(JobListingStatus.TakenDown, JobListingRule.StatusFor(job, DateTimeOffset.UtcNow));
            }

            var row = Assert.Single(workspace.Jobs(graph.Marker, 1).Jobs);
            Assert.Equal(AdminJobStatus.TakenDown, row.Status);
            Assert.Equal("jeremy", row.TakenDownBy);
            Assert.NotNull(workspace.TakeDownJob(jobId, "jeremy"));

            Assert.Null(workspace.RestoreJob(jobId, "jeremy"));

            Assert.True(await IsListedAsync(jobId));
            await using (var db = CreateContext())
            {
                var job = await db.Jobs.SingleAsync(j => j.Id == jobId);
                Assert.Null(job.TakenDownAtUtc);
                Assert.Null(job.TakenDownBy);
            }

            Assert.Equal(AdminJobStatus.Open, Assert.Single(workspace.Jobs(graph.Marker, 1).Jobs).Status);
            Assert.NotNull(workspace.RestoreJob(jobId, "jeremy"));
            Assert.NotNull(workspace.TakeDownJob(Guid.NewGuid(), "jeremy"));
        }
        finally
        {
            await RemoveAsync(graph);
        }
    }

    [Fact]
    public async Task Page_IsFiftyNewestFirst_SearchedByTitleOrEmployer_WithItsCounts()
    {
        var graph = await SeedAsync(IAdminWorkspace.JobsPageSize + 1, open: false);
        try
        {
            await using (var db = CreateContext())
            {
                db.Add(new JobApplication
                {
                    Id = Guid.NewGuid(), JobId = graph.JobIds[0], ApplicantUserId = graph.Applicant.Id,
                    ApplicantName = "Admin Page Applicant", ApplicantEmail = "applicant@example.com", Note = "A note.",
                    ResumeKey = $"resumes/{graph.Marker}/file", ResumeFileName = "resume.pdf",
                    ResumeContentType = "application/pdf", ResumeSizeBytes = 1_024, CreatedAtUtc = DateTimeOffset.UtcNow,
                });
                await db.SaveChangesAsync();
            }

            var workspace = CreateWorkspace();

            var first = workspace.Jobs(graph.Marker, 1);
            Assert.Equal(IAdminWorkspace.JobsPageSize + 1, first.TotalCount);
            Assert.Equal(2, first.PageCount);
            Assert.Equal(graph.JobIds.Take(IAdminWorkspace.JobsPageSize), first.Jobs.Select(row => row.Id));
            Assert.Equal(1, first.Jobs[0].Applications);
            Assert.All(first.Jobs.Skip(1), row => Assert.Equal(0, row.Applications));
            Assert.Equal($"Adminpage {graph.Marker}, VA", first.Jobs[0].Town);
            Assert.Equal(graph.Organization.Name, first.Jobs[0].Employer);
            Assert.Equal(graph.Organization.AffirmedAtUtc, first.Jobs[0].StatementConfirmedAt);

            var second = workspace.Jobs(graph.Marker, 2);
            Assert.Equal(graph.JobIds[^1], Assert.Single(second.Jobs).Id);
            Assert.Equal(2, workspace.Jobs(graph.Marker, 99).Page);

            Assert.Equal(graph.JobIds[7], Assert.Single(workspace.Jobs($"role 7 {graph.Marker}".ToUpperInvariant(), 1).Jobs).Id);
            Assert.Equal(IAdminWorkspace.JobsPageSize + 1, workspace.Jobs($"chapel {graph.Marker}", 1).TotalCount);
            Assert.Empty(workspace.Jobs($"role _ {graph.Marker}", 1).Jobs);
            Assert.Empty(workspace.Jobs($"%{graph.Marker}%zzz", 1).Jobs);

            Assert.DoesNotContain(typeof(AdminJobRow).GetProperties(), property =>
                property.Name.Contains("Note") || property.Name.Contains("Email") || property.Name.Contains("Resume"));
        }
        finally
        {
            await RemoveAsync(graph);
        }
    }

    private async Task<bool> IsListedAsync(Guid jobId)
    {
        await using var db = CreateContext();
        return await db.Jobs.Where(JobListingRule.Listed(DateTimeOffset.UtcNow)).AnyAsync(job => job.Id == jobId);
    }

    private async Task<Graph> SeedAsync(int roles, bool open = true)
    {
        var marker = Guid.NewGuid().ToString("N");
        var now = DateTimeOffset.UtcNow;
        var owner = new User { Id = Guid.NewGuid(), DisplayName = "Admin Page Owner", CreatedAtUtc = now };
        var applicant = new User { Id = Guid.NewGuid(), DisplayName = "Admin Page Applicant", CreatedAtUtc = now };
        var organization = new JobOrganization
        {
            Id = Guid.NewGuid(), OwnerUserId = owner.Id, Name = $"Admin Page Chapel {marker}", Kind = JobEmployerKind.Church,
            StatementVersion = "2026-11-21", AffirmedAtUtc = now.AddDays(-3), AffirmedByUserId = owner.Id,
            CreatedAtUtc = now, UpdatedAtUtc = now,
        };
        var place = new JobPlace
        {
            Id = Guid.NewGuid(), Town = $"Adminpage {marker}", State = "VA", Latitude = 39.044, Longitude = -77.487,
            AreaKey = "dc-metro", CreatedAtUtc = now,
        };
        var jobs = Enumerable.Range(0, roles).Select(index => new Job
        {
            Id = Guid.NewGuid(), OrganizationId = organization.Id, Slug = $"admin-page-role-{index}-{marker}",
            Title = $"Role {index} {marker}", RoleType = JobRoleType.Other, Employment = JobEmployment.PartTime,
            PlaceId = place.Id, Summary = "A role for the Admin page tests.",
            Status = open ? JobStatus.Open : JobStatus.Closed, ClosedAtUtc = open ? null : now,
            PublishedAtUtc = now.AddMinutes(-index), ExpiresAtUtc = now.AddDays(30),
            CreatedAtUtc = now, UpdatedAtUtc = now.AddMinutes(-index),
        }).ToList();

        await using var db = CreateContext();
        db.AddRange(owner, applicant, organization, place);
        db.AddRange(jobs);
        await db.SaveChangesAsync();
        return new Graph(marker, owner, applicant, organization, place, jobs.Select(job => job.Id).ToList());
    }

    private async Task RemoveAsync(Graph graph)
    {
        await using var db = CreateContext();
        await db.JobApplications.Where(a => graph.JobIds.Contains(a.JobId)).ExecuteDeleteAsync();
        await db.Jobs.Where(job => job.OrganizationId == graph.Organization.Id).ExecuteDeleteAsync();
        await db.JobPlaces.Where(place => place.Id == graph.Place.Id).ExecuteDeleteAsync();
        await db.JobOrganizations.Where(o => o.Id == graph.Organization.Id).ExecuteDeleteAsync();
        await db.Users.Where(user => user.Id == graph.Owner.Id || user.Id == graph.Applicant.Id).ExecuteDeleteAsync();
    }

    private IAdminWorkspace CreateWorkspace()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddDbContext<SteepleDbContext>(options => options.UseNpgsql(database.ConnectionString));
        var provider = services.BuildServiceProvider();
        return new PostgresAdminWorkspace(
            provider.GetRequiredService<IServiceScopeFactory>(),
            provider.GetRequiredService<ILogger<PostgresAdminWorkspace>>());
    }

    private SteepleDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<SteepleDbContext>().UseNpgsql(database.ConnectionString).Options);

    private sealed record Graph(
        string Marker, User Owner, User Applicant, JobOrganization Organization, JobPlace Place, IReadOnlyList<Guid> JobIds);
}
