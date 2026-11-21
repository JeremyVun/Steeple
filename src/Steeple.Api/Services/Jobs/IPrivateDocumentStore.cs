namespace Steeple.Api.Services.Jobs;

/// <summary>
/// Storage for documents only named people may read (docs/contracts/jobs.md, résumés). Unlike
/// <c>IMediaStore</c> it never yields an address: the bytes leave only through an authorized API
/// route. Keys are server-made and owned by one database row.
/// </summary>
public interface IPrivateDocumentStore
{
    Task PutAsync(string key, byte[] bytes, string contentType, CancellationToken ct = default);

    /// <summary>The stored bytes from their start, or null when nothing is stored under the key.</summary>
    Task<Stream?> OpenReadAsync(string key, CancellationToken ct = default);

    /// <summary>Deletes objects; a key with nothing stored is not an error.</summary>
    Task DeleteAsync(IReadOnlyList<string> keys, CancellationToken ct = default);
}
