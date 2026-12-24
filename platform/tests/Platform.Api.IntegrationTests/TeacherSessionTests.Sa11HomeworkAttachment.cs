using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    // Private opaque fixture only. No S3 credentials or real pupil data.
    private sealed class AttachmentFixtureStore : IHomeworkAttachmentStore
    {
        private readonly ConcurrentDictionary<HomeworkAttachmentObject,byte[]> rows=new();
        public bool WritesTo(Guid workspace)=>workspace!=Guid.Empty;
        public Task<HomeworkAttachmentWrite> PutVerifiedAsync(HomeworkAttachmentObject reference,byte[] bytes,CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            if(!HomeworkAttachmentBinary.Matches(reference,bytes))return Task.FromResult(HomeworkAttachmentWrite.Unavailable);
            var prior=rows.Keys.FirstOrDefault(x=>x.ObjectKey==reference.ObjectKey);
            if(prior is not null&&prior!=reference)return Task.FromResult(HomeworkAttachmentWrite.Conflict);
            rows.TryAdd(reference,bytes.ToArray());
            return Task.FromResult(HomeworkAttachmentWrite.Verified);
        }
        public Task<byte[]?> ReadVerifiedAsync(HomeworkAttachmentObject reference,CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            return Task.FromResult(rows.TryGetValue(reference,out var bytes)?bytes.ToArray():null);
        }
        internal int Count=>rows.Count;
    }
    private static byte[] AttachmentFixturePng()=>Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aMV0AAAAASUVORK5CYII=");

    [Fact]
    public async Task Sa11HomeworkAttachmentSealsOnePrivateFileWithExistingSubmissionWriter()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        var storage=new AttachmentFixtureStore();
        using var enabled=factory.WithWebHostBuilder(b=>b.ConfigureTestServices(services=>services.AddSingleton<IHomeworkAttachmentStore>(storage)));
        await using(var scope=enabled.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];
        var slug="sa11-file-"+tag;var other="sa11-file-other-"+tag;
        var owner=await SeedAsync(factory,slug,slug+"@example.invalid","owner");
        var foreign=await SeedAsync(factory,other,other+"@example.invalid","owner");
        var member=await SeedStudentAsync(factory,owner.WorkspaceId,"SA11 file pupil "+tag,true);
        var peer=await SeedStudentAsync(factory,owner.WorkspaceId,"SA11 file peer "+tag,true);
        var classId=Guid.NewGuid();var staffMember=Guid.NewGuid();var grant=Guid.NewGuid();
        var loginCode="SA11-FILE-A-"+tag;var peerCode="SA11-FILE-B-"+tag;
        Guid program;
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalizedSlug));
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==member,ct);
            var p=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==peer,ct);
            Assert.True(hasher.TryNormalizeCode(loginCode,out var code));Assert.True(hasher.TryNormalizeCode(peerCode,out var second));
            m.CodeHash=hasher.Hash(normalizedSlug,code);p.CodeHash=hasher.Hash(normalizedSlug,second);program=m.ProgramId;
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=staffMember,WorkspaceId=owner.WorkspaceId,TeacherUserId=foreign.TeacherId,Role="teacher"});
            db.TeacherClasses.Add(new TeacherClass{Id=classId,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),
                StudentMembershipId=member,StudentId=m.StudentId,Title="SA11 attachments"});
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherClassAssignments" (workspace_id,id,teacher_membership_id,individual_class_id,created_by,created_at)
                VALUES ({owner.WorkspaceId},{grant},{staffMember},{classId},{owner.MembershipId},now())
                """,ct);
        }
        using var teacher=enabled.CreateClient();using var staff=enabled.CreateClient();using var otherTeacher=enabled.CreateClient();
        using var student=enabled.CreateClient();using var classmate=enabled.CreateClient();
        async Task LoginTeacher(HttpClient c,string workspace,string email)
        {
            using var response=await LoginAsync(c,workspace,email,Password);response.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        async Task LoginPupil(HttpClient c,string code)
        {
            using var response=await c.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code},ct);
            response.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken);
        }
        await LoginTeacher(teacher,slug,slug+"@example.invalid");await LoginTeacher(staff,slug,other+"@example.invalid");
        await LoginTeacher(otherTeacher,other,other+"@example.invalid");
        await LoginPupil(student,loginCode);await LoginPupil(classmate,peerCode);
        static async Task<JsonElement> Require(Task<HttpResponseMessage> task,HttpStatusCode status)
        {
            using var r=await task;Assert.Equal(status,r.StatusCode);
            return await r.Content.ReadFromJsonAsync<JsonElement>();
        }
        const string teacherApi="/api/v1/teacher/homework/native/";const string pupilApi="/api/v1/homework/native/";
        var task=(await Require(teacher.PostAsJsonAsync(teacherApi+"tasks",new CreateNativeTaskRequest(Guid.NewGuid(),program,"File homework","Show your work"),ct),HttpStatusCode.Created)).GetProperty("id").GetGuid();
        await Require(teacher.PostAsJsonAsync(teacherApi+$"tasks/{task:D}/rubrics",new{requestId=Guid.NewGuid(),
            expectedVersion=0,rubric=new{schemaVersion=1,kind="numeric",expectedAnswer="4",tolerance="0"}},ct),HttpStatusCode.Created);
        async Task<Guid> Assign(int? rubric=null)=>(await Require(teacher.PostAsJsonAsync(teacherApi+"context-assignments",
            new AssignNativeTaskRequest(Guid.NewGuid(),task,[member],24,IndividualClassId:classId,RubricVersion:rubric),ct),HttpStatusCode.Created))[0].GetGuid();
        var assignment=await Assign(1);var id=Guid.NewGuid();
        var studentPath=pupilApi+$"assignments/{assignment:D}/attachments";
        var teacherPath=teacherApi+$"assignments/{assignment:D}/attachments";
        var bytes=AttachmentFixturePng();
        Assert.Equal("image/png",HomeworkAttachmentBinary.ContentType("Решение.png","image/png",bytes));
        async Task<HttpResponseMessage> Upload(HttpClient c,string path,Guid operation,byte[] b,string name="Решение.png",string mime="image/png")
        {
            using var form=new MultipartFormDataContent();
            var content=new ByteArrayContent(b);content.Headers.ContentType=MediaTypeHeaderValue.Parse(mime);
            form.Add(content,"file",name);
            return await c.PutAsync(path+"/"+operation.ToString("D"),form,ct);
        }
        var empty=await Require(student.GetAsync(studentPath,ct),HttpStatusCode.OK);
        Assert.True(empty.GetProperty("available").GetBoolean());Assert.Equal(5242880,empty.GetProperty("maxBytes").GetInt32());
        Assert.Equal(JsonValueKind.Null,empty.GetProperty("attachment").ValueKind);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.GetAsync(studentPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await otherTeacher.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await student.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Upload(classmate,studentPath,id,bytes)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await Upload(student,studentPath,id,"not image"u8.ToArray())).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await Upload(student,studentPath,id,bytes,"bad.svg","image/svg+xml")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await Upload(student,studentPath,id,bytes,"bad.png","application/pdf")).StatusCode);
        Assert.Equal(0,storage.Count);
        var upload=await Require(Upload(student,studentPath,id,bytes),HttpStatusCode.Created);
        var file=upload.GetProperty("attachment");Assert.Equal(id,file.GetProperty("id").GetGuid());
        Assert.Equal("staged",file.GetProperty("state").GetString());Assert.Equal("Решение.png",file.GetProperty("fileName").GetString());
        Assert.Equal(HomeworkAttachmentBinary.Digest(bytes),file.GetProperty("sha256").GetString());
        Assert.DoesNotContain("primary/v1",upload.GetRawText(),StringComparison.Ordinal);
        Assert.Equal(1,storage.Count);
        var replay=await Require(Upload(student,studentPath,id,bytes),HttpStatusCode.OK);
        Assert.Equal(file.GetRawText(),replay.GetProperty("attachment").GetRawText());
        Assert.Equal(HttpStatusCode.Conflict,(await Upload(student,studentPath,id,bytes,"different.png")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await Upload(student,studentPath,Guid.NewGuid(),bytes)).StatusCode);
        using(var content=await student.GetAsync(studentPath+$"/{id:D}/content",ct))
        {
            Assert.Equal(HttpStatusCode.OK,content.StatusCode);Assert.True(content.Headers.CacheControl?.NoStore==true);
            Assert.Equal("image/png",content.Content.Headers.ContentType?.MediaType);
            Assert.Equal(bytes,await content.Content.ReadAsByteArrayAsync(ct));
        }
        var pending=await Require(staff.GetAsync(teacherPath,ct),HttpStatusCode.OK);
        Assert.Equal(JsonValueKind.Null,pending.GetProperty("attachment").ValueKind);
        Assert.False(pending.GetProperty("available").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.GetAsync(teacherPath+$"/{id:D}/content",ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.GetAsync(studentPath+$"/{id:D}/content",ct)).StatusCode);

        var submit=new SubmitNativeAnswerRequest(Guid.NewGuid(),assignment,null,[id]);
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(pupilApi+"submissions",submit with{Answer="text",AttachmentIds=null},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(pupilApi+"submissions",submit with{AttachmentIds=[Guid.NewGuid()]},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.PostAsJsonAsync(pupilApi+"submissions",submit,ct)).StatusCode);
        await Require(student.PostAsJsonAsync(pupilApi+"submissions",submit,ct),HttpStatusCode.Created);
        await Require(student.PostAsJsonAsync(pupilApi+"submissions",submit,ct),HttpStatusCode.OK);
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(pupilApi+"submissions",submit with{Answer="changed"},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(studentPath+$"/{id:D}/remove",new{},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await Upload(student,studentPath,id,bytes)).StatusCode);
        var sealedMeta=await Require(teacher.GetAsync(teacherPath,ct),HttpStatusCode.OK);
        Assert.Equal(submit.SubmissionId,sealedMeta.GetProperty("submissionId").GetGuid());
        Assert.Equal("sealed",sealedMeta.GetProperty("attachment").GetProperty("state").GetString());
        Assert.Equal(file.GetProperty("sha256").GetString(),sealedMeta.GetProperty("attachment").GetProperty("sha256").GetString());
        using(var content=await staff.GetAsync(teacherPath+$"/{id:D}/content",ct))
        {
            Assert.Equal(HttpStatusCode.OK,content.StatusCode);Assert.True(content.Headers.CacheControl?.NoStore==true);
            Assert.Equal("attachment",content.Content.Headers.ContentDisposition?.DispositionType);
            Assert.Equal(bytes,await content.Content.ReadAsByteArrayAsync(ct));
        }
        var list=await Require(student.GetAsync(pupilApi+"assignments",ct),HttpStatusCode.OK);
        var assignmentRow=list.EnumerateArray().Single(r=>r.GetProperty("id").GetGuid()==assignment);
        Assert.Equal(JsonValueKind.Null,assignmentRow.GetProperty("answer").ValueKind);
        Assert.NotEqual(JsonValueKind.Null,assignmentRow.GetProperty("submittedAt").ValueKind);
        Assert.Equal(JsonValueKind.Null,assignmentRow.GetProperty("scorePercent").ValueKind);
        var review=await Require(teacher.GetAsync(teacherApi+$"assignments/{assignment:D}/review",ct),HttpStatusCode.OK);
        Assert.Equal("manual_only",review.GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PostAsJsonAsync(teacherApi+$"assignments/{assignment:D}/evaluation",new{operationId=Guid.NewGuid()},ct)).StatusCode);
        var graded=await Require(teacher.PostAsJsonAsync(teacherApi+"grades",new GradeNativeAnswerRequest(Guid.NewGuid(),assignment,85,"Checked photo"),ct),HttpStatusCode.Created);
        Assert.Equal(85,graded.GetProperty("scorePercent").GetInt32());

        // Removal is logical, leaves accounted reservation and does not
        // change submission or grade. A fresh explicit text-only submit works.
        var assignment2=await Assign();var removed=Guid.NewGuid();
        var path2=pupilApi+$"assignments/{assignment2:D}/attachments";
        await Require(Upload(student,path2,removed,bytes),HttpStatusCode.Created);
        var remove=await Require(student.PostAsync(path2+$"/{removed:D}/remove",null,ct),HttpStatusCode.OK);
        Assert.Equal(JsonValueKind.Null,remove.GetProperty("attachment").ValueKind);
        await Require(student.PostAsync(path2+$"/{removed:D}/remove",null,ct),HttpStatusCode.OK);
        Assert.Equal(HttpStatusCode.Conflict,(await Upload(student,path2,removed,bytes)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsJsonAsync(pupilApi+"submissions",new SubmitNativeAnswerRequest(Guid.NewGuid(),assignment2,null),ct)).StatusCode);
        await Require(student.PostAsJsonAsync(pupilApi+"submissions",new SubmitNativeAnswerRequest(Guid.NewGuid(),assignment2,"Ordinary text"),ct),HttpStatusCode.Created);
        Assert.Equal(2,storage.Count);
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var persisted=await db.NativeHomeworkAssignments.SingleAsync(a=>a.Id==assignment,ct);
            Assert.Equal(id,persisted.SubmissionAttachmentId);Assert.Equal(HomeworkAttachmentBinary.Digest(bytes),persisted.SubmissionAttachmentSha256);
            Assert.Null(persisted.Answer);
            var charged=await db.Database.SqlQuery<long>($"""
                SELECT sum(size_bytes)::bigint AS "Value" FROM platform."NativeHomeworkSubmissionAttachments"
                WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct);
            Assert.Equal(2L*bytes.Length,charged);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherClassAssignments" SET revoked_at=now(),revoked_by={owner.MembershipId},revoked_reason='owner'
                WHERE workspace_id={owner.WorkspaceId} AND id={grant}
                """,ct);
        }
        Assert.Equal(HttpStatusCode.NotFound,(await staff.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await staff.GetAsync(teacherPath+$"/{id:D}/content",ct)).StatusCode);
    }
}
