using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Steeple.Api.Contracts.Jobs;
using Steeple.Integration.Tests.Fixtures;
using SocketHost = Steeple.Integration.Tests.Proxies.NotificationStreamHttpTests.SocketHost;

namespace Steeple.Integration.Tests.Proxies;

/// <summary>
/// Posting against a real Postgres: what only the database can settle (one confirmation per
/// organization, one role per key, one row per town, the listed count in SQL) and the routes over
/// real HTTP. Every account, role and town a test makes is its own and is removed afterwards, so
/// the seed the read tests count is untouched.
///
/// Each call gets its own DbContext and service, one per request as the API does, so nothing is
/// answered from a warm change tracker.
/// </summary>
[Collection(PostgresCollection.Name)]
public sealed class JobPostingIntegrationTests(PostgresDatabaseFixture database) : IAsyncLifetime
{
    private readonly List<Guid> _accounts = [];
    private readonly List<string> _towns = [];
    private readonly RecordingAnalytics _analytics = new();

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        await using var db = CreateContext();
        await db.JobApplications.Where(application => _accounts.Contains(application.ApplicantUserId)).ExecuteDeleteAsync();
        await db.Users.Where(user => _accounts.Contains(user.Id)).ExecuteDeleteAsync();
        await db.JobPlaces.Where(place => _towns.Contains(place.Town)).ExecuteDeleteAsync();
    }

    [Fact]
    public async Task TwoPublishesUnderOneNameInAnyCapitals_ShareOneOrganization()
    {
        var owner = await NewAccountAsync();
        var name = UniqueName("Share Once Chapel");

        var first = await PublishAsync(owner, Role(name));
        var second = await PublishAsync(owner, Role(name.ToUpperInvariant()) with { Title = "Organist" });

        Assert.True(first.Value!.Created);
        Assert.True(second.Value!.Created);
        await using var db = CreateContext();
        var organization = await db.JobOrganizations.SingleAsync(o => o.OwnerUserId == owner);
        Assert.Equal(2, await db.Jobs.CountAsync(job => job.OrganizationId == organization.Id));
    }

    [Fact]
    public async Task TwoPublishesAtOnceForOneNewOrganization_BothStand_AndConfirmOnce()
    {
        var owner = await NewAccountAsync();
        var name = UniqueName("Raced Chapel");

        var results = await Task.WhenAll(
            PublishAsync(owner, Role(name)),
            PublishAsync(owner, Role(name) with { Title = "Organist" }));

        Assert.All(results, result => Assert.True(result.Value?.Created, result.Error?.Detail));
        await using var db = CreateContext();
        var organization = await db.JobOrganizations.SingleAsync(o => o.OwnerUserId == owner);
        Assert.Equal(2, await db.Jobs.CountAsync(job => job.OrganizationId == organization.Id));
    }

    [Fact]
    public async Task SameIdempotencyKey_AgainOrAtOnce_PublishesOneRoleAndAnswersItEachTime()
    {
        var owner = await NewAccountAsync();
        var name = UniqueName("Replay Chapel");
        var key = Guid.NewGuid();

        var atOnce = await Task.WhenAll(
            PublishAsync(owner, Role(name), key), PublishAsync(owner, Role(name), key), PublishAsync(owner, Role(name), key));
        var later = await PublishAsync(owner, Role(name) with { Title = "Another title" }, key);

        Assert.Single(atOnce, result => result.Value!.Created);
        Assert.False(later.Value!.Created);
        Assert.Single(atOnce.Append(later).Select(result => result.Value!.Resource.Id).Distinct());
        Assert.Equal("Youth Minister", later.Value.Resource.Title);
        await using var db = CreateContext();
        Assert.Equal(1, await db.Jobs.CountAsync(job => job.Organization!.OwnerUserId == owner));
        var spent = await db.IdempotencyRecords.SingleAsync(record => record.UserId == owner);
        Assert.Equal(("jobs.post", key, later.Value.Resource.Id), (spent.Scope, spent.Key, spent.ResourceId));
    }

    [Fact]
    public async Task AnotherAccount_SharesNeitherAnEmployerNameNorAnIdempotencyKey()
    {
        var ruth = await NewAccountAsync();
        var sam = await NewAccountAsync();
        var name = UniqueName("Shared Name Chapel");
        var key = Guid.NewGuid();
        await using (var ledger = CreateContext())
        {
            // The same key already spent by Sam on another kind of create, one the ledger's key order reads first.
            ledger.IdempotencyRecords.Add(new IdempotencyRecord
            {
                UserId = sam, Scope = "another.create", Key = key, ResourceId = Guid.NewGuid(),
                CreatedAtUtc = DateTimeOffset.UtcNow.AddMinutes(-5),
            });
            await ledger.SaveChangesAsync();
        }

        var ruths = await PublishAsync(ruth, Role(name), key);

        var sams = await PublishAsync(sam, Role(name), key);
        var samsAgain = await PublishAsync(sam, Role(name), key);

        Assert.True(sams.Value?.Created, sams.Error?.Detail);
        Assert.NotEqual(ruths.Value!.Resource.Id, sams.Value!.Resource.Id);
        Assert.Equal((false, sams.Value.Resource.Id), (samsAgain.Value!.Created, samsAgain.Value.Resource.Id));
        await using var db = CreateContext();
        Assert.Equal(
            new[] { ruth, sam }.Order(),
            (await db.JobOrganizations.Where(o => o.Name == name).Select(o => o.OwnerUserId).ToListAsync()).Order());
    }

    [Fact]
    public async Task TwoAccountsPublishingInOneNewTownAtOnce_StoreTheTownOnce_UnderTheGeocodersSpelling()
    {
        var ruth = await NewAccountAsync();
        var sam = await NewAccountAsync();
        var town = UniqueName("Newtown");
        _towns.Add(town);
        var geocoder = new FixedTownGeocoder(new GeocodedTown(town, "VA", new GeoPoint(38.88, -77.106)));
        SaveJobRequest InTown(string employer) =>
            Role(UniqueName(employer)) with { Place = new JobPlaceRequest(town.ToLowerInvariant(), "va") };

        var results = await Task.WhenAll(
            PublishAsync(ruth, InTown("Ruth's Chapel"), towns: geocoder),
            PublishAsync(sam, InTown("Sam's Chapel"), towns: geocoder));

        Assert.All(results, result => Assert.True(result.Value?.Created, result.Error?.Detail));
        await using var db = CreateContext();
        var place = await db.JobPlaces.SingleAsync(stored => stored.Town.ToLower() == town.ToLower());
        Assert.Equal((town, "VA", "dc-metro"), (place.Town, place.State, place.AreaKey));
        Assert.Equal(2, await db.Jobs.CountAsync(job => job.PlaceId == place.Id));
    }

    [Fact]
    public async Task TwentiethListedRoleIsTheLast_UntilOneIsClosed_AndReopeningItIsRefusedInTurn()
    {
        var owner = await NewAccountAsync();
        var name = UniqueName("Busy Chapel");
        var first = (await PublishAsync(owner, Role(name))).Value!.Resource;
        await using (var db = CreateContext())
        {
            var organization = await db.JobOrganizations.SingleAsync(o => o.OwnerUserId == owner);
            var now = DateTimeOffset.UtcNow;
            db.Jobs.AddRange(Enumerable.Range(0, 19).Select(i => StoredJob(organization, now, $"Listed {i}")));
            var closed = StoredJob(organization, now, "Closed");
            closed.Status = JobStatus.Closed;
            var expired = StoredJob(organization, now, "Expired");
            expired.ExpiresAtUtc = now.AddMinutes(-1);
            var takenDown = StoredJob(organization, now, "Taken down");
            takenDown.TakenDownAtUtc = now;
            db.Jobs.AddRange(closed, expired, takenDown);
            await db.SaveChangesAsync();
        }

        var overTheCap = await PublishAsync(owner, Role(name) with { Title = "Twenty-first" });
        var closedFirst = await WithServiceAsync(service => service.CloseAsync(owner, first.Id));
        var underTheCap = await PublishAsync(owner, Role(name) with { Title = "Twentieth again" });
        var reopened = await WithServiceAsync(service => service.ReopenAsync(owner, first.Id, null));

        Assert.Equal(JobPostingErrorCodes.TooManyRoles, overTheCap.Error?.Code);
        Assert.Equal("closed", closedFirst.Value!.Status);
        Assert.True(underTheCap.Value?.Created, underTheCap.Error?.Detail);
        Assert.Equal(JobPostingErrorCodes.TooManyRoles, reopened.Error?.Code);
    }

    [Fact]
    public async Task EditCloseAndReopen_ChangeWhatTheBoardAndTheOwnerRead()
    {
        var owner = await NewAccountAsync();
        var applicant = await NewAccountAsync();
        var role = (await PublishAsync(owner, Role(UniqueName("Edited Chapel")))).Value!.Resource;
        await using (var db = CreateContext())
        {
            db.JobApplications.Add(new JobApplication
            {
                Id = Guid.NewGuid(), JobId = role.Id, ApplicantUserId = applicant, ApplicantName = "An Applicant",
                ApplicantEmail = "applicant@example.com", Note = "A note.", ResumeKey = $"resumes/{Guid.NewGuid():N}/file",
                ResumeFileName = "resume.pdf", ResumeContentType = "application/pdf", ResumeSizeBytes = 100,
                CreatedAtUtc = DateTimeOffset.UtcNow,
            });
            await db.SaveChangesAsync();
        }

        var edited = await WithServiceAsync(service => service.EditAsync(owner, role.Id, Json("""
            { "title": "Director of Youth Ministry", "place": { "town": "ROCKVILLE", "state": "MD" },
              "pay": { "min": 52000, "period": "year" }, "extra": { "relocation": "Help is available." } }
            """)));

        Assert.Null(edited.Error);
        var board = await ListedAsync(role.Slug);
        Assert.NotNull(board);
        Assert.Equal(("Director of Youth Ministry", "Rockville", (decimal?)52000m), (board.Title, board.Place!.Town, board.PayMin));
        Assert.Equal("""{"relocation": "Help is available."}""", board.Extra);
        Assert.Equal(role.Slug, edited.Value!.Slug);

        var closed = await WithServiceAsync(service => service.CloseAsync(owner, role.Id));
        Assert.Equal("closed", closed.Value!.Status);
        Assert.Null(await ListedAsync(role.Slug));

        var mine = await WithServiceAsync(service => service.GetMineAsync(owner));
        var row = Assert.Single(mine.Items);
        Assert.Equal((role.Id, "closed", 1), (row.Id, row.Status, row.ApplicationCount));
        Assert.Single(mine.Organizations);
        Assert.Empty((await WithServiceAsync(service => service.GetMineAsync(applicant))).Items);

        var reopened = await WithServiceAsync(service => service.ReopenAsync(owner, role.Id, null));
        Assert.Equal(("open", null), (reopened.Value!.Status, reopened.Value.ClosedAtUtc));
        Assert.NotNull(await ListedAsync(role.Slug));
        Assert.Equal(JobPostingErrorCodes.NotFound,
            (await WithServiceAsync(service => service.CloseAsync(applicant, role.Id))).Error?.Code);
    }

    [Fact]
    public async Task Http_ALostPublishThenACorrectedName_EndsWithOneRoleUnderTheCorrectedName()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var owner = await NewAccountAsync();
        var token = host.Token(userId: owner);
        var suffix = Guid.NewGuid().ToString("N")[..10];
        using var created = await host.Send(HttpMethod.Post, "/api/v1/jobs", token, Role($"Grcae Chapel {suffix}"), Guid.NewGuid());
        using var role = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var id = role.RootElement.GetProperty("id").GetGuid();
        var slug = role.RootElement.GetProperty("slug").GetString();

        using var corrected = await host.Send(HttpMethod.Patch, $"/api/v1/jobs/{id}", token, new
        {
            organization = new { name = $"Grace Chapel {suffix}", kind = "church", tradition = "PCA" },
        });

        Assert.Equal(HttpStatusCode.OK, corrected.StatusCode);
        using var after = JsonDocument.Parse(await corrected.Content.ReadAsStringAsync());
        Assert.Equal($"Grace Chapel {suffix}", after.RootElement.GetProperty("employer").GetProperty("name").GetString());
        Assert.Equal(slug, after.RootElement.GetProperty("slug").GetString());
        using var mine = await host.Send(HttpMethod.Get, "/api/v1/me/jobs", token);
        using var listed = JsonDocument.Parse(await mine.Content.ReadAsStringAsync());
        var item = Assert.Single(listed.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(("open", $"Grace Chapel {suffix}"),
            (item.GetProperty("status").GetString(), item.GetProperty("employer").GetProperty("name").GetString()));
        var organization = Assert.Single(listed.RootElement.GetProperty("organizations").EnumerateArray());
        Assert.Equal($"Grace Chapel {suffix}", organization.GetProperty("name").GetString());
        Assert.Equal(
            ["name", "kind", "tradition", "website", "about"], organization.EnumerateObject().Select(property => property.Name));
        using var page = await host.Send(HttpMethod.Get, $"/api/v1/jobs/{slug}");
        Assert.Contains($"\"name\":\"Grace Chapel {suffix}\"", await page.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Edit_ToANameTheOwnerAlreadyPostsUnder_MovesTheRole_AndRemovesTheEmptiedOrganization_OnlyForThatOwner()
    {
        var owner = await NewAccountAsync();
        var stranger = await NewAccountAsync();
        var grace = UniqueName("Grace Chapel");
        var misspelt = UniqueName("Grcae Chapel");
        await PublishAsync(owner, Role(grace));
        await PublishAsync(stranger, Role(misspelt));
        var lost = (await PublishAsync(owner, Role(misspelt) with { Title = "Organist" })).Value!.Resource;

        var moved = await WithServiceAsync(service => service.EditAsync(owner, lost.Id, Json($$"""
            { "organization": { "name": "{{grace.ToUpperInvariant()}}", "kind": "church" } }
            """)));

        Assert.Null(moved.Error);
        await using var db = CreateContext();
        var owned = await db.JobOrganizations.Where(o => o.OwnerUserId == owner).ToListAsync();
        var kept = Assert.Single(owned);
        Assert.Equal(grace.ToUpperInvariant(), kept.Name);
        Assert.Equal(2, await db.Jobs.CountAsync(job => job.OrganizationId == kept.Id));
        var theirs = await db.JobOrganizations.SingleAsync(o => o.OwnerUserId == stranger);
        Assert.Equal(misspelt, theirs.Name);
        Assert.Equal(1, await db.Jobs.CountAsync(job => job.OrganizationId == theirs.Id));
    }

    [Fact]
    public async Task HoursAWeek_AreStoredForAPartTimeRole_ReadBack_AndHeldToOneToEightyByTheSchema()
    {
        var owner = await NewAccountAsync();
        var role = (await PublishAsync(owner, Role(UniqueName("Hours Chapel")) with { Employment = "partTime", HoursPerWeek = 20 }))
            .Value!.Resource;

        Assert.Equal(20, role.HoursPerWeek);
        Assert.Equal((short?)20, (await ListedAsync(role.Slug))!.HoursPerWeek);
        var fullTime = await WithServiceAsync(service => service.EditAsync(owner, role.Id, Json("""{ "employment": "fullTime" }""")));
        Assert.Null(fullTime.Value!.HoursPerWeek);
        await using var db = CreateContext();
        var refused = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlInterpolatedAsync(
            $"""UPDATE jobs SET "HoursPerWeek" = 81 WHERE "Id" = {role.Id}"""));
        Assert.Equal("CK_jobs_HoursPerWeek", refused.ConstraintName);
    }

    [Fact]
    public async Task Http_PostingNeedsAnAccountThatHasAcceptedTheCurrentAgreements()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var stranger = host.Token(userId: await NewAccountAsync(agreed: false));
        var anyRole = Guid.NewGuid();

        foreach (var (method, path) in new[]
        {
            (HttpMethod.Post, "/api/v1/jobs"), (HttpMethod.Patch, $"/api/v1/jobs/{anyRole}"),
            (HttpMethod.Post, $"/api/v1/jobs/{anyRole}/close"), (HttpMethod.Post, $"/api/v1/jobs/{anyRole}/reopen"),
            (HttpMethod.Get, "/api/v1/me/jobs"),
        })
        {
            using var signedOut = await host.Send(method, path, body: method == HttpMethod.Get ? null : new { });
            Assert.Equal(HttpStatusCode.Unauthorized, signedOut.StatusCode);
        }

        using var notAgreed = await host.Send(HttpMethod.Post, "/api/v1/jobs", stranger, Role(UniqueName("Stranger Chapel")));
        Assert.Equal(HttpStatusCode.Forbidden, notAgreed.StatusCode);
        Assert.Contains("agreements_required", await notAgreed.Content.ReadAsStringAsync());
        using var mine = await host.Send(HttpMethod.Get, "/api/v1/me/jobs", stranger);
        Assert.Equal(HttpStatusCode.OK, mine.StatusCode);
        Assert.Equal("""{"items":[],"organizations":[]}""", await mine.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Http_PublishEditCloseReopen_AnswerTheOwner_And404AnyoneElse()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var owner = host.Token(userId: await NewAccountAsync());
        var other = host.Token(userId: await NewAccountAsync());
        var key = Guid.NewGuid();
        var body = Role(UniqueName("Wire Chapel"));

        using var created = await host.Send(HttpMethod.Post, "/api/v1/jobs", owner, body, key);
        using var replayed = await host.Send(HttpMethod.Post, "/api/v1/jobs", owner, body, key);

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal(HttpStatusCode.OK, replayed.StatusCode);
        using var role = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var id = role.RootElement.GetProperty("id").GetGuid();
        var slug = role.RootElement.GetProperty("slug").GetString();
        Assert.EndsWith($"/api/v1/jobs/{slug}", created.Headers.Location!.ToString());
        using (var again = JsonDocument.Parse(await replayed.Content.ReadAsStringAsync()))
        {
            Assert.Equal(id, again.RootElement.GetProperty("id").GetGuid());
        }

        using (var onTheBoard = await host.Send(HttpMethod.Get, $"/api/v1/jobs/{slug}"))
        {
            Assert.Equal(HttpStatusCode.OK, onTheBoard.StatusCode);
            Assert.DoesNotContain(id.ToString(), await onTheBoard.Content.ReadAsStringAsync());
        }

        foreach (var (method, path) in new[]
        {
            (HttpMethod.Patch, $"/api/v1/jobs/{id}"), (HttpMethod.Post, $"/api/v1/jobs/{id}/close"),
            (HttpMethod.Post, $"/api/v1/jobs/{id}/reopen"),
        })
        {
            using var notTheirs = await host.Send(method, path, other, new { title = "Taken over" });
            Assert.Equal(HttpStatusCode.NotFound, notTheirs.StatusCode);
            Assert.Contains("not_found", await notTheirs.Content.ReadAsStringAsync());
        }

        using (var edited = await host.Send(HttpMethod.Patch, $"/api/v1/jobs/{id}", owner, new { title = "Youth Pastor", hoursNote = (string?)null }))
        {
            Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
            using var after = JsonDocument.Parse(await edited.Content.ReadAsStringAsync());
            Assert.Equal("Youth Pastor", after.RootElement.GetProperty("title").GetString());
            Assert.Equal(JsonValueKind.Null, after.RootElement.GetProperty("hoursNote").ValueKind);
            Assert.Equal("Lead the youth ministry.", after.RootElement.GetProperty("summary").GetString());
            Assert.Equal(slug, after.RootElement.GetProperty("slug").GetString());
        }

        using (var closed = await host.Send(HttpMethod.Post, $"/api/v1/jobs/{id}/close", owner))
        {
            Assert.Equal(HttpStatusCode.OK, closed.StatusCode);
            Assert.Contains("\"status\":\"closed\"", await closed.Content.ReadAsStringAsync());
        }

        using (var gone = await host.Send(HttpMethod.Get, $"/api/v1/jobs/{slug}"))
        {
            Assert.Equal(HttpStatusCode.NotFound, gone.StatusCode);
        }

        using (var reopened = await host.Send(HttpMethod.Post, $"/api/v1/jobs/{id}/reopen", owner))
        {
            Assert.Equal(HttpStatusCode.OK, reopened.StatusCode);
            Assert.Contains("\"status\":\"open\"", await reopened.Content.ReadAsStringAsync());
        }

        using (var dated = await host.Send(HttpMethod.Post, $"/api/v1/jobs/{id}/reopen", owner, new { closingDate = "2020-01-01", noClosingDate = false }))
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, dated.StatusCode);
        }

        using var mine = await host.Send(HttpMethod.Get, "/api/v1/me/jobs", owner);
        using var list = JsonDocument.Parse(await mine.Content.ReadAsStringAsync());
        Assert.Equal(id, Assert.Single(list.RootElement.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        using var others = await host.Send(HttpMethod.Get, "/api/v1/me/jobs", other);
        Assert.DoesNotContain(id.ToString(), await others.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Http_ARoleWithAStreetAddress_CarriesItAndItsOwnPoint_AndItsTownKeepsItsCentre()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var owner = host.Token(userId: await NewAccountAsync());
        var name = UniqueName("Addressed Chapel");
        var address = new JobPlaceRequest("Arlington", "VA", "2100 Clarendon Blvd", "22201", 38.8904, -77.0855);

        using var created = await host.Send(HttpMethod.Post, "/api/v1/jobs", owner, Role(name) with { Place = address });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        using var made = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var slug = made.RootElement.GetProperty("slug").GetString();
        var id = made.RootElement.GetProperty("id").GetGuid();

        const string expected =
            """{"town":"Arlington","state":"VA","lat":38.8904,"lng":-77.0855,"areaKey":"dc-metro","addressLine":"2100 Clarendon Blvd","postcode":"22201","townLat":38.88,"townLng":-77.106}""";
        Assert.Equal(expected, made.RootElement.GetProperty("place").GetRawText());
        using (var read = await host.Send(HttpMethod.Get, $"/api/v1/jobs/{slug}"))
        {
            using var role = JsonDocument.Parse(await read.Content.ReadAsStringAsync());
            Assert.Equal(expected, role.RootElement.GetProperty("place").GetRawText());
        }

        using (var board = await host.Send(HttpMethod.Get, "/api/v1/jobs"))
        {
            using var rows = JsonDocument.Parse(await board.Content.ReadAsStringAsync());
            var row = rows.RootElement.GetProperty("items").EnumerateArray().Single(item => item.GetProperty("slug").GetString() == slug);
            Assert.Equal(expected, row.GetProperty("place").GetRawText());
        }

        using (var page = await host.Send(HttpMethod.Get, $"/role/{slug}"))
        {
            var html = await page.Content.ReadAsStringAsync();
            Assert.Contains("<dt>Location</dt><dd><span class=\"js-fact__value\">2100 Clarendon Blvd, Arlington,&#xA0;VA&#xA0;22201</span>", html);
            Assert.Contains("\"streetAddress\":\"2100 Clarendon Blvd\"", html);
            Assert.Contains("\"postalCode\":\"22201\"", html);
        }

        using var toTown = await host.Send(HttpMethod.Patch, $"/api/v1/jobs/{id}", owner, new { place = new { town = "Arlington", state = "VA" } });
        Assert.Equal(HttpStatusCode.OK, toTown.StatusCode);
        using var town = JsonDocument.Parse(await toTown.Content.ReadAsStringAsync());
        Assert.Equal(
            """{"town":"Arlington","state":"VA","lat":38.88,"lng":-77.106,"areaKey":"dc-metro","addressLine":null,"postcode":null,"townLat":38.88,"townLng":-77.106}""",
            town.RootElement.GetProperty("place").GetRawText());
        await using var db = CreateContext();
        var stored = await db.Jobs.SingleAsync(job => job.Id == id);
        Assert.Equal((null, null, null, null), (stored.AddressLine, stored.Postcode, stored.Latitude, stored.Longitude));
    }

    [Fact]
    public async Task Http_AnAddressOutsideItsTown_OrWithNoPoint_IsRefusedOnPlace_AndNothingIsStored()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var owner = host.Token(userId: await NewAccountAsync());
        var name = UniqueName("Misplaced Chapel");

        using var far = await host.Send(HttpMethod.Post, "/api/v1/jobs", owner,
            Role(name) with { Place = new JobPlaceRequest("Arlington", "VA", "900 E Broad St", "23219", 37.5413, -77.4332) });
        using var pointless = await host.Send(HttpMethod.Post, "/api/v1/jobs", owner,
            Role(name) with { Place = new JobPlaceRequest("Arlington", "VA", "2100 Clarendon Blvd", "22201") });

        foreach (var refused in new[] { far, pointless })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, refused.StatusCode);
            using var problem = JsonDocument.Parse(await refused.Content.ReadAsStringAsync());
            Assert.Equal("place_not_found", problem.RootElement.GetProperty("code").GetString());
            Assert.Equal("Couldn’t find that location. Choose one from the list.", problem.RootElement.GetProperty("detail").GetString());
            Assert.Equal(
                "Couldn’t find that location. Choose one from the list.",
                problem.RootElement.GetProperty("errors").GetProperty("place")[0].GetString());
        }

        await using var db = CreateContext();
        Assert.False(await db.JobOrganizations.AnyAsync(organization => organization.Name == name));
    }

    [Fact]
    public async Task Http_PlaceSuggestions_NeedAnAccount_AnswerRowsWithATownAndState_AndNothingForShortText()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var owner = host.Token(userId: await NewAccountAsync());

        using var anonymous = await host.Send(HttpMethod.Get, "/api/v1/jobs/place-suggestions?q=leesburg");
        using var shortText = await host.Send(HttpMethod.Get, "/api/v1/jobs/place-suggestions?q=le", owner);
        using var missing = await host.Send(HttpMethod.Get, "/api/v1/jobs/place-suggestions", owner);
        using var found = await host.Send(HttpMethod.Get, "/api/v1/jobs/place-suggestions?q=%20Leesburg%20%20va", owner);

        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        Assert.Equal("[]", await shortText.Content.ReadAsStringAsync());
        Assert.Equal("[]", await missing.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.OK, found.StatusCode);
        Assert.Equal(
            """[{"label":"25 W Market St, Leesburg, VA 20176","addressLine":"25 W Market St","town":"Leesburg","state":"VA","postcode":"20176","lat":39.1154,"lng":-77.5653},"""
            + """{"label":"750 Miller Dr SE, Leesburg, VA 20175","addressLine":"750 Miller Dr SE","town":"Leesburg","state":"VA","postcode":"20175","lat":39.0903,"lng":-77.5385},"""
            + """{"label":"Leesburg, VA","addressLine":null,"town":"Leesburg","state":"VA","postcode":null,"lat":39.1157,"lng":-77.5636}]""",
            await found.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Http_SixtyFirstPlaceSuggestionInAMinuteFromOneAccount_IsRateLimited_AndItsOtherReadsAreNot()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var typing = host.Token(userId: await NewAccountAsync());
        for (var i = 0; i < 60; i++)
        {
            using var allowed = await host.Send(HttpMethod.Get, "/api/v1/jobs/place-suggestions?q=rockville", typing);
            Assert.Equal(HttpStatusCode.OK, allowed.StatusCode);
        }

        using var limited = await host.Send(HttpMethod.Get, "/api/v1/jobs/place-suggestions?q=rockville", typing);
        using var mine = await host.Send(HttpMethod.Get, "/api/v1/me/jobs", typing);

        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.Contains("rate_limited", await limited.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.OK, mine.StatusCode);
    }

    [Fact]
    public async Task Http_RefusalsAreProblemDetailsWithACode_AndFieldErrorsByName()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var owner = host.Token(userId: await NewAccountAsync());
        var name = UniqueName("Refused Chapel");

        using var invalid = await host.Send(HttpMethod.Post, "/api/v1/jobs", owner,
            Role(name) with { Title = "", Pay = new JobPayRequest(null, null, null, "Competitive") });

        Assert.Equal(HttpStatusCode.UnprocessableEntity, invalid.StatusCode);
        Assert.Equal("application/problem+json", invalid.Content.Headers.ContentType?.MediaType);
        using var problem = JsonDocument.Parse(await invalid.Content.ReadAsStringAsync());
        Assert.Equal("validation_failed", problem.RootElement.GetProperty("code").GetString());
        Assert.Equal(422, problem.RootElement.GetProperty("status").GetInt32());
        var errors = problem.RootElement.GetProperty("errors");
        Assert.Equal(["pay", "title"], errors.EnumerateObject().Select(property => property.Name).Order());
        Assert.Equal("Give the role a title.", errors.GetProperty("title")[0].GetString());

        await using var db = CreateContext();
        Assert.False(await db.JobOrganizations.AnyAsync(organization => organization.Name == name));
    }

    [Fact]
    public async Task Http_EleventhPostingWriteInAMinuteFromOneAccount_IsRateLimited_AndAnotherAccountIsNot()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);
        var busy = host.Token(userId: await NewAccountAsync());
        var quiet = host.Token(userId: await NewAccountAsync());
        var nothing = $"/api/v1/jobs/{Guid.NewGuid()}/close";
        for (var i = 0; i < 10; i++)
        {
            using var allowed = await host.Send(HttpMethod.Post, nothing, busy);
            Assert.Equal(HttpStatusCode.NotFound, allowed.StatusCode);
        }

        using var limited = await host.Send(HttpMethod.Post, nothing, busy);
        using var other = await host.Send(HttpMethod.Post, nothing, quiet);

        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.Contains("rate_limited", await limited.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.NotFound, other.StatusCode);
    }

    private static SaveJobRequest Role(string employer) =>
        new(
            Title: "Youth Minister",
            Organization: new JobOrganizationRequest(employer, "church", "PCA", null, null),
            RoleType: "youth",
            Employment: "fullTime",
            HoursNote: "Sundays and Wednesday evenings.",
            HoursPerWeek: null,
            IsRemote: false,
            // A seed town, so no test leaves a town behind or needs the geocoder.
            Place: new JobPlaceRequest("Arlington", "VA"),
            Pay: null,
            Housing: null,
            ClosingDate: null,
            NoClosingDate: false,
            Summary: "Lead the youth ministry.",
            SourceUrl: null,
            Extra: null,
            TurnstileToken: "token");

    private static Job StoredJob(JobOrganization organization, DateTimeOffset now, string title)
    {
        var id = Guid.NewGuid();
        return new Job
        {
            Id = id, OrganizationId = organization.Id, Slug = JobSlug.For(title, organization.Name, id), Title = title,
            RoleType = JobRoleType.Other, Employment = JobEmployment.PartTime, IsRemote = true, Summary = "A role.",
            Status = JobStatus.Open, PublishedAtUtc = now, ExpiresAtUtc = now + JobListingRule.OpenFor,
            CreatedAtUtc = now, UpdatedAtUtc = now,
        };
    }

    private static string UniqueName(string name) => $"{name} {Guid.NewGuid():N}"[..(name.Length + 9)];

    private static JsonElement Json(string text) => JsonDocument.Parse(text).RootElement.Clone();

    private Task<JobPostingResult<CreateOutcome<MyJobDto>>> PublishAsync(
        Guid owner, SaveJobRequest role, Guid? key = null, ITownGeocoder? towns = null) =>
        WithServiceAsync(service => service.PublishAsync(owner, role, key, remoteIp: null), towns);

    private async Task<T> WithServiceAsync<T>(Func<JobPostingService, Task<T>> act, ITownGeocoder? towns = null)
    {
        await using var db = CreateContext();
        var service = new JobPostingService(
            new EfJobPostingRepository(db),
            towns ?? new FixedTownGeocoder(null),
            new PassingTurnstile(),
            new SilentEmail(),
            _analytics,
            new EfServiceTransaction(db, NullLogger<EfServiceTransaction>.Instance),
            TimeProvider.System,
            Options.Create(new JobsOptions()),
            Options.Create(new EmailOptions()),
            NullLogger<JobPostingService>.Instance);
        return await act(service);
    }

    private async Task<Job?> ListedAsync(string slug)
    {
        await using var db = CreateContext();
        return await new EfJobRepository(db).FindListedBySlugAsync(slug, DateTimeOffset.UtcNow);
    }

    private async Task<Guid> NewAccountAsync(bool agreed = true)
    {
        var account = new User
        {
            Id = Guid.NewGuid(), DisplayName = "Posting Test", Email = $"{Guid.NewGuid():N}@example.com",
            CreatedAtUtc = DateTimeOffset.UtcNow,
        };
        await using var db = CreateContext();
        db.Users.Add(account);
        if (agreed)
        {
            db.UserAgreements.AddRange(new[] { AgreementDocType.Tos, AgreementDocType.Privacy }.Select(document =>
                new UserAgreement
                {
                    Id = Guid.NewGuid(), UserId = account.Id, DocType = document, Version = CurrentAgreements.Version,
                    AcceptedAtUtc = DateTimeOffset.UtcNow,
                }));
        }

        await db.SaveChangesAsync();
        _accounts.Add(account.Id);
        return account.Id;
    }

    private SteepleDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<SteepleDbContext>().UseNpgsql(database.ConnectionString).Options);

    private sealed class FixedTownGeocoder(GeocodedTown? answer) : ITownGeocoder
    {
        public Task<GeocodedTown?> GeocodeTownAsync(string text, CancellationToken ct = default) => Task.FromResult(answer);
    }

    private sealed class PassingTurnstile : ITurnstileVerifier
    {
        public Task<bool> VerifyAsync(string? token, string? remoteIp, CancellationToken ct = default) => Task.FromResult(true);
    }

    private sealed class SilentEmail : IEmailGateway
    {
        public Task SendAsync(string toEmail, EmailContent content, CancellationToken ct = default) => Task.CompletedTask;
    }

    private sealed class RecordingAnalytics : IAnalyticsSink
    {
        private readonly List<string> _names = [];

        public IReadOnlyList<string> Names
        {
            get
            {
                lock (_names)
                {
                    return [.. _names];
                }
            }
        }

        public Task TrackAsync(string eventType, object? payload = null, string? sessionId = null, CancellationToken ct = default)
        {
            lock (_names)
            {
                _names.Add(eventType);
            }

            return Task.CompletedTask;
        }
    }
}
