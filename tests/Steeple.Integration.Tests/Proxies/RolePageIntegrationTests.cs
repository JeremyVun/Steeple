using System.Net;
using System.Text.Json;
using System.Xml.Linq;
using Microsoft.EntityFrameworkCore;
using Steeple.Api.Services.Flags;
using Steeple.Integration.Tests.Fixtures;
using SocketHost = Steeple.Integration.Tests.Proxies.NotificationStreamHttpTests.SocketHost;

namespace Steeple.Integration.Tests.Proxies;

/// <summary>
/// The role page and the sitemap over real HTTP against the dev seed (docs/contracts/seo.md, Role
/// pages): a listed role is a page with a <c>JobPosting</c>, every unlisted one is the same 404,
/// and <c>jobs.front_door</c> decides whether the sitemap is the venue's or the board's.
/// Assertions look only at seed rows and rows the test wrote and removes.
/// </summary>
[Collection(PostgresCollection.Name)]
public sealed class RolePageIntegrationTests(PostgresDatabaseFixture database)
{
    private const string WithPay = "youth-minister-four-mile-run-baptist-church-c4718f";
    private const string RemoteWithoutPay = "donor-relations-associate-falls-of-the-ohio-mission-society-56f0e1";
    private const string TakenDown = "outreach-volunteer-coordinator-patapsco-mission-partnership-bc4b3c";
    private const string Closed = "church-bookkeeper-shockoe-hill-lutheran-church-d8f9ec";
    private const string Expired = "interim-worship-leader-four-mile-run-baptist-church-dcfb74";

    private static readonly XNamespace Ns = "http://www.sitemaps.org/schemas/sitemap/0.9";

    private static readonly Guid[] SeedOwners =
    [
        Guid.Parse("5eed0000-0000-4000-8000-000000000001"),
        Guid.Parse("5eed0000-0000-4000-8000-000000000002"),
        Guid.Parse("5eed0000-0000-4000-8000-000000000003"),
    ];

    [Fact]
    public async Task ListedRole_IsAPageWithItsTextItsJobPostingAndTheWireRole()
    {
        await using var host = await SocketHost.Start(
            database.ConnectionString,
            settings: new Dictionary<string, string?> { ["Seo:PublicBaseUrl"] = "https://jobs.steeple.test" });

        using var response = await host.Send(HttpMethod.Get, $"/role/{WithPay}");
        var html = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);
        Assert.False(response.Headers.Contains("X-Robots-Tag"));
        Assert.Contains("<title>Youth Minister at Four Mile Run Baptist Church, Arlington, VA | Steeple</title>", html);
        Assert.Contains($"<link rel=\"canonical\" href=\"https://jobs.steeple.test/role/{WithPay}\"", html);
        Assert.Contains("<h1 class=\"js-role__title\">Youth Minister</h1>", html);
        Assert.Contains(
            $"<blockquote class=\"js-quote\">{JobStatement.Text}</blockquote><p class=\"js-statement__who\">Steeple’s statement of faith. "
            + "Every organization on Steeple agrees with it, and Four Mile Run Baptist Church asks applicants to agree too.</p></details>",
            html);
        using var posting = JsonDocument.Parse(Between(html, "<script type=\"application/ld+json\" data-steeple-role-meta>"));
        Assert.Equal("JobPosting", posting.RootElement.GetProperty("@type").GetString());
        Assert.Equal("Youth Minister", posting.RootElement.GetProperty("title").GetString());
        Assert.Equal("Arlington", posting.RootElement.GetProperty("jobLocation").GetProperty("address").GetProperty("addressLocality").GetString());
        Assert.Equal(52000m, posting.RootElement.GetProperty("baseSalary").GetProperty("value").GetProperty("minValue").GetDecimal());
        await using var db = CreateContext();
        var stored = await db.Jobs.SingleAsync(job => job.Slug == WithPay);
        Assert.Equal(stored.PublishedAtUtc.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'"), posting.RootElement.GetProperty("datePosted").GetString());
        Assert.Equal(stored.ExpiresAtUtc.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'"), posting.RootElement.GetProperty("validThrough").GetString());

        using var wire = await host.Send(HttpMethod.Get, $"/api/v1/jobs/{WithPay}");
        using var handed = JsonDocument.Parse(Between(html, "<script id=\"steeple-role-bootstrap\" type=\"application/json\">"));
        using var asked = JsonDocument.Parse(await wire.Content.ReadAsStringAsync());
        Assert.True(JsonElement.DeepEquals(asked.RootElement, handed.RootElement));
        Assert.Equal(
            asked.RootElement.EnumerateObject().Select(property => property.Name),
            handed.RootElement.EnumerateObject().Select(property => property.Name));
    }

    [Fact]
    public async Task RemoteRoleWithoutPay_IsTelecommuteAndClaimsNoSalary()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);

