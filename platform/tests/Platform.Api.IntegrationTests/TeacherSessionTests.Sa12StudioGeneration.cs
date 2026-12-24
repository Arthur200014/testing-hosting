using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa12StudioGenerationOwnerMaterializesOneEditableDraftForActiveAuthor()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        using var enabled=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["AiGateway:LocalEnabled"]="true"})));
        await using(var scope=enabled.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];
        var slug="sa12-generation-"+tag;var authorSlug="sa12-author-"+tag;var otherSlug="sa12-other-"+tag;
        var owner=await SeedAsync(factory,slug,slug+"@example.invalid","owner");
        var authorUser=await SeedAsync(factory,authorSlug,authorSlug+"@example.invalid","owner");
        var otherUser=await SeedAsync(factory,otherSlug,otherSlug+"@example.invalid","owner");
        var author=Guid.NewGuid();var other=Guid.NewGuid();
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"SA12 pupil "+tag,true);
        var pupilCode="SA12-PUPIL-"+tag;
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.AddRange(
                new WorkspaceMembership{Id=author,WorkspaceId=owner.WorkspaceId,TeacherUserId=authorUser.TeacherId,Role="teacher"},
                new WorkspaceMembership{Id=other,WorkspaceId=owner.WorkspaceId,TeacherUserId=otherUser.TeacherId,Role="teacher"});
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil,ct);
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalizedSlug));Assert.True(hasher.TryNormalizeCode(pupilCode,out var code));
            m.CodeHash=hasher.Hash(normalizedSlug,code);
            await db.SaveChangesAsync(ct);
        }
        using var teacher=enabled.CreateClient();using var staff=enabled.CreateClient();using var colleague=enabled.CreateClient();
        using var foreign=enabled.CreateClient();using var student=enabled.CreateClient();
        async Task SignTeacher(HttpClient c,string workspace,string email)
        {
            using var r=await LoginAsync(c,workspace,email,Password);r.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await r.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        await SignTeacher(teacher,slug,slug+"@example.invalid");await SignTeacher(staff,slug,authorSlug+"@example.invalid");
        await SignTeacher(colleague,slug,otherSlug+"@example.invalid");await SignTeacher(foreign,otherSlug,otherSlug+"@example.invalid");
        using(var response=await student.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code=pupilCode},ct))
        {
            response.EnsureSuccessStatusCode();
            student.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken);
        }
        static async Task<JsonElement> Require(Task<HttpResponseMessage> task,HttpStatusCode status)
        {
            using var r=await task;Assert.Equal(status,r.StatusCode);
            return await r.Content.ReadFromJsonAsync<JsonElement>();
        }
        const string generations="/api/v1/teacher/studio/generations";
        const string lessons="/api/v1/teacher/studio/lessons";
        var caps=await Require(staff.GetAsync(generations+"/capabilities",ct),HttpStatusCode.OK);
        Assert.True(caps.GetProperty("available").GetBoolean());
        Assert.Equal("local-deterministic",caps.GetProperty("provider").GetString());
        Assert.Equal(7,caps.GetProperty("templates").GetArrayLength());
        Assert.Equal(HttpStatusCode.Forbidden,(await student.GetAsync(generations+"/capabilities",ct)).StatusCode);

        var operation=Guid.NewGuid();
        var spec=new{schemaVersion=1,template="parameter-level",title="Параметр и пересечения",options=new{levels=new[]{-1,0,1}}};
        var input=new{operationId=operation,spec};
        Assert.Equal(HttpStatusCode.BadRequest,(await staff.PostAsJsonAsync(generations,new{operationId=operation,spec,extra="not allowed"},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await staff.PostAsJsonAsync(generations,new{operationId=operation,spec=spec with{options=new{levels=new[]{0,0}}}},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await staff.PostAsJsonAsync(generations,new{operationId=operation,spec=spec with{title="https://invalid.example"}},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await student.PostAsJsonAsync(generations,input,ct)).StatusCode);
        var created=await Require(staff.PostAsJsonAsync(generations,input,ct),HttpStatusCode.Accepted);
        var request=created.GetProperty("requestId").GetGuid();var path=generations+"/"+request.ToString("D");
        Assert.Equal(request,(await Require(staff.PostAsJsonAsync(generations,input,ct),HttpStatusCode.OK)).GetProperty("requestId").GetGuid());
        Assert.Equal(HttpStatusCode.Conflict,(await staff.PostAsJsonAsync(generations,input with{spec=spec with{title="Changed"}},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.GetAsync(path,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await colleague.GetAsync(path,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await student.GetAsync(path,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await colleague.PutAsJsonAsync(path+"/draft",new{lessonId=Guid.NewGuid()},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await teacher.PutAsJsonAsync(path+"/draft",new{lessonId=42},ct)).StatusCode);

        async Task<JsonElement> Ready()
        {
            for(int i=0;i<80;i++)
            {
                var response=await Require(staff.GetAsync(path,ct),HttpStatusCode.OK);
                if(response.GetProperty("state").GetString()=="ready")return response;
                Assert.Contains(response.GetProperty("state").GetString(),new[]{"queued","running"});
                await Task.Delay(150,ct);
            }
            throw new InvalidOperationException("Synthetic local Studio generator did not complete.");
        }
        var result=await Ready();
        var original=result.GetProperty("document").Clone();
        Assert.Empty(StudioDocument.Validate(original));
        Assert.Equal(spec.title,original.GetProperty("title").GetString());
        var digest=Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(StudioDocument.CanonicalJson(original))));
        Assert.Equal(digest,result.GetProperty("documentSha256").GetString());
        Assert.Equal("local-deterministic",result.GetProperty("provider").GetString());
        Assert.Equal(JsonValueKind.Null,result.GetProperty("originLessonId").ValueKind);
        var ownerView=await Require(teacher.GetAsync(path,ct),HttpStatusCode.OK);
        Assert.Equal(digest,ownerView.GetProperty("documentSha256").GetString());
        var catalogue=await Require(staff.GetAsync(generations,ct),HttpStatusCode.OK);
        var listed=Assert.Single(catalogue.GetProperty("items").EnumerateArray());
        Assert.Equal(request,listed.GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null,listed.GetProperty("document").ValueKind);
        Assert.Empty((await Require(colleague.GetAsync(generations,ct),HttpStatusCode.OK)).GetProperty("items").EnumerateArray());

        // Generation + preview does not create even a draft, let alone a
        // published version or learner assignment/attempt/session.
        Assert.Empty((await Require(staff.GetAsync(lessons,ct),HttpStatusCode.OK)).EnumerateArray());
        Assert.Empty((await Require(student.GetAsync("/api/v1/student/studio/assignments",ct),HttpStatusCode.OK)).GetProperty("items").EnumerateArray());
        var existing=Guid.NewGuid();
        var ordinary=new{schemaVersion=1,title="Ordinary draft",pages=new[]{new{id="p",blocks=new[]{new{id="t",type="theory",version=1,config=new{text="Teacher draft"}}}}}};
        await Require(teacher.PutAsJsonAsync(lessons+$"/{existing:D}/draft",new{expectedRevision=0,document=ordinary},ct),HttpStatusCode.Created);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync(path+"/draft",new{lessonId=existing},ct)).StatusCode);
        var lesson=Guid.NewGuid();var body=new{lessonId=lesson};
        // Explicit owner action preserves original active staff creator.
        var draft=await Require(teacher.PutAsJsonAsync(path+"/draft",body,ct),HttpStatusCode.Created);
        Assert.Equal(lesson,draft.GetProperty("id").GetGuid());
        Assert.Equal(1,draft.GetProperty("draftRevision").GetInt32());
        Assert.Equal(JsonValueKind.Null,draft.GetProperty("latestVersion").ValueKind);
        Assert.Equal(digest,Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(
            StudioDocument.CanonicalJson(draft.GetProperty("document"))))));
        var lessonPath=lessons+$"/{lesson:D}";
        await Require(staff.GetAsync(lessonPath,ct),HttpStatusCode.OK);
        Assert.Equal(HttpStatusCode.NotFound,(await colleague.GetAsync(lessonPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync(path+"/draft",new{lessonId=Guid.NewGuid()},ct)).StatusCode);
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(author,await db.Database.SqlQuery<Guid>($"""
                SELECT creator_membership_id AS "Value" FROM platform."StudioLessons"
                WHERE workspace_id={owner.WorkspaceId} AND id={lesson}
                """).SingleAsync(ct));
            Assert.Equal(owner.MembershipId,await db.Database.SqlQuery<Guid>($"""
                SELECT materialized_by_membership_id AS "Value" FROM platform."StudioGenerationOrigins"
                WHERE workspace_id={owner.WorkspaceId} AND lesson_id={lesson} AND generation_request_id={request}
                """).SingleAsync(ct));
            Assert.Equal(digest,await db.Database.SqlQuery<string>($"""
                SELECT output_sha256 AS "Value" FROM platform."StudioGenerationOrigins"
                WHERE workspace_id={owner.WorkspaceId} AND lesson_id={lesson}
                """).SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudioLessonVersions" WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudioAssignments" WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct));
        }
        var edit=JsonNode.Parse(original.GetRawText())!.AsObject();
        edit["title"]="Отредактировано преподавателем";
        var saved=await Require(staff.PutAsJsonAsync(lessonPath+"/draft",new{expectedRevision=1,document=edit},ct),HttpStatusCode.OK);
        Assert.Equal(2,saved.GetProperty("draftRevision").GetInt32());
        Assert.Equal(JsonValueKind.Null,saved.GetProperty("latestVersion").ValueKind);
        var retry=await Require(teacher.PutAsJsonAsync(path+"/draft",body,ct),HttpStatusCode.OK);
        Assert.Equal(2,retry.GetProperty("draftRevision").GetInt32());
        Assert.Equal("Отредактировано преподавателем",retry.GetProperty("title").GetString());
        var ownRetry=await Require(staff.PutAsJsonAsync(path+"/draft",body,ct),HttpStatusCode.OK);
        Assert.Equal(retry.GetRawText(),ownRetry.GetRawText());
        var immutable=await Require(staff.GetAsync(path,ct),HttpStatusCode.OK);
        Assert.Equal(lesson,immutable.GetProperty("originLessonId").GetGuid());
        Assert.Equal(digest,immutable.GetProperty("documentSha256").GetString());
        Assert.Equal(spec.title,immutable.GetProperty("document").GetProperty("title").GetString());
        // Only the pre-existing explicit publish endpoint can publish.
        var published=await Require(staff.PostAsJsonAsync(lessonPath+"/publish",new{expectedRevision=2},ct),HttpStatusCode.OK);
        Assert.Equal(1,published.GetProperty("version").GetInt32());
        Assert.Equal("Отредактировано преподавателем",published.GetProperty("document").GetProperty("title").GetString());
        Assert.Empty((await Require(student.GetAsync("/api/v1/student/studio/assignments",ct),HttpStatusCode.OK)).GetProperty("items").EnumerateArray());
        var finalRetry=await Require(teacher.PutAsJsonAsync(path+"/draft",body,ct),HttpStatusCode.OK);
        Assert.Equal(1,finalRetry.GetProperty("latestVersion").GetInt32());
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudioGenerationOrigins" WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudioLessonVersions" WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudioAttempts" WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudioInteractiveSessionBindings" WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct));
        }
    }
}
