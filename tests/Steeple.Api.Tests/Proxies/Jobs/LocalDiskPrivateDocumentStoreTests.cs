using Microsoft.Extensions.Options;
using Steeple.Api.Proxies.Jobs;

namespace Steeple.Api.Tests.Proxies.Jobs;

public sealed class LocalDiskPrivateDocumentStoreTests : IDisposable
{
    private readonly string _contentRoot = Directory.CreateTempSubdirectory("steeple-private-documents-").FullName;

    public void Dispose() => Directory.Delete(_contentRoot, recursive: true);

    [Fact]
    public async Task Put_WritesUnderItsOwnRoot_WhichIsNotTheFolderServedAsMedia()
    {
        var store = NewStore();

        await store.PutAsync("resumes/a/b", [1, 2, 3], "application/pdf");

        var jobs = new JobsOptions();
        var written = Path.Combine(_contentRoot, jobs.PrivateDocumentRoot, "resumes", "a", "b");
        Assert.Equal([1, 2, 3], await File.ReadAllBytesAsync(written));
        Assert.NotEqual(new MediaOptions().LocalRoot, jobs.PrivateDocumentRoot);
        Assert.False(Directory.Exists(Path.Combine(_contentRoot, new MediaOptions().LocalRoot)));
    }

    [Fact]
    public async Task OpenRead_ReturnsWhatWasPut_AndNullForAKeyNeverStored()
    {
        var store = NewStore();
        await store.PutAsync("resumes/a/b", [4, 5], "application/pdf");

        await using var stored = await store.OpenReadAsync("resumes/a/b");
        var missing = await store.OpenReadAsync("resumes/a/c");

        var read = new MemoryStream();
        await stored!.CopyToAsync(read);
        Assert.Equal([4, 5], read.ToArray());
        Assert.Null(missing);
    }

    [Fact]
    public async Task Delete_RemovesTheFileAndItsEmptyFolder_AndIgnoresAKeyNeverStored()
    {
        var store = NewStore();
        await store.PutAsync("resumes/a/b", [1], "application/pdf");

        await store.DeleteAsync(["resumes/a/b", "resumes/never/stored"]);

        Assert.Null(await store.OpenReadAsync("resumes/a/b"));
        Assert.False(Directory.Exists(Path.Combine(_contentRoot, new JobsOptions().PrivateDocumentRoot, "resumes", "a")));
    }

    [Theory]
    [InlineData("../outside")]
    [InlineData("resumes/../../outside")]
    [InlineData("/etc/hosts")]
    public async Task KeyThatLeavesTheRoot_IsRefused(string key)
    {
        var store = NewStore();

        await Assert.ThrowsAsync<InvalidOperationException>(() => store.PutAsync(key, [1], "application/pdf"));
        await Assert.ThrowsAsync<InvalidOperationException>(() => store.OpenReadAsync(key));
        await Assert.ThrowsAsync<InvalidOperationException>(() => store.DeleteAsync([key]));
    }

    private LocalDiskPrivateDocumentStore NewStore() =>
        new(Options.Create(new JobsOptions()), new StubHostEnvironment { ContentRootPath = _contentRoot });
}
