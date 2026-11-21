using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using Microsoft.Extensions.Logging.Abstractions;
using Steeple.Api.Proxies.Jobs;

namespace Steeple.Api.Tests.Probes;

/// <summary>
/// Adversarial probes of the import fetcher (review of 21 November 2026). The name resolves to a
/// public address as far as the fetcher knows; the connection is .NET's real HTTP stack, with the
/// production handler's settings, over TLS to a listener on this machine. Design §8 and §14:
/// every way a page can fail is "could not read that page", never an exception.
/// </summary>
public sealed class JobBoardProbeFetcherTests
{
    private static readonly IPAddress PublicAddress = IPAddress.Parse("93.184.216.34");

    // §14: "Import address is private, slow, huge or not HTML: 422 import_unreadable; nothing about the cause is returned".
    [Fact]
    public async Task APageNamingACharsetDotNetRefuses_IsAFailedOrReadFetch_NotAnException()
    {
        await using var site = await Site.StartAsync(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-7\r\nContent-Length: 34\r\nConnection: close\r\n\r\n"u8.ToArray(),
            "<html><title>Pastor</title></html>"u8.ToArray());

        var page = await site.Fetcher().FetchAsync("https://jobs.example.org/role");

        Assert.Contains(page.Outcome, new[] { PageFetchOutcome.Failed, PageFetchOutcome.Fetched });
    }

    // The same promise for a body that is not the compression it claims.
    [Theory]
    [InlineData("gzip")]
    [InlineData("deflate")]
    [InlineData("br")]
    public async Task ABodyThatIsNotTheCompressionItClaims_IsAFailedFetch_NotAnException(string encoding)
    {
        var body = Encoding.ASCII.GetBytes(new string('x', 4096));
        await using var site = await Site.StartAsync(
            Encoding.ASCII.GetBytes(
                $"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Encoding: {encoding}\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n"),
            body);

        var page = await site.Fetcher().FetchAsync("https://jobs.example.org/role");

        Assert.Equal(PageFetchOutcome.Failed, page.Outcome);
    }

    // §8 rule 4: the 2 MB limit is on what is read, so it must hold after decompression.
    [Fact]
    public async Task ACompressedBomb_IsAFailedFetch_AndIsNotInflatedPastTheLimit()
    {
        using var packed = new MemoryStream();
        await using (var gzip = new GZipStream(packed, CompressionLevel.Optimal, leaveOpen: true))
        {
            var zeros = new byte[1024 * 1024];
            for (var megabyte = 0; megabyte < 512; megabyte++)
            {
                await gzip.WriteAsync(zeros);
            }
        }

        var body = packed.ToArray();
        Assert.True(body.Length < GuardedPageFetcher.MaxBytes, "the bomb must be small on the wire");
        await using var site = await Site.StartAsync(
            Encoding.ASCII.GetBytes(
                $"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Encoding: gzip\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n"),
            body);
        var before = GC.GetTotalAllocatedBytes(precise: true);
        var clock = Stopwatch.StartNew();

        var page = await site.Fetcher().FetchAsync("https://jobs.example.org/role");

        Assert.Equal(PageFetchOutcome.Failed, page.Outcome);
        Assert.True(clock.Elapsed < TimeSpan.FromSeconds(4), $"took {clock.Elapsed}");
        Assert.True(GC.GetTotalAllocatedBytes(precise: true) - before < 64L * 1024 * 1024, "the fetch allocated more than 64 MB");
    }

    // §8 rule 4: five seconds in all, whatever the far end does with its headers.
    [Fact]
    public async Task HeadersThatNeverEnd_AreAFailedFetch_WithinTheTimeLimit()
    {
        await using var site = await Site.StartAsync("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n"u8.ToArray(), [], drip: true);
        var clock = Stopwatch.StartNew();

        var page = await site.Fetcher(TimeSpan.FromSeconds(1)).FetchAsync("https://jobs.example.org/role");

        Assert.Equal(PageFetchOutcome.Failed, page.Outcome);
        Assert.True(clock.Elapsed < TimeSpan.FromSeconds(3), $"took {clock.Elapsed}");
    }

