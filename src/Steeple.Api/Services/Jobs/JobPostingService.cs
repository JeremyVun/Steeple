using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <inheritdoc cref="IJobPostingService" />
public sealed class JobPostingService(
    IJobPostingRepository jobs,
    ITownGeocoder towns,
    ITurnstileVerifier turnstile,
    IEmailGateway email,
    IAnalyticsSink analytics,
    IServiceTransaction transactions,
    TimeProvider clock,
    IOptions<JobsOptions> jobsOptions,
    IOptions<EmailOptions> emailOptions,
    ILogger<JobPostingService> logger) : IJobPostingService
{
    /// <summary>The most roles one account may have listed at once.</summary>
    public const int MaxListedRoles = 20;

    /// <summary>The most roles <c>GET /me/jobs</c> returns, newest first.</summary>
    public const int MyJobsCap = 200;

    private const int MaxTownLength = 120;

    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);

    /// <inheritdoc />
    public async Task<JobPostingResult<CreateOutcome<MyJobDto>>> PublishAsync(
        Guid callerId, SaveJobRequest request, Guid? idempotencyKey, string? remoteIp, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow();

        // A replay is the first request's answer, so it is not asked for a fresh Turnstile token.
        if (await FindReplayAsync(callerId, idempotencyKey, ct).ConfigureAwait(false) is { } replayed)
        {
            return Published(await PresentAsync(replayed, now, ct).ConfigureAwait(false), created: false);
        }

        if (!await turnstile.VerifyAsync(request.TurnstileToken, remoteIp, ct).ConfigureAwait(false))
        {
            return JobPostingResult<CreateOutcome<MyJobDto>>.Fail(
                new JobPostingError(JobPostingErrorCodes.TurnstileFailed, "Turnstile verification failed."));
        }

        var (draft, errors) = JobPostingRules.Read(request, now);
        if (draft is null)
        {
            return JobPostingResult<CreateOutcome<MyJobDto>>.Fail(Invalid(errors));
        }

        var (place, placeError) = await ResolvePlaceAsync(draft.Place, ct).ConfigureAwait(false);
        if (placeError is not null)
        {
            return JobPostingResult<CreateOutcome<MyJobDto>>.Fail(placeError);
        }

        var outcome = await transactions.RunAsync(
            () => PublishCoreAsync(callerId, draft, place, request.StatementVersion, idempotencyKey, now, ct), ct).ConfigureAwait(false);
        if (outcome.Error is not null)
        {
            return JobPostingResult<CreateOutcome<MyJobDto>>.Fail(outcome.Error);
        }

        var job = outcome.Job!;
        if (!outcome.Created)
        {
            return Published(await PresentAsync(job, now, ct).ConfigureAwait(false), created: false);
        }

        if (outcome.Affirmed)
        {
            await TrackSafelyAsync(
                "organization_affirmed",
                new { organizationId = job.OrganizationId, statementVersion = JobStatement.CurrentVersion }).ConfigureAwait(false);
        }

        await TrackSafelyAsync("job_posted", new
        {
            jobId = job.Id,
            organizationId = job.OrganizationId,
            roleType = JobPresentation.Token(job.RoleType),
            employment = JobPresentation.Token(job.Employment),
            employerKind = JobPresentation.Token(job.Organization!.Kind),
            state = job.Place?.State,
            isRemote = job.IsRemote,
            payStated = job.PayMin is not null,
            closingDateStated = job.ClosingDate is not null,
            imported = job.SourceUrl is not null,
        }).ConfigureAwait(false);
        await TellOperatorAsync(job).ConfigureAwait(false);

        return Published(job.ToMyJobDto(now, applicationCount: 0), created: true);
    }

    /// <inheritdoc />
    public async Task<JobPostingResult<MyJobDto>> EditAsync(
        Guid callerId, Guid jobId, JsonElement changes, CancellationToken ct = default)
    {
        if (await jobs.FindOwnedAsync(jobId, callerId, ct).ConfigureAwait(false) is not { } job)
        {
            return JobPostingResult<MyJobDto>.Fail(NotFound());
        }

        if (Overlay(job, changes) is not { } request)
        {
            return JobPostingResult<MyJobDto>.Fail(new JobPostingError(
                JobPostingErrorCodes.InvalidRequest, "Send the fields to change as a JSON object, each of the type the role holds."));
        }

        var now = clock.GetUtcNow();
        var (draft, errors) = JobPostingRules.Read(request, now, job.ClosingDate);
        if (draft is null)
        {
            return JobPostingResult<MyJobDto>.Fail(Invalid(errors));
        }

        var leaving = job.Organization!;
        var renaming = !string.Equals(draft.OrganizationName, leaving.Name, StringComparison.OrdinalIgnoreCase);

        var (place, placeError) = await ResolvePlaceAsync(draft.Place, ct).ConfigureAwait(false);
        if (placeError is not null)
        {
            return JobPostingResult<MyJobDto>.Fail(placeError);
        }

        var affirmed = false;
        var refused = await transactions.RunAsync<JobPostingError?>(
            async () =>
            {
                affirmed = false;
                if (renaming)
                {
                    await jobs.LockOwnerAsync(callerId, ct).ConfigureAwait(false);
                    var (renameError, affirming) = await RenameAsync(
                        callerId, job, draft.OrganizationName, request.StatementVersion, now, ct).ConfigureAwait(false);
                    if (renameError is not null)
                    {
                        return renameError;
                    }

                    affirmed = affirming;
                }

                // A changed closing date sets the expiry as reopening with it would, so an expired role is listed again.
                if (draft.ClosingDate != job.ClosingDate)
                {
                    var expiresAt = JobListingRule.ExpiresAt(draft.ClosingDate, now);
                    if (await RelistingRefusedAsync(callerId, job, expiresAt, now, ct).ConfigureAwait(false) is { } error)
                    {
                        return error;
                    }

                    job.ExpiresAtUtc = expiresAt;
                }

                var stored = await StoreAsync(place, ct).ConfigureAwait(false);
                Describe(job.Organization!, draft, now);
                Write(job, draft, stored, now);
                await jobs.SaveChangesAsync(ct).ConfigureAwait(false);
                if (job.OrganizationId != leaving.Id)
                {
                    await jobs.DeleteOrganizationIfUnusedAsync(leaving.Id, ct).ConfigureAwait(false);
                }

                return null;
            },
            ct).ConfigureAwait(false);
        if (refused is not null)
        {
            return JobPostingResult<MyJobDto>.Fail(refused);
        }

        if (affirmed)
        {
            await TrackSafelyAsync(
                "organization_affirmed",
                new { organizationId = job.OrganizationId, statementVersion = JobStatement.CurrentVersion }).ConfigureAwait(false);
        }

        await TrackSafelyAsync("job_edited", new { jobId = job.Id }).ConfigureAwait(false);
        return JobPostingResult<MyJobDto>.Ok(await PresentAsync(job, now, ct).ConfigureAwait(false));
    }

    /// <inheritdoc />
    public async Task<JobPostingResult<MyJobDto>> CloseAsync(Guid callerId, Guid jobId, CancellationToken ct = default)
    {
        if (await jobs.FindOwnedAsync(jobId, callerId, ct).ConfigureAwait(false) is not { } job)
        {
            return JobPostingResult<MyJobDto>.Fail(NotFound());
        }

        var now = clock.GetUtcNow();
        if (job.Status != JobStatus.Closed)
        {
            job.Status = JobStatus.Closed;
            job.ClosedAtUtc = now;
            job.UpdatedAtUtc = now;
            await jobs.SaveChangesAsync(ct).ConfigureAwait(false);
            await TrackSafelyAsync("job_closed", new { jobId = job.Id }).ConfigureAwait(false);
        }

        return JobPostingResult<MyJobDto>.Ok(await PresentAsync(job, now, ct).ConfigureAwait(false));
    }

    /// <inheritdoc />
    public async Task<JobPostingResult<MyJobDto>> ReopenAsync(
        Guid callerId, Guid jobId, ReopenJobRequest? request, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow();
        var (job, error) = await transactions.RunAsync(
            () => ReopenCoreAsync(callerId, jobId, request, now, ct), ct).ConfigureAwait(false);
        if (error is not null)
        {
            return JobPostingResult<MyJobDto>.Fail(error);
        }

        await TrackSafelyAsync("job_reopened", new { jobId }).ConfigureAwait(false);
        return JobPostingResult<MyJobDto>.Ok(await PresentAsync(job!, now, ct).ConfigureAwait(false));
    }

    /// <inheritdoc />
    public async Task<MyJobsDto> GetMineAsync(Guid callerId, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow();
        var owned = await jobs.GetOwnedAsync(callerId, MyJobsCap, ct).ConfigureAwait(false);
        var counts = await jobs.CountApplicationsAsync(owned.Select(job => job.Id).ToList(), ct).ConfigureAwait(false);
        var organizations = await jobs.GetOrganizationsAsync(callerId, ct).ConfigureAwait(false);
        return new MyJobsDto(
            owned.Select(job => job.ToMyJobDto(now, counts.GetValueOrDefault(job.Id))).ToList(),
            organizations.Select(organization => organization.ToMyDto()).ToList());
    }

    private async Task<PublishOutcome> PublishCoreAsync(
        Guid callerId, JobDraft draft, ResolvedPlace? place, string? statementVersion, Guid? idempotencyKey,
        DateTimeOffset now, CancellationToken ct)
    {
        await jobs.LockOwnerAsync(callerId, ct).ConfigureAwait(false);

        // Two requests with one key take turns at the lock, so the second finds the first's role here.
        if (await FindReplayAsync(callerId, idempotencyKey, ct).ConfigureAwait(false) is { } first)
        {
            return new PublishOutcome(first, Created: false, Affirmed: false, Error: null);
        }

        var organization = await jobs.FindOrganizationAsync(callerId, draft.OrganizationName, ct).ConfigureAwait(false);
        var affirming = organization is null || !JobStatement.HasConfirmed(organization);
        if (affirming && JobStatement.Problem(statementVersion, "Confirm the statement of faith to continue.") is { } statementProblem)
        {
            return new PublishOutcome(null, Created: false, Affirmed: false, statementProblem);
        }

        if (await jobs.CountListedAsync(callerId, now, ct).ConfigureAwait(false) >= MaxListedRoles)
        {
            return new PublishOutcome(null, Created: false, Affirmed: false, TooManyRoles());
        }

        organization ??= new JobOrganization { Id = Guid.NewGuid(), OwnerUserId = callerId, CreatedAtUtc = now };
        Describe(organization, draft, now);
        if (affirming)
        {
            Affirm(organization, callerId, now);
        }

        var id = Guid.NewGuid();
        var job = new Job
        {
            Id = id,
            OrganizationId = organization.Id,
            Organization = organization,
            Slug = JobSlug.For(draft.Title, draft.OrganizationName, id),
            Status = JobStatus.Open,
            PublishedAtUtc = now,
            ExpiresAtUtc = JobListingRule.ExpiresAt(draft.ClosingDate, now),
            CreatedAtUtc = now,
        };
        Write(job, draft, await StoreAsync(place, ct).ConfigureAwait(false), now);

        var spent = idempotencyKey is { } key
            ? new IdempotencyRecord
            {
                UserId = callerId, Scope = IdempotencyScopes.JobPost, Key = key, ResourceId = id, CreatedAtUtc = now,
            }
            : null;
        await jobs.AddAsync(job, spent, ct).ConfigureAwait(false);
        return new PublishOutcome(job, Created: true, affirming, Error: null);
    }

    private async Task<(Job? Job, JobPostingError? Error)> ReopenCoreAsync(
        Guid callerId, Guid jobId, ReopenJobRequest? request, DateTimeOffset now, CancellationToken ct)
    {
        await jobs.LockOwnerAsync(callerId, ct).ConfigureAwait(false);
        if (await jobs.FindOwnedAsync(jobId, callerId, ct).ConfigureAwait(false) is not { } job)
        {
            return (null, NotFound());
        }

        if (job.TakenDownAtUtc is not null)
        {
            return (null, new JobPostingError(
                JobPostingErrorCodes.TakenDown, "Steeple took this role down, so it can't be reopened."));
        }

        var closingDate = request is null ? job.ClosingDate : request.ClosingDate;
        var noClosingDate = request is null ? job.NoClosingDate : request.NoClosingDate;
        if (JobPostingRules.ClosingDateProblem(closingDate, noClosingDate, now) is { } problem)
        {
            return (null, Invalid("closingDate", problem));
        }

        if (!JobListingRule.IsListed(job, now)
            && await jobs.CountListedAsync(callerId, now, ct).ConfigureAwait(false) >= MaxListedRoles)
        {
            return (null, TooManyRoles());
        }

        job.Status = JobStatus.Open;
        job.ClosedAtUtc = null;
        job.ClosingDate = closingDate;
        job.NoClosingDate = noClosingDate;
        job.ExpiresAtUtc = JobListingRule.ExpiresAt(closingDate, now);
        job.UpdatedAtUtc = now;
        await jobs.SaveChangesAsync(ct).ConfigureAwait(false);
        return (job, null);
    }

    /// <summary>
    /// A new employer name on an edit (design §17.15, C2). The role moves to the caller's organization of
    /// that name, which must then have confirmed the statement as a publish would; with none, the role's
    /// own organization takes the name, unless another role is posted under it.
    /// </summary>
    private async Task<(JobPostingError? Error, bool Affirmed)> RenameAsync(
        Guid callerId, Job job, string name, string? statementVersion, DateTimeOffset now, CancellationToken ct)
    {
        if (await jobs.FindOrganizationAsync(callerId, name, ct).ConfigureAwait(false) is not { } target)
        {
            return await jobs.HasOtherRolesAsync(job.OrganizationId, job.Id, ct).ConfigureAwait(false)
                ? (Invalid(
                    "organization.name",
                    $"Your other roles are posted under {job.Organization!.Name}. To use another name, post a new role."), false)
                : (null, false);
        }

        var affirming = !JobStatement.HasConfirmed(target);
        if (affirming)
        {
            if (JobStatement.Problem(statementVersion, "Confirm the statement of faith to continue.") is { } problem)
            {
                return (problem, false);
            }

            Affirm(target, callerId, now);
        }

        job.OrganizationId = target.Id;
        job.Organization = target;
        return (null, affirming);
    }

    private static void Affirm(JobOrganization organization, Guid callerId, DateTimeOffset now)
    {
        organization.StatementVersion = JobStatement.CurrentVersion;
        organization.AffirmedAtUtc = now;
        organization.AffirmedByUserId = callerId;
        organization.UpdatedAtUtc = now;
    }

    /// <summary>Why an edit may not put an expired role back on the board: the limit a reopen is held to.</summary>
    private async Task<JobPostingError?> RelistingRefusedAsync(
        Guid callerId, Job job, DateTimeOffset expiresAt, DateTimeOffset now, CancellationToken ct)
    {
        var relisting = job.Status == JobStatus.Open && job.TakenDownAtUtc is null
            && !JobListingRule.IsListed(job, now) && expiresAt > now;
        if (!relisting)
        {
            return null;
        }

        await jobs.LockOwnerAsync(callerId, ct).ConfigureAwait(false);
        return await jobs.CountListedAsync(callerId, now, ct).ConfigureAwait(false) >= MaxListedRoles ? TooManyRoles() : null;
    }

    private async Task<Job?> FindReplayAsync(Guid callerId, Guid? idempotencyKey, CancellationToken ct) =>
        idempotencyKey is { } key
        && await jobs.FindIdempotentJobIdAsync(callerId, key, ct).ConfigureAwait(false) is { } jobId
            ? await jobs.FindOwnedAsync(jobId, callerId, ct).ConfigureAwait(false)
            : null;

    /// <summary>
    /// The stored town for what the employer typed, or one the geocoder found and nothing has
    /// stored yet. The row keeps the provider's spelling, so a typing slip does not become a town.
    /// </summary>
    private async Task<(ResolvedPlace? Place, JobPostingError? Error)> ResolvePlaceAsync(
        JobDraftPlace? typed, CancellationToken ct)
    {
        if (typed is null)
        {
            return (null, null);
        }

        if (await jobs.FindPlaceAsync(typed.Town, typed.State, ct).ConfigureAwait(false) is { } known)
        {
            return (new ResolvedPlace(known, IsNew: false), null);
        }

        var found = await towns.GeocodeTownAsync($"{typed.Town}, {typed.State}", ct).ConfigureAwait(false);

        // A town of that name in another state is not the one the employer chose.
        if (found is null
            || found.State != typed.State
            || found.Town.Length is 0 or > MaxTownLength
            || !TownMatch.Names(typed.Town, found.Town))
        {
            var message = "Couldn’t find that town. Check the spelling and state.";
            return (null, new JobPostingError(JobPostingErrorCodes.PlaceNotFound, message, FieldErrors("place.town", message)));
        }

        // Storing it yields to a row of the same name, so a corrected spelling lands on the town already there.
        return (
            new ResolvedPlace(
                new JobPlace
                {
                    Id = Guid.NewGuid(),
                    Town = found.Town,
                    State = found.State,
                    Latitude = found.Point.Latitude,
                    Longitude = found.Point.Longitude,
                    AreaKey = JobAreas.KeyFor(found.State, found.Point.Latitude, found.Point.Longitude),
                    CreatedAtUtc = clock.GetUtcNow(),
                },
                IsNew: true),
            null);
    }

    private async Task<JobPlace?> StoreAsync(ResolvedPlace? place, CancellationToken ct) =>
        place is { IsNew: true }
            ? await jobs.AddPlaceIfAbsentAsync(place.Place, ct).ConfigureAwait(false)
            : place?.Place;

    private async Task<MyJobDto> PresentAsync(Job job, DateTimeOffset now, CancellationToken ct)
    {
        var counts = await jobs.CountApplicationsAsync([job.Id], ct).ConfigureAwait(false);
        return job.ToMyJobDto(now, counts.GetValueOrDefault(job.Id));
    }

    private static void Describe(JobOrganization organization, JobDraft draft, DateTimeOffset now)
    {
        if (organization.Name == draft.OrganizationName && organization.Kind == draft.OrganizationKind
            && organization.Tradition == draft.Tradition && organization.Website == draft.Website
            && organization.About == draft.About)
        {
            return;
        }

        organization.Name = draft.OrganizationName;
        organization.Kind = draft.OrganizationKind;
        organization.Tradition = draft.Tradition;
        organization.Website = draft.Website;
        organization.About = draft.About;
        organization.UpdatedAtUtc = now;
    }

    private static void Write(Job job, JobDraft draft, JobPlace? place, DateTimeOffset now)
    {
        job.Title = draft.Title;
        job.RoleType = draft.RoleType;
        job.Employment = draft.Employment;
        job.HoursNote = draft.HoursNote;
        job.HoursPerWeek = draft.HoursPerWeek;
        job.IsRemote = draft.IsRemote;
        job.Place = place;
        job.PlaceId = place?.Id;
        job.PayMin = draft.PayMin;
        job.PayMax = draft.PayMax;
        job.PayPeriod = draft.PayPeriod;
        job.PayText = draft.PayText;
        job.Housing = draft.Housing;
        job.StatementOfFaith = draft.StatementOfFaith;
        job.ClosingDate = draft.ClosingDate;
        job.NoClosingDate = draft.NoClosingDate;
        job.Summary = draft.Summary;
        job.SourceUrl = draft.SourceUrl;
        job.Extra = draft.Extra;
        job.UpdatedAtUtc = now;
    }

    /// <summary>The stored role with the named fields replaced, or null when the changes are not a role's fields.</summary>
    private static SaveJobRequest? Overlay(Job job, JsonElement changes)
    {
        if (changes.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        var role = JsonSerializer.SerializeToNode(job.ToSaveRequest(), Wire)!.AsObject();
        foreach (var change in changes.EnumerateObject())
        {
            role[change.Name] = JsonNode.Parse(change.Value.GetRawText());
        }

        try
        {
            return role.Deserialize<SaveJobRequest>(Wire);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static JobPostingError TooManyRoles() =>
        new(
            JobPostingErrorCodes.TooManyRoles,
            $"You have {MaxListedRoles} roles listed, which is the most one account can have. Close one to list another.");

    private static JobPostingError NotFound() => new(JobPostingErrorCodes.NotFound, "Role not found.");

    private static JobPostingError Invalid(IReadOnlyDictionary<string, string[]> errors) =>
        new(
            JobPostingErrorCodes.ValidationFailed,
            "Some details are missing or need changing.",
            new Dictionary<string, object?> { ["errors"] = errors });

    private static JobPostingError Invalid(string field, string message) =>
        new(JobPostingErrorCodes.ValidationFailed, "Some details are missing or need changing.", FieldErrors(field, message));

    private static Dictionary<string, object?> FieldErrors(string field, string message) =>
        new() { ["errors"] = new Dictionary<string, string[]> { [field] = [message] } };

    private static JobPostingResult<CreateOutcome<MyJobDto>> Published(MyJobDto job, bool created) =>
        JobPostingResult<CreateOutcome<MyJobDto>>.Ok(new CreateOutcome<MyJobDto>(job, created));

    /// <summary>One plain email per published role; a failure is logged and the role stays published.</summary>
    private async Task TellOperatorAsync(Job job)
    {
        var operatorEmail = jobsOptions.Value.OperatorEmail?.Trim();
        if (string.IsNullOrEmpty(operatorEmail))
        {
            return;
        }

        var employer = job.Organization!.Name;
        var where = (job.IsRemote, job.Place) switch
        {
            (true, null) => "Remote",
            (true, { } office) => $"Remote ({office.Town}, {office.State})",
            (false, { } place) => $"{place.Town}, {place.State}",
            _ => "",
        };
        var lines = new List<string> { "A role was published on Steeple.", "", job.Title, employer, where };
        var webBase = emailOptions.Value.WebBaseUrl.TrimEnd('/');
        if (webBase.Length > 0)
        {
            lines.AddRange(["", $"{webBase}/role/{job.Slug}"]);
        }

        lines.AddRange(["", "You can take it down from the Jobs page in Admin."]);

        try
        {
            // Not the request's token: the role is committed, and a caller who has gone away must not cancel this.
            await email.SendAsync(
                operatorEmail,
                new EmailContent($"New role: {job.Title} at {employer}", string.Join('\n', lines)),
                CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "The operator email for role {JobId} was not sent; the role is published.", job.Id);
        }
    }

    private async Task TrackSafelyAsync(string eventType, object payload)
    {
        try
        {
            await analytics.TrackAsync(eventType, payload).ConfigureAwait(false);
        }
        catch
        {
            // Best-effort: analytics must never fail a posting operation.
        }
    }

    private sealed record ResolvedPlace(JobPlace Place, bool IsNew);

    private sealed record PublishOutcome(Job? Job, bool Created, bool Affirmed, JobPostingError? Error);
}
