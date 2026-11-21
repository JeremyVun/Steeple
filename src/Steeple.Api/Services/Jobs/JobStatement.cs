namespace Steeple.Api.Services.Jobs;

/// <summary>
/// The statement of belief an organization confirms once, before its first role is published
/// (docs/contracts/jobs.md has the wording). Steeple records the confirmation and certifies nothing.
/// </summary>
public static class JobStatement
{
    /// <summary>Moves with the wording, which the web project keeps beside this same string.</summary>
    public const string CurrentVersion = "2026-11-21";

    public static bool HasConfirmed(JobOrganization organization) =>
        organization.StatementVersion == CurrentVersion;
}
