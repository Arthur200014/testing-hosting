using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Mocks;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.TestAttempts;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa13PupilReportExportIsBoundedFreshAndClassScoped()
    {
        RequireHttpWriteTestDatabase();
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"sa13-report-owner","sa13-report-owner@example.invalid","owner");
        var staff=await SeedAsync(factory,"sa13-report-staff","sa13-report-staff@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"=Synthetic selected pupil",true);
        var groupPupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Other selected group pupil",true);
        var outsider=await SeedStudentAsync(factory,owner.WorkspaceId,"Private outsider pupil",true);
        var blank=await SeedStudentAsync(factory,owner.WorkspaceId,"No lessons",true);
        var grant=Guid.NewGuid();var staffMember=Guid.NewGuid();var group=Guid.NewGuid();var otherGroup=Guid.NewGuid();
        var now=DateTimeOffset.UtcNow;var work=Guid.NewGuid();
        var latestLesson=Guid.NewGuid();var oldestLesson=Guid.NewGuid();var forbiddenLesson=Guid.NewGuid();var futureLesson=Guid.NewGuid();
        var zero=Guid.NewGuid();var missing=Guid.NewGuid();var privateWork=Guid.NewGuid();var imported=Guid.NewGuid();
        var day=DateOnly.FromDateTime(now.ToOffset(TimeSpan.FromHours(3)).DateTime);
        const string pupilCode="SA13-REPORT-PUPIL";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            var peer=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==groupPupil);
            member.ParentName="PRIVATE_PARENT_SENTINEL";member.Notes="PRIVATE_NOTE_SENTINEL";
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("sa13-report-owner",out var normalizedSlug));
            Assert.True(hasher.TryNormalizeCode(pupilCode,out var normalizedCode));
            member.CodeHash=hasher.Hash(normalizedSlug,normalizedCode);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=staffMember,WorkspaceId=owner.WorkspaceId,TeacherUserId=staff.TeacherId,Role="teacher"});
            db.TeacherGroupClasses.AddRange(new TeacherGroupClass{Id=group,WorkspaceId=owner.WorkspaceId,Title="Authorized group",RequestId=Guid.NewGuid(),CreatedAt=now},
                new TeacherGroupClass{Id=otherGroup,WorkspaceId=owner.WorkspaceId,Title="Other group",RequestId=Guid.NewGuid(),CreatedAt=now});
            db.TeacherGroupEnrollments.AddRange(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,GroupClassId=group,MembershipId=pupil,StudentId=member.StudentId,JoinedAt=now},
                new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,GroupClassId=group,MembershipId=groupPupil,StudentId=peer.StudentId,JoinedAt=now},
                new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,GroupClassId=otherGroup,MembershipId=pupil,StudentId=member.StudentId,JoinedAt=now});
            void LessonRow(Guid id,Guid classId,DateTimeOffset at,string legacy,bool includePeer)
            {
                db.Lessons.Add(new Lesson{Id=id,WorkspaceId=owner.WorkspaceId,LegacyLessonId=legacy,LessonAt=at,
                    GroupClassId=classId,CreatedAt=at});
                db.LessonParticipants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,LessonId=id,
                    MembershipId=pupil,StudentId=member.StudentId,ProgramId=member.ProgramId,DurationMinutes=60,
                    TaskNumbers="17",TopicComment="=lesson topic",AttendanceStatus="Present",CreatedAt=at});
                if(includePeer)db.LessonParticipants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,LessonId=id,
                    MembershipId=groupPupil,StudentId=peer.StudentId,ProgramId=peer.ProgramId,DurationMinutes=60,
                    TopicComment="PEER_PRIVATE_TOPIC",AttendanceStatus="Absent",CreatedAt=at});
            }
            for(var i=1;i<=9;i++)LessonRow(i==1?latestLesson:i==9?oldestLesson:Guid.NewGuid(),group,now.AddDays(-i),"export-"+i,true);
            LessonRow(forbiddenLesson,otherGroup,now.AddHours(-2),"other-export",false);
            LessonRow(futureLesson,group,now.AddDays(1),"future-export",true);
            db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=work,WorkspaceId=owner.WorkspaceId,ProgramId=member.ProgramId,
                RequestId=Guid.NewGuid(),Title="=Native topic",Prompt="PRIVATE_PROMPT_SENTINEL",CreatedAt=now.AddDays(-2)});
            NativeHomeworkAssignment Native(Guid id,Guid target,DateTimeOffset at,int? score)=>new(){Id=id,WorkspaceId=owner.WorkspaceId,
                MembershipId=pupil,StudentId=member.StudentId,ProgramId=member.ProgramId,TaskId=work,GroupClassId=target,
                RequestId=Guid.NewGuid(),AssignedAt=at,DeadlineAt=at.AddDays(1),Answer=score.HasValue?"PRIVATE_ANSWER_SENTINEL":null,
                SubmissionId=score.HasValue?Guid.NewGuid():null,SubmittedAt=score.HasValue?at.AddMinutes(2):null,ScorePercent=score,
                TeacherFeedback=score.HasValue?"@teacher feedback":null,GradeRequestId=score.HasValue?Guid.NewGuid():null,GradedAt=score.HasValue?at.AddMinutes(3):null};
            db.NativeHomeworkAssignments.AddRange(Native(zero,group,now.AddHours(-3),0),Native(missing,group,now.AddHours(-2),null),
                Native(privateWork,otherGroup,now.AddHours(-2),100));
            var catalog=new HomeworkCatalogItem{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,ProgramId=member.ProgramId,
                HomeworkId="export-import",TaskNumber=17,Name="@catalog topic",Url="https://private-url.invalid/never-export",
                SortOrder=1,CreatedAt=now.AddDays(-2),IsActive=true};
            db.HomeworkCatalogItems.Add(catalog);
            db.HomeworkAssignments.Add(new HomeworkAssignment{Id=imported,WorkspaceId=owner.WorkspaceId,MembershipId=pupil,
                StudentId=member.StudentId,ProgramId=member.ProgramId,CatalogItemId=catalog.Id,AssignmentRecordId="sa13-report-import",
                HomeworkId=catalog.HomeworkId,TaskNumber=17,Name=catalog.Name,Url=catalog.Url,AssignedAt=now.AddHours(-3),
                DeadlineAt=now.AddHours(3),Status="completed",SubmittedAt=now.AddHours(-1),ScorePercent=80,SchemaVersion="2",LegacyLessonId="export-1"});
            for(var i=1;i<=2;i++)db.HistoricalTestResults.Add(new HistoricalTestResult{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,
                MembershipId=pupil,StudentId=member.StudentId,ProgramId=member.ProgramId,EventId="sa13-report-test-"+i,
                TestId="same-test",TestDate=day.AddDays(-1),TopicId="topic",TopicName="Test topic",TaskNumber=17,
                ScorePercent=i*30,DurationSeconds=60,ServerSubmittedAt=now,SchemaVersion="2"});
            var completed=now.AddDays(-1);
            db.TestAttempts.Add(new TestAttempt{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,MembershipId=pupil,
                StudentId=member.StudentId,ProgramId=member.ProgramId,EventId="sa13-report-live",TestId="same-test",Topic="Test topic",
                TaskNumber=17,Correct=5,Total=5,Percent=100,StartedAt=completed.AddMinutes(-1),CompletedAt=completed,
                DurationSeconds=60,SchemaVersion="1.0",MoscowMonthKey=day.AddDays(-1).ToString("yyyy-MM"),CreatedAt=now});
            db.HistoricalMockResults.Add(new HistoricalMockResult{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,MembershipId=pupil,
                StudentId=member.StudentId,ProgramId=member.ProgramId,EventId="sa13-report-mock",MockId="mock",MockDate=day.AddDays(-1),
                VariantName="Mock",PrimaryScore=4,MaxPrimaryScore=10,ScorePercent=40,ServerSubmittedAt=now,SchemaVersion="2"});
            await db.SaveChangesAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherClassAssignments" (workspace_id,id,teacher_membership_id,group_class_id,created_by,created_at)
                VALUES ({owner.WorkspaceId},{grant},{staffMember},{group},{owner.MembershipId},now())
                """);
        }
        using var main=factory.CreateClient();using var teacher=factory.CreateClient();using var foreign=factory.CreateClient();using var student=factory.CreateClient();
        string Path(Guid id)=>$"/api/v1/teacher/students/{id:D}/report-export";
        Assert.Equal(HttpStatusCode.Unauthorized,(await main.GetAsync(Path(pupil))).StatusCode);
        async Task Sign(HttpClient c,string slug,string email)
        {
            using var response=await LoginAsync(c,slug,email,Password);response.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        await Sign(main,"sa13-report-owner","sa13-report-owner@example.invalid");
        await Sign(teacher,"sa13-report-owner","sa13-report-staff@example.invalid");
        await Sign(foreign,"sa13-report-staff","sa13-report-staff@example.invalid");
        using(var response=await student.PostAsJsonAsync("/api/v1/student-sessions",new{workspace="sa13-report-owner",code=pupilCode}))
        {
            response.EnsureSuccessStatusCode();student.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken);
        }
        Assert.Equal(HttpStatusCode.Forbidden,(await student.GetAsync(Path(pupil))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.GetAsync(Path(pupil))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.GetAsync(Path(outsider))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await main.GetAsync(Path(pupil)+"?from=2020-01-01")).StatusCode);
        async Task<JsonElement> Get(HttpClient c,Guid id)
        {
            using var response=await c.GetAsync(Path(id));response.EnsureSuccessStatusCode();
            Assert.True(response.Headers.CacheControl!.NoStore);
            Assert.Equal("application/json",response.Content.Headers.ContentType!.MediaType);
            var bytes=await response.Content.ReadAsByteArrayAsync();Assert.True(bytes.Length<=PupilReportExport.ByteLimit);
            using var document=JsonDocument.Parse(bytes);var body=document.RootElement.Clone();
            Assert.Equal(id,Assert.Single(body.GetProperty("students").EnumerateArray()).GetProperty("membershipId").GetGuid());
            foreach(var text in new[]{"PRIVATE_PARENT_SENTINEL","PRIVATE_NOTE_SENTINEL","PRIVATE_PROMPT_SENTINEL","PRIVATE_ANSWER_SENTINEL","PEER_PRIVATE_TOPIC","private-url.invalid"})
                Assert.DoesNotContain(text,body.GetRawText());
            return body;
        }
        Guid[] Ids(JsonElement e,string key)=>e.GetProperty(key).EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).ToArray();
        var limited=await Get(teacher,pupil);Assert.True(limited.GetProperty("restricted").GetBoolean());
        var lessonIds=Ids(limited,"lessons");Assert.Equal(8,lessonIds.Length);Assert.Equal(latestLesson,lessonIds[0]);
        Assert.DoesNotContain(oldestLesson,lessonIds);Assert.DoesNotContain(futureLesson,lessonIds);Assert.DoesNotContain(forbiddenLesson,lessonIds);
        Assert.All(limited.GetProperty("lessons").EnumerateArray(),l=>Assert.Equal(pupil,Assert.Single(l.GetProperty("participants").EnumerateArray()).GetProperty("membershipId").GetGuid()));
        Assert.Equal(new[]{imported},Ids(limited,"assignments"));Assert.Equal(new[]{missing,zero},Ids(limited,"nativeAssignments"));
        var rows=limited.GetProperty("nativeAssignments").EnumerateArray().ToArray();
        Assert.Equal(JsonValueKind.Null,rows[0].GetProperty("scorePercent").ValueKind);Assert.Equal(0,rows[1].GetProperty("scorePercent").GetInt32());
        Assert.Equal("@teacher feedback",rows[1].GetProperty("teacherFeedback").GetString());
        foreach(var key in new[]{"tests","liveTests","mocks"})Assert.Empty(limited.GetProperty(key).EnumerateArray());
        var all=await Get(main,pupil);Assert.False(all.GetProperty("restricted").GetBoolean());
        Assert.Contains(forbiddenLesson,Ids(all,"lessons"));Assert.Contains(privateWork,Ids(all,"nativeAssignments"));
        Assert.Equal(2,all.GetProperty("tests").GetArrayLength());Assert.Single(all.GetProperty("liveTests").EnumerateArray());
        Assert.Single(all.GetProperty("mocks").EnumerateArray());
        Assert.Empty((await Get(main,blank)).GetProperty("lessons").EnumerateArray());
        // A subsequent download does not reuse an old export. Same pupil id
        // retained by the browser no longer provides access after revocation.
        using(var response=await main.PostAsync($"/api/v1/teacher/workspace-access/class-assignments/{grant:D}/revoke",null))
            response.EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.GetAsync(Path(pupil))).StatusCode);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            Assert.Equal(3,await db.NativeHomeworkAssignments.CountAsync(x=>x.MembershipId==pupil));
            // Byte cap is independent of row cap, including UTF-8/JSON escape expansion of long comments.
            var largeRows=Enumerable.Range(0,100).Select(_=>new NativeHomeworkAssignment
            {Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,MembershipId=pupil,StudentId=member.StudentId,ProgramId=member.ProgramId,
                TaskId=work,GroupClassId=group,RequestId=Guid.NewGuid(),AssignedAt=now.AddMinutes(-6),DeadlineAt=now.AddHours(1),
                Answer="1",SubmissionId=Guid.NewGuid(),SubmittedAt=now.AddMinutes(-5),ScorePercent=100,GradeRequestId=Guid.NewGuid(),
                GradedAt=now.AddMinutes(-4),TeacherFeedback=new string('Я',2000)}).ToArray();
            db.NativeHomeworkAssignments.AddRange(largeRows);await db.SaveChangesAsync();
            using(var bytes=await main.GetAsync(Path(pupil)))
                Assert.Equal(HttpStatusCode.RequestEntityTooLarge,bytes.StatusCode);
            db.NativeHomeworkAssignments.RemoveRange(largeRows);await db.SaveChangesAsync();
            db.NativeHomeworkAssignments.AddRange(Enumerable.Range(0,PupilReportExport.SourceLimit).Select(i=>new NativeHomeworkAssignment
            {Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,MembershipId=pupil,StudentId=member.StudentId,ProgramId=member.ProgramId,
                TaskId=work,GroupClassId=group,RequestId=Guid.NewGuid(),AssignedAt=now.AddMinutes(-2),DeadlineAt=now.AddHours(1)}));
            await db.SaveChangesAsync();
        }
        using(var large=await main.GetAsync(Path(pupil)))
        {
            Assert.Equal(HttpStatusCode.RequestEntityTooLarge,large.StatusCode);
            Assert.Equal("report_export_too_large",(await large.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        }
        Assert.Equal(HttpStatusCode.NoContent,(await main.PostAsync("/api/v1/teacher-sessions/logout",null)).StatusCode);
        Assert.Contains((await main.GetAsync(Path(pupil))).StatusCode,new[]{HttpStatusCode.Unauthorized,HttpStatusCode.Forbidden});
    }
}