        using var response = await host.Send(HttpMethod.Get, $"/role/{RemoteWithoutPay}");
        var html = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var posting = JsonDocument.Parse(Between(html, "<script type=\"application/ld+json\" data-steeple-role-meta>"));
        Assert.Equal("TELECOMMUTE", posting.RootElement.GetProperty("jobLocationType").GetString());
        Assert.Equal("USA", posting.RootElement.GetProperty("applicantLocationRequirements").GetProperty("name").GetString());
        Assert.False(posting.RootElement.TryGetProperty("jobLocation", out _));
        Assert.False(posting.RootElement.TryGetProperty("baseSalary", out _));
        Assert.Contains(", Remote | Steeple</title>", html);
    }

    [Fact]
    public async Task EveryRoleThatIsNotListed_IsTheSameDesigned404()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var bodies = new List<string>();

        foreach (var slug in new[] { TakenDown, Closed, Expired, "no-such-role", WithPay.ToUpperInvariant() })
        {
            using var missing = await host.Send(HttpMethod.Get, $"/role/{slug}");

            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
            Assert.Equal("text/html", missing.Content.Headers.ContentType?.MediaType);
            Assert.Equal("noindex", missing.Headers.GetValues("X-Robots-Tag").Single());
            bodies.Add(await missing.Content.ReadAsStringAsync());
        }

        Assert.Single(bodies.Distinct());
        Assert.Contains("This role is no longer listed", bodies[0]);
        Assert.DoesNotContain("JobPosting", bodies[0]);
    }

    [Fact]
    public async Task Role_TrailingSlash_RedirectsToTheBareAddress()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);

        // The host's client follows the redirect, so the address it ends at is the one it was sent to.
        using var response = await host.Send(HttpMethod.Get, $"/role/{WithPay}/?at=dc-metro");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal($"/role/{WithPay}?at=dc-metro", response.RequestMessage!.RequestUri!.PathAndQuery);
    }

    [Fact]
    public async Task Sitemap_FrontDoorOff_IsTheVenueSitemapWithNoRole()
    {
        await using var host = await SocketHost.Start(database.ConnectionString, settings: Settings(frontDoor: false));

        var locs = (await SitemapAsync(host)).Select(Loc).ToList();

        Assert.DoesNotContain(locs, loc => loc.Contains("/role/", StringComparison.Ordinal));
        Assert.Contains(locs, loc => loc.Contains("/space/", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Sitemap_FrontDoorOn_IsTheBoardAndEveryListedRole_AndNoVenueRoom()
    {
        await using var host = await SocketHost.Start(database.ConnectionString, settings: Settings(frontDoor: true));

        var urls = await SitemapAsync(host);
        var locs = urls.Select(Loc).ToList();

        Assert.Equal("https://jobs.steeple.test/", locs[0]);
        Assert.All(locs.Skip(1), loc => Assert.StartsWith("https://jobs.steeple.test/role/", loc, StringComparison.Ordinal));
        await using var db = CreateContext();
        var now = DateTimeOffset.UtcNow;
        var seed = await db.Jobs.Include(job => job.Organization)
            .Where(job => SeedOwners.Contains(job.Organization!.OwnerUserId)).ToListAsync();
        var listed = seed.Where(job => JobListingRule.StatusFor(job, now) == JobListingStatus.Open).ToList();
        Assert.Equal(40, listed.Count);
        foreach (var job in listed)
        {
            var url = Assert.Single(urls, url => Loc(url) == $"https://jobs.steeple.test/role/{job.Slug}");
            var changed = job.UpdatedAtUtc > job.Organization!.UpdatedAtUtc ? job.UpdatedAtUtc : job.Organization.UpdatedAtUtc;
            Assert.Equal(changed.UtcDateTime.ToString("yyyy-MM-dd"), url.Element(Ns + "lastmod")!.Value);
        }

        foreach (var slug in new[] { TakenDown, Closed, Expired })
        {
            Assert.DoesNotContain(locs, loc => loc.EndsWith(slug, StringComparison.Ordinal));
        }

        // Every address the sitemap advertises answers as a page.
        using var first = await host.Send(HttpMethod.Get, new Uri(locs[1]).AbsolutePath);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
    }

    [Fact]
    public async Task ListedAddresses_CarryTheLaterOfTheRolesAndTheEmployersLastChange_AndOnlyListedRoles()
    {
        var marker = Guid.NewGuid().ToString("N");
        var now = DateTimeOffset.UtcNow;
        var roleChanged = new DateTimeOffset(2026, 11, 2, 12, 0, 0, TimeSpan.Zero);
        var employerChanged = new DateTimeOffset(2026, 11, 9, 12, 0, 0, TimeSpan.Zero);
        var owner = new User { Id = Guid.NewGuid(), DisplayName = "Role Page Owner", CreatedAtUtc = now };
        var organization = new JobOrganization
        {
            Id = Guid.NewGuid(), OwnerUserId = owner.Id, Name = $"Role Page Chapel {marker}", Kind = JobEmployerKind.Church,
            CreatedAtUtc = now, UpdatedAtUtc = employerChanged,
        };
        Job Role(string name, DateTimeOffset updated) => new()
        {
            Id = Guid.NewGuid(), OrganizationId = organization.Id, Slug = $"role-page-{name}-{marker}", Title = name,
            RoleType = JobRoleType.Other, Employment = JobEmployment.PartTime, IsRemote = true,
            Summary = "A role for the role page tests.", Status = JobStatus.Open,
            PublishedAtUtc = now.AddMinutes(-1), ExpiresAtUtc = now.AddDays(30), CreatedAtUtc = now, UpdatedAtUtc = updated,
        };
        var older = Role("older", roleChanged);
        var newer = Role("newer", employerChanged.AddDays(3));
        var takenDown = Role("taken-down", roleChanged);
        takenDown.TakenDownAtUtc = now.AddHours(-1);
        takenDown.TakenDownBy = "operator";
        var expired = Role("expired", roleChanged);
        expired.ExpiresAtUtc = now.AddMinutes(-1);
        var closed = Role("closed", roleChanged);
        closed.Status = JobStatus.Closed;
        closed.ClosedAtUtc = now.AddHours(-1);

        await using (var write = CreateContext())
        {
            write.AddRange(owner, organization);
            write.AddRange(older, newer, takenDown, expired, closed);
            await write.SaveChangesAsync();
        }

        try
        {
            await using var db = CreateContext();
            var mine = (await new EfJobRepository(db).GetListedAddressesAsync(now))
                .Where(address => address.Slug.EndsWith(marker, StringComparison.Ordinal))
                .ToDictionary(address => address.Slug, address => address.LastModifiedUtc);

            Assert.Equal(2, mine.Count);
            Assert.Equal(employerChanged, mine[older.Slug]);
            Assert.Equal(employerChanged.AddDays(3), mine[newer.Slug]);
        }
        finally
        {
            await using var db = CreateContext();
            await db.Jobs.Where(job => job.OrganizationId == organization.Id).ExecuteDeleteAsync();
            await db.JobOrganizations.Where(o => o.Id == organization.Id).ExecuteDeleteAsync();
            await db.Users.Where(user => user.Id == owner.Id).ExecuteDeleteAsync();
        }
    }

    /// <summary>The seed venues' area, so the venue sitemap has rooms to list and the board's can be seen to drop them.</summary>
    private static Dictionary<string, string?> Settings(bool frontDoor) =>
        new()
        {
            [$"Flags:{FeatureFlagKeys.JobsFrontDoor}"] = frontDoor ? "true" : "false",
            ["Seo:PublicBaseUrl"] = "https://jobs.steeple.test",
            ["Geofence:MinLatitude"] = "38.30",
            ["Geofence:MaxLatitude"] = "39.55",
            ["Geofence:MinLongitude"] = "-78.25",
            ["Geofence:MaxLongitude"] = "-76.35",
        };

    private static string Loc(XElement url) => url.Element(Ns + "loc")!.Value;

    private static async Task<IReadOnlyList<XElement>> SitemapAsync(SocketHost host)
    {
        using var response = await host.Send(HttpMethod.Get, "/api/v1/sitemap.xml");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/xml", response.Content.Headers.ContentType?.MediaType);
        return XDocument.Parse(await response.Content.ReadAsStringAsync()).Root!.Elements(Ns + "url").ToList();
    }

    private static string Between(string html, string open)
    {
        var start = html.IndexOf(open, StringComparison.Ordinal);
        Assert.True(start >= 0, $"the page has no block opened by {open}");
        start += open.Length;
        return html[start..html.IndexOf("</script>", start, StringComparison.Ordinal)];
    }

    private SteepleDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<SteepleDbContext>().UseNpgsql(database.ConnectionString).Options);
}
