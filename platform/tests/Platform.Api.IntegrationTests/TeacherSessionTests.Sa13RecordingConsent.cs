using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa13RecordingConsentSyntheticDurableAllParticipantsAndLateStartFence()
    {
        RequireHttpWriteTestDatabase();using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        await using(var migrate=factory.Services.CreateAsyncScope())
            await migrate.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var suffix=Guid.NewGuid().ToString("N")[..10];
        var owner=await SeedAsync(factory,"sa13-recording-"+suffix,"sa13-recording-"+suffix+"@example.invalid","owner");
        var outsider=await SeedAsync(factory,"sa13-recording-foreign-"+suffix,"sa13-foreign-"+suffix+"@example.invalid","owner");
        var first=await SeedStudentAsync(factory,owner.WorkspaceId,"Synthetic consent pupil A",true);
        var second=await SeedStudentAsync(factory,owner.WorkspaceId,"Synthetic consent pupil B",true);
        var w=owner.WorkspaceId;var group=Guid.NewGuid();var lessonId=Guid.NewGuid();
        var teacher=new RecordingConsentActor(w,owner.MembershipId,owner.TeacherId,VideoParticipantRole.Teacher);
        var foreign=new RecordingConsentActor(outsider.WorkspaceId,outsider.MembershipId,outsider.TeacherId,VideoParticipantRole.Teacher);
        var pupils=new List<RecordingConsentActor>();
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=w,RequestId=Guid.NewGuid(),Title="Synthetic consent group"});
        db.Lessons.Add(new Lesson{Id=lessonId,WorkspaceId=w,GroupClassId=group,LegacyLessonId="synthetic-recording-"+suffix,
            LessonAt=DateTimeOffset.UtcNow,CreatedAt=DateTimeOffset.UtcNow});
        foreach(var memberId in new[]{first,second})
        {
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.WorkspaceId==w&&x.Id==memberId,ct);
            pupils.Add(new(w,m.Id,m.StudentId,VideoParticipantRole.Student));
            db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=w,GroupClassId=group,
                MembershipId=m.Id,StudentId=m.StudentId,IsApproved=true});
            db.LessonParticipants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=w,LessonId=lessonId,MembershipId=m.Id,
                StudentId=m.StudentId,ProgramId=m.ProgramId,DurationMinutes=60,AttendanceStatus="scheduled",CreatedAt=DateTimeOffset.UtcNow});
        }
        await db.SaveChangesAsync(ct);
        await using var data=NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")!);
        var clock=new Sa13ConsentClock();var store=new RecordingConsentStore(data,clock);var provider=new Sa13RecordingFixtureProvider();
        var control=new SyntheticRecordingConsentCoordinator(store,provider);
        RecordingConsentRoom Room()=>new(new(w,CallClassKind.Group,group,lessonId),Guid.NewGuid(),1,new string('1',64),
            new[]{teacher,pupils[0],pupils[1]});
        async Task<Guid> Request(RecordingConsentRoom room)
        {
            var request=Guid.NewGuid();var r=await control.RequestAsync(room,teacher,request,ct);
            Assert.Equal("consent_pending",r!.State);Assert.True(r.FixtureOnly);return request;
        }
        async Task AcceptAll(RecordingConsentRoom room,Guid id)
        {
            foreach(var actor in room.Participants)Assert.Equal("accepted",(await control.ConsentAsync(room,actor,id,Guid.NewGuid(),true,ct))!.OwnConsent);
        }
        var room=Room();var id=await Request(room);
        Assert.Equal(id,(await control.RequestAsync(room,teacher,id,ct))!.Id);
        Assert.Null(await control.RequestAsync(room,teacher,Guid.NewGuid(),ct));
        Assert.Null(await control.ReadAsync(foreign,id,ct));
        Assert.Null(await control.RequestAsync(room,pupils[0],Guid.NewGuid(),ct));
        Assert.Null(await control.StartAsync(room,teacher,id,Guid.NewGuid(),ct));Assert.Equal(0,provider.Starts);
        var consent=Guid.NewGuid();Assert.Equal(1,(await control.ConsentAsync(room,teacher,id,consent,true,ct))!.ConsentedCount);
        Assert.Equal(1,(await control.ConsentAsync(room,teacher,id,consent,true,ct))!.ConsentedCount);
        Assert.Null(await control.ConsentAsync(room,pupils[0],id,consent,true,ct));
        Assert.Null(await control.ConsentAsync(room,pupils[0] with{UserId=Guid.NewGuid()},id,Guid.NewGuid(),true,ct));
        Assert.Equal(2,(await control.ConsentAsync(room,pupils[0],id,Guid.NewGuid(),true,ct))!.ConsentedCount);
        Assert.Null(await control.StartAsync(room,teacher,id,Guid.NewGuid(),ct));Assert.Equal(0,provider.Starts);
        Assert.Equal(3,(await control.ConsentAsync(room,pupils[1],id,Guid.NewGuid(),true,ct))!.ConsentedCount);
        Assert.Null(await control.StartAsync(room,pupils[0],id,Guid.NewGuid(),ct));
        Assert.Null(await control.StartAsync(room with{Generation=2},teacher,id,Guid.NewGuid(),ct));
        var startOp=Guid.NewGuid();Assert.Equal("recording",(await control.StartAsync(room,teacher,id,startOp,ct))!.State);
        Assert.Equal("recording",(await control.StartAsync(room,teacher,id,startOp,ct))!.State);Assert.Equal(1,provider.Starts);
        Assert.Equal("recording",(await control.ReadAsync(pupils[0],id,ct))!.State);
        provider.FailStop=true;
        Assert.Equal("stopping",(await control.ConsentAsync(room,pupils[0],id,Guid.NewGuid(),false,ct))!.State);
        Assert.False(await control.ReconcileAsync(provider.Last!,null,ct));Assert.Equal("stopped",(await control.ReadAsync(teacher,id,ct))!.State);
        Assert.Null(await control.StartAsync(room,teacher,id,Guid.NewGuid(),ct));
        var pending=Room();var pendingId=await Request(pending);clock.Advance(TimeSpan.FromMinutes(11));
        Assert.Equal("expired",(await control.ReadAsync(teacher,pendingId,ct))!.State);
        Assert.Null(await control.ConsentAsync(pending,teacher,pendingId,Guid.NewGuid(),true,ct));
        var race=Room();var raceId=await Request(race);await AcceptAll(race,raceId);
        provider.Entered=new(TaskCreationOptions.RunContinuationsAsynchronously);provider.Barrier=new(TaskCreationOptions.RunContinuationsAsynchronously);
        var starting=control.StartAsync(race,teacher,raceId,Guid.NewGuid(),ct);
        try
        {
            await provider.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5),ct);
            Assert.Equal("starting",(await control.ReadAsync(teacher,raceId,ct))!.State);
            Assert.Equal("stopped",(await control.ConsentAsync(race,pupils[1],raceId,Guid.NewGuid(),false,ct))!.State);
        }
        finally {provider.Barrier.TrySetResult();}
        Assert.Equal("stopped",(await starting)!.State);Assert.False(provider.Active);
        var next=Room();var nextId=await Request(next);await AcceptAll(next,nextId);
        Assert.Equal("recording",(await control.StartAsync(next,teacher,nextId,Guid.NewGuid(),ct))!.State);
        Assert.False(await control.ReconcileAsync(provider.Last!,next with{Participants=new[]{teacher,pupils[0]}},ct));
        Assert.Equal("stopped",(await control.ReadAsync(teacher,nextId,ct))!.State);
        // Metadata schema is intentionally impossible to mark as real capture.
        var constraint=await Assert.ThrowsAsync<PostgresException>(()=>db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."RecordingConsentSessions" SET fixture_only=false WHERE workspace_id={w} AND id={id}
            """,ct));
        Assert.Equal(PostgresErrorCodes.CheckViolation,constraint.SqlState);
        Assert.True(await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."RecordingConsentEvents" WHERE workspace_id={w}
              AND system_event AND actor_member_id IS NULL
            """).SingleAsync(ct)>=2);
        Assert.False(await db.LessonRecordings.AnyAsync(x=>x.WorkspaceId==w,ct));
        clock.Advance(TimeSpan.FromDays(31));Assert.Null(await control.ReadAsync(teacher,id,ct));
        Assert.Equal(4,await store.PruneSyntheticAuditAsync(w,ct));
        Assert.Equal(0,await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."RecordingConsentEvents" WHERE workspace_id={w}
            """).SingleAsync(ct));
    }
    private sealed class Sa13ConsentClock:TimeProvider
    {
        private DateTimeOffset now=DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow()=>now;
        public void Advance(TimeSpan by)=>now+=by;
    }
    // Synthetic atomic start/stop tombstone only. No LiveKit calls, object
    // bytes, actual capture, external URL or paid service in this fixture.
    private sealed class Sa13RecordingFixtureProvider:IRecordingFixtureProvider
    {
        private readonly HashSet<Guid> tombstones=[];
        public int Starts;public bool Active,FailStop;public RecordingCommand? Last;public TaskCompletionSource? Barrier,Entered;
        public async Task<RecordingProviderReceipt?> StartAsync(RecordingCommand command,CancellationToken ct)
        {
            Starts++;Last=command;var wait=Barrier;
            if(wait is not null){Entered!.TrySetResult();await wait.Task.WaitAsync(ct);Barrier=null;}
            lock(tombstones){Active=!tombstones.Contains(command.RecordingId);return new(command,Active);}
        }
        public Task<RecordingProviderReceipt?> StopAsync(RecordingCommand command,CancellationToken ct)
        {
            if(FailStop){FailStop=false;return Task.FromResult<RecordingProviderReceipt?>(null);}
            lock(tombstones){tombstones.Add(command.RecordingId);Active=false;return Task.FromResult<RecordingProviderReceipt?>(new(command,false));}
        }
    }
}
