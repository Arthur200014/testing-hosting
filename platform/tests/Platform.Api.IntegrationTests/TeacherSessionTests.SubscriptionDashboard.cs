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
using TestingHosting.Platform.Subscriptions;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task SubscriptionDashboardCountsAttendanceNotDebtAndRespectsTenantAndFinanceScope()
    {
        await ResetAsync(factory);
        var north = await SeedAsync(factory,"subscriptions-dashboard","dashboard-owner@example.invalid","owner");
        var south = await SeedAsync(factory,"subscriptions-foreign","dashboard-foreign@example.invalid","owner");
        var teacher = await SeedAsync(factory,"subscriptions-teacher","dashboard-teacher@example.invalid","teacher");
        async Task<Guid> Pupil(string name, bool active = true) => await SeedStudentAsync(factory,north.WorkspaceId,name,active);
        var a = await Pupil("A exhausted");
        var b = await Pupil("B exhausted");
        var c = await Pupil("C one left");
        var d = await Pupil("D one left");
        var healthy = await Pupil("E healthy");
        var noStart = await Pupil("F missing start");
        var baseline = await Pupil("G historical baseline");
        var futureStart = await Pupil("H future start");
        var archived = await Pupil("I archived",false);
        var foreign = await SeedStudentAsync(factory,south.WorkspaceId,"Foreign pupil",true);
        var actor = Guid.NewGuid();var individual = Guid.NewGuid();var group = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;var reset = now.AddDays(-10);
        await using(var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var memberships = await db.WorkspaceStudentMemberships.ToDictionaryAsync(m=>m.Id);
            void Package(Guid membership, int size, DateTimeOffset? start, int? count)
            {
                var m = memberships[membership];
                db.SubscriptionSnapshots.Add(new SubscriptionSnapshot { Id=Guid.NewGuid(), WorkspaceId=m.WorkspaceId,
                    MembershipId=m.Id, StudentId=m.StudentId, ProgramId=m.ProgramId,
                    PackageSize=size, ResetAt=start, BaseLessonCount=count, LessonPrice=1500, UpdatedAt=now });
            }
            Package(a,2,reset,0);Package(b,1,reset,null);Package(c,3,reset,0);Package(d,1,reset,0);
            Package(healthy,3,reset,0);Package(noStart,1,null,0);Package(baseline,1,reset,15);
            Package(futureStart,1,now.AddDays(1),0);Package(archived,1,reset,0);Package(foreign,1,reset,null);
            void Lesson(DateTimeOffset when, string status, params Guid[] pupils)
            {
                var id=Guid.NewGuid();var members=pupils.Select(p=>memberships[p]).ToArray();
                var ws=members[0].WorkspaceId;
                db.Lessons.Add(new Lesson { Id=id, WorkspaceId=ws, LegacyLessonId="synthetic-"+id,
                    LessonAt=when, CreatedAt=now,
                    Participants=members.Select(m=>new LessonParticipant { Id=Guid.NewGuid(), WorkspaceId=ws,
                        LessonId=id, MembershipId=m.Id, StudentId=m.StudentId, ProgramId=m.ProgramId,
                        AttendanceStatus=status, DurationMinutes=60, CreatedAt=now }).ToList() });
            }
            // Legacy group attendance, no CompletedAt, still one lesson per membership.
            Lesson(reset.AddDays(1),"Present",a,b,c);
            Lesson(reset.AddDays(2),"Present",a,c);
            Lesson(reset.AddDays(-1),"Present",c);
            Lesson(now.AddDays(1),"Present",c);
            Lesson(reset.AddDays(3),"Unknown",c);
            Lesson(reset.AddDays(4),"Absent",c);
            // A has exactly one active class (unapproved group membership ignored).
            // B has two active classes and must not expose an arbitrary link.
            db.TeacherClasses.AddRange(new TeacherClass { Id=individual, WorkspaceId=north.WorkspaceId, RequestId=Guid.NewGuid(),
                StudentMembershipId=a, StudentId=memberships[a].StudentId, Title="A class" },
                new TeacherClass { Id=Guid.NewGuid(), WorkspaceId=north.WorkspaceId, RequestId=Guid.NewGuid(),
                    StudentMembershipId=b, StudentId=memberships[b].StudentId, Title="B class" });
            db.TeacherGroupClasses.Add(new TeacherGroupClass { Id=group, WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),Title="Group", Members=new[]{a,b,c}.Select(p=>new TeacherGroupEnrollment {
                    Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,GroupClassId=group,MembershipId=p,
                    StudentId=memberships[p].StudentId,IsApproved=p!=a }).ToList() });
            db.WorkspaceMemberships.Add(new WorkspaceMembership { Id=actor, WorkspaceId=north.WorkspaceId,
                TeacherUserId=teacher.TeacherId,Role="teacher" });
            await db.SaveChangesAsync();
        }
        using var host = factory.WithWebHostBuilder(builder=>builder.ConfigureAppConfiguration((_,config)=>
            config.AddInMemoryCollection(new Dictionary<string,string?> {
                ["TeacherAssignments:ShadowEnabled"]="true",
                ["TeacherAssignments:RestrictedTestWorkspaceId"]=north.WorkspaceId.ToString() })));
        using var client=host.CreateClient();
        const string subscriptions="/api/v1/teacher/subscriptions";
        const string path=subscriptions+"?summary=dashboard";
        const string access="/api/v1/teacher/workspace-access/";
        Assert.Equal(HttpStatusCode.Unauthorized,(await client.GetAsync(path)).StatusCode);
        async Task SignIn(string slug,string email)
        {
            client.DefaultRequestHeaders.Authorization=null;
            using var login=await LoginAsync(client,slug,email,Password);
            login.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        async Task<JsonElement> Read()
        {
            using var response=await client.GetAsync(path);
            response.EnsureSuccessStatusCode();Assert.True(response.Headers.CacheControl!.NoStore);
            var data=await response.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal(new[]{"items","total","unknown"},data.EnumerateObject().Select(x=>x.Name).Order());
            return data;
        }
        await SignIn("subscriptions-dashboard","dashboard-owner@example.invalid");
        var data=await Read();var items=data.GetProperty("items").EnumerateArray().ToArray();
        Assert.Equal(4L,data.GetProperty("total").GetInt64());
        Assert.Equal(3L,data.GetProperty("unknown").GetInt64());
        Assert.Equal(new[]{a,b,c},items.Select(x=>x.GetProperty("membershipId").GetGuid()));
        Assert.Equal(new[]{0,0,1},items.Select(x=>x.GetProperty("remaining").GetInt32()));
        Assert.Equal(individual,items[0].GetProperty("classId").GetGuid());
        Assert.Equal("individual",items[0].GetProperty("classKind").GetString());
        Assert.Equal(JsonValueKind.Null,items[1].GetProperty("classId").ValueKind);
        Assert.Equal(JsonValueKind.Null,items[1].GetProperty("classKind").ValueKind);
        Assert.Equal(group,items[2].GetProperty("classId").GetGuid());
        Assert.Equal("group",items[2].GetProperty("classKind").GetString());
        Assert.All(items,x=>Assert.Equal(5,x.EnumerateObject().Count()));
        Assert.Equal(HttpStatusCode.BadRequest,(await client.GetAsync(subscriptions+"?summary=invalid")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await client.GetAsync(path+"&summary=dashboard")).StatusCode);
        Assert.Contains((await client.GetFromJsonAsync<TeacherSubscriptionView[]>(subscriptions))!,x=>x.MembershipId==baseline&&x.BaseLessonCount==15);
        await SignIn("subscriptions-dashboard","dashboard-teacher@example.invalid");
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(path)).StatusCode);
        await SignIn("subscriptions-dashboard","dashboard-owner@example.invalid");
        var grant=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(access+"finance-grants",
            new{requestId=grant,teacherMembershipId=actor,permission="finance.read"})).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(access+"class-assignments",
            new{requestId=Guid.NewGuid(),teacherMembershipId=actor,classKind="individual",classId=individual})).StatusCode);
        await SignIn("subscriptions-dashboard","dashboard-teacher@example.invalid");
        var limited=(await Read()).GetProperty("items").EnumerateArray().ToArray();
        Assert.Equal(individual,limited[0].GetProperty("classId").GetGuid());
        Assert.Equal(JsonValueKind.Null,limited[2].GetProperty("classId").ValueKind);
        Assert.Equal(JsonValueKind.Null,limited[2].GetProperty("classKind").ValueKind);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.PostAsJsonAsync(subscriptions+"/"+a,new{packageSize=4})).StatusCode);
        await SignIn("subscriptions-dashboard","dashboard-owner@example.invalid");
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(access+"finance-grants/"+grant+"/revoke",null)).StatusCode);
        await SignIn("subscriptions-dashboard","dashboard-teacher@example.invalid");
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(path)).StatusCode);
        await SignIn("subscriptions-foreign","dashboard-foreign@example.invalid");
        var other=await Read();Assert.Equal(1L,other.GetProperty("total").GetInt64());Assert.Equal(0L,other.GetProperty("unknown").GetInt64());
        Assert.Equal(foreign,Assert.Single(other.GetProperty("items").EnumerateArray()).GetProperty("membershipId").GetGuid());
        // Repeat read is side-effect-free: package size, baseline and start date unchanged.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(10,await db.SubscriptionSnapshots.CountAsync());
            Assert.Equal(9,await db.LessonParticipants.CountAsync());
            var stored=await db.SubscriptionSnapshots.SingleAsync(s=>s.MembershipId==a);
            Assert.Equal(2,stored.PackageSize);Assert.Equal(0,stored.BaseLessonCount);
            Assert.Equal(reset.ToUnixTimeMilliseconds(),stored.ResetAt!.Value.ToUnixTimeMilliseconds());
        }
    }
}
