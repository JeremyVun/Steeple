namespace Steeple.Api.Services.Jobs;

/// <summary>
/// The one way an application is deleted, whoever asks (account deletion, the retention sweep):
/// its résumé, what its employer was sent about it, then its row (design §14a).
/// </summary>
public sealed class JobApplicationRemoval(
    IJobApplicationRepository applications,
    IPrivateDocumentStore documents,
    INotificationRepository notifications)
{
    /// <summary>Safe to run again: a pass that stops part-way leaves rows that still name what to delete.</summary>
    public async Task RemoveAsync(IReadOnlyCollection<StoredResume> resumes, CancellationToken ct = default)
    {
        if (resumes.Count == 0)
        {
            return;
        }

        var ids = resumes.Select(resume => resume.ApplicationId).ToList();
        await documents.DeleteAsync(resumes.Select(resume => resume.ResumeKey).ToList(), ct).ConfigureAwait(false);

        // The inbox row and its email name the applicant, so they do not outlive the application.
        await notifications.DeleteAboutAsync(NotificationType.JobApplicationReceived, "applicationId", ids, ct).ConfigureAwait(false);
        await applications.DeleteAsync(ids, ct).ConfigureAwait(false);
    }
}
