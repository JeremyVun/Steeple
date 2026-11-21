using Microsoft.Extensions.Options;

namespace Steeple.Api.Proxies.Jobs;

/// <summary>
/// Development adapter for <see cref="IPrivateDocumentStore"/>: files under the content root at
/// <see cref="JobsOptions.PrivateDocumentRoot"/>, which no static-file mapping serves.
/// Production uses <see cref="S3PrivateDocumentStore"/>.
/// </summary>
public sealed class LocalDiskPrivateDocumentStore : IPrivateDocumentStore
{
    private readonly string _root;

    public LocalDiskPrivateDocumentStore(IOptions<JobsOptions> options, IHostEnvironment environment)
    {
        _root = Path.GetFullPath(Path.Combine(environment.ContentRootPath, options.Value.PrivateDocumentRoot));
    }

    /// <inheritdoc />
    public async Task PutAsync(string key, byte[] bytes, string contentType, CancellationToken ct = default)
    {
        var path = SafePath(key);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await File.WriteAllBytesAsync(path, bytes, ct).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public Task<Stream?> OpenReadAsync(string key, CancellationToken ct = default)
    {
        var path = SafePath(key);
        return Task.FromResult<Stream?>(File.Exists(path)
            ? new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete)
            : null);
    }

    /// <inheritdoc />
    public Task DeleteAsync(IReadOnlyList<string> keys, CancellationToken ct = default)
    {
        foreach (var key in keys)
        {
            var path = SafePath(key);
            if (!File.Exists(path))
            {
                continue;
            }

            File.Delete(path);
            var folder = Path.GetDirectoryName(path)!;
            if (!Directory.EnumerateFileSystemEntries(folder).Any())
            {
                Directory.Delete(folder);
            }
        }

        return Task.CompletedTask;
    }

    private string SafePath(string key)
    {
        var full = Path.GetFullPath(Path.Combine(_root, key));
        return full.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.Ordinal)
            ? full
            : throw new InvalidOperationException($"Document key '{key}' escapes the storage root.");
    }
}
