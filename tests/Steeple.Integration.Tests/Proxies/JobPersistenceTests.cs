using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Steeple.Integration.Tests.Fixtures;

namespace Steeple.Integration.Tests.Proxies;

/// <summary>
/// The Job* EF mappings against the Liquibase-owned 027-jobs.sql. Every test runs inside a
/// transaction it rolls back, so the dev seed the read tests count stays untouched.
/// </summary>
[Collection(PostgresCollection.Name)]
public sealed class JobPersistenceTests(PostgresDatabaseFixture database)
{
    private static readonly DateTimeOffset Now = new(2026, 11, 21, 15, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task EveryJobTable_RoundTripsEveryColumn()
    {
        await using var db = CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        var graph = NewGraph();
        db.AddRange(graph.Owner, graph.Applicant, graph.Organization, graph.Place, graph.Job, graph.Application);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var organization = await db.JobOrganizations.SingleAsync(o => o.Id == graph.Organization.Id);
        Assert.Equal(graph.Owner.Id, organization.OwnerUserId);
        Assert.Equal("Round Trip Chapel", organization.Name);
        Assert.Equal(JobEmployerKind.School712, organization.Kind);
        Assert.Equal("Anglican (ACNA)", organization.Tradition);
        Assert.Equal("https://www.example.org/chapel", organization.Website);
        Assert.Equal("About the chapel.", organization.About);
        Assert.Equal("2026-11-21", organization.StatementVersion);
        Assert.Equal(Now, organization.AffirmedAtUtc);
        Assert.Equal(graph.Owner.Id, organization.AffirmedByUserId);
        Assert.Equal(Now, organization.CreatedAtUtc);
        Assert.Equal(Now.AddHours(1), organization.UpdatedAtUtc);

        var place = await db.JobPlaces.SingleAsync(p => p.Id == graph.Place.Id);
        Assert.Equal(graph.Place.Town, place.Town);
        Assert.Equal("VA", place.State);
        Assert.Equal(39.044, place.Latitude);
        Assert.Equal(-77.487, place.Longitude);
        Assert.Equal("dc-metro", place.AreaKey);
        Assert.Equal(Now, place.CreatedAtUtc);

        var job = await db.Jobs.Include(j => j.Organization).Include(j => j.Place).SingleAsync(j => j.Id == graph.Job.Id);
        Assert.Equal(graph.Organization.Id, job.Organization!.Id);
        Assert.Equal(graph.Place.Id, job.Place!.Id);
        Assert.Equal(graph.Job.Slug, job.Slug);
        Assert.Equal("Round Trip Organist", job.Title);
        Assert.Equal(JobRoleType.Worship, job.RoleType);
        Assert.Equal(JobEmployment.Bivocational, job.Employment);
        Assert.Equal("Sundays.", job.HoursNote);
        Assert.False(job.IsRemote);
        Assert.Equal(31000.50m, job.PayMin);
        Assert.Equal(36000m, job.PayMax);
        Assert.Equal(JobPayPeriod.Month, job.PayPeriod);
        Assert.Equal("$31,000.50 to $36,000", job.PayText);
        Assert.False(job.Housing);
        Assert.Equal("Health plan.", job.BenefitsText);
        Assert.True(job.StatementOfFaith);
        Assert.Equal(new DateOnly(2026, 12, 24), job.ClosingDate);
        Assert.True(job.NoClosingDate);
        Assert.Equal("Play on Sundays.", job.Summary);
        Assert.Equal("Play the organ\nLead the choir", job.Responsibilities);
        Assert.Equal("Service playing", job.Qualifications);
        Assert.Equal("About 90.", job.Attendance);
        Assert.Equal("https://www.example.org/chapel/organist", job.SourceUrl);
        Assert.Equal("Yes", JsonDocument.Parse(job.Extra).RootElement.GetProperty("relocation").GetString());
        Assert.Equal(JobStatus.Closed, job.Status);
        Assert.Equal(Now, job.PublishedAtUtc);
        Assert.Equal(Now.AddDays(60), job.ExpiresAtUtc);
        Assert.Equal(Now.AddDays(2), job.ClosedAtUtc);
        Assert.Equal(Now.AddDays(3), job.TakenDownAtUtc);
        Assert.Equal("operator", job.TakenDownBy);
        Assert.Equal(Now, job.CreatedAtUtc);
        Assert.Equal(Now.AddDays(3), job.UpdatedAtUtc);

        var application = await db.JobApplications.SingleAsync(a => a.Id == graph.Application.Id);
        Assert.Equal(graph.Job.Id, application.JobId);
        Assert.Equal(graph.Applicant.Id, application.ApplicantUserId);
        Assert.Equal("Round Trip Applicant", application.ApplicantName);
        Assert.Equal("applicant@example.com", application.ApplicantEmail);
        Assert.Equal("A note.", application.Note);
        Assert.Equal(graph.Application.ResumeKey, application.ResumeKey);
        Assert.Equal("resume.pdf", application.ResumeFileName);
        Assert.Equal("application/pdf", application.ResumeContentType);
        Assert.Equal(48_213, application.ResumeSizeBytes);
        Assert.Equal("{}", application.Extra);
        Assert.Equal(Now.AddDays(1), application.CreatedAtUtc);

        await transaction.RollbackAsync();
    }

    [Fact]
    public async Task Organization_SameOwnerSameNameInAnotherCase_IsRejected()
    {
        await using var db = CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        var graph = NewGraph();
        db.AddRange(graph.Owner, graph.Applicant, graph.Organization);
        await db.SaveChangesAsync();

        db.Add(new JobOrganization
        {
            Id = Guid.NewGuid(), OwnerUserId = graph.Owner.Id, Name = "ROUND TRIP CHAPEL",
            Kind = JobEmployerKind.Church, CreatedAtUtc = Now, UpdatedAtUtc = Now,
        });

        await AssertUniqueViolationAsync(db, "UX_job_organizations_OwnerUserId_Name");
    }

    [Fact]
    public async Task Organization_SameNameUnderAnotherOwner_IsAllowed()
    {
        await using var db = CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        var graph = NewGraph();
        db.AddRange(graph.Owner, graph.Applicant, graph.Organization);
        db.Add(new JobOrganization
        {
            Id = Guid.NewGuid(), OwnerUserId = graph.Applicant.Id, Name = graph.Organization.Name,
            Kind = JobEmployerKind.Church, CreatedAtUtc = Now, UpdatedAtUtc = Now,
        });

        await db.SaveChangesAsync();

        await transaction.RollbackAsync();
    }

    [Fact]
    public async Task Place_SameTownAndStateInAnotherCase_IsRejected()
    {
        await using var db = CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        var graph = NewGraph();
        db.Add(graph.Place);
        await db.SaveChangesAsync();

        db.Add(new JobPlace
        {
            Id = Guid.NewGuid(), Town = graph.Place.Town.ToUpperInvariant(), State = "VA",
            Latitude = 1, Longitude = 2, CreatedAtUtc = Now,
        });

        await AssertUniqueViolationAsync(db, "UX_job_places_Town_State");
    }

    [Fact]
    public async Task Job_DuplicateSlug_IsRejected()
    {
        await using var db = CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        var graph = NewGraph();
        db.AddRange(graph.Owner, graph.Applicant, graph.Organization, graph.Place, graph.Job);
        await db.SaveChangesAsync();

        var second = NewGraph().Job;
        second.OrganizationId = graph.Organization.Id;
        second.PlaceId = graph.Place.Id;
        second.Slug = graph.Job.Slug;
        db.Add(second);

        await AssertUniqueViolationAsync(db, "UX_jobs_Slug");
    }

    [Fact]
    public async Task Job_WithNoPlace_MustBeRemote()
    {
        await using var db = CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        var graph = NewGraph();
        graph.Job.PlaceId = null;
        graph.Job.IsRemote = true;
        db.AddRange(graph.Owner, graph.Applicant, graph.Organization, graph.Job);
        await db.SaveChangesAsync();

        var placeless = NewGraph().Job;
        placeless.OrganizationId = graph.Organization.Id;
        placeless.PlaceId = null;
        placeless.IsRemote = false;
        db.Add(placeless);

        var failure = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        var postgres = Assert.IsType<PostgresException>(failure.InnerException);
        Assert.Equal(PostgresErrorCodes.CheckViolation, postgres.SqlState);
        Assert.Equal("CK_jobs_place_unless_remote", postgres.ConstraintName);
    }

    [Fact]
    public async Task Application_SecondFromTheSameApplicantToTheSameRole_IsRejected()
    {
        await using var db = CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        var graph = NewGraph();
        db.AddRange(graph.Owner, graph.Applicant, graph.Organization, graph.Place, graph.Job, graph.Application);
        await db.SaveChangesAsync();

        var second = NewGraph().Application;
        second.JobId = graph.Job.Id;
        second.ApplicantUserId = graph.Applicant.Id;
        db.Add(second);

        await AssertUniqueViolationAsync(db, "UX_job_applications_JobId_ApplicantUserId");
    }

    [Fact]
    public async Task Job_WithAnApplication_CannotBeDeletedFromUnderItsResume()
    {
        await using var db = CreateContext();
        await using var transaction = await db.Database.BeginTransactionAsync();
        var graph = NewGraph();
        db.AddRange(graph.Owner, graph.Applicant, graph.Organization, graph.Place, graph.Job, graph.Application);
        await db.SaveChangesAsync();

        var failure = await Assert.ThrowsAsync<PostgresException>(() =>
            db.Database.ExecuteSqlAsync($"""DELETE FROM jobs WHERE "Id" = {graph.Job.Id}"""));

        Assert.Equal(PostgresErrorCodes.RestrictViolation, failure.SqlState);
        Assert.Equal("FK_job_applications_jobs_JobId", failure.ConstraintName);
    }

    private static async Task AssertUniqueViolationAsync(SteepleDbContext db, string index)
    {
        var failure = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        var postgres = Assert.IsType<PostgresException>(failure.InnerException);
        Assert.Equal(PostgresErrorCodes.UniqueViolation, postgres.SqlState);
        Assert.Equal(index, postgres.ConstraintName);
    }

    private SteepleDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<SteepleDbContext>().UseNpgsql(database.ConnectionString).Options);

