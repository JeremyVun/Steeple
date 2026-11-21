using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Steeple.Api.Tests.Services.Seo;

namespace Steeple.Api.Tests.Controllers;

/// <summary>
/// What comes back for <c>/role/{slug}</c>: the role page at one address, and one designed 404
/// for every role that is not listed (docs/contracts/seo.md, Role pages). The listed rule is
/// <see cref="JobReadService"/>'s; here every unlisted reason arrives as the same null.
/// </summary>
public class RoleDocumentControllerTests
{
    [Fact]
    public async Task A_listed_role_is_returned_as_html_that_may_not_be_reused_blind()
    {
        var jobs = new StubJobs(RoleFixtures.Role());
        var controller = Controller();

        var result = Assert.IsType<ContentResult>(await controller.Role(RoleFixtures.Slug, jobs, new RoleDocumentRenderer(), default));

        Assert.Equal(StatusCodes.Status200OK, result.StatusCode);
        Assert.Equal("text/html; charset=utf-8", result.ContentType);
        Assert.Equal("no-cache", controller.Response.Headers.CacheControl.ToString());
        Assert.False(controller.Response.Headers.ContainsKey("X-Robots-Tag"));
        Assert.Contains("<title>Youth Minister at", result.Content, StringComparison.Ordinal);
        Assert.Equal("https://steeple.test/role/" + RoleFixtures.Slug, SeoFixtures.Canonical(result.Content!));
    }

