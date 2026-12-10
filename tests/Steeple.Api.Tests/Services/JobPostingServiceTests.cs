using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Steeple.Api.Tests.Services;

public class JobPostingServiceTests
{
    // 10:00 in New York on 21 November 2026.
    private static readonly DateTimeOffset Now = new(2026, 11, 21, 15, 0, 0, TimeSpan.Zero);
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
    private static readonly Guid Ruth = Guid.Parse("11111111-1111-4111-8111-111111111111");
    private static readonly Guid Sam = Guid.Parse("22222222-2222-4222-8222-222222222222");

    [Fact]
    public async Task Publish_StoresTheRoleListedAtOnce_WithItsOrganizationConfirmedAndItsTownPlaced()
    {
        var scenario = new Scenario();
        scenario.Towns.Answer = new GeocodedTown("Leesburg", "VA", new GeoPoint(39.1157, -77.5636));

        var result = await scenario.PublishAsync(Role() with { Place = new JobPlaceRequest("leesburg", "VA") });

        Assert.Null(result.Error);
        Assert.True(result.Value!.Created);
        var job = Assert.Single(scenario.Jobs.Jobs);
        Assert.Equal(JobStatus.Open, job.Status);
        Assert.True(JobListingRule.IsListed(job, Now));
        Assert.Equal((Now, Now, Now + JobListingRule.OpenFor), (job.PublishedAtUtc, job.CreatedAtUtc, job.ExpiresAtUtc));
        Assert.Equal($"youth-minister-round-chapel-{job.Id:N}"[..34], job.Slug);
        var organization = Assert.Single(scenario.Jobs.Organizations);
        Assert.Equal((Ruth, "Round Chapel", JobEmployerKind.Church), (organization.OwnerUserId, organization.Name, organization.Kind));
        Assert.Equal((JobStatement.CurrentVersion, Now, Ruth),
            (organization.StatementVersion, organization.AffirmedAtUtc, organization.AffirmedByUserId));
        var place = Assert.Single(scenario.Jobs.Places);
        Assert.Equal(("Leesburg", "VA", 39.1157, -77.5636, "dc-metro"),
            (place.Town, place.State, place.Latitude, place.Longitude, place.AreaKey));
        Assert.Equal(place.Id, job.PlaceId);
        Assert.Equal(["leesburg, VA"], scenario.Towns.Asked);
        Assert.Equal(1, scenario.Jobs.Locks);
    }

