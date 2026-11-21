namespace Steeple.Api.Services.Jobs;

/// <summary>A role's public address segment: set when the role is published and never changed.</summary>
public static class JobSlug
{
    private const int IdCharacters = 6;

    /// <summary>
    /// The title and employer as words, then the first six characters of the role's id, which is
    /// what keeps two roles of one title at one employer apart.
    /// </summary>
    public static string For(string title, string employerName, Guid id)
    {
        var suffix = id.ToString("N")[..IdCharacters];
        var words = Slugs.From($"{title} {employerName}");
        return words.Length == 0 ? suffix : $"{words}-{suffix}";
    }
}
