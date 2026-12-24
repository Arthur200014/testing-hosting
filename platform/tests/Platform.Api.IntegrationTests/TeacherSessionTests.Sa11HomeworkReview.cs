using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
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
    [Fact]
    public async Task Sa11HomeworkReviewPinsNumericVersionAndRequiresExplicitTeacherGrade()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        using var enabled=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["AiGateway:LocalEnabled"]="true"})));
        await using(var scope=enabled.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];
        var slug="sa11-review-"+tag;var other="sa11-review-other-"+tag;
        var owner=await SeedAsync(factory,slug,slug+"@example.invalid","owner");
        var foreign=await SeedAsync(factory,other,other+"@example.invalid","owner");
        var member=await SeedStudentAsync(factory,owner.WorkspaceId,"SA11 first "+tag,true);
        var peer=await SeedStudentAsync(factory,owner.WorkspaceId,"SA11 peer "+tag,true);
        var staffMember=Guid.NewGuid();var classId=Guid.NewGuid();var grant=Guid.NewGuid();
        var code="SA11-A-"+tag;var peerCode="SA11-B-"+tag;
        Guid program;
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalizedSlug));
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==member,ct);
            var p=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==peer,ct);
            Assert.True(hasher.TryNormalizeCode(code,out var normalized));
            Assert.True(hasher.TryNormalizeCode(peerCode,out var normalizedPeer));
            m.CodeHash=hasher.Hash(normalizedSlug,normalized);p.CodeHash=hasher.Hash(normalizedSlug,normalizedPeer);
            program=m.ProgramId;
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=staffMember,WorkspaceId=owner.WorkspaceId,
                TeacherUserId=foreign.TeacherId,Role="teacher"});
            db.TeacherClasses.Add(new TeacherClass{Id=classId,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),
                StudentMembershipId=member,StudentId=m.StudentId,Title="SA11 individual"});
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
        using var t=enabled.CreateClient();using var staff=enabled.CreateClient();using var f=enabled.CreateClient();
        using var pupil=enabled.CreateClient();using var classmate=enabled.CreateClient();
        async Task SignTeacher(HttpClient c,string workspace,string email)
        {
            using var response=await LoginAsync(c,workspace,email,Password);response.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        async Task SignPupil(HttpClient c,string loginCode)
        {
            using var response=await c.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code=loginCode},ct);
            response.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken);
        }
        await SignTeacher(t,slug,slug+"@example.invalid");await SignTeacher(staff,slug,other+"@example.invalid");
        await SignTeacher(f,other,other+"@example.invalid");await SignPupil(pupil,code);await SignPupil(classmate,peerCode);
        static async Task<JsonElement> Require(Task<HttpResponseMessage> request,HttpStatusCode status)
        {
            using var response=await request;Assert.Equal(status,response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        const string api="/api/v1/teacher/homework/native/";
        const string pupilApi="/api/v1/homework/native/";
        var task=(await Require(t.PostAsJsonAsync(api+"tasks",new CreateNativeTaskRequest(Guid.NewGuid(),program,"Numeric","2 + 2"),ct),HttpStatusCode.Created)).GetProperty("id").GetGuid();
        var manualTask=(await Require(t.PostAsJsonAsync(api+"tasks",new CreateNativeTaskRequest(Guid.NewGuid(),program,"Manual","Explain your reasoning"),ct),HttpStatusCode.Created)).GetProperty("id").GetGuid();
        var rubricPath=api+$"tasks/{task:D}/rubrics";
        object Criteria(string answer,string tolerance)=>new{schemaVersion=1,kind="numeric",expectedAnswer=answer,tolerance};
        var publish1=new{requestId=Guid.NewGuid(),expectedVersion=0,rubric=Criteria("4,0","0")};
        var v1=await Require(t.PostAsJsonAsync(rubricPath,publish1,ct),HttpStatusCode.Created);
        Assert.Equal(1,v1.GetProperty("version").GetInt32());
        Assert.Equal("4",v1.GetProperty("rubric").GetProperty("expectedAnswer").GetString());
        var duplicate=await Require(t.PostAsJsonAsync(rubricPath,publish1,ct),HttpStatusCode.OK);
        Assert.Equal(v1.GetRawText(),duplicate.GetRawText());
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(rubricPath,publish1 with{rubric=Criteria("5","0")},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await f.GetAsync(rubricPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await pupil.GetAsync(rubricPath,ct)).StatusCode);

        var assign1=new AssignNativeTaskRequest(Guid.NewGuid(),task,[member],24,IndividualClassId:classId,RubricVersion:1);
        var assignment1=(await Require(t.PostAsJsonAsync(api+"context-assignments",assign1,ct),HttpStatusCode.Created))[0].GetGuid();
        Assert.Equal(assignment1,(await Require(t.PostAsJsonAsync(api+"context-assignments",assign1,ct),HttpStatusCode.OK))[0].GetGuid());
        var a1=api+$"assignments/{assignment1:D}";
        var manual=(await Require(t.PostAsJsonAsync(api+"assignments",
            new AssignNativeTaskRequest(Guid.NewGuid(),manualTask,[member],24),ct),HttpStatusCode.Created))[0].GetGuid();
        var v2=await Require(t.PostAsJsonAsync(rubricPath,new{requestId=Guid.NewGuid(),expectedVersion=1,rubric=Criteria("9","0")},ct),HttpStatusCode.Created);
        Assert.Equal(2,v2.GetProperty("version").GetInt32());
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(api+"context-assignments",assign1 with{RubricVersion=2},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(api+"context-assignments",assign1 with{RubricVersion=null},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await t.PostAsJsonAsync(api+"context-assignments",assign1 with{RequestId=Guid.NewGuid(),TaskId=manualTask},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await t.PostAsJsonAsync(api+"context-assignments",assign1 with{RequestId=Guid.NewGuid(),MembershipIds=[peer]},ct)).StatusCode);
        var metadata=await Require(staff.GetAsync(rubricPath,ct),HttpStatusCode.OK);
        Assert.False(metadata.GetProperty("canPublish").GetBoolean());
        Assert.DoesNotContain("expectedAnswer",metadata.GetRawText(),StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NotFound,(await staff.GetAsync(rubricPath+"/1",ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await staff.PostAsJsonAsync(rubricPath,new{requestId=Guid.NewGuid(),expectedVersion=2,rubric=Criteria("5","0")},ct)).StatusCode);

        var initial=await Require(t.GetAsync(a1+"/review",ct),HttpStatusCode.OK);
        Assert.Equal("unsubmitted",initial.GetProperty("status").GetString());
        Assert.Equal(1,initial.GetProperty("rubricVersion").GetInt32());
        Assert.True(initial.GetProperty("available").GetBoolean());
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(a1+"/evaluation",new{operationId=Guid.NewGuid()},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await f.GetAsync(a1+"/review",ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await pupil.GetAsync(a1+"/review",ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await pupil.PostAsJsonAsync(a1+"/evaluation",new{operationId=Guid.NewGuid()},ct)).StatusCode);
        var sub1=Guid.NewGuid();var answer=new SubmitNativeAnswerRequest(sub1,assignment1,"4");
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.PostAsJsonAsync(pupilApi+"submissions",answer,ct)).StatusCode);
        await Require(pupil.PostAsJsonAsync(pupilApi+"submissions",answer,ct),HttpStatusCode.Created);
        var operation=new{operationId=Guid.NewGuid()};
        var first=await Require(staff.PostAsJsonAsync(a1+"/evaluation",operation,ct),HttpStatusCode.Accepted);
        var evaluation=first.GetProperty("requestId").GetGuid();
        Assert.Equal(evaluation,(await Require(t.PostAsJsonAsync(a1+"/evaluation",operation,ct),HttpStatusCode.OK)).GetProperty("requestId").GetGuid());
        async Task<JsonElement> WaitReady(string path)
        {
            for(int i=0;i<60;i++)
            {
                var response=await Require(t.GetAsync(path+"/review",ct),HttpStatusCode.OK);
                if(response.GetProperty("status").GetString()=="evaluated")return response;
                Assert.Contains(response.GetProperty("status").GetString(),new[]{"queued","running"});
                await Task.Delay(150,ct);
            }
            throw new InvalidOperationException("Synthetic local evaluator did not complete.");
        }
        var result1=await WaitReady(a1);
        var receipt=result1.GetProperty("request");
        Assert.Equal(evaluation,receipt.GetProperty("id").GetGuid());
        Assert.Equal(sub1,receipt.GetProperty("submissionId").GetGuid());
        Assert.Equal(1,receipt.GetProperty("rubricVersion").GetInt32());
        Assert.Equal("4",result1.GetProperty("rubric").GetProperty("expectedAnswer").GetString());
        Assert.Equal(100,receipt.GetProperty("evidence").GetProperty("suggestedScorePercent").GetInt32());
        Assert.Equal(NumericHomeworkEvaluator.AnswerSha256("4"),receipt.GetProperty("inputSha256").GetString());
        Assert.Equal("local-deterministic",receipt.GetProperty("provider").GetString());
        var studentList=await Require(pupil.GetAsync(pupilApi+"assignments",ct),HttpStatusCode.OK);
        Assert.DoesNotContain("rubric",studentList.GetRawText(),StringComparison.Ordinal);
        Assert.DoesNotContain("expectedAnswer",studentList.GetRawText(),StringComparison.Ordinal);
        Assert.DoesNotContain("evidence",studentList.GetRawText(),StringComparison.Ordinal);
        var studentRow=studentList.EnumerateArray().Single(r=>r.GetProperty("id").GetGuid()==assignment1);
        Assert.Equal(JsonValueKind.Null,studentRow.GetProperty("scorePercent").ValueKind);
        Assert.Equal(JsonValueKind.Null,studentRow.GetProperty("gradedAt").ValueKind);
        // The grade writer cannot accept a fabricated/stale evaluation, and
        // accepting a valid suggestion with a mismatched score is rejected.
        var final=new GradeNativeAnswerRequest(Guid.NewGuid(),assignment1,73,"Teacher considered reasoning",evaluation,"overridden");
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(api+"grades",final with{EvaluationId=Guid.NewGuid()},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(api+"grades",final with{Decision="accepted"},ct)).StatusCode);
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var saved=await db.NativeHomeworkAssignments.SingleAsync(a=>a.Id==assignment1,ct);
            Assert.Null(saved.ScorePercent);Assert.Null(saved.GradeRequestId);Assert.Null(saved.GradedAt);Assert.Null(saved.TeacherFeedback);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherClassAssignments" SET revoked_at=now(),revoked_by={owner.MembershipId},revoked_reason='owner'
                WHERE workspace_id={owner.WorkspaceId} AND id={grant}
                """,ct);
        }
        Assert.Equal(HttpStatusCode.NotFound,(await staff.GetAsync(a1+"/review",ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await staff.PostAsJsonAsync(a1+"/evaluation",operation,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await staff.PostAsJsonAsync(api+"grades",final,ct)).StatusCode);
        var graded=await Require(t.PostAsJsonAsync(api+"grades",final,ct),HttpStatusCode.Created);
        Assert.Equal(73,graded.GetProperty("scorePercent").GetInt32());
        await Require(t.PostAsJsonAsync(api+"grades",final,ct),HttpStatusCode.OK);
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(api+"grades",final with{Decision="accepted"},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(api+"grades",final with{Decision=null,EvaluationId=null},ct)).StatusCode);
        var reviewed=await Require(t.GetAsync(a1+"/review",ct),HttpStatusCode.OK);
        Assert.Equal("graded",reviewed.GetProperty("status").GetString());
        Assert.Equal("overridden",reviewed.GetProperty("decision").GetProperty("decision").GetString());
        Assert.Equal(evaluation,reviewed.GetProperty("decision").GetProperty("evaluationId").GetGuid());
        Assert.Equal(73,reviewed.GetProperty("decision").GetProperty("scorePercent").GetInt32());

        // A newly assigned v2 uses v2, not the old result for the same pupil.
        var assignment2=(await Require(t.PostAsJsonAsync(api+"context-assignments",assign1 with{RequestId=Guid.NewGuid(),RubricVersion=2},ct),HttpStatusCode.Created))[0].GetGuid();
        await Require(pupil.PostAsJsonAsync(pupilApi+"submissions",new SubmitNativeAnswerRequest(Guid.NewGuid(),assignment2,"4"),ct),HttpStatusCode.Created);
        var a2=api+$"assignments/{assignment2:D}";
        var op2=new{operationId=Guid.NewGuid()};
        var second=await Require(t.PostAsJsonAsync(a2+"/evaluation",op2,ct),HttpStatusCode.Accepted);
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(a2+"/evaluation",operation,ct)).StatusCode);
        var result2=await WaitReady(a2);
        Assert.Equal(2,result2.GetProperty("rubricVersion").GetInt32());
        Assert.Equal(0,result2.GetProperty("request").GetProperty("evidence").GetProperty("suggestedScorePercent").GetInt32());
        var accepted=new GradeNativeAnswerRequest(Guid.NewGuid(),assignment2,0,null,second.GetProperty("requestId").GetGuid(),"accepted");
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(api+"grades",accepted with{EvaluationId=evaluation},ct)).StatusCode);
        await Require(t.PostAsJsonAsync(api+"grades",accepted,ct),HttpStatusCode.Created);
        // Original manual-only path remains exactly the same.
        await Require(pupil.PostAsJsonAsync(pupilApi+"submissions",new SubmitNativeAnswerRequest(Guid.NewGuid(),manual,"My reasoning"),ct),HttpStatusCode.Created);
        var mPath=api+$"assignments/{manual:D}";
        Assert.Equal("manual_only",(await Require(t.GetAsync(mPath+"/review",ct),HttpStatusCode.OK)).GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.Conflict,(await t.PostAsJsonAsync(mPath+"/evaluation",new{operationId=Guid.NewGuid()},ct)).StatusCode);
        var manualGrade=new GradeNativeAnswerRequest(Guid.NewGuid(),manual,86,"Manual review");
        await Require(t.PostAsJsonAsync(api+"grades",manualGrade,ct),HttpStatusCode.Created);
        await Require(t.PostAsJsonAsync(api+"grades",manualGrade,ct),HttpStatusCode.OK);
        Assert.Equal(JsonValueKind.Null,(await Require(t.GetAsync(mPath+"/review",ct),HttpStatusCode.OK)).GetProperty("decision").ValueKind);

        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."NativeHomeworkAiChecks" WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."NativeHomeworkReviewDecisions" WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct));
        }
    }
}

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa11HomeworkReviewLegacyStaffOwnsOnlyNewlyCreatedTemplates()
    {
        RequireHttpWriteTestDatabase();
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync();
        var tag=Guid.NewGuid().ToString("N")[..10];
        var slug="sa11-legacy-"+tag;var staffSlug="sa11-author-"+tag;
        var owner=await SeedAsync(factory,slug,slug+"@example.invalid","owner");
        var staffUser=await SeedAsync(factory,staffSlug,staffSlug+"@example.invalid","owner");
        var program=await SeedProgramAsync(factory,owner.WorkspaceId);
        var member=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=owner.WorkspaceId,
                TeacherUserId=staffUser.TeacherId,Role="teacher"});
            await db.SaveChangesAsync();
        }
        using var ownerClient=factory.CreateClient();using var staff=factory.CreateClient();
        async Task Login(HttpClient c,string email)
        {
            using var response=await LoginAsync(c,slug,email,Password);response.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        await Login(ownerClient,slug+"@example.invalid");await Login(staff,staffSlug+"@example.invalid");
        const string tasks="/api/v1/teacher/homework/native/tasks";
        var old=new CreateNativeTaskRequest(Guid.NewGuid(),program,"Old template","Existing");
        using var madeOld=await ownerClient.PostAsJsonAsync(tasks,old);
        Assert.Equal(HttpStatusCode.Created,madeOld.StatusCode);
        var oldId=(await madeOld.Content.ReadFromJsonAsync<NativeTaskView>())!.Id;
        // Exact old request remains readable/idempotent in legacy mode but
        // does not bestow task ownership or rubric publishing privileges.
        using var oldRepeat=await staff.PostAsJsonAsync(tasks,old);
        Assert.Equal(HttpStatusCode.OK,oldRepeat.StatusCode);
        Assert.Equal(oldId,(await oldRepeat.Content.ReadFromJsonAsync<NativeTaskView>())!.Id);
        var input=new{requestId=Guid.NewGuid(),expectedVersion=0,rubric=new{schemaVersion=1,kind="numeric",expectedAnswer="4",tolerance="0"}};
        Assert.Equal(HttpStatusCode.NotFound,(await staff.PostAsJsonAsync(tasks+$"/{oldId:D}/rubrics",input)).StatusCode);
        var fresh=old with{RequestId=Guid.NewGuid(),Title="New staff template"};
        using var made=await staff.PostAsJsonAsync(tasks,fresh);
        Assert.Equal(HttpStatusCode.Created,made.StatusCode);
        var newId=(await made.Content.ReadFromJsonAsync<NativeTaskView>())!.Id;
        using var repeat=await staff.PostAsJsonAsync(tasks,fresh);
        Assert.Equal(HttpStatusCode.OK,repeat.StatusCode);
        Assert.Equal(newId,(await repeat.Content.ReadFromJsonAsync<NativeTaskView>())!.Id);
        Assert.Equal(HttpStatusCode.Created,(await staff.PostAsJsonAsync(tasks+$"/{newId:D}/rubrics",input)).StatusCode);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(member,await db.Database.SqlQuery<Guid>($"""
                SELECT teacher_membership_id AS "Value" FROM platform."TeacherNativeTaskOwners"
                WHERE workspace_id={owner.WorkspaceId} AND task_id={newId}
                """).SingleAsync());
            Assert.False(await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."TeacherNativeTaskOwners"
                    WHERE workspace_id={owner.WorkspaceId} AND task_id={oldId}) AS "Value"
                """).SingleAsync());
        }
    }
}
