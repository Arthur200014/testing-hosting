using System.Security.Cryptography;
using TestingHosting.Platform.Classes;
using Xunit;

namespace TestingHosting.Platform.Tests;

public sealed class PrivateMaterialCopyIsolationTests
{
    private static readonly Guid Workspace = new("91ade23d-e2ea-4bee-816b-e589304e127f");
    private static readonly Guid OtherWorkspace = new("a605bb73-cf13-472d-b060-e441f92a766a");
    private static readonly Guid AssetId = new("755affd5-143c-4388-aa02-a421b5316694");
    private static readonly byte[] Contents = "private synthetic fixture\n"u8.ToArray();
    private const string CandidateCategory = "candidates/v1/";

    [Fact]
    public async Task ForeignWorkspaceIsDeniedBeforeReadingBytesOrContactingTheStore()
    {
        var store = new RecordingStore();
        using var source = new ThrowOnReadStream();
        var result = await new PrivateMaterialCopy(store).CopyAndVerifyAsync(OtherWorkspace, Asset(), source);

        Assert.Equal(PrivateMaterialCopyStatus.ScopeDenied, result.Status);
        Assert.Null(result.ObjectKey);
        Assert.False(result.Created);
        Assert.Equal(0, store.CreateRequests);
        Assert.Equal(0, store.ReadRequests);
    }

    [Theory]
    [InlineData("changed")]
    [InlineData("short")]
    [InlineData("long")]
    [InlineData("unsupported-mime")]
    public async Task InvalidSourceNeverCreatesAnObject(string defect)
    {
        var store = new RecordingStore();
        var asset = Asset();
        var bytes = Contents.ToArray();
        switch (defect)
        {
            case "changed": bytes[0] ^= 0x01; break;
            case "short": bytes = bytes[..^1]; break;
            case "long": bytes = [..bytes, 0x01]; break;
            case "unsupported-mime": asset.ContentType = "text/html"; break;
        }
        using var source = new MemoryStream(bytes, writable: false);
        var result = await new PrivateMaterialCopy(store).CopyAndVerifyAsync(Workspace, asset, source);

        Assert.Equal(PrivateMaterialCopyStatus.SourceRejected, result.Status);
        Assert.Null(result.ObjectKey);
        Assert.False(result.Created);
        Assert.Equal(0, store.CreateRequests);
        Assert.Equal(0, store.ReadRequests);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CorruptDestinationCannotBeReturnedAsVerifiedWhetherNewOrAlreadyPresent(bool created)
    {
        var corrupt = Contents.ToArray();
        corrupt[^1] ^= 0x01;
        var store = new RecordingStore { Creates = created, ReadBytes = corrupt };
        var asset = Asset();
        using var source = new MemoryStream(Contents, writable: false);
        var result = await new PrivateMaterialCopy(store).CopyAndVerifyAsync(Workspace, asset, source);

        Assert.Equal(PrivateMaterialCopyStatus.DestinationRejected, result.Status);
        Assert.Null(result.ObjectKey);
        Assert.False(result.Created);
        Assert.Equal(1, store.CreateRequests);
        Assert.Equal(1, store.ReadRequests);
        Assert.Equal(Contents, store.OfferedBytes);
        Assert.Equal(ExpectedKey(asset), store.CreateKey);
        Assert.Equal(store.CreateKey, store.ReadKey);
    }

    [Fact]
    public async Task MissingReadBackDoesNotFallBackToTheSource()
    {
        var store = new RecordingStore { ReadException = new FileNotFoundException() };
        var asset = Asset();
        using var source = new MemoryStream(Contents, writable: false);

        await Assert.ThrowsAsync<FileNotFoundException>(() =>
            new PrivateMaterialCopy(store).CopyAndVerifyAsync(Workspace, asset, source));

        Assert.Equal(1, store.CreateRequests);
        Assert.Equal(1, store.ReadRequests);
        Assert.Equal(ExpectedKey(asset), store.ReadKey);
    }

    private static TeacherFileAsset Asset() => new()
    {
        WorkspaceId = Workspace,
        Id = AssetId,
        RequestId = Guid.NewGuid(),
        FileName = "synthetic-private-name.txt",
        ContentType = "text/plain",
        Sha256 = Convert.ToHexString(SHA256.HashData(Contents)),
        SizeBytes = Contents.LongLength,
    };

    private static string ExpectedKey(TeacherFileAsset asset) =>
        $"{CandidateCategory}{asset.WorkspaceId:N}/{asset.Id:N}/{asset.Sha256.ToLowerInvariant()}";

    private sealed class RecordingStore : IPrivateMaterialObjectStore
    {
        internal bool Creates { get; init; } = true;
        internal byte[] ReadBytes { get; init; } = Contents;
        internal Exception? ReadException { get; init; }
        internal int CreateRequests { get; private set; }
        internal int ReadRequests { get; private set; }
        internal string? CreateKey { get; private set; }
        internal string? ReadKey { get; private set; }
        internal byte[]? OfferedBytes { get; private set; }

        public async Task<bool> CreateIfAbsentAsync(string key, Stream content, long length, CancellationToken ct)
        {
            CreateRequests++;
            CreateKey = key;
            using var capture = new MemoryStream();
            await content.CopyToAsync(capture, ct);
            OfferedBytes = capture.ToArray();
            Assert.Equal(length, OfferedBytes.LongLength);
            return Creates;
        }

        public async Task<TResult> ReadAsync<TResult>(string key,
            Func<Stream, CancellationToken, Task<TResult>> read, CancellationToken ct)
        {
            ReadRequests++;
            ReadKey = key;
            if (ReadException is not null) throw ReadException;
            using var source = new MemoryStream(ReadBytes, writable: false);
            return await read(source, ct);
        }
    }

    private sealed class ThrowOnReadStream : MemoryStream
    {
        public override int Read(byte[] buffer, int offset, int count) =>
            throw new InvalidOperationException("Unauthorized source was read");

        public override int Read(Span<byte> buffer) =>
            throw new InvalidOperationException("Unauthorized source was read");

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("Unauthorized source was read");

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("Unauthorized source was read");
    }
}
