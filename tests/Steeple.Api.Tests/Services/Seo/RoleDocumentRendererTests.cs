using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;

namespace Steeple.Api.Tests.Services.Seo;

/// <summary>
/// The job board's role page as a crawler receives it (docs/contracts/seo.md, Role pages): what
/// the head says, the <c>JobPosting</c> block, the role in words before any script, and the
/// frame the job site's app starts on.
/// </summary>
public class RoleDocumentRendererTests
{
    private const string RoleUrl = "https://steeple.test/role/" + RoleFixtures.Slug;

    [Fact]
    public void The_head_names_the_role_its_employer_and_its_town()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());

        Assert.Equal("Youth Minister at Four Mile Run Baptist Church, Arlington, VA | Steeple", RoleFixtures.Title(html));
        Assert.Equal(
            "Youth Minister at Four Mile Run Baptist Church in Arlington, VA. Full-time, $52,000 to $60,000 a year. Closes December 15, 2026.",
            SeoFixtures.MetaName(html, "description"));
        Assert.Equal(RoleUrl, SeoFixtures.Canonical(html));
        Assert.Equal("index,follow", SeoFixtures.MetaName(html, "robots"));
        Assert.Equal("website", SeoFixtures.MetaProperty(html, "og:type"));
        Assert.Equal("Steeple", SeoFixtures.MetaProperty(html, "og:site_name"));
        Assert.Equal(RoleFixtures.Title(html), SeoFixtures.MetaProperty(html, "og:title"));
        Assert.Equal(SeoFixtures.MetaName(html, "description"), SeoFixtures.MetaProperty(html, "og:description"));
        Assert.Equal(RoleUrl, SeoFixtures.MetaProperty(html, "og:url"));
        Assert.Equal("summary", SeoFixtures.MetaName(html, "twitter:card"));
    }

    [Fact]
    public void Hours_a_week_join_the_employment_fact_and_a_note_that_repeats_them_is_dropped()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role() with
        {
            Employment = "partTime",
            HoursPerWeek = 20,
            HoursNote = "20 hours a week.",
        });

        var text = Regex.Replace(RoleFixtures.VisibleText(html), @"\s+", " ");
        Assert.Contains("Employment Part-time, 20 hours a week Closes", text, StringComparison.Ordinal);
        Assert.DoesNotContain("“20 hours a week.”", text, StringComparison.Ordinal);
        Assert.Contains("Part-time, 20 hours a week, $52,000", SeoFixtures.MetaName(html, "description"), StringComparison.Ordinal);
        var posting = RoleFixtures.Posting(html);
        Assert.Equal("20 hours a week", posting.GetProperty("workHours").GetString());
        Assert.DoesNotContain("20 hours a week.", posting.GetProperty("description").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public void A_full_time_role_never_prints_hours()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role() with { HoursPerWeek = 40 });

        Assert.DoesNotContain("hours a week", RoleFixtures.VisibleText(html), StringComparison.Ordinal);
        Assert.False(RoleFixtures.Posting(html).TryGetProperty("workHours", out _));
    }

    [Fact]
    public void A_remote_role_says_remote_where_the_town_would_be()
    {
        var html = RoleFixtures.Render(RoleFixtures.Remote(new JobPlaceDto("Louisville", "KY", 38.25, -85.76, null, null, null, 38.25, -85.76)));

        Assert.Equal("Youth Minister at Four Mile Run Baptist Church, Remote | Steeple", RoleFixtures.Title(html));
        Assert.StartsWith(
            "Youth Minister at Four Mile Run Baptist Church. Remote, full-time. Lead our ministry",
            SeoFixtures.MetaName(html, "description"),
            StringComparison.Ordinal);
        Assert.Contains("Four Mile Run Baptist Church. Remote, head office in Louisville,\u00a0KY.", RoleFixtures.VisibleText(html), StringComparison.Ordinal);
    }

    [Fact]
    public void A_description_is_one_line_cut_at_a_word_within_the_length_search_results_show()
    {
        var role = RoleFixtures.Role() with
        {
            Pay = null,
            ClosingDate = null,
            Summary = "Lead our ministry to about forty students.\n\n" + string.Join(' ', Enumerable.Repeat("Teach and plan retreats", 20)),
        };

        var description = RoleDocumentRenderer.RoleDescription(role);

        Assert.InRange(description.Length, 100, 160);
        Assert.DoesNotContain('\n', description);
        Assert.StartsWith("Youth Minister at Four Mile Run Baptist Church in Arlington, VA. Full-time. Lead our ministry", description, StringComparison.Ordinal);
    }

    [Fact]
    public void The_canonical_follows_the_public_base_while_the_entry_files_stay_at_the_root()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role(), PublicBase.Parse("https://jobs.example.com"));

        Assert.Equal("https://jobs.example.com/role/" + RoleFixtures.Slug, SeoFixtures.Canonical(html));
        Assert.Contains("<base href=\"/\">", html, StringComparison.Ordinal);
        Assert.Contains("<link rel=\"stylesheet\" href=\"/app.css\">", html, StringComparison.Ordinal);
        Assert.Contains("<script type=\"module\" src=\"/app.js\"></script>", html, StringComparison.Ordinal);
    }

    [Fact]
    public void The_structured_data_carries_every_property_Google_requires_of_a_job_posting()
    {
        // Required as read on 21 November 2026 (docs/contracts/seo.md, Role pages): datePosted,
        // description, hiringOrganization, jobLocation and title.
        var posting = RoleFixtures.Posting(RoleFixtures.Render(RoleFixtures.Role()));

        Assert.Equal("https://schema.org", posting.GetProperty("@context").GetString());
        Assert.Equal("JobPosting", posting.GetProperty("@type").GetString());
        Assert.Equal("Youth Minister", posting.GetProperty("title").GetString());
        Assert.Equal("2026-11-20T14:30:00Z", posting.GetProperty("datePosted").GetString());
        var description = posting.GetProperty("description").GetString()!;
        Assert.StartsWith("<p>Lead our ministry", description, StringComparison.Ordinal);
        Assert.NotEqual(posting.GetProperty("title").GetString(), description);
        var organization = posting.GetProperty("hiringOrganization");
        Assert.Equal("Organization", organization.GetProperty("@type").GetString());
        Assert.Equal("Four Mile Run Baptist Church", organization.GetProperty("name").GetString());
        var address = posting.GetProperty("jobLocation").GetProperty("address");
        Assert.Equal("Place", posting.GetProperty("jobLocation").GetProperty("@type").GetString());
        Assert.Equal("PostalAddress", address.GetProperty("@type").GetString());
        Assert.Equal("Arlington", address.GetProperty("addressLocality").GetString());
        Assert.Equal("VA", address.GetProperty("addressRegion").GetString());
        Assert.Equal("US", address.GetProperty("addressCountry").GetString());
    }

    [Fact]
    public void A_remote_role_meets_the_requirement_with_telecommute_and_where_applicants_may_live()
    {
        // Google: jobLocation is not required for a fully remote job that states applicantLocationRequirements.
        foreach (var office in new[] { null, new JobPlaceDto("Louisville", "KY", 38.25, -85.76, null, null, null, 38.25, -85.76) })
        {
            var posting = RoleFixtures.Posting(RoleFixtures.Render(RoleFixtures.Remote(office)));

            foreach (var required in new[] { "datePosted", "description", "hiringOrganization", "title" })
            {
                Assert.True(posting.TryGetProperty(required, out _), required);
            }

            Assert.False(posting.TryGetProperty("jobLocation", out _));
            Assert.Equal("TELECOMMUTE", posting.GetProperty("jobLocationType").GetString());
            Assert.Equal("Country", posting.GetProperty("applicantLocationRequirements").GetProperty("@type").GetString());
            Assert.Equal("USA", posting.GetProperty("applicantLocationRequirements").GetProperty("name").GetString());
            Assert.Contains("<p>This role is remote.</p>", posting.GetProperty("description").GetString(), StringComparison.Ordinal);
        }
    }

    [Fact]
    public void A_placed_role_is_not_marked_remote()
    {
        var posting = RoleFixtures.Posting(RoleFixtures.Render(RoleFixtures.Role()));

        Assert.False(posting.TryGetProperty("jobLocationType", out _));
        Assert.False(posting.TryGetProperty("applicantLocationRequirements", out _));
    }

    [Fact]
    public void Stated_pay_is_a_range_in_dollars_by_its_period()
    {
        var salary = RoleFixtures.Posting(RoleFixtures.Render(RoleFixtures.Role())).GetProperty("baseSalary");

        Assert.Equal("MonetaryAmount", salary.GetProperty("@type").GetString());
        Assert.Equal("USD", salary.GetProperty("currency").GetString());
        var value = salary.GetProperty("value");
        Assert.Equal("QuantitativeValue", value.GetProperty("@type").GetString());
        Assert.Equal(52000m, value.GetProperty("minValue").GetDecimal());
        Assert.Equal(60000m, value.GetProperty("maxValue").GetDecimal());
        Assert.Equal("YEAR", value.GetProperty("unitText").GetString());
        Assert.False(value.TryGetProperty("value", out _));
    }

    [Theory]
    [InlineData("hour", "HOUR")]
    [InlineData("month", "MONTH")]
    public void A_single_figure_is_one_value(string period, string unit)
    {
        var role = RoleFixtures.Role() with { Pay = new JobPayDto(18.5m, null, period, null) };

        var value = RoleFixtures.Posting(RoleFixtures.Render(role)).GetProperty("baseSalary").GetProperty("value");

        Assert.Equal(18.5m, value.GetProperty("value").GetDecimal());
        Assert.Equal(unit, value.GetProperty("unitText").GetString());
        Assert.False(value.TryGetProperty("minValue", out _));
        Assert.False(value.TryGetProperty("maxValue", out _));
    }

    [Fact]
    public void A_role_that_states_no_pay_claims_no_salary()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role() with { Pay = null });

        Assert.False(RoleFixtures.Posting(html).TryGetProperty("baseSalary", out _));
        Assert.Contains("Not stated", RoleFixtures.VisibleText(html), StringComparison.Ordinal);
    }

    [Fact]
    public void The_posting_is_valid_through_the_instant_the_role_leaves_the_board()
    {
        var closing = RoleFixtures.Render(RoleFixtures.Role());
        var untilFilled = RoleFixtures.Render(RoleFixtures.Role() with { ClosingDate = null, NoClosingDate = true });

        Assert.Equal("2026-12-16T05:00:00Z", RoleFixtures.Posting(closing).GetProperty("validThrough").GetString());
        Assert.Equal("2026-12-16T05:00:00Z", RoleFixtures.Posting(untilFilled).GetProperty("validThrough").GetString());
        Assert.Contains("December 15, 2026", RoleFixtures.VisibleText(closing), StringComparison.Ordinal);
        Assert.Contains("Open until filled", RoleFixtures.VisibleText(untilFilled), StringComparison.Ordinal);
        Assert.DoesNotContain("Closes", SeoFixtures.MetaName(untilFilled, "description"), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("fullTime", "FULL_TIME")]
    [InlineData("partTime", "PART_TIME")]
    [InlineData("bivocational", "PART_TIME")]
    [InlineData("interim", "TEMPORARY")]
    [InlineData("contract", "CONTRACTOR")]
    [InlineData("somethingNew", "OTHER")]
    public void Employment_is_one_of_the_values_Google_reads(string token, string expected)
    {
        var posting = RoleFixtures.Posting(RoleFixtures.Render(RoleFixtures.Role() with { Employment = token }));

        Assert.Equal(expected, posting.GetProperty("employmentType").GetString());
    }

    [Fact]
    public void The_posting_names_itself_by_the_canonical_address_and_says_applying_happens_here()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());
        var posting = RoleFixtures.Posting(html);

        Assert.Equal(SeoFixtures.Canonical(html), posting.GetProperty("url").GetString());
        Assert.True(posting.GetProperty("directApply").GetBoolean());
        Assert.Equal(RoleFixtures.Slug, posting.GetProperty("identifier").GetProperty("value").GetString());
        Assert.Equal("https://www.example.org/four-mile-run", posting.GetProperty("hiringOrganization").GetProperty("sameAs").GetString());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("example.org")]
    [InlineData("javascript:alert(1)")]
    public void A_website_that_is_not_a_web_address_is_left_out(string? website)
    {
        var role = RoleFixtures.Role();
        var posting = RoleFixtures.Posting(RoleFixtures.Render(role with { Employer = role.Employer with { Website = website } }));

        Assert.False(posting.GetProperty("hiringOrganization").TryGetProperty("sameAs", out _));
    }

    [Fact]
    public void The_employers_website_ends_the_about_block_as_a_link_that_reads_as_its_host()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());

        Assert.Contains(
            "<h2 class=\"js-h2\">About Four Mile Run Baptist Church</h2><p>A congregation of about 300 in south Arlington.</p>"
            + "<p class=\"js-role__site\"><a href=\"https://www.example.org/four-mile-run\" rel=\"noopener nofollow\">example.org</a></p>",
            html,
            StringComparison.Ordinal);
    }

    [Fact]
    public void A_website_without_a_few_lines_about_the_employer_is_an_about_block_of_its_own()
    {
        var role = RoleFixtures.Role();

        var html = RoleFixtures.Render(role with { Employer = role.Employer with { About = null, Website = "http://Grace.Example.org/?a=1&b=2" } });

        Assert.Contains(
            "<h2 class=\"js-h2\">About Four Mile Run Baptist Church</h2>"
            + "<p class=\"js-role__site\"><a href=\"http://Grace.Example.org/?a=1&amp;b=2\" rel=\"noopener nofollow\">grace.example.org</a></p>",
            html,
            StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("example.org")]
    [InlineData("javascript:alert(1)")]
    [InlineData("data:text/html,<script>alert(1)</script>")]
    public void An_employer_with_neither_about_nor_a_web_address_has_no_about_block(string? website)
    {
        var role = RoleFixtures.Role();

        var html = RoleFixtures.Render(role with { Employer = role.Employer with { About = null, Website = website } });

        Assert.DoesNotContain("About Four Mile Run", html, StringComparison.Ordinal);
        Assert.DoesNotContain("js-role__site", html, StringComparison.Ordinal);
    }

    [Fact]
    public void The_description_is_the_one_description_as_paragraphs_and_lists_with_the_hours()
    {
        var role = RoleFixtures.Role() with { Summary = "First line.\n- one\n- two\nLast line." };

        var description = RoleFixtures.Posting(RoleFixtures.Render(role)).GetProperty("description").GetString();

        Assert.Equal(
            "<p>First line.</p><ul><li>one</li><li>two</li></ul><p>Last line.</p>"
            + "<p>Sundays and Wednesday nights.</p>",
            description);
    }

    [Theory]
    [InlineData("Lead us.\nResponsibilities:\n- one\n- two", "<p>Lead us.</p><h3>Responsibilities</h3><ul><li>one</li><li>two</li></ul>")]
    [InlineData("Lead us.\nWhat you will do\n\n- one", "<p>Lead us.</p><h3>What you will do</h3><ul><li>one</li></ul>")]
    [InlineData("Lead us.\nYou will do these things.\n- one", "<p>Lead us.</p><p>You will do these things.</p><ul><li>one</li></ul>")]
    [InlineData("Lead us.\nBenefits\nHealth cover.", "<p>Lead us.</p><p>Benefits</p><p>Health cover.</p>")]
    [InlineData("Lead us.\nDuties\n1. one\n2) two", "<p>Lead us.</p><h3>Duties</h3><ul><li>one</li><li>two</li></ul>")]
    [InlineData("Lead us.\nBenefits:\n• one", "<p>Lead us.</p><h3>Benefits</h3><ul><li>one</li></ul>")]
    [InlineData("Lead us.\nYou will do these things.\n* one", "<p>Lead us.</p><p>You will do these things.</p><ul><li>one</li></ul>")]
    [InlineData("Lead us.\nQualifications\n-No space after the dash\n- A space", "<p>Lead us.</p><h3>Qualifications</h3><ul><li>No space after the dash</li><li>A space</li></ul>")]
    public void A_short_line_just_above_a_list_is_its_heading(string summary, string expected)
    {
        var role = RoleFixtures.Role() with { Summary = summary, HoursNote = null };

        var description = RoleFixtures.Posting(RoleFixtures.Render(role)).GetProperty("description").GetString();

        Assert.Equal(expected, description);
    }

    [Theory]
    [InlineData("Lead us.\nDuties\n- one\n\nBenefits\nHealth cover.", "<p>Lead us.</p><h3>Duties</h3><ul><li>one</li></ul><h3>Benefits</h3><p>Health cover.</p>")]
    [InlineData("Lead us.\nDuties\n- one\nBenefits:\nHealth cover.", "<p>Lead us.</p><h3>Duties</h3><ul><li>one</li></ul><h3>Benefits</h3><p>Health cover.</p>")]
    [InlineData("Lead us.\nDuties\n- one\n\nHealth cover.\nShort line\nMore.", "<p>Lead us.</p><h3>Duties</h3><ul><li>one</li></ul><p>Health cover.</p><p>Short line</p><p>More.</p>")]
    [InlineData("Lead us.\nDuties\n- one\n\nForty-one characters make this line too long\nMore.", "<p>Lead us.</p><h3>Duties</h3><ul><li>one</li></ul><p>Forty-one characters make this line too long</p><p>More.</p>")]
    [InlineData("Lead us.\nDuties\n- one\n\nCome and see!\nMore.", "<p>Lead us.</p><h3>Duties</h3><ul><li>one</li></ul><p>Come and see!</p><p>More.</p>")]
    [InlineData("Lead us.\nDuties\n- one\n\nGod bless", "<p>Lead us.</p><h3>Duties</h3><ul><li>one</li></ul><p>God bless</p>")]
    [InlineData("Benefits\n\nHealth cover.\n\nPerks\nA parsonage.", "<p>Benefits</p><p>Health cover.</p><p>Perks</p><p>A parsonage.</p>")]
    public void In_a_text_with_a_list_heading_a_short_line_alone_above_a_paragraph_is_a_heading_too(string summary, string expected)
    {
        var role = RoleFixtures.Role() with { Summary = summary, HoursNote = null };

        var description = RoleFixtures.Posting(RoleFixtures.Render(role)).GetProperty("description").GetString();

        Assert.Equal(expected, description);
    }

    [Theory]
    [InlineData("- one")]
    [InlineData("– one")]
    [InlineData("— one")]
    [InlineData("• one")]
    [InlineData("· one")]
    [InlineData("* one")]
    [InlineData("1. one")]
    [InlineData("1) one")]
    [InlineData("12. one")]
    [InlineData("100) one")]
    [InlineData("   - one")]
    [InlineData("-\tone")]
    [InlineData("-   one")]
    [InlineData("-one")]
    [InlineData("–one")]
    public void A_line_that_starts_with_a_bullet_or_a_number_is_a_list_item_without_its_marker(string line)
    {
        var role = RoleFixtures.Role() with { Summary = "Lead us.\n" + line + "\nThanks.", HoursNote = null };

        var description = RoleFixtures.Posting(RoleFixtures.Render(role)).GetProperty("description").GetString();

        Assert.Equal("<p>Lead us.</p><ul><li>one</li></ul><p>Thanks.</p>", description);
    }

    [Fact]
    public void Bullets_and_numbers_in_a_run_are_one_list()
    {
        var role = RoleFixtures.Role() with { Summary = "- one\n• two\n3. three\n* four", HoursNote = null };

        var description = RoleFixtures.Posting(RoleFixtures.Render(role)).GetProperty("description").GetString();

        Assert.Equal("<ul><li>one</li><li>two</li><li>three</li><li>four</li></ul>", description);
    }

    [Theory]
    [InlineData("-")]
    [InlineData("•")]
    [InlineData("1.")]
    [InlineData("1.5 hours a week")]
    [InlineData("1,000 families")]
    [InlineData("1000. one")]
    [InlineData("2026) one")]
    [InlineData("Faith-based school")]
    [InlineData("*Starred* text")]
    [InlineData("Bring a list * or two")]
    [InlineData("a. one")]
    [InlineData("١. one")]
    public void A_line_that_only_looks_like_an_item_is_a_paragraph(string line)
    {
        var role = RoleFixtures.Role() with { Summary = "Lead us.\n" + line, HoursNote = null };

        var description = RoleFixtures.Posting(RoleFixtures.Render(role)).GetProperty("description").GetString();

        Assert.Equal("<p>Lead us.</p><p>" + line + "</p>", description);
    }

    [Fact]
    public void The_day_the_role_was_posted_is_a_fact_after_its_closing_date_and_not_a_line_at_its_foot()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());

        Assert.Contains(
            "<dt>Closes</dt><dd><span class=\"js-fact__value\">December 15, 2026</span></dd></div>"
            + "<div class=\"js-fact\"><dt>Posted</dt><dd><span class=\"js-fact__value\">November 20, 2026</span></dd></div>"
            + "<div class=\"js-fact\"><dt>Tradition</dt>",
            html,
            StringComparison.Ordinal);
        Assert.DoesNotContain("js-role__posted", html, StringComparison.Ordinal);
        Assert.DoesNotContain("Posted November", RoleFixtures.VisibleText(html), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("VA", false, "Virginia, DC and Maryland")]
    [InlineData("DC", false, "Virginia, DC and Maryland")]
    [InlineData("KY", false, "United States")]
    [InlineData("KY", true, "Virginia, DC and Maryland")]
    public void The_phone_back_link_names_the_board_the_app_opens_the_role_on(string state, bool remote, string name)
    {
        var place = new JobPlaceDto("Somewhere", state, 38, -78, null, null, null, 38, -78);
        var role = remote ? RoleFixtures.Remote(place) : RoleFixtures.Role() with { Place = place };

        var html = RoleFixtures.Render(role);

        Assert.Contains($"<span class=\"js-back__phone\"><svg class=\"js-ico-back\"", html, StringComparison.Ordinal);
        Assert.Equal(name, Regex.Match(html, "<span class=\"js-back__phone\"><svg[^>]*>.*?</svg><span>([^<]*)</span>").Groups[1].Value);
        Assert.DoesNotContain("All roles", html, StringComparison.Ordinal);
    }

    [Fact]
    public void No_role_page_prints_a_statement_or_a_control_to_open()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());

        Assert.DoesNotContain("<details", html, StringComparison.Ordinal);
        Assert.DoesNotContain("js-statement", html, StringComparison.Ordinal);
        Assert.DoesNotContain("js-quote", html, StringComparison.Ordinal);
        Assert.DoesNotContain("Applicants must agree", html, StringComparison.Ordinal);
    }

    [Fact]
    public void A_role_with_a_street_address_prints_it_whole_as_the_first_fact_and_in_its_structured_data()
    {
        var role = RoleFixtures.Role();
        var html = RoleFixtures.Render(role with
        {
            Place = new JobPlaceDto("Leesburg", "VA", 39.1154, -77.5653, "dc-metro", "25 W Market St", "20176", 39.116, -77.564),
        });

        Assert.Equal("Location", FactLabels(html)[0]);
        Assert.Contains(
            "<div class=\"js-fact\"><dt>Location</dt><dd><span class=\"js-fact__value\">25 W Market St, Leesburg,&#xA0;VA&#xA0;20176</span></dd></div>",
            html,
            StringComparison.Ordinal);
        Assert.Contains("<p class=\"js-role__who\">Four Mile Run Baptist Church, Leesburg,&#xA0;VA</p>", html, StringComparison.Ordinal);
        var address = RoleFixtures.Posting(html).GetProperty("jobLocation").GetProperty("address");
        Assert.Equal(
            ["@type", "streetAddress", "addressLocality", "addressRegion", "postalCode", "addressCountry"],
            address.EnumerateObject().Select(p => p.Name));
        Assert.Equal(
            ("25 W Market St", "Leesburg", "VA", "20176"),
            (address.GetProperty("streetAddress").GetString(), address.GetProperty("addressLocality").GetString(),
                address.GetProperty("addressRegion").GetString(), address.GetProperty("postalCode").GetString()));
    }

    [Fact]
    public void A_role_placed_by_its_town_alone_has_no_location_fact_and_no_street_in_its_structured_data()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());

        Assert.DoesNotContain("<dt>Location</dt>", html, StringComparison.Ordinal);
        Assert.Equal(
            ["@type", "addressLocality", "addressRegion", "addressCountry"],
            RoleFixtures.Posting(html).GetProperty("jobLocation").GetProperty("address").EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public void A_remote_role_with_an_address_keeps_it_off_the_page()
    {
        var html = RoleFixtures.Render(RoleFixtures.Remote(
            new JobPlaceDto("Louisville", "KY", 38.2, -85.7, null, "1 Main St", "40202", 38.25, -85.76)));

        Assert.DoesNotContain("<dt>Location</dt>", html, StringComparison.Ordinal);
        Assert.DoesNotContain("1 Main St", RoleFixtures.VisibleText(html), StringComparison.Ordinal);
    }

    [Fact]
    public void Closes_and_tradition_are_rows_only_when_given_while_pay_still_says_it_is_not_stated()
    {
        var role = RoleFixtures.Role();
        var full = RoleFixtures.Render(role);
        var bare = RoleFixtures.Render(role with
        {
            Pay = null,
            ClosingDate = null,
            NoClosingDate = false,
            Employer = role.Employer with { Tradition = null },
        });
        var untilFilled = RoleFixtures.Render(role with { ClosingDate = null, NoClosingDate = true });

        Assert.Equal(["Pay", "Employment", "Closes", "Posted", "Tradition"], FactLabels(full));
        Assert.Equal(["Pay", "Employment", "Posted"], FactLabels(bare));
        Assert.Contains("<dt>Pay</dt><dd><span class=\"js-fact__value is-none\">Not stated</span>", bare, StringComparison.Ordinal);
        Assert.Single(Regex.Matches(RoleFixtures.VisibleText(bare), "Not stated"));
        Assert.Contains("<dt>Closes</dt><dd><span class=\"js-fact__value\">Open until filled</span>", untilFilled, StringComparison.Ordinal);

        var unstated = RoleFixtures.Render(role with { ClosingDate = null, Employer = role.Employer with { Tradition = null } });
        Assert.Equal(RoleFixtures.Posting(full).GetRawText(), RoleFixtures.Posting(unstated).GetRawText());
    }

    private static string[] FactLabels(string html) =>
        Regex.Matches(html, "<div class=\"js-fact\"><dt>([^<]*)</dt>").Select(match => match.Groups[1].Value).ToArray();

    [Fact]
    public void Housing_that_comes_with_the_role_is_provided()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role() with { Housing = true });

        Assert.Contains("<dt>Housing</dt><dd><span class=\"js-fact__value\">Provided</span></dd>", html, StringComparison.Ordinal);
    }

    [Fact]
    public void The_apply_button_says_apply_and_nothing_explains_it()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());

        Assert.Contains($"href=\"/role/{RoleFixtures.Slug}/apply\">Apply</a>", html, StringComparison.Ordinal);
        Assert.DoesNotContain("js-act__next", html, StringComparison.Ordinal);
        Assert.DoesNotContain("You sign in", html, StringComparison.Ordinal);
        Assert.DoesNotContain("Apply on Steeple", html, StringComparison.Ordinal);
    }

    [Fact]
    public void The_head_is_the_panels_title_employer_line_and_apply_before_the_facts()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());
        var top = RoleFixtures.Between(html, "<div class=\"js-role__top\">", "<div class=\"js-role__cols\">");

        Assert.StartsWith("<div class=\"js-backrow\"><a class=\"js-back\" href=\"/\"><span class=\"js-back__phone\">", top, StringComparison.Ordinal);
        Assert.Contains("<span class=\"js-back__desk\"><svg class=\"js-ico-x\"", top, StringComparison.Ordinal);
        var order = new[]
        {
            "<h1 class=\"js-role__title\">Youth Minister</h1>",
            "<p class=\"js-role__who\">",
            $"<div class=\"js-act__row js-role__acts\"><a class=\"pill pill--primary js-apply\" href=\"/role/{RoleFixtures.Slug}/apply\">Apply</a>"
                + "<button type=\"button\" class=\"pill js-pill js-pill--said js-share\"><span aria-live=\"polite\">Copy link</span></button></div>",
        }.Select(part => top.IndexOf(part, StringComparison.Ordinal)).ToList();
        Assert.All(order, at => Assert.True(at >= 0));
        Assert.Equal(order.Order().ToList(), order);
        Assert.True(html.IndexOf("js-role__acts", StringComparison.Ordinal) < html.IndexOf("<dl class=\"js-facts\">", StringComparison.Ordinal));
    }

    [Fact]
    public void A_phone_finds_the_facts_under_the_head_the_share_button_and_the_map_under_them_and_apply_pinned_at_the_foot()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());

        Assert.Contains("</div><div class=\"js-role__cols\"><div class=\"js-role__main\"><dl class=\"js-facts\">", html, StringComparison.Ordinal);
        Assert.Contains(
            "</dl><div class=\"js-act\"><div class=\"js-act__row\"><button type=\"button\" class=\"pill js-pill js-pill--said js-share\">"
            + "<span aria-live=\"polite\">Share</span></button><a class=\"js-textbtn js-near\" href=\"/?at=near:town:arlington-va&amp;around="
            + RoleFixtures.Slug + "&amp;view=map\">Show on the map</a></div></div>",
            html,
            StringComparison.Ordinal);
        Assert.Contains(
            $"</div><div class=\"js-stick\"><a class=\"pill pill--primary pill--wide\" href=\"/role/{RoleFixtures.Slug}/apply\">Apply</a></div></article>",
            html,
            StringComparison.Ordinal);
    }

    [Fact]
    public void A_remote_role_has_no_way_to_the_map()
    {
        var html = RoleFixtures.Render(RoleFixtures.Remote());

        Assert.DoesNotContain("js-near", html, StringComparison.Ordinal);
        Assert.Contains("<div class=\"js-role__cols\"><div class=\"js-role__main\">", html, StringComparison.Ordinal);
    }

    [Fact]
    public void The_role_is_in_the_document_in_words_before_any_script_runs()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());
        var text = RoleFixtures.VisibleText(html);

        foreach (var words in new[]
                 {
                     "Youth Minister", "Four Mile Run Baptist Church, Arlington,\u00a0VA", "$52,000 to $60,000 a year",
                     "Depending on experience", "Full-time", "“Sundays and Wednesday nights.”",
                     "December 15, 2026", "Southern Baptist", "Apply",
                     "Lead our ministry to about forty students", "Teach on Wednesday nights",
                     "About Four Mile Run Baptist Church", "A congregation of about 300",
                     "Health plan and four weeks of leave.", "November 20, 2026",
                 })
        {
            Assert.Contains(words, text, StringComparison.Ordinal);
        }

        Assert.Contains($"<a class=\"pill pill--primary js-apply\" href=\"/role/{RoleFixtures.Slug}/apply\">", html, StringComparison.Ordinal);
        Assert.Contains("<a class=\"js-back\" href=\"/\">", html, StringComparison.Ordinal);
        Assert.Equal(1, SeoFixtures.Count(html, "<h1"));
    }

    [Fact]
    public void Text_an_employer_typed_is_text_everywhere_it_is_printed()
    {
        const string hostile = "Pastor <script>alert(1)</script> & </script><img src=x onerror=alert(2)>";
        var role = RoleFixtures.Role();
        role = role with
        {
            Title = hostile,
            Summary = hostile + "\n- " + hostile,
            HoursNote = hostile,
            Pay = role.Pay! with { Text = hostile + " and more words here" },
            Employer = role.Employer with { Name = "Grace & Truth <b>Church</b>", About = hostile, Tradition = hostile },
        };

        var html = RoleFixtures.Render(role);

        // The page's own scripts, and nothing an employer wrote, are the only script tags.
        Assert.Equal(4, Regex.Matches(html, "<script").Count);
        Assert.Equal(4, Regex.Matches(html, "</script").Count);
        Assert.DoesNotContain("<img", html, StringComparison.Ordinal);
        Assert.DoesNotContain("<b>", html, StringComparison.Ordinal);
        Assert.Contains(hostile, RoleFixtures.VisibleText(html), StringComparison.Ordinal);
        Assert.Equal(hostile, RoleFixtures.Posting(html).GetProperty("title").GetString());
        Assert.Equal(hostile, RoleFixtures.Bootstrap(html).GetProperty("title").GetString());
        Assert.Equal("Grace & Truth <b>Church</b>", RoleFixtures.Posting(html).GetProperty("hiringOrganization").GetProperty("name").GetString());
        // The description is markup to its reader, so the employer's text is escaped inside it too.
        Assert.DoesNotContain("<script", RoleFixtures.Posting(html).GetProperty("description").GetString(), StringComparison.Ordinal);
        Assert.StartsWith("Pastor <script>alert(1)</script> & </script>", System.Net.WebUtility.HtmlDecode(SeoFixtures.MetaName(html, "description")), StringComparison.Ordinal);
    }

    [Fact]
    public void An_address_someone_wrote_into_the_text_is_printed_and_never_made_a_link()
    {
        var role = RoleFixtures.Role() with
        {
            Summary = "Write to pastor.search@example.org or see https://www.example.org/apply for the profile.",
        };

        var html = RoleFixtures.Render(role);
        var links = Regex.Matches(html, "<a [^>]*href=\"([^\"]*)\"").Select(match => match.Groups[1].Value).ToList();

        Assert.Contains("Write to pastor.search@example.org or see https://www.example.org/apply", RoleFixtures.VisibleText(html), StringComparison.Ordinal);
        Assert.Equal(
            ["/", $"/role/{RoleFixtures.Slug}/apply", $"/?at=near:town:arlington-va&amp;around={RoleFixtures.Slug}&amp;view=map",
             "https://www.example.org/four-mile-run", $"/role/{RoleFixtures.Slug}/apply"],
            links);
        Assert.DoesNotContain("mailto:", html, StringComparison.Ordinal);
        Assert.DoesNotContain("<a", RoleFixtures.Posting(html).GetProperty("description").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public void The_app_is_handed_the_role_exactly_as_the_wire_carries_it()
    {
        var role = RoleFixtures.Role();

        var handed = RoleFixtures.Bootstrap(RoleFixtures.Render(role));

        var wire = JsonSerializer.SerializeToElement(role, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.Equal(wire.GetRawText(), handed.GetRawText());
        Assert.Equal(
            ["slug", "title", "employer", "roleType", "employment", "hoursNote", "hoursPerWeek", "place", "isRemote", "pay",
                "housing", "closingDate", "noClosingDate", "publishedAtUtc", "summary", "extra"],
            handed.EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public void The_frame_is_the_job_sites_own_with_the_role_panel_open()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());
        var index = File.ReadAllText(Path.Combine(RepositoryRoot(), "src", "Steeple.Jobs.Web", "index.html"));

        // Every element index.html gives the app is in the page, same tag, id and classes, in the same order.
        var frame = Regex.Matches(index, "<(\\w+) class=\"([^\"]+)\" id=\"([^\"]+)\"")
            .Select(match => (Tag: match.Groups[1].Value, Classes: match.Groups[2].Value, Id: match.Groups[3].Value))
            .ToList();
        Assert.Equal(12, frame.Count);
        var at = 0;
        foreach (var element in frame)
        {
            var found = html.IndexOf($"<{element.Tag} class=\"{element.Classes}\" id=\"{element.Id}\"", at, StringComparison.Ordinal);
            Assert.True(found >= at, $"#{element.Id} is missing or out of order");
            at = found + 1;
        }

        Assert.Contains("<html lang=\"en\" class=\"js-root\">", index, StringComparison.Ordinal);
        Assert.Contains("<html lang=\"en\" class=\"js-root\">", html, StringComparison.Ordinal);
        Assert.Contains("<base href=\"/\">", index, StringComparison.Ordinal);
        Assert.Contains("<div id=\"js\" class=\"js\" data-screen=\"browse\" data-view=\"list\" data-pane=\"left\">", index, StringComparison.Ordinal);
        Assert.Contains(
            "<div id=\"js\" class=\"js\" data-screen=\"browse\" data-view=\"list\" data-pane=\"right\" data-sheet=\"1\" data-kind=\"role\" data-board=\"loading\">",
            html,
            StringComparison.Ordinal);
        Assert.Contains("<div class=\"js-sheet\" id=\"js-sheet\" data-key=\"printed-role\">", html, StringComparison.Ordinal);
        Assert.Contains($"<article class=\"js-role\" data-role=\"{RoleFixtures.Slug}\">", html, StringComparison.Ordinal);
        Assert.True(html.IndexOf("<base href=\"/\">", StringComparison.Ordinal) < html.IndexOf("<link", StringComparison.Ordinal));
        Assert.True(html.IndexOf("</article>", StringComparison.Ordinal) < html.IndexOf("<script type=\"module\"", StringComparison.Ordinal));
    }

    [Fact]
    public void The_one_inline_script_runs_before_anything_paints_and_reads_only_the_signed_in_flag()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());

        var inline = Regex.Matches(html, "<script>(.*?)</script>").Select(match => match.Groups[1].Value).ToList();
        Assert.Equal([RoleDocumentRenderer.HoldScript], inline);
        Assert.True(html.IndexOf("<script>", StringComparison.Ordinal) < html.IndexOf("<link rel=\"stylesheet\"", StringComparison.Ordinal));
        Assert.True(html.IndexOf("<script>", StringComparison.Ordinal) < html.IndexOf("<body>", StringComparison.Ordinal));
        Assert.Equal(["steeple-jobs-signed-in"], Regex.Matches(RoleDocumentRenderer.HoldScript, "Storage\\.getItem\\('([^']+)'\\)").Select(match => match.Groups[1].Value));
        Assert.DoesNotMatch("token|profile|sessionStorage|setItem|removeItem|fetch|cookie", RoleDocumentRenderer.HoldScript);
        Assert.StartsWith("try{", RoleDocumentRenderer.HoldScript, StringComparison.Ordinal);
        Assert.EndsWith("}catch(e){}", RoleDocumentRenderer.HoldScript, StringComparison.Ordinal);
    }

    [Fact]
    public void The_job_sites_content_policy_allows_the_inline_script_by_its_hash_and_nothing_inline_besides()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());
        var nginx = File.ReadAllText(Path.Combine(RepositoryRoot(), "src", "Steeple.Jobs.Web", "nginx.conf"));

        var printed = Regex.Match(html, "<script>(.*?)</script>").Groups[1].Value;
        var hash = Convert.ToBase64String(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(printed)));
        var policies = Regex.Matches(nginx, "set \\$csp \"([^\"]*)\"").Select(match => match.Groups[1].Value).ToList();
        var scriptSrc = Assert.Single(policies).Split(';').Select(part => part.Trim()).Single(part => part.StartsWith("script-src ", StringComparison.Ordinal));

        Assert.Contains($"'sha256-{hash}'", scriptSrc.Split(' '));
        Assert.Single(Regex.Matches(scriptSrc, "'sha256-"));
        Assert.DoesNotContain("unsafe-inline", scriptSrc, StringComparison.Ordinal);
    }

    [Fact]
    public void The_printed_hold_names_the_mark_the_stylesheet_reads_and_ends_when_the_app_would()
    {
        var css = File.ReadAllText(Path.Combine(RepositoryRoot(), "src", "Steeple.Jobs.Web", "src", "styles", "app.css"));
        var returning = File.ReadAllText(Path.Combine(RepositoryRoot(), "src", "Steeple.Jobs.Web", "src", "data", "returning.js"));

        var mark = Regex.Match(RoleDocumentRenderer.HoldScript, "setAttribute\\('([^']+)'").Groups[1].Value;
        Assert.Equal("data-hold-printed", mark);
        Assert.Equal(2, Regex.Matches(css, $"\\.js-root\\[{mark}\\] \\.js:not\\(\\[data-account\\]\\)").Count);
        var seconds = int.Parse(Regex.Match(css, "animation: js-printed-hold (\\d+)s steps\\(1, end\\) both;").Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);
        var patience = int.Parse(Regex.Match(returning, "const PATIENCE = (\\d+);").Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);
        Assert.Equal(patience, seconds * 1000);
    }

    [Fact]
    public void Everything_in_the_head_that_describes_the_role_is_marked_for_the_app_to_remove()
    {
        var head = RoleFixtures.Between(RoleFixtures.Render(RoleFixtures.Role()), "<head>", "</head>");

        var describing = Regex.Matches(head, "<(meta (name|property)=\"(description|robots|og:[a-z_]+|twitter:[a-z]+)\"|link rel=\"canonical\"|script type=\"application/ld\\+json\")[^>]*>");
        Assert.Equal(12, describing.Count);
        Assert.All(describing, tag => Assert.Contains("data-steeple-role-meta", tag.Value, StringComparison.Ordinal));
    }

    [Fact]
    public void A_role_that_is_not_listed_gets_a_designed_page_with_nothing_to_index()
    {
        var document = new RoleDocumentRenderer().RenderRoleNotFound();

        Assert.Equal(StatusCodes.Status404NotFound, document.StatusCode);
        Assert.Equal("noindex", document.Robots);
        Assert.Equal("no-cache", document.CacheControl);
        Assert.Equal("Role no longer listed | Steeple", RoleFixtures.Title(document.Html));
        Assert.Contains("<h1 class=\"nf__title\">This role is no longer listed</h1>", document.Html, StringComparison.Ordinal);
        Assert.Contains("<a class=\"nf__cta\" href=\"/\">Browse roles</a>", document.Html, StringComparison.Ordinal);
        Assert.Contains("<meta name=\"robots\" content=\"noindex\">", document.Html, StringComparison.Ordinal);
        Assert.DoesNotContain("<script", document.Html, StringComparison.Ordinal);
        Assert.DoesNotContain("canonical", document.Html, StringComparison.Ordinal);
    }

    [Fact]
    public void A_listed_role_may_be_indexed_and_is_never_reused_blind()
    {
        var document = new RoleDocumentRenderer().RenderRole(SeoFixtures.Root, new JobRolePage(RoleFixtures.Role(), RoleFixtures.Expires));

        Assert.Equal(StatusCodes.Status200OK, document.StatusCode);
        Assert.Null(document.Robots);
        Assert.Equal("no-cache", document.CacheControl);
    }

    private static string RepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "Steeple.slnx")))
        {
            directory = directory.Parent;
        }

        return directory?.FullName ?? throw new InvalidOperationException("Steeple.slnx was not found above the test binaries.");
    }
}