    /// <summary>A TLS listener on loopback that answers every request with the bytes it was given.</summary>
    private sealed class Site : IAsyncDisposable
    {
        private readonly TcpListener _listener;
        private readonly X509Certificate2 _certificate;
        private readonly CancellationTokenSource _stop = new();
        private readonly Task _serving;

        private Site(TcpListener listener, X509Certificate2 certificate, byte[] head, byte[] body, bool drip)
        {
            _listener = listener;
            _certificate = certificate;
            _serving = ServeAsync(head, body, drip);
        }

        public static Task<Site> StartAsync(byte[] head, byte[] body, bool drip = false)
        {
            using var key = RSA.Create(2048);
            var request = new CertificateRequest("CN=jobs.example.org", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            using var selfSigned = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1));
            var certificate = X509CertificateLoader.LoadPkcs12(selfSigned.Export(X509ContentType.Pfx), null);
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            return Task.FromResult(new Site(listener, certificate, head, body, drip));
        }

        /// <summary>
        /// The fetcher as production builds it, except that the socket goes to this listener and
        /// its test certificate is accepted. Every other handler setting is PinnedTo's.
        /// </summary>
        public GuardedPageFetcher Fetcher(TimeSpan? timeLimit = null)
        {
            var port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            return new GuardedPageFetcher(
                (_, _) => Task.FromResult<IReadOnlyList<IPAddress>>([PublicAddress]),
                (_, _) => new HttpMessageInvoker(new SocketsHttpHandler
                {
                    AllowAutoRedirect = false,
                    UseCookies = false,
                    UseProxy = false,
                    Credentials = null,
                    PreAuthenticate = false,
                    AutomaticDecompression = DecompressionMethods.All,
                    SslOptions = new SslClientAuthenticationOptions { RemoteCertificateValidationCallback = (_, _, _, _) => true },
                    ConnectCallback = async (_, ct) =>
                    {
                        var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                        await socket.ConnectAsync(new IPEndPoint(IPAddress.Loopback, port), ct);
                        return new NetworkStream(socket, ownsSocket: true);
                    },
                }),
                timeLimit ?? GuardedPageFetcher.DefaultTimeLimit,
                NullLogger<GuardedPageFetcher>.Instance);
        }

        private async Task ServeAsync(byte[] head, byte[] body, bool drip)
        {
            try
            {
                while (!_stop.IsCancellationRequested)
                {
                    using var client = await _listener.AcceptTcpClientAsync(_stop.Token);
                    await using var tls = new SslStream(client.GetStream());
                    await tls.AuthenticateAsServerAsync(
                        new SslServerAuthenticationOptions { ServerCertificate = _certificate, EnabledSslProtocols = SslProtocols.None },
                        _stop.Token);
                    var read = new byte[8192];
                    var seen = new StringBuilder();
                    while (!seen.ToString().Contains("\r\n\r\n", StringComparison.Ordinal))
                    {
                        var count = await tls.ReadAsync(read, _stop.Token);
                        if (count == 0)
                        {
                            break;
                        }

                        seen.Append(Encoding.ASCII.GetString(read, 0, count));
                    }

                    await tls.WriteAsync(head, _stop.Token);
                    if (drip)
                    {
                        while (!_stop.IsCancellationRequested)
                        {
                            await tls.WriteAsync("X-Slow: 1\r\n"u8.ToArray(), _stop.Token);
                            await tls.FlushAsync(_stop.Token);
                            await Task.Delay(100, _stop.Token);
                        }
                    }

                    await tls.WriteAsync(body, _stop.Token);
                    await tls.FlushAsync(_stop.Token);
                }
            }
            catch (Exception exception) when (exception is OperationCanceledException or IOException or SocketException or AuthenticationException)
            {
            }
        }

        public async ValueTask DisposeAsync()
        {
            await _stop.CancelAsync();
            _listener.Stop();
            await _serving;
            _certificate.Dispose();
            _stop.Dispose();
        }
    }
}
