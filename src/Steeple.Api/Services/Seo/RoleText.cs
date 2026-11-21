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

    /// <summary>The employer's own sentence about pay, only when it says more than the figures do.</summary>
    public static string? PayQualifier(JobPayDto? pay)
    {
        if (string.IsNullOrWhiteSpace(pay?.Text))
        {
            return null;
        }

        var words = Figures().Replace(pay.Text.ToLowerInvariant(), " ")
            .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
            .Count(word => !PayNoise().IsMatch(word));
        return words >= 3 ? pay.Text : null;
    }

    /// <summary>US order: <c>December 14, 2026</c>.</summary>
    public static string Date(DateOnly date) => date.ToString("MMMM d, yyyy", CultureInfo.InvariantCulture);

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
                ? $"{employer}. Remote; head office in {office.Town}, {office.State}."
                : $"{employer}. Remote.";
        }

        var place = role.Place;
        if (!employer.Contains(place.Town, StringComparison.OrdinalIgnoreCase))
        {
            return $"{employer}, {place.Town}, {place.State}";
        }

        return Regex.IsMatch(employer, $@"\b{Regex.Escape(place.State)}$") ? employer : $"{employer}, {place.State}";
    }

    [GeneratedRegex(@"or higher|at least|minimum|from\b|\+", RegexOptions.IgnoreCase)]
    private static partial Regex Floor();

    [GeneratedRegex(@"[$\d.,*:;()\-–—/]+k?")]
    private static partial Regex Figures();

    [GeneratedRegex(@"^(salary|range|annual|annually|per|year|hour|hourly|to|the|for|this|position|is|k)$")]
    private static partial Regex PayNoise();
}
