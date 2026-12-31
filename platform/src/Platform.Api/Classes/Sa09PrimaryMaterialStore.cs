using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Classes;

public enum PrimaryMaterialWrite { Verified, Conflict, Unavailable }

public interface IPrimaryTeacherMaterialStore
{
    bool WritesTo(Guid workspace);
    Task<PrimaryMaterialWrite> PutVerifiedAsync(TeacherFileAsset asset, byte[] bytes, CancellationToken ct);
    Task<byte[]?> ReadVerifiedAsync(TeacherFileAsset asset, CancellationToken ct);
}

internal sealed class PrimaryMaterialUnavailableException : Exception { }

// This SDK adapter selects one operator-configured private target; content,
// names, access tokens and job metadata cannot pick a bucket, region or host.
internal sealed class Sa09PrimaryMaterialStore(IAmazonS3? writer, IAmazonS3 reader, Guid workspaceId,
    string bucket, bool writesEnabled, bool fixedLengthSignedPut = false) : IPrimaryTeacherMaterialStore, IDisposable
{
    private const string PrimarySite = "https://arthur200014-testing-hosting-8c4e.twc1.net";
    private const string ObjectOrigin = "https://s3.twcstorage.ru";
    private const string Bucket = "tas-materials-arthur-265727";
    private const string Region = "ru-1";
    private const string IntentHeader = "x-amz-meta-tas-upload-intent";
    private readonly SemaphoreSlim writes = new(4,4);
    private readonly SemaphoreSlim reads = new(4,4);

    internal static string ObjectKey(Guid workspace, Guid request) => $"primary/v1/{workspace:N}/{request:N}";

    internal static void Register(WebApplicationBuilder builder)
    {
        if (!builder.Environment.IsProduction() ||
            builder.Configuration["BoardPrototype:HostedOrigin"] != PrimarySite ||
            !string.IsNullOrEmpty(builder.Configuration["StagingPilotGate:Origin"]) ||
            builder.Configuration["Sa09PrimaryMaterial:Enabled"] != "true")
            return;

        var binding = builder.Configuration.GetSection("Sa09MaterialProducer");
        var read = builder.Configuration.GetSection("Sa09MaterialReader");
        var primary = builder.Configuration.GetSection("Sa09PrimaryMaterial");
        if (!Guid.TryParseExact(binding["WorkspaceId"], "D", out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParseExact(binding["DeploymentId"], "D", out var deployment) || deployment == Guid.Empty ||
            binding["ObjectEndpoint"] != ObjectOrigin || binding["Bucket"] != Bucket || binding["Region"] != Region ||
            !Valid(read["AccessKey"], 3) || !Valid(read["SecretKey"], 8))
            return;

        // A disabled/invalid writer never silently stores the selected workspace's bytes in PostgreSQL.
        // Leave the read client enabled when pausing new uploads.
        var writable = primary["WritesEnabled"] == "true" &&
            Valid(primary["AccessKey"], 3) && Valid(primary["SecretKey"], 8) &&
            !string.Equals(primary["AccessKey"], read["AccessKey"], StringComparison.Ordinal);
        builder.Services.AddSingleton<IPrimaryTeacherMaterialStore>(_ => new Sa09PrimaryMaterialStore(
            writable ? Client(primary, true) : null, Client(read, false), workspace, Bucket, writable, true));
        // Both views share the same owner, configured clients and concurrency permits.
        // The homework view is not disposable and may not acquire separate credentials.
        builder.Services.AddSingleton<IHomeworkAttachmentStore>(sp => new HomeworkAttachmentAdapter(
            sp.GetRequiredService<IPrimaryTeacherMaterialStore>() as Sa09PrimaryMaterialStore));
        builder.Services.AddSingleton<IPracticeAssetStore>(sp => new PracticeAssetAdapter(
            sp.GetRequiredService<IPrimaryTeacherMaterialStore>() as Sa09PrimaryMaterialStore));
        builder.Services.AddSingleton<IPracticeSourcePdfStore>(sp=>new PracticeSourcePdfAdapter(
            sp.GetRequiredService<IPrimaryTeacherMaterialStore>() as Sa09PrimaryMaterialStore));
    }

    private static AmazonS3Client Client(IConfiguration section, bool put) =>
        new(new BasicAWSCredentials(section["AccessKey"], section["SecretKey"]), new AmazonS3Config
        {
            ServiceURL = ObjectOrigin,
            AuthenticationRegion = Region,
            ForcePathStyle = true,
            Timeout = TimeSpan.FromSeconds(10),
            MaxErrorRetry = 0,
            // Same fixed-length signed body framing already accepted by this Timeweb bucket.
            RequestChecksumCalculation = put ? RequestChecksumCalculation.WHEN_REQUIRED : RequestChecksumCalculation.WHEN_SUPPORTED
        });

    private static bool Valid(string? value, int minimum) =>
        value is { Length: <= 128 } && value.Length >= minimum && value.All(c => c is >= '!' and <= '~');

    public bool WritesTo(Guid workspace) => writesEnabled && writer is not null &&
        workspace == workspaceId && workspace != Guid.Empty;

    private bool IsBound(TeacherFileAsset asset) => asset.WorkspaceId == workspaceId && workspaceId != Guid.Empty &&
        asset.Id != Guid.Empty && asset.RequestId != Guid.Empty && asset.DeletedAt is null &&
        asset.PrimaryObjectKey == ObjectKey(asset.WorkspaceId,asset.RequestId) &&
        asset.SizeBytes is > 0 and <= TeacherFileService.MaxFileBytes &&
        asset.Sha256 is { Length: 64 } digest && digest.All(char.IsAsciiHexDigit) &&
        asset.ContentType is "application/pdf" or "image/png" or "image/jpeg" or "text/plain";

    private static string Intent(TeacherFileAsset asset) => Convert.ToHexString(SHA256.HashData(
        JsonSerializer.SerializeToUtf8Bytes(new [] { asset.FileName, asset.UploadTitle, asset.ContentType, asset.Sha256 })));

    private static bool ProviderFailure(Exception e) =>
        e is AmazonServiceException or AmazonClientException or IOException or HttpRequestException;

    public async Task<PrimaryMaterialWrite> PutVerifiedAsync(TeacherFileAsset asset, byte[] bytes, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!WritesTo(asset.WorkspaceId) || !IsBound(asset) || bytes.LongLength != asset.SizeBytes ||
            !writes.Wait(0)) return PrimaryMaterialWrite.Unavailable;

        using var attempt = CancellationTokenSource.CreateLinkedTokenSource(ct);
        attempt.CancelAfter(TimeSpan.FromSeconds(10));
        try
        {
            var intent = Intent(asset);
            using var content = new MemoryStream(bytes, writable:false);
            var request = new PutObjectRequest
            {
                BucketName = bucket, Key = asset.PrimaryObjectKey, InputStream = content, AutoCloseStream = false,
                ContentType = "application/octet-stream", IfNoneMatch = "*"
            };
            request.Metadata[IntentHeader] = intent;
            if (fixedLengthSignedPut)
            {
                request.UseChunkEncoding = false;
                request.DisablePayloadSigning = false;
            }
            var created = true;
            try
            {
                var response = await writer!.PutObjectAsync(request, attempt.Token);
                if (response.HttpStatusCode != HttpStatusCode.OK)
                    return PrimaryMaterialWrite.Unavailable;
            }
            catch (AmazonS3Exception ex) when (ex.StatusCode == HttpStatusCode.PreconditionFailed &&
                string.Equals(ex.ErrorCode, "PreconditionFailed", StringComparison.Ordinal))
            {
                created = false;
            }

            // Finalization is allowed only after a read through the normal, read-only client.
            // A 412 is not a successful retry until its exact request identity and bytes verify.
            using var check = await reader.GetObjectAsync(new GetObjectRequest
            {
                BucketName = bucket, Key = asset.PrimaryObjectKey
            }, attempt.Token);
            if (check.HttpStatusCode != HttpStatusCode.OK || check.ResponseStream is null)
                return PrimaryMaterialWrite.Unavailable;
            var storedIntent = check.Metadata[IntentHeader];
            if (storedIntent is not { Length: 64 } || !storedIntent.All(char.IsAsciiHexDigit))
                return PrimaryMaterialWrite.Unavailable;
            if (!string.Equals(storedIntent, intent, StringComparison.OrdinalIgnoreCase))
                return created ? PrimaryMaterialWrite.Unavailable : PrimaryMaterialWrite.Conflict;
            var verified = await TeacherFileCopyVerifier.VerifyAsync(asset, check.ResponseStream, attempt.Token);
            attempt.Token.ThrowIfCancellationRequested();
            return verified == TeacherFileCopyVerification.Verified
                ? PrimaryMaterialWrite.Verified : PrimaryMaterialWrite.Unavailable;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return PrimaryMaterialWrite.Unavailable;
        }
        catch (Exception e) when (ProviderFailure(e) && !ct.IsCancellationRequested)
        {
            return PrimaryMaterialWrite.Unavailable;
        }
        finally { writes.Release(); }
    }

    public async Task<byte[]?> ReadVerifiedAsync(TeacherFileAsset asset, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!IsBound(asset) || !reads.Wait(0)) return null;

        using var attempt = CancellationTokenSource.CreateLinkedTokenSource(ct);
        attempt.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            using var response = await reader.GetObjectAsync(new GetObjectRequest
            {
                BucketName = bucket, Key = asset.PrimaryObjectKey
            }, attempt.Token);
            if (response.HttpStatusCode != HttpStatusCode.OK || response.ResponseStream is null)
                return null;
            using var capture = new MemoryStream((int)asset.SizeBytes);
            var verified = await TeacherFileCopyVerifier.VerifyAndCaptureAsync(
                asset, response.ResponseStream, capture, attempt.Token);
            attempt.Token.ThrowIfCancellationRequested();
            return verified == TeacherFileCopyVerification.Verified ? capture.ToArray() : null;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return null; }
        catch (Exception e) when (ProviderFailure(e) && !ct.IsCancellationRequested) { return null; }
        finally { reads.Release(); }
    }

    // Distinct private namespace; callers supply only immutable, server-authorized
    // attachment metadata. This adapter does not grant classroom/file permissions.
    internal IHomeworkAttachmentStore HomeworkAttachments() => new HomeworkAttachmentAdapter(this);

    private sealed class HomeworkAttachmentAdapter(Sa09PrimaryMaterialStore? owner) : IHomeworkAttachmentStore
    {
        public bool WritesTo(Guid workspace) => owner?.WritesTo(workspace) == true;
        public Task<HomeworkAttachmentWrite> PutVerifiedAsync(HomeworkAttachmentObject reference,
            byte[] bytes, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            return owner?.PutHomeworkVerifiedAsync(reference, bytes, ct) ??
                Task.FromResult(HomeworkAttachmentWrite.Unavailable);
        }
        public Task<byte[]?> ReadVerifiedAsync(HomeworkAttachmentObject reference, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            return owner?.ReadHomeworkVerifiedAsync(reference, ct) ?? Task.FromResult<byte[]?>(null);
        }
    }

    private bool IsBound(HomeworkAttachmentObject reference) =>
        reference.WorkspaceId == workspaceId && workspaceId != Guid.Empty &&
        reference.AssignmentId != Guid.Empty && reference.Id != Guid.Empty &&
        reference.SizeBytes is > 0 and <= HomeworkAttachmentBinary.MaxBytes &&
        HomeworkAttachmentBinary.ValidName(reference.FileName) &&
        HomeworkAttachmentBinary.ValidDigest(reference.Sha256) &&
        (Path.GetExtension(reference.FileName).ToLowerInvariant(), reference.ContentType) is
            (".pdf", "application/pdf") or (".png", "image/png") or
            (".jpg" or ".jpeg", "image/jpeg");

    // Tag and complete typed identity bind even identical bytes to a distinct
    // immutable request. Keep the existing teacher material intent format intact.
    private static string Intent(HomeworkAttachmentObject reference) => Convert.ToHexString(SHA256.HashData(
        JsonSerializer.SerializeToUtf8Bytes(new object[] { "homework-attachment-v1", reference.WorkspaceId,
            reference.AssignmentId, reference.Id, reference.FileName, reference.ContentType,
            reference.SizeBytes, reference.Sha256 })));

    private static bool MatchesIntent(GetObjectResponse response, string intent)
    {
        var stored = response.Metadata[IntentHeader];
        return stored is { Length:64 } && stored.All(char.IsAsciiHexDigit) &&
            string.Equals(stored, intent, StringComparison.OrdinalIgnoreCase);
    }

    private async Task<HomeworkAttachmentWrite> PutHomeworkVerifiedAsync(HomeworkAttachmentObject reference,
        byte[] bytes, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!WritesTo(reference.WorkspaceId) || !IsBound(reference) ||
            !HomeworkAttachmentBinary.Matches(reference, bytes) || !writes.Wait(0))
            return HomeworkAttachmentWrite.Unavailable;

        using var attempt = CancellationTokenSource.CreateLinkedTokenSource(ct);
        attempt.CancelAfter(TimeSpan.FromSeconds(10));
        try
        {
            var intent = Intent(reference);
            using var content = new MemoryStream(bytes, writable:false);
            var request = new PutObjectRequest
            {
                BucketName=bucket, Key=reference.ObjectKey, InputStream=content, AutoCloseStream=false,
                ContentType="application/octet-stream", IfNoneMatch="*"
            };
            request.Metadata[IntentHeader] = intent;
            if (fixedLengthSignedPut)
            {
                request.UseChunkEncoding = false;
                request.DisablePayloadSigning = false;
            }
            var created = true;
            try
            {
                var result = await writer!.PutObjectAsync(request, attempt.Token);
                if (result.HttpStatusCode != HttpStatusCode.OK) return HomeworkAttachmentWrite.Unavailable;
            }
            catch (AmazonS3Exception ex) when (ex.StatusCode == HttpStatusCode.PreconditionFailed &&
                string.Equals(ex.ErrorCode, "PreconditionFailed", StringComparison.Ordinal))
            {
                created = false;
            }

            // An uncertain response is never permission to overwrite. Both a new
            // create and a conditional conflict require independent read-only
            // verification of the full intent + exact bytes before staging.
            using var check = await reader.GetObjectAsync(new GetObjectRequest
            {
                BucketName=bucket, Key=reference.ObjectKey
            }, attempt.Token);
            if (check.HttpStatusCode != HttpStatusCode.OK || check.ResponseStream is null)
                return HomeworkAttachmentWrite.Unavailable;
            var storedIntent = check.Metadata[IntentHeader];
            if (storedIntent is not { Length:64 } || !storedIntent.All(char.IsAsciiHexDigit))
                return HomeworkAttachmentWrite.Unavailable;
            if (!string.Equals(storedIntent, intent, StringComparison.OrdinalIgnoreCase))
                return created ? HomeworkAttachmentWrite.Unavailable : HomeworkAttachmentWrite.Conflict;
            var verified = await TeacherFileCopyVerifier.VerifyBytesAsync(reference.SizeBytes, reference.Sha256,
                check.ResponseStream, capture:null, attempt.Token);
            attempt.Token.ThrowIfCancellationRequested();
            return verified == TeacherFileCopyVerification.Verified
                ? HomeworkAttachmentWrite.Verified : HomeworkAttachmentWrite.Unavailable;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        { return HomeworkAttachmentWrite.Unavailable; }
        catch (Exception e) when (ProviderFailure(e) && !ct.IsCancellationRequested)
        { return HomeworkAttachmentWrite.Unavailable; }
        finally { writes.Release(); }
    }

    private async Task<byte[]?> ReadHomeworkVerifiedAsync(HomeworkAttachmentObject reference, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!IsBound(reference) || !reads.Wait(0)) return null;
        using var attempt = CancellationTokenSource.CreateLinkedTokenSource(ct);
        attempt.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            using var response = await reader.GetObjectAsync(new GetObjectRequest
            {
                BucketName=bucket, Key=reference.ObjectKey
            }, attempt.Token);
            if (response.HttpStatusCode != HttpStatusCode.OK || response.ResponseStream is null ||
                !MatchesIntent(response, Intent(reference))) return null;
            // Exactly one bounded destination allocation; the verifier rejects
            // even one surplus byte without draining a malicious remote object.
            var bytes = new byte[reference.SizeBytes];
            using var capture = new MemoryStream(bytes, writable:true);
            var verified = await TeacherFileCopyVerifier.VerifyBytesAsync(reference.SizeBytes, reference.Sha256,
                response.ResponseStream, capture, attempt.Token);
            attempt.Token.ThrowIfCancellationRequested();
            return verified == TeacherFileCopyVerification.Verified && HomeworkAttachmentBinary.Matches(reference, bytes)
                ? bytes : null;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return null; }
        catch (Exception e) when (ProviderFailure(e) && !ct.IsCancellationRequested) { return null; }
        finally { reads.Release(); }
    }

    // Catalog assets share the configured private bucket and bounded permits,
    // but their content-addressed keys and authorization are separate from class library files.
    internal IPracticeAssetStore PracticeAssets() => new PracticeAssetAdapter(this);

    // Private source originals reuse the existing configured clients, bucket,
    // workspace binding and bounded permits. No source download/public route.
    private sealed class PracticeSourcePdfAdapter(Sa09PrimaryMaterialStore? owner):IPracticeSourcePdfStore
    {
        public bool WritesTo(Guid workspace)=>owner?.WritesTo(workspace)==true;
        public Task<PracticeAssetWrite> PutVerifiedAsync(PracticeSourcePdfRef reference,Stream bytes,CancellationToken ct)=>owner?.PutSourcePdfAsync(reference,bytes,ct)??Task.FromResult(PracticeAssetWrite.Unavailable);
        public Task<bool> ReadVerifiedAsync(PracticeSourcePdfRef reference,CancellationToken ct)=>owner?.ReadSourcePdfAsync(reference,ct)??Task.FromResult(false);
    }
    private bool BoundSource(PracticeSourcePdfRef reference)=>reference.WorkspaceId==workspaceId&&reference.IsValid;
    private static string SourceIntent(PracticeSourcePdfRef r)=>Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new object[]{"practice-source-pdf-v1",r.WorkspaceId,r.Sha256,r.SizeBytes})));
    private async Task<bool> ReadSourcePdfAsync(PracticeSourcePdfRef r,CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();if(!BoundSource(r)||!reads.Wait(0))return false;
        using var attempt=CancellationTokenSource.CreateLinkedTokenSource(ct);attempt.CancelAfter(TimeSpan.FromSeconds(30));
        try{using var check=await reader.GetObjectAsync(new GetObjectRequest{BucketName=bucket,Key=r.ObjectKey},attempt.Token);
            return check.HttpStatusCode==HttpStatusCode.OK&&check.ResponseStream is not null&&MatchesIntent(check,SourceIntent(r))&&await TeacherFileCopyVerifier.VerifySourcePdfBytesAsync(r.SizeBytes,r.Sha256,check.ResponseStream,attempt.Token)==TeacherFileCopyVerification.Verified;
        }catch(Exception e)when((ProviderFailure(e)||e is OperationCanceledException)&&!ct.IsCancellationRequested){return false;}finally{reads.Release();}
    }
    private async Task<PracticeAssetWrite> PutSourcePdfAsync(PracticeSourcePdfRef r,Stream bytes,CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();if(!WritesTo(r.WorkspaceId)||!BoundSource(r)||!bytes.CanSeek||!bytes.CanRead||bytes.Length!=r.SizeBytes||!writes.Wait(0))return PracticeAssetWrite.Unavailable;
        using var attempt=CancellationTokenSource.CreateLinkedTokenSource(ct);attempt.CancelAfter(TimeSpan.FromSeconds(60));var verifyingRead=false;
        try{bytes.Position=0;if(await TeacherFileCopyVerifier.VerifySourcePdfBytesAsync(r.SizeBytes,r.Sha256,bytes,attempt.Token)!=TeacherFileCopyVerification.Verified)return PracticeAssetWrite.Integrity;bytes.Position=0;
            var intent=SourceIntent(r);var request=new PutObjectRequest{BucketName=bucket,Key=r.ObjectKey,InputStream=bytes,AutoCloseStream=false,ContentType="application/octet-stream",IfNoneMatch="*"};request.Metadata[IntentHeader]=intent;if(fixedLengthSignedPut){request.UseChunkEncoding=false;request.DisablePayloadSigning=false;}
            var created=true;try{var response=await writer!.PutObjectAsync(request,attempt.Token);if(response.HttpStatusCode!=HttpStatusCode.OK)return PracticeProviderOutcome(response.HttpStatusCode,null,verifyingRead);}catch(AmazonS3Exception e)when(e.StatusCode==HttpStatusCode.PreconditionFailed&&e.ErrorCode=="PreconditionFailed"){created=false;}
            verifyingRead=true;using var check=await reader.GetObjectAsync(new GetObjectRequest{BucketName=bucket,Key=r.ObjectKey},attempt.Token);if(check.HttpStatusCode!=HttpStatusCode.OK)return PracticeProviderOutcome(check.HttpStatusCode,null,true);if(check.ResponseStream is null||!MatchesIntent(check,intent))return created?PracticeAssetWrite.Integrity:PracticeAssetWrite.Conflict;
            return await TeacherFileCopyVerifier.VerifySourcePdfBytesAsync(r.SizeBytes,r.Sha256,check.ResponseStream,attempt.Token)==TeacherFileCopyVerification.Verified?PracticeAssetWrite.Verified:PracticeAssetWrite.Integrity;
        }catch(OperationCanceledException)when(!ct.IsCancellationRequested){return PracticeAssetWrite.Timeout;}catch(AmazonServiceException e)when(!ct.IsCancellationRequested){return PracticeProviderOutcome(e.StatusCode,e.ErrorCode,verifyingRead);}catch(Exception e)when(ProviderFailure(e)&&!ct.IsCancellationRequested){return PracticeAssetWrite.Other;}finally{writes.Release();}
    }

    private sealed class PracticeAssetAdapter(Sa09PrimaryMaterialStore? owner):IPracticeAssetStore
    {
        public bool WritesTo(Guid workspace)=>owner?.WritesTo(workspace)==true;
        public Task<PracticeAssetWrite> PutVerifiedAsync(PracticeAssetRef reference,byte[] bytes,CancellationToken ct)=>
            owner?.PutPracticeAsync(reference,bytes,ct)??Task.FromResult(PracticeAssetWrite.Unavailable);
        public Task<byte[]?> ReadVerifiedAsync(PracticeAssetRef reference,CancellationToken ct)=>
            owner?.ReadPracticeAsync(reference,ct)??Task.FromResult<byte[]?>(null);
        public Task<PracticeAssetDelete> DeleteVerifiedAsync(PracticeAssetRef reference,CancellationToken ct)=>
            owner?.DeletePracticeAsync(reference,ct)??Task.FromResult(PracticeAssetDelete.Unavailable);
    }

    private bool IsBound(PracticeAssetRef reference)=>reference.WorkspaceId==workspaceId&&reference.IsValid;
    private static string Intent(PracticeAssetRef reference)=>Convert.ToHexString(SHA256.HashData(
        JsonSerializer.SerializeToUtf8Bytes(new object[]{"practice-asset-v1",reference.WorkspaceId,reference.Id,
            reference.MediaType,reference.SizeBytes,reference.Sha256})));

    private async Task<PracticeAssetWrite> PutPracticeAsync(PracticeAssetRef reference,byte[] bytes,CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if(!WritesTo(reference.WorkspaceId)||!IsBound(reference)||!reference.Matches(bytes)||!writes.Wait(0))
            return PracticeAssetWrite.Unavailable;
        using var attempt=CancellationTokenSource.CreateLinkedTokenSource(ct);
        attempt.CancelAfter(TimeSpan.FromSeconds(10));
        var verifyingRead=false;
        try
        {
            var intent=Intent(reference);
            using var content=new MemoryStream(bytes,writable:false);
            var request=new PutObjectRequest {BucketName=bucket,Key=reference.ObjectKey,InputStream=content,
                AutoCloseStream=false,ContentType="application/octet-stream",IfNoneMatch="*"};
            request.Metadata[IntentHeader]=intent;
            if(fixedLengthSignedPut) {request.UseChunkEncoding=false;request.DisablePayloadSigning=false;}
            var created=true;
            try
            {
                var response=await writer!.PutObjectAsync(request,attempt.Token);
                if(response.HttpStatusCode!=HttpStatusCode.OK)
                    return PracticeProviderOutcome(response.HttpStatusCode,null,verifyingRead);
            }
            catch(AmazonS3Exception e) when(e.StatusCode==HttpStatusCode.PreconditionFailed&&e.ErrorCode=="PreconditionFailed")
            {created=false;}
            verifyingRead=true;
            using var check=await reader.GetObjectAsync(new GetObjectRequest{BucketName=bucket,Key=reference.ObjectKey},attempt.Token);
            if(check.HttpStatusCode!=HttpStatusCode.OK)return PracticeProviderOutcome(check.HttpStatusCode,null,verifyingRead);
            if(check.ResponseStream is null)return PracticeAssetWrite.Integrity;
            if(!MatchesIntent(check,intent))return created?PracticeAssetWrite.Integrity:PracticeAssetWrite.Conflict;
            return await TeacherFileCopyVerifier.VerifyBytesAsync(reference.SizeBytes,reference.Sha256,check.ResponseStream,
                capture:null,attempt.Token)==TeacherFileCopyVerification.Verified?PracticeAssetWrite.Verified:PracticeAssetWrite.Integrity;
        }
        catch(OperationCanceledException)when(!ct.IsCancellationRequested){return PracticeAssetWrite.Timeout;}
        catch(AmazonServiceException e)when(!ct.IsCancellationRequested)
        {return PracticeProviderOutcome(e.StatusCode,e.ErrorCode,verifyingRead);}
        catch(Exception e)when(ProviderFailure(e)&&!ct.IsCancellationRequested){return PracticeAssetWrite.Other;}
        finally{writes.Release();}
    }
    // Provider messages, paths, request IDs, credential names and raw error codes
    // are never emitted. Classify just known codes and HTTP status, separating a
    // denied creation request from denial by the independent read-only verifier.
    private static PracticeAssetWrite PracticeProviderOutcome(HttpStatusCode status,string? code,bool verifyingRead)
    {
        if(code is "SignatureDoesNotMatch" or "InvalidSignatureException" or "AuthorizationHeaderMalformed")
            return PracticeAssetWrite.SignatureRejected;
        if(status is HttpStatusCode.RequestTimeout or HttpStatusCode.GatewayTimeout||
            code is "RequestTimeout" or "RequestTimeoutException")
            return PracticeAssetWrite.Timeout;
        if(status is HttpStatusCode.Forbidden or HttpStatusCode.Unauthorized||code is "AccessDenied" or "InvalidAccessKeyId")
            return verifyingRead?PracticeAssetWrite.ReadAccessDenied:PracticeAssetWrite.WriteAccessDenied;
        return PracticeAssetWrite.Other;
    }
    // Never use the generic read method's null as proof of absence.
    private static bool PracticeMissing(AmazonS3Exception e)=>e.StatusCode==HttpStatusCode.NotFound&&
        e.ErrorCode is "NoSuchKey" or "NotFound";

    private async Task<PracticeAssetDelete> DeletePracticeAsync(PracticeAssetRef reference,CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if(!WritesTo(reference.WorkspaceId)||!IsBound(reference)||!writes.Wait(0))return PracticeAssetDelete.Unavailable;
        using var attempt=CancellationTokenSource.CreateLinkedTokenSource(ct);
        attempt.CancelAfter(TimeSpan.FromSeconds(10));
        try
        {
            // Validate the precise existing object before deletion, or accept
            // only a provider-confirmed exact-key absence. No lists/prefixes.
            try
            {
                using var before=await reader.GetObjectAsync(new GetObjectRequest{BucketName=bucket,Key=reference.ObjectKey},attempt.Token);
                if(before.HttpStatusCode!=HttpStatusCode.OK||before.ResponseStream is null||!MatchesIntent(before,Intent(reference))||
                    await TeacherFileCopyVerifier.VerifyBytesAsync(reference.SizeBytes,reference.Sha256,before.ResponseStream,
                        capture:null,attempt.Token)!=TeacherFileCopyVerification.Verified)return PracticeAssetDelete.Integrity;
            }
            catch(AmazonS3Exception e)when(PracticeMissing(e)){}
            var deleted=await writer!.DeleteObjectAsync(new DeleteObjectRequest{BucketName=bucket,Key=reference.ObjectKey},attempt.Token);
            if(deleted.HttpStatusCode!=HttpStatusCode.NoContent)return deleted.HttpStatusCode is HttpStatusCode.Forbidden or HttpStatusCode.Unauthorized?
                PracticeAssetDelete.Denied:PracticeAssetDelete.Other;
            try
            {
                using var after=await reader.GetObjectAsync(new GetObjectRequest{BucketName=bucket,Key=reference.ObjectKey},attempt.Token);
                return PracticeAssetDelete.Integrity;
            }
            catch(AmazonS3Exception e)when(PracticeMissing(e)){return PracticeAssetDelete.VerifiedAbsent;}
        }
        catch(OperationCanceledException)when(!ct.IsCancellationRequested){return PracticeAssetDelete.Timeout;}
        catch(AmazonServiceException e)when(!ct.IsCancellationRequested)
        {
            return e.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.Unauthorized||
                e is AmazonS3Exception x&&x.ErrorCode is "AccessDenied" or "InvalidAccessKeyId" or "SignatureDoesNotMatch"?
                PracticeAssetDelete.Denied:PracticeAssetDelete.Other;
        }
        catch(Exception e)when(ProviderFailure(e)&&!ct.IsCancellationRequested){return PracticeAssetDelete.Other;}
        finally{writes.Release();}
    }

    private async Task<byte[]?> ReadPracticeAsync(PracticeAssetRef reference,CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if(!IsBound(reference)||!reads.Wait(0))return null;
        using var attempt=CancellationTokenSource.CreateLinkedTokenSource(ct);
        attempt.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            using var response=await reader.GetObjectAsync(new GetObjectRequest{BucketName=bucket,Key=reference.ObjectKey},attempt.Token);
            if(response.HttpStatusCode!=HttpStatusCode.OK||response.ResponseStream is null||!MatchesIntent(response,Intent(reference)))return null;
            var bytes=new byte[reference.SizeBytes];
            using var capture=new MemoryStream(bytes,writable:true);
            var verified=await TeacherFileCopyVerifier.VerifyBytesAsync(reference.SizeBytes,reference.Sha256,response.ResponseStream,
                capture,attempt.Token);
            return verified==TeacherFileCopyVerification.Verified&&reference.Matches(bytes)?bytes:null;
        }
        catch(OperationCanceledException)when(!ct.IsCancellationRequested){return null;}
        catch(Exception e)when(ProviderFailure(e)&&!ct.IsCancellationRequested){return null;}
        finally{reads.Release();}
    }

    public void Dispose()
    {
        if (!ReferenceEquals(writer, reader)) writer?.Dispose();
        reader.Dispose();
        writes.Dispose();
        reads.Dispose();
    }
}
