using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Controllers.Jobs;

/// <summary>What the caller has posted on the job board (docs/contracts/jobs.md). Web-only.</summary>
[ApiController]
[Authorize]
[RequireActiveAccount]
[Route("api/v1/me/jobs")]
public sealed class MyJobsController(IJobPostingService posting) : ControllerBase
{
    /// <summary>The caller's roles in any status, newest first, with how many applications each has.</summary>
    [HttpGet]
    [EnableRateLimiting(RateLimitPolicies.JobsAccount)]
    public async Task<ActionResult<MyJobsDto>> Mine(CancellationToken ct) =>
        Ok(await posting.GetMineAsync(User.GetUserId(), ct));
}
