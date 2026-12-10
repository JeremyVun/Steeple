using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Steeple.Integration.Tests.Fixtures;
using SocketHost = Steeple.Integration.Tests.Proxies.NotificationStreamHttpTests.SocketHost;

namespace Steeple.Integration.Tests.Proxies;

/// <summary>
/// The job board's public reads over real HTTP against the dev seed (028-jobs-dev-seed.sql), and
/// the seed's own promises. Assertions look only at seed rows, so another test's roles cannot
/// change the answer.
/// </summary>
[Collection(PostgresCollection.Name)]
public sealed class JobBoardIntegrationTests(PostgresDatabaseFixture database)
{
    private const string Newest = "youth-minister-four-mile-run-baptist-church-c4718f";
    private const string Oldest = "donor-relations-associate-falls-of-the-ohio-mission-society-56f0e1";
    private const string TakenDown = "outreach-volunteer-coordinator-patapsco-mission-partnership-bc4b3c";
    private const string Closed = "church-bookkeeper-shockoe-hill-lutheran-church-d8f9ec";
    private const string Expired = "interim-worship-leader-four-mile-run-baptist-church-dcfb74";

    private static readonly Guid[] SeedOwners =
    [
        Guid.Parse("5eed0000-0000-4000-8000-000000000001"),
        Guid.Parse("5eed0000-0000-4000-8000-000000000002"),
        Guid.Parse("5eed0000-0000-4000-8000-000000000003"),
    ];

