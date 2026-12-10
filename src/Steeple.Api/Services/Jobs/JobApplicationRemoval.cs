namespace Steeple.Api.Services.Jobs;

/// <summary>
/// The one way an application is deleted, whoever asks (account deletion, the retention sweep,
/// a withdrawal): its résumé, what its employer was sent about it, then its row (design §14a).
/// </summary>
public sealed class JobApplicationRemoval(
    IJobApplicationRepository applications,
    IPrivateDocumentStore documents,
    INotificationRepository notifications)
{
    /// <summary>
    /// Files first, so a store that is down refuses the removal and nothing is left behind. Safe to
    /// run again: a pass that stops part-way leaves rows that still name what to delete.
    /// </summary>
    public async Task RemoveAsync(IReadOnlyCollection<StoredResume> resumes, CancellationToken ct = default)
    {
        if (resumes.Count == 0)
        {
            return;
        }

        await documents.DeleteAsync(resumes.Select(resume => resume.ResumeKey).ToList(), ct).ConfigureAwait(false);
        await RemoveRowsAsync(resumes.Select(resume => resume.ApplicationId).ToList(), ct).ConfigureAwait(false);
    }

    /// <summary>Everything but the résumés, which the caller deletes once this has committed.</summary>
    public async Task RemoveRowsAsync(IReadOnlyCollection<Guid> applicationIds, CancellationToken ct = default)
    {
        // The emails and the inbox row name the applicant, so they do not outlive the application.
        await notifications.DeleteAboutAsync(NotificationType.JobApplicationReceived, "applicationId", applicationIds, ct).ConfigureAwait(false);
        await notifications.DeleteAboutAsync(NotificationType.JobApplicationChanged, "applicationId", applicationIds, ct).ConfigureAwait(false);
        await notifications.DeleteEmailsAboutAsync(NotificationType.JobApplicationSent, applicationIds, ct).ConfigureAwait(false);
        await applications.DeleteAsync(applicationIds, ct).ConfigureAwait(false);
    }
}
