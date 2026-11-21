using System.Text.RegularExpressions;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Guesses a role type from an imported title. It is a starting point the employer sees and can
/// change on the check screen, so it prefers no answer to a wrong one.
/// </summary>
public static partial class RoleTypeGuess
{
    // First match wins, so a school's "Music Teacher" is a teacher and a "Worship Pastor" is not a pastor.
    private static readonly (JobRoleType Type, Regex Words)[] Table =
    [
        (JobRoleType.InterimPastor, Interim()),
        (JobRoleType.Chaplain, Words("chaplain")),
        (JobRoleType.Missions, Words("mission", "church planter")),
        (JobRoleType.SchoolLeader, Words("head of school", "headmaster", "headmistress", "principal", "superintendent", "dean\\b")),
        (JobRoleType.Faculty, Words("faculty", "professor", "lecturer", "adjunct")),
        (JobRoleType.Teacher, Words("teacher", "teaching assistant", "instructor", "tutor")),
        (JobRoleType.Worship, Words("worship", "music", "choir", "organist", "pianist", "accompanist", "cantor")),
        (JobRoleType.Youth, Words("youth", "student ministr", "students? pastor")),
        (JobRoleType.Children, Words("child", "kids", "nursery", "family ministr")),
        (JobRoleType.SeniorPastor, Words(
            "senior pastor", "lead pastor", "solo pastor", "head pastor", "senior minister", "rector\\b", "vicar\\b")),
        (JobRoleType.AssociatePastor, Words(
            "associate pastor", "assistant pastor", "executive pastor", "associate minister", "assistant rector", "curate\\b",
            "pastor of", "pastor for", "minister of", "minister for", "discipleship pastor", "campus pastor")),
        (JobRoleType.SeniorPastor, Words("pastor\\b", "preacher\\b", "minister\\b", "priest\\b")),
        (JobRoleType.Communications, Words("communication", "media\\b", "marketing", "graphic design")),
        (JobRoleType.Administration, Words(
            "administrat", "secretary", "office manager", "bookkeeper", "receptionist", "accountant", "finance", "treasurer")),
        (JobRoleType.Operations, Words("operations", "facilit", "custodian", "sexton", "maintenance", "groundskeeper")),
    ];

    public static JobRoleType? For(string? title)
    {
        if (string.IsNullOrWhiteSpace(title))
        {
            return null;
        }

        foreach (var (type, words) in Table)
        {
            if (words.IsMatch(title))
            {
                return type;
            }
        }

        return null;
    }

    // Matches from the start of a word, so "administer" is not read as "minister".
    private static Regex Words(params string[] words) =>
        new($@"\b(?:{string.Join('|', words)})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromSeconds(1));

    [GeneratedRegex(@"\b(?:interim|transitional)\b.*\b(?:pastor|minister|rector|priest)|\b(?:pastor|minister|rector|priest)\b.*\b(?:interim|transitional)\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, 1000)]
    private static partial Regex Interim();
}
