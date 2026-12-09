using System.Collections.Concurrent;
using System.Data;
using System.Data.Common;
using System.Diagnostics;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    // Explicitly selected, bounded disposable SQL experiment. No network load,
    // no production connection, no authorization alternative in the runtime.
    // The rejected candidate below is a test-only copy of f9b8814's predicate.
    private sealed class Scale06ModeRow
    {
        public string Mode { get; set; } = "";
        public long Revision { get; set; }
    }

    private static Task<bool> Scale06RejectedCombinedQuery(PlatformDbContext db,
        BoardPrototypeEndpoints.Permit permit,CancellationToken ct)
    {
        var workspace=Guid.Parse(permit.workspace);
        var user=Guid.Parse(permit.user);
        var membership=Guid.Parse(permit.member);
        var lessonId=permit.lesson;
        var student=permit.authRole=="student";
        var revision=permit.modeRevision;
        var lessons = db.Lessons.AsNoTracking().Where(lesson =>
            lesson.WorkspaceId == workspace && lesson.Id == lessonId &&
            db.Workspaces.Any(x => x.Id == workspace && x.IsActive) &&
            (lesson.IndividualClassId == null || db.TeacherClasses.Any(x =>
                x.WorkspaceId == workspace && x.Id == lesson.IndividualClassId && !x.IsArchived)) &&
            (lesson.GroupClassId == null || db.TeacherGroupClasses.Any(x =>
                x.WorkspaceId == workspace && x.Id == lesson.GroupClassId && !x.IsArchived)) &&
            (!student ||
                db.WorkspaceStudentMemberships.Any(x => x.Id == membership && x.WorkspaceId == workspace && x.StudentId == user && x.IsActive) &&
                db.LessonParticipants.Any(x => x.WorkspaceId == workspace && x.LessonId == lesson.Id && x.MembershipId == membership && x.StudentId == user) &&
                (lesson.GroupClassId == null || db.TeacherGroupEnrollments.Any(x =>
                    x.WorkspaceId == workspace && x.GroupClassId == lesson.GroupClassId && x.MembershipId == membership && x.IsApproved))));
        var matching=db.Database.SqlQuery<Scale06ModeRow>($"""
            SELECT COALESCE(m.mode,'legacy') AS "Mode",
                   COALESCE(m.revision,0::bigint) AS "Revision"
            FROM platform."Workspaces" w
            LEFT JOIN platform."WorkspaceAccessModes" m ON m.workspace_id=w."Id"
            WHERE w."Id"={workspace} AND w."IsActive"
            """).Where(x=>x.Revision==revision &&
                ((x.Mode=="legacy" && x.Revision>=0) || (x.Mode=="restricted" && x.Revision>0)))
            .Select(x=>x.Revision);
        return lessons.Where(_=>matching.Any()).AnyAsync(ct);
    }

    private sealed record Scale06Sql(string Text,(string Name,object Value)[] Parameters);
    private sealed class Scale06SqlObservation(bool capture)
    {
        public int Commands { get; set; }
        public int LogicalOpens { get; set; }
        public bool Capture { get; }=capture;
        public List<Scale06Sql> Sql { get; }=[];
    }

    private sealed class Scale06SqlProbe : DbCommandInterceptor
    {
        public ConcurrentDictionary<Guid,Scale06SqlObservation> Active { get; }=new();
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,CommandEventData eventData,InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken=default)
        {
            if(eventData.Context is {} db && Active.TryGetValue(db.ContextId.InstanceId,out var observation))
            {
                observation.Commands++;
                if(observation.Capture)
                    observation.Sql.Add(new(command.CommandText,command.Parameters.Cast<DbParameter>()
                        .Select(p=>(p.ParameterName,p.Value!)).ToArray()));
            }
            return base.ReaderExecutingAsync(command,eventData,result,cancellationToken);
        }
    }

    private sealed record Scale06QueryResult(bool Allowed,double Ms,Scale06SqlObservation Observation);

    [Fact]
    public async Task Scale06LessonAuthorizationQueryShapeComparison()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"scale06-query-north","scale06-query-north@example.invalid","owner");
        var south=await SeedAsync(factory,"scale06-query-south","scale06-query-south@example.invalid","owner");
        var permits=new List<BoardPrototypeEndpoints.Permit>();
        // Two workspaces, eight groups, 32 pupils, 128 group lessons and 512
        // participant rows. No sockets or authentication load; 4 workers max.
        foreach(var workspace in new[]{north.WorkspaceId,south.WorkspaceId})
        for(int groupIndex=0;groupIndex<4;groupIndex++)
        {
            var members=new List<Guid>();
            for(int i=0;i<4;i++)
                members.Add(await SeedStudentAsync(factory,workspace,
                    "SQL comparison "+workspace.ToString("N")+" "+groupIndex+" "+i,true));
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var pupils=await db.WorkspaceStudentMemberships.Where(m=>members.Contains(m.Id)).ToArrayAsync();
            var now=DateTimeOffset.UtcNow;
            var group=new TeacherGroupClass{Id=Guid.NewGuid(),WorkspaceId=workspace,RequestId=Guid.NewGuid(),
                Title="SQL comparison group",Capacity=4,DurationMinutes=60,CreatedAt=now};
            foreach(var pupil in pupils)
                group.Members.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=workspace,
                    GroupClassId=group.Id,MembershipId=pupil.Id,StudentId=pupil.StudentId,IsApproved=true,JoinedAt=now});
            db.TeacherGroupClasses.Add(group);
            for(int j=0;j<16;j++)
            {
                var lesson=new Lesson{Id=Guid.NewGuid(),WorkspaceId=workspace,GroupClassId=group.Id,
                    LegacyLessonId="scale06-query-"+groupIndex+"-"+j,Title="SQL comparison",LessonAt=now.AddDays(j),CreatedAt=now};
                foreach(var pupil in pupils)
                {
                    lesson.Participants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=workspace,
                        LessonId=lesson.Id,MembershipId=pupil.Id,StudentId=pupil.StudentId,ProgramId=pupil.ProgramId,
                        DurationMinutes=60,AttendanceStatus="Present",CreatedAt=now});
                    if(j==0)permits.Add(new(workspace.ToString("N"),"lesson-"+lesson.Id.ToString("N"),
                        pupil.StudentId.ToString("N"),"editor","tas-board-prototype",0,120,Guid.NewGuid().ToString("N"),
                        pupil.Id.ToString("N"),"student","","",lesson.Id));
                }
                db.Lessons.Add(lesson);
            }
            await db.SaveChangesAsync();
        }
        Assert.Equal(32,permits.Count);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(128,await db.Lessons.CountAsync());
            Assert.Equal(512,await db.LessonParticipants.CountAsync());
            await db.Database.ExecuteSqlRawAsync("""
                ANALYZE platform."Workspaces",platform."WorkspaceAccessModes",platform."Lessons",
                    platform."TeacherClasses",platform."TeacherGroupClasses",
                    platform."WorkspaceStudentMemberships",platform."LessonParticipants",platform."TeacherGroupEnrollments"
                """);
        }

        var probe=new Scale06SqlProbe();
        using var host=factory.WithWebHostBuilder(builder=>builder.ConfigureServices(services=>
            services.AddDbContext<PlatformDbContext>((_,options)=>options.AddInterceptors(probe))));
        using var bound=new CancellationTokenSource(TimeSpan.FromSeconds(60));
        async Task<Scale06QueryResult> Read(BoardPrototypeEndpoints.Permit permit,bool combined,bool capture=false)
        {
            await using var scope=host.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var observation=new Scale06SqlObservation(capture);
            Assert.True(probe.Active.TryAdd(db.ContextId.InstanceId,observation));
            var conn=db.Database.GetDbConnection();
            StateChangeEventHandler state=(_,args)=>{if(args.CurrentState==ConnectionState.Open)observation.LogicalOpens++;};
            conn.StateChange+=state;
            var started=Stopwatch.GetTimestamp();
            try
            {
                // Both shapes compare just the identical fresh mode/resource
                // predicates; session/signature checks are tested separately.
                var allowed=combined?await Scale06RejectedCombinedQuery(db,permit,bound.Token):
                    await BoardPrototypeEndpoints.ModeRevisionMatchesAsync(permit,db,bound.Token) &&
                    await BoardPrototypeEndpoints.CanUseResourceAsync(permit,BoardPrototypeEndpoints.PermitPrincipal(permit),db,bound.Token);
                return new(allowed,Stopwatch.GetElapsedTime(started).TotalMilliseconds,observation);
            }
            finally
            {
                conn.StateChange-=state;
                probe.Active.TryRemove(db.ContextId.InstanceId,out _);
            }
        }
        var representative=permits[0];
        // Warm both EF query shapes before measuring; capture actual executed
        // parameterized SELECTs, not an approximation from hand-written EXPLAIN.
        Assert.True((await Read(representative,false)).Allowed);
        Assert.True((await Read(representative,true)).Allowed);
        var oldShape=await Read(representative,false,true);
        var newShape=await Read(representative,true,true);
        Assert.True(oldShape.Allowed&&newShape.Allowed);
        Assert.Equal(2,oldShape.Observation.Commands);
        Assert.Equal(1,newShape.Observation.Commands);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            foreach(var (label,shape) in new[]{("separate",oldShape),("combined",newShape)})
            {
                int i=0;
                foreach(var sql in shape.Observation.Sql)
                {
                    Assert.StartsWith("SELECT",sql.Text.TrimStart(),StringComparison.OrdinalIgnoreCase);
                    // Helper reports plan nodes, indexes, buffers and timing
                    // only; never raw SQL, parameter values or plan predicates.
                    await Sa05PostgresProfile.ExplainAsync(db,"scale06-"+label+"-"+(++i),sql.Text,sql.Parameters);
                }
            }
        }

        foreach(var denied in new[]{
            representative with {modeRevision=1},
            representative with {lesson=permits.First(x=>x.workspace!=representative.workspace).lesson},
            representative with {lesson=permits.First(x=>x.workspace==representative.workspace&&x.lesson!=representative.lesson).lesson}})
        {
            Assert.False((await Read(denied,false)).Allowed);
            Assert.False((await Read(denied,true)).Allowed);
        }
        // Alternating order across bounded batches, same database/runner,
        // same exact inputs. No arbitrary latency assertion on shared CI.
        var separate=new List<Scale06QueryResult>();var combined=new List<Scale06QueryResult>();
        for(int round=0;round<2;round++)
        foreach(var batch in permits.Chunk(4))
        {
            async Task Batch(bool useCombined,List<Scale06QueryResult> target)
            {
                var results=await Task.WhenAll(batch.Select(p=>Read(p,useCombined)));
                Assert.All(results,x=>Assert.True(x.Allowed));
                Assert.All(results,x=>Assert.Equal(useCombined?1:2,x.Observation.Commands));
                target.AddRange(results);
            }
            if((separate.Count/4)%2==0){await Batch(false,separate);await Batch(true,combined);}
            else{await Batch(true,combined);await Batch(false,separate);}
        }
        Assert.Equal(64,separate.Count);Assert.Equal(64,combined.Count);
        static object Summary(List<Scale06QueryResult> rows)
        {
            var sorted=rows.Select(x=>x.Ms).Order().ToArray();
            double P(double fraction)=>sorted[(int)Math.Ceiling(sorted.Length*fraction)-1];
            return new{samples=rows.Count,p50Ms=P(.5),p95Ms=P(.95),maxMs=sorted[^1],
                commands=rows.Sum(x=>x.Observation.Commands),logicalOpens=rows.Sum(x=>x.Observation.LogicalOpens)};
        }
        Console.WriteLine("SCALE06_QUERY_SHAPES "+JsonSerializer.Serialize(new{
            fixture="2 workspaces, 8 groups, 32 pupils, 128 lessons, 512 participant rows, 4 workers",
            separate=Summary(separate),combined=Summary(combined),negativeCases=3,
            scope="fresh mode/resource queries only; no session-policy, browser or full-load acceptance"}));
    }
}
