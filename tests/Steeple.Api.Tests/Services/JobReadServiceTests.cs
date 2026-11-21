using System.Text.Json;

namespace Steeple.Api.Tests.Services;

public class JobReadServiceTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 21, 15, 0, 0, TimeSpan.Zero);
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task GetBoardAsync_AsksForTheNewestFiveHundredAtTheClocksNow_AndReportsTheTrueTotal()
    {
        var scenario = new Scenario();
        scenario.Jobs.Listed = new ListedJobs([Row(), Row() with { Slug = "second" }], TotalCount: 731);

        var board = await scenario.Service.GetBoardAsync();

        Assert.Equal((Now, 500), scenario.Jobs.ListedCall);
        Assert.Equal(["organist-round-chapel-abc123", "second"], board.Items.Select(item => item.Slug));
        Assert.Equal(731, board.TotalCount);
        Assert.Equal(JobAreas.All.Select(area => area.Key), board.Areas.Select(area => area.Key));
        var richmond = board.Areas[1];
        Assert.Equal(("Richmond area", 37.541, -77.436, 45d), (richmond.Name, richmond.Lat, richmond.Lng, richmond.RadiusKm));
        Assert.Equal(["VA"], richmond.States);
    }

    [Fact]
    public async Task GetBoardAsync_ProjectsARowOntoTheFrozenWireShape()
    {
        var scenario = new Scenario();
        scenario.Jobs.Listed = new ListedJobs([Row()], 1);

        var board = await scenario.Service.GetBoardAsync();

        var json = JsonSerializer.SerializeToElement(board, Web);
        Assert.Equal(["items", "totalCount", "areas"], json.EnumerateObject().Select(p => p.Name));
        var item = json.GetProperty("items")[0];
        Assert.Equal(
            ["slug", "title", "employer", "roleType", "employment", "hoursNote", "place", "isRemote", "pay",
                "housing", "statementOfFaith", "closingDate", "noClosingDate", "publishedAtUtc"],
            item.EnumerateObject().Select(p => p.Name));
        Assert.Equal(["name", "kind", "tradition"], item.GetProperty("employer").EnumerateObject().Select(p => p.Name));
        Assert.Equal(["town", "state", "lat", "lng", "areaKey"], item.GetProperty("place").EnumerateObject().Select(p => p.Name));
        Assert.Equal(["min", "max", "period", "text"], item.GetProperty("pay").EnumerateObject().Select(p => p.Name));
        Assert.Equal(
            ["key", "name", "lat", "lng", "radiusKm", "states"],
            json.GetProperty("areas")[0].EnumerateObject().Select(p => p.Name));
        Assert.Equal("schoolK12", item.GetProperty("employer").GetProperty("kind").GetString());
        Assert.Equal("worship", item.GetProperty("roleType").GetString());
        Assert.Equal("partTime", item.GetProperty("employment").GetString());
        Assert.Equal("hour", item.GetProperty("pay").GetProperty("period").GetString());
        Assert.Equal(34m, item.GetProperty("pay").GetProperty("min").GetDecimal());
        Assert.Equal("2026-12-10", item.GetProperty("closingDate").GetString());
        Assert.Equal("2026-11-20T09:30:00+00:00", item.GetProperty("publishedAtUtc").GetString());
        Assert.Equal("dc-metro", item.GetProperty("place").GetProperty("areaKey").GetString());
    }

    [Fact]
    public async Task GetBoardAsync_PayIsStatedOnlyWithAFigureAndItsPeriod()
    {
        var scenario = new Scenario();
        scenario.Jobs.Listed = new ListedJobs(
            [
                Row() with { PayMin = null, PayMax = null, PayPeriod = null, PayText = null },
                Row() with { PayMin = null, PayMax = null, PayPeriod = null, PayText = "Competitive" },
                Row() with { PayMin = 26000m, PayMax = null, PayPeriod = JobPayPeriod.Year, PayText = null },
            ],
            3);

        var board = await scenario.Service.GetBoardAsync();

        Assert.Null(board.Items[0].Pay);
        Assert.Null(board.Items[1].Pay);
        Assert.Equal(new JobPayDto(26000m, null, "year", null), board.Items[2].Pay);
    }

    [Fact]
    public async Task GetBoardAsync_RemoteRoleWithNoTown_HasNoPlace()
    {
        var scenario = new Scenario();
        scenario.Jobs.Listed = new ListedJobs([Row() with { Place = null, IsRemote = true }], 1);

        var item = Assert.Single((await scenario.Service.GetBoardAsync()).Items);

        Assert.True(item.IsRemote);
        Assert.Null(item.Place);
    }

    [Fact]
    public async Task GetBySlugAsync_UnknownOrUnlistedSlug_IsNull()
    {
        var scenario = new Scenario();

        Assert.Null(await scenario.Service.GetBySlugAsync("no-such-role"));
        Assert.Equal(("no-such-role", Now), scenario.Jobs.SlugCall);
    }

    [Fact]
    public async Task GetBySlugAsync_ProjectsTheRoleInFull()
    {
        var scenario = new Scenario();
        scenario.Jobs.BySlug = new Job
        {
            Slug = "organist-round-chapel-abc123", Title = "Organist", RoleType = JobRoleType.Worship,
            Employment = JobEmployment.PartTime, HoursNote = "Sundays.", IsRemote = false,
            PayMin = 34m, PayMax = 40m, PayPeriod = JobPayPeriod.Hour, PayText = "$34 to $40 an hour",
            Housing = false, StatementOfFaith = true, ClosingDate = new DateOnly(2026, 12, 10), NoClosingDate = false,
            Summary = "Play on Sundays.", Responsibilities = "Play the organ\n\n  Lead the choir \r\n",
            Qualifications = null, BenefitsText = "Health plan.", Attendance = "About 90.",
            SourceUrl = "https://www.example.org/not-on-the-wire", Extra = """{"relocation":"Help is available."}""",
            PublishedAtUtc = Now.AddDays(-1),
            Organization = new JobOrganization
            {
                Name = "Round Chapel", Kind = JobEmployerKind.SeminaryCollege, Tradition = "PCA",
                Website = "https://www.example.org", About = "A chapel.",
            },
            Place = new JobPlace { Town = "Ashburn", State = "VA", Latitude = 39.044, Longitude = -77.487, AreaKey = "dc-metro" },
        };

        var role = await scenario.Service.GetBySlugAsync("organist-round-chapel-abc123");

        Assert.NotNull(role);
        Assert.Equal(new JobEmployerDetailDto("Round Chapel", "seminaryCollege", "PCA", "https://www.example.org", "A chapel."), role.Employer);
        Assert.Equal(new JobPlaceDto("Ashburn", "VA", 39.044, -77.487, "dc-metro"), role.Place);
        Assert.Equal(new JobPayDto(34m, 40m, "hour", "$34 to $40 an hour"), role.Pay);
        Assert.Equal(["Play the organ", "Lead the choir"], role.Responsibilities);
        Assert.Empty(role.Qualifications);
        Assert.Equal("Help is available.", Assert.Single(role.Extra).Value);
        var json = JsonSerializer.SerializeToElement(role, Web);
        Assert.Equal(
            ["slug", "title", "employer", "roleType", "employment", "hoursNote", "place", "isRemote", "pay",
                "housing", "statementOfFaith", "closingDate", "noClosingDate", "publishedAtUtc", "summary",
                "responsibilities", "qualifications", "benefitsText", "attendance", "extra"],
            json.EnumerateObject().Select(p => p.Name));
        Assert.Equal(
            ["name", "kind", "tradition", "website", "about"],
            json.GetProperty("employer").EnumerateObject().Select(p => p.Name));
        Assert.DoesNotContain("not-on-the-wire", json.GetRawText());
    }

    [Fact]
    public async Task GetRolePageAsync_IsTheWireRoleWithTheInstantItLeavesTheBoard()
    {
        var scenario = new Scenario();
        var expires = Now.AddDays(20);
        scenario.Jobs.BySlug = new Job
        {
            Slug = "organist-round-chapel-abc123", Title = "Organist", RoleType = JobRoleType.Worship,
            Employment = JobEmployment.PartTime, Summary = "Play on Sundays.", PublishedAtUtc = Now.AddDays(-1),
            ExpiresAtUtc = expires,
            Organization = new JobOrganization { Name = "Round Chapel", Kind = JobEmployerKind.Church },
        };

        var page = await scenario.Service.GetRolePageAsync("organist-round-chapel-abc123");

        Assert.NotNull(page);
        Assert.Equal(expires, page.ExpiresAtUtc);
        Assert.Equal(("organist-round-chapel-abc123", Now), scenario.Jobs.SlugCall);
        var wire = await scenario.Service.GetBySlugAsync("organist-round-chapel-abc123");
        Assert.Equal(JsonSerializer.Serialize(wire, Web), JsonSerializer.Serialize(page.Role, Web));
    }

    [Fact]
    public async Task GetRolePageAsync_UnknownOrUnlistedSlug_IsNull()
    {
        var scenario = new Scenario();

        Assert.Null(await scenario.Service.GetRolePageAsync("no-such-role"));
        Assert.Equal(("no-such-role", Now), scenario.Jobs.SlugCall);
    }

    [Fact]
    public async Task GetListedAddressesAsync_AsksForWhatIsListedAtTheClocksNow()
    {
        var scenario = new Scenario();
        scenario.Jobs.Addresses = [new ListedJobAddress("organist-round-chapel-abc123", Now.AddDays(-2))];

        var addresses = await scenario.Service.GetListedAddressesAsync();

        Assert.Equal(Now, scenario.Jobs.AddressesCall);
        Assert.Equal(scenario.Jobs.Addresses, addresses);
    }

    [Fact]
    public async Task FindWhereAsync_AnswersTheTownWithItsArea()
    {
        var scenario = new Scenario();
        scenario.Towns.Answer = new GeocodedTown("Ashburn", "VA", new GeoPoint(39.044, -77.487));

        var place = await scenario.Service.FindWhereAsync("ashburn");

        Assert.Equal(new JobPlaceDto("Ashburn", "VA", 39.044, -77.487, "dc-metro"), place);
    }

    [Fact]
    public async Task FindWhereAsync_TownOutsideTheRegion_HasNoArea()
    {
        var scenario = new Scenario();
        scenario.Towns.Answer = new GeocodedTown("Raleigh", "NC", new GeoPoint(35.78, -78.639));

        Assert.Null((await scenario.Service.FindWhereAsync("Raleigh"))!.AreaKey);
    }

    [Fact]
    public async Task FindWhereAsync_RemembersAnAnswerForADay_WhateverTheSpacingOrCase()
    {
        var scenario = new Scenario();
        scenario.Towns.Answer = new GeocodedTown("Front Royal", "VA", new GeoPoint(38.918, -78.195));

        var first = await scenario.Service.FindWhereAsync("Front Royal");
        var second = await scenario.Service.FindWhereAsync("  front   ROYAL ");
        scenario.Clock.Advance(TimeSpan.FromDays(1) - TimeSpan.FromSeconds(1));
        var third = await scenario.Service.FindWhereAsync("front royal");

        Assert.Equal(["Front Royal"], scenario.Towns.Asked);
        Assert.Equal(first, second);
        Assert.Equal(first, third);

        scenario.Clock.Advance(TimeSpan.FromSeconds(1));
        await scenario.Service.FindWhereAsync("front royal");

        Assert.Equal(["Front Royal", "front royal"], scenario.Towns.Asked);
    }

    [Fact]
    public async Task FindWhereAsync_GuessThatNamesAnotherTown_IsNullAndIsNotRemembered()
    {
        var scenario = new Scenario();
        scenario.Towns.Answer = new GeocodedTown("Fort Cobb", "OK", new GeoPoint(35.159, -98.442));

        Assert.Null(await scenario.Service.FindWhereAsync("zzqx nowhere"));
        Assert.Null(await scenario.Service.FindWhereAsync("zzqx nowhere"));

        Assert.Equal(2, scenario.Towns.Asked.Count);
    }

    [Fact]
    public async Task FindWhereAsync_NoTown_IsNullAndIsNotRemembered()
    {
        var scenario = new Scenario();

        Assert.Null(await scenario.Service.FindWhereAsync("Atlantis"));
        Assert.Null(await scenario.Service.FindWhereAsync("Atlantis"));

        Assert.Equal(2, scenario.Towns.Asked.Count);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("a")]
    [InlineData("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")]
    public async Task FindWhereAsync_TextTooShortOrTooLong_NeverReachesTheGeocoder(string? text)
    {
        var scenario = new Scenario();
        scenario.Towns.Answer = new GeocodedTown("Anywhere", "VA", new GeoPoint(38, -78));

        Assert.Null(await scenario.Service.FindWhereAsync(text));
        Assert.Empty(scenario.Towns.Asked);
    }

    [Fact]
    public void WhereCache_AtCapacity_KeepsWhatItHasAndStopsGrowing()
    {
        var clock = new SteppableClock(Now);
        var cache = new JobWhereCache(clock);
        var place = new JobPlaceDto("Town", "VA", 38, -78, null);
        for (var i = 0; i < JobWhereCache.Capacity; i++)
        {
            cache.Set($"town {i}", place);
        }

        cache.Set("one too many", place);

        Assert.False(cache.TryGet("one too many", out _));
        Assert.True(cache.TryGet("town 0", out _));

        clock.Advance(JobWhereCache.Lifetime);
        cache.Set("after the day", place);

        Assert.True(cache.TryGet("after the day", out _));
        Assert.False(cache.TryGet("town 0", out _));
    }

    private static ListedJob Row() =>
        new(
            Slug: "organist-round-chapel-abc123",
            Title: "Organist",
            EmployerName: "Round Chapel",
            EmployerKind: JobEmployerKind.SchoolK12,
            Tradition: "PCA",
            RoleType: JobRoleType.Worship,
            Employment: JobEmployment.PartTime,
            HoursNote: "Sundays.",
            Place: new ListedJobPlace("Ashburn", "VA", 39.044, -77.487, "dc-metro"),
            IsRemote: false,
            PayMin: 34m,
            PayMax: 40m,
            PayPeriod: JobPayPeriod.Hour,
            PayText: "$34 to $40 an hour",
            Housing: null,
            StatementOfFaith: true,
            ClosingDate: new DateOnly(2026, 12, 10),
            NoClosingDate: false,
            PublishedAtUtc: new DateTimeOffset(2026, 11, 20, 9, 30, 0, TimeSpan.Zero));

    private sealed class Scenario
    {
        public StubJobRepository Jobs { get; } = new();
        public StubTownGeocoder Towns { get; } = new();
        public SteppableClock Clock { get; } = new(Now);
        public JobReadService Service { get; }

        public Scenario() => Service = new JobReadService(Jobs, Towns, new JobWhereCache(Clock), Clock);
    }

    private sealed class StubJobRepository : IJobRepository
    {
        public ListedJobs Listed { get; set; } = new([], 0);
        public Job? BySlug { get; set; }
        public (DateTimeOffset Now, int Limit)? ListedCall { get; private set; }
        public (string Slug, DateTimeOffset Now)? SlugCall { get; private set; }

        public Task<ListedJobs> GetListedAsync(DateTimeOffset now, int limit, CancellationToken ct = default)
        {
            ListedCall = (now, limit);
            return Task.FromResult(Listed);
        }

        public Task<Job?> FindListedBySlugAsync(string slug, DateTimeOffset now, CancellationToken ct = default)
        {
            SlugCall = (slug, now);
            return Task.FromResult(BySlug);
        }

        public IReadOnlyList<ListedJobAddress> Addresses { get; set; } = [];
        public DateTimeOffset? AddressesCall { get; private set; }

        public Task<IReadOnlyList<ListedJobAddress>> GetListedAddressesAsync(DateTimeOffset now, CancellationToken ct = default)
        {
            AddressesCall = now;
            return Task.FromResult(Addresses);
        }
    }

    private sealed class StubTownGeocoder : ITownGeocoder
    {
        public GeocodedTown? Answer { get; set; }
        public List<string> Asked { get; } = [];

        public Task<GeocodedTown?> GeocodeTownAsync(string text, CancellationToken ct = default)
        {
            Asked.Add(text);
            return Task.FromResult(Answer);
        }
    }

    private sealed class SteppableClock(DateTimeOffset now) : TimeProvider
    {
        private DateTimeOffset _now = now;

        public override DateTimeOffset GetUtcNow() => _now;

        public void Advance(TimeSpan by) => _now += by;
    }
}
