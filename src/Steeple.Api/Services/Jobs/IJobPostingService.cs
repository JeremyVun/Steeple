using System.Text.Json;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// An employer's side of the job board (docs/contracts/jobs.md): publishing a role, editing,
/// closing and reopening it, and reading back what they posted. Every route but publishing
/// answers <see cref="JobPostingErrorCodes.NotFound"/> for a role the caller does not own.
/// </summary>
public interface IJobPostingService
{
    /// <summary>
    /// Publishes a role, public at once. A replay of a spent <paramref name="idempotencyKey"/>
    /// answers the first role with <c>Created: false</c>.
    /// </summary>
    Task<JobPostingResult<CreateOutcome<MyJobDto>>> PublishAsync(
        Guid callerId, SaveJobRequest request, Guid? idempotencyKey, string? remoteIp, CancellationToken ct = default);

    /// <summary>
    /// Lays <paramref name="changes"/> over the role: a field named there is replaced whole, null
    /// clears it, and a field left out keeps its value. The slug never changes.
    /// </summary>
    Task<JobPostingResult<MyJobDto>> EditAsync(Guid callerId, Guid jobId, JsonElement changes, CancellationToken ct = default);

    Task<JobPostingResult<MyJobDto>> CloseAsync(Guid callerId, Guid jobId, CancellationToken ct = default);

    /// <summary>Lists the role again from now; <paramref name="request"/>, when sent, replaces its closing date.</summary>
    Task<JobPostingResult<MyJobDto>> ReopenAsync(
        Guid callerId, Guid jobId, ReopenJobRequest? request, CancellationToken ct = default);

    /// <summary>The caller's roles in any status, newest first, and the employers they have posted for.</summary>
    Task<MyJobsDto> GetMineAsync(Guid callerId, CancellationToken ct = default);
}

/// <summary>Result envelope for posting use-cases (same idiom as <c>ManageResult</c>).</summary>
public sealed record JobPostingResult<T>(T? Value, JobPostingError? Error) where T : class
{
    public static JobPostingResult<T> Ok(T value) => new(value, null);

    public static JobPostingResult<T> Fail(JobPostingError error) => new(null, error);
}

/// <summary>A posting failure: stable ProblemDetails <c>code</c>, a sentence for the person, and any extra members.</summary>
/// <param name="Extensions">Ride beside <c>code</c>: <c>errors</c> by field, or <c>statementVersion</c>.</param>
public sealed record JobPostingError(string Code, string Detail, IReadOnlyDictionary<string, object?>? Extensions = null);

/// <summary>Stable ProblemDetails <c>code</c> values for the posting routes (docs/contracts/jobs.md).</summary>
public static class JobPostingErrorCodes
{
    /// <summary>Unknown role, or one the caller does not own (no existence leak).</summary>
    public const string NotFound = "not_found";

    /// <summary>The body is not a role: not a JSON object, or a field of the wrong type.</summary>
    public const string InvalidRequest = "invalid_request";

    /// <summary>One or more fields are missing or unacceptable; <c>errors</c> names each.</summary>
    public const string ValidationFailed = "validation_failed";

    public const string PlaceNotFound = "place_not_found";

    /// <summary>The organization has not confirmed the current statement and the request did not carry it.</summary>
    public const string AffirmationRequired = "affirmation_required";

    /// <summary>The request confirmed a statement version that is not the current one.</summary>
    public const string InvalidStatement = "invalid_statement";

    public const string TooManyRoles = "too_many_roles";

    public const string TurnstileFailed = "turnstile_failed";

    /// <summary>The operator took the role down, so its owner cannot reopen it.</summary>
    public const string TakenDown = "taken_down";
}
