namespace Steeple.Api.Tests.Services.Seo;

/// <summary>
/// The role page's wording, case for case with the job site's <c>data/vocab.js</c> and
/// <c>ui/browse.js</c>: a difference here is text that changes under the reader when the app starts.
/// </summary>
public class RoleTextTests
{
    [Theory]
    [InlineData("fullTime", "Full-time")]
    [InlineData("partTime", "Part-time")]
    [InlineData("interim", "Interim")]
    [InlineData("bivocational", "Bivocational")]
    [InlineData("contract", "Contract")]
    [InlineData("somethingNew", "somethingNew")]
    public void Employment_is_named_as_the_job_site_names_it(string token, string expected) =>
        Assert.Equal(expected, RoleText.Employment(token));

    [Theory]
    [InlineData(52000, "$52,000")]
    [InlineData(18.5, "$18.50")]
    [InlineData(1250000, "$1,250,000")]
    [InlineData(34, "$34")]
    public void Money_has_cents_only_when_the_figure_does(double amount, string expected) =>
        Assert.Equal(expected, RoleText.Money((decimal)amount));

    [Fact]
    public void Pay_is_a_range_a_figure_or_a_stated_floor()
    {
        Assert.Equal("$52,000 to $60,000 a year", RoleText.Pay(new JobPayDto(52000m, 60000m, "year", null)));
        Assert.Equal("$20 an hour", RoleText.Pay(new JobPayDto(20m, null, "hour", "$20/hour")));
        Assert.Equal("$4,000 a month", RoleText.Pay(new JobPayDto(4000m, null, "month", null)));
        Assert.Equal("From $40,000 a year", RoleText.Pay(new JobPayDto(40000m, null, "year", "At least $40,000")));
        Assert.Equal("From $40,000 a year", RoleText.Pay(new JobPayDto(40000m, null, "year", "$40,000+")));
        // "from" only says floor when there is no upper figure.
        Assert.Equal("$40,000 to $45,000 a year", RoleText.Pay(new JobPayDto(40000m, 45000m, "year", "from $40,000 to $45,000")));
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("  ", null)]
    [InlineData("$52,000 to $60,000 a year", null)]
    [InlineData("Salary range: $34-$40 per hour", null)]
    [InlineData("$52,000 to $60,000, depending on experience", "Depending on experience")]
    [InlineData("$45k plus a housing allowance", "Plus a housing allowance")]
    [InlineData("$52,000 a year depending on experience", "Depending on experience")]
    [InlineData("$52,000 base, with $5,000 toward housing", "$52,000 base, with $5,000 toward housing")]
    [InlineData("To be agreed with the elders", "To be agreed with the elders")]
    public void The_employers_own_pay_sentence_is_cut_to_what_it_adds_to_the_figures(string? text, string? expected) =>
        Assert.Equal(expected, RoleText.PayQualifier(new JobPayDto(1m, null, "year", text)));

    [Fact]
    public void A_role_with_no_pay_has_no_pay_sentence() => Assert.Null(RoleText.PayQualifier(null));

    [Fact]
    public void Dates_are_in_US_order() => Assert.Equal("December 5, 2026", RoleText.Date(new DateOnly(2026, 12, 5)));

    [Theory]
    [InlineData("Four Mile Run Baptist Church", "Arlington", "VA", "Four Mile Run Baptist Church, Arlington,\u00a0VA")]
    [InlineData("Calvary Chapel of Ashburn", "Ashburn", "VA", "Calvary Chapel of Ashburn, Ashburn,\u00a0VA")]
    [InlineData("Grace Church Arlington VA", "Arlington", "VA", "Grace Church Arlington VA, Arlington,\u00a0VA")]
    public void The_town_is_printed_even_when_the_name_carries_it(string employer, string town, string state, string expected)
    {
        var role = RoleFixtures.Role();
        role = role with
        {
            Employer = role.Employer with { Name = employer },
            Place = new JobPlaceDto(town, state, 38.88, -77.1, null, null, null, 38.88, -77.1),
        };

        Assert.Equal(expected, RoleText.Who(role));
    }

    [Fact]
    public void A_town_and_its_state_are_held_together_by_a_no_break_space() =>
        Assert.Equal("Glen Allen,\u00a0VA", RoleText.TownState("Glen Allen", "VA"));

    [Fact]
    public void A_remote_role_says_so_with_its_head_office_when_it_names_one()
    {
        Assert.Equal("Four Mile Run Baptist Church. Remote.", RoleText.Who(RoleFixtures.Remote()));
        Assert.Equal(
            "Four Mile Run Baptist Church. Remote, head office in Louisville,\u00a0KY.",
            RoleText.Who(RoleFixtures.Remote(new JobPlaceDto("Louisville", "KY", 38.25, -85.76, null, null, null, 38.25, -85.76))));
    }

    [Theory]
    [InlineData("partTime", 20, "Part-time, 20 hours a week")]
    [InlineData("contract", 1, "Contract, 1 hour a week")]
    [InlineData("partTime", null, "Part-time")]
    [InlineData("fullTime", 40, "Full-time")]
    public void The_employment_fact_carries_the_hours_except_for_full_time(string employment, int? hours, string expected) =>
        Assert.Equal(expected, RoleText.EmploymentFact(employment, hours));

    [Theory]
    [InlineData("20 hours a week.", 20, null)]
    [InlineData("20 hrs/week", 20, null)]
    [InlineData("20 hours a week, Sundays included.", 20, "20 hours a week, Sundays included.")]
    [InlineData("25 hours a week.", 20, "25 hours a week.")]
    [InlineData("120 hours a week", 20, "120 hours a week")]
    [InlineData("Sundays and Wednesday nights.", 20, "Sundays and Wednesday nights.")]
    [InlineData("20 hours a week.", null, "20 hours a week.")]
    [InlineData("  ", 20, null)]
    public void An_hours_note_that_only_repeats_the_figure_is_not_printed_again(string note, int? hours, string? expected) =>
        Assert.Equal(expected, RoleText.HoursNote(note, hours));

}
