using System.Net;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.Extensions.Options;

namespace Steeple.Api.Proxies.Jobs;

/// <summary>
/// DO Spaces adapter for <see cref="IPrivateDocumentStore"/>: the bucket and credentials the
/// photos use (<see cref="MediaOptions"/>), with a private ACL, so the CDN and the bucket's
/// public address both refuse the object.
/// </summary>
public sealed class S3PrivateDocumentStore : IPrivateDocumentStore, IDisposable
{
    private readonly AmazonS3Client _client;
    private readonly MediaOptions _options;

    public S3PrivateDocumentStore(IOptions<MediaOptions> options)
    {
        _options = options.Value;
        _client = new AmazonS3Client(
            _options.AccessKey,
            _options.SecretKey,
            new AmazonS3Config { ServiceURL = _options.ServiceUrl });
    }

    /// <inheritdoc />
    public async Task PutAsync(string key, byte[] bytes, string contentType, CancellationToken ct = default)
    {
        using var stream = new MemoryStream(bytes);
        await _client.PutObjectAsync(
            new PutObjectRequest
            {
                BucketName = _options.Bucket,
                Key = key,
                InputStream = stream,
                ContentType = contentType,
                CannedACL = S3CannedACL.Private,
            },
            ct).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<Stream?> OpenReadAsync(string key, CancellationToken ct = default)
    {
        try
        {
            using var response = await _client.GetObjectAsync(_options.Bucket, key, ct).ConfigureAwait(false);

            // Copied out so the provider connection is released here, not whenever the caller finishes.
            var copy = new MemoryStream();
            await response.ResponseStream.CopyToAsync(copy, ct).ConfigureAwait(false);
            copy.Position = 0;
            return copy;
        }
        catch (AmazonS3Exception exception) when (exception.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    /// <inheritdoc />
    public async Task DeleteAsync(IReadOnlyList<string> keys, CancellationToken ct = default)
    {
        // The provider takes at most 1,000 keys in one request.
        foreach (var batch in keys.Chunk(1000))
        {
            await _client.DeleteObjectsAsync(
                new DeleteObjectsRequest
                {
                    BucketName = _options.Bucket,
                    Objects = batch.Select(key => new KeyVersion { Key = key }).ToList(),
                    Quiet = true,
                },
                ct).ConfigureAwait(false);
        }
    }

    /// <inheritdoc />
    public void Dispose() => _client.Dispose();
}
