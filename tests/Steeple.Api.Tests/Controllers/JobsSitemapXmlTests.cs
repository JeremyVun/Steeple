using System.Xml.Linq;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Steeple.Api.Tests.Services.Seo;

namespace Steeple.Api.Tests.Controllers;

/// <summary>
/// The sitemap under <c>jobs.front_door</c> (docs/contracts/seo.md, Role pages). Off, it is the
/// venue sitemap <see cref="SitemapXmlTests"/> describes, whether or not the job board is wired
/// in; on, it is the board and its listed roles and no venue room.
/// </summary>
public class JobsSitemapXmlTests
{
    private static readonly XNamespace Ns = "http://www.sitemaps.org/schemas/sitemap/0.9";

    private static readonly SitemapEntry[] Rooms =
    [
        new("dunn-loring-umc", "art-studio", new DateTimeOffset(2026, 8, 8, 14, 30, 0, TimeSpan.Zero)),
    ];

    private static readonly ListedJobAddress[] Roles =
    [
        new(RoleFixtures.Slug, new DateTimeOffset(2026, 11, 20, 23, 30, 0, TimeSpan.FromHours(-5))),
        new("head-of-school-needwood-classical-school-bed6c0", new DateTimeOffset(2026, 11, 3, 9, 0, 0, TimeSpan.Zero)),
    ];

    [Fact]
    public async Task With_the_flag_off_the_sitemap_is_the_venue_sitemap_and_the_board_is_not_read()
    {
        var jobs = new StubJobs(Roles);

        var withBoard = await SitemapAsync(frontDoor: false, jobs);
        var asToday = await SitemapAsync(frontDoor: false, jobs: null);

        Assert.Equal(asToday, withBoard);
        Assert.Equal(
            new[] { "https://steeple.test/", "https://steeple.test/space/dunn-loring-umc/art-studio" },
            Urls(withBoard).Select(Loc));
        Assert.Equal(0, jobs.Reads);
    }

    [Fact]
    public async Task With_the_flag_on_the_sitemap_is_the_board_and_every_listed_role()
    {
        var urls = Urls(await SitemapAsync(frontDoor: true, new StubJobs(Roles)));

        Assert.Equal(
            new[]
            {
                "https://steeple.test/",
                "https://steeple.test/role/" + RoleFixtures.Slug,
                "https://steeple.test/role/head-of-school-needwood-classical-school-bed6c0",
            },
            urls.Select(Loc));
        // The day is UTC's, as the venue rows' is.
        Assert.Equal(new[] { "2026-11-21", "2026-11-03" }, urls.Skip(1).Select(url => url.Element(Ns + "lastmod")!.Value));
        Assert.Null(urls[0].Element(Ns + "lastmod"));
        Assert.DoesNotContain(urls, url => Loc(url).Contains("/space/", StringComparison.Ordinal));
    }

    [Fact]
    public async Task With_the_flag_on_the_venue_rooms_are_not_even_read()
    {
        var listings = new StubListings(Rooms);

        await SitemapAsync(frontDoor: true, new StubJobs(Roles), listings);

        Assert.Equal(0, listings.Reads);
    }

    [Fact]
    public async Task With_the_flag_on_and_no_listed_role_the_board_alone_is_advertised()
    {
        var urls = Urls(await SitemapAsync(frontDoor: true, new StubJobs([])));

        Assert.Equal(new[] { "https://steeple.test/" }, urls.Select(Loc));
    }

    [Fact]
    public async Task A_role_loc_is_spelled_exactly_as_the_role_pages_canonical()
    {
        var role = RoleFixtures.Role();
        var publicBase = PublicBase.Parse("https://jobs.steeple.app");
        var urls = Urls(await SitemapAsync(
            frontDoor: true,
            new StubJobs([new ListedJobAddress(role.Slug, DateTimeOffset.UtcNow)]),
            configuredBase: publicBase.Root));

        var html = RoleFixtures.Render(role, publicBase);

        Assert.Equal(SeoFixtures.Canonical(html), Loc(urls[1]));
        Assert.Equal(RoleFixtures.Posting(html).GetProperty("url").GetString(), Loc(urls[1]));
    }

