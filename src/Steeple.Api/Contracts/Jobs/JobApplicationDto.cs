namespace Steeple.Api.Contracts.Jobs;

/// <summary>
/// The stored résumé of one application. The file itself is read only through
/// <c>GET /api/v1/me/job-applications/{id}/resume</c>.
/// </summary>
/// <param name="FileName">The sender's file name, cleaned, ending in the extension of what the file is.</param>
/// <param name="ContentType">Decided from the file's own bytes; <c>application/pdf</c> opens on the page, the Word types are saved.</param>
public record JobResumeDto(string FileName, string ContentType, int SizeBytes);

/// <summary>
/// An application as the person who sent it reads it: the answer of
/// <c>POST /api/v1/jobs/{slug}/applications</c> and a row of <c>GET /api/v1/me/job-applications</c>.
/// </summary>
/// <param name="ReplyEmail">The address the applicant gave for the employer to write to.</param>
/// <param name="Listed">False once the role has left the board, when its slug answers 404.</param>
/// <param name="Job">The role as a board row, as it reads now.</param>
public record MyJobApplicationDto(
    Guid Id,
    DateTimeOffset AppliedAtUtc,
    string ReplyEmail,
    JobResumeDto Resume,
    bool Listed,
    JobSummaryDto Job);

/// <summary><c>GET /api/v1/me/job-applications</c>: what the caller applied for, newest first.</summary>
public record MyJobApplicationsDto(IReadOnlyList<MyJobApplicationDto> Items);

/// <summary>An application as the role's owner reads it.</summary>
/// <param name="Extra">Answers to apply questions that have no field of their own, keyed by question id.</param>
public record ReceivedJobApplicationDto(
    Guid Id,
    DateTimeOffset AppliedAtUtc,
    string ApplicantName,
    string ReplyEmail,
    string Note,
    IReadOnlyDictionary<string, string> Extra,
    JobResumeDto Resume);

/// <summary><c>GET /api/v1/me/jobs/{id}/applications</c>: newest first, with how many there are in all.</summary>
public record ReceivedJobApplicationsDto(IReadOnlyList<ReceivedJobApplicationDto> Items, int TotalCount);
