using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Text.Unicode;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Seo;

/// <summary>
/// The job board's role page and its not-found counterpart (docs/contracts/seo.md, Role pages).
/// A crawler reads this response and nothing else, so it carries the whole role in words and as
/// a <c>JobPosting</c> before any script runs; the job site's own entry files then start the app
/// on the same frame <c>src/Steeple.Jobs.Web/index.html</c> has.
/// </summary>
/// <remarks>
/// Every value an employer typed, or an import read from another site, goes through
/// <see cref="HtmlEncoder"/> as text and is never turned into a link, except the employer's website,
/// printed as a link only when it is http or https; both script blocks are written by
/// <see cref="JsonSerializer"/> with its HTML-safe encoder. The job site is hosted at the root of
/// its origin only, so the base and the entry files are root addresses.
/// </remarks>
public sealed partial class RoleDocumentRenderer : IRoleDocumentRenderer
{
    private const string NoCache = "no-cache";
    private const string SiteName = "Steeple";
    private const int DescriptionMaxLength = 160;

    /// <summary>The board lists United States roles only; neither a town nor pay carries a country or a currency.</summary>
    private const string Country = "US";
    private const string Currency = "USD";

    private const string Icon =
        "<link rel=\"icon\" href=\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath d='M16 2 21 14 25 14 25 17 23 17 23 30 19 30 19 24a3 3 0 0 0-6 0v6H9V17H7v-3h4Z' fill='%23C0623F'/%3E%3C/svg%3E\">";

    /// <summary>The job site's icons (<c>src/ui/icons.js</c>) and share button, as the panel draws them.</summary>
    private const string BackIcon =
        "<svg class=\"js-ico-back\" viewBox=\"0 0 10 16\" width=\"9\" height=\"15\" aria-hidden=\"true\"><path fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M8 1.5L1.8 8 8 14.5\"/></svg>";

    private const string CloseIcon =
        "<svg class=\"js-ico-x\" viewBox=\"0 0 12 12\" width=\"11\" height=\"11\" aria-hidden=\"true\"><path fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" d=\"M2 2l8 8M10 2l-8 8\"/></svg>";

    /// <summary>
    /// What the app's phone back link names for a visitor who arrives at the role's address: the region
    /// (<c>REGION</c> in the job site's <c>data/board.js</c>), or the whole country for a placed role outside it.
    /// </summary>
    private const string RegionName = "Virginia, DC and Maryland";

    private const string NationName = "United States";

    private static readonly string[] RegionStates = ["VA", "DC", "MD"];

    private const string ShareButton =
        "<button type=\"button\" class=\"pill js-pill js-pill--said js-share\"><span aria-live=\"polite\">Copy link</span></button>";

    /// <summary>A phone's share button: the app names it for the system share sheet, which phones have.</summary>
    private const string PhoneShareButton =
        "<button type=\"button\" class=\"pill js-pill js-pill--said js-share\"><span aria-live=\"polite\">Share</span></button>";

    /// <summary>
    /// Runs before the first paint, so that a browser that was signed in here keeps the printed Apply unseen in its place
    /// until the app knows whether this person applied (web-jobs.md, "Apply waits for a returning visitor"). The job site's
    /// Content-Security-Policy allows it by its hash (nginx.conf); a change to one is a change to both.
    /// </summary>
    public const string HoldScript =
        "try{if(localStorage.getItem('steeple-jobs-signed-in')==='1')document.documentElement.setAttribute('data-hold-printed','')}catch(e){}";

    private static readonly HtmlEncoder Encoder = HtmlEncoder.Create(UnicodeRanges.All);
    private static readonly JsonSerializerOptions LinkedDataJson = new();

    /// <summary>The handed-over role is the wire's <c>JobDetail</c> verbatim, so the app reads it as it reads the API.</summary>
    private static readonly JsonSerializerOptions BootstrapJson = new(JsonSerializerDefaults.Web);

