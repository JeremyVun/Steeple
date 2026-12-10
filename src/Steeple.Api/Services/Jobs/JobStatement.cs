namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Steeple's statement of faith: every organization confirms it before its first role is
/// published, and a role may ask applicants to agree with it (docs/contracts/jobs.md, The statement
/// of faith). Steeple records the agreement and certifies nothing.
/// </summary>
public static class JobStatement
{
    /// <summary>Moves with <see cref="Text"/>. The job site keeps both as <c>STATEMENT</c> in <c>src/data/questions.js</c>.</summary>
    public const string CurrentVersion = "2026-11-21";

    public const string Text =
        "We worship one God in three persons: Father, Son and Holy Spirit. "
        + "We confess Jesus Christ as God and Savior, as the Scriptures teach.";

    private const string Changed = "The statement of faith has changed. Reload the page and read it again.";

    public static bool HasConfirmed(JobOrganization organization) =>
        organization.StatementVersion == CurrentVersion;

    /// <summary>
    /// Null when <paramref name="statementVersion"/> is the current version; otherwise the refusal,
    /// carrying the current version, with <paramref name="missing"/> as its sentence when none was sent.
    /// </summary>
    public static JobPostingError? Problem(string? statementVersion, string missing)
    {
        var current = new Dictionary<string, object?> { ["statementVersion"] = CurrentVersion };
        if (string.IsNullOrWhiteSpace(statementVersion))
        {
            return new JobPostingError(JobPostingErrorCodes.AffirmationRequired, missing, current);
        }

        return statementVersion.Trim() == CurrentVersion
            ? null
            : new JobPostingError(JobPostingErrorCodes.InvalidStatement, Changed, current);
    }
}
