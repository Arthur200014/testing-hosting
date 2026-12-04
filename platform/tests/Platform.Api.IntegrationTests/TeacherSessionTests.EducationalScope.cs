using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task AssignedEducationalShadowScopesListsAndDetailsWithoutLeakingOtherLessonsOrPupils()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"edu-north","edu-north@example.invalid","owner");
        var south=await SeedAsync(factory,"edu-south","edu-south@example.invalid","teacher");
        var member=Guid.NewGuid();
        var p1=await SeedStudentAsync(factory,north.WorkspaceId,"Assigned individual",true);
        var p2=await SeedStudentAsync(factory,north.WorkspaceId,"Approved group",true);
        var pending=await SeedStudentAsync(factory,north.WorkspaceId,"Pending group",true);
        var foreignPupil=await SeedStudentAsync(factory,south.WorkspaceId,"Foreign pupil",true);
        Guid individual=Guid.NewGuid(),otherClass=Guid.NewGuid(),group=Guid.NewGuid(),foreignClass=Guid.NewGuid();
        Guid lesson1=Guid.NewGuid(),lesson2=Guid.NewGuid(),otherLesson=Guid.NewGuid(),
            unlinked=Guid.NewGuid(),mixed=Guid.NewGuid(),foreignLesson=Guid.NewGuid(),empty=Guid.NewGuid();
        Guid rule1=Guid.NewGuid(),rule2=Guid.NewGuid(),otherRule=Guid.NewGuid(),foreignRule=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var pupils=await db.WorkspaceStudentMemberships.Where(m=>new[]{p1,p2,pending,foreignPupil}.Contains(m.Id)).ToDictionaryAsync(m=>m.Id);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,
                TeacherUserId=south.TeacherId,Role="teacher"});
            TeacherClass Individual(Guid id,Guid workspace,Guid pupil)=>new(){Id=id,WorkspaceId=workspace,RequestId=Guid.NewGuid(),
                StudentMembershipId=pupil,StudentId=pupils[pupil].StudentId,Title="Synthetic class"};
            // Same pupil in another teacher's class must not authorize its lessons.
            db.TeacherClasses.AddRange(Individual(individual,north.WorkspaceId,p1),
                Individual(otherClass,north.WorkspaceId,p1),Individual(foreignClass,south.WorkspaceId,foreignPupil));
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=north.WorkspaceId,RequestId=Guid.NewGuid(),Title="Synthetic group"});
            db.TeacherGroupEnrollments.AddRange(new[]{p2,pending}.Select(id=>new TeacherGroupEnrollment{
                Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,GroupClassId=group,MembershipId=id,
                StudentId=pupils[id].StudentId,IsApproved=id==p2}));
            TeacherScheduleRule Rule(Guid id,Guid workspace,Guid? i,Guid? g)=>new(){Id=id,WorkspaceId=workspace,
                RequestId=Guid.NewGuid(),IndividualClassId=i,GroupClassId=g,DaysMask=1,StartMinute=600,
                DurationMinutes=60,TimeZoneId="UTC"};
            db.TeacherScheduleRules.AddRange(Rule(rule1,north.WorkspaceId,individual,null),
                Rule(rule2,north.WorkspaceId,null,group),Rule(otherRule,north.WorkspaceId,otherClass,null),
                Rule(foreignRule,south.WorkspaceId,foreignClass,null));
            Lesson MakeLesson(Guid id,Guid workspace,Guid? i,Guid? g,params Guid[] ids)
            {
                var lesson=new Lesson{Id=id,WorkspaceId=workspace,LegacyLessonId="synthetic-"+id.ToString("N"),
                    LessonAt=DateTimeOffset.UtcNow,CreatedAt=DateTimeOffset.UtcNow,IndividualClassId=i,GroupClassId=g};
                foreach(var pid in ids)
                {
                    var p=pupils[pid];
                    lesson.Participants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=workspace,LessonId=id,
                        MembershipId=pid,StudentId=p.StudentId,ProgramId=p.ProgramId,DurationMinutes=60,AttendanceStatus="Unknown",
                        CreatedAt=DateTimeOffset.UtcNow});
                }
                return lesson;
            }
            db.Lessons.AddRange(MakeLesson(lesson1,north.WorkspaceId,individual,null,p1),
                MakeLesson(lesson2,north.WorkspaceId,null,group,p2),
                MakeLesson(otherLesson,north.WorkspaceId,otherClass,null,p1),
                MakeLesson(unlinked,north.WorkspaceId,null,null,p1),
                MakeLesson(mixed,north.WorkspaceId,null,group,p2,pending),
                MakeLesson(empty,north.WorkspaceId,null,group),
                MakeLesson(foreignLesson,south.WorkspaceId,foreignClass,null,foreignPupil));
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true"})));
        using var client=host.CreateClient();
        const string shadow="/api/v1/teacher/access-shadow/";
        const string assignments="/api/v1/teacher/workspace-access/class-assignments";
        async Task<string> SignIn(string slug,string email)
        {
            client.DefaultRequestHeaders.Authorization=null;
            var res=await LoginAsync(client,slug,email,Password);
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            return (await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        }
        void Use(string token)=>client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        Assert.Equal(HttpStatusCode.Unauthorized,(await client.GetAsync(shadow+"lessons")).StatusCode);
        var owner=await SignIn("edu-north","edu-north@example.invalid");
        var teacher=await SignIn("edu-north","edu-south@example.invalid");
        var otherWorkspace=await SignIn("edu-south","edu-south@example.invalid");
        async Task Expect(string kind,Guid[] allowed,params Guid[] denied)
        {
            var response=await client.GetAsync(shadow+kind);
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.True(response.Headers.CacheControl!.NoStore);
            var rows=(await response.Content.ReadFromJsonAsync<JsonElement[]>())!;
            Assert.Equal(allowed.Order(),rows.Select(x=>x.GetProperty("id").GetGuid()).Order());
            foreach(var id in allowed)
                Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(shadow+kind+"/"+id)).StatusCode);
            foreach(var id in denied)
                Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(shadow+kind+"/"+id)).StatusCode);
        }
        Use(teacher);
        await Expect("lessons",[],lesson1,lesson2,foreignLesson);
        await Expect("rules",[],rule1,rule2);
        await Expect("pupils",[],p1,p2,foreignPupil);
        Use(owner);
        var grant1=Guid.NewGuid();var grant2=Guid.NewGuid();
        async Task Grant(Guid request,string kind,Guid id)
        {
            var r=await client.PostAsJsonAsync(assignments,new{requestId=request,teacherMembershipId=member,classKind=kind,classId=id});
            Assert.Equal(HttpStatusCode.Created,r.StatusCode);
        }
        await Grant(grant1,"individual",individual);await Grant(grant2,"group",group);
        await Expect("lessons",[lesson1,lesson2,otherLesson,unlinked,mixed,empty],foreignLesson);
        await Expect("pupils",[p1,p2,pending],foreignPupil);
        await Expect("rules",[rule1,rule2,otherRule],foreignRule);
        Use(teacher);
        await Expect("lessons",[lesson1,lesson2],otherLesson,unlinked,mixed,empty,foreignLesson);
        await Expect("pupils",[p1,p2],pending,foreignPupil);
        await Expect("rules",[rule1,rule2],otherRule,foreignRule);
        var pupilJson=await client.GetFromJsonAsync<JsonElement>(shadow+"pupils/"+p1);
        Assert.Equal(new[]{"id","name","program"},pupilJson.EnumerateObject().Select(x=>x.Name).Order());
        Use(otherWorkspace);
        await Expect("lessons",[],lesson1,lesson2,foreignLesson);
        await Expect("pupils",[],p1,p2,foreignPupil);
        Use(owner);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(assignments+"/"+grant1+"/revoke",null)).StatusCode);
        Use(teacher);
        await Expect("lessons",[lesson2],lesson1,otherLesson,unlinked,mixed);
        await Expect("rules",[rule2],rule1,otherRule);
        await Expect("pupils",[p2],p1,pending);
        // Pending/removed group pupils are not visible even with a class grant.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.TeacherGroupEnrollments.Where(e=>e.GroupClassId==group&&e.MembershipId==p2)
                .ExecuteUpdateAsync(s=>s.SetProperty(e=>e.IsApproved,false));
        }
        await Expect("lessons",[],lesson2,mixed);
        await Expect("pupils",[],p2,pending);
        await Expect("rules",[rule2],rule1);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.TeacherGroupClasses.Where(g=>g.Id==group).ExecuteUpdateAsync(s=>s.SetProperty(g=>g.IsArchived,true));
        }
        await Expect("rules",[],rule2);
        // Live legacy API remains workspace-wide; no partial enforcement.
        var legacy=await client.GetFromJsonAsync<JsonElement[]>("/api/v1/teacher/lessons");
        Assert.Contains(legacy!,x=>x.GetProperty("id").GetGuid()==otherLesson);
        using var disabled=factory.CreateClient();
        disabled.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        Assert.Equal(HttpStatusCode.NotFound,(await disabled.GetAsync(shadow+"lessons")).StatusCode);
    }
}
