using System.Collections.Concurrent;
using Steeple.Api.Contracts.Jobs;

namespace Steeple.Api.Services.Jobs;

/// <summary>
/// A day of remembered Where-box answers, so a town people keep typing costs one metered geocoder
/// call. In memory and bounded: losing it on restart only costs those calls again.
/// </summary>
public sealed class JobWhereCache(TimeProvider clock)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromDays(1);
    public const int Capacity = 2000;

    private readonly ConcurrentDictionary<string, (JobPlaceDto Answer, DateTimeOffset ExpiresAt)> _entries =
        new(StringComparer.Ordinal);

    public bool TryGet(string key, out JobPlaceDto answer)
    {
        if (_entries.TryGetValue(key, out var entry) && entry.ExpiresAt > clock.GetUtcNow())
        {
            answer = entry.Answer;
            return true;
        }

        answer = null!;
        return false;
    }

    public void Set(string key, JobPlaceDto answer)
    {
        var now = clock.GetUtcNow();
        if (_entries.Count >= Capacity)
        {
            foreach (var (staleKey, entry) in _entries)
            {
                if (entry.ExpiresAt <= now)
                {
                    _entries.TryRemove(staleKey, out _);
                }
            }
        }

        // Full of live answers: skip this one rather than grow without limit.
        if (_entries.Count < Capacity || _entries.ContainsKey(key))
        {
            _entries[key] = (answer, now + Lifetime);
        }
    }
}
