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
    public void A_remote_role_says_remote_where_the_town_would_be()
    {
        var html = RoleFixtures.Render(RoleFixtures.Remote(new JobPlaceDto("Louisville", "KY", 38.25, -85.76, null)));

        Assert.Equal("Youth Minister at Four Mile Run Baptist Church, Remote | Steeple", RoleFixtures.Title(html));
        Assert.StartsWith(
            "Youth Minister at Four Mile Run Baptist Church. Remote, full-time. Lead our ministry",
            SeoFixtures.MetaName(html, "description"),
            StringComparison.Ordinal);
        Assert.Contains("Four Mile Run Baptist Church. Remote; head office in Louisville, KY.", RoleFixtures.VisibleText(html), StringComparison.Ordinal);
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
        foreach (var office in new[] { null, new JobPlaceDto("Louisville", "KY", 38.25, -85.76, null) })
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
    public void A_short_line_just_above_a_list_is_its_heading(string summary, string expected)
    {
        var role = RoleFixtures.Role() with { Summary = summary, HoursNote = null };

        var description = RoleFixtures.Posting(RoleFixtures.Render(role)).GetProperty("description").GetString();

        Assert.Equal(expected, description);
    }

    [Fact]
    public void The_role_is_in_the_document_in_words_before_any_script_runs()
    {
        var html = RoleFixtures.Render(RoleFixtures.Role());
        var text = RoleFixtures.VisibleText(html);

        foreach (var words in new[]
                 {
                     "Youth Minister", "Four Mile Run Baptist Church, Arlington, VA", "$52,000 to $60,000 a year",
                     "“$52,000 to $60,000, depending on experience”", "Full-time", "“Sundays and Wednesday nights.”",
                     "December 15, 2026", "Southern Baptist", "Applicants must agree", "Apply on Steeple",
                     "Lead our ministry to about forty students", "Teach on Wednesday nights",
                     "About Four Mile Run Baptist Church", "A congregation of about 300",
                     "Health plan and four weeks of leave.", "Posted November 20, 2026",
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
        Assert.Equal(3, Regex.Matches(html, "<script").Count);
        Assert.Equal(3, Regex.Matches(html, "</script").Count);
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
        Assert.Equal(["/", $"/role/{RoleFixtures.Slug}/apply"], links);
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
            ["slug", "title", "employer", "roleType", "employment", "hoursNote", "place", "isRemote", "pay",
                "housing", "statementOfFaith", "closingDate", "noClosingDate", "publishedAtUtc", "summary", "extra"],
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