    [Fact]
    public async Task Every_reason_a_role_is_not_listed_answers_with_the_same_page()
    {
        // Closed, expired, taken down and unknown all reach the controller as one null.
        var controller = Controller();
        var jobs = new StubJobs(role: null);

        var first = Assert.IsType<ContentResult>(await controller.Role("church-bookkeeper-d8f9ec", jobs, new RoleDocumentRenderer(), default));
        var second = Assert.IsType<ContentResult>(await controller.Role("no-such-role", jobs, new RoleDocumentRenderer(), default));

        Assert.Equal(StatusCodes.Status404NotFound, first.StatusCode);
        Assert.Equal("text/html; charset=utf-8", first.ContentType);
        Assert.Equal("noindex", controller.Response.Headers["X-Robots-Tag"].ToString());
        Assert.Equal("no-cache", controller.Response.Headers.CacheControl.ToString());
        Assert.Equal(first.Content, second.Content);
        Assert.Contains("This role is no longer listed", first.Content, StringComparison.Ordinal);
        Assert.DoesNotContain("JobPosting", first.Content, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("..")]
    [InlineData("%2e%2e")]
    [InlineData("a b")]
    [InlineData("role<script>")]
    public async Task A_slug_that_could_never_be_one_is_refused_without_a_lookup(string slug)
    {
        var jobs = new StubJobs(RoleFixtures.Role());

        var result = Assert.IsType<ContentResult>(await Controller().Role(slug, jobs, new RoleDocumentRenderer(), default));

        Assert.Equal(StatusCodes.Status404NotFound, result.StatusCode);
        Assert.Equal(0, jobs.Lookups);
    }

    [Fact]
    public async Task A_slug_longer_than_the_column_is_refused_without_a_lookup()
    {
        var jobs = new StubJobs(RoleFixtures.Role());
        var controller = Controller();

        await controller.Role(new string('a', 160), jobs, new RoleDocumentRenderer(), default);
        var tooLong = Assert.IsType<ContentResult>(await controller.Role(new string('a', 161), jobs, new RoleDocumentRenderer(), default));

        Assert.Equal(StatusCodes.Status404NotFound, tooLong.StatusCode);
        Assert.Equal(1, jobs.Lookups);
    }

    [Fact]
    public async Task A_trailing_slash_is_redirected_to_the_bare_address_and_keeps_the_query()
    {
        var controller = Controller();
        controller.Request.Path = $"/role/{RoleFixtures.Slug}/";
        controller.Request.QueryString = new QueryString("?at=dc-metro");

        var result = Assert.IsType<RedirectResult>(
            await controller.Role(RoleFixtures.Slug, new StubJobs(RoleFixtures.Role()), new RoleDocumentRenderer(), default));

        Assert.True(result.Permanent);
        Assert.Equal($"https://steeple.test/role/{RoleFixtures.Slug}?at=dc-metro", result.Url);
    }

    [Fact]
    public async Task An_unlisted_role_is_answered_directly_rather_than_redirected_into_a_404()
    {
        var controller = Controller();
        controller.Request.Path = "/role/no-such-role/";

        var result = Assert.IsType<ContentResult>(await controller.Role("no-such-role", new StubJobs(role: null), new RoleDocumentRenderer(), default));

        Assert.Equal(StatusCodes.Status404NotFound, result.StatusCode);
    }

    [Fact]
    public async Task An_outage_stays_an_outage()
    {
        // A failing read must not tell a crawler the role is gone.
        await Assert.ThrowsAsync<InvalidOperationException>(
            () => Controller().Role(RoleFixtures.Slug, new StubJobs(role: null, fails: true), new RoleDocumentRenderer(), default));
    }

    [Fact]
    public async Task A_configured_public_base_beats_the_request_and_its_forwarded_headers()
    {
        var controller = Controller(configuredBase: "https://jobs.steeple.app");
        controller.Request.Headers["X-Forwarded-Host"] = "evil.example";

        var result = Assert.IsType<ContentResult>(
            await controller.Role(RoleFixtures.Slug, new StubJobs(RoleFixtures.Role()), new RoleDocumentRenderer(), default));

        Assert.Equal("https://jobs.steeple.app/role/" + RoleFixtures.Slug, SeoFixtures.Canonical(result.Content!));
        Assert.DoesNotContain("evil.example", result.Content, StringComparison.Ordinal);
    }

    private static WebDocumentController Controller(string configuredBase = SeoFixtures.Origin)
    {
        var resolver = new PublicBaseResolver(
            Options.Create(new SeoOptions { PublicBaseUrl = configuredBase }),
            new StubHostEnvironment(),
            NullLogger<PublicBaseResolver>.Instance);

        var context = new DefaultHttpContext();
        context.Request.Scheme = "https";
        context.Request.Host = new HostString("steeple.test");
        context.Request.Path = "/role/" + RoleFixtures.Slug;

        return new WebDocumentController(new NoListings(), new WebDocumentRenderer(), resolver)
        {
            ControllerContext = new ControllerContext { HttpContext = context },
        };
    }

    private sealed class StubJobs(JobDetailDto? role, bool fails = false) : IJobReadService
    {
        public int Lookups { get; private set; }

        public Task<JobRolePage?> GetRolePageAsync(string slug, CancellationToken ct = default)
        {
            Lookups++;
            if (fails)
            {
                throw new InvalidOperationException("the database is unreachable");
            }

            return Task.FromResult<JobRolePage?>(role is null ? null : new JobRolePage(role, RoleFixtures.Expires));
        }

        public Task<JobBoardDto> GetBoardAsync(CancellationToken ct = default) => throw new NotSupportedException();

        public Task<JobDetailDto?> GetBySlugAsync(string slug, CancellationToken ct = default) => throw new NotSupportedException();

        public Task<JobPlaceDto?> FindWhereAsync(string? text, CancellationToken ct = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<ListedJobAddress>> GetListedAddressesAsync(CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    private sealed class NoListings : IListingService
    {
        public Task<RoomDetailDto?> GetBySlugAsync(string venueSlug, string roomSlug, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<ListingSearchResult> SearchAsync(ListingSearchQuery query, AvailabilityFilter? when = null, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<RoomDetailDto?> GetByIdAsync(Guid roomId, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<string>> GetSuburbsAsync(CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<SitemapEntry>> GetSitemapEntriesAsync(CancellationToken ct = default) =>
            throw new NotSupportedException();
    }
}