    private static Graph NewGraph()
    {
        var unique = Guid.NewGuid().ToString("N");
        var owner = new User { Id = Guid.NewGuid(), DisplayName = "Round Trip Owner", CreatedAtUtc = Now };
        var applicant = new User { Id = Guid.NewGuid(), DisplayName = "Round Trip Applicant", CreatedAtUtc = Now };
        var organization = new JobOrganization
        {
            Id = Guid.NewGuid(), OwnerUserId = owner.Id, Name = "Round Trip Chapel", Kind = JobEmployerKind.School712,
            Tradition = "Anglican (ACNA)", Website = "https://www.example.org/chapel", About = "About the chapel.",
            StatementVersion = "2026-11-21", AffirmedAtUtc = Now, AffirmedByUserId = owner.Id,
            CreatedAtUtc = Now, UpdatedAtUtc = Now.AddHours(1),
        };
        var place = new JobPlace
        {
            Id = Guid.NewGuid(), Town = $"Roundtrip {unique}", State = "VA", Latitude = 39.044, Longitude = -77.487,
            AreaKey = "dc-metro", CreatedAtUtc = Now,
        };
        var job = new Job
        {
            Id = Guid.NewGuid(), OrganizationId = organization.Id, Slug = $"round-trip-organist-{unique}",
            Title = "Round Trip Organist", RoleType = JobRoleType.Worship, Employment = JobEmployment.Bivocational,
            HoursNote = "Sundays.", PlaceId = place.Id, IsRemote = false, PayMin = 31000.50m, PayMax = 36000m,
            PayPeriod = JobPayPeriod.Month, PayText = "$31,000.50 to $36,000", Housing = false,
            BenefitsText = "Health plan.", StatementOfFaith = true, ClosingDate = new DateOnly(2026, 12, 24),
            NoClosingDate = true, Summary = "Play on Sundays.", Responsibilities = "Play the organ\nLead the choir",
            Qualifications = "Service playing", Attendance = "About 90.",
            SourceUrl = "https://www.example.org/chapel/organist", Extra = """{"relocation":"Yes"}""",
            Status = JobStatus.Closed, PublishedAtUtc = Now, ExpiresAtUtc = Now.AddDays(60),
            ClosedAtUtc = Now.AddDays(2), TakenDownAtUtc = Now.AddDays(3), TakenDownBy = "operator",
            CreatedAtUtc = Now, UpdatedAtUtc = Now.AddDays(3),
        };
        var application = new JobApplication
        {
            Id = Guid.NewGuid(), JobId = job.Id, ApplicantUserId = applicant.Id,
            ApplicantName = "Round Trip Applicant", ApplicantEmail = "applicant@example.com", Note = "A note.",
            ResumeKey = $"resumes/{unique}/file", ResumeFileName = "resume.pdf",
            ResumeContentType = "application/pdf", ResumeSizeBytes = 48_213, CreatedAtUtc = Now.AddDays(1),
        };
        return new Graph(owner, applicant, organization, place, job, application);
    }

    private sealed record Graph(
        User Owner, User Applicant, JobOrganization Organization, JobPlace Place, Job Job, JobApplication Application);
}
