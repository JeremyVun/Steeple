namespace Steeple.Api.Tests.Services;

public class JobPostingRulesTests
{
    // 10:00 in New York on 21 November 2026.
    private static readonly DateTimeOffset Now = new(2026, 11, 21, 15, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Read_CompleteRole_TrimsEveryFieldIntoTheFormTheColumnsHold()
    {
        var (draft, errors) = JobPostingRules.Read(
            Role() with
            {
                Title = "  Youth Minister ",
                Organization = new JobOrganizationRequest(" Round Chapel ", "church", " PCA ", "roundchapel.example.org", "  "),
                HoursNote = " ",
                Place = new JobPlaceRequest(" Leesburg ", "va"),
                Pay = new JobPayRequest(52000.004m, 60000m, "year", " Depending on experience "),
                ClosingDate = new DateOnly(2026, 12, 14),
                Summary = " Lead the youth group.\n- Plan the summer camp ",
                Extra = new Dictionary<string, string> { [" relocation "] = " Help is available. ", ["blank"] = "  " },
            },
            Now);

        Assert.Empty(errors);
        Assert.NotNull(draft);
        Assert.Equal("Youth Minister", draft.Title);
        Assert.Equal(("Round Chapel", JobEmployerKind.Church, "PCA", "https://roundchapel.example.org", null),
            (draft.OrganizationName, draft.OrganizationKind, draft.Tradition, draft.Website, draft.About));
        Assert.Null(draft.HoursNote);
        Assert.Equal(new JobDraftPlace("Leesburg", "VA"), draft.Place);
        Assert.Equal((52000m, 60000m, JobPayPeriod.Year, "Depending on experience"),
            (draft.PayMin, draft.PayMax, draft.PayPeriod, draft.PayText));
        Assert.Equal("Lead the youth group.\n- Plan the summer camp", draft.Summary);
        Assert.Equal("""{"relocation":"Help is available."}""", draft.Extra);
    }

    [Theory]
    [InlineData("title")]
    [InlineData("organization.name")]
    [InlineData("organization.kind")]
    [InlineData("roleType")]
    [InlineData("employment")]
    [InlineData("summary")]
    [InlineData("place.town")]
    [InlineData("place.state")]
    public void Read_RequiredFieldLeftEmpty_NamesThatFieldAndNoOther(string field)
    {
        var role = field switch
        {
            "title" => Role() with { Title = "  " },
            "organization.name" => Role() with { Organization = Role().Organization! with { Name = null } },
            "organization.kind" => Role() with { Organization = Role().Organization! with { Kind = "" } },
            "roleType" => Role() with { RoleType = null },
            "employment" => Role() with { Employment = null },
            "summary" => Role() with { Summary = "" },
            "place.town" => Role() with { Place = new JobPlaceRequest(" ", "VA") },
            _ => Role() with { Place = new JobPlaceRequest("Leesburg", null) },
        };

        var (draft, errors) = JobPostingRules.Read(role, Now);

        Assert.Null(draft);
        Assert.Equal([field], errors.Keys);
        Assert.Single(errors[field]);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(81)]
    [InlineData(-5)]
    public void Read_HoursPerWeekOutsideOneToEighty_IsRefusedOnThatField(int hours)
    {
        var (draft, errors) = JobPostingRules.Read(Role() with { Employment = "partTime", HoursPerWeek = hours }, Now);

        Assert.Null(draft);
        Assert.Equal(["Enter a whole number from 1 to 80."], errors["hoursPerWeek"]);
    }

    [Fact]
    public void Read_HoursPerWeek_IsKeptForEveryEmploymentButFullTime()
    {
        var (partTime, _) = JobPostingRules.Read(Role() with { Employment = "partTime", HoursPerWeek = 20 }, Now);
        var (fullTime, _) = JobPostingRules.Read(Role() with { Employment = "fullTime", HoursPerWeek = 20 }, Now);
        var (edge, _) = JobPostingRules.Read(Role() with { Employment = "contract", HoursPerWeek = 80 }, Now);

        Assert.Equal((short?)20, partTime!.HoursPerWeek);
        Assert.Null(fullTime!.HoursPerWeek);
        Assert.Equal((short?)80, edge!.HoursPerWeek);
    }

    [Fact]
    public void Read_NothingFilledIn_NamesEveryRequiredField()
    {
        var empty = new SaveJobRequest(
            null, null, null, null, null, null, false, null, null, null, null, false, null, null, null);

        var (_, errors) = JobPostingRules.Read(empty, Now);

        Assert.Equal(
            ["employment", "organization.kind", "organization.name", "place.state", "place.town", "roleType", "summary", "title"],
            errors.Keys.Order(StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("roleType", "pastor")]
    [InlineData("employment", "casual")]
    [InlineData("organization.kind", "Church")]
    [InlineData("place.state", "ZZ")]
    public void Read_ValueOutsideItsList_NamesThatField(string field, string value)
    {
        var role = field switch
        {
            "roleType" => Role() with { RoleType = value },
            "employment" => Role() with { Employment = value },
            "organization.kind" => Role() with { Organization = Role().Organization! with { Kind = value } },
            _ => Role() with { Place = new JobPlaceRequest("Leesburg", value) },
        };

        Assert.Equal([field], JobPostingRules.Read(role, Now).Errors.Keys);
    }

    [Fact]
    public void Read_RemoteRole_NeedsNoPlace_ButKeepsATownWhenGiven()
    {
        var nowhere = JobPostingRules.Read(Role() with { IsRemote = true, Place = null }, Now);
        var headOffice = JobPostingRules.Read(Role() with { IsRemote = true }, Now);
        var halfATown = JobPostingRules.Read(Role() with { IsRemote = true, Place = new JobPlaceRequest("Leesburg", null) }, Now);

        Assert.Null(nowhere.Draft!.Place);
        Assert.Equal(new JobDraftPlace("Leesburg", "VA"), headOffice.Draft!.Place);
        Assert.Equal(["place.state"], halfATown.Errors.Keys);
    }

    [Fact]
    public void Read_APlaceWithNoTownOrAStateThatIsNotOne_IsRefusedInTheLocationBoxsWords()
    {
        var noTown = JobPostingRules.Read(Role() with { Place = new JobPlaceRequest(" ", "VA") }, Now);
        var noState = JobPostingRules.Read(Role() with { Place = new JobPlaceRequest("Leesburg", "Virginia") }, Now);

        Assert.Equal("Enter the location.", Assert.Single(noTown.Errors["place.town"]));
        Assert.Equal("Choose a location from the list.", Assert.Single(noState.Errors["place.state"]));
    }

    [Fact]
    public void Read_AStreetAddress_IsTrimmedAndKeptWithItsPostcodeAndPoint_AndWithoutItsLineTheyAreDropped()
    {
        var address = JobPostingRules.Read(
            Role() with { Place = new JobPlaceRequest("Leesburg", "va", " 25 W Market St ", " 20176 ", 39.1154, -77.5653) }, Now);
        var town = JobPostingRules.Read(Role() with { Place = new JobPlaceRequest("Leesburg", "VA", " ", "20176", 39.1154, -77.5653) }, Now);

        Assert.Equal(new JobDraftPlace("Leesburg", "VA", "25 W Market St", "20176", 39.1154, -77.5653), address.Draft!.Place);
        Assert.Equal(new JobDraftPlace("Leesburg", "VA"), town.Draft!.Place);
    }

    [Theory]
    [InlineData(201, 5)]
    [InlineData(20, 11)]
    public void Read_AnAddressLineOver200Characters_OrAPostcodeOver10_IsRefusedOnPlace(int lineLength, int postcodeLength)
    {
        var place = new JobPlaceRequest("Leesburg", "VA", new string('x', lineLength), new string('1', postcodeLength), 39.1, -77.5);

        Assert.Equal(["place"], JobPostingRules.Read(Role() with { Place = place }, Now).Errors.Keys);
        Assert.Empty(JobPostingRules.Read(
            Role() with { Place = place with { AddressLine = new string('x', 200), Postcode = new string('1', 10) } }, Now).Errors);
    }

    [Fact]
    public void Read_NoPay_IsNotStated_WhetherTheObjectIsMissingOrEmpty()
    {
        var missing = JobPostingRules.Read(Role() with { Pay = null }, Now).Draft!;
        var empty = JobPostingRules.Read(Role() with { Pay = new JobPayRequest(null, null, " ", "") }, Now).Draft!;

        Assert.Equal((null, null, null, null), (missing.PayMin, missing.PayMax, missing.PayPeriod, missing.PayText));
        Assert.Equal((null, null, null, null), (empty.PayMin, empty.PayMax, empty.PayPeriod, empty.PayText));
    }

    [Fact]
    public void Read_PayFigureWithItsPeriod_IsEnough_AndAHighestFigureAndWordsMayRideAlong()
    {
        var floor = JobPostingRules.Read(Role() with { Pay = new JobPayRequest(26m, null, "hour", null) }, Now).Draft!;
        var range = JobPostingRules.Read(Role() with { Pay = new JobPayRequest(4000m, 4000m, "month", "Plus housing") }, Now).Draft!;

        Assert.Equal((26m, null, JobPayPeriod.Hour, null), (floor.PayMin, floor.PayMax, floor.PayPeriod, floor.PayText));
        Assert.Equal((4000m, 4000m, JobPayPeriod.Month, "Plus housing"), (range.PayMin, range.PayMax, range.PayPeriod, range.PayText));
    }

    public static TheoryData<JobPayRequest> RefusedPay => new()
    {
        new JobPayRequest(null, null, null, "Competitive"),
        new JobPayRequest(null, 60000m, "year", null),
        new JobPayRequest(null, null, "year", null),
        new JobPayRequest(52000m, null, null, null),
        new JobPayRequest(52000m, null, "week", null),
        new JobPayRequest(52000m, 51999.99m, "year", null),
        new JobPayRequest(0m, null, "year", null),
        new JobPayRequest(-5m, null, "hour", null),
        new JobPayRequest(10_000_000_000m, null, "year", null),
        new JobPayRequest(52000m, null, "year", new string('x', 201)),
    };

    [Theory]
    [MemberData(nameof(RefusedPay))]
    public void Read_PayWithoutAFigureAndPeriod_OrOutOfOrder_IsRefusedOnPay(JobPayRequest pay)
    {
        var (draft, errors) = JobPostingRules.Read(Role() with { Pay = pay }, Now);

        Assert.Null(draft);
        Assert.Equal(["pay"], errors.Keys);
    }

    [Theory]
    [InlineData("title", 160)]
    [InlineData("organization.name", 200)]
    [InlineData("organization.tradition", 80)]
    [InlineData("organization.about", 1500)]
    [InlineData("hoursNote", 300)]
    [InlineData("summary", 10000)]
    [InlineData("place.town", 120)]
    public void Read_TextAtItsLimitIsKept_AndOneCharacterMoreIsRefusedOnThatField(string field, int max)
    {
        SaveJobRequest With(string text) => field switch
        {
            "title" => Role() with { Title = text },
            "organization.name" => Role() with { Organization = Role().Organization! with { Name = text } },
            "organization.tradition" => Role() with { Organization = Role().Organization! with { Tradition = text } },
            "organization.about" => Role() with { Organization = Role().Organization! with { About = text } },
            "hoursNote" => Role() with { HoursNote = text },
            "summary" => Role() with { Summary = text },
            _ => Role() with { Place = new JobPlaceRequest(text, "VA") },
        };

        Assert.Empty(JobPostingRules.Read(With(new string('x', max)), Now).Errors);
        Assert.Equal([field], JobPostingRules.Read(With(new string('x', max + 1)), Now).Errors.Keys);
    }

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("ftp://files.example.org")]
    [InlineData("not a web address")]
    [InlineData("localhost")]
    public void Read_WebsiteThatIsNotAWebAddress_IsRefused(string website)
    {
        var role = Role() with { Organization = Role().Organization! with { Website = website } };

        Assert.Equal(["organization.website"], JobPostingRules.Read(role, Now).Errors.Keys);
        Assert.Equal(["sourceUrl"], JobPostingRules.Read(Role() with { SourceUrl = website }, Now).Errors.Keys);
    }

    [Fact]
    public void Read_ClosingDate_IsGoodToTheEndOfThatDayInNewYork_AndNoLaterThanAYearAhead()
    {
        string[] Problem(DateOnly? date, bool none = false) =>
            JobPostingRules.Read(Role() with { ClosingDate = date, NoClosingDate = none }, Now).Errors.Keys.ToArray();

        Assert.Empty(Problem(null));
        Assert.Empty(Problem(null, none: true));
        Assert.Empty(Problem(new DateOnly(2026, 11, 21)));
        Assert.Empty(Problem(new DateOnly(2027, 11, 22)));
        Assert.Equal(["closingDate"], Problem(new DateOnly(2026, 11, 20)));
        Assert.Equal(["closingDate"], Problem(new DateOnly(2027, 11, 23)));
        Assert.Equal(["closingDate"], Problem(DateOnly.MaxValue));
        Assert.Equal(["closingDate"], Problem(new DateOnly(2026, 12, 14), none: true));
    }

    [Fact]
    public void ClosingDateProblem_TheDayEndsAtMidnightInNewYork_NotInUtc()
    {
        var justBeforeMidnightInNewYork = new DateTimeOffset(2026, 11, 22, 4, 59, 59, TimeSpan.Zero);
        var midnightInNewYork = new DateTimeOffset(2026, 11, 22, 5, 0, 0, TimeSpan.Zero);
        var date = new DateOnly(2026, 11, 21);

        Assert.Null(JobPostingRules.ClosingDateProblem(date, false, justBeforeMidnightInNewYork));
        Assert.NotNull(JobPostingRules.ClosingDateProblem(date, false, midnightInNewYork));
    }

    [Fact]
    public void Read_ClosingDateTheRoleAlreadyHas_IsNotJudgedAgain_ButCannotSitBesideNoClosingDate()
    {
        var passed = new DateOnly(2026, 10, 1);

        Assert.Empty(JobPostingRules.Read(Role() with { ClosingDate = passed }, Now, storedClosingDate: passed).Errors);
        Assert.Equal(
            ["closingDate"],
            JobPostingRules.Read(Role() with { ClosingDate = passed, NoClosingDate = true }, Now, storedClosingDate: passed).Errors.Keys);
        Assert.Equal(
            ["closingDate"],
            JobPostingRules.Read(Role() with { ClosingDate = passed.AddDays(1) }, Now, storedClosingDate: passed).Errors.Keys);
    }

    [Fact]
    public void Read_Extra_TakesTwentyAnswers_FortyCharacterKeys_AndTwoThousandCharacterValues()
    {
        Dictionary<string, string> Answers(int count) =>
            Enumerable.Range(0, count).ToDictionary(i => $"question{i}", _ => "Yes");
        string[] Problem(Dictionary<string, string> extra) =>
            JobPostingRules.Read(Role() with { Extra = extra }, Now).Errors.Keys.ToArray();

        Assert.Empty(Problem(Answers(20)));
        Assert.Empty(Problem(new() { [new string('k', 40)] = new string('v', 2000) }));
        Assert.Equal(["extra"], Problem(Answers(21)));
        Assert.Equal(["extra"], Problem(new() { [new string('k', 41)] = "Yes" }));
        Assert.Equal(["extra"], Problem(new() { ["relocation"] = new string('v', 2001) }));
    }

    internal static SaveJobRequest Role() =>
        new(
            Title: "Youth Minister",
            Organization: new JobOrganizationRequest("Round Chapel", "church", "PCA", "https://www.example.org", "A chapel."),
            RoleType: "youth",
            Employment: "fullTime",
            HoursNote: "Sundays and Wednesday evenings.",
            HoursPerWeek: null,
            IsRemote: false,
            Place: new JobPlaceRequest("Leesburg", "VA"),
            Pay: null,
            Housing: null,
            ClosingDate: null,
            NoClosingDate: false,
            Summary: "Lead the youth ministry.",
            SourceUrl: null,
            Extra: null);
}
