using System.Net;
using System.Text;

namespace Steeple.Api.Services.Jobs;

public enum HtmlBlockKind
{
    Heading,
    Paragraph,
    ListItem,
}

/// <summary>One piece of a description, in page order, as plain text on one line.</summary>
/// <param name="Rank">
/// For a heading, how strong it is: 1 to 6 for <c>h1</c> to <c>h6</c>, <see cref="HtmlBlocks.BoldRank"/>
/// for a paragraph that is bold throughout, <see cref="HtmlBlocks.ColonRank"/> for a short line
/// ending in a colon. A lower number outranks a higher one. Zero otherwise.
/// </param>
public readonly record struct HtmlBlock(HtmlBlockKind Kind, string Text, int Rank = 0);

/// <summary>
/// Turns a listing's description into plain-text blocks. It keeps text and drops everything
/// else: no tag, attribute, script or style survives, so nothing here can carry markup onward.
/// </summary>
public static class HtmlBlocks
{
    public const int BoldRank = 7;
    public const int ColonRank = 8;

    private const int MaxHeadingLength = 120;
    private const int MaxColonHeadingLength = 80;

    private static readonly HashSet<string> BlockTags = new(StringComparer.OrdinalIgnoreCase)
    {
        "p", "div", "br", "ul", "ol", "li", "table", "tr", "td", "th", "section", "article", "blockquote",
        "header", "footer", "hr", "dl", "dt", "dd", "pre", "h1", "h2", "h3", "h4", "h5", "h6",
    };

    private static readonly HashSet<string> SkippedTags = new(StringComparer.OrdinalIgnoreCase)
    {
        "script", "style", "noscript", "template", "iframe", "svg", "head",
    };

    public static IReadOnlyList<HtmlBlock> Read(string? html)
    {
        if (string.IsNullOrWhiteSpace(html))
        {
            return [];
        }

        // Some pages put escaped markup inside their structured data.
        if (!html.Contains('<') && html.Contains("&lt;", StringComparison.Ordinal))
        {
            html = WebUtility.HtmlDecode(html);
        }

        return html.Contains('<') ? ReadMarkup(html) : ReadPlainText(html);
    }

    /// <summary>The blocks as text an employer can edit: a blank line between blocks, list items one to a line.</summary>
    public static string ToText(IReadOnlyList<HtmlBlock> blocks)
    {
        var text = new StringBuilder();
        for (var index = 0; index < blocks.Count; index++)
        {
            var block = blocks[index];
            if (index > 0)
            {
                var insideList = block.Kind == HtmlBlockKind.ListItem && blocks[index - 1].Kind == HtmlBlockKind.ListItem;
                text.Append(insideList ? "\n" : "\n\n");
            }

            text.Append(block.Kind == HtmlBlockKind.ListItem ? "- " : "").Append(block.Text);
        }

        return text.ToString();
    }

    private static List<HtmlBlock> ReadPlainText(string text)
    {
        var blocks = new List<HtmlBlock>();
        foreach (var line in WebUtility.HtmlDecode(text).Split('\n'))
        {
            var clean = Collapse(line);
            if (clean.Length > 0)
            {
                blocks.Add(IsColonHeading(clean)
                    ? new HtmlBlock(HtmlBlockKind.Heading, clean, ColonRank)
                    : new HtmlBlock(HtmlBlockKind.Paragraph, clean));
            }
        }

        return blocks;
    }

    private static List<HtmlBlock> ReadMarkup(string html)
    {
        var blocks = new List<HtmlBlock>();
        var text = new StringBuilder();
        var (inked, bold, boldDepth, headingRank) = (0, 0, 0, 0);
        var inListItem = false;

        void Flush()
        {
            var clean = Collapse(text.ToString());
            if (clean.Length > 0)
            {
                if (headingRank > 0)
                {
                    blocks.Add(new HtmlBlock(HtmlBlockKind.Heading, clean, headingRank));
                }
                else if (inListItem)
                {
                    blocks.Add(new HtmlBlock(HtmlBlockKind.ListItem, clean));
                }
                else if (bold > 0 && bold == inked && clean.Length <= MaxHeadingLength)
                {
                    blocks.Add(new HtmlBlock(HtmlBlockKind.Heading, clean, BoldRank));
                }
                else if (IsColonHeading(clean))
                {
                    blocks.Add(new HtmlBlock(HtmlBlockKind.Heading, clean, ColonRank));
                }
                else
                {
                    blocks.Add(new HtmlBlock(HtmlBlockKind.Paragraph, clean));
                }
            }

            text.Clear();
            (inked, bold) = (0, 0);
        }

        var position = 0;
        while (position < html.Length)
        {
            var open = html.IndexOf('<', position);
            var run = WebUtility.HtmlDecode(open < 0 ? html[position..] : html[position..open]);
            var ink = run.Count(character => !char.IsWhiteSpace(character) && character != ' ');
            inked += ink;
            bold += boldDepth > 0 ? ink : 0;
            text.Append(run);
            if (open < 0)
            {
                break;
            }

            if (html.AsSpan(open).StartsWith("<!--"))
            {
                var end = html.IndexOf("-->", open + 4, StringComparison.Ordinal);
                position = end < 0 ? html.Length : end + 3;
                continue;
            }

            var close = html.IndexOf('>', open);
            if (close < 0)
            {
                break;
            }

            var closing = open + 1 < html.Length && html[open + 1] == '/';
            var nameStart = open + (closing ? 2 : 1);
            var nameEnd = nameStart;
            while (nameEnd < close && char.IsAsciiLetterOrDigit(html[nameEnd]))
            {
                nameEnd++;
            }

            var name = html[nameStart..nameEnd];
            position = close + 1;

            if (!closing && SkippedTags.Contains(name))
            {
                var end = html.IndexOf("</" + name, position, StringComparison.OrdinalIgnoreCase);
                var endClose = end < 0 ? -1 : html.IndexOf('>', end);
                position = endClose < 0 ? html.Length : endClose + 1;
                continue;
            }

            if (BlockTags.Contains(name))
            {
                Flush();
                if (name.Length == 2 && (name[0] is 'h' or 'H') && char.IsAsciiDigit(name[1]))
                {
                    headingRank = closing ? 0 : name[1] - '0';
                }
                else if (name.Equals("li", StringComparison.OrdinalIgnoreCase))
                {
                    inListItem = !closing;
                }
                else if (name.Equals("ul", StringComparison.OrdinalIgnoreCase) || name.Equals("ol", StringComparison.OrdinalIgnoreCase))
                {
                    // Also ends a last item that was never closed.
                    inListItem = false;
                }
            }
            else if (name.Equals("strong", StringComparison.OrdinalIgnoreCase) || name.Equals("b", StringComparison.OrdinalIgnoreCase))
            {
                boldDepth = Math.Max(0, boldDepth + (closing ? -1 : 1));
            }
        }

        Flush();
        return blocks;
    }

    private static bool IsColonHeading(string line) =>
        line.Length <= MaxColonHeadingLength && line.EndsWith(':') && !line[..^1].Contains(':');

    private static string Collapse(string text)
    {
        var collapsed = new StringBuilder(text.Length);
        var gap = false;
        foreach (var character in text)
        {
            if (char.IsWhiteSpace(character) || character == ' ' || char.IsControl(character))
            {
                gap = collapsed.Length > 0;
                continue;
            }

            if (gap)
            {
                collapsed.Append(' ');
                gap = false;
            }

            collapsed.Append(character);
        }

        return collapsed.ToString();
    }
}
