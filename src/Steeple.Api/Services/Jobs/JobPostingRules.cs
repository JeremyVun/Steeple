using System.Text.Json;
using System.Text.RegularExpressions;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>A role's fields after trimming and checking, in the form the columns hold them.</summary>
public sealed record JobDraft(
    string Title,
    string OrganizationName,
    JobEmployerKind OrganizationKind,
    string? Tradition,
    string? Website,
    string? About,
    JobRoleType RoleType,
    JobEmployment Employment,
    string? HoursNote,
    short? HoursPerWeek,
    bool IsRemote,
    JobDraftPlace? Place,
    decimal? PayMin,
    decimal? PayMax,
    JobPayPeriod? PayPeriod,
    string? PayText,
    bool? Housing,
    DateOnly? ClosingDate,
    bool NoClosingDate,
    string Summary,
    string? SourceUrl,
    string Extra);

/// <summary>
/// A town and state before the place lookup, with the street address chosen in it. The last four are
/// null together for a town alone; a point is checked against the town once that is found.
/// </summary>
public sealed record JobDraftPlace(
    string Town,
    string State,
    string? AddressLine = null,
    string? Postcode = null,
    double? Latitude = null,
    double? Longitude = null);

/// <summary>
/// What a role must carry to be published or saved (docs/contracts/jobs.md). Every problem is
/// reported against the field the form shows it beside, one sentence per field.
/// </summary>
public static partial class JobPostingRules
{
    public const int MaxExtraAnswers = 20;
    public const int MaxExtraKeyLength = 40;
    public const int MaxExtraValueLength = 2000;

    /// <summary>How far ahead a closing date may be, so no role stays listed for years on one date.</summary>
    public const int MaxClosingDaysAhead = 366;

    private const decimal MaxPayFigure = 9_999_999_999.99m;

    public const int MaxHoursPerWeek = 80;

    public const int MaxAddressLineLength = 200;
    public const int MaxPostcodeLength = 10;

    private static readonly HashSet<string> States = new(StringComparer.Ordinal)
    {
        "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS",
        "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC",
        "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
    };

    /// <summary>Whether <paramref name="code"/> is the upper-case code of one of the fifty states or DC.</summary>
    public static bool IsState(string? code) => code is not null && States.Contains(code);

