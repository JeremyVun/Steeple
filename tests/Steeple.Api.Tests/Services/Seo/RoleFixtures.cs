using System.Text.Json;

namespace Steeple.Api.Tests.Services.Seo;

/// <summary>Role fixtures and readers for the role page tests; the page is read out of its text, as a crawler reads it.</summary>
internal static class RoleFixtures
{
    public const string Slug = "youth-minister-four-mile-run-baptist-church-c4718f";

    public static readonly DateTimeOffset Published = new(2026, 11, 20, 14, 30, 0, TimeSpan.Zero);
    public static readonly DateTimeOffset Expires = new(2026, 12, 16, 5, 0, 0, TimeSpan.Zero);

    public static JobDetailDto Role() =>
        new(
            Slug: Slug,
            Title: "Youth Minister",
            Employer: new JobEmployerDetailDto(
                "Four Mile Run Baptist Church",
                "church",
                "Southern Baptist",
                "https://www.example.org/four-mile-run",
                "A congregation of about 300 in south Arlington."),
            RoleType: "youth",
            Employment: "fullTime",
            HoursNote: "Sundays and Wednesday nights.",
            Place: new JobPlaceDto("Arlington", "VA", 38.88, -77.1, "dc-metro"),
            IsRemote: false,
            Pay: new JobPayDto(52000m, 60000m, "year", "$52,000 to $60,000, depending on experience"),
            Housing: null,
            StatementOfFaith: true,
            ClosingDate: new DateOnly(2026, 12, 15),
            NoClosingDate: false,
            PublishedAtUtc: Published,
            Summary: "Lead our ministry to about forty students in grades 6 to 12.",
            Responsibilities: ["Teach on Wednesday nights", "Plan two retreats a year"],
            Qualifications: ["Three years with students"],
            BenefitsText: "Health plan and four weeks of leave.",
            Attendance: "About 300 on a Sunday.",
            Extra: new Dictionary<string, string>());

    public static JobDetailDto Remote(JobPlaceDto? office = null) =>
        Role() with { IsRemote = true, Place = office, Pay = null, ClosingDate = null, NoClosingDate = true };

    public static string Render(JobDetailDto role, PublicBase? publicBase = null) =>
        new RoleDocumentRenderer().RenderRole(publicBase ?? SeoFixtures.Root, new JobRolePage(role, Expires)).Html;

    /// <summary>The <c>JobPosting</c> block, parsed. Throws if it is not valid JSON.</summary>
    public static JsonElement Posting(string html) =>
        JsonDocument.Parse(Between(html, "<script type=\"application/ld+json\" data-steeple-role-meta>", "</script>")).RootElement;

    /// <summary>The role handed to the app, parsed.</summary>
    public static JsonElement Bootstrap(string html) =>
        JsonDocument.Parse(Between(html, "<script id=\"steeple-role-bootstrap\" type=\"application/json\">", "</script>")).RootElement;

    public static string Title(string html) => Between(html, "<title>", "</title>");

    /// <summary>What a reader sees: the body with its tags removed and its entities read back.</summary>
    public static string VisibleText(string html)
    {
        var body = html[html.IndexOf("<body>", StringComparison.Ordinal)..html.IndexOf("<script type=\"module\"", StringComparison.Ordinal)];
        return System.Net.WebUtility.HtmlDecode(System.Text.RegularExpressions.Regex.Replace(body, "<[^>]+>", " "));
    }

    public static string Between(string html, string open, string close)
    {
        var start = html.IndexOf(open, StringComparison.Ordinal);
        Assert.True(start >= 0, $"document has no block opened by {open}");
        start += open.Length;
        var end = html.IndexOf(close, start, StringComparison.Ordinal);
        Assert.True(end > start, $"block opened by {open} is never closed");
        return html[start..end];
    }
}
