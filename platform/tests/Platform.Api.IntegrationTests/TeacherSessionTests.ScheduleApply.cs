using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task ScheduleApplyMaterializesBoundedLocalDatesAtomicallyAndNeverRewritesSavedLessons()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"apply-owner","apply-owner@example.invalid","owner");
        await SeedAsync(factory,"apply-other","apply-other@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Synthetic recurrence pupil",true);
        using var teacher=factory.CreateClient();using var other=factory.CreateClient();
        const string endpoint="/api/v1/teacher/schedule-rules/apply";
        await Authorize(teacher,"apply-owner");await Authorize(other,"apply-other");
        var savedClass=await teacher.PostAsJsonAsync("/api/v1/teacher/classes",new TeacherCreateClassRequest(Guid.NewGuid(),pupil,"Bounded recurrence"));
        Assert.Equal(HttpStatusCode.Created,savedClass.StatusCode);
        var cls=(await savedClass.Content.ReadFromJsonAsync<TeacherClassView>())!;
        var zone=TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        var today=DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow,zone).DateTime);
        var monday=today.AddDays(7-(((int)today.DayOfWeek+6)%7));
        var until=monday.AddDays(14);
        // Pre-existing indefinite rule remains untouched and does not create lessons.
        var legacy=await teacher.PostAsJsonAsync("/api/v1/teacher/schedule-rules",new TeacherScheduleRuleCreateRequest(Guid.NewGuid(),cls.Id,"individual",32,600,60,zone.Id));
        Assert.Equal(HttpStatusCode.Created,legacy.StatusCode);
        var legacyRule=(await legacy.Content.ReadFromJsonAsync<TeacherScheduleRuleView>())!;
        var weekly=new TeacherScheduleApplyChange(DaysMask:1,StartMinute:540,DurationMinutes:60,TimeZoneId:zone.Id,StartsOn:monday,EndsOn:until);
        var request=new TeacherScheduleApplyRequest(Guid.NewGuid(),cls.Id,"individual",[weekly]);
        using(var unauth=factory.CreateClient())Assert.Equal(HttpStatusCode.Unauthorized,(await unauth.PostAsJsonAsync(endpoint,request)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await other.PostAsJsonAsync(endpoint,request)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await teacher.PostAsJsonAsync(endpoint,request with{Changes=[weekly with{EndsOn=null}]})).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await teacher.PostAsJsonAsync(endpoint,request with{Changes=[weekly with{StartsOn=today.AddDays(-1)}]})).StatusCode);
        var first=await Apply(request);
        Assert.Equal(3,first.CreatedLessonIds.Count);Assert.Equal(0,first.SkippedCount);
        var bounded=Assert.Single(first.Rules,x=>x.Id!=legacyRule.Id);Assert.Equal(monday,bounded.StartsOn);Assert.Equal(until,bounded.EndsOn);
        Assert.Null(Assert.Single(first.Rules,x=>x.Id==legacyRule.Id).EndsOn);
        var before=await Rows();Assert.Equal(3,before.Count);
        Assert.Equal(Enumerable.Range(0,3).Select(i=>Utc(monday.AddDays(i*7),540)),before.Select(x=>x.LessonAt));
        Assert.All(before,x=>{Assert.Equal(cls.Id,x.IndividualClassId);Assert.Equal(pupil,Assert.Single(x.Participants).MembershipId);Assert.Equal("Unknown",Assert.Single(x.Participants).AttendanceStatus);});
        var replay=await Apply(request);Assert.Equal(first.CreatedLessonIds,replay.CreatedLessonIds);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PostAsJsonAsync(endpoint,request with{Changes=[weekly with{DurationMinutes=75}]})).StatusCode);
        var repeat=await Apply(request with{RequestId=Guid.NewGuid()});Assert.Empty(repeat.CreatedLessonIds);Assert.Equal(3,repeat.SkippedCount);Assert.Equal(2,repeat.Rules.Count);
        var exactSingle=await Apply(new(Guid.NewGuid(),cls.Id,"individual",[weekly with{RepeatWeekly=false,EndsOn=null}]));
        Assert.Equal(1,exactSingle.SkippedCount);Assert.Empty(exactSingle.CreatedLessonIds);
        var outsideWindow=(await (await teacher.PostAsJsonAsync("/api/v1/teacher/schedule-rules/period-preview",new TeacherPeriodPreviewRequest(cls.Id,"individual",until.AddDays(7),until.AddDays(7)))).Content.ReadFromJsonAsync<List<TeacherPeriodCandidate>>())!;
        Assert.Empty(outsideWindow);
        var single=new TeacherScheduleApplyChange(RepeatWeekly:false,DaysMask:2,StartMinute:690,DurationMinutes:45,TimeZoneId:zone.Id,StartsOn:monday.AddDays(1));
        var one=await Apply(new(Guid.NewGuid(),cls.Id,"individual",[single]));Assert.Single(one.CreatedLessonIds);Assert.Equal(2,one.Rules.Count);
        var oneAgain=await Apply(new(Guid.NewGuid(),cls.Id,"individual",[single]));Assert.Empty(oneAgain.CreatedLessonIds);Assert.Equal(1,oneAgain.SkippedCount);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PostAsJsonAsync(endpoint,new TeacherScheduleApplyRequest(Guid.NewGuid(),cls.Id,"individual",[single with{DurationMinutes=60}]))).StatusCode);
        var marked=(await Rows()).Single(x=>x.Id==one.CreatedLessonIds[0]);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PostAsJsonAsync("/api/v1/teacher/lessons/"+marked.Id+"/correct",new TeacherLessonCorrectionRequest(marked.Revision,marked.LessonAt,[new(pupil,45,null,null,"Present")],true))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PostAsJsonAsync(endpoint,new TeacherScheduleApplyRequest(Guid.NewGuid(),cls.Id,"individual",[single]))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PatchAsJsonAsync("/api/v1/teacher/schedule-rules/"+bounded.Id,new TeacherScheduleRuleUpdateRequest(bounded.Revision,1,700,60,zone.Id,true))).StatusCode);
        var move=weekly with{RuleId=bounded.Id,ExpectedRevision=bounded.Revision,StartMinute=780};
        var moved=await teacher.PostAsJsonAsync(endpoint,new TeacherScheduleApplyRequest(Guid.NewGuid(),cls.Id,"individual",[move]));
        Assert.Equal(HttpStatusCode.Conflict,moved.StatusCode);
        Assert.Equal("SCHEDULE_EXISTING_LESSONS",(await moved.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        var overlap=weekly with{DaysMask=4,StartsOn=monday.AddDays(2),EndsOn=monday.AddDays(2)};
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PostAsJsonAsync(endpoint,new TeacherScheduleApplyRequest(Guid.NewGuid(),cls.Id,"individual",[overlap,overlap with{StartMinute=555}]))).StatusCode);
        Assert.Equal(2,(await teacher.GetFromJsonAsync<List<TeacherScheduleRuleView>>("/api/v1/teacher/schedule-rules"))!.Count);
        Assert.Equal(4,(await Rows()).Count);
        var disabled=await Apply(new(Guid.NewGuid(),cls.Id,"individual",[new(RuleId:bounded.Id,ExpectedRevision:bounded.Revision,Remove:true)]));
        Assert.False(Assert.Single(disabled.Rules,x=>x.Id==bounded.Id).IsActive);Assert.Equal(4,(await Rows()).Count);
        Assert.Equal(before.Select(x=>x.Id), (await Rows()).Where(x=>before.Any(b=>b.Id==x.Id)).Select(x=>x.Id));

        // The next actual local DST gap is rejected rather than being shifted silently.
        var gap=Enumerable.Range(0,366).Select(today.AddDays).FirstOrDefault(d=>zone.IsInvalidTime(d.ToDateTime(new TimeOnly(2,30))));
        if(gap!=default)
        {
            var bad=single with{StartsOn=gap,DaysMask=1<<(((int)gap.DayOfWeek+6)%7),StartMinute=150};
            Assert.Equal(HttpStatusCode.BadRequest,(await teacher.PostAsJsonAsync(endpoint,new TeacherScheduleApplyRequest(Guid.NewGuid(),cls.Id,"individual",[bad]))).StatusCode);
            Assert.Equal(4,(await Rows()).Count);
        }
        await AssertWire(first);

        async Task Authorize(HttpClient client,string slug)
        {
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await (await LoginAsync(client,slug,slug+"@example.invalid",Password)).Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        async Task<TeacherScheduleApplyResponse> Apply(TeacherScheduleApplyRequest body)
        {
            using var response=await teacher.PostAsJsonAsync(endpoint,body);
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);return (await response.Content.ReadFromJsonAsync<TeacherScheduleApplyResponse>())!;
        }
        async Task<List<TeacherLessonView>> Rows()=>(await teacher.GetFromJsonAsync<List<TeacherLessonView>>("/api/v1/teacher/lessons"))!.OrderBy(x=>x.LessonAt).ToList();
        DateTimeOffset Utc(DateOnly day,int minute)=>new(TimeZoneInfo.ConvertTimeToUtc(day.ToDateTime(TimeOnly.MinValue).AddMinutes(minute),zone));
        Task AssertWire(TeacherScheduleApplyResponse body)
        {
            using var doc=ReadTeacherContract();var root=doc.RootElement;var schemas=root.GetProperty("components").GetProperty("schemas");
            var web=new JsonSerializerOptions(JsonSerializerDefaults.Web);
            AssertContractValue(JsonSerializer.SerializeToElement(request,web),schemas.GetProperty(nameof(TeacherScheduleApplyRequest)),schemas);
            AssertContractValue(JsonSerializer.SerializeToElement(body,web),schemas.GetProperty(nameof(TeacherScheduleApplyResponse)),schemas);return Task.CompletedTask;
        }
    }

    [Fact]
    public async Task ScheduleApplyRestrictedTeacherCannotReplayOrProbePrivateReceipts()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"apply-scope-owner","apply-scope-owner@example.invalid","owner");
        var staff=await SeedAsync(factory,"apply-scope-staff","apply-scope-staff@example.invalid","teacher");
        var p1=await SeedStudentAsync(factory,owner.WorkspaceId,"Assigned pupil",true);
        var p2=await SeedStudentAsync(factory,owner.WorkspaceId,"Private pupil",true);
        var membership=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=membership,WorkspaceId=owner.WorkspaceId,TeacherUserId=staff.TeacherId,Role="teacher"});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true",["TeacherAssignments:RestrictedTestWorkspaceId"]=owner.WorkspaceId.ToString()})));
        using var ownerClient=host.CreateClient();using var teacher=host.CreateClient();
        const string endpoint="/api/v1/teacher/schedule-rules/apply";
        await Login(ownerClient,"apply-scope-owner@example.invalid");await Login(teacher,"apply-scope-staff@example.invalid");
        var own=await Class(p1);var hidden=await Class(p2);
        var next=DateOnly.FromDateTime(DateTime.UtcNow).AddDays(2);var mask=1<<(((int)next.DayOfWeek+6)%7);
        var slot=new TeacherScheduleApplyChange(RepeatWeekly:false,DaysMask:mask,StartMinute:600,DurationMinutes:60,TimeZoneId:"UTC",StartsOn:next);
        var privateWrite=new TeacherScheduleApplyRequest(Guid.NewGuid(),hidden,"individual",[slot]);
        Assert.Equal(HttpStatusCode.OK,(await ownerClient.PostAsJsonAsync(endpoint,privateWrite)).StatusCode);
        var grant=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created,(await ownerClient.PostAsJsonAsync("/api/v1/teacher/workspace-access/class-assignments",new{requestId=grant,teacherMembershipId=membership,classKind="individual",classId=own})).StatusCode);
        var assigned=privateWrite with{ClassId=own,Changes=[slot with{StartMinute=720}]};
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PostAsJsonAsync(endpoint,privateWrite)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PostAsJsonAsync(endpoint,assigned)).StatusCode);
        assigned=assigned with{RequestId=Guid.NewGuid()};
        using var accepted=await teacher.PostAsJsonAsync(endpoint,assigned);Assert.Equal(HttpStatusCode.OK,accepted.StatusCode);
        var receipt=(await accepted.Content.ReadFromJsonAsync<TeacherScheduleApplyResponse>())!;Assert.Single(receipt.CreatedLessonIds);
        var visible=(await teacher.GetFromJsonAsync<List<TeacherLessonView>>("/api/v1/teacher/lessons"))!;
        Assert.Equal(Assert.Single(receipt.CreatedLessonIds),Assert.Single(visible).Id);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PostAsJsonAsync(endpoint,assigned)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await ownerClient.PostAsync("/api/v1/teacher/workspace-access/class-assignments/"+grant+"/revoke",null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PostAsJsonAsync(endpoint,assigned)).StatusCode);
        Assert.Equal(2,(await ownerClient.GetFromJsonAsync<List<TeacherLessonView>>("/api/v1/teacher/lessons"))!.Count);

        async Task Login(HttpClient client,string email)
        {
            using var result=await LoginAsync(client,"apply-scope-owner",email,Password);Assert.Equal(HttpStatusCode.OK,result.StatusCode);
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await result.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        async Task<Guid> Class(Guid pupil)
        {
            using var result=await ownerClient.PostAsJsonAsync("/api/v1/teacher/classes",new TeacherCreateClassRequest(Guid.NewGuid(),pupil,"Scoped recurrence"));
            Assert.Equal(HttpStatusCode.Created,result.StatusCode);return (await result.Content.ReadFromJsonAsync<TeacherClassView>())!.Id;
        }
    }

}
