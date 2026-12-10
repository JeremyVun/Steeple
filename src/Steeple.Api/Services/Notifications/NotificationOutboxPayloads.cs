namespace Steeple.Api.Services.Notifications;

/// <summary>
/// Durable email envelope stored in a notification outbox payload. <paramref name="NotificationId"/>
/// names the inbox row the email is about, so deleting that row can take its email with it;
/// <paramref name="AboutId"/> does the same for an email with no inbox row (<see cref="IEmailOutbox"/>).
/// </summary>
public sealed record EmailOutboxPayload(
    string ToEmail,
    string Subject,
    string TextBody,
    string? HtmlBody,
    string? NotificationId = null,
    string? AboutId = null);

/// <summary>
/// Durable push envelope. Tokens are resolved at delivery time so a logout/unregister before the
/// worker runs prevents delivery to a device the account no longer owns.
/// </summary>
public sealed record PushOutboxPayload(
    Guid UserId,
    string NotificationId,
    string Type,
    string DeepLink);