    [Fact]
    public async Task Board_ReturnsTheFortyListedSeedRolesNewestFirst_AndNoneOfTheUnlistedThree()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);

        using var response = await host.Send(HttpMethod.Get, "/api/v1/jobs");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var board = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var seedSlugs = await SeedSlugsAsync();
        var items = board.RootElement.GetProperty("items").EnumerateArray().ToList();
        var seed = items.Where(item => seedSlugs.Contains(item.GetProperty("slug").GetString()!)).ToList();
        var slugs = seed.Select(item => item.GetProperty("slug").GetString()).ToList();

        Assert.Equal(43, seedSlugs.Count);
        Assert.Equal(40, seed.Count);
        Assert.Equal(Newest, slugs[0]);
        Assert.Equal(Oldest, slugs[^1]);
        Assert.DoesNotContain(TakenDown, slugs);
        Assert.DoesNotContain(Closed, slugs);
        Assert.DoesNotContain(Expired, slugs);
        var published = items.Select(item => item.GetProperty("publishedAtUtc").GetDateTimeOffset()).ToList();
        Assert.Equal(published.OrderByDescending(at => at), published);
        Assert.Equal(items.Count, board.RootElement.GetProperty("totalCount").GetInt32());
        Assert.Equal(
            JobAreas.All.Select(area => area.Key),
            board.RootElement.GetProperty("areas").EnumerateArray().Select(area => area.GetProperty("key").GetString()));
    }

    [Fact]
    public async Task Board_SeedKeepsThePromisesTheBrowserSuitesBuildOn()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        using var response = await host.Send(HttpMethod.Get, "/api/v1/jobs");
        using var board = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var seedSlugs = await SeedSlugsAsync();
        var seed = board.RootElement.GetProperty("items").EnumerateArray()
            .Where(item => seedSlugs.Contains(item.GetProperty("slug").GetString()!)).ToList();
        var placed = seed.Where(item => !item.GetProperty("isRemote").GetBoolean()).ToList();
        string? AreaOf(JsonElement item) => item.GetProperty("place").GetProperty("areaKey").GetString();

        foreach (var area in JobAreas.All)
        {
            Assert.True(placed.Count(item => AreaOf(item) == area.Key) >= 2, area.Key);
        }

        Assert.Contains(placed, item => AreaOf(item) == JobAreas.RegionKey);
        Assert.Equal(8, placed.Count(item => AreaOf(item) is null));
        Assert.All(placed.Where(item => AreaOf(item) is null), item =>
            Assert.DoesNotContain(item.GetProperty("place").GetProperty("state").GetString(), JobAreas.RegionStates));
        Assert.Contains(
            placed.GroupBy(item => item.GetProperty("place").GetProperty("town").GetString()),
            town => town.Count() == 3);
        var remote = seed.Where(item => item.GetProperty("isRemote").GetBoolean()).ToList();
        Assert.Equal(2, remote.Count);
        Assert.Contains(remote, item => item.GetProperty("place").ValueKind == JsonValueKind.Null);
        Assert.Contains(remote, item => item.GetProperty("place").ValueKind == JsonValueKind.Object);
        Assert.InRange(seed.Count(item => item.GetProperty("pay").ValueKind == JsonValueKind.Null), 17, 23);
        Assert.Contains(seed, item => item.GetProperty("title").GetString()!.Length >= 70);

        await using var db = CreateContext();
        var stored = await db.Jobs.Include(job => job.Organization)
            .Where(job => SeedOwners.Contains(job.Organization!.OwnerUserId)).ToListAsync();
        Assert.Equal(Enum.GetValues<JobRoleType>(), stored.Select(job => job.RoleType).Distinct().Order());
        Assert.Equal(Enum.GetValues<JobEmployment>(), stored.Select(job => job.Employment).Distinct().Order());
        Assert.Equal(Enum.GetValues<JobEmployerKind>(), stored.Select(job => job.Organization!.Kind).Distinct().Order());
        Assert.Equal(Enum.GetValues<JobPayPeriod>(), stored.Where(job => job.PayPeriod is not null).Select(job => job.PayPeriod!.Value).Distinct().Order());
        var now = DateTimeOffset.UtcNow;
        Assert.Equal(
            Enum.GetValues<JobListingStatus>(),
            stored.Select(job => JobListingRule.StatusFor(job, now)).Distinct().Order());
    }

    [Fact]
    public async Task SeedPlaces_CarryTheAreaJobAreasComputes()
    {
        await using var db = CreateContext();
        var places = (await db.JobPlaces.ToListAsync()).Where(place => place.Id.ToString().StartsWith("5eed0000-")).ToList();

        Assert.Equal(37, places.Count);
        Assert.All(places, place => Assert.True(
            JobAreas.KeyFor(place.State, place.Latitude, place.Longitude) == place.AreaKey,
            $"{place.Town}, {place.State}: stored {place.AreaKey ?? "null"}"));
    }

    [Fact]
    public async Task SeedRoles_ExpireWhenTheListedRuleSaysTheyDo()
    {
        await using var db = CreateContext();
        var stored = await db.Jobs.Where(job => SeedOwners.Contains(job.Organization!.OwnerUserId)).ToListAsync();

        Assert.All(stored, job => Assert.Equal(
            JobListingRule.ExpiresAt(job.ClosingDate, job.PublishedAtUtc), job.ExpiresAtUtc));
    }

    [Fact]
    public async Task Role_ListedSlugAnswersInFull_UnlistedAndUnknownSlugsAre404()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);

        using (var listed = await host.Send(HttpMethod.Get, "/api/v1/jobs/head-of-school-needwood-classical-school-bed6c0"))
        {
            Assert.Equal(HttpStatusCode.OK, listed.StatusCode);
            using var role = JsonDocument.Parse(await listed.Content.ReadAsStringAsync());
            var root = role.RootElement;
            Assert.Equal("Head of School", root.GetProperty("title").GetString());
            Assert.Equal("schoolLeader", root.GetProperty("roleType").GetString());
            Assert.Equal("fullTime", root.GetProperty("employment").GetString());
            Assert.Equal("schoolK12", root.GetProperty("employer").GetProperty("kind").GetString());
            Assert.Equal("https://www.needwoodclassical.example", root.GetProperty("employer").GetProperty("website").GetString());
            Assert.StartsWith("Needwood Classical School was founded in 1998", root.GetProperty("employer").GetProperty("about").GetString());
            Assert.Equal("Rockville", root.GetProperty("place").GetProperty("town").GetString());
            Assert.Equal("dc-metro", root.GetProperty("place").GetProperty("areaKey").GetString());
            Assert.Equal(115000m, root.GetProperty("pay").GetProperty("min").GetDecimal());
            Assert.Equal("year", root.GetProperty("pay").GetProperty("period").GetString());
            // 029 folded the seed's lists into the one description.
            var summary = root.GetProperty("summary").GetString()!;
            Assert.Contains("\n\nResponsibilities\n- ", summary);
            Assert.Contains("\n\nQualifications\n- ", summary);
            Assert.False(root.TryGetProperty("responsibilities", out _));
            Assert.Equal("Help with moving costs is available.", root.GetProperty("extra").GetProperty("relocation").GetString());
        }

        foreach (var slug in new[] { TakenDown, Closed, Expired, "no-such-role", Newest.ToUpperInvariant() })
        {
            using var missing = await host.Send(HttpMethod.Get, $"/api/v1/jobs/{slug}");
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
            Assert.Equal("application/problem+json", missing.Content.Headers.ContentType?.MediaType);
        }
    }

    [Fact]
    public async Task Where_AnswersATownWithItsArea_And404sWhenThereIsNone()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);

        using (var found = await host.Send(HttpMethod.Get, "/api/v1/jobs/where?q=Ashburn%2C%20VA"))
        {
            Assert.Equal(HttpStatusCode.OK, found.StatusCode);
            using var place = JsonDocument.Parse(await found.Content.ReadAsStringAsync());
            Assert.Equal(
                ["town", "state", "lat", "lng", "areaKey"],
                place.RootElement.EnumerateObject().Select(property => property.Name));
            Assert.Equal("Ashburn", place.RootElement.GetProperty("town").GetString());
            Assert.Equal("VA", place.RootElement.GetProperty("state").GetString());
            // This host's stub geocoder answers its unset geofence center, far from every area.
            Assert.Equal(
                JobAreas.KeyFor("VA", place.RootElement.GetProperty("lat").GetDouble(), place.RootElement.GetProperty("lng").GetDouble()),
                place.RootElement.GetProperty("areaKey").GetString());
        }

        foreach (var path in new[] { "/api/v1/jobs/where?q=0000", "/api/v1/jobs/where", "/api/v1/jobs/where?q=a" })
        {
            using var missing = await host.Send(HttpMethod.Get, path);
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        }
    }

    [Fact]
    public async Task Where_ThirtyFirstLookupInAMinuteFromOneAddress_IsRateLimited()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        for (var i = 0; i < 30; i++)
        {
            using var allowed = await host.Send(HttpMethod.Get, "/api/v1/jobs/where?q=0000");
            Assert.Equal(HttpStatusCode.NotFound, allowed.StatusCode);
        }

        using var limited = await host.Send(HttpMethod.Get, "/api/v1/jobs/where?q=0000");

        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.Contains("rate_limited", await limited.Content.ReadAsStringAsync());
        using var board = await host.Send(HttpMethod.Get, "/api/v1/jobs");
        Assert.Equal(HttpStatusCode.OK, board.StatusCode);
    }

    [Fact]
    public async Task Repository_JudgesExpiryAtTheInstantItIsGiven_AndCountsPastItsLimit()
    {
        await using var db = CreateContext();
        var repository = new EfJobRepository(db);
        var seedSlugs = await SeedSlugsAsync();
        var now = DateTimeOffset.UtcNow;

        var all = await repository.GetListedAsync(now, limit: 500);
        var page = await repository.GetListedAsync(now, limit: 5);
        var afterEverySeedRoleExpired = await repository.GetListedAsync(now.AddDays(61), limit: 500);

        Assert.Equal(Newest, all.Jobs.First(job => seedSlugs.Contains(job.Slug)).Slug);
        Assert.Equal(all.Jobs.Take(5), page.Jobs);
        Assert.True(page.TotalCount >= 40);
        Assert.Equal(all.TotalCount, page.TotalCount);
        Assert.DoesNotContain(afterEverySeedRoleExpired.Jobs, job => seedSlugs.Contains(job.Slug));
        Assert.NotNull(await repository.FindListedBySlugAsync(Newest, now));
        Assert.Null(await repository.FindListedBySlugAsync(Newest, now.AddDays(61)));
    }

    private async Task<HashSet<string>> SeedSlugsAsync()
    {
        await using var db = CreateContext();
        return (await db.Jobs.Where(job => SeedOwners.Contains(job.Organization!.OwnerUserId))
            .Select(job => job.Slug).ToListAsync()).ToHashSet();
    }

    private SteepleDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<SteepleDbContext>().UseNpgsql(database.ConnectionString).Options);
}
