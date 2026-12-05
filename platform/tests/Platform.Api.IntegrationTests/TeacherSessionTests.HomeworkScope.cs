using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task AssignedHomeworkShadowScopesAnswersResultsAndGradeBeforeIdempotency()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"hw-scope-north","hw-scope-north@example.invalid","owner");
        var south=await SeedAsync(factory,"hw-scope-south","hw-scope-south@example.invalid","teacher");
        var member=Guid.NewGuid();
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Same pupil two classes",true);
        var approved=await SeedStudentAsync(factory,north.WorkspaceId,"Approved pupil",true);
        var pending=await SeedStudentAsync(factory,north.WorkspaceId,"Pending pupil",true);
        var foreign=await SeedStudentAsync(factory,south.WorkspaceId,"Foreign pupil",true);
        Guid first=Guid.NewGuid(),other=Guid.NewGuid(),group=Guid.NewGuid();
        Guid lesson=Guid.NewGuid(),otherLesson=Guid.NewGuid(),groupLesson=Guid.NewGuid();
        Guid a1=Guid.NewGuid(),a2=Guid.NewGuid(),unlinked=Guid.NewGuid(),mismatch=Guid.NewGuid(),
            groupA=Guid.NewGuid(),pendingA=Guid.NewGuid(),notParticipant=Guid.NewGuid(),foreignA=Guid.NewGuid();
        Guid import1=Guid.NewGuid(),importOther=Guid.NewGuid(),importNone=Guid.NewGuid(),
            importWrong=Guid.NewGuid(),importForeign=Guid.NewGuid();
        var submissionIds=new Dictionary<Guid,Guid>();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var pupils=await db.WorkspaceStudentMemberships.Where(m=>new[]{pupil,approved,pending,foreign}.Contains(m.Id)).ToDictionaryAsync(m=>m.Id);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,
                TeacherUserId=south.TeacherId,Role="teacher"});
            var now=DateTimeOffset.UtcNow;
            db.TeacherClasses.AddRange(new[]{first,other}.Select(id=>new TeacherClass{Id=id,WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),StudentMembershipId=pupil,StudentId=pupils[pupil].StudentId,Title="Synthetic class"}));
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=north.WorkspaceId,RequestId=Guid.NewGuid(),Title="Synthetic group"});
            db.TeacherGroupEnrollments.AddRange(new[]{approved,pending,pupil}.Select(id=>new TeacherGroupEnrollment{
                Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,GroupClassId=group,MembershipId=id,
                StudentId=pupils[id].StudentId,IsApproved=id!=pending}));
            Lesson MakeLesson(Guid id,Guid? i,Guid? g,Guid who)
            {
                var m=pupils[who];
                return new Lesson{Id=id,WorkspaceId=north.WorkspaceId,LegacyLessonId="synthetic-"+id.ToString("N"),
                    LessonAt=now,CreatedAt=now,IndividualClassId=i,GroupClassId=g,Participants=[
                        new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,LessonId=id,
                            MembershipId=who,StudentId=m.StudentId,ProgramId=m.ProgramId,DurationMinutes=60,
                            AttendanceStatus="Unknown",CreatedAt=now}]};
            }
            db.Lessons.AddRange(MakeLesson(lesson,first,null,pupil),MakeLesson(otherLesson,other,null,pupil),
                MakeLesson(groupLesson,null,group,approved));
            var tasks=pupils.Values.Select(m=>new {m.WorkspaceId,m.ProgramId}).Distinct().ToDictionary(
                m=>(m.WorkspaceId,m.ProgramId),m=>new NativeHomeworkTask{Id=Guid.NewGuid(),WorkspaceId=m.WorkspaceId,
                    ProgramId=m.ProgramId,RequestId=Guid.NewGuid(),Title="Synthetic task",Prompt="Solve",CreatedAt=now});
            db.NativeHomeworkTasks.AddRange(tasks.Values);
            NativeHomeworkAssignment Native(Guid id,Guid who,Guid? i=null,Guid? g=null,Guid? l=null)
            {
                var m=pupils[who];
                return new(){Id=id,WorkspaceId=m.WorkspaceId,ProgramId=m.ProgramId,MembershipId=who,StudentId=m.StudentId,
                    TaskId=tasks[(m.WorkspaceId,m.ProgramId)].Id,RequestId=Guid.NewGuid(),IndividualClassId=i,
                    GroupClassId=g,LessonId=l,AssignedAt=now,DeadlineAt=now.AddDays(1),Answer="Synthetic answer",
                    SubmissionId=Guid.NewGuid(),SubmittedAt=now};
            }
            db.NativeHomeworkAssignments.AddRange(Native(a1,pupil,first,l:lesson),Native(a2,pupil,other,l:otherLesson),
                Native(unlinked,pupil),Native(mismatch,pupil,first,l:otherLesson),Native(groupA,approved,g:group,l:groupLesson),
                Native(pendingA,pending,g:group),Native(notParticipant,pupil,g:group,l:groupLesson),Native(foreignA,foreign));
            HomeworkAssignment Imported(Guid id,Guid who,Guid? l)
            {
                var m=pupils[who];
                var row=new HomeworkAssignment{Id=id,WorkspaceId=m.WorkspaceId,MembershipId=who,StudentId=m.StudentId,
                    ProgramId=m.ProgramId,AssignmentRecordId="synthetic-"+id.ToString("N"),HomeworkId="synthetic",
                    TaskNumber=1,Name="Synthetic imported",Url="https://example.invalid/homework",
                    AssignedAt=now,DeadlineAt=now.AddDays(1),SubmittedAt=now,Status="submitted",ScorePercent=80,
                    LegacyLessonId=l.HasValue?"synthetic-"+l.Value.ToString("N"):null,SchemaVersion="synthetic"};
                var submission=Guid.NewGuid();
                submissionIds.Add(id,submission);
                db.HomeworkSubmissions.Add(new HomeworkSubmission{Id=submission,WorkspaceId=m.WorkspaceId,
                    AssignmentId=id,MembershipId=who,StudentId=m.StudentId,ProgramId=m.ProgramId,
                    EventId="synthetic-"+submission.ToString("N"),ScorePercent=80,DurationSeconds=60,
                    CompletedAt=now,CreatedAt=now,SchemaVersion="synthetic"});
                return row;
            }
            db.HomeworkAssignments.AddRange(Imported(import1,pupil,lesson),Imported(importOther,pupil,otherLesson),
                Imported(importNone,pupil,null),Imported(importWrong,pending,groupLesson),Imported(importForeign,foreign,lesson));
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true"})));
        using var client=host.CreateClient();
        const string shadow="/api/v1/teacher/access-shadow/";
        const string grants="/api/v1/teacher/workspace-access/class-assignments";
        async Task<string> SignIn(string slug,string email)
        {
            client.DefaultRequestHeaders.Authorization=null;
            var res=await LoginAsync(client,slug,email,Password);
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            return (await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        }
        void Use(string token)=>client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        var owner=await SignIn("hw-scope-north","hw-scope-north@example.invalid");
        var teacher=await SignIn("hw-scope-north","hw-scope-south@example.invalid");
        var foreignToken=await SignIn("hw-scope-south","hw-scope-south@example.invalid");
        async Task Expect(string kind,Guid[] allowed,params Guid[] denied)
        {
            var res=await client.GetAsync(shadow+kind);
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            Assert.True(res.Headers.CacheControl!.NoStore);
            Assert.Equal(allowed.Order(),(await res.Content.ReadFromJsonAsync<JsonElement[]>())!.Select(r=>r.GetProperty("id").GetGuid()).Order());
            foreach(var id in allowed)
                Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(shadow+kind+"/"+id)).StatusCode);
            foreach(var id in denied)
                Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(shadow+kind+"/"+id)).StatusCode);
        }
        var gradeId=Guid.NewGuid();
        Task<HttpResponseMessage> Grade(Guid id,Guid request)=>client.PostAsJsonAsync(shadow+"native-homework/grade",
            new{requestId=request,assignmentId=id,scorePercent=83,feedback="Synthetic graded"});
        Use(teacher);
        await Expect("native-homework",[],a1,a2,foreignA);
        Assert.Equal(HttpStatusCode.NotFound,(await Grade(a1,gradeId)).StatusCode);
        Use(owner);
        var grant1=Guid.NewGuid();var grant2=Guid.NewGuid();
        async Task Grant(Guid request,string kind,Guid id)
        {
            Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(grants,new{
                requestId=request,teacherMembershipId=member,classKind=kind,classId=id})).StatusCode);
        }
        await Grant(grant1,"individual",first);await Grant(grant2,"group",group);
        await Expect("native-homework",[a1,a2,unlinked,mismatch,groupA,pendingA,notParticipant],foreignA);
        await Expect("imported-homework",[import1,importOther,importNone,importWrong],importForeign);
        Use(teacher);
        await Expect("native-homework",[a1,groupA],a2,unlinked,mismatch,pendingA,notParticipant,foreignA);
        await Expect("imported-homework",[import1],importOther,importNone,importWrong,importForeign);
        await Expect("homework-submissions",[submissionIds[import1]],submissionIds[importOther],
            submissionIds[importNone],submissionIds[importWrong],submissionIds[importForeign]);
        foreach(var denied in new[]{a2,unlinked,mismatch,pendingA,notParticipant,foreignA})
            Assert.Equal(HttpStatusCode.NotFound,(await Grade(denied,Guid.NewGuid())).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await Grade(a1,gradeId)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Grade(a1,gradeId)).StatusCode);
        Use(foreignToken);
        await Expect("native-homework",[],a1,foreignA);
        Assert.Equal(HttpStatusCode.NotFound,(await Grade(a1,gradeId)).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(grants+"/"+grant1+"/revoke",null)).StatusCode);
        Use(teacher);
        // Even a previously successful request ID cannot bypass revoked scope.
        Assert.Equal(HttpStatusCode.NotFound,(await Grade(a1,gradeId)).StatusCode);
        await Expect("native-homework",[groupA],a1);
        await Expect("imported-homework",[],import1);
        await Expect("homework-submissions",[],submissionIds[import1]);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(83,await db.NativeHomeworkAssignments.Where(a=>a.Id==a1).Select(a=>a.ScorePercent).SingleAsync());
            Assert.Equal(1,await db.NativeHomeworkAssignments.CountAsync(a=>a.ScorePercent!=null));
            await db.TeacherGroupEnrollments.Where(e=>e.GroupClassId==group&&e.MembershipId==approved)
                .ExecuteUpdateAsync(s=>s.SetProperty(e=>e.IsApproved,false));
        }
        Assert.Equal(HttpStatusCode.NotFound,(await Grade(groupA,Guid.NewGuid())).StatusCode);
        using var disabled=factory.CreateClient();
        disabled.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        Assert.Equal(HttpStatusCode.NotFound,(await disabled.GetAsync(shadow+"native-homework")).StatusCode);
    }
}
