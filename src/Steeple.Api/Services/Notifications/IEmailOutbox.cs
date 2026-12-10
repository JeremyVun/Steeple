namespace Steeple.Api.Services.Notifications;

/// <summary>
/// Port: one email and nothing else, no inbox row and no push, written as durable outbox work in
/// the caller's transaction and delivered by <see cref="NotificationOutboxWorker"/> like every other
/// email. The call-to-action line is composed from <paramref name="deepLink"/> as
/// <see cref="INotificationDispatcher"/> composes it.
/// </summary>
public interface IEmailOutbox
{
    /// <param name="aboutId">What the email is about, so deleting that thing can take its email with it.</param>
    Task EnqueueAsync(
        string toEmail, NotificationType kind, EmailContent email, string deepLink, Guid aboutId, CancellationToken ct = default);
}
