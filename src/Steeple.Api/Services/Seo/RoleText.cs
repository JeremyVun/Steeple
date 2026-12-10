using System.Globalization;
using System.Text.RegularExpressions;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Seo;

/// <summary>
/// A role's facts in the words the job site prints them, so the page the API renders and the
/// panel the app draws over it say the same thing. Each rule here is the one in
/// <c>src/Steeple.Jobs.Web/src/data/vocab.js</c> or <c>src/ui/browse.js</c>; change them together.
/// </summary>
public static partial class RoleText
{
    private static readonly IReadOnlyDictionary<string, string> Employments = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["fullTime"] = "Full-time",
        ["partTime"] = "Part-time",
        ["interim"] = "Interim",
        ["bivocational"] = "Bivocational",
        ["contract"] = "Contract",
    };

    private static readonly IReadOnlyDictionary<string, string> Periods = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["year"] = "a year",
        ["month"] = "a month",
        ["hour"] = "an hour",
    };

    /// <summary>A token nobody has named is shown as it arrived, as the job site shows it.</summary>
    public static string Employment(string token) => Employments.GetValueOrDefault(token, token);

    /// <summary>
    /// <c>Part-time, 20 hours a week</c>, <c>Contract, 1 hour a week</c>, or the employment alone when no
    /// figure is stated. Full-time never carries hours (<c>employmentFact</c> in vocab.js).
    /// </summary>
    public static string EmploymentFact(string employment, int? hoursPerWeek) =>
        hoursPerWeek is { } hours && employment != "fullTime"
            ? $"{Employment(employment)}, {WeeklyHours(hours)}"
            : Employment(employment);

    public static string WeeklyHours(int hours) => hours == 1 ? "1 hour a week" : $"{hours} hours a week";

    /// <summary>
    /// The employer's note about hours, or null when it says nothing beyond the figure printed
    /// beside it (<c>20 hours a week.</c> under <c>Part-time, 20 hours a week</c>; <c>hoursNoteBeyond</c> in vocab.js).
    /// </summary>
    public static string? HoursNote(string? hoursNote, int? hoursPerWeek)
    {
        if (string.IsNullOrWhiteSpace(hoursNote))
        {
            return null;
        }

        if (hoursPerWeek is not { } hours)
        {
            return hoursNote;
        }

        var rest = Regex.Replace(
            hoursNote, $@"(?<!\d){hours}\s*(?:hours?|hrs?)\.?\s*(?:a|per|each|every|/)\s*(?:week|wk)\b", "", RegexOptions.IgnoreCase);
        return rest.Any(char.IsLetterOrDigit) ? hoursNote : null;
    }

    /// <summary>
    /// The statement-of-faith fact: <c>Applicants must agree</c> when the role asks, <c>Not required of applicants</c>
    /// when it says it does not, <c>Not stated</c> when it says neither (<c>statementFact</c> in vocab.js).
    /// </summary>
    public static string StatementOfFaith(bool? asks) => asks switch
    {
        true => "Applicants must agree",
        false => "Not required of applicants",
        null => "Not stated",
    };

    /// <summary><c>$52,000</c>, or <c>$18.50</c> when the figure has cents.</summary>
    public static string Money(decimal amount) =>
        "$" + amount.ToString(amount == decimal.Truncate(amount) ? "#,0" : "#,0.00", CultureInfo.InvariantCulture);

    /// <summary><c>$52,000 to $60,000 a year</c>, <c>$20 an hour</c>, or <c>From $40,000 a year</c> for a stated floor.</summary>
    public static string Pay(JobPayDto pay)
    {
        var figure = pay.Max is { } max ? $"{Money(pay.Min)} to {Money(max)}" : Money(pay.Min);
        if (pay.Max is null && Floor().IsMatch(pay.Text ?? ""))
        {
            figure = "From " + figure;
        }

        return $"{figure} {Periods.GetValueOrDefault(pay.Period, pay.Period)}";
    }

    /// <summary>
    /// What the employer's own sentence about pay adds to the figures: its words after the figures it
    /// opens with (<c>Depending on experience</c>), or the whole sentence when figures run through it.
    /// </summary>
    public static string? PayQualifier(JobPayDto? pay)
    {
        if (string.IsNullOrWhiteSpace(pay?.Text))
        {
            return null;
        }

        var words = Figures().Replace(pay.Text.ToLowerInvariant(), " ")
            .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
            .Count(word => !PayNoise().IsMatch(word));
        if (words < 3)
        {
            return null;
        }

        var text = pay.Text.Trim();
        var lead = LeadingFigures().Match(text).Value;
        var rest = text[lead.Length..];
        return lead.Any(char.IsDigit) && rest.Length > 0 && !rest.Any(char.IsDigit)
            ? char.ToUpperInvariant(rest[0]) + rest[1..]
            : text;
    }

    /// <summary>US order: <c>December 14, 2026</c>.</summary>
    public static string Date(DateOnly date) => date.ToString("MMMM d, yyyy", CultureInfo.InvariantCulture);

    /// <summary><c>Town, ST</c> with a no-break space, so a line break never parts the two (<c>townState</c> in vocab.js).</summary>
    public static string TownState(string town, string state) => $"{town},\u00a0{state}";

    /// <summary>
    /// <c>Employer, Town, ST</c>, without the town when the employer's name already carries it;
    /// a remote role says so, with its head office when it names one.
    /// </summary>
    public static string Who(JobDetailDto role)
    {
        var employer = role.Employer.Name;
        if (role.IsRemote || role.Place is null)
        {
            return role.Place is { } office
                ? $"{employer}. Remote, head office in {TownState(office.Town, office.State)}."
                : $"{employer}. Remote.";
        }

        var place = role.Place;
        if (!employer.Contains(place.Town, StringComparison.OrdinalIgnoreCase))
        {
            return $"{employer}, {TownState(place.Town, place.State)}";
        }

        return Regex.IsMatch(employer, $@"\b{Regex.Escape(place.State)}$") ? employer : $"{employer},\u00a0{place.State}";
    }

    [GeneratedRegex(@"or higher|at least|minimum|from\b|\+", RegexOptions.IgnoreCase)]
    private static partial Regex Floor();

    [GeneratedRegex(@"[$\d.,*:;()\-–—/]+k?")]
    private static partial Regex Figures();

    [GeneratedRegex(@"^(salary|range|annual|annually|per|year|hour|hourly|to|the|for|this|position|is|k)$")]
    private static partial Regex PayNoise();

    [GeneratedRegex(@"^(?:(?:[$\d.,*:;()\-–—/]+k?|\b(?:salary|range|annual|annually|per|year|hour|hourly|to|the|for|this|position|is|a|an)\b)\s*)+", RegexOptions.IgnoreCase)]
    private static partial Regex LeadingFigures();
}
