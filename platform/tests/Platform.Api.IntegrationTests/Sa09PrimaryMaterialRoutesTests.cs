using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Sa09PrimaryMaterialFixtureFact]
    public async Task Sa09PrimaryMaterialRoutesTests_PersistsNoDatabaseBytesAndKeepsExistingRoutes()
    {
        var connection = new NpgsqlConnectionStringBuilder(
            Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING") ??
            throw new InvalidOperationException("The disposable SA-09 database is required."));
        if (connection.Host != "127.0.0.1" || connection.Database != "platform_tests" ||
            connection.Username != "platform_tests" || connection.Port < 1024)
            throw new InvalidOperationException("Refusing to run outside the isolated SA-09 database.");
        var origin = new Uri(Environment.GetEnvironmentVariable("SA09_S3_FIXTURE_URL")!);
        var bucket = Environment.GetEnvironmentVariable("SA09_S3_FIXTURE_BUCKET") ?? "";
        if (origin.Scheme != "http" || origin.Host != "127.0.0.1" || origin.Port != 18333 ||
            !bucket.StartsWith("tas-sa09-", StringComparison.Ordinal))
            throw new InvalidOperationException("Refusing to run outside the isolated SA-09 object store.");

        using var lifetime = new CancellationTokenSource(TimeSpan.FromSeconds(90));
        var ct = lifetime.Token;
        await using (var seed = factory.Services.CreateAsyncScope())
        {
            var db = seed.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.MigrateAsync(ct);
            Assert.Empty(await db.Database.GetPendingMigrationsAsync(ct));
            Assert.False(await db.Workspaces.AnyAsync(ct));
        }

        const string slug = "sa09-primary-north";
        const string email = "sa09-primary-north@example.invalid";
        const string code = "SA09-PRIMARY-PUPIL";
        const string southSlug = "sa09-primary-south";
        const string southEmail = "sa09-primary-south@example.invalid";
        var owner = await SeedAsync(factory, slug, email, "owner");
        var south = await SeedAsync(factory, southSlug, southEmail, "owner");
        var pupil = await SeedStudentAsync(factory, owner.WorkspaceId, "Synthetic primary-material pupil", true);
        await using (var seed = factory.Services.CreateAsyncScope())
        {
            var db = seed.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership
            {
                Id = Guid.NewGuid(), WorkspaceId = owner.WorkspaceId, TeacherUserId = south.TeacherId, Role = "teacher"
            });
            var hasher = seed.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug, out var ownerSlug));
            Assert.True(hasher.TryNormalizeCode(code, out var normalized));
            (await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == pupil, ct)).CodeHash =
                hasher.Hash(ownerSlug, normalized);
            await db.SaveChangesAsync(ct);
        }

        using var legacyTeacher = factory.CreateClient();
        await LoginAsAsync(legacyTeacher, slug, email);
        var legacyRequest = Guid.NewGuid();
        var legacyBytes = "Legacy database material, only in the isolated fixture.\n"u8.ToArray();
        using var legacyUpload = await UploadAsync(legacyTeacher, legacyRequest, legacyBytes);
        Assert.Equal(HttpStatusCode.Created, legacyUpload.StatusCode);
        var legacyFile = Assert.IsType<Guid>((await ReadMaterialAsync(legacyUpload)).FileId);

        var creds = new BasicAWSCredentials(
            Environment.GetEnvironmentVariable("SA09_S3_FIXTURE_ACCESS_KEY"),
            Environment.GetEnvironmentVariable("SA09_S3_FIXTURE_SECRET_KEY"));
        AmazonS3Client Client() => new(creds, new AmazonS3Config
        {
            ServiceURL = origin.AbsoluteUri.TrimEnd('/'),
            AuthenticationRegion = "us-east-1",
            ForcePathStyle = true,
            MaxErrorRetry = 0,
            Timeout = TimeSpan.FromSeconds(3)
        });
        using var inspector = Client();
        using var writer = Client();
        using var reader = Client();
        var provider = new Sa09PrimaryMaterialStore(writer, reader, owner.WorkspaceId, bucket, true);
        var store = new Sa09ObservablePrimaryStore(provider);
        using var host = factory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, configuration) =>
                configuration.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["TeacherAssignments:ShadowEnabled"] = "true",
                    ["TeacherAssignments:RestrictedTestWorkspaceId"] = owner.WorkspaceId.ToString("D"),
                    ["Sa09PrimaryMaterial:Enabled"] = "true",
                    ["Sa09PrimaryMaterial:WritesEnabled"] = "true",
                    ["Sa09MaterialProducer:WorkspaceId"] = owner.WorkspaceId.ToString("D")
                }));
            builder.ConfigureServices(services =>
                services.AddSingleton<IPrimaryTeacherMaterialStore>(store));
        });
        using var teacher = host.CreateClient();
        await LoginAsAsync(teacher, slug, email);
        using var foreignTeacher = host.CreateClient();
        await LoginAsAsync(foreignTeacher, southSlug, southEmail);
        using var scopedTeacher = host.CreateClient();
        await LoginAsAsync(scopedTeacher, slug, southEmail);
        using var student = host.CreateClient();
        using var pupilLogin = await student.PostAsJsonAsync("/api/v1/student-sessions",
            new { workspace = slug, code }, ct);
        pupilLogin.EnsureSuccessStatusCode();
        var pupilSession = Assert.IsType<StudentSessionResponse>(
            await pupilLogin.Content.ReadFromJsonAsync<StudentSessionResponse>(ct));
        student.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pupilSession.AccessToken);
        using var anonymous = host.CreateClient();

        var requestId = Guid.NewGuid();
        var bytes = "Private S3 material, only in the isolated fixture.\n"u8.ToArray();
        using var created = await UploadAsync(teacher, requestId, bytes);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var material = await ReadMaterialAsync(created);
        var file = Assert.IsType<Guid>(material.FileId);
        Assert.Equal(bytes.LongLength, material.SizeBytes.GetValueOrDefault());
        Assert.Equal("notes.txt", material.FileName);
        var key = $"primary/v1/{owner.WorkspaceId:N}/{requestId:N}";
        Assert.DoesNotContain(key, await created.Content.ReadAsStringAsync(ct), StringComparison.Ordinal);

        await using var assertions = host.Services.CreateAsyncScope();
        var dbCheck = assertions.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var asset = await dbCheck.TeacherFileAssets.AsNoTracking().SingleAsync(x => x.Id == file, ct);
        Assert.Equal(owner.WorkspaceId, asset.WorkspaceId);
        Assert.Equal(key, asset.PrimaryObjectKey);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(bytes)), asset.Sha256, ignoreCase: true);
        Assert.False(await dbCheck.TeacherFileContents.AnyAsync(x => x.FileId == file, ct));
        Assert.Equal(legacyBytes, await dbCheck.TeacherFileContents.Where(x => x.FileId == legacyFile)
            .Select(x => x.Bytes).SingleAsync(ct));
        Assert.Null(await dbCheck.TeacherFileAssets.Where(x => x.Id == legacyFile)
            .Select(x => x.PrimaryObjectKey).SingleAsync(ct));
        using (var stored = await inspector.GetObjectAsync(new GetObjectRequest { BucketName = bucket, Key = key }, ct))
        {
            using var actual = new MemoryStream();
            await stored.ResponseStream.CopyToAsync(actual, ct);
            Assert.Equal(bytes, actual.ToArray());
        }
        using (var unsigned = new HttpClient())
        using (var response = await unsigned.GetAsync(new Uri(origin, $"{bucket}/{key}"), ct))
            Assert.Contains(response.StatusCode, new[] { HttpStatusCode.Forbidden, HttpStatusCode.Unauthorized });

        var puts = store.PutCalls;
        using var replay = await UploadAsync(teacher, requestId, bytes);
        Assert.Equal(HttpStatusCode.OK, replay.StatusCode);
        var repeated = await ReadMaterialAsync(replay);
        Assert.Equal(material.Id, repeated.Id);
        Assert.Equal(file, repeated.FileId);
        using var mismatch = await UploadAsync(teacher, requestId, "different text"u8.ToArray());
        Assert.Equal(HttpStatusCode.Conflict, mismatch.StatusCode);
        Assert.Equal(puts, store.PutCalls);

        var teacherDownload = $"/api/v1/teacher/files/{file}/content";
        var pupilDownload = $"/api/v1/files/{file}/content";
        var getCalls = store.GetCalls;
        using (var response = await anonymous.GetAsync(teacherDownload, ct))
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        using (var response = await foreignTeacher.GetAsync(teacherDownload, ct))
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        using (var response = await student.GetAsync(pupilDownload, ct))
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        using (var response = await scopedTeacher.GetAsync(teacherDownload, ct))
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(getCalls, store.GetCalls);
        var share = Guid.NewGuid();
        const string shares = "/api/v1/teacher/workspace-access/material-shares";
        using (var response = await teacher.PostAsJsonAsync(shares,
            new { requestId = share, materialId = material.Id }, ct))
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Equal(bytes, await scopedTeacher.GetByteArrayAsync(teacherDownload, ct));

        // A grant revoked while the already-authorized GET awaited the provider
        // must not serve the now-unavailable resource.
        var firstReadReached = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var resumeRead = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        store.BeforeNextRead = async token =>
        {
            firstReadReached.TrySetResult();
            await resumeRead.Task.WaitAsync(token);
        };
        var pendingDownload = scopedTeacher.GetAsync(teacherDownload, ct);
        try
        {
            await firstReadReached.Task.WaitAsync(TimeSpan.FromSeconds(5), ct);
            using var revoked = await teacher.PostAsync($"{shares}/{share}/revoke", null, ct);
            Assert.Equal(HttpStatusCode.NoContent, revoked.StatusCode);
        }
        finally { resumeRead.TrySetResult(); }
        using (var response = await pendingDownload)
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);

        var ownedRequest = Guid.NewGuid();
        using var ownedUpload = await UploadAsync(scopedTeacher, ownedRequest, bytes);
        Assert.Equal(HttpStatusCode.Created, ownedUpload.StatusCode);
        var ownedFile = Assert.IsType<Guid>((await ReadMaterialAsync(ownedUpload)).FileId);
        Assert.False(await dbCheck.TeacherFileContents.AnyAsync(x => x.FileId == ownedFile, ct));
        Assert.Equal(bytes,
            await scopedTeacher.GetByteArrayAsync($"/api/v1/teacher/files/{ownedFile}/content", ct));
        using var createdClass = await teacher.PostAsJsonAsync("/api/v1/teacher/classes",
            new TeacherCreateClassRequest(Guid.NewGuid(), pupil, "Synthetic SA-09 primary material"), ct);
        Assert.Equal(HttpStatusCode.Created, createdClass.StatusCode);
        var classView = Assert.IsType<TeacherClassView>(await createdClass.Content.ReadFromJsonAsync<TeacherClassView>(ct));
        using var linked = await teacher.PostAsJsonAsync("/api/v1/teacher/class-materials",
            new TeacherClassMaterialWriteRequest(Guid.NewGuid(), classView.Id, "individual", material.Id), ct);
        Assert.Equal(HttpStatusCode.Created, linked.StatusCode);
        using (var response = await teacher.GetAsync(teacherDownload, ct))
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("text/plain", response.Content.Headers.ContentType?.MediaType);
            Assert.Equal("attachment", response.Content.Headers.ContentDisposition?.DispositionType);
            Assert.True(response.Headers.CacheControl?.NoStore == true);
            Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
            Assert.Equal(bytes, await response.Content.ReadAsByteArrayAsync(ct));
        }
        Assert.Equal(bytes, await student.GetByteArrayAsync(pupilDownload, ct));

        // Start an authorized download and log out its distinct browser session
        // while the provider read is waiting. The original direct-code pupil stays valid.
        var noCookies = new WebApplicationFactoryClientOptions { HandleCookies = false };
        using var browserStudent = host.CreateClient(noCookies);
        using var browserLogout = host.CreateClient(noCookies);
        using var browserLogin = await browserStudent.PostAsJsonAsync("/api/v1/student-sessions",
            new { workspace = slug, code, persistent = true }, ct);
        browserLogin.EnsureSuccessStatusCode();
        var browserToken = Assert.IsType<StudentSessionResponse>(
            await browserLogin.Content.ReadFromJsonAsync<StudentSessionResponse>(ct)).AccessToken;
        browserStudent.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", browserToken);
        browserLogout.DefaultRequestHeaders.Add("Cookie", Assert.Single(browserLogin.Headers.GetValues("Set-Cookie")).Split(';')[0]);
        browserLogout.DefaultRequestHeaders.Add("Sec-Fetch-Site", "same-origin");
        var pupilReadReached = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var resumePupilRead = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        store.BeforeNextRead = async token =>
        {
            pupilReadReached.TrySetResult();
            await resumePupilRead.Task.WaitAsync(token);
        };
        var pupilPendingDownload = browserStudent.GetAsync(pupilDownload, ct);
        try
        {
            await pupilReadReached.Task.WaitAsync(TimeSpan.FromSeconds(5), ct);
            using var loggedOut = await browserLogout.PostAsync("/api/v1/student-sessions/logout", null, ct);
            Assert.Equal(HttpStatusCode.NoContent, loggedOut.StatusCode);
        }
        finally { resumePupilRead.TrySetResult(); }
        using (var response = await pupilPendingDownload)
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(bytes, await student.GetByteArrayAsync(pupilDownload, ct));

        store.ReadUnavailable = true;
        using (var response = await teacher.GetAsync(teacherDownload, ct))
            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        using (var response = await student.GetAsync(pupilDownload, ct))
            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal(legacyBytes,
            await teacher.GetByteArrayAsync($"/api/v1/teacher/files/{legacyFile}/content", ct));
        store.ReadUnavailable = false;

        store.WritesPaused = true;
        var pausedRequest = Guid.NewGuid();
        puts = store.PutCalls;
        using (var paused = await UploadAsync(teacher, pausedRequest, bytes))
            Assert.Equal(HttpStatusCode.ServiceUnavailable, paused.StatusCode);
        Assert.Equal(puts, store.PutCalls);
        Assert.False(await dbCheck.TeacherFileAssets.AnyAsync(x =>
            x.WorkspaceId == owner.WorkspaceId && x.RequestId == pausedRequest, ct));
        using (var prior = await UploadAsync(teacher, requestId, bytes))
            Assert.Equal(HttpStatusCode.OK, prior.StatusCode);
        store.WritesPaused = false;

        // A provider can commit the PUT but lose its success response. The same
        // request then verifies the existing object and publishes metadata once.
        var lostRequest = Guid.NewGuid();
        var lostKey = $"primary/v1/{owner.WorkspaceId:N}/{lostRequest:N}";
        store.HideNextVerifiedWrite = true;
        var providerCommitted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseWrite = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        store.AfterNextVerifiedWrite = async token =>
        {
            providerCommitted.TrySetResult();
            await releaseWrite.Task.WaitAsync(token);
        };
        var pendingUpload = UploadAsync(teacher, lostRequest, bytes);
        try
        {
            await providerCommitted.Task.WaitAsync(TimeSpan.FromSeconds(8), ct);
            var quotaFence = "file-workspace:" + owner.WorkspaceId.ToString("N");
            Assert.True(await dbCheck.Database.SqlQuery<bool>($"""
                SELECT pg_try_advisory_xact_lock(hashtextextended({quotaFence}, 0)) AS "Value"
                """).SingleAsync(ct));
        }
        finally { releaseWrite.TrySetResult(); }
        using (var unknown = await pendingUpload)
            Assert.Equal(HttpStatusCode.ServiceUnavailable, unknown.StatusCode);
        var unpublished = await teacher.GetFromJsonAsync<List<TeacherMaterialView>>("/api/v1/teacher/materials", ct);
        Assert.NotNull(unpublished);
        Assert.Equal(new[] { legacyFile, file, ownedFile }.Order(), unpublished.Select(x => x.FileId!.Value).Order());
        using (var committed = await inspector.GetObjectAsync(new GetObjectRequest { BucketName = bucket, Key = lostKey }, ct))
        {
            using var actual = new MemoryStream();
            await committed.ResponseStream.CopyToAsync(actual, ct);
            Assert.Equal(bytes, actual.ToArray());
        }
        using (var conflict = await UploadAsync(teacher, lostRequest, "different text"u8.ToArray()))
            Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        using var recovered = await UploadAsync(teacher, lostRequest, bytes);
        Assert.Equal(HttpStatusCode.Created, recovered.StatusCode);
        var recoveredId = Assert.IsType<Guid>((await ReadMaterialAsync(recovered)).FileId);
        Assert.False(await dbCheck.TeacherFileContents.AnyAsync(x => x.FileId == recoveredId, ct));
        Assert.Equal(1, await dbCheck.TeacherFileAssets.CountAsync(x =>
            x.WorkspaceId == owner.WorkspaceId && x.RequestId == lostRequest, ct));
        var objects = await inspector.ListObjectsV2Async(new ListObjectsV2Request
        {
            BucketName = bucket, Prefix = $"primary/v1/{owner.WorkspaceId:N}/"
        }, ct);
        Assert.NotNull(objects.S3Objects);
        Assert.Equal(new[] { key, lostKey, $"primary/v1/{owner.WorkspaceId:N}/{ownedRequest:N}" }.Order(),
            objects.S3Objects.Select(x => x.Key).Order());

        // An existing object with no valid signed intent is unreconciled,
        // not definitive proof the caller changed their operation.
        var unknownIntentRequest = Guid.NewGuid();
        var unknownIntentKey = $"primary/v1/{owner.WorkspaceId:N}/{unknownIntentRequest:N}";
        using (var unknownBytes = new MemoryStream(bytes, writable:false))
        {
            var preexisting = new PutObjectRequest
            {
                BucketName=bucket, Key=unknownIntentKey, InputStream=unknownBytes, AutoCloseStream=false, IfNoneMatch="*"
            };
            preexisting.Metadata["x-amz-meta-tas-upload-intent"] = "invalid-fixture-intent";
            Assert.Equal(HttpStatusCode.OK, (await inspector.PutObjectAsync(preexisting,ct)).HttpStatusCode);
        }
        using (var response = await UploadAsync(teacher, unknownIntentRequest, bytes))
            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.False(await dbCheck.TeacherFileAssets.AnyAsync(x =>
            x.WorkspaceId == owner.WorkspaceId && x.RequestId == unknownIntentRequest, ct));

        async Task LoginAsAsync(HttpClient client, string workspace, string address)
        {
            using var response = await LoginAsync(client, workspace, address, Password);
            response.EnsureSuccessStatusCode();
            var session = Assert.IsType<TeacherLoginResponse>(
                await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct));
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        }

        async Task<HttpResponseMessage> UploadAsync(HttpClient client, Guid id, byte[] payload)
        {
            using var body = new ByteArrayContent(payload);
            return await client.PostAsync($"/api/v1/teacher/files/{id}?fileName=notes.txt&title=Notes", body, ct);
        }

        async Task<TeacherMaterialView> ReadMaterialAsync(HttpResponseMessage response) =>
            Assert.IsType<TeacherMaterialView>(await response.Content.ReadFromJsonAsync<TeacherMaterialView>(ct));
    }

    private sealed class Sa09ObservablePrimaryStore(IPrimaryTeacherMaterialStore inner) : IPrimaryTeacherMaterialStore
    {
        public int PutCalls { get; private set; }
        public int GetCalls { get; private set; }
        public bool ReadUnavailable { get; set; }
        public bool WritesPaused { get; set; }
        public bool HideNextVerifiedWrite { get; set; }
        public Func<CancellationToken, Task>? BeforeNextRead { get; set; }
        public Func<CancellationToken, Task>? AfterNextVerifiedWrite { get; set; }

        public bool WritesTo(Guid workspace) => !WritesPaused && inner.WritesTo(workspace);

        public async Task<PrimaryMaterialWrite> PutVerifiedAsync(
            TeacherFileAsset asset, byte[] bytes, CancellationToken ct)
        {
            PutCalls++;
            var result = await inner.PutVerifiedAsync(asset, bytes, ct);
            if (result != PrimaryMaterialWrite.Verified)
                return result;
            var after = AfterNextVerifiedWrite;
            AfterNextVerifiedWrite = null;
            if (after is not null) await after(ct);
            if (!HideNextVerifiedWrite) return result;
            HideNextVerifiedWrite = false;
            return PrimaryMaterialWrite.Unavailable;
        }

        public async Task<byte[]?> ReadVerifiedAsync(TeacherFileAsset asset, CancellationToken ct)
        {
            GetCalls++;
            var before = BeforeNextRead;
            BeforeNextRead = null;
            if (before is not null) await before(ct);
            return ReadUnavailable ? null : await inner.ReadVerifiedAsync(asset, ct);
        }
    }

    private sealed class Sa09PrimaryMaterialFixtureFactAttribute : FactAttribute
    {
        public Sa09PrimaryMaterialFixtureFactAttribute()
        {
            if (Environment.GetEnvironmentVariable("SA09_PRIMARY_API_FIXTURE") != "1")
                Skip = "The isolated SA-09 primary PostgreSQL/S3 fixture is not running.";
        }
    }
}
