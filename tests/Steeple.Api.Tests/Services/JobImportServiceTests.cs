using System.Text.Json;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Tests.Services;

public class JobImportServiceTests
{
    private const string Listing =
        """<html><head><script type="application/ld+json">{"@type":"JobPosting","title":"Organist","hiringOrganization":{"name":"Grace Chapel"}}</script></head></html>""";

    [Fact]
    public async Task ReadablePage_AnswersItsFields_WithTheAddressItCameFrom()
    {
        var scenario = new Scenario(new FetchedPage(PageFetchOutcome.Fetched, Listing));

        var result = await scenario.Service.ImportAsync(
            new ImportJobRequest("  https://Jobs.Example.org/roles/organist?id=7#apply  ", "token"), "203.0.113.9");

        Assert.Null(result.Error);
        Assert.Equal("Organist", result.Value!.Title);
        Assert.Equal("Grace Chapel", result.Value.Organization?.Name);
        Assert.Equal("https://jobs.example.org/roles/organist?id=7", result.Value.SourceUrl);
        Assert.Equal("https://Jobs.Example.org/roles/organist?id=7#apply", scenario.Pages.Asked);
        Assert.Equal(("token", "203.0.113.9"), scenario.Turnstile.Seen);
    }

    [Theory]
    [InlineData(PageFetchOutcome.Refused, null)]
    [InlineData(PageFetchOutcome.Failed, null)]
    [InlineData(PageFetchOutcome.Fetched, "<html><body>No title.</body></html>")]
    [InlineData(PageFetchOutcome.Fetched, "<html><head><title>| SBC Virginia</title></head><body><div id=\"app\"></div><script src=\"/app.js\"></script></body></html>")]
    [InlineData(PageFetchOutcome.Fetched, null)]
    public async Task EveryWayOfNotReadingARole_IsTheSameAnswer(PageFetchOutcome outcome, string? html)
    {
        var scenario = new Scenario(new FetchedPage(outcome, html));

        var result = await scenario.Service.ImportAsync(new ImportJobRequest("https://jobs.example.org/role", null), null);

        Assert.Null(result.Value);
        Assert.Equal(new JobPostingError("import_unreadable", "We couldn't read that page."), result.Error);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not an address")]
    public async Task AnAddressThatIsNotOne_IsLeftToTheFetcherToRefuse(string? url)
    {
        var scenario = new Scenario(new FetchedPage(PageFetchOutcome.Refused));

        var result = await scenario.Service.ImportAsync(new ImportJobRequest(url, null), null);

        Assert.Equal("import_unreadable", result.Error?.Code);
        Assert.Equal(url?.Trim() ?? "", scenario.Pages.Asked);
    }

    [Fact]
    public async Task FailedBotCheck_FetchesNothing()
    {
        var scenario = new Scenario(new FetchedPage(PageFetchOutcome.Fetched, Listing));
        scenario.Turnstile.Passes = false;

        var result = await scenario.Service.ImportAsync(new ImportJobRequest("https://jobs.example.org/role", "bad"), null);

        Assert.Equal(new JobPostingError("turnstile_failed", "Turnstile verification failed."), result.Error);
        Assert.Null(scenario.Pages.Asked);
        Assert.Empty(scenario.Analytics.Events);
    }

    [Theory]
    [InlineData(PageFetchOutcome.Fetched, Listing, "read")]
    [InlineData(PageFetchOutcome.Fetched, "<p>Nothing</p>", "no_title")]
    [InlineData(PageFetchOutcome.Fetched, "<title>Organist</title>", "no_title")]
    [InlineData(PageFetchOutcome.Refused, null, "refused")]
    [InlineData(PageFetchOutcome.Failed, null, "failed")]
    public async Task EachAttempt_IsCounted_ByOutcomeAndHostNameOnly(PageFetchOutcome outcome, string? html, string expected)
    {
        var scenario = new Scenario(new FetchedPage(outcome, html));

        await scenario.Service.ImportAsync(
            new ImportJobRequest("https://Jobs.Example.org/roles/jane-doe-application?token=secret", null), null);

        var (name, payload) = Assert.Single(scenario.Analytics.Events);
        Assert.Equal("job_import_attempted", name);
        Assert.Equal($$"""{"outcome":"{{expected}}","host":"jobs.example.org"}""", JsonSerializer.Serialize(payload));
    }

    [Fact]
    public async Task AnAddressTooLongToKeep_IsLeftOffTheRole()
    {
        var scenario = new Scenario(new FetchedPage(PageFetchOutcome.Fetched, Listing));

        var result = await scenario.Service.ImportAsync(
            new ImportJobRequest("https://jobs.example.org/" + new string('a', 500), null), null);

        Assert.Equal("Organist", result.Value?.Title);
        Assert.Null(result.Value?.SourceUrl);
    }

    [Fact]
    public async Task AnalyticsFailing_DoesNotFailTheImport()
    {
        var scenario = new Scenario(new FetchedPage(PageFetchOutcome.Fetched, Listing));
        scenario.Analytics.Throws = true;

        var result = await scenario.Service.ImportAsync(new ImportJobRequest("https://jobs.example.org/role", null), null);

        Assert.Equal("Organist", result.Value?.Title);
    }

    // Design §14: nothing about the cause is returned, so a failure nobody foresaw reads like any other.
    [Theory]
    [InlineData(typeof(InvalidDataException))]
    [InlineData(typeof(NotSupportedException))]
    [InlineData(typeof(NullReferenceException))]
    public async Task AFetchThatThrowsSomethingNobodyForesaw_IsStillUnreadable(Type thrown)
    {
        var scenario = new Scenario(new FetchedPage(PageFetchOutcome.Fetched, Listing));
        scenario.Pages.Throws = (Exception)Activator.CreateInstance(thrown)!;

        var result = await scenario.Service.ImportAsync(new ImportJobRequest("https://jobs.example.org/role", null), null);

        Assert.Equal(JobImportErrorCodes.Unreadable, result.Error?.Code);
        Assert.Equal("We couldn't read that page.", result.Error?.Detail);
        Assert.Equal("failed", Outcome(scenario));
    }

    [Fact]
    public async Task ACallerWhoHasGone_IsNotAnsweredAsAnUnreadablePage()
    {
        var scenario = new Scenario(new FetchedPage(PageFetchOutcome.Fetched, Listing));
        scenario.Pages.Throws = new OperationCanceledException();
        using var gone = new CancellationTokenSource();
        await gone.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => scenario.Service.ImportAsync(new ImportJobRequest("https://jobs.example.org/role", null), null, gone.Token));
    }

