using System.Net;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa11HomeworkAttachmentStoreTests
{
    private const string Bucket="synthetic-private-bucket";
    private const string IntentHeader="x-amz-meta-tas-upload-intent";
    private static byte[] Pdf() => "%PDF-1.4\n% synthetic format fixture\n%%EOF\n"u8.ToArray();
    private static HomeworkAttachmentObject Reference(Guid workspace, byte[] bytes) => new(workspace,
        Guid.NewGuid(),Guid.NewGuid(),"work.pdf","application/pdf",bytes.Length,HomeworkAttachmentBinary.Digest(bytes));

    [Fact]
    public async Task ImmutableWriteReadBackAndExactRetryUseSeparateExistingClients()
    {
        var w=Guid.NewGuid();var bytes=Pdf();var reference=Reference(w,bytes);
        var backend=new Wire();var writer=new Client(backend,true);var reader=new Client(backend,false);
        using var store=new Sa09PrimaryMaterialStore(writer,reader,w,Bucket,true,true);
        var attachments=store.HomeworkAttachments();
        Assert.True(attachments.WritesTo(w));
        Assert.False(attachments.WritesTo(Guid.NewGuid()));
        Assert.Equal(HomeworkAttachmentWrite.Verified,await attachments.PutVerifiedAsync(reference,bytes,default));
        Assert.Equal($"primary/v1/{w:N}/homework/{reference.AssignmentId:N}/{reference.Id:N}",backend.LastKey);
        Assert.NotEqual(Sa09PrimaryMaterialStore.ObjectKey(w,reference.Id),backend.LastKey);
        Assert.Equal(1,backend.Creates);
        Assert.Equal(1,backend.Gets);
        Assert.Equal(bytes,await attachments.ReadVerifiedAsync(reference,default));
        Assert.Equal(HomeworkAttachmentWrite.Verified,await attachments.PutVerifiedAsync(reference,bytes,default));
        Assert.Equal(1,backend.Creates);
        Assert.Equal(2,backend.Puts);
        Assert.Equal(HomeworkAttachmentWrite.Conflict,await attachments.PutVerifiedAsync(reference with
            {FileName="other.pdf"},bytes,default));
        var changed=bytes.ToArray();changed[15]^=1;
        Assert.Equal(HomeworkAttachmentWrite.Conflict,await attachments.PutVerifiedAsync(reference with
            {Sha256=HomeworkAttachmentBinary.Digest(changed)},changed,default));
        Assert.Equal(bytes,await attachments.ReadVerifiedAsync(reference,default));
        Assert.Equal(1,backend.Creates);
        Assert.Equal(0,writer.Gets);
        Assert.Equal(0,reader.Puts);
    }

    [Fact]
    public async Task NoProviderIoForUnboundInvalidOrOversizedInputsAndReadOnlyWriterPause()
    {
        var w=Guid.NewGuid();var bytes=Pdf();var reference=Reference(w,bytes);
        var backend=new Wire();var writer=new Client(backend,true);var reader=new Client(backend,false);
        using var store=new Sa09PrimaryMaterialStore(writer,reader,w,Bucket,true,true);
        var attachments=store.HomeworkAttachments();
        foreach(var invalid in new[]{reference with {WorkspaceId=Guid.NewGuid()},reference with {Id=Guid.Empty},
            reference with {AssignmentId=Guid.Empty},reference with {SizeBytes=HomeworkAttachmentBinary.MaxBytes+1},
            reference with {FileName="../work.pdf"},reference with {ContentType="application/javascript"},
            reference with {Sha256="0"}})
        {
            Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(invalid,bytes,default));
            Assert.Null(await attachments.ReadVerifiedAsync(invalid,default));
        }
        Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(reference with
            {Sha256=new string('0',64)},bytes,default));
        var wrong="<script>mock</script>"u8.ToArray();
        Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(reference with
            {SizeBytes=wrong.Length,Sha256=HomeworkAttachmentBinary.Digest(wrong)},wrong,default));
        Assert.Equal(0,backend.Puts);Assert.Equal(0,backend.Gets);
        using(var cancelled=new CancellationTokenSource())
        {
            cancelled.Cancel();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(()=>attachments.PutVerifiedAsync(reference,bytes,cancelled.Token));
            await Assert.ThrowsAnyAsync<OperationCanceledException>(()=>attachments.ReadVerifiedAsync(reference,cancelled.Token));
        }
        Assert.Equal(0,backend.Puts);Assert.Equal(0,backend.Gets);
        Assert.Equal(HomeworkAttachmentWrite.Verified,await attachments.PutVerifiedAsync(reference,bytes,default));
        using var paused=new Sa09PrimaryMaterialStore(null,new Client(backend,false),w,Bucket,false);
        var readOnly=paused.HomeworkAttachments();
        Assert.False(readOnly.WritesTo(w));
        Assert.Equal(HomeworkAttachmentWrite.Unavailable,await readOnly.PutVerifiedAsync(reference,bytes,default));
        Assert.Equal(bytes,await readOnly.ReadVerifiedAsync(reference,default));
        Assert.Equal(1,backend.Puts);
    }

    [Fact]
    public async Task PngJpegMimeAndImageDimensionAdmissionStayBounded()
    {
        var w=Guid.NewGuid();var backend=new Wire();
        using var store=new Sa09PrimaryMaterialStore(new Client(backend,true),new Client(backend,false),w,Bucket,true,true);
        var attachments=store.HomeworkAttachments();
        var png=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4//8/AAX+Av4zEpUUAAAAAElFTkSuQmCC");
        var jpeg=Convert.FromBase64String("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL+AD//Z");
        var images=new[]{(png,"photo.png","image/png"),(jpeg,"photo.jpeg","image/jpeg")};
        foreach(var (data,name,mime) in images)
        {
            var reference=Reference(w,data) with {FileName=name,ContentType=mime};
            Assert.Equal(HomeworkAttachmentWrite.Verified,await attachments.PutVerifiedAsync(reference,data,default));
            Assert.Equal(data,await attachments.ReadVerifiedAsync(reference,default));
        }
        var huge=png.ToArray();System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(huge.AsSpan(16,4),int.MaxValue);
        Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(Reference(w,huge) with
            {FileName="huge.png",ContentType="image/png"},huge,default));
        Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(Reference(w,jpeg) with
            {FileName="wrong.png",ContentType="image/png"},jpeg,default));
        Assert.Equal(2,backend.Puts);
    }

    [Fact]
    public async Task UncertainWriteAndTamperedObjectNeverPublishAFalseReceipt()
    {
        var w=Guid.NewGuid();var bytes=Pdf();var reference=Reference(w,bytes);
        var backend=new Wire {LoseNextCreateResponse=true};
        using var store=new Sa09PrimaryMaterialStore(new Client(backend,true),new Client(backend,false),w,Bucket,true,true);
        var attachments=store.HomeworkAttachments();
        Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(reference,bytes,default));
        Assert.Equal(1,backend.Creates);
        Assert.Equal(0,backend.Gets);
        Assert.Equal(HomeworkAttachmentWrite.Verified,await attachments.PutVerifiedAsync(reference,bytes,default));
        Assert.Equal(1,backend.Creates);
        var actual=backend.Objects[reference.ObjectKey];
        backend.Objects[reference.ObjectKey]=actual with {Intent="broken"};
        Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(reference,bytes,default));
        Assert.Null(await attachments.ReadVerifiedAsync(reference,default));
        backend.Objects[reference.ObjectKey]=actual with {Intent=new string('0',64)};
        Assert.Equal(HomeworkAttachmentWrite.Conflict,await attachments.PutVerifiedAsync(reference,bytes,default));
        Assert.Null(await attachments.ReadVerifiedAsync(reference,default));
        var corrupted=bytes.ToArray();corrupted[15]^=1;
        foreach(var altered in new[]{corrupted,bytes[..^1],bytes.Concat(new byte[]{1,2,3}).ToArray()})
        {
            backend.Objects[reference.ObjectKey]=actual with {Bytes=altered};
            Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(reference,bytes,default));
            Assert.Null(await attachments.ReadVerifiedAsync(reference,default));
        }
        backend.Objects[reference.ObjectKey]=actual;
        backend.DenyReads=true;
        Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(reference,bytes,default));
        Assert.Null(await attachments.ReadVerifiedAsync(reference,default));
        backend.DenyReads=false;
        Assert.Equal(bytes,await attachments.ReadVerifiedAsync(reference,default));
        Assert.Equal(1,backend.Creates);
    }

    [Fact]
    public async Task TeacherAndHomeworkViewsShareBoundedWritePermits()
    {
        var w=Guid.NewGuid();var bytes=Pdf();var reference=Reference(w,bytes);
        var backend=new Wire();var writer=new Client(backend,true);var reader=new Client(backend,false);
        using var store=new Sa09PrimaryMaterialStore(writer,reader,w,Bucket,true,true);
        var attachments=store.HomeworkAttachments();
        var reached=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var resume=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var entered=0;
        backend.BeforePut=async ct=>
        {
            if(Interlocked.Increment(ref entered)==4)reached.TrySetResult();
            await resume.Task.WaitAsync(ct);
        };
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(4));
        var writes=Enumerable.Range(0,4).Select(_=>attachments.PutVerifiedAsync(Reference(w,bytes),bytes,lifetime.Token)).ToArray();
        var material=new TeacherFileAsset {Id=Guid.NewGuid(),WorkspaceId=w,RequestId=Guid.NewGuid(),
            FileName="ordinary.pdf",UploadTitle="fixture",ContentType="application/pdf",Sha256=reference.Sha256,
            SizeBytes=bytes.Length};
        material.PrimaryObjectKey=Sa09PrimaryMaterialStore.ObjectKey(w,material.RequestId);
        try
        {
            await reached.Task.WaitAsync(lifetime.Token);
            Assert.Equal(HomeworkAttachmentWrite.Unavailable,await attachments.PutVerifiedAsync(reference,bytes,default));
            Assert.Equal(PrimaryMaterialWrite.Unavailable,await store.PutVerifiedAsync(material,bytes,default));
        }
        finally {resume.TrySetResult();}
        Assert.All(await Task.WhenAll(writes),x=>Assert.Equal(HomeworkAttachmentWrite.Verified,x));
        backend.BeforePut=null;
        Assert.Equal(PrimaryMaterialWrite.Verified,await store.PutVerifiedAsync(material,bytes,default));
        Assert.Equal(bytes,await store.ReadVerifiedAsync(material,default));
        Assert.Equal(5,backend.Creates);
    }

    [Fact]
    public async Task PracticeUsesBoundPrimaryWorkspacePrefixAndImmutableVerifiedRetry()
    {
        var w=Guid.NewGuid();
        var bytes=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4//8/AAX+Av4zEpUUAAAAAElFTkSuQmCC");
        var hash=Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes));
        var reference=new PracticeAssetRef(w,hash,hash,"image/png",bytes.Length);
        var backend=new Wire {RequiredKeyPrefix=$"primary/v1/{w:N}/"};
        var writer=new Client(backend,true);var reader=new Client(backend,false);
        using var store=new Sa09PrimaryMaterialStore(writer,reader,w,Bucket,true,true);
        var practice=store.PracticeAssets();
        Assert.True(practice.WritesTo(w));
        Assert.False(practice.WritesTo(Guid.NewGuid()));
        var key=$"primary/v1/{w:N}/practice/{hash}";
        Assert.Equal(key,reference.ObjectKey);
        Assert.NotEqual(key,Sa09PrimaryMaterialStore.ObjectKey(w,Guid.NewGuid()));
        var hw=Reference(w,Pdf());
        Assert.NotEqual(key,hw.ObjectKey);
        Assert.Equal($"primary/v1/{w:N}/homework/{hw.AssignmentId:N}/{hw.Id:N}",hw.ObjectKey);
        Assert.Equal(PracticeAssetWrite.Verified,await practice.PutVerifiedAsync(reference,bytes,default));
        Assert.Equal(key,backend.LastKey);
        Assert.Equal(bytes,await practice.ReadVerifiedAsync(reference,default));
        Assert.Equal(PracticeAssetWrite.Verified,await practice.PutVerifiedAsync(reference,bytes,default));
        Assert.Equal(1,backend.Creates);
        Assert.Equal(2,backend.Puts);
        Assert.Equal(3,backend.Gets);
        Assert.Equal(0,writer.Gets);
        Assert.Equal(0,reader.Puts);
        Assert.Equal(PracticeAssetWrite.Unavailable,await practice.PutVerifiedAsync(reference with {WorkspaceId=Guid.NewGuid()},bytes,default));
        Assert.Equal(PracticeAssetWrite.Unavailable,await practice.PutVerifiedAsync(reference with {Id="../escape"},bytes,default));
        Assert.Null(await practice.ReadVerifiedAsync(reference with {WorkspaceId=Guid.NewGuid()},default));
        Assert.Null(await practice.ReadVerifiedAsync(reference with {Id="../escape"},default));
        Assert.Single(backend.Objects);
        Assert.Equal(2,backend.Puts);
        Assert.Equal(3,backend.Gets);
        // A byte- or intent-changing response is never accepted at the same immutable key.
        var stored=backend.Objects[key];
        backend.Objects[key]=stored with {Intent=new string('0',64)};
        Assert.Equal(PracticeAssetWrite.Conflict,await practice.PutVerifiedAsync(reference,bytes,default));
        Assert.Null(await practice.ReadVerifiedAsync(reference,default));
        backend.Objects[key]=stored with {Bytes=bytes.Concat(new byte[]{1}).ToArray()};
        Assert.Null(await practice.ReadVerifiedAsync(reference,default));
        // Existing homework path still uses the same restricted primary workspace prefix.
        var attachments=store.HomeworkAttachments();
        Assert.Equal(HomeworkAttachmentWrite.Verified,await attachments.PutVerifiedAsync(hw,Pdf(),default));
        Assert.Equal(hw.ObjectKey,backend.LastKey);
        Assert.Equal(Pdf(),await attachments.ReadVerifiedAsync(hw,default));
    }

    [Theory]
    [InlineData(true,HttpStatusCode.Forbidden,"AccessDenied",nameof(PracticeAssetWrite.WriteAccessDenied),"WRITE_ACCESS_DENIED")]
    [InlineData(false,HttpStatusCode.Forbidden,"AccessDenied",nameof(PracticeAssetWrite.ReadAccessDenied),"READ_ACCESS_DENIED")]
    [InlineData(true,HttpStatusCode.Forbidden,"SignatureDoesNotMatch",nameof(PracticeAssetWrite.SignatureRejected),"SIGNATURE_REJECTED")]
    [InlineData(false,HttpStatusCode.BadRequest,"AuthorizationHeaderMalformed",nameof(PracticeAssetWrite.SignatureRejected),"SIGNATURE_REJECTED")]
    [InlineData(true,HttpStatusCode.RequestTimeout,"RequestTimeout",nameof(PracticeAssetWrite.Timeout),"TIMEOUT")]
    [InlineData(false,HttpStatusCode.GatewayTimeout,"GatewayTimeout",nameof(PracticeAssetWrite.Timeout),"TIMEOUT")]
    [InlineData(true,HttpStatusCode.InternalServerError,"synthetic-private-provider-value",nameof(PracticeAssetWrite.Other),"OTHER")]
    [InlineData(false,HttpStatusCode.NotFound,"NoSuchKey",nameof(PracticeAssetWrite.Other),"OTHER")]
    public async Task PracticeProviderErrorIsSafelyClassifiedByWriteOrVerifierStage(bool put,HttpStatusCode status,
        string providerCode,string expected,string publicCode)
    {
        var w=Guid.NewGuid();
        var bytes=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4//8/AAX+Av4zEpUUAAAAAElFTkSuQmCC");
        var hash=Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes));
        var reference=new PracticeAssetRef(w,hash,hash,"image/png",bytes.Length);
        var failure=new AmazonS3Exception("synthetic private message, never returned")
            {StatusCode=status,ErrorCode=providerCode};
        var backend=new Wire {PutFailure=put?failure:null,GetFailure=put?null:failure};
        using var store=new Sa09PrimaryMaterialStore(new Client(backend,true),new Client(backend,false),w,Bucket,true,true);
        var result=await store.PracticeAssets().PutVerifiedAsync(reference,bytes,default);
        Assert.Equal(expected,result.ToString());
        Assert.Equal("PRACTICE_IMPORT_PRIVATE_STORE_"+publicCode,PracticeImport.PrivateStoreWriteFailure(result));
        Assert.DoesNotContain("synthetic-private",PracticeImport.PrivateStoreWriteFailure(result));
        Assert.Equal(put?0:1,backend.Creates);
        Assert.Equal("PRACTICE_IMPORT_PRIVATE_STORE_WRITE_FAILED",PracticeImport.PrivateStoreWriteFailure(PracticeAssetWrite.Unavailable));
        Assert.Equal("PRACTICE_IMPORT_PRIVATE_STORE_INTEGRITY",PracticeImport.PrivateStoreWriteFailure(PracticeAssetWrite.Conflict));
    }

    [Fact]
    public async Task PracticeVerifiedWriteWithAlteredBytesReportsIntegrityAndNeverSuccess()
    {
        var w=Guid.NewGuid();
        var bytes=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4//8/AAX+Av4zEpUUAAAAAElFTkSuQmCC");
        var hash=Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes));
        var reference=new PracticeAssetRef(w,hash,hash,"image/png",bytes.Length);
        var backend=new Wire {AlterReadBytes=true};
        using var store=new Sa09PrimaryMaterialStore(new Client(backend,true),new Client(backend,false),w,Bucket,true,true);
        var result=await store.PracticeAssets().PutVerifiedAsync(reference,bytes,default);
        Assert.Equal(PracticeAssetWrite.Integrity,result);
        Assert.Equal("PRACTICE_IMPORT_PRIVATE_STORE_INTEGRITY",PracticeImport.PrivateStoreWriteFailure(result));
        Assert.Null(await store.PracticeAssets().ReadVerifiedAsync(reference,default));
        Assert.Equal(1,backend.Creates);
    }

    private sealed record Stored(byte[] Bytes,string Intent);
    private sealed class Wire
    {
        public Dictionary<string,Stored> Objects {get;}=new(StringComparer.Ordinal);
        public int Puts,Gets,Creates;
        public string? LastKey;
        public string? RequiredKeyPrefix;
        public bool LoseNextCreateResponse,DenyReads,AlterReadBytes;
        public AmazonS3Exception? PutFailure,GetFailure;
        public Func<CancellationToken,Task>? BeforePut;
    }
    // Real AWS request/response types, deliberately no transport. Only the exact
    // two allowed SDK operations are overridden; invalid roles fail immediately.
    private sealed class Client(Wire wire,bool write):AmazonS3Client(new BasicAWSCredentials("fixture-key","fixture-secret"),
        new AmazonS3Config {ServiceURL="http://127.0.0.1:1",AuthenticationRegion="us-east-1",ForcePathStyle=true,MaxErrorRetry=0})
    {
        public int Puts,Gets;
        public override async Task<PutObjectResponse> PutObjectAsync(PutObjectRequest request,CancellationToken cancellationToken=default)
        {
            Assert.True(write);Assert.Equal(Bucket,request.BucketName);Assert.Equal("*",request.IfNoneMatch);
            Assert.Equal("application/octet-stream",request.ContentType);Assert.False(request.AutoCloseStream);
            Assert.False(request.UseChunkEncoding);Assert.False(request.DisablePayloadSigning);
            var intent=request.Metadata[IntentHeader]??throw new InvalidOperationException("Fixture missing intent");
            var key=request.Key??throw new InvalidOperationException("Fixture missing key");
            if(wire.RequiredKeyPrefix is { } prefix&&!key.StartsWith(prefix,StringComparison.Ordinal))
                throw new AmazonS3Exception("fixture denied outside scoped storage"){StatusCode=HttpStatusCode.Forbidden,ErrorCode="AccessDenied"};
            Assert.Matches("^[0-9A-F]{64}$",intent);
            if(wire.PutFailure is { } failure)throw failure;
            if(wire.BeforePut is { } before)await before(cancellationToken);
            using var contents=new MemoryStream();await request.InputStream.CopyToAsync(contents,cancellationToken);
            lock(wire)
            {
                Puts++;wire.Puts++;wire.LastKey=key;
                if(wire.Objects.ContainsKey(key))throw new AmazonS3Exception("fixture conditional conflict")
                    {StatusCode=HttpStatusCode.PreconditionFailed,ErrorCode="PreconditionFailed"};
                wire.Objects.Add(key,new(contents.ToArray(),intent));wire.Creates++;
                if(wire.LoseNextCreateResponse){wire.LoseNextCreateResponse=false;throw new IOException("fixture lost ACK");}
                return new PutObjectResponse{HttpStatusCode=HttpStatusCode.OK};
            }
        }
        public override Task<GetObjectResponse> GetObjectAsync(GetObjectRequest request,CancellationToken cancellationToken=default)
        {
            Assert.False(write);Assert.Equal(Bucket,request.BucketName);cancellationToken.ThrowIfCancellationRequested();
            var key=request.Key??throw new InvalidOperationException("Fixture missing key");
            if(wire.RequiredKeyPrefix is { } prefix&&!key.StartsWith(prefix,StringComparison.Ordinal))
                throw new AmazonS3Exception("fixture denied outside scoped storage"){StatusCode=HttpStatusCode.Forbidden,ErrorCode="AccessDenied"};
            lock(wire)
            {
                Gets++;wire.Gets++;
                if(wire.GetFailure is { } failure)throw failure;
                if(wire.DenyReads)throw new AmazonS3Exception("fixture denied"){StatusCode=HttpStatusCode.Forbidden};
                if(!wire.Objects.TryGetValue(key,out var value))
                    throw new AmazonS3Exception("fixture missing"){StatusCode=HttpStatusCode.NotFound};
                var result=new GetObjectResponse{HttpStatusCode=HttpStatusCode.OK,ResponseStream=new MemoryStream(wire.AlterReadBytes?value.Bytes.Concat(new byte[]{1}).ToArray():value.Bytes,writable:false)};
                result.Metadata[IntentHeader]=value.Intent;return Task.FromResult(result);
            }
        }
    }
}
