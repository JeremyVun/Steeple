namespace Steeple.Api.Contracts.Jobs;

/// <summary>
/// A role as its employer writes it: the body of <c>POST /api/v1/jobs</c>, and the shape a
/// <c>PATCH /api/v1/jobs/{id}</c> is laid over (docs/contracts/jobs.md).
/// </summary>
/// <param name="Place">Required unless <paramref name="IsRemote"/>; a remote role may name its head-office town.</param>
/// <param name="Pay">Null when pay is not stated.</param>
/// <param name="NoClosingDate">True for "open until filled"; never together with a <paramref name="ClosingDate"/>.</param>
/// <param name="Extra">Answers to posting questions that have no field of their own, keyed by question id.</param>
/// <param name="StatementVersion">Read only when publishing for an organization that has not confirmed the current statement.</param>
/// <param name="TurnstileToken">Read only when publishing.</param>
public record SaveJobRequest(
    string? Title,
    JobOrganizationRequest? Organization,
    string? RoleType,
    string? Employment,
    string? HoursNote,
    bool IsRemote,
    JobPlaceRequest? Place,
    JobPayRequest? Pay,
    bool? Housing,
    string? BenefitsText,
    bool? StatementOfFaith,
    DateOnly? ClosingDate,
    bool NoClosingDate,
    string? Summary,
    IReadOnlyList<string>? Responsibilities,
    IReadOnlyList<string>? Qualifications,
    string? Attendance,
    string? SourceUrl,
    IReadOnlyDictionary<string, string>? Extra,
    string? StatementVersion = null,
    string? TurnstileToken = null);

/// <summary>Who is hiring. The name, whatever its capitals, is what makes it the caller's same organization.</summary>
public record JobOrganizationRequest(string? Name, string? Kind, string? Tradition, string? Website, string? About);

/// <summary>A town as typed and a two-letter state as chosen.</summary>
public record JobPlaceRequest(string? Town, string? State);

/// <summary>Stated pay: a lowest figure and its period, with an optional highest figure and note in words.</summary>
public record JobPayRequest(decimal? Min, decimal? Max, string? Period, string? Text);

/// <summary>
/// Optional body of <c>POST /api/v1/jobs/{id}/reopen</c>. Sent, it replaces the role's closing
/// date; not sent, the role keeps the one it has.
/// </summary>
public record ReopenJobRequest(DateOnly? ClosingDate, bool NoClosingDate);
