using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Text;
using Microsoft.Extensions.Logging.Abstractions;
using Steeple.Api.Proxies.Jobs;

namespace Steeple.Api.Tests.Proxies.Jobs;

/// <summary>
/// The import fetcher against a made-up internet: names resolve to what a test says, and a
/// "connection" is a record of the address it was asked for. One test per rule of design §8.
/// </summary>
public class GuardedPageFetcherTests
{
    private static readonly IPAddress PublicAddress = IPAddress.Parse("93.184.216.34");
    private static readonly IPAddress OtherPublicAddress = IPAddress.Parse("151.101.1.140");

    [Fact]
    public async Task PublicHttpsPage_IsFetched_OverAConnectionToTheAddressThatWasChecked()
    {
        var net = new Network { Names = { ["jobs.example.org"] = [PublicAddress] } };

        var page = await net.Fetcher().FetchAsync("https://jobs.example.org/roles/pastor?id=7");

        Assert.Equal(new FetchedPage(PageFetchOutcome.Fetched, "<html><title>Pastor</title></html>"), page);
        Assert.Equal([(PublicAddress, 443)], net.Connections);
        Assert.Equal(["jobs.example.org"], net.Resolved);
        Assert.Equal("https://jobs.example.org/roles/pastor?id=7", Assert.Single(net.Requests).Address);
    }

    [Theory]
    [InlineData("http://jobs.example.org/role")]
    [InlineData("http://jobs.example.org:443/role")]
    [InlineData("ftp://jobs.example.org/role")]
    [InlineData("file:///etc/passwd")]
    [InlineData("jobs.example.org/role")]
    [InlineData("")]
    public async Task AnythingButHttps_IsRefused_BeforeAnyLookup(string url)
    {
        var net = new Network { Names = { ["jobs.example.org"] = [PublicAddress] } };

        var page = await net.Fetcher().FetchAsync(url);

        Assert.Equal(PageFetchOutcome.Refused, page.Outcome);
        Assert.Empty(net.Resolved);
        Assert.Empty(net.Connections);
    }

    [Theory]
    [InlineData("https://jobs.example.org:8443/role")]
    [InlineData("https://jobs.example.org:80/role")]
    [InlineData("https://jobs.example.org:5432/")]
    public async Task APortOtherThan443_IsRefused(string url)
    {
        var net = new Network { Names = { ["jobs.example.org"] = [PublicAddress] } };

        var page = await net.Fetcher().FetchAsync(url);

        Assert.Equal(PageFetchOutcome.Refused, page.Outcome);
        Assert.Empty(net.Connections);
    }

    [Theory]
    [InlineData("https://93.184.216.34/role")]
    [InlineData("https://127.0.0.1/")]
    [InlineData("https://[2606:2800:220:1:248:1893:25c8:1946]/role")]
    [InlineData("https://[::1]/")]
    public async Task AnIpLiteral_IsRefused_EvenAPublicOne(string url)
    {
        var net = new Network();

        var page = await net.Fetcher().FetchAsync(url);

        Assert.Equal(PageFetchOutcome.Refused, page.Outcome);
        Assert.Empty(net.Resolved);
        Assert.Empty(net.Connections);
    }

    [Fact]
    public async Task CredentialsInTheAddress_AreRefused()
    {
        var net = new Network { Names = { ["jobs.example.org"] = [PublicAddress] } };

        var page = await net.Fetcher().FetchAsync("https://user:secret@jobs.example.org/role");

        Assert.Equal(PageFetchOutcome.Refused, page.Outcome);
        Assert.Empty(net.Connections);
    }

    [Theory]
    [InlineData("127.0.0.1")]
    [InlineData("10.0.0.5")]
    [InlineData("169.254.169.254")]
    [InlineData("172.18.0.2")]
    [InlineData("::1")]
    [InlineData("fd00::1")]
    [InlineData("192.168.1.10")]
    [InlineData("100.64.0.1")]
    [InlineData("0.0.0.0")]
    [InlineData("224.0.0.1")]
    [InlineData("255.255.255.255")]
    [InlineData("fe80::1")]
    [InlineData("ff02::1")]
    [InlineData("::")]
    [InlineData("::ffff:10.0.0.5")]
    [InlineData("::ffff:127.0.0.1")]
    [InlineData("64:ff9b::a00:5")]
    [InlineData("2002:a00:5::1")]
    public async Task ANameThatResolvesToAnAddressThatIsNotPublic_IsRefused_AndNeverConnectedTo(string address)
    {
        var net = new Network { Names = { ["inside.example.org"] = [IPAddress.Parse(address)] } };

        var page = await net.Fetcher().FetchAsync("https://inside.example.org/latest/meta-data/");

        Assert.Equal(PageFetchOutcome.Refused, page.Outcome);
        Assert.Equal(["inside.example.org"], net.Resolved);
        Assert.Empty(net.Connections);
    }

