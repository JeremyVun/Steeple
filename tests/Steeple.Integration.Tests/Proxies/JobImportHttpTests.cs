using System.Net;
using System.Text;
using System.Text.Json;
using Steeple.Integration.Tests.Fixtures;
using SocketHost = Steeple.Integration.Tests.Proxies.NotificationStreamHttpTests.SocketHost;

namespace Steeple.Integration.Tests.Proxies;

/// <summary>
/// The import route over real HTTP with the real fetcher. Every address here is one the fetcher
/// refuses before it looks anything up, so no test reaches the network.
/// </summary>
[Collection(PostgresCollection.Name)]
public sealed class JobImportHttpTests(PostgresDatabaseFixture database)
{
    [Theory]
    [InlineData("""{"url":"http://jobs.example.org/role"}""")]
    [InlineData("""{"url":"https://127.0.0.1/"}""")]
    [InlineData("""{"url":"https://[::1]/admin"}""")]
    [InlineData("""{"url":"https://jobs.example.org:8443/role"}""")]
    [InlineData("""{"url":"not an address","turnstileToken":"x"}""")]
    [InlineData("""{"url":null}""")]
    [InlineData("{}")]
    public async Task AnAddressTheFetcherRefuses_Is422ImportUnreadable_ToAnyoneSignedInOrNot(string body)
    {
        await using var host = await SocketHost.Start(database.ConnectionString);

        using var anonymous = await host.Send(HttpMethod.Post, "/api/v1/jobs/import", body: Json(body));
        using var signedIn = await host.Send(HttpMethod.Post, "/api/v1/jobs/import", host.Token(), Json(body));

        foreach (var response in new[] { anonymous, signedIn })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
            using var problem = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal("import_unreadable", problem.RootElement.GetProperty("code").GetString());
            Assert.Equal("We couldn't read that page.", problem.RootElement.GetProperty("detail").GetString());
            Assert.Equal(
                ["type", "title", "status", "detail", "traceId", "code"],
                problem.RootElement.EnumerateObject().Select(property => property.Name));
        }
    }

    [Fact]
    public async Task TheSeventhImportInAMinuteFromOneAddress_IsRateLimited_WhoeverIsSignedIn()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);

        for (var attempt = 1; attempt <= 6; attempt++)
        {
            using var allowed = await host.Send(
                HttpMethod.Post, "/api/v1/jobs/import", attempt % 2 == 0 ? host.Token() : null, Json("""{"url":"http://x.example/"}"""));
            Assert.Equal(HttpStatusCode.UnprocessableEntity, allowed.StatusCode);
        }

        using var seventh = await host.Send(HttpMethod.Post, "/api/v1/jobs/import", host.Token(), Json("""{"url":"http://x.example/"}"""));

        Assert.Equal(HttpStatusCode.TooManyRequests, seventh.StatusCode);
        Assert.Contains("\"code\":\"rate_limited\"", await seventh.Content.ReadAsStringAsync());
        Assert.True(seventh.Headers.Contains("Retry-After"));
    }

    [Fact]
    public async Task ABodyThatIsNotJson_Is400()
    {
        await using var host = await SocketHost.Start(database.ConnectionString);

        using var response = await host.Send(HttpMethod.Post, "/api/v1/jobs/import", body: Json("url=https://jobs.example.org"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    private static StringContent Json(string body) => new(body, Encoding.UTF8, "application/json");
}
