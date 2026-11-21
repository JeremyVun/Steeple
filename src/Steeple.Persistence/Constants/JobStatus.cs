namespace Steeple.Persistence.Constants;
/// <summary>
/// The stored state of a role. Expiry and takedown are not statuses: they are judged on read from
/// <c>ExpiresAtUtc</c> and <c>TakenDownAtUtc</c>.
/// </summary>
public enum JobStatus
{
    Open = 1,
    Closed = 2,
}
