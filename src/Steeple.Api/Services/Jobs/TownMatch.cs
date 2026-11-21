using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Whether a geocoder's town is the one a person typed. Providers answer nonsense with their
/// nearest guess (Apple turned "zzqx nowhere" into Fort Cobb, OK), so an answer counts only when
/// it names what was asked: the town's words appear in the text, or a run of the text's words is a
/// near spelling of them. A ZIP code names no town, so a found answer to one stands.
/// </summary>
public static partial class TownMatch
{
    public static bool Names(string typed, string town)
    {
        if (ZipCode().IsMatch(typed))
        {
            return true;
        }

        var wanted = Words(typed);
        var found = Words(town);
        if (found.Length == 0 || wanted.Length < found.Length)
        {
            return false;
        }

        var name = string.Join(' ', found);
        var allowed = Math.Max(1, name.Length / 5);
        for (var start = 0; start + found.Length <= wanted.Length; start++)
        {
            var run = string.Join(' ', wanted, start, found.Length);
            if (run == name || (name.Length >= 4 && Distance(run, name) <= allowed))
            {
                return true;
            }
        }

        return false;
    }

    private static string[] Words(string text)
    {
        var plain = new StringBuilder(text.Length);
        foreach (var c in text.Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            plain.Append(char.IsLetterOrDigit(c) ? char.ToLowerInvariant(c) : ' ');
        }

        return plain.ToString()
            .Split(' ', StringSplitOptions.RemoveEmptyEntries)
            .Select(word => word switch { "saint" => "st", "mount" => "mt", "fort" => "ft", _ => word })
            .ToArray();
    }

    private static int Distance(string a, string b)
    {
        var previous = Enumerable.Range(0, b.Length + 1).ToArray();
        var current = new int[b.Length + 1];
        for (var i = 1; i <= a.Length; i++)
        {
            current[0] = i;
            for (var j = 1; j <= b.Length; j++)
            {
                var cost = a[i - 1] == b[j - 1] ? 0 : 1;
                current[j] = Math.Min(Math.Min(current[j - 1] + 1, previous[j] + 1), previous[j - 1] + cost);
            }

            (previous, current) = (current, previous);
        }

        return previous[b.Length];
    }

    [GeneratedRegex(@"\b\d{5}(-\d{4})?\b")]
    private static partial Regex ZipCode();
}
