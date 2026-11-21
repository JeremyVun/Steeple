using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Net.Http.Headers;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Controllers.Jobs;

/// <summary>
/// Applying for a role, and reading applications and their résumés (docs/contracts/jobs.md).
/// Web-only. Anyone who neither sent an application nor owns its role is answered 404.
/// </summary>
[ApiController]
[Authorize]
[RequireActiveAccount]
[Route("api/v1")]
public sealed class JobApplicationsController(IJobApplicationService applications) : ControllerBase
{
    // What nginx lets through, so a résumé over the 5 MB rule is refused in words beside its field, not as a bare 413.
    private const long MaxRequestBytes = 11 * 1024 * 1024;

    /// <summary>Applies once: multipart <c>note</c>, <c>replyEmail</c>, <c>resume</c>, <c>extra</c> and <c>turnstileToken</c>.</summary>
    [HttpPost("jobs/{slug}/applications")]
    [RequireCurrentAgreements]
    [EnableRateLimiting(RateLimitPolicies.JobsApply)]
    [RequestSizeLimit(MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxRequestBytes)]
    public async Task<ActionResult<MyJobApplicationDto>> Apply(
        string slug,
        [FromForm] string? note,
        [FromForm] string? replyEmail,
        [FromForm] string? extra,
        [FromForm] string? turnstileToken,
        IFormFile? resume,
        CancellationToken ct)
    {
        await using var content = resume?.OpenReadStream();
        var result = await applications.ApplyAsync(
            User.GetUserId(),
            slug,
            new JobApplicationSubmission(note, replyEmail, extra, content, resume?.FileName, turnstileToken),
            HttpContext.Connection.RemoteIpAddress?.ToString(),
            ct);
        return result.Error is null ? StatusCode(StatusCodes.Status201Created, result.Value) : ToProblem(result.Error);
    }

    /// <summary>The roles the caller applied for, newest first.</summary>
    [HttpGet("me/job-applications")]
    [EnableRateLimiting(RateLimitPolicies.Manage)]
    public async Task<ActionResult<MyJobApplicationsDto>> Mine(CancellationToken ct) =>
        Ok(await applications.GetMineAsync(User.GetUserId(), ct));

    /// <summary>The applications to one of the caller's roles, newest first.</summary>
    [HttpGet("me/jobs/{id:guid}/applications")]
    [EnableRateLimiting(RateLimitPolicies.Manage)]
    public async Task<ActionResult<ReceivedJobApplicationsDto>> Received(Guid id, CancellationToken ct)
    {
        var received = await applications.GetReceivedAsync(User.GetUserId(), id, ct);
        return received is null ? NotFoundProblem("Role not found.") : Ok(received);
    }

    /// <summary>Streams a résumé to the person who sent it or the role's owner: a PDF to open, a Word file to save.</summary>
    [HttpGet("me/job-applications/{id:guid}/resume")]
    [EnableRateLimiting(RateLimitPolicies.Manage)]
    public async Task<IActionResult> Resume(Guid id, CancellationToken ct)
    {
        var resume = await applications.OpenResumeAsync(User.GetUserId(), id, ct);
        if (resume is null)
        {
            return NotFoundProblem("Application not found.");
        }

        var disposition = new ContentDispositionHeaderValue(resume.Inline ? "inline" : "attachment");
        disposition.SetHttpFileName(resume.FileName);
        Response.Headers.ContentDisposition = disposition.ToString();
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return File(resume.Content, resume.ContentType);
    }

    private ObjectResult NotFoundProblem(string detail) =>
        ToProblem(new JobPostingError(JobPostingErrorCodes.NotFound, detail));

    private ObjectResult ToProblem(JobPostingError error)
    {
        var status = error.Code switch
        {
            JobPostingErrorCodes.NotFound => StatusCodes.Status404NotFound,
            JobPostingErrorCodes.TurnstileFailed => StatusCodes.Status403Forbidden,
            JobPostingErrorCodes.InvalidRequest => StatusCodes.Status400BadRequest,
            JobApplicationErrorCodes.AlreadyApplied => StatusCodes.Status409Conflict,
            // validation_failed / unsupported_file / own_role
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
