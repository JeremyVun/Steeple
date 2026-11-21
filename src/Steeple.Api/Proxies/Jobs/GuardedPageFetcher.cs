using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Text;

namespace Steeple.Api.Proxies.Jobs;

/// <summary>
/// The one place the API requests an address a stranger supplies (design §8). Each rule is a
/// refusal, and every hop of a redirect passes all of them again:
/// <list type="number">
/// <item><c>https</c> on port 443 to a DNS name; never an IP literal, never credentials in the address.</item>
/// <item>Every address the name resolves to must be public, and the connection goes to the address that was checked.</item>
/// <item>At most <see cref="MaxRedirects"/> redirects.</item>
/// <item><see cref="DefaultTimeLimit"/> in all, at most <see cref="MaxBytes"/> of body, <c>text/html</c> only.</item>
/// <item>No cookies, no credentials, a generic user agent.</item>
/// </list>
/// </summary>
public sealed class GuardedPageFetcher : IJobPageFetcher
{
    public const int MaxRedirects = 3;
    public const int MaxBytes = 2 * 1024 * 1024;
    public const string UserAgent = "Mozilla/5.0 (compatible; job-listing-reader)";
    public static readonly TimeSpan DefaultTimeLimit = TimeSpan.FromSeconds(5);

    private readonly ResolveHost _resolve;
    private readonly ConnectTo _connect;
    private readonly TimeSpan _timeLimit;
    private readonly ILogger<GuardedPageFetcher> _logger;

    /// <summary>Every address a host name has.</summary>
    public delegate Task<IReadOnlyList<IPAddress>> ResolveHost(string host, CancellationToken ct);

    /// <summary>An invoker whose every connection goes to <paramref name="address"/>, whatever name the request carries.</summary>
    public delegate HttpMessageInvoker ConnectTo(IPAddress address, int port);

    public GuardedPageFetcher(ILogger<GuardedPageFetcher> logger)
        : this(async (host, ct) => await Dns.GetHostAddressesAsync(host, ct).ConfigureAwait(false), PinnedTo, DefaultTimeLimit, logger)
    {
    }

    public GuardedPageFetcher(ResolveHost resolve, ConnectTo connect, TimeSpan timeLimit, ILogger<GuardedPageFetcher> logger)
    {
        _resolve = resolve;
        _connect = connect;
        _timeLimit = timeLimit;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<FetchedPage> FetchAsync(string url, CancellationToken ct = default)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(_timeLimit);
        try
        {
            return await FetchWithinAsync(url, limit.Token).ConfigureAwait(false);
        }
        // Whatever a stranger's page makes the HTTP stack throw (a body that is not the compression it
        // claims is InvalidDataException) is a page that could not be read, never an error of ours.
        catch (Exception exception)
        {
            ct.ThrowIfCancellationRequested();
            _logger.LogInformation("Import fetch failed: {Reason}", exception.GetType().Name);
            return new FetchedPage(PageFetchOutcome.Failed);
        }
    }

    /// <summary>
    /// Whether an address is on the public internet. Loopback, private, link-local, carrier-grade
    /// NAT, multicast, reserved and documentation ranges are not, and neither is any IPv6 form
    /// that wraps an IPv4 address (mapped, compatible, NAT64, 6to4, Teredo).
    /// </summary>
    public static bool IsPublic(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6)
        {
            address = address.MapToIPv4();
        }

        var bytes = address.GetAddressBytes();
        if (address.AddressFamily == AddressFamily.InterNetwork)
        {
            return bytes[0] switch
            {
                0 or 10 or 127 => false,
                100 => (bytes[1] & 0xC0) != 64,
                169 => bytes[1] != 254,
                172 => (bytes[1] & 0xF0) != 16,
                192 => !(bytes[1] == 168 || (bytes[1] == 0 && bytes[2] is 0 or 2) || (bytes[1] == 88 && bytes[2] == 99)),
                198 => !((bytes[1] & 0xFE) == 18 || (bytes[1] == 51 && bytes[2] == 100)),
                203 => !(bytes[1] == 0 && bytes[2] == 113),
                >= 224 => false,
                _ => true,
            };
        }

        if (address.AddressFamily != AddressFamily.InterNetworkV6)
        {
            return false;
        }

        // Global unicast is 2000::/3; everything else is loopback, unspecified, local, multicast or reserved.
        if ((bytes[0] & 0xE0) != 0x20)
        {
            return false;
        }