    [Fact]
    public async Task Publish_AnswersTheOwnersViewOfTheRole_InTheFrozenWireShape()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());

        var role = (await scenario.PublishAsync(Role() with
        {
            Pay = new JobPayRequest(52000m, 60000m, "year", null),
            ClosingDate = new DateOnly(2026, 12, 14),
            SourceUrl = "https://www.example.org/jobs/youth",
            Extra = new Dictionary<string, string> { ["relocation"] = "Help is available." },
        })).Value!.Resource;

        var json = JsonSerializer.SerializeToElement(role, Web);
        Assert.Equal(
            ["id", "slug", "status", "applicationCount", "title", "employer", "roleType", "employment", "hoursNote", "hoursPerWeek",
                "place", "isRemote", "pay", "housing", "statementOfFaith", "closingDate", "noClosingDate",
                "publishedAtUtc", "summary", "extra",
                "sourceUrl", "expiresAtUtc", "closedAtUtc", "updatedAtUtc"],
            json.EnumerateObject().Select(property => property.Name));
        Assert.Equal(scenario.Jobs.Jobs[0].Id, role.Id);
        Assert.Equal(("open", 0), (role.Status, role.ApplicationCount));
        Assert.Equal(new JobEmployerDetailDto("Round Chapel", "church", "PCA", "https://www.example.org", "A chapel."), role.Employer);
        Assert.Equal(new JobPlaceDto("Leesburg", "VA", 39.1157, -77.5636, "dc-metro"), role.Place);
        Assert.Equal(new JobPayDto(52000m, 60000m, "year", null), role.Pay);
        Assert.Equal("https://www.example.org/jobs/youth", role.SourceUrl);
        Assert.Equal("Help is available.", role.Extra["relocation"]);
        // The end of 14 December in New York.
        Assert.Equal(new DateTimeOffset(2026, 12, 15, 5, 0, 0, TimeSpan.Zero), role.ExpiresAtUtc);
        Assert.Null(role.ClosedAtUtc);
    }

    [Fact]
    public async Task Publish_MissingField_Is422ValidationFailedNamingIt_AndStoresNothing()
    {
        var scenario = new Scenario();

        var result = await scenario.PublishAsync(Role() with { Title = " ", Summary = null });

        Assert.Equal(JobPostingErrorCodes.ValidationFailed, result.Error!.Code);
        var errors = Assert.IsAssignableFrom<IReadOnlyDictionary<string, string[]>>(result.Error.Extensions!["errors"]);
        Assert.Equal(["summary", "title"], errors.Keys.Order());
        Assert.Equal(["Give the role a title."], errors["title"]);
        scenario.AssertNothingHappened();
    }

    [Fact]
    public async Task Publish_PayInWordsAlone_Is422ValidationFailedOnPay()
    {
        var scenario = new Scenario();

        var result = await scenario.PublishAsync(Role() with { Pay = new JobPayRequest(null, null, null, "Competitive") });

        Assert.Equal(JobPostingErrorCodes.ValidationFailed, result.Error!.Code);
        Assert.Equal(["pay"], Assert.IsAssignableFrom<IReadOnlyDictionary<string, string[]>>(result.Error.Extensions!["errors"]).Keys);
        scenario.AssertNothingHappened();
    }

    [Fact]
    public async Task Publish_RemoteRoleWithNoTown_HasNoPlace_AndNeverAsksTheGeocoder()
    {
        var scenario = new Scenario();

        var result = await scenario.PublishAsync(Role() with { IsRemote = true, Place = null });

        Assert.Null(result.Error);
        Assert.Null(scenario.Jobs.Jobs[0].PlaceId);
        Assert.Null(result.Value!.Resource.Place);
        Assert.True(result.Value.Resource.IsRemote);
        Assert.Empty(scenario.Towns.Asked);
    }

    [Fact]
    public async Task Publish_TownAlreadyStored_IsReusedWhateverItsCapitals_WithoutTheGeocoder()
    {
        var scenario = new Scenario();
        var leesburg = Leesburg();
        scenario.Jobs.Places.Add(leesburg);

        await scenario.PublishAsync(Role() with { Place = new JobPlaceRequest("LEESBURG", "va") });

        Assert.Equal(leesburg.Id, scenario.Jobs.Jobs[0].PlaceId);
        Assert.Single(scenario.Jobs.Places);
        Assert.Empty(scenario.Towns.Asked);
    }

    [Fact]
    public async Task Publish_TypingSlipTheGeocoderCorrects_ReusesTheStoredTownOfTheCorrectedName()
    {
        var scenario = new Scenario();
        var leesburg = Leesburg();
        scenario.Jobs.Places.Add(leesburg);
        scenario.Towns.Answer = new GeocodedTown("Leesburg", "VA", new GeoPoint(39.1, -77.5));

        await scenario.PublishAsync(Role() with { Place = new JobPlaceRequest("Leesburgh", "VA") });

        Assert.Equal(leesburg.Id, scenario.Jobs.Jobs[0].PlaceId);
        Assert.Single(scenario.Jobs.Places);
    }

    [Fact]
    public async Task Publish_TownOutsideTheRegion_IsStoredWithNoArea()
    {
        var scenario = new Scenario();
        scenario.Towns.Answer = new GeocodedTown("Raleigh", "NC", new GeoPoint(35.78, -78.639));

        await scenario.PublishAsync(Role() with { Place = new JobPlaceRequest("Raleigh", "NC") });

        Assert.Null(Assert.Single(scenario.Jobs.Places).AreaKey);
    }

    [Fact]
    public async Task Publish_TownTheGeocoderCannotFind_Is422PlaceNotFound_AndStoresNothing()
    {
        var scenario = new Scenario();

        var result = await scenario.PublishAsync(Role() with { Place = new JobPlaceRequest("Atlantis", "VA") });

        Assert.Equal(JobPostingErrorCodes.PlaceNotFound, result.Error!.Code);
        Assert.Equal("Couldn’t find that town. Check the spelling and state.", result.Error.Detail);
        Assert.Equal(["place.town"], Assert.IsAssignableFrom<IReadOnlyDictionary<string, string[]>>(result.Error.Extensions!["errors"]).Keys);
        scenario.AssertNothingHappened();
    }

    [Fact]
    public async Task Publish_GuessThatNamesAnotherTownInTheState_Is422PlaceNotFound()
    {
        var scenario = new Scenario();
        scenario.Towns.Answer = new GeocodedTown("Richmond", "VA", new GeoPoint(37.541, -77.436));

        var result = await scenario.PublishAsync(Role() with { Place = new JobPlaceRequest("Qwxyzton", "VA") });

        Assert.Equal(JobPostingErrorCodes.PlaceNotFound, result.Error!.Code);
        scenario.AssertNothingHappened();
    }

    [Fact]
    public async Task Publish_TownFoundOnlyInAnotherState_Is422PlaceNotFound()
    {
        var scenario = new Scenario();
        scenario.Towns.Answer = new GeocodedTown("Springfield", "IL", new GeoPoint(39.78, -89.65));

        var result = await scenario.PublishAsync(Role() with { Place = new JobPlaceRequest("Springfield", "VA") });

        Assert.Equal(JobPostingErrorCodes.PlaceNotFound, result.Error!.Code);
        scenario.AssertNothingHappened();
    }

    [Fact]
    public async Task Publish_NewOrganizationWithoutTheStatement_Is422AffirmationRequired_AndStoresNothing()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());

        var result = await scenario.PublishAsync(Role() with { StatementVersion = null });

        Assert.Equal(
            (JobPostingErrorCodes.AffirmationRequired, "Confirm the statement of faith to continue."),
            (result.Error!.Code, result.Error.Detail));
        Assert.Equal(JobStatement.CurrentVersion, result.Error.Extensions!["statementVersion"]);
        scenario.AssertNothingHappened();
    }

    [Fact]
    public async Task Publish_AnotherStatementVersion_Is400InvalidStatement_AndStoresNothing()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());

        var result = await scenario.PublishAsync(Role() with { StatementVersion = "2025-01-01" });

        Assert.Equal(
            (JobPostingErrorCodes.InvalidStatement, "The statement of faith has changed. Reload the page and read it again."),
            (result.Error!.Code, result.Error.Detail));
        Assert.Equal(JobStatement.CurrentVersion, result.Error.Extensions!["statementVersion"]);
        scenario.AssertNothingHappened();
    }

    [Fact]
    public async Task Publish_SecondRoleForTheOrganization_NeedsNoStatement_AndConfirmsNothingAgain()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());
        await scenario.PublishAsync(Role());
        scenario.Clock.Advance(TimeSpan.FromHours(2));

        var second = await scenario.PublishAsync(Role() with
        {
            Title = "Organist",
            Organization = new JobOrganizationRequest("ROUND chapel", "church", null, null, "A chapel of ninety."),
            StatementVersion = null,
        });

        Assert.Null(second.Error);
        var organization = Assert.Single(scenario.Jobs.Organizations);
        Assert.Equal(Now, organization.AffirmedAtUtc);
        Assert.Equal(("ROUND chapel", null, "A chapel of ninety."), (organization.Name, organization.Tradition, organization.About));
        Assert.Equal(2, scenario.Jobs.Jobs.Count);
        Assert.All(scenario.Jobs.Jobs, job => Assert.Equal(organization.Id, job.OrganizationId));
        Assert.Single(scenario.Analytics.Events, e => e.Name == "organization_affirmed");
        Assert.Equal(2, scenario.Analytics.Events.Count(e => e.Name == "job_posted"));
    }

    [Fact]
    public async Task Publish_SamePersonUnderAnotherEmployerName_IsANewOrganization_AndNeedsTheStatementAgain()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());
        await scenario.PublishAsync(Role());
        var otherName = Role() with { Organization = Role().Organization! with { Name = "Round Chapel School" } };

        var withoutStatement = await scenario.PublishAsync(otherName with { StatementVersion = null });
        var withStatement = await scenario.PublishAsync(otherName);

        Assert.Equal(JobPostingErrorCodes.AffirmationRequired, withoutStatement.Error!.Code);
        Assert.Null(withStatement.Error);
        Assert.Equal(2, scenario.Jobs.Organizations.Count);
    }

    [Fact]
    public async Task Publish_SameEmployerNameFromAnotherAccount_IsThatAccountsOwnOrganization()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());
        await scenario.PublishAsync(Role());

        var result = await scenario.PublishAsync(Role() with { StatementVersion = null }, caller: Sam);

        Assert.Equal(JobPostingErrorCodes.AffirmationRequired, result.Error!.Code);
    }

    [Fact]
    public async Task Publish_OrganizationThatConfirmedAnEarlierStatement_ConfirmsTheCurrentOne()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());
        var organization = scenario.SeedOrganization("Round Chapel");
        organization.StatementVersion = "2025-01-01";

        var without = await scenario.PublishAsync(Role() with { StatementVersion = null });
        var with = await scenario.PublishAsync(Role());

        Assert.Equal(JobPostingErrorCodes.AffirmationRequired, without.Error!.Code);
        Assert.Null(with.Error);
        Assert.Equal((JobStatement.CurrentVersion, Now), (organization.StatementVersion, organization.AffirmedAtUtc));
    }

    [Fact]
    public async Task Publish_TwentyRolesAlreadyListed_Is422TooManyRoles_AndRolesNotListedDoNotCount()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());
        var organization = scenario.SeedOrganization("Round Chapel");
        for (var i = 0; i < 19; i++)
        {
            scenario.SeedJob(organization);
        }

        scenario.SeedJob(organization).Status = JobStatus.Closed;
        scenario.SeedJob(organization).ExpiresAtUtc = Now;
        scenario.SeedJob(organization).TakenDownAtUtc = Now.AddDays(-1);
        scenario.SeedJob(scenario.SeedOrganization("Sam's School", owner: Sam));

        var twentieth = await scenario.PublishAsync(Role());
        var twentyFirst = await scenario.PublishAsync(Role() with { Title = "One too many" });

        Assert.Null(twentieth.Error);
        Assert.Equal(JobPostingErrorCodes.TooManyRoles, twentyFirst.Error!.Code);
        Assert.DoesNotContain(scenario.Jobs.Jobs, job => job.Title == "One too many");
    }

    [Fact]
    public async Task Publish_SameIdempotencyKeyAgain_AnswersTheFirstRole_AndPublishesNothingMore()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());
        var key = Guid.NewGuid();
        var first = await scenario.PublishAsync(Role(), key: key);
        scenario.Turnstile.Passes = false;

        var replay = await scenario.PublishAsync(Role() with { Title = "A different title entirely" }, key: key);

        Assert.True(first.Value!.Created);
        Assert.Null(replay.Error);
        Assert.False(replay.Value!.Created);
        Assert.Equal(first.Value.Resource.Id, replay.Value.Resource.Id);
        Assert.Equal("Youth Minister", replay.Value.Resource.Title);
        Assert.Single(scenario.Jobs.Jobs);
        Assert.Single(scenario.Email.Sent);
        Assert.Single(scenario.Analytics.Events, e => e.Name == "job_posted");
    }

    [Fact]
    public async Task Publish_SameIdempotencyKeyFromAnotherAccount_PublishesThatAccountsOwnRole()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());
        var key = Guid.NewGuid();

        var ruths = await scenario.PublishAsync(Role(), key: key);
        var sams = await scenario.PublishAsync(Role(), key: key, caller: Sam);

        Assert.True(sams.Value!.Created);
        Assert.NotEqual(ruths.Value!.Resource.Id, sams.Value.Resource.Id);
    }

    [Fact]
    public async Task Publish_RequestThatLostTheRaceForItsKey_FindsTheWinnerBehindTheLock()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());
        var key = Guid.NewGuid();
        MyJobDto? winner = null;
        // The other request commits after this one's first look and before it holds the lock.
        scenario.Jobs.OnLock = async () =>
        {
            scenario.Jobs.OnLock = null;
            winner = (await scenario.PublishAsync(Role(), key: key)).Value!.Resource;
        };

        var loser = await scenario.PublishAsync(Role(), key: key);

        Assert.False(loser.Value!.Created);
        Assert.Equal(winner!.Id, loser.Value.Resource.Id);
        Assert.Single(scenario.Jobs.Jobs);
    }

    [Fact]
    public async Task Publish_TurnstileRefused_Is403TurnstileFailed_AndStoresNothing()
    {
        var scenario = new Scenario();
        scenario.Turnstile.Passes = false;

        var result = await scenario.PublishAsync(Role() with { TurnstileToken = "spent" }, remoteIp: "203.0.113.9");

        Assert.Equal(JobPostingErrorCodes.TurnstileFailed, result.Error!.Code);
        Assert.Equal(("spent", "203.0.113.9"), scenario.Turnstile.Seen);
        scenario.AssertNothingHappened();
    }

    [Fact]
    public async Task Publish_EmailsTheOperatorTheTitleEmployerTownAndPublicAddress()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());

        var role = (await scenario.PublishAsync(Role())).Value!.Resource;

        var (to, content) = Assert.Single(scenario.Email.Sent);
        Assert.Equal("operator@steeple.example", to);
        Assert.Equal("New role: Youth Minister at Round Chapel", content.Subject);
        Assert.Equal(
            $"A role was published on Steeple.\n\nYouth Minister\nRound Chapel\nLeesburg, VA\n\n"
            + $"https://steeple.example/role/{role.Slug}\n\nYou can take it down from the Jobs page in Admin.",
            content.TextBody);
        Assert.Null(content.HtmlBody);
    }

    [Fact]
    public async Task Publish_NoOperatorAddress_SendsNoEmail()
    {
        var scenario = new Scenario(operatorEmail: " ");
        scenario.Jobs.Places.Add(Leesburg());

        Assert.Null((await scenario.PublishAsync(Role())).Error);
        Assert.Empty(scenario.Email.Sent);
    }

    [Fact]
    public async Task Publish_OperatorEmailFails_TheRoleIsStillPublished()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());
        scenario.Email.Fails = true;

        var result = await scenario.PublishAsync(Role());

        Assert.True(result.Value!.Created);
        Assert.Single(scenario.Jobs.Jobs);
    }

    [Fact]
    public async Task Publish_AnalyticsCarryTheRolesFacts_AndNoneOfItsWords()
    {
        var scenario = new Scenario();
        scenario.Jobs.Places.Add(Leesburg());

        var role = (await scenario.PublishAsync(Role() with { Pay = new JobPayRequest(26m, null, "hour", null) })).Value!.Resource;

        Assert.Equal(["organization_affirmed", "job_posted"], scenario.Analytics.Events.Select(e => e.Name));
        var posted = JsonSerializer.SerializeToElement(scenario.Analytics.Events[1].Payload, Web);
        Assert.Equal(
            ["jobId", "organizationId", "roleType", "employment", "employerKind", "state", "isRemote", "payStated",
                "closingDateStated", "imported"],
            posted.EnumerateObject().Select(property => property.Name));
        Assert.Equal(role.Id, posted.GetProperty("jobId").GetGuid());
        Assert.Equal(("youth", "fullTime", "church", "VA"), (
            posted.GetProperty("roleType").GetString(), posted.GetProperty("employment").GetString(),
            posted.GetProperty("employerKind").GetString(), posted.GetProperty("state").GetString()));
        Assert.True(posted.GetProperty("payStated").GetBoolean());
        Assert.False(posted.GetProperty("closingDateStated").GetBoolean());
        Assert.False(posted.GetProperty("imported").GetBoolean());
        var affirmed = JsonSerializer.SerializeToElement(scenario.Analytics.Events[0].Payload, Web);
        Assert.Equal(JobStatement.CurrentVersion, affirmed.GetProperty("statementVersion").GetString());
    }

    [Fact]
    public async Task Edit_ReplacesTheFieldsNamed_ClearsThoseSetToNull_AndKeepsTheRest()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        job.PayMin = 52000m;
        job.PayPeriod = JobPayPeriod.Year;
        job.HoursNote = "Sundays.";
        job.Extra = """{"relocation":"Help is available."}""";
        var slug = job.Slug;
        scenario.Clock.Advance(TimeSpan.FromDays(3));

        var result = await scenario.EditAsync(job.Id, """
            { "title": "Director of Youth Ministry", "pay": null, "housing": true,
              "responsibilities": ["A field the wire no longer has is ignored"],
              "slug": "something-else", "id": "33333333-3333-4333-8333-333333333333" }
            """);

        Assert.Null(result.Error);
        Assert.Equal("Director of Youth Ministry", job.Title);
        Assert.Equal((null, null, null), (job.PayMin, job.PayPeriod, job.PayText));
        Assert.True(job.Housing);
        Assert.Equal(("Sundays.", "Lead the youth ministry.", """{"relocation":"Help is available."}"""),
            (job.HoursNote, job.Summary, job.Extra));
        Assert.Equal(slug, job.Slug);
        Assert.Equal(Now.AddDays(3), job.UpdatedAtUtc);
        Assert.Equal(Now + JobListingRule.OpenFor, job.ExpiresAtUtc);
        Assert.Equal((job.Id, slug, "Director of Youth Ministry"), (result.Value!.Id, result.Value.Slug, result.Value.Title));
        Assert.Null(result.Value.Pay);
        Assert.Equal(["job_edited"], scenario.Analytics.Events.Select(e => e.Name));
        Assert.Empty(scenario.Email.Sent);
    }

    [Fact]
    public async Task Edit_RoleThatIsUnknownOrSomeoneElses_Is404_AndChangesNothing()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));

        var someoneElses = await scenario.EditAsync(job.Id, """{ "title": "Taken over" }""", caller: Sam);
        var unknown = await scenario.EditAsync(Guid.NewGuid(), """{ "title": "Nothing" }""");

        Assert.Equal(JobPostingErrorCodes.NotFound, someoneElses.Error!.Code);
        Assert.Equal(JobPostingErrorCodes.NotFound, unknown.Error!.Code);
        Assert.Equal("Youth Minister", job.Title);
        Assert.Equal(0, scenario.Jobs.Saves);
    }

    [Theory]
    [InlineData("""["title"]""")]
    [InlineData("""{ "isRemote": "sometimes" }""")]
    [InlineData("""{ "closingDate": "next Friday" }""")]
    [InlineData("""{ "pay": "52000" }""")]
    public async Task Edit_BodyThatIsNotARolesFields_Is400InvalidRequest(string changes)
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));

        var result = await scenario.EditAsync(job.Id, changes);

        Assert.Equal(JobPostingErrorCodes.InvalidRequest, result.Error!.Code);
        Assert.Equal(0, scenario.Jobs.Saves);
    }

    [Fact]
    public async Task Edit_ResultMustStillBePublishable_OrIs422ValidationFailedNamingTheField()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));

        var noSummary = await scenario.EditAsync(job.Id, """{ "summary": null }""");
        var wordsForPay = await scenario.EditAsync(job.Id, """{ "pay": { "text": "Competitive" } }""");
        var noPlace = await scenario.EditAsync(job.Id, """{ "place": null }""");

        Assert.Equal(["summary"], ErrorFields(noSummary.Error));
        Assert.Equal(["pay"], ErrorFields(wordsForPay.Error));
        Assert.Equal(["place.state", "place.town"], ErrorFields(noPlace.Error).Order());
        Assert.Equal("Lead the youth ministry.", job.Summary);
        Assert.Equal(0, scenario.Jobs.Saves);
    }

    [Fact]
    public async Task Edit_EmployerDetailsAndCapitals_ChangeForTheOrganization()
    {
        var scenario = new Scenario();
        var organization = scenario.SeedOrganization("Round Chapel");
        var job = scenario.SeedJob(organization);

        var described = await scenario.EditAsync(job.Id, """
            { "organization": { "name": "Round chapel", "kind": "schoolK12", "tradition": "Anglican",
                                "website": "roundchapel.example.org", "about": null } }
            """);

        Assert.Null(described.Error);
        Assert.Equal(("Round chapel", JobEmployerKind.SchoolK12, "Anglican", "https://roundchapel.example.org", null),
            (organization.Name, organization.Kind, organization.Tradition, organization.Website, organization.About));
        Assert.Equal("schoolK12", described.Value!.Employer.Kind);
    }

    [Fact]
    public async Task Edit_ACorrectedNameForTheOnlyRoleOfAnOrganization_RenamesIt_AndKeepsItsConfirmation()
    {
        var scenario = new Scenario();
        var misspelt = scenario.SeedOrganization("Grcae Chapel");
        var job = scenario.SeedJob(misspelt);
        var slug = job.Slug;

        var corrected = await scenario.EditAsync(job.Id, """
            { "organization": { "name": "Grace Chapel", "kind": "church" } }
            """);

        Assert.Null(corrected.Error);
        Assert.Equal("Grace Chapel", corrected.Value!.Employer.Name);
        Assert.Equal((misspelt.Id, "Grace Chapel"), (job.OrganizationId, misspelt.Name));
        Assert.True(JobStatement.HasConfirmed(misspelt));
        Assert.Equal([misspelt], scenario.Jobs.Organizations);
        Assert.Equal(slug, corrected.Value.Slug);
        Assert.DoesNotContain(scenario.Analytics.Events, e => e.Name == "organization_affirmed");
    }

    [Fact]
    public async Task Edit_ANameTheCallerAlreadyPostsUnder_MovesTheRoleThere_AndDeletesTheEmptiedOrganization()
    {
        var scenario = new Scenario();
        var grace = scenario.SeedOrganization("Grace Chapel");
        scenario.SeedJob(grace);
        var misspelt = scenario.SeedOrganization("Grcae Chapel");
        var job = scenario.SeedJob(misspelt);

        var moved = await scenario.EditAsync(job.Id, """
            { "organization": { "name": "grace chapel", "kind": "church", "tradition": "PCA" } }
            """);

        Assert.Null(moved.Error);
        Assert.Equal((grace.Id, "grace chapel", "PCA"), (job.OrganizationId, grace.Name, grace.Tradition));
        Assert.Equal([grace], scenario.Jobs.Organizations);
    }

    [Fact]
    public async Task Edit_MovingToAnOrganizationThatHasNotConfirmed_AsksForTheStatementAsPublishingDoes()
    {
        var scenario = new Scenario();
        var grace = scenario.SeedOrganization("Grace Chapel");
        grace.StatementVersion = "2020-01-01";
        scenario.SeedJob(grace);
        var job = scenario.SeedJob(scenario.SeedOrganization("Grcae Chapel"));
        const string Move = """{ "organization": { "name": "Grace Chapel", "kind": "church" } """;

        var unconfirmed = await scenario.EditAsync(job.Id, Move + "}");
        var confirmed = await scenario.EditAsync(job.Id, Move + $$""", "statementVersion": "{{JobStatement.CurrentVersion}}" }""");

        Assert.Equal(JobPostingErrorCodes.AffirmationRequired, unconfirmed.Error?.Code);
        Assert.Null(confirmed.Error);
        Assert.Equal(grace.Id, job.OrganizationId);
        Assert.True(JobStatement.HasConfirmed(grace));
        Assert.Single(scenario.Analytics.Events, e => e.Name == "organization_affirmed");
    }

    [Fact]
    public async Task Edit_ANewNameForAnOrganizationWithOtherRoles_IsRefused_AndChangesNothing()
    {
        var scenario = new Scenario();
        var organization = scenario.SeedOrganization("Round Chapel");
        scenario.SeedJob(organization);
        var job = scenario.SeedJob(organization);

        var renamed = await scenario.EditAsync(job.Id, """
            { "organization": { "name": "Square Chapel", "kind": "church" } }
            """);

        Assert.Equal(["organization.name"], ErrorFields(renamed.Error));
        Assert.Equal(("Round Chapel", organization.Id), (organization.Name, job.OrganizationId));
        Assert.Equal(0, scenario.Jobs.Saves);
    }

    [Fact]
    public async Task Edit_ANameAnotherAccountPostsUnder_NeverTouchesThatAccountsOrganization()
    {
        var scenario = new Scenario();
        var theirs = scenario.SeedOrganization("Grace Chapel", owner: Sam);
        var mine = scenario.SeedOrganization("Grcae Chapel");
        var job = scenario.SeedJob(mine);

        var corrected = await scenario.EditAsync(job.Id, """
            { "organization": { "name": "Grace Chapel", "kind": "school712" } }
            """);

        Assert.Null(corrected.Error);
        Assert.Equal((mine.Id, "Grace Chapel"), (job.OrganizationId, mine.Name));
        Assert.Equal(("Grace Chapel", JobEmployerKind.Church, Sam), (theirs.Name, theirs.Kind, theirs.OwnerUserId));
    }

    [Fact]
    public async Task Edit_NewClosingDate_MovesWhenAListedRoleLeavesTheBoard()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        scenario.Clock.Advance(TimeSpan.FromDays(10));

        await scenario.EditAsync(job.Id, """{ "closingDate": "2026-12-20" }""");
        var withDate = job.ExpiresAtUtc;
        await scenario.EditAsync(job.Id, """{ "closingDate": null, "noClosingDate": true }""");

        Assert.Equal(new DateTimeOffset(2026, 12, 21, 5, 0, 0, TimeSpan.Zero), withDate);
        Assert.Equal(Now.AddDays(10) + JobListingRule.OpenFor, job.ExpiresAtUtc);
        Assert.True(job.NoClosingDate);
    }

    [Fact]
    public async Task Edit_ClosingDateThatHasPassed_IsRefused_UnlessItIsTheOneTheRoleAlreadyHad()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        job.ClosingDate = new DateOnly(2026, 11, 1);
        job.ExpiresAtUtc = JobListingRule.ExpiresAt(job.ClosingDate, Now.AddDays(-30));

        var otherField = await scenario.EditAsync(job.Id, """{ "title": "Youth Pastor" }""");
        var passedDate = await scenario.EditAsync(job.Id, """{ "closingDate": "2026-11-15" }""");

        Assert.Null(otherField.Error);
        Assert.Equal("expired", otherField.Value!.Status);
        Assert.Equal(["closingDate"], ErrorFields(passedDate.Error));
    }

    [Fact]
    public async Task Edit_NewClosingDateOnAnExpiredRole_ListsItAgain_AsReopeningWithThatDateWould()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        job.ClosingDate = new DateOnly(2026, 11, 1);
        job.ExpiresAtUtc = JobListingRule.ExpiresAt(job.ClosingDate, Now.AddDays(-30));

        var result = await scenario.EditAsync(job.Id, """{ "closingDate": "2026-12-20" }""");

        Assert.Equal(new DateOnly(2026, 12, 20), job.ClosingDate);
        Assert.Equal(JobListingRule.ExpiresAt(new DateOnly(2026, 12, 20), Now), job.ExpiresAtUtc);
        Assert.Equal(("open", job.ExpiresAtUtc), (result.Value!.Status, result.Value.ExpiresAtUtc));
        Assert.True(JobListingRule.IsListed(job, Now));
    }

    [Fact]
    public async Task Edit_RemovingTheDateOfAnExpiredRole_ListsItForSixtyDaysFromNow()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        job.ClosingDate = new DateOnly(2026, 11, 1);
        job.ExpiresAtUtc = JobListingRule.ExpiresAt(job.ClosingDate, Now.AddDays(-30));

        var result = await scenario.EditAsync(job.Id, """{ "closingDate": null, "noClosingDate": true }""");

        Assert.Equal(("open", Now + JobListingRule.OpenFor), (result.Value!.Status, job.ExpiresAtUtc));
    }

    [Fact]
    public async Task Edit_NewClosingDateOnAnExpiredRole_WithTwentyListed_Is422TooManyRoles_AndChangesNothing()
    {
        var scenario = new Scenario();
        var organization = scenario.SeedOrganization("Round Chapel");
        var job = scenario.SeedJob(organization);
        job.ClosingDate = new DateOnly(2026, 11, 1);
        var expired = JobListingRule.ExpiresAt(job.ClosingDate, Now.AddDays(-30));
        job.ExpiresAtUtc = expired;
        for (var i = 0; i < JobPostingService.MaxListedRoles; i++)
        {
            scenario.SeedJob(organization);
        }

        var result = await scenario.EditAsync(job.Id, """{ "title": "Youth Pastor", "closingDate": "2026-12-20" }""");

        Assert.Equal(JobPostingErrorCodes.TooManyRoles, result.Error!.Code);
        Assert.Equal((new DateOnly(2026, 11, 1), expired, "Youth Minister"), (job.ClosingDate, job.ExpiresAtUtc, job.Title));
        Assert.Equal(0, scenario.Jobs.Saves);
        Assert.Equal(1, scenario.Jobs.Locks);
    }

    [Fact]
    public async Task Edit_NewClosingDateOnAClosedRole_LeavesItClosed()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        job.Status = JobStatus.Closed;
        job.ClosedAtUtc = Now.AddDays(-1);

        var result = await scenario.EditAsync(job.Id, """{ "closingDate": "2026-12-20" }""");

        Assert.Equal("closed", result.Value!.Status);
        Assert.Equal(0, scenario.Jobs.Locks);
    }

    [Fact]
    public async Task Edit_NewTown_IsLookedUpLikeAPublish_AndAnUnknownOneIs422PlaceNotFound()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        var leesburg = job.PlaceId;

        var unknown = await scenario.EditAsync(job.Id, """{ "place": { "town": "Atlantis", "state": "VA" } }""");
        scenario.Towns.Answer = new GeocodedTown("Purcellville", "VA", new GeoPoint(39.137, -77.715));
        var moved = await scenario.EditAsync(job.Id, """{ "place": { "town": "Purcellville", "state": "VA" } }""");
        var remote = await scenario.EditAsync(job.Id, """{ "isRemote": true, "place": null }""");

        Assert.Equal(JobPostingErrorCodes.PlaceNotFound, unknown.Error!.Code);
        Assert.Equal("Purcellville", moved.Value!.Place!.Town);
        Assert.NotEqual(leesburg, scenario.Jobs.Places.Single(place => place.Town == "Purcellville").Id);
        Assert.Null(remote.Value!.Place);
        Assert.Null(job.PlaceId);
    }

    [Fact]
    public async Task Close_TakesTheRoleOffTheBoard_AndClosingItAgainChangesNothing()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        scenario.Clock.Advance(TimeSpan.FromDays(1));

        var closed = await scenario.Service.CloseAsync(Ruth, job.Id);
        scenario.Clock.Advance(TimeSpan.FromDays(1));
        var again = await scenario.Service.CloseAsync(Ruth, job.Id);

        Assert.Equal(("closed", Now.AddDays(1)), (closed.Value!.Status, closed.Value.ClosedAtUtc));
        Assert.Equal((JobStatus.Closed, Now.AddDays(1), Now.AddDays(1)), (job.Status, job.ClosedAtUtc, job.UpdatedAtUtc));
        Assert.False(JobListingRule.IsListed(job, scenario.Clock.GetUtcNow()));
        Assert.Equal("closed", again.Value!.Status);
        Assert.Equal(["job_closed"], scenario.Analytics.Events.Select(e => e.Name));
    }

    [Fact]
    public async Task CloseAndReopen_RoleThatIsUnknownOrSomeoneElses_Are404_AndChangeNothing()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));

        var closed = await scenario.Service.CloseAsync(Sam, job.Id);
        var unknown = await scenario.Service.CloseAsync(Ruth, Guid.NewGuid());
        job.Status = JobStatus.Closed;
        var reopened = await scenario.Service.ReopenAsync(Sam, job.Id, null);

        Assert.Equal(JobPostingErrorCodes.NotFound, closed.Error!.Code);
        Assert.Equal(JobPostingErrorCodes.NotFound, unknown.Error!.Code);
        Assert.Equal(JobPostingErrorCodes.NotFound, reopened.Error!.Code);
        Assert.Equal(JobStatus.Closed, job.Status);
        Assert.Equal(0, scenario.Jobs.Saves);
        Assert.Empty(scenario.Analytics.Events);
    }

    [Fact]
    public async Task Reopen_ClosedRoleWithNoClosingDate_IsListedForSixtyMoreDaysFromNow()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        await scenario.Service.CloseAsync(Ruth, job.Id);
        scenario.Clock.Advance(TimeSpan.FromDays(90));

        var result = await scenario.Service.ReopenAsync(Ruth, job.Id, null);

        var reopenedAt = Now.AddDays(90);
        Assert.Equal(("open", null, reopenedAt + JobListingRule.OpenFor),
            (result.Value!.Status, result.Value.ClosedAtUtc, result.Value.ExpiresAtUtc));
        Assert.Equal((JobStatus.Open, null, reopenedAt), (job.Status, job.ClosedAtUtc, job.UpdatedAtUtc));
        Assert.Equal(["job_closed", "job_reopened"], scenario.Analytics.Events.Select(e => e.Name));
    }

    [Fact]
    public async Task Reopen_ExpiredRoleWhoseDateHasPassed_NeedsANewDate_OrNone()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        job.ClosingDate = new DateOnly(2026, 11, 1);
        job.ExpiresAtUtc = JobListingRule.ExpiresAt(job.ClosingDate, Now.AddDays(-30));

        var keptDate = await scenario.Service.ReopenAsync(Ruth, job.Id, null);
        var newDate = await scenario.Service.ReopenAsync(Ruth, job.Id, new ReopenJobRequest(new DateOnly(2026, 12, 20), false));

        Assert.Equal(["closingDate"], ErrorFields(keptDate.Error));
        Assert.Equal("open", newDate.Value!.Status);
        Assert.Equal(new DateTimeOffset(2026, 12, 21, 5, 0, 0, TimeSpan.Zero), job.ExpiresAtUtc);

        var noDate = await scenario.Service.ReopenAsync(Ruth, job.Id, new ReopenJobRequest(null, true));

        Assert.Equal((null, true, Now + JobListingRule.OpenFor), (job.ClosingDate, job.NoClosingDate, job.ExpiresAtUtc));
        Assert.Null(noDate.Error);
    }

    [Fact]
    public async Task Reopen_RoleTakenDown_Is409TakenDown_AndStaysDown()
    {
        var scenario = new Scenario();
        var job = scenario.SeedJob(scenario.SeedOrganization("Round Chapel"));
        job.Status = JobStatus.Closed;
        job.TakenDownAtUtc = Now.AddDays(-1);

        var result = await scenario.Service.ReopenAsync(Ruth, job.Id, null);

        Assert.Equal(JobPostingErrorCodes.TakenDown, result.Error!.Code);
        Assert.Equal(JobStatus.Closed, job.Status);
        Assert.Equal(0, scenario.Jobs.Saves);
    }

    [Fact]
    public async Task Reopen_WithTwentyRolesListed_Is422TooManyRoles_UnlessThisRoleIsOneOfThem()
    {
        var scenario = new Scenario();
        var organization = scenario.SeedOrganization("Round Chapel");
        var closed = scenario.SeedJob(organization);
        closed.Status = JobStatus.Closed;
        var listed = Enumerable.Range(0, 20).Select(_ => scenario.SeedJob(organization)).ToList();

        var overTheCap = await scenario.Service.ReopenAsync(Ruth, closed.Id, null);
        var alreadyListed = await scenario.Service.ReopenAsync(Ruth, listed[0].Id, null);

        Assert.Equal(JobPostingErrorCodes.TooManyRoles, overTheCap.Error!.Code);
        Assert.Equal(JobStatus.Closed, closed.Status);
        Assert.Null(alreadyListed.Error);
        Assert.Equal(2, scenario.Jobs.Locks);
    }

    [Fact]
    public async Task GetMine_ReturnsTheCallersRolesInAnyStatusNewestFirst_WithCountsAndEmployers()
    {
        var scenario = new Scenario();
        var chapel = scenario.SeedOrganization("Round Chapel");
        var school = scenario.SeedOrganization("Chapel School");
        school.StatementVersion = "2025-01-01";
        var oldest = scenario.SeedJob(chapel, publishedDaysAgo: 30);
        var newest = scenario.SeedJob(school, publishedDaysAgo: 1);
        var closed = scenario.SeedJob(chapel, publishedDaysAgo: 10);
        closed.Status = JobStatus.Closed;
        var takenDown = scenario.SeedJob(chapel, publishedDaysAgo: 20);
        takenDown.TakenDownAtUtc = Now;
        oldest.ExpiresAtUtc = Now;
        scenario.SeedJob(scenario.SeedOrganization("Sam's School", owner: Sam));
        scenario.Jobs.Applications[closed.Id] = 3;

        var mine = await scenario.Service.GetMineAsync(Ruth);

        Assert.Equal([newest.Id, closed.Id, takenDown.Id, oldest.Id], mine.Items.Select(item => item.Id));
        Assert.Equal(["open", "closed", "takenDown", "expired"], mine.Items.Select(item => item.Status));
        Assert.Equal([0, 3, 0, 0], mine.Items.Select(item => item.ApplicationCount));
        Assert.Equal(
            [new MyJobOrganizationDto("Chapel School", "church", null, null, null, false),
                new MyJobOrganizationDto("Round Chapel", "church", null, null, null, true)],
            mine.Organizations);
        var json = JsonSerializer.SerializeToElement(mine, Web);
        Assert.Equal(["items", "organizations"], json.EnumerateObject().Select(property => property.Name));
        Assert.Equal(
            ["name", "kind", "tradition", "website", "about", "statementConfirmed"],
            json.GetProperty("organizations")[0].EnumerateObject().Select(property => property.Name));
        Assert.Equal((Ruth, JobPostingService.MyJobsCap), scenario.Jobs.OwnedCall);
    }

    private static SaveJobRequest Role() =>
        JobPostingRulesTests.Role() with { StatementVersion = JobStatement.CurrentVersion, TurnstileToken = "token" };

    private static JobPlace Leesburg() =>
        new()
        {
            Id = Guid.NewGuid(), Town = "Leesburg", State = "VA", Latitude = 39.1157, Longitude = -77.5636,
            AreaKey = "dc-metro", CreatedAtUtc = Now.AddDays(-40),
        };

    private static IEnumerable<string> ErrorFields(JobPostingError? error)
    {
        Assert.Equal(JobPostingErrorCodes.ValidationFailed, error?.Code);
        return Assert.IsAssignableFrom<IReadOnlyDictionary<string, string[]>>(error!.Extensions!["errors"]).Keys;
    }

    private sealed class Scenario
    {
        public FakePostingRepository Jobs { get; } = new();
        public StubTownGeocoder Towns { get; } = new();
        public StubTurnstile Turnstile { get; } = new();
        public RecordingEmail Email { get; } = new();
        public RecordingAnalytics Analytics { get; } = new();
        public SteppableClock Clock { get; } = new(Now);
        public JobPostingService Service { get; }

        public Scenario(string operatorEmail = "operator@steeple.example") =>
            Service = new JobPostingService(
                Jobs, Towns, Turnstile, Email, Analytics, new PassThroughServiceTransaction(), Clock,
                Options.Create(new JobsOptions { OperatorEmail = operatorEmail }),
                Options.Create(new EmailOptions { WebBaseUrl = "https://steeple.example/" }),
                NullLogger<JobPostingService>.Instance);

        public Task<JobPostingResult<CreateOutcome<MyJobDto>>> PublishAsync(
            SaveJobRequest role, Guid? key = null, Guid? caller = null, string? remoteIp = null) =>
            Service.PublishAsync(caller ?? Ruth, role, key, remoteIp);

        public Task<JobPostingResult<MyJobDto>> EditAsync(Guid jobId, string changes, Guid? caller = null) =>
            Service.EditAsync(caller ?? Ruth, jobId, JsonDocument.Parse(changes).RootElement.Clone());

        public JobOrganization SeedOrganization(string name, Guid? owner = null)
        {
            var organization = new JobOrganization
            {
                Id = Guid.NewGuid(), OwnerUserId = owner ?? Ruth, Name = name, Kind = JobEmployerKind.Church,
                StatementVersion = JobStatement.CurrentVersion, AffirmedAtUtc = Now.AddDays(-40),
                AffirmedByUserId = owner ?? Ruth, CreatedAtUtc = Now.AddDays(-40), UpdatedAtUtc = Now.AddDays(-40),
            };
            Jobs.Organizations.Add(organization);
            return organization;
        }

        public Job SeedJob(JobOrganization organization, int publishedDaysAgo = 0)
        {
            var place = Jobs.Places.FirstOrDefault(known => known.Town == "Leesburg");
            if (place is null)
            {
                Jobs.Places.Add(place = Leesburg());
            }

            var id = Guid.NewGuid();
            var published = Now.AddDays(-publishedDaysAgo);
            var job = new Job
            {
                Id = id, OrganizationId = organization.Id, Organization = organization,
                Slug = JobSlug.For("Youth Minister", organization.Name, id), Title = "Youth Minister",
                RoleType = JobRoleType.Youth, Employment = JobEmployment.FullTime, PlaceId = place.Id, Place = place,
                Summary = "Lead the youth ministry.", Status = JobStatus.Open, PublishedAtUtc = published,
                ExpiresAtUtc = Now + JobListingRule.OpenFor, CreatedAtUtc = published, UpdatedAtUtc = published,
            };
            Jobs.Jobs.Add(job);
            return job;
        }

        public void AssertNothingHappened()
        {
            Assert.Empty(Jobs.Jobs);
            Assert.Empty(Jobs.Organizations);
            Assert.Empty(Jobs.SpentKeys);
            Assert.Equal(0, Jobs.Saves);
            Assert.Empty(Email.Sent);
            Assert.Empty(Analytics.Events);
        }
    }

    private sealed class FakePostingRepository : IJobPostingRepository
    {
        public List<JobOrganization> Organizations { get; } = [];
        public List<JobPlace> Places { get; } = [];
        public List<Job> Jobs { get; } = [];
        public Dictionary<(Guid Owner, Guid Key), Guid> SpentKeys { get; } = [];
        public Dictionary<Guid, int> Applications { get; } = [];
        public int Locks { get; private set; }
        public int Saves { get; private set; }
        public Func<Task>? OnLock { get; set; }
        public (Guid Owner, int Limit)? OwnedCall { get; private set; }

        public async Task LockOwnerAsync(Guid ownerUserId, CancellationToken ct = default)
        {
            Locks++;
            if (OnLock is { } contender)
            {
                await contender();
            }
        }

        public Task<Guid?> FindIdempotentJobIdAsync(Guid ownerUserId, Guid key, CancellationToken ct = default) =>
            Task.FromResult(SpentKeys.TryGetValue((ownerUserId, key), out var jobId) ? jobId : (Guid?)null);

        public Task<JobOrganization?> FindOrganizationAsync(Guid ownerUserId, string name, CancellationToken ct = default) =>
            Task.FromResult(Organizations.FirstOrDefault(organization =>
                organization.OwnerUserId == ownerUserId && string.Equals(organization.Name, name, StringComparison.OrdinalIgnoreCase)));

        public Task<bool> HasOtherRolesAsync(Guid organizationId, Guid exceptJobId, CancellationToken ct = default) =>
            Task.FromResult(Jobs.Any(job => job.OrganizationId == organizationId && job.Id != exceptJobId));

        public Task DeleteOrganizationIfUnusedAsync(Guid organizationId, CancellationToken ct = default)
        {
            if (!Jobs.Any(job => job.OrganizationId == organizationId))
            {
                Organizations.RemoveAll(organization => organization.Id == organizationId);
            }

            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<JobOrganization>> GetOrganizationsAsync(Guid ownerUserId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<JobOrganization>>(
                Organizations.Where(organization => organization.OwnerUserId == ownerUserId).OrderBy(organization => organization.Name).ToList());

        public Task<int> CountListedAsync(Guid ownerUserId, DateTimeOffset now, CancellationToken ct = default) =>
            Task.FromResult(Jobs.Count(job => job.Organization!.OwnerUserId == ownerUserId && JobListingRule.IsListed(job, now)));

        public Task<JobPlace?> FindPlaceAsync(string town, string state, CancellationToken ct = default) =>
            Task.FromResult(Places.FirstOrDefault(place =>
                string.Equals(place.Town, town, StringComparison.OrdinalIgnoreCase) && place.State == state));

        public async Task<JobPlace> AddPlaceIfAbsentAsync(JobPlace place, CancellationToken ct = default)
        {
            if (await FindPlaceAsync(place.Town, place.State, ct) is { } stored)
            {
                return stored;
            }

            Places.Add(place);
            return place;
        }

        public Task AddAsync(Job job, IdempotencyRecord? idempotency, CancellationToken ct = default)
        {
            Jobs.Add(job);
            if (!Organizations.Contains(job.Organization!))
            {
                Organizations.Add(job.Organization!);
            }

            if (idempotency is not null)
            {
                Assert.Equal(("jobs.post", job.Id), (idempotency.Scope, idempotency.ResourceId));
                SpentKeys.Add((idempotency.UserId, idempotency.Key), idempotency.ResourceId);
            }

            Saves++;
            return Task.CompletedTask;
        }

        public Task<Job?> FindOwnedAsync(Guid jobId, Guid ownerUserId, CancellationToken ct = default) =>
            Task.FromResult(Jobs.FirstOrDefault(job => job.Id == jobId && job.Organization!.OwnerUserId == ownerUserId));

        public Task<IReadOnlyList<Job>> GetOwnedAsync(Guid ownerUserId, int limit, CancellationToken ct = default)
        {
            OwnedCall = (ownerUserId, limit);
            return Task.FromResult<IReadOnlyList<Job>>(
                Jobs.Where(job => job.Organization!.OwnerUserId == ownerUserId)
                    .OrderByDescending(job => job.PublishedAtUtc).Take(limit).ToList());
        }

        public Task<IReadOnlyDictionary<Guid, int>> CountApplicationsAsync(
            IReadOnlyCollection<Guid> jobIds, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyDictionary<Guid, int>>(
                Applications.Where(pair => jobIds.Contains(pair.Key)).ToDictionary(pair => pair.Key, pair => pair.Value));

        public Task SaveChangesAsync(CancellationToken ct = default)
        {
            Saves++;
            return Task.CompletedTask;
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

    private sealed class StubTurnstile : ITurnstileVerifier
    {
        public bool Passes { get; set; } = true;
        public (string? Token, string? RemoteIp)? Seen { get; private set; }

        public Task<bool> VerifyAsync(string? token, string? remoteIp, CancellationToken ct = default)
        {
            Seen = (token, remoteIp);
            return Task.FromResult(Passes);
        }
    }

    private sealed class RecordingEmail : IEmailGateway
    {
        public bool Fails { get; set; }
        public List<(string To, EmailContent Content)> Sent { get; } = [];

        public Task SendAsync(string toEmail, EmailContent content, CancellationToken ct = default)
        {
            if (Fails)
            {
                throw new HttpRequestException("The email provider is down.");
            }

            Sent.Add((toEmail, content));
            return Task.CompletedTask;
        }
    }

    private sealed class RecordingAnalytics : IAnalyticsSink
    {
        public List<(string Name, object? Payload)> Events { get; } = [];

        public Task TrackAsync(string eventType, object? payload = null, string? sessionId = null, CancellationToken ct = default)
        {
            Events.Add((eventType, payload));
            return Task.CompletedTask;
        }
    }

    private sealed class SteppableClock(DateTimeOffset now) : TimeProvider
    {
        private DateTimeOffset _now = now;

        public override DateTimeOffset GetUtcNow() => _now;

        public void Advance(TimeSpan by) => _now += by;
    }
}
