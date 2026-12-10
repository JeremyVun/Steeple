using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Reads a role out of a job listing's page (design §8): a schema.org <c>JobPosting</c> block
/// when the page has one, otherwise its title and a description of the role. Pure: it is handed
/// text and returns fields, each cut to what the posting form accepts.
/// </summary>
public static partial class JobPostingExtractor
{
    /// <summary>
    /// The least description that makes a page without a <c>JobPosting</c> a reading: a page built
    /// in the browser arrives as its title and an empty body, and a title alone is not a role.
    /// </summary>
    public const int MinDescriptionLength = 80;

    private const int MaxTitleLength = 160;
    private const int MaxNameLength = 200;
    private const int MaxWebsiteLength = 300;
    private const int MaxTownLength = 120;
    private const int MaxSummaryLength = 10000;
    private const int MaxHeadingToClassify = 80;
    private const decimal MaxPayFigure = 9_999_999_999.99m;
    private const int MaxDepth = 6;

    private static readonly JsonDocumentOptions Lenient = new()
    {
        AllowTrailingCommas = true,
        CommentHandling = JsonCommentHandling.Skip,
        MaxDepth = 64,
    };

    private static readonly Dictionary<string, string> StateCodes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Alabama"] = "AL", ["Alaska"] = "AK", ["Arizona"] = "AZ", ["Arkansas"] = "AR", ["California"] = "CA",
        ["Colorado"] = "CO", ["Connecticut"] = "CT", ["Delaware"] = "DE", ["District of Columbia"] = "DC",
        ["Florida"] = "FL", ["Georgia"] = "GA", ["Hawaii"] = "HI", ["Idaho"] = "ID", ["Illinois"] = "IL",
        ["Indiana"] = "IN", ["Iowa"] = "IA", ["Kansas"] = "KS", ["Kentucky"] = "KY", ["Louisiana"] = "LA",
        ["Maine"] = "ME", ["Maryland"] = "MD", ["Massachusetts"] = "MA", ["Michigan"] = "MI", ["Minnesota"] = "MN",
        ["Mississippi"] = "MS", ["Missouri"] = "MO", ["Montana"] = "MT", ["Nebraska"] = "NE", ["Nevada"] = "NV",
        ["New Hampshire"] = "NH", ["New Jersey"] = "NJ", ["New Mexico"] = "NM", ["New York"] = "NY",
        ["North Carolina"] = "NC", ["North Dakota"] = "ND", ["Ohio"] = "OH", ["Oklahoma"] = "OK", ["Oregon"] = "OR",
        ["Pennsylvania"] = "PA", ["Rhode Island"] = "RI", ["South Carolina"] = "SC", ["South Dakota"] = "SD",
        ["Tennessee"] = "TN", ["Texas"] = "TX", ["Utah"] = "UT", ["Vermont"] = "VT", ["Virginia"] = "VA",
        ["Washington"] = "WA", ["West Virginia"] = "WV", ["Wisconsin"] = "WI", ["Wyoming"] = "WY",
    };

    private static readonly HashSet<string> StateCodeSet = new(StateCodes.Values, StringComparer.OrdinalIgnoreCase);

    /// <summary>The role the page describes, or null when it has neither a <c>JobPosting</c> nor a title and a description.</summary>
    public static JobImportDto? Read(string html, DateTimeOffset now)
    {
        try
        {
            return FromJobPosting(html, now) ?? FromPageTags(html);
        }
        catch (RegexMatchTimeoutException)
        {
            return null;
        }
    }

    private static JobImportDto? FromJobPosting(string html, DateTimeOffset now)
    {
        foreach (Match script in StructuredData().Matches(html))
        {
            using var document = Parse(script.Groups[1].Value);
            if (document is null || FindJobPosting(document.RootElement, 0) is not { } posting)
            {
                continue;
            }

            if (Cut(Text(posting, "title") ?? Text(posting, "name") ?? PageTitleOf(html), MaxTitleLength) is not { } title)
            {
                continue;
            }

            var summary = ReadDescription(String(posting, "description"));
            var workHours = Text(posting, "workHours");
            var isRemote = Strings(posting, "jobLocationType").Any(type => type.Equals("TELECOMMUTE", StringComparison.OrdinalIgnoreCase));
            return Build(
                title,
                ReadOrganization(posting),
                ReadEmployment(posting),
                isRemote,
                ReadPlace(posting),
                ReadPay(posting),
                ReadClosingDate(String(posting, "validThrough"), now),
                summary,
                ReadHoursPerWeek(workHours ?? summary));
        }

        return null;
    }

    private static JobImportDto? FromPageTags(string html)
    {
        if (Cut(PageTitleOf(html), MaxTitleLength) is not { } title)
        {
            return null;
        }

        var described = Clean(MetaContent(html, "og:description")) ?? Clean(MetaContent(html, "description"));
        var summary = described?.Length >= MinDescriptionLength ? CutText(described, MaxSummaryLength) : BodyDescription(html);
        return summary is null ? null : Build(title, null, null, false, null, null, null, summary, ReadHoursPerWeek(summary));
    }

    private static string? PageTitleOf(string html) =>
        Clean(MetaContent(html, "og:title")) ?? Clean(PageTitle().Match(html) is { Success: true } tag ? tag.Groups[1].Value : null);

    /// <summary>
    /// The prose of the page's <c>main</c>, else its body, without the site's navigation, header,
    /// footer and sidebars. Null unless its paragraphs and list items reach <see cref="MinDescriptionLength"/>.
    /// </summary>
    private static string? BodyDescription(string html)
    {
        var region = MainRegion().Match(html) is { Success: true } main ? main.Groups[1].Value : html;
        var blocks = HtmlBlocks.Read(SiteChrome().Replace(region, " "));
        var prose = blocks.Where(block => block.Kind != HtmlBlockKind.Heading).Sum(block => block.Text.Length);
        return prose >= MinDescriptionLength ? Describe(blocks) : null;
    }

    private static JobImportDto Build(
        string title, JobOrganizationRequest? organization, JobEmployment? employment, bool isRemote, JobPlaceRequest? place,
        JobPayRequest? pay, DateOnly? closingDate, string? summary, int? hoursPerWeek)
    {
        var roleType = RoleTypeGuess.For(title);
        var missing = new List<string>();
        void MissingWhen(bool absent, string id)
        {
            if (absent)
            {
                missing.Add(id);
            }
        }

        MissingWhen(organization?.Name is null, "organization.name");
        // No page says what kind of employer it is in a way worth guessing.
        missing.Add("organization.kind");
        MissingWhen(roleType is null, "roleType");
        MissingWhen(employment is null, "employment");
        MissingWhen(place is null && !isRemote, "place");
        MissingWhen(summary is null, "summary");
        MissingWhen(pay is null, "pay");
        MissingWhen(closingDate is null, "closes");
        // Structured data has no field for a statement of faith.
        missing.Add("sof");

        // The form sends these straight back, so they leave as any typed text is kept.
        return new JobImportDto(
            TypedText.Strip(title)!,
            organization is null
                ? null
                : organization with { Name = TypedText.Strip(organization.Name), Website = TypedText.Strip(organization.Website) },
            roleType is { } guessed ? JobPresentation.Token(guessed) : null,
            employment is { } kind ? JobPresentation.Token(kind) : null,
            employment == JobEmployment.FullTime ? null : hoursPerWeek,
            isRemote,
            place is null ? null : place with { Town = TypedText.Strip(place.Town), State = TypedText.Strip(place.State) },
            pay,
            closingDate,
            TypedText.Strip(summary),
            SourceUrl: null,
            missing);
    }

    private static JsonDocument? Parse(string json)
    {
        try
        {
            return JsonDocument.Parse(json, Lenient);
        }
        catch (JsonException)
        {
            // Pages often leave raw line breaks inside the description string, which JSON forbids.
            try
            {
                return JsonDocument.Parse(RawControlCharacters().Replace(json, " "), Lenient);
            }
            catch (JsonException)
            {
                return null;
            }
        }
    }

    private static JsonElement? FindJobPosting(JsonElement element, int depth)
    {
        if (depth > MaxDepth)
        {
            return null;
        }

        if (element.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in element.EnumerateArray())
            {
                if (FindJobPosting(item, depth + 1) is { } found)
                {
                    return found;
                }
            }

            return null;
        }

        if (element.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        if (Strings(element, "@type").Any(type => type.Equals("JobPosting", StringComparison.OrdinalIgnoreCase)))
        {
            return element;
        }

        return element.TryGetProperty("@graph", out var graph) ? FindJobPosting(graph, depth + 1) : null;
    }

    private static JobOrganizationRequest? ReadOrganization(JsonElement posting)
    {
        if (!posting.TryGetProperty("hiringOrganization", out var organization))
        {
            return null;
        }

        if (organization.ValueKind == JsonValueKind.Array)
        {
            organization = organization.EnumerateArray().FirstOrDefault();
        }

        var name = organization.ValueKind == JsonValueKind.Object
            ? Text(organization, "name")
            : Clean(organization.ValueKind == JsonValueKind.String ? organization.GetString() : null);
        var website = organization.ValueKind == JsonValueKind.Object
            ? Strings(organization, "sameAs").Concat(Strings(organization, "url")).Select(WebAddress).FirstOrDefault(address => address is not null)
            : null;
        name = Cut(name, MaxNameLength);
        return name is null && website is null ? null : new JobOrganizationRequest(name, null, null, website, null);
    }

    private static string? WebAddress(string text) =>
        Uri.TryCreate(text.Trim(), UriKind.Absolute, out var address)
        && (address.Scheme == Uri.UriSchemeHttps || address.Scheme == Uri.UriSchemeHttp)
        && address.Host.Contains('.')
        && address.AbsoluteUri.Length <= MaxWebsiteLength
            ? address.AbsoluteUri
            : null;

    private static JobEmployment? ReadEmployment(JsonElement posting)
    {
        foreach (var value in Strings(posting, "employmentType"))
        {
            var word = new string(value.Where(char.IsAsciiLetter).ToArray()).ToLowerInvariant();
            JobEmployment? employment = word switch
            {
                "fulltime" => JobEmployment.FullTime,
                "parttime" => JobEmployment.PartTime,
                "contractor" or "contract" or "temporary" => JobEmployment.Contract,
                "interim" => JobEmployment.Interim,
                "bivocational" => JobEmployment.Bivocational,
                _ => null,
            };
            if (employment is not null)
            {
                return employment;
            }
        }

        return null;
    }

    /// <summary>
    /// One plain weekly figure (<c>20 hours a week</c>, <c>25 hrs/week</c>). A range, a figure with a
    /// qualifier (<c>up to 20</c>, <c>20+</c>) or two different figures are unclear, so none is read.
    /// </summary>
    public static int? ReadHoursPerWeek(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        var figures = new HashSet<int>();
        foreach (Match match in WeeklyHours().Matches(text))
        {
            if (match.Groups["hedge"].Success || match.Groups["range"].Success || match.Groups["plus"].Success
                || !int.TryParse(match.Groups["hours"].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var hours))
            {
                return null;
            }

            figures.Add(hours);
        }

        return figures.Count == 1 && figures.Single() is var only and >= 1 and <= JobPostingRules.MaxHoursPerWeek ? only : null;
    }

    private static JobPlaceRequest? ReadPlace(JsonElement posting)
    {
        if (!posting.TryGetProperty("jobLocation", out var location))
        {
            return null;
        }

        var places = location.ValueKind == JsonValueKind.Array ? location.EnumerateArray().ToList() : [location];
        return places.Select(ReadOnePlace).FirstOrDefault(place => place is not null);
    }

    private static JobPlaceRequest? ReadOnePlace(JsonElement place)
    {
        var address = place.ValueKind == JsonValueKind.Object && place.TryGetProperty("address", out var inner) ? inner : place;
        if (address.ValueKind == JsonValueKind.String)
        {
            return TownAndState(address.GetString()!);
        }

        if (address.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        var country = Text(address, "addressCountry") ?? (address.TryGetProperty("addressCountry", out var named) && named.ValueKind == JsonValueKind.Object ? Text(named, "name") : null);
        if (country is not null && !IsUnitedStates(country))
        {
            return null;
        }

        var town = Cut(Text(address, "addressLocality"), MaxTownLength);
        var state = StateCode(Text(address, "addressRegion"));
        return town is null || state is null ? null : new JobPlaceRequest(town, state);
    }

    // "Sterling, Virginia (VA)", "Sterling, VA 20164" and "Sterling, Virginia".
    private static JobPlaceRequest? TownAndState(string text)
    {
        var parts = Clean(text)?.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        if (parts is not { Length: >= 2 })
        {
            return null;
        }

        var rest = parts[^1];
        if (IsUnitedStates(rest) && parts.Length >= 3)
        {
            parts = parts[..^1];
            rest = parts[^1];
        }

        var state = StateCode(TrailingZipOrCode().Replace(rest, "").Trim()) ?? StateCode(BracketedCode().Match(rest) is { Success: true } code ? code.Groups[1].Value : null);
        var town = Cut(parts[^2], MaxTownLength);
        return state is null || town is null ? null : new JobPlaceRequest(town, state);
    }

    private static string? StateCode(string? region)
    {
        var text = region?.Trim().TrimEnd('.');
        if (string.IsNullOrEmpty(text))
        {
            return null;
        }

        return StateCodeSet.Contains(text) ? text.ToUpperInvariant() : StateCodes.GetValueOrDefault(text);
    }

    private static bool IsUnitedStates(string country) =>
        country.Trim().TrimEnd('.').ToUpperInvariant() is "US" or "USA" or "U.S" or "U.S.A" or "UNITED STATES" or "UNITED STATES OF AMERICA";

    private static JobPayRequest? ReadPay(JsonElement posting)
    {
        if (!posting.TryGetProperty("baseSalary", out var salary))
        {
            return null;
        }

        if (salary.ValueKind is JsonValueKind.String or JsonValueKind.Number)
        {
            return PayFromWords(salary.ToString());
        }

        if (salary.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        var value = salary.TryGetProperty("value", out var inner) ? inner : default;
        var figures = value.ValueKind == JsonValueKind.Object ? value : salary;
        var currency = Text(salary, "currency") ?? Text(figures, "currency");
        if (currency is not null && !currency.Equals("USD", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var period = Period(Text(figures, "unitText") ?? Text(salary, "unitText"));
        return Pay(Figure(figures, "minValue") ?? Figure(figures, "value"), Figure(figures, "maxValue"), period);
    }

    // "$100k to $120k Salary" and "$16.00 to $18.00 Hourly".
    private static JobPayRequest? PayFromWords(string text)
    {
        var figures = MoneyFigure().Matches(text)
            .Select(match => Figure(match.Groups[1].Value) * (match.Groups[2].Success ? 1000 : 1))
            .Where(figure => figure is not null)
            .Take(2)
            .ToList();
        return figures.Count == 0 ? null : Pay(figures[0], figures.Count > 1 ? figures[1] : null, Period(text));
    }

    private static JobPayRequest? Pay(decimal? min, decimal? max, JobPayPeriod? period)
    {
        if (min is not { } lowest || period is not { } per || lowest <= 0 || lowest > MaxPayFigure)
        {
            return null;
        }

        var highest = max is { } figure && figure > lowest && figure <= MaxPayFigure ? decimal.Round(figure, 2) : (decimal?)null;
        return new JobPayRequest(decimal.Round(lowest, 2), highest, JobPresentation.Token(per), null);
    }

    private static JobPayPeriod? Period(string? words)
    {
        var text = words?.ToLowerInvariant() ?? "";
        if (text.Contains("hour") || text.Contains("/hr"))
        {
            return JobPayPeriod.Hour;
        }

        if (text.Contains("month"))
        {
            return JobPayPeriod.Month;
        }

        return text.Contains("year") || text.Contains("annual") || text.Contains("annum") || text.Contains("salary")
            ? JobPayPeriod.Year
            : null;
    }

    private static decimal? Figure(JsonElement element, string property) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out var value)
        && value.ValueKind is JsonValueKind.Number or JsonValueKind.String
            ? Figure(value.ToString())
            : null;

    private static decimal? Figure(string text) =>
        decimal.TryParse(
            text.Replace("$", "").Trim(), NumberStyles.AllowDecimalPoint | NumberStyles.AllowThousands, CultureInfo.InvariantCulture,
            out var figure)
            ? figure
            : null;

    private static DateOnly? ReadClosingDate(string? validThrough, DateTimeOffset now)
    {
        var text = validThrough?.Trim();
        if (string.IsNullOrEmpty(text))
        {
            return null;
        }

        DateOnly date;
        if (HasOffset().IsMatch(text)
            && DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out var instant))
        {
            date = JobListingRule.ClosingDay(instant);
        }
        else if (DateTime.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out var local))
        {
            date = DateOnly.FromDateTime(local);
        }
        else
        {
            return null;
        }

        // A date the posting form would refuse is left for the employer to give.
        return JobPostingRules.ClosingDateProblem(date, noClosingDate: false, now) is null ? date : null;
    }

    // One description box: the page's duties and qualifications sections stay in page order under
    // their own heading line, their items as "- " bullets however the page drew them.
    private static string? ReadDescription(string? description) => Describe(HtmlBlocks.Read(description));

    private static string? Describe(IReadOnlyList<HtmlBlock> blocks)
    {
        var folded = new List<HtmlBlock>(blocks.Count);
        var listRank = (int?)null;
        foreach (var block in blocks)
        {
            if (block.Kind == HtmlBlockKind.Heading)
            {
                if (listRank is null || block.Rank <= listRank)
                {
                    listRank = IsListHeading(block.Text) ? block.Rank : null;
                }

                folded.Add(block);
                continue;
            }

            folded.Add(listRank is null ? block : block with { Kind = HtmlBlockKind.ListItem });
        }

        return CutText(HtmlBlocks.ToText(folded), MaxSummaryLength);
    }

    // The page's own headings decide; a heading that names both, or neither, makes no list.
    private static bool IsListHeading(string heading)
    {
        if (heading.Length > MaxHeadingToClassify)
        {
            return false;
        }

        var text = heading.ToLowerInvariant().Replace('’', '\'');
        var duties = text.Contains("responsibilit") || text.Contains("duties") || text.Contains("what you'll do")
            || text.Contains("what you'll be doing") || text.Contains("what you will do");
        var wanted = text.Contains("qualification") || text.Contains("requirements") || text.Contains("what you bring")
            || text.Contains("looking for") || text.Contains("education and experience") || text.Contains("education & experience");
        return duties != wanted;
    }

    private static string? MetaContent(string html, string name)
    {
        foreach (Match tag in MetaTag().Matches(html))
        {
            var attributes = tag.Value;
            if (Attribute(attributes, "property") is { } property && property.Equals(name, StringComparison.OrdinalIgnoreCase)
                || Attribute(attributes, "name") is { } named && named.Equals(name, StringComparison.OrdinalIgnoreCase))
            {
                return Attribute(attributes, "content");
            }
        }

        return null;
    }

    private static string? Attribute(string tag, string name)
    {
        var match = Regex.Match(
            tag, $@"\s{name}\s*=\s*(?:""([^""]*)""|'([^']*)')", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant,
            TimeSpan.FromSeconds(1));
        return match.Success ? (match.Groups[1].Success ? match.Groups[1].Value : match.Groups[2].Value) : null;
    }

    private static string? String(JsonElement element, string property) =>
        element.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static IEnumerable<string> Strings(JsonElement element, string property)
    {
        if (element.ValueKind != JsonValueKind.Object || !element.TryGetProperty(property, out var value))
        {
            return [];
        }

        return value.ValueKind switch
        {
            JsonValueKind.String => [value.GetString()!],
            JsonValueKind.Array => value.EnumerateArray()
                .Where(item => item.ValueKind == JsonValueKind.String)
                .Select(item => item.GetString()!)
                .ToList(),
            _ => [],
        };
    }

    private static string? Text(JsonElement element, string property) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out var value)
        && value.ValueKind is JsonValueKind.String or JsonValueKind.Number
            ? Clean(value.ToString())
            : null;

    /// <summary>One line of plain text: entities decoded, any tags dropped, whitespace collapsed. Null when nothing is left.</summary>
    private static string? Clean(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        var line = string.Join(' ', HtmlBlocks.Read(text).Select(block => block.Text));
        return line.Length == 0 ? null : line;
    }

    private static string? Cut(string? line, int max) =>
        line is null ? null : line.Length <= max ? line : CutText(line, max);

    /// <summary>Text no longer than <paramref name="max"/>, ended at a paragraph or a word and never inside a character pair.</summary>
    private static string? CutText(string? text, int max)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        if (text.Length <= max)
        {
            return text;
        }

        var cut = text.LastIndexOf("\n\n", max, StringComparison.Ordinal);
        if (cut < max / 2)
        {
            cut = text.LastIndexOf('\n', max);
        }

        if (cut < max / 2)
        {
            cut = text.LastIndexOf(' ', max);
        }

        if (cut <= 0)
        {
            cut = char.IsHighSurrogate(text[max - 1]) ? max - 1 : max;
        }

        return text[..cut].TrimEnd();
    }

    [GeneratedRegex(@"<script\b[^>]*\btype\s*=\s*[""']?application/ld\+json[""']?[^>]*>(.*?)</script\s*>", RegexOptions.IgnoreCase | RegexOptions.Singleline | RegexOptions.CultureInvariant, 2000)]
    private static partial Regex StructuredData();

    [GeneratedRegex(@"<title\b[^>]*>(.*?)</title\s*>", RegexOptions.IgnoreCase | RegexOptions.Singleline | RegexOptions.CultureInvariant, 2000)]
    private static partial Regex PageTitle();

    [GeneratedRegex(@"<main\b[^>]*>(.*?)</main\s*>", RegexOptions.IgnoreCase | RegexOptions.Singleline | RegexOptions.CultureInvariant, 2000)]
    private static partial Regex MainRegion();

    [GeneratedRegex(@"<(nav|header|footer|aside)\b[^>]*>.*?</\1\s*>", RegexOptions.IgnoreCase | RegexOptions.Singleline | RegexOptions.CultureInvariant, 2000)]
    private static partial Regex SiteChrome();

    [GeneratedRegex(@"<meta\b[^>]*>", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, 2000)]
    private static partial Regex MetaTag();

    [GeneratedRegex(@"[\u0000-\u001F]", RegexOptions.CultureInvariant, 2000)]
    private static partial Regex RawControlCharacters();

    [GeneratedRegex(@"(?<hedge>\b(?:up\s+to|about|around|approximately|approx\.?|roughly|at\s+least|(?:a\s+)?(?:minimum|maximum)\s+of|over|under|less\s+than|more\s+than|no\s+more\s+than|between)\s+|~\s*)?(?<![\d.,$])(?<hours>\d{1,3})(?<range>\s*(?:-|–|—|to|or)\s*\d{1,3})?(?<plus>\s*\+)?\s*(?:hours?|hrs?)\.?\s*(?:a|per|each|every|/)\s*(?:week|wk)\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, 1000)]
    private static partial Regex WeeklyHours();

    [GeneratedRegex(@"\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, 1000)]
    private static partial Regex MoneyFigure();

    [GeneratedRegex(@"(?:Z|[+-]\d{2}:?\d{2})$", RegexOptions.CultureInvariant, 1000)]
    private static partial Regex HasOffset();

    [GeneratedRegex(@"\s*(?:\([A-Za-z]{2}\)|\d{5}(?:-\d{4})?)\s*$", RegexOptions.CultureInvariant, 1000)]
    private static partial Regex TrailingZipOrCode();

    [GeneratedRegex(@"\(([A-Za-z]{2})\)", RegexOptions.CultureInvariant, 1000)]
    private static partial Regex BracketedCode();
}