    private static string Loc(XElement url) => url.Element(Ns + "loc")!.Value;

    private static IReadOnlyList<XElement> Urls(string xml)
    {
        var document = XDocument.Parse(xml);
        Assert.Equal(Ns + "urlset", document.Root!.Name);
        return document.Root.Elements(Ns + "url").ToList();
    }

    private static async Task<string> SitemapAsync(
        bool frontDoor,
        IJobReadService? jobs,
        StubListings? listings = null,
        string configuredBase = SeoFixtures.Origin)
    {
        var resolver = new PublicBaseResolver(
            Options.Create(new SeoOptions { PublicBaseUrl = configuredBase }),
            new StubHostEnvironment(),
            NullLogger<PublicBaseResolver>.Instance);

        var context = new DefaultHttpContext();
        context.Request.Scheme = "https";
        context.Request.Host = new HostString("whatever.example");
        context.Request.Path = "/api/v1/sitemap.xml";

        var controller = new ListingsApiController(
            listings ?? new StubListings(Rooms),
            new StubGeofence(),
            new FrontDoor(frontDoor),
            resolver,
            TimeProvider.System)
        {
            ControllerContext = new ControllerContext { HttpContext = context },
        };

        var result = Assert.IsType<ContentResult>(await controller.SitemapXml(default, jobs));
        Assert.Equal("application/xml; charset=utf-8", result.ContentType);
        return result.Content!;
    }

    private sealed class FrontDoor(bool on) : IFeatureFlags
    {
        public bool IsEnabled(string key) => on && key == FeatureFlagKeys.JobsFrontDoor;
    }

    private sealed class StubJobs(IReadOnlyList<ListedJobAddress> roles) : IJobReadService
    {
        public int Reads { get; private set; }

        public Task<IReadOnlyList<ListedJobAddress>> GetListedAddressesAsync(CancellationToken ct = default)
        {
            Reads++;
            return Task.FromResult(roles);
        }

        public Task<JobBoardDto> GetBoardAsync(CancellationToken ct = default) => throw new NotSupportedException();

        public Task<JobDetailDto?> GetBySlugAsync(string slug, CancellationToken ct = default) => throw new NotSupportedException();

        public Task<JobPlaceDto?> FindWhereAsync(string? text, CancellationToken ct = default) => throw new NotSupportedException();

        public Task<JobRolePage?> GetRolePageAsync(string slug, CancellationToken ct = default) => throw new NotSupportedException();
    }

    private sealed class StubListings(IReadOnlyList<SitemapEntry> entries) : IListingService
    {
        public int Reads { get; private set; }

        public Task<IReadOnlyList<SitemapEntry>> GetSitemapEntriesAsync(CancellationToken ct = default)
        {
            Reads++;
            return Task.FromResult(entries);
        }

        public Task<ListingSearchResult> SearchAsync(ListingSearchQuery query, AvailabilityFilter? when = null, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<RoomDetailDto?> GetByIdAsync(Guid roomId, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<RoomDetailDto?> GetBySlugAsync(string venueSlug, string roomSlug, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<string>> GetSuburbsAsync(CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    private sealed class StubGeofence : IGeofencePolicy
    {
        public BoundingBox Bounds => new(38.84, 38.96, -77.34, -77.12);

        public GeoPoint Center => new(38.9012, -77.2653);

        public string AreaName => "Vienna & nearby (Northern Virginia)";

        public string TimezoneId => "America/New_York";

        public bool IsServed(double latitude, double longitude) => Bounds.Contains(latitude, longitude);

        public BoundingBox ResolveSearchBounds(ListingSearchQuery query) => Bounds;
    }
}
