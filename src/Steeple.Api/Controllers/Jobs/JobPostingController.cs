using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Controllers.Jobs;

/// <summary>
/// An employer's writes on the job board (docs/contracts/jobs.md). Web-only. Owner routes take the
/// role's id and answer 404 for a role that is unknown or someone else's.
/// </summary>
[ApiController]
[Authorize]
[RequireActiveAccount]
[Route("api/v1/jobs")]
[EnableRateLimiting(RateLimitPolicies.JobsPost)]
public sealed class JobPostingController(
    IJobPostingService posting, IJobImportService imports, IJobPlaceSuggestions places) : ControllerBase
{
    /// <summary>
    /// Street addresses and towns for the posting form's Location box. Signed in and limited per
    /// account, because each call reaches the metered geocoder.
    /// </summary>
    [HttpGet("place-suggestions")]
    [EnableRateLimiting(RateLimitPolicies.JobsPlaces)]
    public async Task<ActionResult<IReadOnlyList<JobPlaceSuggestionDto>>> PlaceSuggestions(
        [FromQuery] string? q, CancellationToken ct)
    {
        try
        {
            return Ok(await places.SuggestAsync(q, ct));
        }
        catch (HttpRequestException)
        {
            return Problem(statusCode: StatusCodes.Status503ServiceUnavailable,
                detail: "Address search is unavailable.", extensions: new Dictionary<string, object?> { ["code"] = "location_unavailable" });
        }
    }

    /// <summary>
    /// Reads a role from a public listing's address so the form can be filled from it. Anyone may
    /// ask, signed in or not; nothing is stored.
    /// </summary>
    [HttpPost("import")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.JobsImport)]
    public async Task<ActionResult<JobImportDto>> Import([FromBody] ImportJobRequest request, CancellationToken ct)
    {
        var result = await imports.ImportAsync(request, HttpContext.Connection.RemoteIpAddress?.ToString(), ct);
        return result.Error is null ? Ok(result.Value) : ToProblem(result.Error);
    }

    /// <summary>
    /// Publishes a role, public at once. Replays with the same <c>Idempotency-Key</c> return the
    /// first role as <c>200</c>.
    /// </summary>
    [HttpPost]
    [RequireCurrentAgreements]
    public async Task<ActionResult<MyJobDto>> Publish([FromBody] SaveJobRequest request, CancellationToken ct)
    {
        var result = await posting.PublishAsync(
            User.GetUserId(), request, Request.ReadIdempotencyKey(),
            HttpContext.Connection.RemoteIpAddress?.ToString(), ct);
        if (result.Error is not null)
        {
            return ToProblem(result.Error);
        }

        var outcome = result.Value!;
        return outcome.Created
            ? CreatedAtAction(nameof(JobsController.BySlug), "Jobs", new { slug = outcome.Resource.Slug }, outcome.Resource)
            : Ok(outcome.Resource);
    }

    /// <summary>Replaces the fields the body names, clears those it sets to null, and keeps the rest.</summary>
    [HttpPatch("{id:guid}")]
    public async Task<ActionResult<MyJobDto>> Edit(Guid id, [FromBody] JsonElement changes, CancellationToken ct)
    {
        var result = await posting.EditAsync(User.GetUserId(), id, changes, ct);
        return result.Error is null ? Ok(result.Value) : ToProblem(result.Error);
    }

    [HttpPost("{id:guid}/close")]
    public async Task<ActionResult<MyJobDto>> Close(Guid id, CancellationToken ct)
    {
        var result = await posting.CloseAsync(User.GetUserId(), id, ct);
        return result.Error is null ? Ok(result.Value) : ToProblem(result.Error);
    }

    /// <summary>Lists the role again from now; a body, when sent, replaces its closing date.</summary>
    [HttpPost("{id:guid}/reopen")]
    public async Task<ActionResult<MyJobDto>> Reopen(Guid id, [FromBody] ReopenJobRequest? request, CancellationToken ct)
    {
        var result = await posting.ReopenAsync(User.GetUserId(), id, request, ct);
        return result.Error is null ? Ok(result.Value) : ToProblem(result.Error);
    }

    private ObjectResult ToProblem(JobPostingError error)
    {
        var status = error.Code switch
        {
            JobPostingErrorCodes.NotFound => StatusCodes.Status404NotFound,
            JobPostingErrorCodes.TurnstileFailed => StatusCodes.Status403Forbidden,
            JobPostingErrorCodes.TakenDown => StatusCodes.Status409Conflict,
            JobPostingErrorCodes.InvalidRequest => StatusCodes.Status400BadRequest,
            // validation_failed / place_not_found / too_many_roles / import_unreadable
            _ => StatusCodes.Status422UnprocessableEntity,
        };

        var extensions = new Dictionary<string, object?> { ["code"] = error.Code };
        foreach (var (key, value) in error.Extensions ?? new Dictionary<string, object?>())
        {
            extensions[key] = value;
        }

        return Problem(detail: error.Detail, statusCode: status, extensions: extensions);
    }
}
