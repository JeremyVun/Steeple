using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <inheritdoc cref="IJobImportService" />
public sealed class JobImportService(
    IJobPageFetcher pages,
    ITurnstileVerifier turnstile,
    IAnalyticsSink analytics,
    TimeProvider clock,
    ILogger<JobImportService> logger) : IJobImportService
{
    /// <summary>The longest address a role keeps as its source (<c>jobs.SourceUrl</c>).</summary>
    public const int MaxSourceUrlLength = 500;

    /// <inheritdoc />
    public async Task<JobPostingResult<JobImportDto>> ImportAsync(
        ImportJobRequest request, string? remoteIp, CancellationToken ct = default)
    {
        if (!await turnstile.VerifyAsync(request.TurnstileToken, remoteIp, ct).ConfigureAwait(false))
        {
            return JobPostingResult<JobImportDto>.Fail(
                new JobPostingError(JobPostingErrorCodes.TurnstileFailed, "Turnstile verification failed."));
        }

        var url = request.Url?.Trim() ?? "";
        var host = Uri.TryCreate(url, UriKind.Absolute, out var address) ? address.IdnHost.ToLowerInvariant() : null;

        JobImportDto? role;
        try
        {
            var page = await pages.FetchAsync(url, ct).ConfigureAwait(false);
            if (page.Outcome != PageFetchOutcome.Fetched)
            {
                return await UnreadableAsync(page.Outcome == PageFetchOutcome.Refused ? "refused" : "failed", host).ConfigureAwait(false);
            }

            role = JobPostingExtractor.Read(page.Html ?? "", clock.GetUtcNow());
        }
        // A stranger chose the page, so nothing it holds may become a server error or say what went wrong.
        catch (Exception exception) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("Import threw {Reason} while reading a page.", exception.GetType().Name);
            return await UnreadableAsync("failed", host).ConfigureAwait(false);
        }

        if (role is null)
        {
            return await UnreadableAsync("no_title", host).ConfigureAwait(false);
        }

        await TrackSafelyAsync("read", host).ConfigureAwait(false);
        var source = address?.GetLeftPart(UriPartial.Query);
        return JobPostingResult<JobImportDto>.Ok(role with { SourceUrl = source?.Length <= MaxSourceUrlLength ? source : null });
    }

    private async Task<JobPostingResult<JobImportDto>> UnreadableAsync(string outcome, string? host)
    {
        await TrackSafelyAsync(outcome, host).ConfigureAwait(false);
        return JobPostingResult<JobImportDto>.Fail(
            new JobPostingError(JobImportErrorCodes.Unreadable, "We couldn't read that page."));
    }

    // The host only: a path or a query can name a person or carry a private link.
    private async Task TrackSafelyAsync(string outcome, string? host)
    {
        try
        {
            await analytics.TrackAsync("job_import_attempted", new { outcome, host }).ConfigureAwait(false);
        }
        catch
        {
            // Best-effort: analytics must never fail an import.
        }
    }
}
