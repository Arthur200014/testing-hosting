using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task WorkspaceOfflineActivationRefusesConnectedLegacySignalRWriter()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"activation-hub","activation-hub@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Activation realtime pupil",true);
        Guid classId=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            db.TeacherClasses.Add(new TeacherClass{Id=classId,WorkspaceId=owner.WorkspaceId,
                StudentMembershipId=pupil,StudentId=member.StudentId,Title="Synthetic realtime class",RequestId=Guid.NewGuid()});
            await db.SaveChangesAsync();
        }
        var config=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")!){Pooling=false};
        Assert.Equal("platform_tests",config.Database);Assert.Equal("platform_tests",config.Username);
        Assert.Contains(config.Host,new[]{"test-db","localhost","127.0.0.1","::1"});
        var cs=config.ConnectionString;
        await using var host=SignalRHost().WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["WorkspaceActivation:TestAdmission"]="true"})));
        using var client=host.CreateClient();
        var login=await LoginAsync(client,"activation-hub","activation-hub@example.invalid",Password);
        Assert.Equal(HttpStatusCode.OK,login.StatusCode);
        var session=(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);
        var reply=await client.PostAsync("/api/v1/teacher/board-prototype/classes/individual/"+classId+"/permit",null);
        Assert.Equal(HttpStatusCode.OK,reply.StatusCode);
        var permit=await reply.Content.ReadFromJsonAsync<JsonElement>();
        using var socket=await RtConnect(host);
        Assert.True((await RtCall(socket,"Join",permit.GetProperty("token").GetString()!)).TryGetProperty("result",out _));
        var seed=await RtCall(socket,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),ciphertext=new byte[32],iv=new byte[12]});
        Assert.Equal(1,seed.GetProperty("result").GetProperty("revision").GetInt32());
        var request=new WorkspaceActivationRequest(owner.WorkspaceId,owner.MembershipId,Password,0,
            "ACTIVATE-RESTRICTED-OFFLINE",[],[],[],[]);
        await using var blocker=new NpgsqlConnection(cs);await blocker.OpenAsync();
        await using var observer=new NpgsqlConnection(cs);await observer.OpenAsync();
        await using var tx=await blocker.BeginTransactionAsync();
        var workspace=permit.GetProperty("workspace").GetString()!;
        var room=permit.GetProperty("board").GetString()!;
        await using(var q=new NpgsqlCommand("""
            SELECT revision FROM tas_board_rt01_test.heads WHERE workspace=@w AND board=@b FOR UPDATE
            """,blocker,tx))
        {
            q.Parameters.AddWithValue("w",workspace);q.Parameters.AddWithValue("b",room);
            Assert.Equal(1,(int)(await q.ExecuteScalarAsync())!);
        }
        var operation=Guid.NewGuid();
        var pending=RtCall(socket,"Submit",new{protocolVersion=1,operationId=operation,ciphertext=new byte[32],iv=new byte[12]});
        bool waiting=false;
        for(int i=0;i<120&&!pending.IsCompleted;i++)
        {
            await using var q=new NpgsqlCommand("""
                SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE @pid=ANY(pg_blocking_pids(pid)))
                """,observer);
            q.Parameters.AddWithValue("pid",blocker.ProcessID);
            waiting=await q.ExecuteScalarAsync() is true;if(waiting)break;await Task.Delay(50);
        }
        Assert.True(waiting,"Expected a live SignalR write blocked on its journal head.");
        Assert.Equal("busy",(await WorkspaceOfflineActivation.ActivateAsync(cs,request)).Status);
        await tx.CommitAsync();
        var ack=await pending;Assert.Equal(2,ack.GetProperty("result").GetProperty("revision").GetInt32());
        await using(var q=new NpgsqlCommand("""
            SELECT count(*)::int FROM tas_board_rt01_test.frames WHERE workspace=@w AND board=@b AND operation=@operation
            """,observer))
        {
            q.Parameters.AddWithValue("w",workspace);q.Parameters.AddWithValue("b",room);q.Parameters.AddWithValue("operation",operation);
            Assert.Equal(1,(int)(await q.ExecuteScalarAsync())!);
        }
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Legacy,0),
                await WorkspaceAccessModeReader.ReadAsync(db,owner.WorkspaceId,default));
        }
    }

    // A distinct, randomly named disposable database is mandatory: this test
    // exercises the REAL PostgreSQL database connection admission gate.
    [Fact]
    public async Task WorkspaceOfflineActivationRejectsLiveWritersAndCommitsOnlyConfirmedGrants()
    {
        var config=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")!);
        Assert.Equal("platform_tests",config.Database);
        Assert.Equal("platform_tests",config.Username);
        Assert.Contains(config.Host,new[]{"test-db","localhost","127.0.0.1","::1"});
        var name="tas_activation_"+Guid.NewGuid().ToString("N");
        config.Database="postgres";config.Pooling=false;
        await using var control=new NpgsqlConnection(config.ConnectionString);
        await control.OpenAsync();
        config.Database=name;
        var cs=config.ConnectionString;
        using var quote=new NpgsqlCommandBuilder();
        var quoted=quote.QuoteIdentifier(name);
        async Task Command(string sql)
        {
            await using var cmd=new NpgsqlCommand(sql,control);
            await cmd.ExecuteNonQueryAsync();
        }
        async Task<bool> OpenGate()
        {
            await using var cmd=new NpgsqlCommand("SELECT datallowconn FROM pg_database WHERE datname=@name",control);
            cmd.Parameters.AddWithValue("name",name);
            return await cmd.ExecuteScalarAsync() is true;
        }
        async Task<int> OtherBackends()
        {
            await using var cmd=new NpgsqlCommand("""
                SELECT count(*)::int FROM pg_stat_activity WHERE datname=@name AND backend_type IS DISTINCT FROM 'autovacuum worker'
                """,control);
            cmd.Parameters.AddWithValue("name",name);
            return (int)(await cmd.ExecuteScalarAsync())!;
        }
        async Task Drain()
        {
            for(int i=0;i<200;i++)
            {
                if(await OtherBackends()==0)return;
                await Task.Delay(50);
            }
            Assert.Equal(0,await OtherBackends());
        }
        PlatformDbContext Db()=>new(new DbContextOptionsBuilder<PlatformDbContext>()
            .UseNpgsql(cs,pg=>pg.MigrationsHistoryTable("__EFMigrationsHistory","public")).Options);
        WebApplicationFactory<Program> Host()=>factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{
                ["Database:ConnectionString"]=cs,
                ["WorkspaceActivation:TestAdmission"]="true",
                ["BoardPrototype:Enabled"]="true",
                ["BoardPrototype:SigningKey"]=Convert.ToBase64String(Enumerable.Repeat((byte)0x79,32).ToArray()),
                ["BoardPrototype:SceneRootKey"]=Convert.ToBase64String(Enumerable.Repeat((byte)0x7a,32).ToArray())})));
        var north=Guid.NewGuid();var south=Guid.NewGuid();var ownerId=Guid.NewGuid();var memberId=Guid.NewGuid();
        var foreignMember=Guid.NewGuid();var first=Guid.NewGuid();var second=Guid.NewGuid();var foreignClass=Guid.NewGuid();
        var material=Guid.NewGuid();var hiddenMaterial=Guid.NewGuid();var pupilMember=Guid.NewGuid();var board=Guid.NewGuid();
        const string slug="activation-north",foreignSlug="activation-south",ownerEmail="activation-owner@example.invalid",
            teacherEmail="activation-teacher@example.invalid",code="SYNTHETIC-ACTIVATION-PUPIL";
        var request=new WorkspaceActivationRequest(north,ownerId,Password,0,"ACTIVATE-RESTRICTED-OFFLINE",
            [memberId],[new(memberId,"individual",first)],[new(memberId,"finance.read")],[material]);
        await Command("CREATE DATABASE "+quoted);
        try
        {
            await using(var db=Db())
            {
                await db.Database.MigrateAsync();
                var owner=new TeacherUser{Id=Guid.NewGuid(),Email=ownerEmail,NormalizedEmail=ownerEmail.ToUpperInvariant()};
                var teacher=new TeacherUser{Id=Guid.NewGuid(),Email=teacherEmail,NormalizedEmail=teacherEmail.ToUpperInvariant()};
                owner.PasswordHash=new PasswordHasher<TeacherUser>().HashPassword(owner,Password);
                teacher.PasswordHash=new PasswordHasher<TeacherUser>().HashPassword(teacher,Password);
                var w1=new Workspace{Id=north,Slug=slug};var w2=new Workspace{Id=south,Slug=foreignSlug};
                db.WorkspaceMemberships.AddRange(
                    new WorkspaceMembership{Id=ownerId,Workspace=w1,TeacherUser=owner,Role="owner"},
                    new WorkspaceMembership{Id=memberId,Workspace=w1,TeacherUser=teacher,Role="teacher"},
                    new WorkspaceMembership{Id=foreignMember,Workspace=w2,TeacherUser=teacher,Role="teacher"});
                var hasher=new StudentCodeHasher(Convert.FromBase64String(ApiFactory.Pepper));
                Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalizedSlug));
                Assert.True(hasher.TryNormalizeCode(code,out var normalizedCode));
                foreach(var (w,id,member) in new[]{(w1,first,pupilMember),(w1,second,Guid.NewGuid()),(w2,foreignClass,Guid.NewGuid())})
                {
                    var p=db.Programs.Local.SingleOrDefault(x=>x.WorkspaceId==w.Id)
                        ??new LearningProgram{Id=Guid.NewGuid(),WorkspaceId=w.Id,Code="MATH",DisplayName="Synthetic mathematics"};
                    if(!db.Programs.Local.Contains(p))db.Programs.Add(p);
                    var student=new Student{Id=Guid.NewGuid(),DisplayName="Synthetic pupil"};
                    db.WorkspaceStudentMemberships.Add(new WorkspaceStudentMembership{Id=member,WorkspaceId=w.Id,
                        Program=p,Student=student,CodeHash=member==pupilMember?hasher.Hash(normalizedSlug,normalizedCode):System.Security.Cryptography.SHA256.HashData(Guid.NewGuid().ToByteArray())});
                    db.TeacherClasses.Add(new TeacherClass{Id=id,WorkspaceId=w.Id,StudentMembershipId=member,
                        StudentId=student.Id,RequestId=Guid.NewGuid(),Title="Synthetic class"});
                }
                db.TeacherMaterials.AddRange(new[]{material,hiddenMaterial}.Select(id=>new TeacherMaterial{Id=id,WorkspaceId=north,
                    Title="Synthetic resource",Url="https://example.invalid/material",CreatedAt=DateTimeOffset.UtcNow}));
                await db.SaveChangesAsync();
            }
            // Owner identity, expected revision, full roster and foreign
            // resource validation must fail without leaving admission closed.
            foreach(var (invalid,status) in new[]{
                (request with{OwnerPassword="incorrect-password"},"owner_denied"),
                (request with{OwnerMembershipId=memberId},"owner_denied"),
                (request with{ExpectedRevision=1},"mode_conflict"),
                (request with{Teachers=[] ,Classes=[],Finance=[]},"roster_changed"),
                (request with{Classes=[new(memberId,"individual",foreignClass)]},"invalid_resource"),
                (request with{Confirmation=""},"invalid_manifest")})
            {
                Assert.Equal(status,(await WorkspaceOfflineActivation.ActivateAsync(cs,invalid)).Status);
                Assert.True(await OpenGate());
            }
            // Existing shadow grants require explicit inclusion.
            await using(var db=Db())
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."TeacherClassAssignments"
                      (workspace_id,id,teacher_membership_id,individual_class_id,created_by,created_at)
                    VALUES ({north},{Guid.NewGuid()},{memberId},{first},{ownerId},now())
                    """);
            Assert.Equal("unconfirmed_grants",(await WorkspaceOfflineActivation.ActivateAsync(cs,
                request with{Classes=[]})).Status);
            Assert.True(await OpenGate());
            // Even an old binary/uncooperative writer without the process
            // lease cannot be ignored while its database backend is live.
            await using(var uncooperative=new NpgsqlConnection(cs))
            {
                await uncooperative.OpenAsync();
                Assert.Equal("busy",(await WorkspaceOfflineActivation.ActivateAsync(cs,request)).Status);
                Assert.True(await OpenGate());
            }

            const string teacherPrefix="/api/v1/teacher/board-prototype/";
            const string studentPrefix="/api/v1/student/board-prototype/";
            const string access="/api/v1/board-prototype/access";
            const string grantPath="/api/v1/teacher/workspace-access/class-assignments";
            async Task<TeacherLoginResponse> Login(HttpClient client,string w,string email)
            {
                client.DefaultRequestHeaders.Authorization=null;
                var reply=await LoginAsync(client,w,email,Password);
                Assert.Equal(HttpStatusCode.OK,reply.StatusCode);
                var login=(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
                client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",login.AccessToken);
                return login;
            }
            async Task<string> Permit(HttpClient c,string prefix,Guid id)
            {
                var response=await c.PostAsync(prefix+"classes/individual/"+id+"/permit",null);
                Assert.Equal(HttpStatusCode.OK,response.StatusCode);
                return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
            }
            async Task<Guid[]> Classes(HttpClient c)=> (await c.GetFromJsonAsync<JsonElement[]>(teacherPrefix+"classes"))!
                .Select(x=>x.GetProperty("id").GetGuid()).Order().ToArray();
            string oldTeacher,oldOwner,oldForeign,oldStudent,oldTeacherPermit,oldStudentPermit,oldForeignPermit,oldBoundStudent;
            await using(var host=Host())
            {
                using var teacher=host.CreateClient();using var owner=host.CreateClient();using var foreign=host.CreateClient();
                using var student=host.CreateClient();using var boundStudent=host.CreateClient();
                var t=await Login(teacher,slug,teacherEmail);
                Assert.False(t.RestrictedPilot);oldTeacher=t.AccessToken;
                oldOwner=(await Login(owner,slug,ownerEmail)).AccessToken;
                oldForeign=(await Login(foreign,foreignSlug,teacherEmail)).AccessToken;
                Assert.Equal(new[]{first,second}.Order().ToArray(),await Classes(teacher));
                oldTeacherPermit=await Permit(teacher,teacherPrefix,first);
                oldForeignPermit=await Permit(foreign,teacherPrefix,foreignClass);
                var login=await student.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code,persistent=false});
                Assert.Equal(HttpStatusCode.OK,login.StatusCode);
                oldStudent=(await login.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
                student.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",oldStudent);
                oldStudentPermit=await Permit(student,studentPrefix,first);
                var bound=await boundStudent.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code,persistent=true});
                Assert.Equal(HttpStatusCode.OK,bound.StatusCode);
                oldBoundStudent=(await bound.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
                Assert.Equal(HttpStatusCode.NoContent,(await student.PostAsJsonAsync(access,new{token=oldStudentPermit})).StatusCode);
                // The live host holds its process lease even between requests.
                Assert.Equal("busy",(await WorkspaceOfflineActivation.ActivateAsync(cs,request)).Status);
                await using var blocker=new NpgsqlConnection(cs);await blocker.OpenAsync();
                await using var tx=await blocker.BeginTransactionAsync();
                await using(var cmd=new NpgsqlCommand("""LOCK TABLE platform."IndependentBoards" IN SHARE MODE""",blocker,tx))
                    await cmd.ExecuteNonQueryAsync();
                var pending=teacher.PutAsJsonAsync(teacherPrefix+"boards/"+board,new{title="Synthetic legacy board",individualClassId=second});
                bool waiting=false;
                for(int i=0;i<160&&!pending.IsCompleted;i++)
                {
                    await using var q=new NpgsqlCommand("""
                        SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=@name AND @pid=ANY(pg_blocking_pids(pid)))
                        """,control);
                    q.Parameters.AddWithValue("name",name);q.Parameters.AddWithValue("pid",blocker.ProcessID);
                    waiting=await q.ExecuteScalarAsync() is true;
                    if(waiting)break;
                    await Task.Delay(50);
                }
                Assert.True(waiting,"Expected the real legacy write to reach the blocked SQL statement.");
                Assert.Equal("busy",(await WorkspaceOfflineActivation.ActivateAsync(cs,request)).Status);
                Assert.True(await OpenGate());
                await tx.CommitAsync();
                Assert.Equal(HttpStatusCode.OK,(await pending).StatusCode);
            }
            await Drain();
            // The stopped host cannot carry a stale authorization across the
            // cutover. Successful activation intentionally leaves gate closed.
            var result=await WorkspaceOfflineActivation.ActivateAsync(cs,request);
            Assert.Equal(new WorkspaceActivationResult("activated",true),result);
            Assert.False(await OpenGate());
            await using(var denied=new NpgsqlConnection(cs))
            {
                var refusal=await Assert.ThrowsAsync<PostgresException>(()=>denied.OpenAsync());
                Assert.Equal("55000",refusal.SqlState);
            }
            await Command("ALTER DATABASE "+quoted+" ALLOW_CONNECTIONS true");
            await using(var db=Db())
            {
                Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Restricted,1),
                    await WorkspaceAccessModeReader.ReadAsync(db,north,default));
                Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Legacy,0),
                    await WorkspaceAccessModeReader.ReadAsync(db,south,default));
                Assert.Equal(1,await db.Database.SqlQueryRaw<int>(
                    """SELECT count(*)::int AS "Value" FROM platform."WorkspaceAccessActivationReceipts" WHERE revision=1 AND teacher_count=1 AND class_count=1 AND finance_count=1 AND material_count=1 AND octet_length(manifest_sha256)=32""").SingleAsync());
                Assert.Equal(1,await db.Database.SqlQueryRaw<int>(
                    """SELECT count(*)::int AS "Value" FROM platform."IndependentBoards" """).SingleAsync());
                Assert.Equal(1,await db.Database.SqlQueryRaw<int>(
                    """SELECT count(*)::int AS "Value" FROM platform."TeacherClassAssignments" WHERE revoked_at IS NULL""").SingleAsync());
            }
            Assert.Equal("mode_conflict",(await WorkspaceOfflineActivation.ActivateAsync(cs,request)).Status);
            Assert.True(await OpenGate());
            await using(var host=Host())
            {
                using var teacher=host.CreateClient();using var owner=host.CreateClient();using var foreign=host.CreateClient();
                using var student=host.CreateClient();
                teacher.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",oldTeacher);
                owner.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",oldOwner);
                foreign.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",oldForeign);
                student.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",oldBoundStudent);
                Assert.Equal(HttpStatusCode.Forbidden,(await teacher.GetAsync(teacherPrefix+"classes")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden,(await owner.GetAsync(teacherPrefix+"classes")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden,(await student.GetAsync(studentPrefix+"classes")).StatusCode);
                Assert.Equal(new[]{foreignClass},await Classes(foreign));
                Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(access,new{token=oldTeacherPermit})).StatusCode);
                Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(access,new{token=oldStudentPermit})).StatusCode);
                Assert.Equal(HttpStatusCode.NoContent,(await student.PostAsJsonAsync(access,new{token=oldForeignPermit})).StatusCode);
                // A direct nonpersistent pupil JWT is still compatible, but
                // only a newly issued permit for the current revision works.
                student.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",oldStudent);
                var newPermit=await Permit(student,studentPrefix,first);
                Assert.Equal(HttpStatusCode.NoContent,(await student.PostAsJsonAsync(access,new{token=newPermit})).StatusCode);
                Assert.True((await Login(teacher,slug,teacherEmail)).RestrictedPilot);
                Assert.Equal(new[]{first},await Classes(teacher));
                Assert.Equal(HttpStatusCode.NotFound,(await teacher.PostAsync(teacherPrefix+"classes/individual/"+second+"/permit",null)).StatusCode);
                Assert.Equal(HttpStatusCode.OK,(await teacher.GetAsync("/api/v1/teacher/tuition-invoices")).StatusCode);
                var visible=await teacher.GetFromJsonAsync<JsonElement[]>("/api/v1/teacher/materials");
                Assert.Equal(material,Assert.Single(visible!).GetProperty("id").GetGuid());
                Assert.False((await Login(owner,slug,ownerEmail)).RestrictedPilot);
                Assert.Equal(new[]{first,second}.Order().ToArray(),await Classes(owner));
                Assert.Equal(HttpStatusCode.Created,(await owner.PostAsJsonAsync(grantPath,
                    new{requestId=Guid.NewGuid(),teacherMembershipId=memberId,classKind="individual",classId=second})).StatusCode);
                Assert.Equal(new[]{first,second}.Order().ToArray(),await Classes(teacher));
            }
        }
        finally
        {
            // Cleanup can only touch this unique disposable database, never
            // the normal test database or a hosted connection.
            await Command("ALTER DATABASE "+quoted+" ALLOW_CONNECTIONS true");
            await Command("DROP DATABASE "+quoted+" WITH (FORCE)");
        }
    }
}
