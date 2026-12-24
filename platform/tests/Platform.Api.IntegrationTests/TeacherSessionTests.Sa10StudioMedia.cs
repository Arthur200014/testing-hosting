using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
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
    [Fact]
    public async Task Sa10StudioMediaRequiresClassAttachmentAndCurrentLibraryAccess()
    {
        var cs = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ?? throw new InvalidOperationException("Disposable Studio test database is required."));
        if (cs.Host is not ("localhost" or "127.0.0.1" or "::1") &&
            !(cs.Host == "test-db" && cs.Database == "platform_tests") ||
            cs.Database?.Contains("test", StringComparison.OrdinalIgnoreCase) != true)
            throw new InvalidOperationException("Studio media test database must be isolated.");
        using var lifetime = new CancellationTokenSource(TimeSpan.FromMinutes(2)); var ct = lifetime.Token;
        await using (var scope = factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag = Guid.NewGuid().ToString("N")[..10];
        var north = "studio-media-" + tag; var south = "studio-media-other-" + tag;
        var owner = await SeedAsync(factory, north, north + "@example.invalid", "owner");
        await SeedAsync(factory, south, south + "@example.invalid", "owner");
        var first = await SeedStudentAsync(factory, owner.WorkspaceId, "Media first " + tag, true);
        var peer = await SeedStudentAsync(factory, owner.WorkspaceId, "Media other " + tag, true);
        var group = Guid.NewGuid(); var codes = new[] {(first,"MEDIA-A-"+tag),(peer,"MEDIA-B-"+tag)};
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(north,out var slug));
            db.TeacherGroupClasses.Add(new TeacherGroupClass
            { Id=group,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),Title="Synthetic media class" });
            foreach(var (member,code) in codes)
            {
                var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==member,ct);
                Assert.True(hasher.TryNormalizeCode(code,out var normalized));m.CodeHash=hasher.Hash(slug,normalized);
                db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment
                { Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,GroupClassId=group,MembershipId=member,StudentId=m.StudentId });
            }
            await db.SaveChangesAsync(ct);
        }
        using var teacher=factory.CreateClient(); using var foreign=factory.CreateClient(); using var pupil=factory.CreateClient();
        using var other=factory.CreateClient(); using var anon=factory.CreateClient();
        await TeacherLogin(teacher,north); await TeacherLogin(foreign,south);
        await StudentLogin(pupil,codes[0].Item2); await StudentLogin(other,codes[1].Item2);
        // Existing upload endpoint accepts the PDF signature; the neutral fixture
        // is not opened/executed as HTML and has no real user material.
        var bytes="%PDF-1.4\n% synthetic\n%%EOF"u8.ToArray();
        var digest=Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        var requestId=Guid.NewGuid();
        using var upload=await teacher.PostAsync($"/api/v1/teacher/files/{requestId:D}?fileName=sample.pdf&title=Sample",new ByteArrayContent(bytes),ct);
        Assert.Equal(HttpStatusCode.Created,upload.StatusCode);
        var material=(await upload.Content.ReadFromJsonAsync<TeacherMaterialView>(ct))!;
        var file=material.FileId!.Value;
        string referencePath=$"/api/v1/teacher/studio/media/{file:D}/reference";
        var reference=await Require(teacher.GetAsync(referencePath,ct),HttpStatusCode.OK);
        Assert.Equal(file,reference.GetProperty("fileId").GetGuid()); Assert.Equal(digest,reference.GetProperty("sha256").GetString());
        Assert.Equal("application/pdf",reference.GetProperty("contentType").GetString());
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.GetAsync(referencePath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await anon.GetAsync(referencePath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await pupil.GetAsync($"/api/v1/files/{file:D}/content",ct)).StatusCode);
        var lesson=Guid.NewGuid(); var draft=$"/api/v1/teacher/studio/lessons/{lesson:D}";
        JsonElement Document(string hash) => JsonSerializer.SerializeToElement(new
        {
            schemaVersion=1,title="Учебный материал",pages=new[]{new{id="page",blocks=new[]{new
            {id="media-a",type="media",version=1,config=new {fileId=file,sha256=hash,contentType="application/pdf",label="Лист"}}}}}
        });
        var rejected=await Require(teacher.PutAsJsonAsync(draft+"/draft",new{expectedRevision=0,document=Document(new string('0',64))},ct),HttpStatusCode.Conflict);
        Assert.Equal("material_unavailable",rejected.GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.GetAsync(draft,ct)).StatusCode);
        await Require(teacher.PutAsJsonAsync(draft+"/draft",new{expectedRevision=0,document=Document(digest)},ct),HttpStatusCode.Created);
        await Require(teacher.PostAsJsonAsync(draft+"/publish",new{expectedRevision=1},ct),HttpStatusCode.OK);
        var personal=Guid.NewGuid(); var room=Guid.NewGuid();
        string personalTeacher=$"/api/v1/teacher/studio/assignments/{personal:D}";
        string liveTeacher=$"/api/v1/teacher/studio/sessions/{room:D}";
        var assignment=new{studioLessonId=lesson,version=1,classKind="group",classId=group,recipientMembershipId=first};
        var launch=new{studioLessonId=lesson,version=1,mode="teacher-led",classKind="group",classId=group,participantIds=new[]{first}};
        Assert.Equal("attach_class_materials_first",(await Require(teacher.PutAsJsonAsync(personalTeacher,assignment,ct),HttpStatusCode.Conflict)).GetProperty("code").GetString());
        Assert.Equal("attach_class_materials_first",(await Require(teacher.PutAsJsonAsync(liveTeacher,launch,ct),HttpStatusCode.Conflict)).GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.GetAsync(personalTeacher,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.GetAsync(liveTeacher,ct)).StatusCode);
        var attachment=new TeacherClassMaterialWriteRequest(Guid.NewGuid(),group,"group",material.Id);
        var attached=await Require(teacher.PostAsJsonAsync("/api/v1/teacher/class-materials",attachment,ct),HttpStatusCode.Created);
        var linkId=attached.GetProperty("id").GetGuid();
        await Require(teacher.PutAsJsonAsync(personalTeacher,assignment,ct),HttpStatusCode.Created);
        await Require(teacher.PutAsJsonAsync(liveTeacher,launch,ct),HttpStatusCode.OK);
        string path=$"/api/v1/student/studio/assignments/{personal:D}";
        var visible=await Require(pupil.GetAsync(path,ct),HttpStatusCode.OK);
        Assert.DoesNotContain("fileId",visible.GetRawText(),StringComparison.Ordinal);Assert.DoesNotContain("sha256",visible.GetRawText(),StringComparison.Ordinal);
        string Block(string p)=>p+"/blocks/media-a/content";
        await Exact(pupil,Block(path)); await Exact(teacher,Block(liveTeacher));
        var live=await Require(pupil.GetAsync($"/api/v1/student/studio/sessions/{room:D}",ct),HttpStatusCode.OK);
        var own=live.GetProperty("assignmentId").GetGuid();
        await Exact(pupil,Block($"/api/v1/student/studio/assignments/{own:D}"));
        Assert.Equal(HttpStatusCode.NotFound,(await other.GetAsync(Block(path),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.GetAsync(Block(liveTeacher),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await pupil.GetAsync(path+"/blocks/not-present/content",ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await anon.GetAsync(Block(path),ct)).StatusCode);
        // An ordinary class link makes this same file available in the normal
        // library. It does NOT give another student the assignment-scoped route.
        await Exact(other,$"/api/v1/files/{file:D}/content");
        // Fixture-only corruption verifies the additional exact immutable hash check
        // on the legacy bytes path; the existing S3 reader verifies remote bytes too.
        await using (var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var corrupt="%PDF-1.4\nchanged\n%%EOF"u8.ToArray();
            await db.TeacherFileContents.Where(x=>x.WorkspaceId==owner.WorkspaceId && x.FileId==file)
                .ExecuteUpdateAsync(x=>x.SetProperty(c=>c.Bytes,corrupt),ct);
        }
        Assert.Equal(HttpStatusCode.ServiceUnavailable,(await pupil.GetAsync(Block(path),ct)).StatusCode);
        // Revocation through the normal material operation, without rewriting the
        // immutable Studio version. The pupil retains the assignment metadata only.
        var unlink=new UnlinkMaterialRequest(Guid.NewGuid(),"class",linkId);
        await Require(teacher.PostAsJsonAsync($"/api/v1/teacher/materials/{material.Id:D}/unlink",unlink,ct),HttpStatusCode.OK);
        Assert.Equal(HttpStatusCode.NotFound,(await pupil.GetAsync(Block(path),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await pupil.GetAsync(Block($"/api/v1/student/studio/assignments/{own:D}"),ct)).StatusCode);
        await Require(pupil.GetAsync(path,ct),HttpStatusCode.OK);

        async Task TeacherLogin(HttpClient client,string slug)
        {
            using var response=await LoginAsync(client,slug,slug+"@example.invalid",Password);response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        async Task StudentLogin(HttpClient client,string code)
        {
            using var response=await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=north,code},ct);response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken);
        }
        async Task Exact(HttpClient client,string url)
        {
            using var response=await client.GetAsync(url,ct);Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.Equal("application/pdf",response.Content.Headers.ContentType!.MediaType);
            Assert.True(response.Headers.CacheControl!.NoStore);Assert.Equal(bytes,await response.Content.ReadAsByteArrayAsync(ct));
        }
        static async Task<JsonElement> Require(Task<HttpResponseMessage> task,HttpStatusCode status)
        {
            using var response=await task;Assert.Equal(status,response.StatusCode);return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
    }
}
