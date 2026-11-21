using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Fills a role from the address of a public job listing (docs/contracts/jobs.md). Anyone may
/// ask; nothing is stored, and the answer holds only fields read from the page.
/// </summary>
public interface IJobImportService
{
    /// <summary>
    /// The role the page describes, or <see cref="JobImportErrorCodes.Unreadable"/> for every way
    /// that can fail, so the answer says nothing about what the address led to.
    /// </summary>
    Task<JobPostingResult<JobImportDto>> ImportAsync(ImportJobRequest request, string? remoteIp, CancellationToken ct = default);
}

/// <summary>
/// Port: fetches one public web page for import. It is the only place the API requests an
/// address a stranger supplies, so an implementation must refuse anything that is not a public
/// https page (design §8).
/// </summary>
public interface IJobPageFetcher
{
    Task<FetchedPage> FetchAsync(string url, CancellationToken ct = default);
}

public enum PageFetchOutcome
{
    Fetched,

    /// <summary>The address, or one it redirected to, is not one the API will request.</summary>
    Refused,

    /// <summary>The request was made and did not yield a page: an error, too slow, too large, or not HTML.</summary>
    Failed,
}

/// <param name="Html">The page's text when <see cref="PageFetchOutcome.Fetched"/>, otherwise null.</param>
public sealed record FetchedPage(PageFetchOutcome Outcome, string? Html = null);

public static class JobImportErrorCodes
{
    public const string Unreadable = "import_unreadable";
}
