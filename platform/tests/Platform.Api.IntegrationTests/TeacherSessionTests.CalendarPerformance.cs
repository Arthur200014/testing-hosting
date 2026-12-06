using System.Data.Common;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task LessonRangeMatchesLegacyHistoryAndMeasuresBoundedProfile()
    {
        await ResetAsync(factory);
        var north = await SeedAsync(factory,"perf-north","perf-north@example.invalid","owner");
        var south = await SeedAsync(factory,"perf-south","perf-south@example.invalid","owner");
        var pupil = await SeedStudentAsync(factory,north.WorkspaceId,"Synthetic pupil",true);
        var foreign = await SeedStudentAsync(factory,south.WorkspaceId,"Foreign pupil",true);
        var anchor = new DateTimeOffset(2030, 6, 1, 21, 0, 0, TimeSpan.Zero);
        const int days = 480;
        await using(var seed = factory.Services.CreateAsyncScope())
        {
            var db = seed.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var members = await db.WorkspaceStudentMemberships.Where(m=>m.Id==pupil || m.Id==foreign).ToArrayAsync();
            foreach(var m in members)
            {
                int count = m.Id == pupil ? days : 8;
                for(int i=0;i<count;i++)
                {
                    var at = m.Id == pupil ? anchor.AddDays(i-240) : anchor.AddDays(i);
                    var lesson = new Lesson { Id=Guid.NewGuid(), WorkspaceId=m.WorkspaceId,
                        LegacyLessonId="perf-"+i, LessonAt=at, CreatedAt=at, Title="Synthetic lesson" };
                    lesson.Participants.Add(new LessonParticipant { Id=Guid.NewGuid(), WorkspaceId=m.WorkspaceId,
                        MembershipId=m.Id, StudentId=m.StudentId, ProgramId=m.ProgramId,
                        DurationMinutes=60, AttendanceStatus="Present", TopicComment=new string('x',256), CreatedAt=at });
                    db.Lessons.Add(lesson);
                }
            }
            await db.SaveChangesAsync();
        }
        var counter = new LessonReadCommandCounter();
        using var host = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<PlatformDbContext>((_, options) => options.AddInterceptors(counter))));
        using var client = host.CreateClient();
        const string path="/api/v1/teacher/lessons";
        const string range="?from=2030-06-02T00:00:00%2B03:00&to=2030-06-09T00:00:00%2B03:00";
        Assert.Equal(HttpStatusCode.Unauthorized,(await client.GetAsync(path+range)).StatusCode);
        using var login=await LoginAsync(client,"perf-north","perf-north@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        async Task<(JsonElement[] Rows, int Bytes, double Ms, int Commands)> Read(string suffix)
        {
            int before=counter.Count;
            var watch=Stopwatch.StartNew();
            using var response=await client.GetAsync(path+suffix);
            response.EnsureSuccessStatusCode();
            var bytes=await response.Content.ReadAsByteArrayAsync();
            watch.Stop();
            return (JsonSerializer.Deserialize<JsonElement[]>(bytes)!,bytes.Length,watch.Elapsed.TotalMilliseconds,counter.Count-before);
        }
        var full=await Read("");
        var bounded=await Read(range);
        const string dayRange="?from=2030-06-02T00:00:00%2B03:00&to=2030-06-03T00:00:00%2B03:00";
        var day=await Read(dayRange);
        Assert.Equal(bounded.Rows.Where(x=>x.GetProperty("lessonAt").GetDateTimeOffset()<anchor.AddDays(1)).Select(x=>x.GetRawText()),
            day.Rows.Select(x=>x.GetRawText()));
        Assert.Single(day.Rows);
        Assert.Equal(days,full.Rows.Length);
        Assert.Equal(7,bounded.Rows.Length);
        Assert.Equal(full.Rows.Where(x=>x.GetProperty("lessonAt").GetDateTimeOffset()>=anchor &&
            x.GetProperty("lessonAt").GetDateTimeOffset()<anchor.AddDays(7)).Select(x=>x.GetRawText()),
            bounded.Rows.Select(x=>x.GetRawText()));
        Assert.True(bounded.Bytes < full.Bytes/10);
        Assert.True(full.Commands > 0 && bounded.Commands > 0);
        Assert.True(bounded.Commands <= full.Commands);
        Assert.Empty((await Read("?from=2040-01-01T00:00:00Z&to=2040-01-02T00:00:00Z")).Rows);
        foreach(var bad in new[]{"?from=2030-06-01T00:00:00Z",
            "?from=2030-06-01T00:00:00&to=2030-06-02T00:00:00Z",
            "?from=2030-06-02T00:00:00Z&to=2030-06-01T00:00:00Z",
            "?from=2030-01-01T00:00:00Z&to=2031-01-01T00:00:00Z",
            "?from=2030-06-01T00:00:00Z&from=2030-06-02T00:00:00Z&to=2030-06-03T00:00:00Z"})
            Assert.Equal(HttpStatusCode.BadRequest,(await client.GetAsync(path+bad)).StatusCode);
        var legacyTimes=new List<double>(); var rangeTimes=new List<double>(); var dayTimes=new List<double>();
        for(int i=0;i<20;i++)
        {
            if(i%2==0){legacyTimes.Add((await Read("")).Ms);rangeTimes.Add((await Read(range)).Ms);}
            else{rangeTimes.Add((await Read(range)).Ms);legacyTimes.Add((await Read("")).Ms);}
            dayTimes.Add((await Read(dayRange)).Ms);
        }
        static double P95(List<double> values)=>values.Order().ElementAt((int)Math.Ceiling(values.Count*.95)-1);
        // No absolute latency threshold on shared CI runners; report measured values.
        Console.WriteLine("SA05_BASELINE "+JsonSerializer.Serialize(new{
            fixture="480 workspace lessons, 8 foreign lessons; 7-day window; TestServer + real PostgreSQL",
            legacy=new{rows=full.Rows.Length,bytes=full.Bytes,firstMs=full.Ms,p95Ms=P95(legacyTimes),commands=full.Commands},
            bounded=new{rows=bounded.Rows.Length,bytes=bounded.Bytes,firstMs=bounded.Ms,p95Ms=P95(rangeTimes),commands=bounded.Commands},
            dashboardDay=new{rows=day.Rows.Length,bytes=day.Bytes,firstMs=day.Ms,p95Ms=P95(dayTimes),commands=day.Commands},
            samples=20}));
        await using var verify=host.Services.CreateAsyncScope();
        var store=verify.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(days,await store.Lessons.CountAsync(l=>l.WorkspaceId==north.WorkspaceId));
        Assert.Equal(8,await store.Lessons.CountAsync(l=>l.WorkspaceId==south.WorkspaceId));
        // Representative parameterized SQL for the actual owner read shape.
        await Sa05PostgresProfile.ExplainAsync(store,"calendar-full",
            """SELECT "Id","LessonAt" FROM platform."Lessons" WHERE "WorkspaceId"=@workspace ORDER BY "LessonAt" DESC,"Id" """,
            ("workspace",north.WorkspaceId));
        await Sa05PostgresProfile.ExplainAsync(store,"calendar-week",
            """SELECT "Id","LessonAt" FROM platform."Lessons" WHERE "WorkspaceId"=@workspace AND "LessonAt">=@from AND "LessonAt"<@to ORDER BY "LessonAt" DESC,"Id" """,
            ("workspace",north.WorkspaceId),("from",anchor),("to",anchor.AddDays(7)));
        await Sa05PostgresProfile.ExplainAsync(store,"calendar-participants-prior-exists",
            """SELECT p."Id" FROM platform."LessonParticipants" p WHERE p."WorkspaceId"=@workspace AND EXISTS(SELECT 1 FROM platform."Lessons" l WHERE l."WorkspaceId"=p."WorkspaceId" AND l."Id"=p."LessonId" AND l."LessonAt">=@from AND l."LessonAt"<@to) ORDER BY p."Id" """,
            ("workspace",north.WorkspaceId),("from",anchor),("to",anchor.AddDays(7)));
        var selectedIds=bounded.Rows.Select(x=>x.GetProperty("id").GetGuid()).ToArray();
        await Sa05PostgresProfile.ExplainAsync(store,"calendar-participants-selected-ids",
            """SELECT p."Id" FROM platform."LessonParticipants" p WHERE p."WorkspaceId"=@workspace AND p."LessonId"=ANY(@lessonIds) ORDER BY p."Id" """,
            ("workspace",north.WorkspaceId),("lessonIds",selectedIds));
        await Sa05PostgresProfile.PoolAndLocksAsync();
        using var logout=await client.PostAsync("/api/v1/teacher-sessions/logout",null);
        logout.EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(path+range)).StatusCode);
    }

    private sealed class LessonReadCommandCounter : DbCommandInterceptor
    {
        private int count;
        public int Count => Volatile.Read(ref count);
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,CommandEventData eventData,InterceptionResult<DbDataReader> result,CancellationToken cancellationToken=default)
        { Interlocked.Increment(ref count); return base.ReaderExecutingAsync(command,eventData,result,cancellationToken); }
    }
}
