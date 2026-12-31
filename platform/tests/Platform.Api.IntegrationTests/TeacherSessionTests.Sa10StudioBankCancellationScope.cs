using System.Net;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioBankCancellationRevokedRestrictedTeacherCannotWithdrawOwnerCan()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await RequireActualStudioFixtureDatabase(db,ct);await db.Database.MigrateAsync(ct);
        }
        var tag=Guid.NewGuid().ToString("N")[..10];var slug="bank-cancel-owner-"+tag;var foreign="bank-cancel-teacher-"+tag;
        var owner=await SeedAsync(factory,slug,slug+"@example.invalid","owner");
        var instructorUser=await SeedAsync(factory,foreign,foreign+"@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Synthetic cancellation learner",true);
        var instructor=Guid.NewGuid();var group=Guid.NewGuid();var grant=Guid.NewGuid();var task=Guid.NewGuid();
        var code="CANCEL-SCOPE-"+tag;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=instructor,WorkspaceId=owner.WorkspaceId,TeacherUserId=instructorUser.TeacherId,Role="teacher"});
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),Title="Cancellation scope"});
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil,ct);
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalizedSlug));Assert.True(hasher.TryNormalizeCode(code,out var normalizedCode));
            m.CodeHash=hasher.Hash(normalizedSlug,normalizedCode);
            db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,GroupClassId=group,MembershipId=pupil,StudentId=m.StudentId});
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherClassAssignments"(workspace_id,id,teacher_membership_id,group_class_id,created_by,created_at)
                VALUES({owner.WorkspaceId},{grant},{instructor},{group},{owner.MembershipId},now())
                """,ct);
            await using var tx=await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision)
                VALUES({owner.WorkspaceId},{task},'qa',{tag},1)
                """,ct);
            var statement=JsonSerializer.Serialize(new[]{new{type="text",text="Решите пример."}});
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic,difficulty,statement,answer_kind,content_digest)
                VALUES({owner.WorkspaceId},{task},1,'ОГЭ','Математика',13,'QA','','basic',CAST({statement} AS jsonb),'exact',{new string('a',64)})
                """,ct);
            var answer=JsonSerializer.Serialize(new{kind="exact",accepted=new[]{"2"}});
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
                VALUES({owner.WorkspaceId},{task},1,CAST({answer} AS jsonb),'[]'::jsonb)
                """,ct);
            await tx.CommitAsync(ct);
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{{"Studio:BankAssessmentEnabled","true"}})));
        using var admin=host.CreateClient();using var teacher=host.CreateClient();using var pupilClient=host.CreateClient();
        async Task SignInTeacher(HttpClient c,string email)
        {
            using var response=await LoginAsync(c,slug,email,Password);response.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        await SignInTeacher(admin,slug+"@example.invalid");await SignInTeacher(teacher,foreign+"@example.invalid");
        using(var response=await pupilClient.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code,persistent=true},ct))
        {
            response.EnsureSuccessStatusCode();
            pupilClient.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken);
            var jwt=new JwtSecurityTokenHandler().ReadJwtToken(pupilClient.DefaultRequestHeaders.Authorization.Parameter!);
            Assert.True(StudentCabinetReadIdentity.TryCreate(new ClaimsPrincipal(new ClaimsIdentity(jwt.Claims,"Bearer")),out _));
        }
        async Task<JsonElement> Require(Task<HttpResponseMessage> request,HttpStatusCode status)
        {
            using var response=await request;var raw=await response.Content.ReadAsStringAsync(ct);
            Assert.True(response.StatusCode==status,$"Expected {status}, actual {response.StatusCode}: {raw}");
            return JsonSerializer.Deserialize<JsonElement>(raw);
        }
        const string comp="/api/v1/teacher/studio/compositions";
        var plan=new{schemaVersion=1,title="Scoped bank lesson",minutes=1,steps=new[]{new{id="bank",minutes=1,kind="practice-task",taskId=task,revision=1}}};
        var preview=await Require(teacher.PostAsJsonAsync(comp+"/preview",plan,ct),HttpStatusCode.OK);
        var lesson=Guid.NewGuid();var assignment=Guid.NewGuid();
        await Require(teacher.PutAsJsonAsync($"{comp}/{lesson:D}/draft",new{expectedRevision=0,definition=plan,
            expectedDocumentSha256=preview.GetProperty("documentSha256").GetString(),reviewed=true},ct),HttpStatusCode.Created);
        await Require(teacher.PostAsJsonAsync($"/api/v1/teacher/studio/lessons/{lesson:D}/publish",new{expectedRevision=1},ct),HttpStatusCode.OK);
        var path=$"/api/v1/teacher/studio/assignments/{assignment:D}";
        await Require(teacher.PutAsJsonAsync(path,new{studioLessonId=lesson,version=1,classKind="group",classId=group,recipientMembershipId=pupil},ct),HttpStatusCode.Created);
        var active=await Require(teacher.PutAsJsonAsync(path+"/bank-assessment",new{reviewed=true,pins=new[]{new{taskId=task,revision=1}}},ct),HttpStatusCode.OK);
        Assert.True(active.GetProperty("canCancel").GetBoolean());
        var solution=$"/api/v1/student/practice/tasks/{task:D}/solution?revision=1";
        Assert.Equal(HttpStatusCode.NotFound,(await pupilClient.GetAsync(solution,ct)).StatusCode);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherClassAssignments" SET revoked_at=now(),revoked_by={owner.MembershipId},revoked_reason='owner'
                WHERE workspace_id={owner.WorkspaceId} AND id={grant}
                """,ct);
        }
        var op=Guid.NewGuid();var request=new{operationId=op,reason="class_changed"};
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PostAsJsonAsync(path+"/bank-assessment/cancel",request,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await pupilClient.GetAsync(solution,ct)).StatusCode);
        var cancelled=await Require(admin.PostAsJsonAsync(path+"/bank-assessment/cancel",request,ct),HttpStatusCode.OK);
        Assert.Equal(owner.MembershipId,cancelled.GetProperty("cancelledByMembershipId").GetGuid());
        Assert.Equal(HttpStatusCode.OK,(await pupilClient.GetAsync(solution,ct)).StatusCode);
    }
}
