namespace Steeple.Api.Configuration;
/// <summary>Job board config ("Jobs" section, docs/contracts/jobs.md).</summary>
public sealed class JobsOptions
{
    /// <summary>Configuration section name.</summary>
    public const string SectionName = "Jobs";

    /// <summary>
    /// Where the API sends one email for every role published, so the operator can read it and
    /// take it down if need be. Empty sends none.
    /// </summary>
    public string OperatorEmail { get; set; } = "";

    /// <summary>
    /// Where the Development résumé store writes, relative to the content root. It is not under
    /// <see cref="MediaOptions.LocalRoot"/>, which the API serves to anyone at <c>/media</c>.
    /// </summary>
    public string PrivateDocumentRoot { get; set; } = "private-documents";
}