    [Fact]
    public async Task ANameWithOnePublicAndOnePrivateAddress_IsRefused()
    {
        var net = new Network { Names = { ["both.example.org"] = [PublicAddress, IPAddress.Parse("10.0.0.5")] } };

        var page = await net.Fetcher().FetchAsync("https://both.example.org/");

        Assert.Equal(PageFetchOutcome.Refused, page.Outcome);
        Assert.Empty(net.Connections);
    }

    [Fact]
    public async Task ANameWithNoAddress_IsRefused_AndOneThatDoesNotExistFails()
    {
        var net = new Network { Names = { ["empty.example.org"] = [] } };

        Assert.Equal(PageFetchOutcome.Refused, (await net.Fetcher().FetchAsync("https://empty.example.org/")).Outcome);
        Assert.Equal(PageFetchOutcome.Failed, (await net.Fetcher().FetchAsync("https://nowhere.example.org/")).Outcome);
        Assert.Empty(net.Connections);
    }

    [Theory]
    [InlineData("10.0.0.5")]
    [InlineData("169.254.169.254")]
    [InlineData("::1")]
    public async Task ARedirectToANameWithAPrivateAddress_IsRefused_AndThatAddressIsNeverConnectedTo(string address)
    {
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress], ["inside.example.org"] = [IPAddress.Parse(address)] },
            Respond = request => request.RequestUri!.Host == "jobs.example.org"
                ? Redirect("https://inside.example.org/admin")
                : Html("<title>Inside</title>"),
        };

        var page = await net.Fetcher().FetchAsync("https://jobs.example.org/role");

        Assert.Equal(PageFetchOutcome.Refused, page.Outcome);
        Assert.Equal([(PublicAddress, 443)], net.Connections);
        Assert.Equal(["jobs.example.org", "inside.example.org"], net.Resolved);
    }

    [Theory]
    [InlineData("http://jobs.example.org/role")]
    [InlineData("http://jobs.example.org:443/role")]
    [InlineData("https://10.0.0.5/role")]
    [InlineData("https://jobs.example.org:8443/role")]
    [InlineData("gopher://jobs.example.org/")]
    public async Task ARedirect_IsHeldToTheSameRulesAsTheFirstAddress(string location)
    {
        var requests = 0;
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = _ => requests++ == 0 ? Redirect(location) : Html("<title>Role</title>"),
        };

        var page = await net.Fetcher().FetchAsync("https://jobs.example.org/start");

        Assert.Equal(PageFetchOutcome.Refused, page.Outcome);
        Assert.Single(net.Connections);
    }

    [Fact]
    public async Task ThreeRedirects_AreFollowed_EachToItsOwnCheckedAddress()
    {
        var net = new Network
        {
            Names = { ["a.example.org"] = [PublicAddress], ["b.example.org"] = [OtherPublicAddress] },
            Respond = request => request.RequestUri!.AbsolutePath switch
            {
                "/one" => Redirect("https://b.example.org/two"),
                "/two" => Redirect("/three", HttpStatusCode.MovedPermanently),
                "/three" => Redirect("https://a.example.org/four", HttpStatusCode.TemporaryRedirect),
                _ => Html("<title>Role</title>"),
            },
        };

        var page = await net.Fetcher().FetchAsync("https://a.example.org/one");

        Assert.Equal(PageFetchOutcome.Fetched, page.Outcome);
        Assert.Equal(
            ["https://a.example.org/one", "https://b.example.org/two", "https://b.example.org/three", "https://a.example.org/four"],
            net.Requests.Select(request => request.Address));
        Assert.Equal(
            [(PublicAddress, 443), (OtherPublicAddress, 443), (OtherPublicAddress, 443), (PublicAddress, 443)],
            net.Connections);
    }

    [Fact]
    public async Task AFourthRedirect_IsNotFollowed()
    {
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = request => Redirect($"https://jobs.example.org/hop{request.RequestUri!.AbsolutePath.Length}"),
        };

        var page = await net.Fetcher().FetchAsync("https://jobs.example.org/");

        Assert.Equal(PageFetchOutcome.Failed, page.Outcome);
        Assert.Equal(GuardedPageFetcher.MaxRedirects + 1, net.Requests.Count);
        Assert.Equal(3, GuardedPageFetcher.MaxRedirects);
    }

    [Fact]
    public async Task ABodyOverTwoMegabytes_Fails_AndIsNotReadPastTheLimit()
    {
        var body = new CountingStream(3 * 1024 * 1024);
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = _ => Html(new StreamContent(body)),
        };

        var page = await net.Fetcher().FetchAsync("https://jobs.example.org/huge");

        Assert.Equal(new FetchedPage(PageFetchOutcome.Failed), page);
        Assert.Equal(GuardedPageFetcher.MaxBytes + 1, body.BytesRead);
        Assert.Equal(2 * 1024 * 1024, GuardedPageFetcher.MaxBytes);
    }

    [Fact]
    public async Task ABodyThatSaysItIsOverTwoMegabytes_Fails_WithoutBeingRead()
    {
        var body = new CountingStream(3 * 1024 * 1024);
        var content = new StreamContent(body);
        content.Headers.ContentLength = 3 * 1024 * 1024;
        var net = new Network { Names = { ["jobs.example.org"] = [PublicAddress] }, Respond = _ => Html(content) };

        var page = await net.Fetcher().FetchAsync("https://jobs.example.org/huge");

        Assert.Equal(PageFetchOutcome.Failed, page.Outcome);
        Assert.Equal(0, body.BytesRead);
    }

    [Fact]
    public async Task ABodyOfExactlyTwoMegabytes_IsFetched()
    {
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = _ => Html(new StreamContent(new CountingStream(GuardedPageFetcher.MaxBytes))),
        };

        var page = await net.Fetcher().FetchAsync("https://jobs.example.org/large");

        Assert.Equal(PageFetchOutcome.Fetched, page.Outcome);
        Assert.Equal(GuardedPageFetcher.MaxBytes, page.Html!.Length);
    }

    [Fact]
    public async Task ASlowBody_FailsAtTheTimeLimit()
    {
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = _ => Html(new StreamContent(new StalledStream())),
        };
        var started = Stopwatch.StartNew();

        var page = await net.Fetcher(TimeSpan.FromMilliseconds(200)).FetchAsync("https://jobs.example.org/slow");

        Assert.Equal(PageFetchOutcome.Failed, page.Outcome);
        Assert.InRange(started.Elapsed, TimeSpan.FromMilliseconds(150), TimeSpan.FromSeconds(4));
        Assert.Equal(TimeSpan.FromSeconds(5), GuardedPageFetcher.DefaultTimeLimit);
    }

    [Fact]
    public async Task TheTimeLimit_CoversTheLookupAndEveryRedirectTogether()
    {
        var slowLookup = new Network { Names = { ["jobs.example.org"] = [PublicAddress] }, LookupDelay = Timeout.InfiniteTimeSpan };
        var slowHops = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            RespondAsync = async (request, ct) =>
            {
                await Task.Delay(120, ct);
                return Redirect("https://jobs.example.org/again");
            },
        };

        Assert.Equal(
            PageFetchOutcome.Failed,
            (await slowLookup.Fetcher(TimeSpan.FromMilliseconds(200)).FetchAsync("https://jobs.example.org/")).Outcome);
        Assert.Equal(
            PageFetchOutcome.Failed,
            (await slowHops.Fetcher(TimeSpan.FromMilliseconds(200)).FetchAsync("https://jobs.example.org/")).Outcome);
        Assert.InRange(slowHops.Requests.Count, 1, 2);
    }

    [Theory]
    [InlineData("application/pdf")]
    [InlineData("application/json")]
    [InlineData("text/plain")]
    [InlineData("application/octet-stream")]
    [InlineData(null)]
    public async Task AnythingButHtml_Fails(string? contentType)
    {
        var content = new ByteArrayContent("%PDF-1.4 <title>Not a page</title>"u8.ToArray());
        content.Headers.ContentType = contentType is null ? null : new MediaTypeHeaderValue(contentType);
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = _ => new HttpResponseMessage(HttpStatusCode.OK) { Content = content },
        };

        var page = await net.Fetcher().FetchAsync("https://jobs.example.org/role.pdf");

        Assert.Equal(new FetchedPage(PageFetchOutcome.Failed), page);
    }

    [Theory]
    [InlineData(HttpStatusCode.NotFound)]
    [InlineData(HttpStatusCode.Forbidden)]
    [InlineData(HttpStatusCode.InternalServerError)]
    [InlineData(HttpStatusCode.NotModified)]
    public async Task AnErrorAnswer_Fails(HttpStatusCode status)
    {
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = _ =>
            {
                var response = Html("<title>Not found</title>");
                response.StatusCode = status;
                return response;
            },
        };

        Assert.Equal(PageFetchOutcome.Failed, (await net.Fetcher().FetchAsync("https://jobs.example.org/gone")).Outcome);
    }

    [Fact]
    public async Task ABrokenConnection_Fails()
    {
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = _ => throw new HttpRequestException("The TLS handshake failed."),
        };

        Assert.Equal(PageFetchOutcome.Failed, (await net.Fetcher().FetchAsync("https://jobs.example.org/")).Outcome);
    }

    [Fact]
    public async Task ARequest_CarriesNoCookieAndNoCredentials_AndAGenericUserAgent()
    {
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = request =>
            {
                if (request.RequestUri!.AbsolutePath == "/first")
                {
                    var redirect = Redirect("/second");
                    redirect.Headers.Add("Set-Cookie", "session=abc; Path=/");
                    return redirect;
                }

                return Html("<title>Role</title>");
            },
        };

        await net.Fetcher().FetchAsync("https://jobs.example.org/first");

        Assert.Equal(2, net.Requests.Count);
        Assert.All(net.Requests, request =>
        {
            Assert.Equal("GET", request.Method);
            Assert.Equal(["Accept", "User-Agent"], request.Headers.Order());
            Assert.Equal(GuardedPageFetcher.UserAgent, request.UserAgent);
        });
        Assert.Equal("Mozilla/5.0 (compatible; job-listing-reader)", GuardedPageFetcher.UserAgent);
    }

    [Fact]
    public async Task ThePagesOwnCharset_IsUsedToReadIt()
    {
        var content = new ByteArrayContent(Encoding.Latin1.GetBytes("<title>Organiste à Québec</title>"));
        content.Headers.ContentType = MediaTypeHeaderValue.Parse("text/html; charset=iso-8859-1");
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            Respond = _ => new HttpResponseMessage(HttpStatusCode.OK) { Content = content },
        };

        var page = await net.Fetcher().FetchAsync("https://jobs.example.org/");

        Assert.Equal("<title>Organiste à Québec</title>", page.Html);
    }

    [Fact]
    public async Task TheCallerGoingAway_IsNotReportedAsAFailedPage()
    {
        using var caller = new CancellationTokenSource();
        var net = new Network
        {
            Names = { ["jobs.example.org"] = [PublicAddress] },
            RespondAsync = async (_, ct) =>
            {
                await caller.CancelAsync();
                await Task.Delay(Timeout.Infinite, ct);
                return Html("");
            },
        };

        await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => net.Fetcher().FetchAsync("https://jobs.example.org/", caller.Token));
    }

    [Theory]
    [InlineData("93.184.216.34", true)]
    [InlineData("8.8.8.8", true)]
    [InlineData("172.15.255.255", true)]
    [InlineData("172.32.0.1", true)]
    [InlineData("100.63.255.255", true)]
    [InlineData("100.128.0.1", true)]
    [InlineData("169.253.0.1", true)]
    [InlineData("2606:4700:4700::1111", true)]
    [InlineData("2a00:1450:4001:81b::200e", true)]
    [InlineData("10.255.255.255", false)]
    [InlineData("127.255.255.254", false)]
    [InlineData("172.16.0.1", false)]
    [InlineData("172.31.255.255", false)]
    [InlineData("100.127.255.255", false)]
    [InlineData("192.0.0.8", false)]
    [InlineData("192.0.2.1", false)]
    [InlineData("198.18.0.1", false)]
    [InlineData("198.51.100.7", false)]
    [InlineData("203.0.113.7", false)]
    [InlineData("240.0.0.1", false)]
    [InlineData("fc00::1", false)]
    [InlineData("fdff:ffff::1", false)]
    [InlineData("febf::1", false)]
    [InlineData("2001:db8::1", false)]
    [InlineData("2001::1", false)]
    [InlineData("::10.0.0.5", false)]
    public void OnlyAnAddressOnThePublicInternet_IsPublic(string address, bool expected)
    {
        Assert.Equal(expected, GuardedPageFetcher.IsPublic(IPAddress.Parse(address)));
    }

    [Fact]
    public async Task TheRealConnection_GoesToThePinnedAddress_FollowsNoRedirect_AndKeepsNoCookie()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var seen = new List<string>();
        var serving = Task.Run(async () =>
        {
            for (var answered = 0; answered < 2; answered++)
            {
                using var client = await listener.AcceptTcpClientAsync();
                var stream = client.GetStream();
                var buffer = new byte[4096];
                var text = new StringBuilder();
                while (!text.ToString().Contains("\r\n\r\n"))
                {
                    var count = await stream.ReadAsync(buffer);
                    if (count == 0)
                    {
                        break;
                    }

                    text.Append(Encoding.ASCII.GetString(buffer, 0, count));
                }

                seen.Add(text.ToString());
                await stream.WriteAsync(Encoding.ASCII.GetBytes(
                    "HTTP/1.1 302 Found\r\nLocation: http://elsewhere.invalid/\r\nSet-Cookie: session=abc; Path=/\r\n"
                    + "Content-Length: 0\r\nConnection: close\r\n\r\n"));
            }
        });

        // The name cannot be resolved, so an answer proves the socket went where it was pinned.
        using var connection = GuardedPageFetcher.PinnedTo(IPAddress.Loopback, port);
        foreach (var path in new[] { "first", "second" })
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, $"http://pinned-name.invalid:{port}/{path}");
            using var response = await connection.SendAsync(request, CancellationToken.None);
            Assert.Equal(HttpStatusCode.Found, response.StatusCode);
        }

        await serving.WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal(2, seen.Count);
        Assert.All(seen, request => Assert.Contains($"Host: pinned-name.invalid:{port}", request));
        Assert.DoesNotContain("Cookie", seen[1]);
        Assert.DoesNotContain("elsewhere.invalid", string.Concat(seen));
    }

    private static HttpResponseMessage Html(string body) => Html(new StringContent(body));

    private static HttpResponseMessage Html(HttpContent content)
    {
        content.Headers.ContentType = MediaTypeHeaderValue.Parse("text/html; charset=utf-8");
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = content };
    }

    private static HttpResponseMessage Redirect(string location, HttpStatusCode status = HttpStatusCode.Found)
    {
        var response = new HttpResponseMessage(status);
        response.Headers.TryAddWithoutValidation("Location", location);
        return response;
    }

    private sealed record SentRequest(string Method, string Address, IReadOnlyList<string> Headers, string? UserAgent);

    private sealed class Network
    {
        public Dictionary<string, IPAddress[]> Names { get; } = new(StringComparer.OrdinalIgnoreCase);
        public List<string> Resolved { get; } = [];
        public List<(IPAddress Address, int Port)> Connections { get; } = [];
        public List<SentRequest> Requests { get; } = [];
        public TimeSpan LookupDelay { get; init; } = TimeSpan.Zero;
        public Func<HttpRequestMessage, HttpResponseMessage> Respond { get; init; } = _ => Html("<html><title>Pastor</title></html>");
        public Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>>? RespondAsync { get; init; }

        public GuardedPageFetcher Fetcher(TimeSpan? timeLimit = null) =>
            new(ResolveAsync, Connect, timeLimit ?? GuardedPageFetcher.DefaultTimeLimit, NullLogger<GuardedPageFetcher>.Instance);

        private async Task<IReadOnlyList<IPAddress>> ResolveAsync(string host, CancellationToken ct)
        {
            Resolved.Add(host);
            await Task.Delay(LookupDelay, ct);
            return Names.TryGetValue(host, out var addresses) ? addresses : throw new SocketException((int)SocketError.HostNotFound);
        }

        private HttpMessageInvoker Connect(IPAddress address, int port)
        {
            Connections.Add((address, port));
            return new HttpMessageInvoker(new Wire(this));
        }

        private sealed class Wire(Network net) : HttpMessageHandler
        {
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            {
                net.Requests.Add(new SentRequest(
                    request.Method.Method,
                    request.RequestUri!.AbsoluteUri,
                    request.Headers.Select(header => header.Key).ToList(),
                    request.Headers.UserAgent.ToString()));
                return net.RespondAsync is { } respond ? respond(request, ct) : Task.FromResult(net.Respond(request));
            }
        }
    }

    private sealed class CountingStream(long length) : Stream
    {
        private long _position;

        public long BytesRead => _position;
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => _position; set => throw new NotSupportedException(); }

        public override int Read(byte[] buffer, int offset, int count)
        {
            var read = (int)Math.Min(count, length - _position);
            Array.Fill(buffer, (byte)'a', offset, read);
            _position += read;
            return read;
        }

        public override void Flush()
        {
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    private sealed class StalledStream : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => 0; set => throw new NotSupportedException(); }

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default)
        {
            await Task.Delay(Timeout.Infinite, ct);
            return 0;
        }

        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override void Flush()
        {
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
