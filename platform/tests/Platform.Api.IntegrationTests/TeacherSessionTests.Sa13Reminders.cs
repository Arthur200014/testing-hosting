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
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa13RemindersScopedCurrentOccurrencesAndIdempotentAcks()
    {
        RequireHttpWriteTestDatabase();
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync();
        var tag=Guid.NewGuid().ToString("N")[..10];
        var slug="reminder-"+tag;var foreignSlug="reminder-other-"+tag;
        var owner=await SeedAsync(factory,slug,slug+"@example.invalid","owner");
        var outsider=await SeedAsync(factory,foreignSlug,foreignSlug+"@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Reminder pupil",true);
        var foreignPupil=await SeedStudentAsync(factory,outsider.WorkspaceId,"Foreign reminder pupil",true);
        var member=Guid.NewGuid();var classroom=Guid.NewGuid();var foreignClass=Guid.NewGuid();var group=Guid.NewGuid();
        var soon=Guid.NewGuid();var groupSoon=Guid.NewGuid();var far=Guid.NewGuid();var completed=Guid.NewGuid();var foreignSoon=Guid.NewGuid();
        var now=factory.Services.GetRequiredService<TimeProvider>().GetUtcNow();
        var day=TeacherReminderPolicy.MoscowDay(now);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var student=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            var foreignStudent=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==foreignPupil);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=owner.WorkspaceId,
                TeacherUserId=outsider.TeacherId,Role="teacher"});
            db.TeacherClasses.AddRange(new TeacherClass{Id=classroom,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),
                StudentMembershipId=pupil,StudentId=student.StudentId,Title="Reminder class"},
                new TeacherClass{Id=foreignClass,WorkspaceId=outsider.WorkspaceId,RequestId=Guid.NewGuid(),
                    StudentMembershipId=foreignPupil,StudentId=foreignStudent.StudentId,Title="Foreign class"});
            var grp=new TeacherGroupClass{Id=group,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),Title="Reminder group"};
            grp.Members.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,
                GroupClassId=group,MembershipId=pupil,StudentId=student.StudentId,IsApproved=true});
            db.TeacherGroupClasses.Add(grp);
            await db.SaveChangesAsync();
            Lesson Make(Guid id,Guid workspace,Guid? singleClass,Guid? groupClass, Guid membershipId,Guid studentId,Guid program,
                DateTimeOffset at,DateTimeOffset? done=null)
            {
                var lesson=new Lesson{Id=id,WorkspaceId=workspace,LegacyLessonId="reminder-"+id.ToString("N"),
                    IndividualClassId=singleClass,GroupClassId=groupClass,LessonAt=at,CompletedAt=done,CreatedAt=now};
                lesson.Participants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=workspace,
                    MembershipId=membershipId,StudentId=studentId,ProgramId=program,DurationMinutes=60,AttendanceStatus="present",CreatedAt=now});
                return lesson;
            }
            db.Lessons.AddRange(Make(soon,owner.WorkspaceId,classroom,null,pupil,student.StudentId,student.ProgramId,now.AddMinutes(10)),
                Make(groupSoon,owner.WorkspaceId,null,group,pupil,student.StudentId,student.ProgramId,now.AddMinutes(12)),
                Make(far,owner.WorkspaceId,classroom,null,pupil,student.StudentId,student.ProgramId,now.AddMinutes(60)),
                Make(completed,owner.WorkspaceId,classroom,null,pupil,student.StudentId,student.ProgramId,now.AddMinutes(5),now),
                Make(foreignSoon,outsider.WorkspaceId,foreignClass,null,foreignPupil,foreignStudent.StudentId,foreignStudent.ProgramId,now.AddMinutes(10)));
            await db.SaveChangesAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """);
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true"})));
        using var own=host.CreateClient();using var staff=host.CreateClient();using var foreign=host.CreateClient();
        async Task Login(HttpClient client,string workspace,string email)
        {
            using var response=await LoginAsync(client,workspace,email,Password);response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        await Login(own,slug,slug+"@example.invalid");
        await Login(staff,slug,foreignSlug+"@example.invalid");
        await Login(foreign,foreignSlug,foreignSlug+"@example.invalid");

        const string reminders="/api/v1/teacher/reminders";
        const string settings="/api/v1/teacher/profile/settings/reminders";
        const string invoices="/api/v1/teacher/tuition-invoices";
        const string access="/api/v1/teacher/workspace-access/";
        async Task<JsonElement> Get(HttpClient client,string? suffix=null,CancellationToken ct=default)
        {
            using var result=await client.GetAsync(reminders+suffix,ct);
            result.EnsureSuccessStatusCode();Assert.True(result.Headers.CacheControl?.NoStore==true);
            return await result.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
        static JsonElement[] Items(JsonElement result)=>result.GetProperty("items").EnumerateArray().ToArray();
        static JsonElement Row(JsonElement result,Guid source)=>Items(result).Single(r=>r.GetProperty("sourceId").GetGuid()==source);
        static string Id(JsonElement row)=>row.GetProperty("id").GetString()!;
        Task<HttpResponseMessage> Ack(HttpClient c,JsonElement row)=>c.PutAsJsonAsync(reminders+"/"+Id(row)+"/read",
            new{kind=row.GetProperty("kind").GetString(),sourceId=row.GetProperty("sourceId").GetGuid()});
        async Task<Guid> Invoice(DateOnly due)
        {
            using var response=await own.PostAsJsonAsync(invoices,new{requestId=Guid.NewGuid(),membershipId=pupil,
                description="Synthetic due invoice",amount=100m,dueOn=due.ToString("yyyy-MM-dd")});
            Assert.Equal(HttpStatusCode.Created,response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        }
        var unpaid=await Invoice(day.AddDays(-1));var notDue=await Invoice(day);
        Assert.Empty(Items(await Get(own))); // Settings default disabled.
        foreach(var c in new[]{own,staff,foreign})
            Assert.Equal(HttpStatusCode.NoContent,(await c.PatchAsJsonAsync(settings,
                new{lessonReminders=true,overdueInvoiceReminders=true})).StatusCode);

        JsonElement ownerPage;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(10));
            await using var fence=await db.Database.BeginTransactionAsync(deadline.Token);
            // Represent another workspace's in-flight read. The HTTP read must
            // finish before this shared fence releases, not queue behind it.
            await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock_shared(8175201964312)",deadline.Token);
            ownerPage=await Get(own,ct:deadline.Token);
            await fence.CommitAsync(deadline.Token);
        }
        Assert.Equal(new[]{soon,groupSoon,unpaid},Items(ownerPage).Select(r=>r.GetProperty("sourceId").GetGuid()));
        Assert.Equal("Reminder class",Row(ownerPage,soon).GetProperty("title").GetString());
        Assert.Equal("group",Row(ownerPage,groupSoon).GetProperty("classKind").GetString());
        Assert.Equal("Reminder pupil",Row(ownerPage,unpaid).GetProperty("title").GetString());
        Assert.Equal(JsonValueKind.Null,Row(ownerPage,unpaid).GetProperty("classId").ValueKind);
        Assert.False(Row(ownerPage,unpaid).TryGetProperty("amount",out _)); // Not a finance-data export.
        var ownerReminder=Row(ownerPage,soon);
        Assert.Empty(Items(await Get(staff)));Assert.False((await Get(staff)).GetProperty("financeAvailable").GetBoolean());
        Assert.Equal(foreignSoon,Assert.Single(Items(await Get(foreign))).GetProperty("sourceId").GetGuid());
        Assert.Equal(HttpStatusCode.NotFound,(await Ack(staff,ownerReminder)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Ack(foreign,ownerReminder)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await own.GetAsync(reminders+"?offset=1001")).StatusCode);

        var classGrant=Guid.NewGuid();var financeGrant=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created,(await own.PostAsJsonAsync(access+"class-assignments",
            new{requestId=classGrant,teacherMembershipId=member,classKind="individual",classId=classroom})).StatusCode);
        var staffPage=await Get(staff);
        var staffLesson=Assert.Single(Items(staffPage));
        Assert.Equal(soon,staffLesson.GetProperty("sourceId").GetGuid());
        Assert.NotEqual(Id(staffLesson),Id(ownerReminder));
        Assert.Equal(HttpStatusCode.NotFound,(await Ack(staff,ownerReminder)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await Ack(staff,staffLesson)).StatusCode);
        var read=Row(await Get(staff),soon).GetProperty("readAt").GetString();
        Assert.NotNull(read);
        Assert.Equal(HttpStatusCode.NoContent,(await Ack(staff,staffLesson)).StatusCode);
        Assert.Equal(read,Row(await Get(staff),soon).GetProperty("readAt").GetString());
        Assert.Equal(JsonValueKind.Null,Row(await Get(own),soon).GetProperty("readAt").ValueKind);

        Assert.Equal(HttpStatusCode.Created,(await own.PostAsJsonAsync(access+"finance-grants",
            new{requestId=financeGrant,teacherMembershipId=member,permission="finance.read"})).StatusCode);
        var staffDebt=Row(await Get(staff),unpaid);
        Assert.Equal(HttpStatusCode.NoContent,(await Ack(staff,staffDebt)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await own.PostAsync(access+"finance-grants/"+financeGrant+"/revoke",null)).StatusCode);
        Assert.False((await Get(staff)).GetProperty("financeAvailable").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound,(await Ack(staff,staffDebt)).StatusCode);

        // A genuine reschedule creates a new occurrence rather than modifying
        // or showing the old read receipt. A completed or archived source vanishes.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Lessons.Where(l=>l.Id==soon).ExecuteUpdateAsync(x=>x.SetProperty(l=>l.LessonAt,now.AddMinutes(20)));
        }
        var rescheduled=Row(await Get(staff),soon);
        Assert.NotEqual(Id(staffLesson),Id(rescheduled));
        Assert.Equal(JsonValueKind.Null,rescheduled.GetProperty("readAt").ValueKind);
        Assert.Equal(HttpStatusCode.NotFound,(await Ack(staff,staffLesson)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await own.PostAsync(access+"class-assignments/"+classGrant+"/revoke",null)).StatusCode);
        Assert.Empty(Items(await Get(staff)));
        Assert.Equal(HttpStatusCode.NotFound,(await Ack(staff,rescheduled)).StatusCode);

        Assert.Equal(HttpStatusCode.Created,(await own.PostAsJsonAsync(invoices+"/"+unpaid+"/payments",
            new {requestId=Guid.NewGuid(),amount=40m,receivedOn=day.ToString("yyyy-MM-dd")})).StatusCode);
        Assert.Equal(Id(Row(ownerPage,unpaid)),Id(Row(await Get(own),unpaid)));
        Assert.Equal(HttpStatusCode.Created,(await own.PostAsJsonAsync(invoices+"/"+unpaid+"/payments",
            new {requestId=Guid.NewGuid(),amount=60m,receivedOn=day.ToString("yyyy-MM-dd")})).StatusCode);
        Assert.DoesNotContain(Items(await Get(own)),r=>r.GetProperty("sourceId").GetGuid()==unpaid);
        Assert.Equal(HttpStatusCode.NotFound,(await Ack(own,Row(ownerPage,unpaid))).StatusCode);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."TeacherReminderReads" WHERE workspace_id={owner.WorkspaceId}
                    AND membership_id={member}
                """).SingleAsync());
            await db.TeacherClasses.Where(c=>c.Id==classroom).ExecuteUpdateAsync(x=>x.SetProperty(c=>c.IsArchived,true));
        }
        Assert.Equal(groupSoon,Assert.Single(Items(await Get(own))).GetProperty("sourceId").GetGuid());
        Assert.Equal(HttpStatusCode.NoContent,(await own.PatchAsJsonAsync(settings,
            new{lessonReminders=false,overdueInvoiceReminders=false})).StatusCode);
        Assert.Empty(Items(await Get(own)));
        Assert.NotEqual(Guid.Empty,notDue);
    }
}
