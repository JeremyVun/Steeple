using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Controllers.Jobs;

/// <summary>The job board's public, anonymous reads (docs/contracts/jobs.md). Web-only.</summary>
[ApiController]
[Route("api/v1/jobs")]
public sealed class JobsController(IJobReadService jobs) : ControllerBase
{
    /// <summary>Every listed role, newest first, with the areas the board groups them under.</summary>
    [HttpGet]
    [EnableRateLimiting(RateLimitPolicies.Discovery)]
    public async Task<ActionResult<JobBoardDto>> Board(CancellationToken ct) =>
        Ok(await jobs.GetBoardAsync(ct));

    /// <summary>The United States town the Where box could not match on the page; 404 when there is none.</summary>
    [HttpGet("where")]
    [EnableRateLimiting(RateLimitPolicies.JobsWhere)]
    public async Task<ActionResult<JobPlaceDto>> Where([FromQuery] string? q, CancellationToken ct)
    {
        var place = await jobs.FindWhereAsync(q, ct);
        return place is null ? NotFound() : Ok(place);
    }

    /// <summary>One role in full; 404 unless it is listed.</summary>
    [HttpGet("{slug}")]
    [EnableRateLimiting(RateLimitPolicies.Discovery)]
    public async Task<ActionResult<JobDetailDto>> BySlug(string slug, CancellationToken ct)
    {
        var job = await jobs.GetBySlugAsync(slug, ct);
        return job is null ? NotFound() : Ok(job);
    }
}
