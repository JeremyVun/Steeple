using System.Text.Json;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Tests.Services;

/// <summary>
/// Reading a role from a page. The seven files under <c>Fixtures/job-pages</c> are real public
/// listings saved in November 2026, cut down to the tags an import reads, with people's names,
/// email addresses and phone numbers removed.
/// </summary>
public class JobPostingExtractorTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 21, 15, 0, 0, TimeSpan.Zero);

    [Fact]
    public void CatholicJobsPage_GivesPayWrittenInWords_AndAPlainTextDescription()
    {
        var role = ReadPage("catholicjobs-salary-in-words.html");

        Assert.Equal("Principal", role.Title);
        Assert.Equal(new JobOrganizationRequest("DePaul Cristo Rey High School", null, null, null, null), role.Organization);
        Assert.Equal(("schoolLeader", "fullTime", false), (role.RoleType, role.Employment, role.IsRemote));
        Assert.Equal(new JobPlaceRequest("Cincinnati", "OH"), role.Place);
        Assert.Equal(new JobPayRequest(100000m, 120000m, "year", null), role.Pay);
        Assert.Equal(new DateOnly(2027, 1, 15), role.ClosingDate);
        Assert.StartsWith("DePaul Cristo Rey is seeking a Principal to lead the school's academic program", role.Summary);
        Assert.Contains("\n\nWho We're Looking For\n\n", role.Summary);
        Assert.Equal(["organization.kind", "sof"], role.Missing);
    }

    [Fact]
    public void JustChurchJobsPage_GivesTheEmployersWebsite_AndListsPayAsMissing()
    {
        var role = ReadPage("justchurchjobs-executive-pastor.html");

        Assert.Equal("Executive Pastor", role.Title);
        Assert.Equal(new JobOrganizationRequest("Christian Fellowship Church", null, null, "https://cfcwired.org/", null), role.Organization);
        Assert.Equal(("associatePastor", "fullTime"), (role.RoleType, role.Employment));
        Assert.Equal(new JobPlaceRequest("Ashburn", "VA"), role.Place);
        Assert.Null(role.Pay);
        // 05:00 UTC on the 23rd is the first minute of that day in New York.
        Assert.Equal(new DateOnly(2026, 11, 23), role.ClosingDate);
        Assert.StartsWith("The Executive Pastor serves as the primary strategic integrator", role.Summary);
        Assert.Equal(["organization.kind", "pay", "sof"], role.Missing);
    }

    [Fact]
    public void SbcVirginiaPage_GivesASalaryRange_AndBulletsTheSectionsItsHeadingsName()
    {
        var role = ReadPage("sbcv-salary-and-sections.html");

        Assert.Equal("Associate Pastor of Worship and Connections", role.Title);
        Assert.Equal("Oakland Baptist Church", role.Organization?.Name);
        Assert.Equal(("worship", null), (role.RoleType, role.Employment));
        Assert.Equal(new JobPlaceRequest("King George", "VA"), role.Place);
        Assert.Equal(new JobPayRequest(43500m, 87000m, "year", null), role.Pay);
        Assert.Equal(new DateOnly(2027, 1, 5), role.ClosingDate);
        Assert.StartsWith("Position Summary\n\nThe Associate Pastor of Worship and Connections is a full-time position", role.Summary);
        Assert.Contains("Primary Responsibilities\n\n- Worship Leadership - Provide pastoral leadership", role.Summary);
        Assert.Contains("\n- Meets the biblical qualifications for pastoral leadership outlined in Scripture.", role.Summary);
        Assert.Equal(["organization.kind", "employment", "sof"], role.Missing);
    }

    [Fact]
    public void VirginiaUmcPage_GivesATownFromAnAddressInWords_AndATitleFreeOfEntities()
    {
        var role = ReadPage("vaumc-address-in-words.html");

        Assert.Equal("Director of Children’s Ministry", role.Title);
        Assert.Equal(new JobOrganizationRequest("Galilee UMC", null, null, "https://www.galileeumc.org/", null), role.Organization);
        Assert.Equal(("children", "fullTime"), (role.RoleType, role.Employment));
        Assert.Equal(new JobPlaceRequest("Sterling", "VA"), role.Place);
        Assert.Equal(new DateOnly(2026, 12, 6), role.ClosingDate);
        Assert.Contains("\n- Previous experience in children’s ministry required", role.Summary);
        Assert.Contains("- Commitment to Children: ", role.Summary);
        Assert.Equal(["organization.kind", "pay", "sof"], role.Missing);
    }

    [Fact]
    public void RegentPage_HasNoTown_SoThePlaceIsMissing()
    {
        var role = ReadPage("regent-no-location.html");

        Assert.Equal("School of Divinity - Adjunct Faculty (General)", role.Title);
        Assert.Equal("Regent University", role.Organization?.Name);
        Assert.Equal(("faculty", "fullTime"), (role.RoleType, role.Employment));
        Assert.Null(role.Place);
        Assert.Null(role.Pay);
        Assert.Equal(new DateOnly(2027, 2, 18), role.ClosingDate);
        Assert.Equal(["organization.kind", "place", "pay", "sof"], role.Missing);
    }

    [Fact]
    public void PageWithoutAJobPosting_GivesItsTitleAndDescriptionTags_AndNothingElse()
    {
        var role = ReadPage("crcna-no-structured-data.html");

        Assert.Equal("Part-Time Interim Pastor at Silver Spring CRC (Silver Spring, MD)", role.Title);
        Assert.StartsWith("Flexibility is the key as your gifts and time allow.", role.Summary);
        Assert.Contains("The church's worship style is liturgical", role.Summary);
        Assert.Equal("interimPastor", role.RoleType);
        Assert.Equal((null, null, null, null, null), (role.Organization, role.Employment, role.Place, role.Pay, role.ClosingDate));
        Assert.Equal(["organization.name", "organization.kind", "employment", "place", "pay", "closes", "sof"], role.Missing);
    }

    [Fact]
    public void PageWhoseStructuredDataIsNotAJobPosting_AndWhoseDescriptionIsOneShortLine_IsNotARole()
    {
        var html = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "job-pages", "anglican-diocese-no-structured-data.html"));

        Assert.Null(JobPostingExtractor.Read(html, Now));
    }

    [Fact]
    public void JobPostingPage_IsARole_HoweverShortItsDescription()
    {
        var role = JobPostingExtractor.Read(
            Page("""{"@type":"JobPosting","title":"Organist","description":"Lead our choir."}""", "<title>Organist</title>"), Now);

        Assert.Equal(("Organist", "Lead our choir."), (role?.Title, role?.Summary));
    }

    [Fact]
    public void PlainPageWithATitleAndParagraphs_IsReadFromItsBody()
    {
        const string html = """
            <!doctype html><html><head><title>Youth Pastor — Grace Church</title></head><body>
            <nav><ul><li>Home</li><li>Sermons</li><li>Give</li></ul></nav>
            <h1>Youth Pastor</h1>
            <p>Grace Church is looking for a youth pastor to lead our students in grades six to twelve.</p>
            <p>You will teach on Wednesday nights, plan two retreats a year and train volunteer leaders.</p>
            <p>This is a full-time role with health cover and four weeks of leave.</p>
            <footer><p>© 2026 Grace Church. All rights reserved. 12 Main Street, Leesburg, Virginia.</p></footer>
            </body></html>
            """;

        var role = JobPostingExtractor.Read(html, Now);

        Assert.Equal("Youth Pastor — Grace Church", role?.Title);
        Assert.Equal(
            "Youth Pastor\n\n"
            + "Grace Church is looking for a youth pastor to lead our students in grades six to twelve.\n\n"
            + "You will teach on Wednesday nights, plan two retreats a year and train volunteer leaders.\n\n"
            + "This is a full-time role with health cover and four weeks of leave.",
            role?.Summary);
        Assert.DoesNotContain("summary", role!.Missing);
    }

    [Fact]
    public void PageWhoseMainHoldsTheRole_IsReadFromItsMainOnly()
    {
        const string html = """
            <html><head><title>Organist</title><meta name="description" content="Grace Church, Leesburg."></head><body>
            <div class="sidebar"><p>Our other ministries reach families across Loudoun County every week of the year.</p></div>
            <main><p>Play for two services each Sunday and rehearse the choir on Thursday evenings, from January.</p></main>
            </body></html>
            """;

        Assert.Equal(
            "Play for two services each Sunday and rehearse the choir on Thursday evenings, from January.",
            JobPostingExtractor.Read(html, Now)?.Summary);
    }

    [Theory]
    [InlineData("<html><head><title>| SBC Virginia</title></head><body><script src=\"/main.js\"></script><div id=\"root\"></div></body></html>")]
    [InlineData("<title>Children's Director</title>")]
    [InlineData("<html><head><title>Organist</title><meta name=\"description\" content=\"Organist at Grace Church.\"></head><body><h1>Organist</h1><noscript>You need to enable JavaScript to run this app, which lists our open roles.</noscript></body></html>")]
    [InlineData("<html><head><title>Organist</title></head><body><nav><p>Home, About us, Our staff, Sermons, Events, Give online, Contact, Open roles at Grace</p></nav><p>Apply by email.</p></body></html>")]
    public void PageWithATitleButNoDescription_IsNotARole(string html)
    {
        Assert.Null(JobPostingExtractor.Read(html, Now));
    }

    [Fact]
    public void ADescriptionOfEightyCharacters_IsEnough_AndSeventyNineIsNot()
    {
        static string PageSaying(string prose) => $"<html><head><title>Organist</title></head><body><p>{prose}</p></body></html>";
        var eighty = "Play the organ for two services each Sunday and rehearse the choir on Thursdays.";

        Assert.Equal(80, eighty.Length);
        Assert.Equal(eighty, JobPostingExtractor.Read(PageSaying(eighty), Now)?.Summary);
        Assert.Null(JobPostingExtractor.Read(PageSaying(eighty[..79]), Now));
    }

    [Theory]
    [InlineData("catholicjobs-salary-in-words.html")]
    [InlineData("justchurchjobs-executive-pastor.html")]
    [InlineData("sbcv-salary-and-sections.html")]
    [InlineData("vaumc-address-in-words.html")]
    [InlineData("regent-no-location.html")]
    [InlineData("crcna-no-structured-data.html")]
    public void WhatIsRead_IsPlainText_ThatThePostingFormAccepts(string file)
    {
        var role = ReadPage(file);

        var text = JsonSerializer.Serialize(role, new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
        Assert.DoesNotContain("<", text);
        Assert.DoesNotContain("&nbsp;", text);
        Assert.DoesNotContain("&#", text);

        // Fill in only what the page did not say; the rules must then find nothing wrong.
        var (_, errors) = JobPostingRules.Read(
            new SaveJobRequest(
                role.Title,
                new JobOrganizationRequest(role.Organization?.Name ?? "An Employer", "church", null, role.Organization?.Website, null),
                role.RoleType ?? "other",
                role.Employment ?? "fullTime",
                HoursNote: null,
                role.HoursPerWeek,
                role.IsRemote,
                role.Place ?? new JobPlaceRequest("Leesburg", "VA"),
                role.Pay,
                Housing: null,
                StatementOfFaith: null,
                role.ClosingDate,
                NoClosingDate: false,
                role.Summary ?? "A summary.",
                SourceUrl: "https://jobs.example.org/role",
                Extra: null),
            Now);
        Assert.Empty(errors);
    }

    [Theory]
    [InlineData("<html><body><p>No title here.</p></body></html>")]
    [InlineData("<html><head><title>   </title></head></html>")]
    [InlineData("")]
    [InlineData("%PDF-1.4 binary")]
    public void PageThatYieldsNoTitle_IsNotARole(string html)
    {
        Assert.Null(JobPostingExtractor.Read(html, Now));
    }

    [Fact]
    public void JobPostingWithoutATitle_FallsBackToThePagesOwnTitle()
    {
        var role = JobPostingExtractor.Read(
            Page("""{"@type":"JobPosting","description":"A role."}""", "<title>Youth Pastor | First Church</title>"), Now);

        Assert.Equal("Youth Pastor | First Church", role?.Title);
        Assert.Null(role?.Organization);
    }

    [Theory]
    [InlineData("""[{"@type":"WebSite"},{"@type":"JobPosting","title":"Organist"}]""")]
    [InlineData("""{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"X"},{"@type":["Thing","JobPosting"],"title":"Organist"}]}""")]
    [InlineData("""{"@type":"jobposting","name":"Organist"}""")]
    [InlineData("{\"@type\":\"JobPosting\",\"title\":\"Organist\",\"description\":\"Line one\nLine two\",}")]
    public void JobPosting_IsFound_HoweverThePageWrapsIt(string json)
    {
        Assert.Equal("Organist", JobPostingExtractor.Read(Page(json), Now)?.Title);
    }

    [Fact]
    public void StructuredDataThatIsNotJson_IsPassedOver()
    {
        const string description = "Open and lock the building, set out the hall for events and keep the grounds tidy.";
        var role = JobPostingExtractor.Read(
            Page("{ this is not json", $"<title>Sexton</title><meta name=\"description\" content=\"{description}\">"), Now);

        Assert.Equal(("Sexton", description), (role?.Title, role?.Summary));
    }

    [Theory]
    [InlineData("""{"@type":"MonetaryAmount","currency":"USD","value":{"@type":"QuantitativeValue","minValue":18,"maxValue":22.5,"unitText":"HOUR"}}""", 18, 22.5, "hour")]
    [InlineData("""{"@type":"MonetaryAmount","currency":"USD","value":{"@type":"QuantitativeValue","value":"4,200","unitText":"MONTH"}}""", 4200, null, "month")]
    [InlineData("""{"@type":"MonetaryAmount","value":{"minValue":"52000.00","maxValue":"52000.00","unitText":"YEAR"}}""", 52000, null, "year")]
    [InlineData("""{"currency":"USD","minValue":40000,"maxValue":45000,"unitText":"ANNUAL"}""", 40000, 45000.0, "year")]
    [InlineData("\"$16.00 to $18.00 Hourly\"", 16, 18.0, "hour")]
    [InlineData("\"$55k per year\"", 55000, null, "year")]
    public void Pay_IsRead_WhenThePageGivesAFigureAndAPeriod(string salary, double min, double? max, string period)
    {
        var role = JobPostingExtractor.Read(Page($$"""{"@type":"JobPosting","title":"Organist","baseSalary":{{salary}}}"""), Now);

        Assert.Equal(new JobPayRequest((decimal)min, (decimal?)max, period, null), role?.Pay);
        Assert.DoesNotContain("pay", role!.Missing);
    }

    [Theory]
    [InlineData("""{"@type":"MonetaryAmount","currency":"EUR","value":{"minValue":40000,"unitText":"YEAR"}}""")]
    [InlineData("""{"@type":"MonetaryAmount","currency":"USD","value":{"minValue":900,"unitText":"WEEK"}}""")]
    [InlineData("""{"@type":"MonetaryAmount","currency":"USD","value":{"minValue":0,"unitText":"YEAR"}}""")]
    [InlineData("45000")]
    [InlineData("\"Competitive, depending on experience\"")]
    [InlineData("null")]
    public void Pay_IsLeftMissing_WhenItCouldNotBePrintedAsAFigureAndAPeriod(string salary)
    {
        var role = JobPostingExtractor.Read(Page($$"""{"@type":"JobPosting","title":"Organist","baseSalary":{{salary}}}"""), Now);

        Assert.Null(role?.Pay);
        Assert.Contains("pay", role!.Missing);
    }

    [Theory]
    [InlineData("2026-11-21", "2026-11-21")]
    [InlineData("2026-12-06T23:59:59-05:00", "2026-12-06")]
    [InlineData("2026-12-07T03:00:00Z", "2026-12-06")]
    [InlineData("2027-01-05T08:00:19.9630000", "2027-01-05")]
    [InlineData("2027-11-22", "2027-11-22")]
    public void ClosingDate_IsTheDayTheListingEndsInNewYork(string validThrough, string expected)
    {
        var role = JobPostingExtractor.Read(Page($$"""{"@type":"JobPosting","title":"Organist","validThrough":"{{validThrough}}"}"""), Now);

        Assert.Equal(DateOnly.Parse(expected), role?.ClosingDate);
    }

    [Theory]
    [InlineData("2026-11-20")]
    [InlineData("2027-11-23")]
    [InlineData("Open until filled")]
    [InlineData("")]
    public void ClosingDate_ThatThePostingFormWouldRefuse_IsLeftMissing(string validThrough)
    {
        var role = JobPostingExtractor.Read(Page($$"""{"@type":"JobPosting","title":"Organist","validThrough":"{{validThrough}}"}"""), Now);

        Assert.Null(role?.ClosingDate);
        Assert.Contains("closes", role!.Missing);
    }

    [Theory]
    [InlineData("""{"@type":"Place","address":{"addressLocality":"Leesburg","addressRegion":"Virginia","addressCountry":"US"}}""", "Leesburg", "VA")]
    [InlineData("""{"@type":"Place","address":{"addressLocality":"Washington","addressRegion":"dc"}}""", "Washington", "DC")]
    [InlineData("""{"@type":"Place","address":{"addressLocality":"Towson","addressRegion":"MD","addressCountry":{"@type":"Country","name":"United States"}}}""", "Towson", "MD")]
    [InlineData("""[{"@type":"Place","address":{"addressRegion":"VA"}},{"@type":"Place","address":{"addressLocality":"Vienna","addressRegion":"VA"}}]""", "Vienna", "VA")]
    [InlineData("""{"@type":"Place","address":"Sterling, VA 20164"}""", "Sterling", "VA")]
    [InlineData("""{"@type":"Place","address":"12 Main St, Richmond, Virginia, USA"}""", "Richmond", "VA")]
    public void Place_IsATownAndAUnitedStatesState(string location, string town, string state)
    {
        var role = JobPostingExtractor.Read(Page($$"""{"@type":"JobPosting","title":"Organist","jobLocation":{{location}}}"""), Now);

        Assert.Equal(new JobPlaceRequest(town, state), role?.Place);
        Assert.DoesNotContain("place", role!.Missing);
    }

    [Theory]
    [InlineData("""{"@type":"Place","address":{"addressLocality":"Toronto","addressRegion":"ON","addressCountry":"CA"}}""")]
    [InlineData("""{"@type":"Place","address":{"addressLocality":"Perth","addressRegion":"WA","addressCountry":"AU"}}""")]
    [InlineData("""{"@type":"Place","address":{"addressLocality":"London","addressRegion":"England"}}""")]
    [InlineData("""{"@type":"Place","address":{"addressRegion":"VA","postalCode":"23464"}}""")]
    [InlineData("""{"@type":"Place","address":"Somewhere pleasant"}""")]
    [InlineData("[]")]
    public void Place_ThatIsNotATownInAState_IsLeftMissing(string location)
    {
        var role = JobPostingExtractor.Read(Page($$"""{"@type":"JobPosting","title":"Organist","jobLocation":{{location}}}"""), Now);

        Assert.Null(role?.Place);
        Assert.Contains("place", role!.Missing);
    }

    [Fact]
    public void RemoteRole_NeedsNoPlace()
    {
        var role = JobPostingExtractor.Read(Page("""{"@type":"JobPosting","title":"Editor","jobLocationType":"TELECOMMUTE"}"""), Now);

        Assert.True(role?.IsRemote);
        Assert.DoesNotContain("place", role!.Missing);
    }

    [Theory]
    [InlineData("\"FULL_TIME\"", "fullTime")]
    [InlineData("\"Part-time\"", "partTime")]
    [InlineData("[\"OTHER\",\"PART_TIME\"]", "partTime")]
    [InlineData("\"CONTRACTOR\"", "contract")]
    [InlineData("\"TEMPORARY\"", "contract")]
    [InlineData("\"Interim\"", "interim")]
    [InlineData("\"Bivocational\"", "bivocational")]
    [InlineData("\"VOLUNTEER\"", null)]
    [InlineData("\"\"", null)]
    public void Employment_IsReadFromTheTypesThePageNames(string employmentType, string? expected)
    {
        var role = JobPostingExtractor.Read(Page($$"""{"@type":"JobPosting","title":"Organist","employmentType":{{employmentType}}}"""), Now);

        Assert.Equal(expected, role?.Employment);
        Assert.Equal(expected is null, role!.Missing.Contains("employment"));
    }

    [Fact]
    public void Description_BulletsOnlyUnderHeadingsThatSaySo_AndASectionEndsAtTheNextHeadingOfItsRank()
    {
        var description = "<p>We are a church of 300.</p><h3>Key Responsibilities</h3><ul><li>Lead worship</li><li>Train volunteers</li></ul>"
            + "<p>Other duties as they arise.</p><h3>What We Offer</h3><p>A parsonage.</p>"
            + "<h3>Qualifications</h3><p><strong>Required</strong></p><ul><li>Five years' experience</li></ul>";

        var role = Described(description);

        Assert.Equal(
            "We are a church of 300.\n\nKey Responsibilities\n\n- Lead worship\n- Train volunteers\n- Other duties as they arise."
            + "\n\nWhat We Offer\n\nA parsonage.\n\nQualifications\n\nRequired\n\n- Five years' experience",
            role.Summary);
    }

    [Theory]
    [InlineData("<p><strong>Duties</strong></p><p>Open the building.</p>", "Duties\n\n- Open the building.")]
    [InlineData("<p><b>What You’ll Be Doing:</b></p><p>Teaching.</p>", "\n\n- Teaching.")]
    [InlineData("<h2>Requirements</h2><p>A driving licence.</p>", "Requirements\n\n- A driving licence.")]
    [InlineData("<h2>Qualifications and Responsibilities</h2><p>Many.</p>", "Qualifications and Responsibilities\n\nMany.")]
    [InlineData("<h2>About us</h2><p>Our responsibilities to the parish are many.</p>", "About us\n\nOur responsibilities to the parish are many.")]
    [InlineData("<h2>Responsibilities</h2><h2>Benefits</h2><p>Health cover.</p>", "Benefits\n\nHealth cover.")]
    public void Heading_DecidesWhetherASectionIsBulleted(string description, string expectedEnding)
    {
        var role = Described("<p>Intro.</p>" + description);

        Assert.StartsWith("Intro.", role.Summary);
        Assert.EndsWith(expectedEnding, role.Summary);
    }

    [Fact]
    public void LongDescription_IsCutAtALineBoundary_WithinTheOneBox()
    {
        var items = string.Concat(Enumerable.Range(0, 200).Select(index => $"<li>{new string('a', 90)} {index}</li>"));

        var role = Described($"<p>Intro.</p><h3>Responsibilities</h3><ul>{items}</ul>");

        Assert.NotNull(role.Summary);
        Assert.InRange(role.Summary.Length, 9000, 10000);
        Assert.Matches(@"- a{90} \d+$", role.Summary);
    }

    [Fact]
    public void Markup_NeverSurvives_AndScriptsLeaveNothingBehind()
    {
        var role = Described(
            "<p onclick=\"steal()\">Lead <em>our</em> choir.</p><script>alert('x')</script><style>p{color:red}</style>"
            + "<img src=x onerror=alert(1)><!-- hidden --><a href=\"javascript:alert(1)\">Apply</a> by 5 &amp; 6 June");

        Assert.Equal("Lead our choir.\n\nApply by 5 & 6 June", role.Summary);
    }

    [Fact]
    public void EscapedMarkupInsideStructuredData_IsReadAsMarkup()
    {
        var role = Described("&lt;p&gt;First.&lt;/p&gt;&lt;p&gt;Second &amp;amp; third.&lt;/p&gt;");

        Assert.Equal("First.\n\nSecond & third.", role.Summary);
    }

    [Fact]
    public void LongValues_AreCutToWhatTheFormAccepts_AtAWordOrAParagraph()
    {
        var paragraphs = string.Concat(Enumerable.Range(0, 120).Select(index => $"<p>Paragraph {index} {new string('b', 100)}</p>"));
        var json = JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["@type"] = "JobPosting",
            ["title"] = string.Join(' ', Enumerable.Repeat("Director", 40)),
            ["description"] = paragraphs,
            ["hiringOrganization"] = new Dictionary<string, object> { ["name"] = new string('n', 300), ["sameAs"] = "https://example.org/" + new string('p', 400) },
        });

        var role = JobPostingExtractor.Read(Page(json), Now)!;

        Assert.InRange(role.Title.Length, 100, 160);
        Assert.EndsWith("Director", role.Title);
        Assert.InRange(role.Summary!.Length, 9000, 10000);
        Assert.EndsWith("b", role.Summary);
        Assert.Equal(200, role.Organization!.Name!.Length);
        Assert.Null(role.Organization.Website);
    }

    [Fact]
    public void WireShape_IsTheRoleAFormSends_PlusMissing()
    {
        var role = JobPostingExtractor.Read(Page("""{"@type":"JobPosting","title":"Organist"}"""), Now)!;

        using var json = JsonDocument.Parse(JsonSerializer.Serialize(role with { SourceUrl = "https://x.example/role" }, JsonSerializerOptions.Web));

        Assert.Equal(
            ["title", "organization", "roleType", "employment", "hoursPerWeek", "isRemote", "place", "pay", "closingDate", "summary",
                "sourceUrl", "missing"],
            json.RootElement.EnumerateObject().Select(property => property.Name));
        Assert.Equal(
            ["organization.name", "organization.kind", "employment", "place", "summary", "pay", "closes", "sof"],
            role.Missing);
        Assert.Equal("worship", role.RoleType);
    }

    private static JobImportDto Described(string description) =>
        JobPostingExtractor.Read(
            Page(JsonSerializer.Serialize(new Dictionary<string, string> { ["@type"] = "JobPosting", ["title"] = "Organist", ["description"] = description })),
            Now)!;

    private static string Page(string structuredData, string head = "") =>
        $"<!doctype html><html><head>{head}<script type=\"application/ld+json\">{structuredData}</script></head><body></body></html>";

    private static JobImportDto ReadPage(string file)
    {
        var html = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "job-pages", file));
        var role = JobPostingExtractor.Read(html, Now);
        Assert.NotNull(role);
        return role;
    }

    [Theory]
    [InlineData("This role is 20 hours a week, Sundays included.", 20)]
    [InlineData("25 hrs/week", 25)]
    [InlineData("About the role: 20 hours per week. We meet weekly.", 20)]
    [InlineData("One evening, 1 hour a week.", 1)]
    [InlineData("20 hours a week. Yes, 20 hours per week.", 20)]
    [InlineData("20-25 hours a week", null)]
    [InlineData("20 to 25 hours per week", null)]
    [InlineData("up to 20 hours a week", null)]
    [InlineData("about 15 hours a week", null)]
    [InlineData("20+ hours per week", null)]
    [InlineData("20 hours a week in term, 10 hours a week in summer", null)]
    [InlineData("1.5 hours a week", null)]
    [InlineData("90 hours a week", null)]
    [InlineData("Full-time, with Sundays.", null)]
    [InlineData(null, null)]
    public void HoursPerWeek_IsReadOnlyFromOnePlainFigure(string? text, int? expected) =>
        Assert.Equal(expected, JobPostingExtractor.ReadHoursPerWeek(text));

    [Fact]
    public void HoursPerWeek_ComesFromWorkHours_AndNeverForAFullTimeRole()
    {
        static string Page(string employment) =>
            $$"""
            <script type="application/ld+json">
            { "@type": "JobPosting", "title": "Organist", "employmentType": "{{employment}}",
              "workHours": "12 hours per week", "description": "Play for services, about 15 hours a week in Advent." }
            </script>
            """;

        Assert.Equal(12, JobPostingExtractor.Read(Page("PART_TIME"), Now)!.HoursPerWeek);
        Assert.Null(JobPostingExtractor.Read(Page("FULL_TIME"), Now)!.HoursPerWeek);
    }

}