    /// <summary>
    /// Reads a request into a draft, or reports what is wrong with it by field.
    /// <paramref name="storedClosingDate"/> is the date an edited role already has: a date left as
    /// it was is not judged again, so an expired role can still be edited.
    /// </summary>
    public static (JobDraft? Draft, IReadOnlyDictionary<string, string[]> Errors) Read(
        SaveJobRequest request, DateTimeOffset now, DateOnly? storedClosingDate = null)
    {
        var errors = new Dictionary<string, string[]>(StringComparer.Ordinal);
        void Problem(string field, string message) => errors.TryAdd(field, [message]);

        string? Optional(string field, string? value, int max)
        {
            var text = Clean(value);
            if (text?.Length > max)
            {
                Problem(field, TooLong(max));
            }

            return text;
        }

        string Required(string field, string? value, int max, string missing)
        {
            var text = Optional(field, value, max);
            if (text is null)
            {
                Problem(field, missing);
            }

            return text ?? "";
        }

        TEnum Choice<TEnum>(string field, string? token, string missing) where TEnum : struct, Enum
        {
            if (FlagEnumExtensions.ParseToken<TEnum>(token) is { } value)
            {
                return value;
            }

            Problem(field, missing);
            return default;
        }

        string? WebAddress(string field, string? value, int max)
        {
            if (Clean(value) is not { } text)
            {
                return null;
            }

            var address = text.Contains("://", StringComparison.Ordinal) ? text : $"https://{text}";
            if (!Uri.TryCreate(address, UriKind.Absolute, out var uri)
                || uri.Scheme is not ("http" or "https")
                || !uri.Host.Contains('.'))
            {
                Problem(field, "Enter a web address, for example https://example.org.");
            }
            else if (address.Length > max)
            {
                Problem(field, TooLong(max));
            }

            return address;
        }

        var title = Required("title", request.Title, 160, "Give the role a title.");
        var organization = request.Organization;
        var organizationName = Required("organization.name", organization?.Name, 200, "Enter the organization name.");
        var organizationKind = Choice<JobEmployerKind>("organization.kind", organization?.Kind, "Choose a kind of organization from the list.");
        var tradition = Optional("organization.tradition", organization?.Tradition, 80);
        var website = WebAddress("organization.website", organization?.Website, 300);
        var about = Optional("organization.about", organization?.About, 1500);
        var roleType = Choice<JobRoleType>("roleType", request.RoleType, "Choose a kind of role from the list.");
        var employment = Choice<JobEmployment>("employment", request.Employment, "Choose an employment type.");
        var hoursNote = Optional("hoursNote", request.HoursNote, 300);
        if (request.HoursPerWeek is < 1 or > MaxHoursPerWeek)
        {
            Problem("hoursPerWeek", $"Enter a whole number from 1 to {MaxHoursPerWeek}.");
        }
        var summary = Required("summary", request.Summary, 10000, "Describe the role.");
        var sourceUrl = WebAddress("sourceUrl", request.SourceUrl, 500);

        JobDraftPlace? place = null;
        var town = Optional("place.town", request.Place?.Town, 120);
        var state = Clean(request.Place?.State)?.ToUpperInvariant();
        if (town is not null || state is not null || !request.IsRemote)
        {
            if (town is null)
            {
                Problem("place.town", "Enter the location.");
            }

            if (state is null || !IsState(state))
            {
                Problem("place.state", "Choose a location from the list.");
            }

            // A postcode and a point describe an address; without its line they are not kept.
            var addressLine = Optional("place", request.Place?.AddressLine, MaxAddressLineLength);
            var postcode = addressLine is null ? null : Optional("place", request.Place?.Postcode, MaxPostcodeLength);
            place = new JobDraftPlace(
                town ?? "", state ?? "", addressLine, postcode,
                addressLine is null ? null : request.Place?.Lat,
                addressLine is null ? null : request.Place?.Lng);
        }

        var pay = request.Pay;
        var payText = Clean(pay?.Text);
        var payPeriod = FlagEnumExtensions.ParseToken<JobPayPeriod>(pay?.Period);
        var payStated = pay is not null && (pay.Min is not null || pay.Max is not null || Clean(pay.Period) is not null || payText is not null);
        // Figures are judged as they will be stored: 0.004 is kept as 0.00, which is not pay above zero.
        var payMin = Cents(pay?.Min);
        var payMax = Cents(pay?.Max);
        if (payStated)
        {
            if (payMin is not { } lowest)
            {
                Problem("pay", "Enter the lowest pay as well, or leave both blank.");
            }
            else if (lowest <= 0 || payMax <= 0)
            {
                Problem("pay", "Enter a pay amount above zero.");
            }
            else if (lowest > MaxPayFigure || payMax > MaxPayFigure)
            {
                Problem("pay", "That pay amount is too large.");
            }
            else if (payPeriod is null)
            {
                Problem("pay", "Choose whether the pay is for a year, a month or an hour.");
            }
            else if (payMax < lowest)
            {
                Problem("pay", "The highest pay can’t be less than the lowest.");
            }
            else if (payText?.Length > 200)
            {
                Problem("pay", "Keep the note about pay to 200 characters or fewer.");
            }
        }

        var closingProblem = request.ClosingDate == storedClosingDate && !request.NoClosingDate
            ? null
            : ClosingDateProblem(request.ClosingDate, request.NoClosingDate, now);
        if (closingProblem is not null)
        {
            Problem("closingDate", closingProblem);
        }

        var (extra, extraProblem) = ReadExtra(request.Extra);
        if (extraProblem is not null)
        {
            Problem("extra", extraProblem);
        }

        if (errors.Count > 0)
        {
            return (null, errors);
        }

        return (new JobDraft(
            title, organizationName, organizationKind, tradition, website, about, roleType, employment, hoursNote,
            employment == JobEmployment.FullTime ? null : (short?)request.HoursPerWeek,
            request.IsRemote, place,
            payStated ? payMin : null,
            payStated ? payMax : null,
            payStated ? payPeriod : null,
            payStated ? payText : null,
            request.Housing, request.ClosingDate, request.NoClosingDate, summary,
            sourceUrl, extra), errors);
    }

    /// <summary>
    /// Answers to questions that have no column, as the JSON a role or an application stores, or
    /// what is wrong with them. An answer left blank is dropped.
    /// </summary>
    public static (string Json, string? Problem) ReadExtra(IReadOnlyDictionary<string, string>? answers)
    {
        string? problem = null;
        var extra = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (key, value) in answers ?? new Dictionary<string, string>())
        {
            if (Clean(value) is not { } answer)
            {
                continue;
            }

            var id = TypedText.Strip(key)!.Trim();
            if (id.Length == 0)
            {
                problem ??= "Each extra answer needs a name.";
            }
            else if (id.Length > MaxExtraKeyLength)
            {
                problem ??= $"Keep each extra answer's name to {MaxExtraKeyLength} characters or fewer.";
            }
            else if (answer.Length > MaxExtraValueLength)
            {
                problem ??= $"Keep each answer to {MaxExtraValueLength:N0} characters or fewer.";
            }

            extra[id] = answer;
        }

        if (extra.Count > MaxExtraAnswers)
        {
            problem ??= "There are too many extra answers to save.";
        }

        return (JsonSerializer.Serialize(extra), problem);
    }

    /// <summary>Why a closing date cannot be taken, or null when it can. No date at all is always fine.</summary>
    public static string? ClosingDateProblem(DateOnly? closingDate, bool noClosingDate, DateTimeOffset now)
    {
        if (closingDate is not { } date)
        {
            return null;
        }

        if (noClosingDate)
        {
            return "Choose a closing date or no closing date, not both.";
        }

        if (date > DateOnly.FromDateTime(now.UtcDateTime).AddDays(MaxClosingDaysAhead))
        {
            return "Choose a closing date within a year.";
        }

        return JobListingRule.ExpiresAt(date, now) > now ? null : "Choose a closing date that hasn't passed.";
    }

    private static string TooLong(int max) => $"Keep this to {max:N0} characters or fewer.";

    private static string? Clean(string? value) =>
        TypedText.Strip(value) is { } text && !string.IsNullOrWhiteSpace(text) ? text.Trim() : null;

    private static decimal? Cents(decimal? figure) => figure is { } value ? decimal.Round(value, 2) : null;

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