    /// <inheritdoc />
    public WebDocument RenderRole(PublicBase publicBase, JobRolePage page)
    {
        var role = page.Role;
        var canonical = publicBase.Absolute(RolePath(role.Slug));
        var title = RoleTitle(role);
        var description = RoleDescription(role);

        var html = new StringBuilder(16384);
        html.Append("<!doctype html><html lang=\"en\" class=\"js-root\"><head><meta charset=\"utf-8\">")
            .Append("<base href=\"/\">")
            .Append("<script>").Append(HoldScript).Append("</script>")
            .Append("<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">")
            .Append("<title>").Append(Text(title)).Append("</title>");
        Meta(html, "name", "description", description);
        html.Append("<link rel=\"canonical\" href=\"").Append(Text(canonical)).Append("\" data-steeple-role-meta>");
        Meta(html, "name", "robots", "index,follow");
        Meta(html, "property", "og:type", "website");
        Meta(html, "property", "og:site_name", SiteName);
        Meta(html, "property", "og:title", title);
        Meta(html, "property", "og:description", description);
        Meta(html, "property", "og:url", canonical);
        Meta(html, "name", "twitter:card", "summary");
        Meta(html, "name", "twitter:title", title);
        Meta(html, "name", "twitter:description", description);
        html.Append("<meta name=\"theme-color\" content=\"#fbf7f0\">")
            .Append(Icon)
            .Append("<link rel=\"stylesheet\" href=\"/app.css\">")
            .Append("<script type=\"application/ld+json\" data-steeple-role-meta>")
            .Append(JsonSerializer.Serialize(BuildJobPosting(page, canonical), LinkedDataJson))
            .Append("</script>")
            .Append("<script id=\"steeple-role-bootstrap\" type=\"application/json\">")
            .Append(JsonSerializer.Serialize(role, BootstrapJson))
            .Append("</script>")
            .Append("</head><body>");

        // The frame of the job site's index.html, in the state the app gives it for an open role,
        // so its stylesheet lays the printed role out where the app's own panel will be.
        html.Append("<div id=\"js\" class=\"js\" data-screen=\"browse\" data-view=\"list\" data-pane=\"right\" data-sheet=\"1\" data-kind=\"role\" data-board=\"loading\">")
            .Append("<header class=\"js-top\" id=\"js-top\"></header>")
            .Append("<section class=\"js-left\" id=\"js-left\">")
            .Append("<div class=\"js-brand\" id=\"js-brand\"></div>")
            .Append("<div class=\"js-head\" id=\"js-head\"></div>")
            .Append("<div class=\"js-listwrap\" id=\"js-listwrap\"></div>")
            .Append("</section>")
            .Append("<section class=\"js-right\" id=\"js-right\">")
            .Append("<nav class=\"js-nav js-nav--pane\" id=\"js-nav\" aria-label=\"Steeple\"></nav>")
            .Append("<div class=\"js-mapwrap\" id=\"js-mapwrap\">")
            .Append("<div class=\"js-map dm-map\" id=\"js-map\"></div>")
            .Append("<div class=\"js-mapover\" id=\"js-mapover\"></div>")
            .Append("</div>")
            .Append("<div class=\"js-sheet\" id=\"js-sheet\" data-key=\"printed-role\">");
        AppendRole(html, role);
        html.Append("</div></section><div class=\"js-layer\" id=\"js-layer\"></div></div>")
            .Append("<script type=\"module\" src=\"/app.js\"></script>")
            .Append("</body></html>");

        return new WebDocument(StatusCodes.Status200OK, html.ToString(), NoCache, Robots: null);
    }

    /// <inheritdoc />
    public WebDocument RenderRoleNotFound()
    {
        // The job site's 404.html with a role's own words: self-contained, no script, nothing to index.
        var html = new StringBuilder(2048)
            .Append("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">")
            .Append("<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">")
            .Append("<meta name=\"robots\" content=\"noindex\">")
            .Append("<title>Role no longer listed | ").Append(SiteName).Append("</title>")
            .Append("<meta name=\"theme-color\" content=\"#fbf7f0\">")
            .Append(Icon)
            .Append("<style>")
            .Append("html{background:#fbf7f0}")
            .Append("body{margin:0;background:#fbf7f0;color:#2a2620;")
            .Append("font:16px/1.65 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;")
            .Append("-webkit-font-smoothing:antialiased}")
            .Append(".nf{max-width:34rem;margin:0 auto;padding:22vh 20px 72px}")
            .Append(".nf__brand{display:inline-flex;align-items:center;min-height:44px;")
            .Append("font:400 20px/1.2 'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif;color:#2a2620;text-decoration:none}")
            .Append(".nf__title{margin:16px 0 6px;font:400 30px/1.2 'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif;")
            .Append("letter-spacing:-0.006em}")
            .Append(".nf__prose{margin:0;color:#5c544a}")
            .Append(".nf__actions{margin:30px 0 0}")
            .Append(".nf__cta{display:inline-block;padding:11px 24px;border-radius:999px;background:#b0552f;color:#ffffff;")
            .Append("font-size:15px;font-weight:550;text-decoration:none}")
            .Append(".nf__cta:hover{background:#a44d2e}")
            .Append(":focus-visible{outline:2px solid #46603f;outline-offset:2px;border-radius:4px}")
            .Append("</style></head><body><div class=\"nf\">")
            .Append("<a class=\"nf__brand\" href=\"/\">Steeple</a><main>")
            .Append("<h1 class=\"nf__title\">This role is no longer listed</h1>")
            .Append("<p class=\"nf__prose\">It may have been filled, or its closing date may have passed.</p>")
            .Append("<p class=\"nf__actions\"><a class=\"nf__cta\" href=\"/\">Browse roles</a></p>")
            .Append("</main></div></body></html>");

        return new WebDocument(StatusCodes.Status404NotFound, html.ToString(), NoCache, Robots: "noindex");
    }

    /// <summary>A role's canonical path, relative to the deployment root; the sitemap's <c>loc</c> uses it too.</summary>
    public static string RolePath(string slug) => $"role/{Uri.EscapeDataString(slug)}";

    /// <summary><c>{Title} at {Employer}, {Town}, {ST} | Steeple</c>; a remote role says Remote where the town would be.</summary>
    public static string RoleTitle(JobDetailDto role)
    {
        var where = role.IsRemote || role.Place is null ? "Remote" : $"{role.Place.Town}, {role.Place.State}";
        return $"{SeoText.Squash(role.Title)} at {SeoText.Squash(role.Employer.Name)}, {where} | {SiteName}";
    }

    /// <summary>
    /// The role, employer and town, then hours, pay and closing date when stated, then as much of
    /// the summary as fits. One line, cut at a word.
    /// </summary>
    public static string RoleDescription(JobDetailDto role)
    {
        var remote = role.IsRemote || role.Place is null;
        var facts = new StringBuilder()
            .Append(SeoText.Squash(role.Title)).Append(" at ").Append(SeoText.Squash(role.Employer.Name));
        if (!remote)
        {
            facts.Append(" in ").Append(role.Place!.Town).Append(", ").Append(role.Place.State);
        }

        var employment = RoleText.EmploymentFact(role.Employment, role.HoursPerWeek);
        facts.Append(". ").Append(remote ? "Remote, " + employment.ToLowerInvariant() : employment);
        if (role.Pay is { } pay)
        {
            facts.Append(", ").Append(RoleText.Pay(pay));
        }

        facts.Append('.');
        if (role.ClosingDate is { } closes)
        {
            facts.Append(" Closes ").Append(RoleText.Date(closes)).Append('.');
        }

        var summary = SeoText.Squash(role.Summary);
        if (summary.Length > 0 && facts.Length + 32 < DescriptionMaxLength)
        {
            facts.Append(' ').Append(summary);
        }

        return SeoText.Clip(facts.ToString(), DescriptionMaxLength);
    }

    /// <summary>
    /// The role in the role panel's own markup (<c>src/Steeple.Jobs.Web/src/ui/role.js</c>), with
    /// links where the panel has buttons, so it reads and works before the app starts. The panel
    /// draws a phone's controls or a desktop's; this page carries both and the stylesheet shows one
    /// layout's, so nothing moves when the app draws its own panel over it.
    /// </summary>
    private static void AppendRole(StringBuilder html, JobDetailDto role)
    {
        var employer = role.Employer;
        var apply = "/" + Text(RolePath(role.Slug)) + "/apply";
        html.Append("<div class=\"js-pane\">")
            .Append("<article class=\"js-role\" data-role=\"").Append(Text(role.Slug)).Append("\">")
            .Append("<div class=\"js-role__top\"><div class=\"js-backrow\"><a class=\"js-back\" href=\"/\">")
            .Append("<span class=\"js-back__phone\">").Append(BackIcon).Append("<span>").Append(BackName(role)).Append("</span></span>")
            .Append("<span class=\"js-back__desk\">").Append(CloseIcon).Append("<span>Close</span></span></a></div>")
            .Append("<header class=\"js-role__head\"><h1 class=\"js-role__title\">").Append(Text(role.Title)).Append("</h1>")
            .Append("<p class=\"js-role__who\">").Append(Text(RoleText.Who(role))).Append("</p></header>")
            .Append("<div class=\"js-act__row js-role__acts\"><a class=\"pill pill--primary js-apply\" href=\"").Append(apply).Append("\">Apply</a>")
            .Append(ShareButton).Append("</div></div>")
            .Append("<div class=\"js-role__cols\"><div class=\"js-role__main\"><dl class=\"js-facts\">");

        if (role.IsRemote || role.Place is null)
        {
            Fact(html, "Workplace", "Remote", role.Place is { } office ? $"Head office in {RoleText.TownState(office.Town, office.State)}." : null);
        }

        Fact(html, "Pay", role.Pay is null ? "Not stated" : RoleText.Pay(role.Pay), RoleText.PayQualifier(role.Pay), none: role.Pay is null);
        Fact(html, "Employment", RoleText.EmploymentFact(role.Employment, role.HoursPerWeek), Quoted(RoleText.HoursNote(role.HoursNote, role.HoursPerWeek)));
        if (role.NoClosingDate)
        {
            Fact(html, "Closes", "Open until filled", note: null);
        }
        else if (role.ClosingDate is { } closes)
        {
            Fact(html, "Closes", RoleText.Date(closes), note: null);
        }

        Fact(html, "Posted", RoleText.Date(JobListingRule.ClosingDay(role.PublishedAtUtc)), note: null);
        if (!string.IsNullOrWhiteSpace(employer.Tradition))
        {
            Fact(html, "Tradition", employer.Tradition, note: null);
        }

        if (role.StatementOfFaith == true)
        {
            StatementFact(html, employer.Name);
        }
        else
        {
            Fact(html, "Statement of faith", RoleText.StatementOfFaith(role.StatementOfFaith), note: null, none: role.StatementOfFaith is null);
        }

        if (role.Housing == true)
        {
            Fact(html, "Housing", "Provided", note: null);
        }

        html.Append("</dl><div class=\"js-act\"><div class=\"js-act__row\">").Append(PhoneShareButton);
        if (!role.IsRemote && role.Place is { } town)
        {
            html.Append("<a class=\"js-textbtn js-near\" href=\"/?at=near:town:").Append(Text(TownKey(town))).Append("&amp;around=")
                .Append(Text(Uri.EscapeDataString(role.Slug))).Append("&amp;view=map\">Show on the map</a>");
        }

        html.Append("</div></div>")
            .Append("<div class=\"js-role__body\" id=\"js-role-body\">");

        AppendSummary(html, role.Summary, panel: true);
        var website = WebAddress(employer.Website);
        if (!string.IsNullOrWhiteSpace(employer.About) || website is not null)
        {
            html.Append("<h2 class=\"js-h2\">About ").Append(Text(employer.Name)).Append("</h2>");
            Paragraph(html, employer.About);
        }

        if (website is not null)
        {
            html.Append("<p class=\"js-role__site\"><a href=\"").Append(Text(employer.Website))
                .Append("\" rel=\"noopener nofollow\">").Append(Text(HostShown(website))).Append("</a></p>");
        }

        html.Append("</div></div></div>")
            .Append("<div class=\"js-stick\"><a class=\"pill pill--primary pill--wide\" href=\"").Append(apply).Append("\">Apply</a></div>")
            .Append("</article></div>");
    }

    private static string BackName(JobDetailDto role) =>
        role.IsRemote || role.Place is null || RegionStates.Contains(role.Place.State) ? RegionName : NationName;

    /// <summary>The panel's own key for a town (<c>townKey</c> in the job site's <c>data/board.js</c>), which its "near" address names.</summary>
    private static string TownKey(JobPlaceDto place) =>
        NotKeyText().Replace($"{place.Town} {place.State}".ToLowerInvariant(), "-").Trim('-');

    [GeneratedRegex("[^a-z0-9]+")]
    private static partial Regex NotKeyText();

    private static void Fact(StringBuilder html, string label, string value, string? note, bool none = false)
    {
        html.Append("<div class=\"js-fact\"><dt>").Append(label).Append("</dt><dd><span class=\"js-fact__value")
            .Append(none ? " is-none" : "").Append("\">").Append(Text(value)).Append("</span>");
        if (note is not null)
        {
            html.Append("<span class=\"js-fact__note\">").Append(Text(note)).Append("</span>");
        }

        html.Append("</dd></div>");
    }

    /// <summary>The fact and its statement control; the job site's <c>statementHTML</c> in <c>data/questions.js</c> draws the same.</summary>
    private static void StatementFact(StringBuilder html, string? organization) =>
        html.Append("<div class=\"js-fact\"><dt>Statement of faith</dt><dd><span class=\"js-fact__value\">").Append(RoleText.StatementOfFaith(true)).Append("</span>")
            .Append(" <details class=\"js-statement\"><summary><span class=\"js-statement__show\">Read the statement</span>")
            .Append("<span class=\"js-statement__hide\">Hide the statement</span></summary><blockquote class=\"js-quote\">")
            .Append(Text(JobStatement.Text)).Append("</blockquote>")
            .Append("<p class=\"js-statement__who\">").Append(Text(StatementWho(organization))).Append("</p></details></dd></div>");

    /// <summary>The line under a role's quoted statement (<c>statementWho</c> on the job site).</summary>
    private static string StatementWho(string? organization) =>
        string.IsNullOrWhiteSpace(organization)
            ? "Steeple’s statement of faith. Every organization on Steeple agrees with it."
            : $"Steeple’s statement of faith. Every organization on Steeple agrees with it, and {organization.Trim()} asks applicants to agree too.";

    /// <summary>
    /// Each line of a summary is a paragraph, a run of list items is one list, and a short line
    /// just above a list is its heading. An item is a line that starts with a bullet (-, –, —, •,
    /// ·, *) or one to three digits and . or ), then a space; the marker is dropped. In a text that
    /// has such a heading, a line of 40 characters or fewer standing alone above a paragraph is a
    /// heading too (<see cref="StandsAlone"/>). The job site's summaryHTML reads it the same way.
    /// <paramref name="panel"/> adds the role panel's classes.
    /// </summary>
    private static void AppendSummary(StringBuilder html, string? summary, bool panel)
    {
        var items = new List<string>();
        var start = html.Length;
        var rows = (summary ?? "").Split('\n').Select(raw => raw.Trim()).ToArray();
        string? NextOf(int at) => rows.Skip(at + 1).FirstOrDefault(one => one.Length > 0);
        var headed = rows.Select((row, at) => row.Length > 0 && !ListItem().IsMatch(row) && HeadsList(row, NextOf(at))).Any(yes => yes);
        for (var at = 0; at < rows.Length; at++)
        {
            var row = rows[at];
            if (ListItem().Match(row) is { Success: true } item)
            {
                items.Add(item.Groups[1].Value);
                continue;
            }

            AppendList(html, items, panel);
            items.Clear();
            if (row.Length == 0)
            {
                continue;
            }

            var next = NextOf(at);
            if (HeadsList(row, next) || (headed && StandsAlone(row, at > 0 ? rows[at - 1] : null, next)))
            {
                html.Append(panel ? "<h3 class=\"js-role__subhead\">" : "<h3>").Append(Text(row.TrimEnd(':'))).Append("</h3>");
            }
            else
            {
                html.Append(panel && html.Length == start ? "<p class=\"js-role__lead\">" : "<p>").Append(Text(row)).Append("</p>");
            }
        }

        AppendList(html, items, panel);
    }

    [GeneratedRegex(@"^(?:[-–—•·*]|[0-9]{1,3}[.)])\s+(.+)$")]
    private static partial Regex ListItem();

    private static bool HeadsList(string row, string? next) =>
        row.Length <= 60 && !".!?,;".Contains(row[^1]) && next is not null && ListItem().IsMatch(next);

    /// <summary>A short line on its own after a blank line or a list, with a paragraph after it ("Benefits" above its text).</summary>
    private static bool StandsAlone(string row, string? before, string? next) =>
        row.Length <= 40 && !".!?,;".Contains(row[^1]) && before is not null && (before.Length == 0 || ListItem().IsMatch(before))
        && next is not null && !ListItem().IsMatch(next);

    private static void AppendList(StringBuilder html, IReadOnlyList<string> items, bool panel)
    {
        if (items.Count == 0)
        {
            return;
        }

        html.Append(panel ? "<ul class=\"js-points\">" : "<ul>");
        foreach (var item in items)
        {
            html.Append("<li>").Append(Text(item)).Append("</li>");
        }

        html.Append("</ul>");
    }

    private static void Paragraph(StringBuilder html, string? text)
    {
        if (!string.IsNullOrWhiteSpace(text))
        {
            html.Append("<p>").Append(Text(text)).Append("</p>");
        }
    }

    /// <summary>
    /// One <c>JobPosting</c>, with the properties Google's job posting documentation lists as
    /// required and recommended (docs/contracts/seo.md records them and the date they were read).
    /// A remote role states no workplace: it is <c>TELECOMMUTE</c> for applicants in the country.
    /// </summary>
    private static Dictionary<string, object?> BuildJobPosting(JobRolePage page, string canonical)
    {
        var role = page.Role;
        var organization = new Dictionary<string, object?>
        {
            ["@type"] = "Organization",
            ["name"] = role.Employer.Name,
        };
        if (WebAddress(role.Employer.Website) is not null)
        {
            organization["sameAs"] = role.Employer.Website;
        }

        var posting = new Dictionary<string, object?>
        {
            ["@context"] = "https://schema.org",
            ["@type"] = "JobPosting",
            ["title"] = role.Title,
            ["description"] = JobDescription(role),
            ["datePosted"] = Instant(role.PublishedAtUtc),
            ["validThrough"] = Instant(page.ExpiresAtUtc),
            ["employmentType"] = EmploymentType(role.Employment),
            ["hiringOrganization"] = organization,
        };
        if (role.HoursPerWeek is { } hours && role.Employment != "fullTime")
        {
            posting["workHours"] = RoleText.WeeklyHours(hours);
        }

        if (role.IsRemote || role.Place is null)
        {
            posting["jobLocationType"] = "TELECOMMUTE";
            posting["applicantLocationRequirements"] = new Dictionary<string, object?>
            {
                ["@type"] = "Country",
                ["name"] = "USA",
            };
        }
        else
        {
            posting["jobLocation"] = new Dictionary<string, object?>
            {
                ["@type"] = "Place",
                ["address"] = new Dictionary<string, object?>
                {
                    ["@type"] = "PostalAddress",
                    ["addressLocality"] = role.Place.Town,
                    ["addressRegion"] = role.Place.State,
                    ["addressCountry"] = Country,
                },
            };
        }

        if (role.Pay is { } pay && SalaryUnit(pay.Period) is { } unit)
        {
            var amount = new Dictionary<string, object?> { ["@type"] = "QuantitativeValue" };
            if (pay.Max is { } max)
            {
                amount["minValue"] = pay.Min;
                amount["maxValue"] = max;
            }
            else
            {
                amount["value"] = pay.Min;
            }

            amount["unitText"] = unit;
            posting["baseSalary"] = new Dictionary<string, object?>
            {
                ["@type"] = "MonetaryAmount",
                ["currency"] = Currency,
                ["value"] = amount,
            };
        }

        posting["identifier"] = new Dictionary<string, object?>
        {
            ["@type"] = "PropertyValue",
            ["name"] = role.Employer.Name,
            ["value"] = role.Slug,
        };
        posting["directApply"] = true;
        posting["url"] = canonical;
        return posting;
    }

    /// <summary>The role's own text as the paragraphs and lists a job description is read in.</summary>
    private static string JobDescription(JobDetailDto role)
    {
        var html = new StringBuilder(4096);
        AppendSummary(html, role.Summary, panel: false);
        if (role.IsRemote || role.Place is null)
        {
            html.Append("<p>This role is remote.</p>");
        }

        Paragraph(html, RoleText.HoursNote(role.HoursNote, role.HoursPerWeek));
        return html.ToString();
    }

    private static string EmploymentType(string employment) => employment switch
    {
        "fullTime" => "FULL_TIME",
        "partTime" => "PART_TIME",
        "bivocational" => "PART_TIME",
        "interim" => "TEMPORARY",
        "contract" => "CONTRACTOR",
        _ => "OTHER",
    };

    private static string? SalaryUnit(string period) => period switch
    {
        "year" => "YEAR",
        "month" => "MONTH",
        "hour" => "HOUR",
        _ => null,
    };

    private static string Instant(DateTimeOffset instant) =>
        instant.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    private static Uri? WebAddress(string? address) =>
        Uri.TryCreate(address, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
            ? uri
            : null;

    private static string HostShown(Uri address) =>
        address.Host.StartsWith("www.", StringComparison.OrdinalIgnoreCase) ? address.Host[4..] : address.Host;

    private static string? Quoted(string? text) => string.IsNullOrWhiteSpace(text) ? null : $"“{text}”";

    private static string Text(string? value) => Encoder.Encode(value ?? string.Empty);

    private static void Meta(StringBuilder html, string attribute, string name, string content) =>
        html.Append("<meta ").Append(attribute).Append("=\"").Append(name).Append("\" content=\"").Append(Text(content))
            .Append("\" data-steeple-role-meta>");
}