    private static string? Outcome(Scenario scenario) =>
        JsonSerializer.SerializeToElement(Assert.Single(scenario.Analytics.Events).Payload).GetProperty("outcome").GetString();

    private sealed class Scenario
    {
        public Scenario(FetchedPage page)
        {
            Pages = new FakePages(page);
            Service = new JobImportService(
                Pages, Turnstile, Analytics, new FixedClock(), Microsoft.Extensions.Logging.Abstractions.NullLogger<JobImportService>.Instance);
        }

        public FakePages Pages { get; }
        public StubTurnstile Turnstile { get; } = new();
        public RecordingAnalytics Analytics { get; } = new();
        public JobImportService Service { get; }
    }

    private sealed class FakePages(FetchedPage page) : IJobPageFetcher
    {
        public string? Asked { get; private set; }

        public Exception? Throws { get; set; }

        public Task<FetchedPage> FetchAsync(string url, CancellationToken ct = default)
        {
            Asked = url;
            return Throws is null ? Task.FromResult(page) : Task.FromException<FetchedPage>(Throws);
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

    private sealed class RecordingAnalytics : IAnalyticsSink
    {
        public List<(string Name, object? Payload)> Events { get; } = [];
        public bool Throws { get; set; }

        public Task TrackAsync(string eventType, object? payload = null, string? sessionId = null, CancellationToken ct = default)
        {
            if (Throws)
            {
                throw new InvalidOperationException("The sink is down.");
            }

            Events.Add((eventType, payload));
            return Task.CompletedTask;
        }
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(2026, 11, 21, 15, 0, 0, TimeSpan.Zero);
    }
}
