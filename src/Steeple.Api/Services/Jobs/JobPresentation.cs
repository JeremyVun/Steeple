using System.Text.Json;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>Projects job-board rows and entities onto their wire contracts.</summary>
public static class JobPresentation
{
    public static JobSummaryDto ToSummaryDto(this ListedJob job) =>
        new(
            Slug: job.Slug,
            Title: job.Title,
            Employer: new JobEmployerDto(job.EmployerName, Token(job.EmployerKind), job.Tradition),
            RoleType: Token(job.RoleType),
            Employment: Token(job.Employment),
            HoursNote: job.HoursNote,
            Place: job.Place is { } place
                ? new JobPlaceDto(place.Town, place.State, place.Latitude, place.Longitude, place.AreaKey)
                : null,
            IsRemote: job.IsRemote,
            Pay: ToPayDto(job.PayMin, job.PayMax, job.PayPeriod, job.PayText),
            Housing: job.Housing,
            StatementOfFaith: job.StatementOfFaith,
            ClosingDate: job.ClosingDate,
            NoClosingDate: job.NoClosingDate,
            PublishedAtUtc: job.PublishedAtUtc);

    /// <summary>Maps a role loaded with its organization and place onto a board row.</summary>
    public static JobSummaryDto ToSummaryDto(this Job job)
    {
        var organization = job.Organization
            ?? throw new InvalidOperationException("A role is presented with its organization loaded.");
        return new ListedJob(
            job.Slug, job.Title, organization.Name, organization.Kind, organization.Tradition, job.RoleType,
            job.Employment, job.HoursNote,
            job.Place is { } place
                ? new ListedJobPlace(place.Town, place.State, place.Latitude, place.Longitude, place.AreaKey)
                : null,
            job.IsRemote, job.PayMin, job.PayMax, job.PayPeriod, job.PayText, job.Housing, job.StatementOfFaith,
            job.ClosingDate, job.NoClosingDate, job.PublishedAtUtc).ToSummaryDto();
    }

    /// <summary>Maps a role loaded with its organization and place.</summary>
    public static JobDetailDto ToDetailDto(this Job job)
    {
        var organization = job.Organization
            ?? throw new InvalidOperationException("A role is presented with its organization loaded.");
        return new JobDetailDto(
            Slug: job.Slug,
            Title: job.Title,
            Employer: new JobEmployerDetailDto(
                organization.Name, Token(organization.Kind), organization.Tradition, organization.Website, organization.About),
            RoleType: Token(job.RoleType),
            Employment: Token(job.Employment),
            HoursNote: job.HoursNote,
            Place: job.Place is { } place
                ? new JobPlaceDto(place.Town, place.State, place.Latitude, place.Longitude, place.AreaKey)
                : null,
            IsRemote: job.IsRemote,
            Pay: ToPayDto(job.PayMin, job.PayMax, job.PayPeriod, job.PayText),
            Housing: job.Housing,
            StatementOfFaith: job.StatementOfFaith,
            ClosingDate: job.ClosingDate,
            NoClosingDate: job.NoClosingDate,
            PublishedAtUtc: job.PublishedAtUtc,
            Summary: job.Summary,
            Responsibilities: Lines(job.Responsibilities),
            Qualifications: Lines(job.Qualifications),
            BenefitsText: job.BenefitsText,
            Attendance: job.Attendance,
            Extra: JsonSerializer.Deserialize<Dictionary<string, string>>(job.Extra) ?? new Dictionary<string, string>());
    }

    /// <summary>Maps a role loaded with its organization and place, for its owner.</summary>
    public static MyJobDto ToMyJobDto(this Job job, DateTimeOffset now, int applicationCount)
    {
        var role = job.ToDetailDto();
        return new MyJobDto(
            Id: job.Id,
            Slug: role.Slug,
            Status: Token(JobListingRule.StatusFor(job, now)),
            ApplicationCount: applicationCount,
            Title: role.Title,
            Employer: role.Employer,
            RoleType: role.RoleType,
            Employment: role.Employment,
            HoursNote: role.HoursNote,
            Place: role.Place,
            IsRemote: role.IsRemote,
            Pay: role.Pay,
            Housing: role.Housing,
            StatementOfFaith: role.StatementOfFaith,
            ClosingDate: role.ClosingDate,
            NoClosingDate: role.NoClosingDate,
            PublishedAtUtc: role.PublishedAtUtc,
            Summary: role.Summary,
            Responsibilities: role.Responsibilities,
            Qualifications: role.Qualifications,
            BenefitsText: role.BenefitsText,
            Attendance: role.Attendance,
            Extra: role.Extra,
            SourceUrl: job.SourceUrl,
            ExpiresAtUtc: job.ExpiresAtUtc,
            ClosedAtUtc: job.ClosedAtUtc,
            UpdatedAtUtc: job.UpdatedAtUtc);
    }

    public static MyJobOrganizationDto ToMyDto(this JobOrganization organization) =>
        new(
            organization.Name, Token(organization.Kind), organization.Tradition, organization.Website,
            organization.About, JobStatement.HasConfirmed(organization));

    /// <summary>A stored role in the shape its employer sends, which is what an edit is laid over.</summary>
    public static SaveJobRequest ToSaveRequest(this Job job)
    {
        var organization = job.Organization
            ?? throw new InvalidOperationException("A role is presented with its organization loaded.");
        return new SaveJobRequest(
            Title: job.Title,
            Organization: new JobOrganizationRequest(
                organization.Name, Token(organization.Kind), organization.Tradition, organization.Website, organization.About),
            RoleType: Token(job.RoleType),
            Employment: Token(job.Employment),
            HoursNote: job.HoursNote,
            IsRemote: job.IsRemote,
            Place: job.Place is { } place ? new JobPlaceRequest(place.Town, place.State) : null,
            // Pay stored without a figure and period reads as not stated, so an edit starts from that.
            Pay: job.PayMin is { } lowest && job.PayPeriod is { } period
                ? new JobPayRequest(lowest, job.PayMax, Token(period), job.PayText)
                : null,
            Housing: job.Housing,
            BenefitsText: job.BenefitsText,
            StatementOfFaith: job.StatementOfFaith,
            ClosingDate: job.ClosingDate,
            NoClosingDate: job.NoClosingDate,
            Summary: job.Summary,
            Responsibilities: Lines(job.Responsibilities),
            Qualifications: Lines(job.Qualifications),
            Attendance: job.Attendance,
            SourceUrl: job.SourceUrl,
            Extra: JsonSerializer.Deserialize<Dictionary<string, string>>(job.Extra) ?? new Dictionary<string, string>());
    }

    public static JobAreaDto ToDto(this JobArea area) =>
        new(area.Key, area.Name, area.Latitude, area.Longitude, area.RadiusKm, area.States);

    public static string Token<TEnum>(TEnum value) where TEnum : struct, Enum =>
        FlagEnumExtensions.ToCamelCaseToken(value.ToString());

    // Pay is "stated" only with a figure and its period, so a client can always print min and period.
    private static JobPayDto? ToPayDto(decimal? min, decimal? max, JobPayPeriod? period, string? text) =>
        min is { } figure && period is { } per ? new JobPayDto(figure, max, Token(per), text) : null;

    private static IReadOnlyList<string> Lines(string? text) =>
        text?.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries) ?? [];
}
