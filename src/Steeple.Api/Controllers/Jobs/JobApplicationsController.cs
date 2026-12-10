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

    /// <summary>Applies once: multipart <c>note</c>, <c>replyEmail</c>, <c>resume</c>, <c>name</c>, <c>extra</c>, <c>statementVersion</c> and <c>turnstileToken</c>.</summary>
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
        [FromForm] string? statementVersion,
        IFormFile? resume,
        CancellationToken ct)
    {
        await using var content = resume?.OpenReadStream();

        // Read raw because binding turns an empty part into null, and an empty name is a mistake, not no name.
        var name = Request.Form.TryGetValue("name", out var typedName) ? typedName.ToString() : null;
        var result = await applications.ApplyAsync(
            User.GetUserId(),
            slug,
            new JobApplicationSubmission(note, replyEmail, extra, content, resume?.FileName, turnstileToken, name, statementVersion),
            HttpContext.Connection.RemoteIpAddress?.ToString(),
            ct);
        return result.Error is null ? StatusCode(StatusCodes.Status201Created, result.Value) : ToProblem(result.Error);
    }

    /// <summary>Changes the caller's application: the apply form's parts, with <c>resume</c> optional.</summary>
    [HttpPut("me/job-applications/{id:guid}")]
    [EnableRateLimiting(RateLimitPolicies.JobsApply)]
    [RequestSizeLimit(MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxRequestBytes)]
    public async Task<ActionResult<MyJobApplicationDto>> Change(
        Guid id,
        [FromForm] string? note,
        [FromForm] string? replyEmail,
        [FromForm] string? extra,
        IFormFile? resume,
        CancellationToken ct)
    {
        await using var content = resume?.OpenReadStream();
        var name = Request.Form.TryGetValue("name", out var typedName) ? typedName.ToString() : null;
        var result = await applications.ChangeAsync(
            User.GetUserId(),
            id,
            new JobApplicationSubmission(note, replyEmail, extra, content, resume?.FileName, TurnstileToken: null, name),
            ct);
        return result.Error is null ? Ok(result.Value) : ToProblem(result.Error);
    }

    /// <summary>Withdraws the caller's application and tells the role's owner.</summary>
    [HttpDelete("me/job-applications/{id:guid}")]
    [EnableRateLimiting(RateLimitPolicies.JobsApply)]
    public async Task<IActionResult> Withdraw(Guid id, CancellationToken ct) =>
        await applications.WithdrawAsync(User.GetUserId(), id, ct) ? NoContent() : NotFoundProblem("Application not found.");

    /// <summary>The role's owner marks an application opened, sets its status, or both.</summary>
    [HttpPatch("me/jobs/{id:guid}/applications/{applicationId:guid}")]
    [EnableRateLimiting(RateLimitPolicies.Manage)]
    public async Task<ActionResult<ReceivedJobApplicationDto>> Mark(
        Guid id, Guid applicationId, [FromBody] MarkJobApplicationRequest mark, CancellationToken ct)
    {
        var result = await applications.MarkAsync(User.GetUserId(), id, applicationId, mark, ct);
        return result.Error is null ? Ok(result.Value) : ToProblem(result.Error);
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
            JobPostingErrorCodes.InvalidStatement => StatusCodes.Status400BadRequest,
            JobApplicationErrorCodes.AlreadyApplied => StatusCodes.Status409Conflict,
            // validation_failed / unsupported_file / own_role / affirmation_required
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
