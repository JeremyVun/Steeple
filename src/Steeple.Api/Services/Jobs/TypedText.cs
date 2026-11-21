using System.Text;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// The one place text a person typed is made safe to store, before any rule reads it: posting,
/// editing, applying, <c>extra</c> answers and text read from an imported page all pass through.
/// </summary>
public static class TypedText
{
    /// <summary>
    /// The text without control characters, except tab and line break. A carriage return is a
    /// line break (and <c>\r\n</c> is one), so lines a form sent that way stay apart. Postgres
    /// cannot store U+0000 at all; the rest have no meaning in a field a person reads.
    /// </summary>
    public static string? Strip(string? text)
    {
        if (text is null || !text.Any(Unwanted))
        {
            return text;
        }

        var kept = new StringBuilder(text.Length);
        for (var index = 0; index < text.Length; index++)
        {
            var character = text[index];
            if (character == '\r')
            {
                if (index + 1 == text.Length || text[index + 1] != '\n')
                {
                    kept.Append('\n');
                }
            }
            else if (!Unwanted(character))
            {
                kept.Append(character);
            }
        }

        return kept.ToString();
    }

    private static bool Unwanted(char character) => char.IsControl(character) && character is not ('\t' or '\n');
}
