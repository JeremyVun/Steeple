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
    bool IsRemote,
    JobDraftPlace? Place,
    decimal? PayMin,
    decimal? PayMax,
    JobPayPeriod? PayPeriod,
    string? PayText,
    bool? Housing,
    string? BenefitsText,
    bool? StatementOfFaith,
    DateOnly? ClosingDate,
    bool NoClosingDate,
    string Summary,
    string? Responsibilities,
    string? Qualifications,
    string? Attendance,
    string? SourceUrl,
    string Extra);

/// <summary>A town as typed and a state as chosen, before the place lookup.</summary>
public sealed record JobDraftPlace(string Town, string State);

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

    private static readonly HashSet<string> States = new(StringComparer.Ordinal)
    {
        "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS",
        "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC",
        "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
    };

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
                Problem(field, "Enter a web address, such as https://www.example.org.");
            }
            else if (address.Length > max)
            {
                Problem(field, TooLong(max));
            }

            return address;
        }

        var title = Required("title", request.Title, 160, "Give the role a title.");
        var organization = request.Organization;
        var organizationName = Required("organization.name", organization?.Name, 200, "Name the employer.");
        var organizationKind = Choice<JobEmployerKind>("organization.kind", organization?.Kind, "Choose the kind of employer.");
        var tradition = Optional("organization.tradition", organization?.Tradition, 80);
        var website = WebAddress("organization.website", organization?.Website, 300);
        var about = Optional("organization.about", organization?.About, 1500);
        var roleType = Choice<JobRoleType>("roleType", request.RoleType, "Choose the kind of role.");
        var employment = Choice<JobEmployment>("employment", request.Employment, "Choose the hours.");
        var hoursNote = Optional("hoursNote", request.HoursNote, 300);
        var summary = Required("summary", request.Summary, 6000, "Describe the role.");
        var responsibilities = Optional("responsibilities", Lines(request.Responsibilities), 4000);
        var qualifications = Optional("qualifications", Lines(request.Qualifications), 4000);
        var benefits = Optional("benefitsText", request.BenefitsText, 1000);
        var attendance = Optional("attendance", request.Attendance, 200);
        var sourceUrl = WebAddress("sourceUrl", request.SourceUrl, 500);

        JobDraftPlace? place = null;
        var town = Optional("place.town", request.Place?.Town, 120);
        var state = Clean(request.Place?.State)?.ToUpperInvariant();
        if (town is not null || state is not null || !request.IsRemote)
        {
            if (town is null)
            {
                Problem("place.town", "Enter the town.");
            }

            if (state is null || !States.Contains(state))
            {
                Problem("place.state", "Choose the state.");
            }

            place = new JobDraftPlace(town ?? "", state ?? "");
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
                Problem("pay", "Give the lowest figure the role pays, or leave pay out.");
            }
            else if (lowest <= 0 || payMax <= 0)
            {
                Problem("pay", "Enter pay as a figure above zero.");
            }
            else if (lowest > MaxPayFigure || payMax > MaxPayFigure)
            {
                Problem("pay", "That pay figure is too large.");
            }
            else if (payPeriod is null)
            {
                Problem("pay", "Choose whether the pay is for a year, a month or an hour.");
            }
            else if (payMax < lowest)
            {
                Problem("pay", "The highest figure can't be lower than the lowest.");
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
            request.IsRemote, place,
            payStated ? payMin : null,
            payStated ? payMax : null,
            payStated ? payPeriod : null,
            payStated ? payText : null,
            request.Housing, benefits, request.StatementOfFaith, request.ClosingDate, request.NoClosingDate, summary,
            responsibilities, qualifications, attendance, sourceUrl, extra), errors);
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
            return "Choose a closing date within the next year.";
        }

        return JobListingRule.ExpiresAt(date, now) > now ? null : "Choose a closing date that hasn't passed.";
    }

    private static string TooLong(int max) => $"Keep this to {max:N0} characters or fewer.";

    private static string? Clean(string? value) =>
        TypedText.Strip(value) is { } text && !string.IsNullOrWhiteSpace(text) ? text.Trim() : null;

    private static decimal? Cents(decimal? figure) => figure is { } value ? decimal.Round(value, 2) : null;

    // Stored one item per line, so a line break inside an item would split it in two on the way out.
    private static string? Lines(IReadOnlyList<string>? items) =>
        items is null
            ? null
            : string.Join('\n', items.Select(item => Whitespace().Replace(TypedText.Strip(item) ?? "", " ").Trim()).Where(item => item.Length > 0));

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