        var teredo = bytes[0] == 0x20 && bytes[1] == 0x01 && bytes[2] == 0x00 && bytes[3] == 0x00;
        var documentation = bytes[0] == 0x20 && bytes[1] == 0x01 && bytes[2] == 0x0D && bytes[3] == 0xB8;
        var sixToFour = bytes[0] == 0x20 && bytes[1] == 0x02;
        return !(teredo || documentation || sixToFour);
    }

    private async Task<FetchedPage> FetchWithinAsync(string url, CancellationToken ct)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var address))
        {
            return Refused("not an address");
        }

        for (var redirects = 0; ; redirects++)
        {
            if (address.Scheme != Uri.UriSchemeHttps || address.Port != 443 || address.HostNameType != UriHostNameType.Dns
                || address.UserInfo.Length > 0)
            {
                return Refused("not https on 443 to a host name");
            }

            IReadOnlyList<IPAddress> resolved;
            try
            {
                resolved = await _resolve(address.IdnHost, ct).ConfigureAwait(false);
            }
            catch (SocketException)
            {
                return new FetchedPage(PageFetchOutcome.Failed);
            }

            if (resolved.Count == 0 || !resolved.All(IsPublic))
            {
                return Refused("resolves to an address that is not public");
            }

            using var connection = _connect(resolved[0], address.Port);
            using var request = new HttpRequestMessage(HttpMethod.Get, address) { Version = HttpVersion.Version11 };
            request.Headers.UserAgent.ParseAdd(UserAgent);
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/html"));
            using var response = await connection.SendAsync(request, ct).ConfigureAwait(false);

            if ((int)response.StatusCode is 301 or 302 or 303 or 307 or 308)
            {
                if (redirects == MaxRedirects || response.Headers.Location is not { } location)
                {
                    return new FetchedPage(PageFetchOutcome.Failed);
                }

                address = location.IsAbsoluteUri ? location : new Uri(address, location);
                continue;
            }

            if (!response.IsSuccessStatusCode
                || !string.Equals(response.Content.Headers.ContentType?.MediaType, "text/html", StringComparison.OrdinalIgnoreCase)
                || response.Content.Headers.ContentLength > MaxBytes)
            {
                return new FetchedPage(PageFetchOutcome.Failed);
            }

            var body = await ReadBodyAsync(response.Content, ct).ConfigureAwait(false);
            return body is null
                ? new FetchedPage(PageFetchOutcome.Failed)
                : new FetchedPage(PageFetchOutcome.Fetched, EncodingOf(response.Content.Headers.ContentType?.CharSet).GetString(body));
        }
    }

    private FetchedPage Refused(string reason)
    {
        _logger.LogInformation("Import fetch refused: {Reason}", reason);
        return new FetchedPage(PageFetchOutcome.Refused);
    }

    /// <summary>The body, or null when it is longer than <see cref="MaxBytes"/>. It never reads more than one byte past that.</summary>
    private static async Task<byte[]?> ReadBodyAsync(HttpContent content, CancellationToken ct)
    {
        await using var stream = await content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        using var body = new MemoryStream();
        var chunk = new byte[81920];
        while (body.Length <= MaxBytes)
        {
            var wanted = (int)Math.Min(chunk.Length, MaxBytes + 1 - body.Length);
            var count = await stream.ReadAsync(chunk.AsMemory(0, wanted), ct).ConfigureAwait(false);
            if (count == 0)
            {
                return body.ToArray();
            }

            body.Write(chunk, 0, count);
        }

        return null;
    }

    private static Encoding EncodingOf(string? charset)
    {
        try
        {
            return string.IsNullOrWhiteSpace(charset) ? Encoding.UTF8 : Encoding.GetEncoding(charset.Trim('"'));
        }
        // An unknown name is ArgumentException; one .NET knows and refuses, such as UTF-7, is NotSupportedException.
        catch (Exception exception) when (exception is ArgumentException or NotSupportedException)
        {
            return Encoding.UTF8;
        }
    }

    /// <summary>
    /// The production connection: a handler that keeps no cookies, sends no credentials, follows
    /// no redirect and uses no proxy, and whose socket goes to the checked address. The request
    /// keeps the host name, so the certificate is still verified against it.
    /// </summary>
    public static HttpMessageInvoker PinnedTo(IPAddress address, int port) =>
        new(new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            UseProxy = false,
            Credentials = null,
            PreAuthenticate = false,
            AutomaticDecompression = DecompressionMethods.All,
            ConnectCallback = async (_, ct) =>
            {
                var socket = new Socket(address.AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                try
                {
                    await socket.ConnectAsync(new IPEndPoint(address, port), ct).ConfigureAwait(false);
                    return new NetworkStream(socket, ownsSocket: true);
                }
                catch
                {
                    socket.Dispose();
                    throw;
                }
            },
        });
}
