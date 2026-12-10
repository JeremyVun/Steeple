namespace Steeple.Api.Services.Jobs;

/// <summary>Persistence port for job-board reads. Both reads apply <see cref="JobListingRule"/>.</summary>
public interface IJobRepository
{
    /// <summary>The newest <paramref name="limit"/> listed roles, newest first, and how many are listed in all.</summary>
    Task<ListedJobs> GetListedAsync(DateTimeOffset now, int limit, CancellationToken ct = default);

    /// <summary>A listed role with its organization and place, or null when the slug is unknown or the role is not listed.</summary>
    Task<Job?> FindListedBySlugAsync(string slug, DateTimeOffset now, CancellationToken ct = default);

    /// <summary>Every listed role's slug and when its page last changed, newest first, for the sitemap.</summary>
    Task<IReadOnlyList<ListedJobAddress>> GetListedAddressesAsync(DateTimeOffset now, CancellationToken ct = default);
}

/// <summary>A listed role's public slug and the later of its own and its employer's last change.</summary>
public sealed record ListedJobAddress(string Slug, DateTimeOffset LastModifiedUtc);

/// <summary>One page of the board and the true number of listed roles.</summary>
public sealed record ListedJobs(IReadOnlyList<ListedJob> Jobs, int TotalCount);

/// <summary>The columns a board row needs, so a board read never loads a role's long text.</summary>
public sealed record ListedJob(
    string Slug,
    string Title,
    string EmployerName,
    JobEmployerKind EmployerKind,
    string? Tradition,
    JobRoleType RoleType,
    JobEmployment Employment,
    string? HoursNote,
    short? HoursPerWeek,
    ListedJobPlace? Place,
    bool IsRemote,
    decimal? PayMin,
    decimal? PayMax,
    JobPayPeriod? PayPeriod,
    string? PayText,
    bool? Housing,
    DateOnly? ClosingDate,
    bool NoClosingDate,
    DateTimeOffset PublishedAtUtc);

/// <summary>A role's town and its centre, and the role's own address and point when it has them.</summary>
public sealed record ListedJobPlace(
    string Town,
    string State,
    double Latitude,
    double Longitude,
    string? AreaKey,
    string? AddressLine = null,
    string? Postcode = null,
    double? AddressLatitude = null,
    double? AddressLongitude = null);
