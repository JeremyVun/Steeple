using System.Diagnostics;
using System.Text;
using Xunit.Abstractions;

namespace Steeple.Api.Tests.Probes;

/// <summary>
/// Adversarial probes of reading a fetched page (review of 21 November 2026). The fetch is held
/// to five seconds and 2 MB (design §8); reading what was fetched must not be the way a stranger
/// ties up the API instead.
/// </summary>
public sealed class JobBoardProbeExtractorTests(ITestOutputHelper output)
{
    private const int PageBytes = 2 * 1024 * 1024;
    private static readonly TimeSpan Budget = TimeSpan.FromSeconds(5);

    public static TheoryData<string> Pages => new()
    {
        "unclosed-ld-scripts", "unclosed-script-tags", "unclosed-titles", "meta-run", "nested-json", "many-ld-blocks",
        "huge-description-of-tags", "huge-description-of-entities", "many-headings", "control-characters", "money-digits",
        "skipped-tags-in-description", "colon-lines",
    };

    // §8 rule 4, by extension: a 2 MB page is read in bounded time whatever it holds.
    [Theory]
    [MemberData(nameof(Pages))]
    public void AHostilePageOfTheLargestSize_IsReadWithinTheFetchBudget(string page)
    {
        var html = Build(page);
        Assert.True(html.Length <= PageBytes + 64, $"{page} is {html.Length} characters");
        var clock = Stopwatch.StartNew();

        var role = JobPostingExtractor.Read(html, new DateTimeOffset(2026, 11, 21, 0, 0, 0, TimeSpan.Zero));

        clock.Stop();
        output.WriteLine($"{page}: {clock.ElapsedMilliseconds} ms, title {(role is null ? "none" : "read")}");
        Assert.True(clock.Elapsed < Budget, $"{page} took {clock.Elapsed.TotalSeconds:F1} s to read");
    }

    private static string Build(string page)
    {
        string Repeat(string unit, int room = PageBytes) => new StringBuilder(room).Insert(0, unit, room / unit.Length).ToString();
        string Posting(string description) =>
            "<script type=\"application/ld+json\">{\"@type\":\"JobPosting\",\"title\":\"Pastor\",\"description\":"
            + System.Text.Json.JsonSerializer.Serialize(description) + "}</script>";

        switch (page)
        {
            case "unclosed-ld-scripts": return Repeat("<script type=\"application/ld+json\">{");
            case "unclosed-script-tags": return Repeat("<script type type type ");
            case "unclosed-titles": return Repeat("<title>");
            case "meta-run": return Repeat("<meta ") + "<title>T</title>";
            case "nested-json": return "<script type=\"application/ld+json\">" + Repeat("{\"@graph\":[", 600 * 1024) + "</script>";
            case "many-ld-blocks": return Repeat("<script type=\"application/ld+json\">{\"@graph\":[{\"a\":1}]}</script>");
            case "huge-description-of-tags": return Posting(Repeat("<p><b>", 400_000));
            case "huge-description-of-entities": return Posting(Repeat("&amp;", 1_000_000));
            case "many-headings": return Posting(Repeat("<h2>Responsibilities</h2><li>a</li><h2>Qualifications</h2><li>b</li>", 400_000));
            case "control-characters": return "<script type=\"application/ld+json\">{\"@type\":\"JobPosting\",\"title\":\"" + Repeat("\u0001", 1_500_000) + "\"}</script>";
            case "money-digits":
                return "<script type=\"application/ld+json\">{\"@type\":\"JobPosting\",\"title\":\"Pastor\",\"baseSalary\":\""
                    + Repeat("1,", 1_500_000) + "\"}</script>";
            case "skipped-tags-in-description": return Posting(Repeat("<script>", 400_000));
            case "colon-lines": return Posting(Repeat("a:\n", 900_000));
            default: throw new ArgumentOutOfRangeException(nameof(page));
        }
    }
}
