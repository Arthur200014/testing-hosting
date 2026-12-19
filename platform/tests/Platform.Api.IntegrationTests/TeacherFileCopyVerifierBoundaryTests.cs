using System.Security.Cryptography;
using TestingHosting.Platform.Classes;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class TeacherFileCopyVerifierBoundaryTests
{
    private static readonly TimeSpan TestTimeout = TimeSpan.FromSeconds(5);
    private const int DeclaredSize = 131_101;
    private const int MaxReadBuffer = 64 * 1024;

    [Fact]
    public async Task FragmentedNonSeekableStreamCanContainAnExactCopy()
    {
        var bytes = Payload(35_011);
        await using var candidate = new BoundedSyntheticStream(bytes, bytes.Length, chunkLimit: 17);
        var verifier = await TeacherFileCopyVerifier.VerifyAsync(Metadata(bytes), candidate);
        Assert.Equal(TeacherFileCopyVerification.Verified, verifier);
        Assert.Equal(bytes.Length, candidate.BytesRead);
        Assert.Equal(1, candidate.EofReads);
        Assert.True(candidate.ReadCalls > 100);
        Assert.InRange(candidate.LargestRequest, 1, MaxReadBuffer);
        Assert.False(candidate.Closed);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(1)]
    [InlineData(2_000_000)]
    public async Task TruncationAndOverflowReadNoMoreThanTheMinimumSizeProbe(int actualDelta)
    {
        var bytes = Payload(DeclaredSize);
        // A virtual suffix lets us supply an oversized object without allocating its complete body.
        await using var candidate = new BoundedSyntheticStream(bytes, DeclaredSize + actualDelta, chunkLimit: 8_381);
        var verifier = await TeacherFileCopyVerifier.VerifyAsync(Metadata(bytes), candidate);
        Assert.Equal(TeacherFileCopyVerification.SizeMismatch, verifier);
        Assert.Equal(actualDelta < 0 ? DeclaredSize - 1 : DeclaredSize + 1, candidate.BytesRead);
        Assert.Equal(actualDelta < 0 ? 1 : 0, candidate.EofReads);
        Assert.InRange(candidate.LargestRequest, 1, MaxReadBuffer);
        Assert.False(candidate.Closed);
    }

    [Fact]
    public async Task ChangedByteWithUnchangedLengthFailsDigestVerification()
    {
        var bytes = Payload(43_051);
        var modified = (byte[])bytes.Clone();
        modified[^1] ^= 0x80;
        await using var candidate = new BoundedSyntheticStream(modified, modified.Length, chunkLimit: 257);
        Assert.Equal(TeacherFileCopyVerification.Sha256Mismatch,
            await TeacherFileCopyVerifier.VerifyAsync(Metadata(bytes), candidate));
        Assert.Equal(bytes.Length, candidate.BytesRead);
        Assert.Equal(1, candidate.EofReads);
        Assert.False(candidate.Closed);
    }

    [Fact]
    public async Task AlreadyCancelledCheckDoesNotTouchCandidate()
    {
        var bytes = Payload(333);
        await using var candidate = new BoundedSyntheticStream(bytes, bytes.Length, chunkLimit: 7);
        using var stop = new CancellationTokenSource();
        stop.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            TeacherFileCopyVerifier.VerifyAsync(Metadata(bytes), candidate, stop.Token));
        Assert.Equal(0, candidate.ReadCalls);
        Assert.False(candidate.Closed);
    }

    [Fact]
    public async Task CancellationWhileWaitingForMoreBytesPropagatesWithoutClosingCandidate()
    {
        var bytes = Payload(333);
        await using var candidate = new BoundedSyntheticStream(bytes, bytes.Length, chunkLimit: 7, stallAfter: 7);
        using var stop = new CancellationTokenSource();
        var verifying = TeacherFileCopyVerifier.VerifyAsync(Metadata(bytes), candidate, stop.Token);
        try
        {
            await candidate.Waiting.Task.WaitAsync(TestTimeout);
            Assert.Equal(7, candidate.BytesRead);
            stop.Cancel();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => verifying.WaitAsync(TestTimeout));
            Assert.Equal(7, candidate.BytesRead);
            Assert.Equal(0, candidate.EofReads);
            Assert.False(candidate.Closed);
        }
        finally
        {
            stop.Cancel();
        }
    }

    [Fact]
    public async Task CancellationObservedAtEofDoesNotPublishVerifiedVerdict()
    {
        var bytes = Payload(211);
        using var stop = new CancellationTokenSource();
        await using var candidate = new BoundedSyntheticStream(bytes, bytes.Length, chunkLimit: 19, atEof: stop.Cancel);
        // A non-cooperative transport can complete its read normally even though the caller just cancelled.
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            TeacherFileCopyVerifier.VerifyAsync(Metadata(bytes), candidate, stop.Token));
        Assert.Equal(bytes.Length, candidate.BytesRead);
        Assert.Equal(1, candidate.EofReads);
        Assert.False(candidate.Closed);
    }

    private static byte[] Payload(int size) =>
        Enumerable.Range(0, size).Select(i => (byte)((i * 13 + 19) & 255)).ToArray();

    private static TeacherFileAsset Metadata(byte[] bytes) => new()
    {
        Id = Guid.NewGuid(),
        WorkspaceId = Guid.NewGuid(),
        RequestId = Guid.NewGuid(),
        FileName = "synthetic.txt",
        ContentType = "text/plain",
        Sha256 = Convert.ToHexString(SHA256.HashData(bytes)),
        SizeBytes = bytes.Length
    };

    private sealed class BoundedSyntheticStream(byte[] prefix, int physicalSize, int chunkLimit,
        int? stallAfter = null, Action? atEof = null) : Stream
    {
        public int BytesRead { get; private set; }
        public int EofReads { get; private set; }
        public int ReadCalls { get; private set; }
        public int LargestRequest { get; private set; }
        public bool Closed { get; private set; }
        public TaskCompletionSource Waiting { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public override bool CanRead => !Closed;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException("Body length is not available before streaming.");
        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override int Read(byte[] buffer, int offset, int count) =>
            throw new NotSupportedException("Verify must use cancellable async reads.");

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken ct) =>
            ReadAsync(buffer.AsMemory(offset, count), ct).AsTask();

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default)
        {
            ReadCalls++;
            LargestRequest = Math.Max(LargestRequest, buffer.Length);
            ct.ThrowIfCancellationRequested();
            Assert.InRange(buffer.Length, 1, MaxReadBuffer);
            if (stallAfter == BytesRead)
            {
                Waiting.TrySetResult();
                await Task.Delay(Timeout.InfiniteTimeSpan, ct);
            }
            if (BytesRead == physicalSize)
            {
                EofReads++;
                atEof?.Invoke();
                return 0;
            }
            return Fill(buffer);
        }

        private int Fill(Memory<byte> buffer)
        {
            var take = Math.Min(Math.Min(buffer.Length, chunkLimit), physicalSize - BytesRead);
            var expectedBytes = Math.Min(take, Math.Max(0, prefix.Length - BytesRead));
            if (expectedBytes > 0) prefix.AsSpan(BytesRead, expectedBytes).CopyTo(buffer.Span);
            if (expectedBytes < take) buffer.Span.Slice(expectedBytes, take - expectedBytes).Fill(42);
            BytesRead += take;
            return take;
        }

        protected override void Dispose(bool disposing)
        {
            Closed = true;
            base.Dispose(disposing);
        }

        public override void Flush() => throw new NotSupportedException();
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
