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
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task RestrictedCabinetRealReadsLessonWritesAndHomeworkCannotBypassClassGrant_HttpSessionRace()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"http-race-north","http-race-north@example.invalid","owner");
        var south=await SeedAsync(factory,"http-race-south","http-race-south@example.invalid","teacher");
        var member=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,
                TeacherUserId=south.TeacherId,Role="teacher"});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true",
                ["TeacherAssignments:RestrictedTestWorkspaceId"]=north.WorkspaceId.ToString()})));
        using var writer=host.CreateClient();
        using var logout=host.CreateClient();
        var login=await LoginAsync(writer,"http-race-north","http-race-south@example.invalid",Password);
        Assert.Equal(HttpStatusCode.OK,login.StatusCode);
        var token=(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        writer.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        logout.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        const string profile="/api/v1/teacher/profile";
        Assert.Equal(HttpStatusCode.OK,(await writer.PatchAsJsonAsync(profile,new{displayName="Before logout"})).StatusCode);
        await using var blockerScope=factory.Services.CreateAsyncScope();
        await using var observerScope=factory.Services.CreateAsyncScope();
        var blocker=blockerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var observer=observerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await using var tx=await blocker.Database.BeginTransactionAsync();
        await blocker.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT 1 FROM platform."TeacherProfiles" WHERE "TeacherUserId"={south.TeacherId} FOR UPDATE
            """);
        var pid=await blocker.Database.SqlQueryRaw<int>("SELECT pg_backend_pid() AS \"Value\"").SingleAsync();
        var pending=writer.PatchAsJsonAsync(profile,new{displayName="After logout"});
        var observed=false;
        for(var i=0;i<160&&!pending.IsCompleted;i++)
        {
            observed=await observer.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM pg_stat_activity a
                 WHERE {pid}=ANY(pg_blocking_pids(a.pid)) AND a.query LIKE '%INSERT INTO platform."TeacherProfiles"%') AS "Value"
                """).SingleAsync();
            if(observed)break;
            await Task.Delay(50);
        }
        Assert.True(observed,"Expected blocked profile write");
        // On the old implementation logout is free to commit while the
        // profile write holds the team advisory lock. On the fixed version
        // logout waits on the session row; either ordering is linearizable.
        var logoutTask=logout.PostAsync("/api/v1/teacher-sessions/logout",null);
        bool logoutWaits=false;
        for(var i=0;i<160&&!logoutTask.IsCompleted;i++)
        {
            logoutWaits=await observer.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM pg_stat_activity a
                JOIN pg_stat_activity b ON b.pid=ANY(pg_blocking_pids(a.pid))
                WHERE a.query LIKE '%UPDATE platform."TeacherSessions"%'
                  AND {pid}=ANY(pg_blocking_pids(b.pid))) AS "Value"
                """).SingleAsync();
            if(logoutWaits)break;
            await Task.Delay(50);
        }
        Assert.True(logoutWaits||logoutTask.IsCompleted,"Expected logout commit or exact writer dependency");
        if(!logoutWaits)Assert.Equal(HttpStatusCode.NoContent,(await logoutTask).StatusCode);
        await tx.CommitAsync();
        var reply=await pending;
        Assert.Equal(HttpStatusCode.NoContent,(await logoutTask).StatusCode);
        var saved=await observer.Database.SqlQuery<string>($"""
            SELECT "DisplayName" AS "Value" FROM platform."TeacherProfiles" WHERE "TeacherUserId"={south.TeacherId}
            """).SingleAsync();
        if(logoutWaits)
        {
            Assert.Equal(HttpStatusCode.OK,reply.StatusCode);
            Assert.Equal("After logout",saved);
        }
        else
        {
            Assert.Equal("Before logout",saved);
            Assert.Equal(HttpStatusCode.Forbidden,reply.StatusCode);
        }
        Assert.Equal(HttpStatusCode.Forbidden,(await writer.GetAsync(profile)).StatusCode);
    }

    // Exercise every independent HTTP transaction owner, not just the
    // profile helper. A real PostgreSQL blocker proves the ordering; use
    // actual HTTP logout and inspect persisted business state after commit.
    [Theory]
    [InlineData("profile",false)]
    [InlineData("file",false)]
    [InlineData("file",true)]
    [InlineData("grade",false)]
    [InlineData("grade",true)]
    [InlineData("price",false)]
    [InlineData("price",true)]
    public async Task RestrictedCabinetRealReadsLessonWritesAndHomeworkCannotBypassClassGrant_HttpMutationOrdering(string kind,bool writeFirst)
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"http-order-north","http-order-north@example.invalid","owner");
        var south=await SeedAsync(factory,"http-order-south","http-order-south@example.invalid","teacher");
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Synthetic HTTP race pupil",true);
        var member=Guid.NewGuid();var classroom=Guid.NewGuid();var assignment=Guid.NewGuid();var operation=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,TeacherUserId=south.TeacherId,Role="teacher"});
            db.TeacherClasses.Add(new TeacherClass{Id=classroom,WorkspaceId=north.WorkspaceId,RequestId=Guid.NewGuid(),
                StudentMembershipId=pupil,StudentId=m.StudentId,Title="Synthetic HTTP class",PriceAmount=1200,PriceCurrency="RUB",PriceBasis="lesson"});
            var task=Guid.NewGuid();var now=DateTimeOffset.UtcNow;
            db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=task,WorkspaceId=north.WorkspaceId,ProgramId=m.ProgramId,
                RequestId=Guid.NewGuid(),Title="Synthetic race task",Prompt="Solve",CreatedAt=now});
            db.NativeHomeworkAssignments.Add(new NativeHomeworkAssignment{Id=assignment,WorkspaceId=north.WorkspaceId,ProgramId=m.ProgramId,
                MembershipId=pupil,StudentId=m.StudentId,TaskId=task,RequestId=Guid.NewGuid(),IndividualClassId=classroom,
                AssignedAt=now,DeadlineAt=now.AddDays(1),Answer="Synthetic answer",SubmissionId=Guid.NewGuid(),SubmittedAt=now});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true",
                ["TeacherAssignments:RestrictedTestWorkspaceId"]=north.WorkspaceId.ToString()})));
        using var owner=host.CreateClient();using var writer=host.CreateClient();using var logout=host.CreateClient();
        var ownerLogin=await LoginAsync(owner,"http-order-north","http-order-north@example.invalid",Password);
        Assert.Equal(HttpStatusCode.OK,ownerLogin.StatusCode);
        owner.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await ownerLogin.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        const string api="/api/v1/teacher/";
        Assert.Equal(HttpStatusCode.Created,(await owner.PostAsJsonAsync(api+"workspace-access/class-assignments",
            new{requestId=Guid.NewGuid(),teacherMembershipId=member,classKind="individual",classId=classroom})).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await owner.PostAsJsonAsync(api+"workspace-access/finance-grants",
            new{requestId=Guid.NewGuid(),teacherMembershipId=member,permission="finance.write"})).StatusCode);
        var login=await LoginAsync(writer,"http-order-north","http-order-south@example.invalid",Password);
        Assert.Equal(HttpStatusCode.OK,login.StatusCode);
        var token=(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        writer.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        logout.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        Assert.Equal(HttpStatusCode.OK,(await writer.PatchAsJsonAsync(api+"profile",new{displayName="Before logout"})).StatusCode);
        var (lockSql,pattern,success)=kind switch
        {
            "profile"=>("LOCK TABLE platform.\"TeacherProfiles\" IN SHARE MODE","%INSERT INTO platform.\"TeacherProfiles\"%",HttpStatusCode.OK),
            "file"=>("LOCK TABLE platform.\"TeacherFileAssets\" IN SHARE MODE","%INSERT INTO platform.\"TeacherFileAssets\"%",HttpStatusCode.Created),
            "grade"=>("LOCK TABLE platform.\"NativeHomeworkAssignments\" IN SHARE MODE","%UPDATE platform.\"NativeHomeworkAssignments\"%",HttpStatusCode.Created),
            "price"=>("LOCK TABLE platform.\"TeacherClasses\" IN SHARE MODE","%UPDATE platform.\"TeacherClasses\"%",HttpStatusCode.OK),
            _=>throw new ArgumentOutOfRangeException(nameof(kind))
        };
        Task<HttpResponseMessage> Write()=>kind switch
        {
            "profile"=>writer.PatchAsJsonAsync(api+"profile",new{displayName="After logout"}),
            "file"=>writer.PostAsync(api+"files/"+operation+"?fileName=fixture.txt&title=Race",new StringContent("synthetic bytes")),
            "grade"=>writer.PostAsJsonAsync(api+"homework/native/grades",new{requestId=operation,assignmentId=assignment,scorePercent=83,feedback="Synthetic grade"}),
            "price"=>writer.PatchAsJsonAsync(api+"finance/class-prices/individual/"+classroom,new{expectedRevision=1,priceAmount=1400,priceCurrency="RUB",priceBasis="lesson"}),
            _=>throw new ArgumentOutOfRangeException(nameof(kind))
        };
        await using var blockerScope=factory.Services.CreateAsyncScope();
        await using var observerScope=factory.Services.CreateAsyncScope();
        var blocker=blockerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var observer=observerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        async Task<int> WaitBlocked(int pid,string query,Task pending)
        {
            for(var i=0;i<160&&!pending.IsCompleted;i++)
            {
                var pids=await observer.Database.SqlQuery<int>($"""
                    SELECT a.pid AS "Value" FROM pg_stat_activity a
                    WHERE {pid}=ANY(pg_blocking_pids(a.pid)) AND a.query LIKE {query}
                    """).ToListAsync();
                if(pids.Count>0)return Assert.Single(pids);
                await Task.Delay(50);
            }
            throw new InvalidOperationException("Expected actual PostgreSQL blocker: "+query);
        }
        await using var tx=await blocker.Database.BeginTransactionAsync();
        if(writeFirst)
            // Fixed SQL literal selected by the test case, never concatenated.
            await blocker.Database.ExecuteSqlRawAsync(lockSql);
        else
            await blocker.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(8175201964312)");
        var pid=await blocker.Database.SqlQueryRaw<int>("SELECT pg_backend_pid() AS \"Value\"").SingleAsync();
        var pending=Write();
        var writerPid=await WaitBlocked(pid,writeFirst?pattern:"%pg_advisory_xact_lock%",pending);
        var logoutTask=logout.PostAsync("/api/v1/teacher-sessions/logout",null);
        if(writeFirst)
            await WaitBlocked(writerPid,"%UPDATE platform.\"TeacherSessions\"%",logoutTask);
        else
            Assert.Equal(HttpStatusCode.NoContent,(await logoutTask).StatusCode);
        await tx.CommitAsync();
        Assert.Equal(writeFirst?success:HttpStatusCode.Forbidden,(await pending).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await logoutTask).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await writer.GetAsync(api+"profile")).StatusCode);
        switch(kind)
        {
            case "profile":
                Assert.Equal(writeFirst?"After logout":"Before logout",await observer.Database.SqlQuery<string>($"""
                    SELECT "DisplayName" AS "Value" FROM platform."TeacherProfiles" WHERE "TeacherUserId"={south.TeacherId}
                    """).SingleAsync());break;
            case "file":
                var files=await observer.TeacherFileAssets.AsNoTracking().Where(x=>x.WorkspaceId==north.WorkspaceId&&x.RequestId==operation).ToListAsync();
                Assert.Equal(writeFirst?1:0,files.Count);
                if(writeFirst)Assert.True(await observer.TeacherFileContents.AnyAsync(x=>x.FileId==files[0].Id));
                break;
            case "grade":
                var grade=await observer.NativeHomeworkAssignments.AsNoTracking().SingleAsync(x=>x.Id==assignment);
                Assert.Equal(writeFirst?83:(int?)null,grade.ScorePercent);
                Assert.Equal(writeFirst?operation:(Guid?)null,grade.GradeRequestId);break;
            case "price":
                var cls=await observer.TeacherClasses.AsNoTracking().SingleAsync(x=>x.Id==classroom);
                Assert.Equal(writeFirst?1400m:1200m,cls.PriceAmount);
                Assert.Equal(writeFirst?2:1,cls.Revision);break;
        }
    }

    [Fact]
    public async Task RestrictedCabinetRealReadsLessonWritesAndHomeworkCannotBypassClassGrant_SelfPassword()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"password-north","password-north@example.invalid","owner");
        var south=await SeedAsync(factory,"password-south","password-south@example.invalid","teacher");
        var member=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,
                TeacherUserId=south.TeacherId,Role="teacher"});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true",
                ["TeacherAssignments:RestrictedTestWorkspaceId"]=north.WorkspaceId.ToString()})));
        var options=new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions{HandleCookies=false};
        using var restricted=host.CreateClient(options);
        using var otherSpace=host.CreateClient(options);
        using var owner=host.CreateClient(options);
        const string loginPath="/api/v1/teacher-sessions",profile="/api/v1/teacher/profile";
        const string nextPassword="Synthetic-New-Teacher-Password-Only-456!";
        async Task<string> SignIn(HttpClient c,string workspace,string email,string password,bool persistent=false)
        {
            c.DefaultRequestHeaders.Authorization=null;
            var res=await c.PostAsJsonAsync(loginPath,new TeacherLoginRequest(workspace,email,password,persistent));
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            if(persistent)
            {
                var cookie=res.Headers.GetValues("Set-Cookie").Single().Split(';')[0];
                c.DefaultRequestHeaders.Remove("Cookie");c.DefaultRequestHeaders.Add("Cookie",cookie);
            }
            var login=(await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",login.AccessToken);
            return login.AccessToken;
        }
        var original=await SignIn(restricted,"password-north","password-south@example.invalid",Password,true);
        await SignIn(otherSpace,"password-south","password-south@example.invalid",Password,true);
        await SignIn(owner,"password-north","password-north@example.invalid",Password);
        Assert.Equal(HttpStatusCode.OK,(await restricted.GetAsync(profile)).StatusCode);
        Task<HttpResponseMessage> Change(string current,string next)=>restricted.PostAsJsonAsync(profile+"/password",new{currentPassword=current,newPassword=next});
        Assert.Equal(HttpStatusCode.BadRequest,(await Change("wrong",nextPassword)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await Change(Password,"short")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await Change(Password,Password)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await otherSpace.GetAsync(profile)).StatusCode);
        // Password change must wait on the account lock held by an authorized
        // restricted profile mutation. Observe both lock dependencies in PG.
        Assert.Equal(HttpStatusCode.OK,(await restricted.PatchAsJsonAsync(profile,new{displayName="Before change"})).StatusCode);
        await using var blockerScope=factory.Services.CreateAsyncScope();
        await using var observerScope=factory.Services.CreateAsyncScope();
        var blocker=blockerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var observer=observerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await using var tx=await blocker.Database.BeginTransactionAsync();
        await blocker.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT 1 FROM platform."TeacherProfiles" WHERE "TeacherUserId"={south.TeacherId} FOR UPDATE
            """);
        var pid=await blocker.Database.SqlQueryRaw<int>("SELECT pg_backend_pid() AS \"Value\"").SingleAsync();
        async Task<int> WaitBlocked(int blockerPid,string pattern,Task task)
        {
            for(var i=0;i<160&&!task.IsCompleted;i++)
            {
                var pids=await observer.Database.SqlQuery<int>($"""
                    SELECT a.pid AS "Value" FROM pg_stat_activity a
                    WHERE {blockerPid}=ANY(pg_blocking_pids(a.pid)) AND a.query LIKE {pattern}
                    """).ToListAsync();
                if(pids.Count>0)return Assert.Single(pids);
                await Task.Delay(50);
            }
            throw new InvalidOperationException("Expected actual PostgreSQL blocker: "+pattern);
        }
        var write=restricted.PatchAsJsonAsync(profile,new{displayName="Authorized before password change"});
        var writerPid=await WaitBlocked(pid,"%INSERT INTO platform.\"TeacherProfiles\"%",write);
        var change=Change(Password,nextPassword);
        await WaitBlocked(writerPid,"%TeacherUsers%FOR UPDATE%",change);
        await tx.CommitAsync();
        Assert.Equal(HttpStatusCode.OK,(await write).StatusCode);
        var changed=await change;
        Assert.Equal(HttpStatusCode.NoContent,changed.StatusCode);
        Assert.True(changed.Headers.CacheControl!.NoStore);
        Assert.Equal("Authorized before password change",await observer.Database.SqlQuery<string>($"""
            SELECT "DisplayName" AS "Value" FROM platform."TeacherProfiles" WHERE "TeacherUserId"={south.TeacherId}
            """).SingleAsync());
        Assert.Equal(0,await observer.TeacherSessions.CountAsync(s=>s.Membership.TeacherUserId==south.TeacherId&&s.RevokedAt==null));
        Assert.Equal(HttpStatusCode.Forbidden,(await restricted.GetAsync(profile)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await otherSpace.GetAsync(profile)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await Change(nextPassword,Password)).StatusCode);
        restricted.DefaultRequestHeaders.Authorization=null;otherSpace.DefaultRequestHeaders.Authorization=null;
        Assert.Equal(HttpStatusCode.NoContent,(await restricted.GetAsync(loginPath+"/current")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await otherSpace.GetAsync(loginPath+"/current")).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await owner.GetAsync(profile)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await restricted.PostAsJsonAsync(loginPath,new TeacherLoginRequest(
            "password-north","password-south@example.invalid",Password))).StatusCode);
        var fresh=await SignIn(restricted,"password-north","password-south@example.invalid",nextPassword);
        Assert.NotEqual(original,fresh);
        Assert.Equal(HttpStatusCode.OK,(await restricted.GetAsync(profile)).StatusCode);
        await SignIn(otherSpace,"password-south","password-south@example.invalid",nextPassword);
        Assert.Equal(HttpStatusCode.OK,(await otherSpace.GetAsync(profile)).StatusCode);
    }

    [Fact]
    public async Task RestrictedCabinetRealReadsLessonWritesAndHomeworkCannotBypassClassGrant()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"ops-north","ops-north@example.invalid","owner");
        var south=await SeedAsync(factory,"ops-south","ops-south@example.invalid","teacher");
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Ops pupil",true);
        var otherPupil=await SeedStudentAsync(factory,north.WorkspaceId,"Private pupil",true);
        var privateProgram=await SeedProgramAsync(factory,north.WorkspaceId);
        await SeedProgramAsync(factory,south.WorkspaceId);
        Guid programId=Guid.Empty,privateTaskRequest=Guid.NewGuid(),privateTopic=Guid.NewGuid(),privateTopicRequest=Guid.NewGuid();
        Guid member=Guid.NewGuid(),first=Guid.NewGuid(),other=Guid.NewGuid(),group=Guid.NewGuid(),topic=Guid.NewGuid(),
            task=Guid.NewGuid(),privateTask=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            var n=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==otherPupil);
            programId=m.ProgramId;
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,
                TeacherUserId=south.TeacherId,Role="teacher"});
            db.TeacherClasses.AddRange(new[]{first,other}.Select(id=>new TeacherClass{Id=id,WorkspaceId=north.WorkspaceId,
                StudentMembershipId=pupil,StudentId=m.StudentId,Title="Ops class",RequestId=Guid.NewGuid(),
                PriceAmount=1200,PriceCurrency="RUB",PriceBasis="lesson"}));
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),Title="Ops group",PriceAmount=1000,PriceCurrency="RUB",PriceBasis="lesson"});
            db.TeacherGroupEnrollments.AddRange(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,
                GroupClassId=group,MembershipId=pupil,StudentId=m.StudentId,IsApproved=true},
                new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,GroupClassId=group,
                    MembershipId=otherPupil,StudentId=n.StudentId,IsApproved=false});
            db.TeacherClassTopics.Add(new TeacherClassTopic{Id=topic,WorkspaceId=north.WorkspaceId,
                IndividualClassId=first,RequestId=Guid.NewGuid(),Title="Scoped topic"});
            db.TeacherClassTopics.Add(new TeacherClassTopic{Id=privateTopic,WorkspaceId=north.WorkspaceId,
                IndividualClassId=other,RequestId=privateTopicRequest,Title="Private topic"});
            db.NativeHomeworkTasks.AddRange(new[]{task,privateTask}.Select(id=>new NativeHomeworkTask{Id=id,
                WorkspaceId=north.WorkspaceId,ProgramId=m.ProgramId,RequestId=id==privateTask?privateTaskRequest:Guid.NewGuid(),Title="Task",Prompt="Solve",
                CreatedAt=DateTimeOffset.UtcNow}));
            db.TeacherTopicTaskLinks.Add(new TeacherTopicTaskLink{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),TopicId=topic,TaskId=task,ProgramId=m.ProgramId});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true",
                ["TeacherAssignments:RestrictedTestWorkspaceId"]=north.WorkspaceId.ToString()})));
        using var client=host.CreateClient();
        const string api="/api/v1/teacher/";const string grants=api+"workspace-access/class-assignments";
        async Task<string> SignIn(string slug,string email)
        {
            client.DefaultRequestHeaders.Authorization=null;
            var res=await LoginAsync(client,slug,email,Password);Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            return (await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        }
        void Use(string token)=>client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        var owner=await SignIn("ops-north","ops-north@example.invalid");
        var teacher=await SignIn("ops-north","ops-south@example.invalid");
        async Task<JsonElement[]> Rows(string path)=>(await client.GetFromJsonAsync<JsonElement[]>(api+path))!;
        var start=new DateTimeOffset(2030,1,1,10,0,0,TimeSpan.Zero);
        object Lesson(Guid request,Guid? cls)=>new{requestId=request,individualClassId=cls,lessonAt=start,
            title="Synthetic lesson",participants=new[]{new{membershipId=pupil,durationMinutes=60,attendanceStatus="Unknown"}}};
        Task<HttpResponseMessage> Save(Guid id,Guid? cls)=>client.PostAsJsonAsync(api+"lessons",Lesson(id,cls));
        Task<HttpResponseMessage> Assign(Guid request,Guid taskId,Guid? cls,Guid? lessonId,Guid who)=>
            client.PostAsJsonAsync(api+"homework/native/context-assignments",new{requestId=request,taskId,
                individualClassId=cls,lessonId,membershipIds=new[]{who},deadlineHours=24});
        // Cabinet boot and own profile are independent of class grants.
        Use(teacher);
        var me=await client.GetFromJsonAsync<JsonElement>(api+"me");
        Assert.Equal(south.TeacherId,me.GetProperty("teacherId").GetGuid());
        Assert.Equal(north.WorkspaceId,me.GetProperty("workspaceId").GetGuid());
        Assert.Equal(member,me.GetProperty("membershipId").GetGuid());
        Assert.Equal("teacher",me.GetProperty("workspaceRole").GetString());
        Assert.Empty(await Rows("programs"));
        var ownedRequest=Guid.NewGuid();
        object NewTask(Guid req,Guid program)=>new{requestId=req,programId=program,title="Own task",prompt="Solve"};
        Task<HttpResponseMessage> CreateTask(Guid req,Guid program)=>client.PostAsJsonAsync(api+"homework/native/tasks",NewTask(req,program));
        Assert.Equal(HttpStatusCode.NotFound,(await CreateTask(ownedRequest,programId)).StatusCode);
        var profile=await client.GetFromJsonAsync<JsonElement>(api+"profile");
        Assert.Equal("ops-south@example.invalid",profile.GetProperty("email").GetString());
        var ownProfile=await client.PatchAsJsonAsync(api+"profile",new{displayName="Scoped teacher"});
        Assert.Equal(HttpStatusCode.OK,ownProfile.StatusCode);
        Assert.Equal("Scoped teacher",(await client.GetFromJsonAsync<JsonElement>(api+"profile")).GetProperty("displayName").GetString());
        Use(owner);
        Assert.Equal(2,(await Rows("programs")).Length);
        Assert.Equal("ops-north@example.invalid",(await client.GetFromJsonAsync<JsonElement>(api+"profile")).GetProperty("email").GetString());
        var privateFolderRequest=Guid.NewGuid();
        var privateFolderResult=await client.PostAsJsonAsync(api+"library-folders",new{requestId=privateFolderRequest,title="Private folder"});
        Assert.Equal(HttpStatusCode.OK,privateFolderResult.StatusCode);
        var privateFolder=(await privateFolderResult.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Task<HttpResponseMessage> Upload(Guid id)=>client.PostAsync(api+"files/"+id+"?fileName=fixture.txt&title=Fixture",new StringContent("synthetic text"));
        var privateFileRequest=Guid.NewGuid();
        var privateFileResult=await Upload(privateFileRequest);
        Assert.Equal(HttpStatusCode.Created,privateFileResult.StatusCode);
        var privateMaterialReceipt=await privateFileResult.Content.ReadFromJsonAsync<JsonElement>();
        var privateMaterial=privateMaterialReceipt.GetProperty("id").GetGuid();
        var privateFile=privateMaterialReceipt.GetProperty("fileId").GetGuid();
        object Rule(Guid request,Guid cls)=>new{requestId=request,classId=cls,classKind="individual",
            daysMask=127,startMinute=720,durationMinutes=60,timeZoneId="UTC",isActive=true};
        var privateRuleRequest=Guid.NewGuid();
        var privateRule=await client.PostAsJsonAsync(api+"schedule-rules",Rule(privateRuleRequest,other));
        Assert.Equal(HttpStatusCode.Created,privateRule.StatusCode);
        var privateRuleId=(await privateRule.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var privatePeriod=new TeacherPeriodPreviewRequest(other,"individual",new DateOnly(2030,1,2),new DateOnly(2030,1,2));
        async Task<List<TeacherPeriodCandidate>> Preview(TeacherPeriodPreviewRequest period)
        {
            var response=await client.PostAsJsonAsync(api+"schedule-rules/period-preview",period);
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<List<TeacherPeriodCandidate>>())!;
        }
        Task<HttpResponseMessage> Plan(TeacherPeriodPlanRequest plan)=>client.PostAsJsonAsync(api+"schedule-rules/period-plan",plan);
        var privatePlan=new TeacherPeriodPlanRequest(Guid.NewGuid(),privatePeriod,await Preview(privatePeriod));
        Assert.Equal(HttpStatusCode.OK,(await Plan(privatePlan)).StatusCode);
        var privateRequest=Guid.NewGuid();
        var privateLesson=await Save(privateRequest,other);
        Assert.Equal(HttpStatusCode.Created,privateLesson.StatusCode);
        var privateId=(await privateLesson.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("lessonId").GetGuid();
        object Recording(Guid req,Guid lesson,int revision=0)=>new{requestId=req,lessonId=lesson,
            title="Recording",sourceUrl="https://example.invalid/recording",expectedRevision=revision};
        Task<HttpResponseMessage> AddRecording(Guid req,Guid lesson)=>client.PostAsJsonAsync(api+"recordings",Recording(req,lesson));
        var privateRecordingRequest=Guid.NewGuid();
        var privateRecordingResult=await AddRecording(privateRecordingRequest,privateId);
        Assert.Equal(HttpStatusCode.OK,privateRecordingResult.StatusCode);
        var privateRecording=(await privateRecordingResult.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var privateAnnouncement=Guid.NewGuid();var announcement=Guid.NewGuid();
        string Ann(Guid cls)=>api+"class-announcements/individual/"+cls;
        string Rep(Guid cls)=>api+"class-representatives/individual/"+cls;
        object Notice(Guid id)=>new{requestId=id,title="Synthetic notice",body="Class-only notice"};
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(Ann(other),Notice(privateAnnouncement))).StatusCode);
        var representative=Guid.NewGuid();
        var invitationCode=Guid.NewGuid().ToString("N")+Guid.NewGuid().ToString("N");
        var representativeSession=Guid.NewGuid().ToString("N")+Guid.NewGuid().ToString("N");
        var invitation=new{requestId=representative,membershipId=pupil,name="Synthetic representative",code=invitationCode};
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(Rep(first),invitation)).StatusCode);
        using var parent=host.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent,(await parent.PostAsJsonAsync("/api/v1/representative/accept",
            new{code=invitationCode,sessionKey=representativeSession})).StatusCode);
        parent.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",representativeSession);
        var grant=Guid.NewGuid();var groupGrant=Guid.NewGuid();
        async Task Grant(Guid id,string kind,Guid cls)=>Assert.Equal(HttpStatusCode.Created,
            (await client.PostAsJsonAsync(grants,new{requestId=id,teacherMembershipId=member,classKind=kind,classId=cls})).StatusCode);
        await Grant(grant,"individual",first);await Grant(groupGrant,"group",group);
        Use(teacher);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(Ann(other))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(Ann(first),Notice(privateAnnouncement))).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(Ann(first),Notice(announcement))).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(Ann(first),Notice(announcement))).StatusCode);
        Assert.Equal(announcement,Assert.Single((await client.GetFromJsonAsync<JsonElement[]>(Ann(first)))!).GetProperty("id").GetGuid());
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsync(Ann(first)+"/"+privateAnnouncement+"/withdraw",null)).StatusCode);
        // Assigned educational class is not a permission to issue persistent identities.
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(Rep(first))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.PostAsJsonAsync(Rep(first),invitation)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.PostAsync(Rep(first)+"/"+representative+"/revoke",null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.PostAsJsonAsync(api+"classes/"+first+"/invitation",new{expectedRevision=1})).StatusCode);
        Assert.NotEqual(privateProgram,Assert.Single(await Rows("programs")).GetProperty("id").GetGuid());
        var classes=await Rows("classes");Assert.Single(classes);Assert.Equal(first,classes[0].GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null,classes[0].GetProperty("priceAmount").ValueKind);
        var groups=await Rows("groups");Assert.Single(groups);Assert.Single(groups[0].GetProperty("members").EnumerateArray());
        Assert.Equal(JsonValueKind.Null,groups[0].GetProperty("priceAmount").ValueKind);
        Assert.Single(await Rows("students"));Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"students/"+otherPupil)).StatusCode);
        var compact=Assert.Single(await Rows("students?summary=dashboard"));
        Assert.Equal(pupil,compact.GetProperty("membershipId").GetGuid());
        Assert.Equal(new[]{"membershipId","studentName"},compact.EnumerateObject().Select(x=>x.Name).Order());
        Assert.Empty(await Rows("lessons"));Assert.Single(await Rows("homework/native/tasks"));
        Assert.Equal(HttpStatusCode.NotFound,(await CreateTask(privateTaskRequest,programId)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await CreateTask(Guid.NewGuid(),privateProgram)).StatusCode);
        var createOwned=await CreateTask(ownedRequest,programId);
        Assert.Equal(HttpStatusCode.Created,createOwned.StatusCode);
        var ownedTask=(await createOwned.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var ownTaskRetry=await CreateTask(ownedRequest,programId);
        Assert.Equal(HttpStatusCode.OK,ownTaskRetry.StatusCode);
        Assert.Equal(ownedTask,(await ownTaskRetry.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid());
        Assert.Equal(2,(await Rows("homework/native/tasks")).Length);
        object NewTopic(Guid id,Guid cls)=>new{requestId=id,classId=cls,classKind="individual",title="New topic",plan="Plan"};
        Task<HttpResponseMessage> CreateTopic(Guid id,Guid cls)=>client.PostAsJsonAsync(api+"class-topics",NewTopic(id,cls));
        Assert.Equal(HttpStatusCode.NotFound,(await CreateTopic(Guid.NewGuid(),other)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await CreateTopic(privateTopicRequest,first)).StatusCode);
        var topicRequest=Guid.NewGuid();
        var topicCreated=await CreateTopic(topicRequest,first);
        Assert.Equal(HttpStatusCode.Created,topicCreated.StatusCode);
        var newTopic=(await topicCreated.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.OK,(await CreateTopic(topicRequest,first)).StatusCode);
        Task<HttpResponseMessage> CompleteTopic(Guid id,int revision)=>client.PostAsJsonAsync(api+"class-topics/completion",
            new{topicId=id,completed=true,expectedRevision=revision});
        Assert.Equal(HttpStatusCode.NotFound,(await CompleteTopic(privateTopic,0)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await CompleteTopic(newTopic,0)).StatusCode);
        var move=new{topicId=newTopic,direction="up",expectedOrder=new[]{topic,newTopic}};
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"class-topics/move",move)).StatusCode);
        Assert.Equal(new[]{newTopic,topic},(await Rows("class-topics")).Select(t=>t.GetProperty("id").GetGuid()));
        Task<HttpResponseMessage> AttachTask(Guid req,Guid t,Guid taskId)=>client.PostAsJsonAsync(api+"topic-tasks",
            new{requestId=req,topicId=t,taskId});
        var attachRequest=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.NotFound,(await AttachTask(Guid.NewGuid(),privateTopic,ownedTask)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await AttachTask(Guid.NewGuid(),newTopic,privateTask)).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await AttachTask(attachRequest,newTopic,ownedTask)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await AttachTask(attachRequest,newTopic,ownedTask)).StatusCode);
        Assert.Equal(2,(await Rows("topic-tasks")).Length);
        Assert.Empty(await Rows("library-folders"));Assert.Empty(await Rows("materials"));
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"files/"+privateFile+"/content")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Upload(privateFileRequest)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"library-folders",new{requestId=privateFolderRequest,title="Private folder"})).StatusCode);
        var folderRequest=Guid.NewGuid();
        var folderResult=await client.PostAsJsonAsync(api+"library-folders",new{requestId=folderRequest,title="Own folder"});
        Assert.Equal(HttpStatusCode.OK,folderResult.StatusCode);
        var folder=(await folderResult.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.Equal(folder,Assert.Single(await Rows("library-folders")).GetProperty("id").GetGuid());
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"library-folders/"+privateFolder+"/rename",
            new{requestId=Guid.NewGuid(),expectedRevision=1,title="No"})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"library-folders/"+folder+"/rename",
            new{requestId=Guid.NewGuid(),expectedRevision=1,title="Renamed folder"})).StatusCode);
        var ownFileRequest=Guid.NewGuid();
        var fileResult=await Upload(ownFileRequest);Assert.Equal(HttpStatusCode.Created,fileResult.StatusCode);
        var materialReceipt=await fileResult.Content.ReadFromJsonAsync<JsonElement>();
        var material=materialReceipt.GetProperty("id").GetGuid();var ownFile=materialReceipt.GetProperty("fileId").GetGuid();
        Assert.Equal(HttpStatusCode.OK,(await Upload(ownFileRequest)).StatusCode);
        Assert.Equal("synthetic text",await client.GetStringAsync(api+"files/"+ownFile+"/content"));
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"materials/"+privateMaterial+"/rename",
            new{requestId=Guid.NewGuid(),expectedRevision=1,title="No"})).StatusCode);
        var rename=new{requestId=Guid.NewGuid(),expectedRevision=1,title="Renamed file"};
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"materials/"+material+"/rename",rename)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"materials/"+material+"/rename",rename)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"materials/"+material+"/move",
            new{requestId=Guid.NewGuid(),expectedRevision=2,folderId=privateFolder})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"materials/"+material+"/move",
            new{requestId=Guid.NewGuid(),expectedRevision=2,folderId=folder})).StatusCode);
        Assert.Equal(folder,Assert.Single(await Rows("materials")).GetProperty("folderId").GetGuid());
        var ownedPage=await client.GetFromJsonAsync<JsonElement>(api+"materials?pageSize=1");
        Assert.Equal(material,Assert.Single(ownedPage.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null,ownedPage.GetProperty("nextCursor").ValueKind);
        var catalog=await client.GetFromJsonAsync<JsonElement>(api+"materials?pageSize=8&catalog=true&kind=file&folder="+folder);
        Assert.Equal(material,Assert.Single(catalog.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        var total=Assert.Single(catalog.GetProperty("totals").EnumerateArray());
        Assert.Equal(folder,total.GetProperty("folderId").GetGuid());
        Assert.Equal(1,total.GetProperty("count").GetInt32());
        Assert.Equal(14,total.GetProperty("usedBytes").GetInt64());
        var mixedCatalog=await client.GetFromJsonAsync<JsonElement>(api+"materials?pageSize=100&catalog=true&mixed=true");
        Assert.Equal(1,mixedCatalog.GetProperty("mixedVersion").GetInt32());
        Assert.Equal((await Rows("homework/native/tasks")).Select(x=>x.GetProperty("id").GetGuid()).Order(),
            mixedCatalog.GetProperty("tasks").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).Order());
        Assert.DoesNotContain(mixedCatalog.GetProperty("tasks").EnumerateArray(),x=>x.GetProperty("id").GetGuid()==privateTask);
        Assert.Equal(material,Assert.Single(mixedCatalog.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Empty((await client.GetFromJsonAsync<JsonElement>(api+"materials?pageSize=8&catalog=true&folder="+privateFolder)).GetProperty("items").EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"materials/"+privateMaterial+"/delete",
            new{requestId=Guid.NewGuid(),expectedRevision=1})).StatusCode);
        Task<HttpResponseMessage> ClassAttach(Guid req,Guid cls,Guid mat)=>client.PostAsJsonAsync(api+"class-materials",
            new{requestId=req,classId=cls,classKind="individual",materialId=mat});
        Task<HttpResponseMessage> TopicAttach(Guid req,Guid t,Guid mat)=>client.PostAsJsonAsync(api+"topic-materials",
            new{requestId=req,topicId=t,materialId=mat});
        Task<HttpResponseMessage> Unlink(Guid mat,object body)=>client.PostAsJsonAsync(api+"materials/"+mat+"/unlink",body);
        Assert.Equal(HttpStatusCode.NotFound,(await ClassAttach(Guid.NewGuid(),other,material)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await ClassAttach(Guid.NewGuid(),first,privateMaterial)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await TopicAttach(Guid.NewGuid(),privateTopic,material)).StatusCode);
        var classAttachRequest=Guid.NewGuid();
        var classLinkResponse=await ClassAttach(classAttachRequest,first,material);
        Assert.Equal(HttpStatusCode.Created,classLinkResponse.StatusCode);
        var classLink=(await classLinkResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.OK,(await ClassAttach(classAttachRequest,first,material)).StatusCode);
        var topicLinkResponse=await TopicAttach(Guid.NewGuid(),newTopic,material);
        Assert.Equal(HttpStatusCode.Created,topicLinkResponse.StatusCode);
        var topicLink=(await topicLinkResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.Conflict,(await client.PostAsJsonAsync(api+"materials/"+material+"/delete",
            new{requestId=Guid.NewGuid(),expectedRevision=3})).StatusCode);
        var classDetach=new{requestId=Guid.NewGuid(),linkKind="class",linkId=classLink};
        Assert.Equal(HttpStatusCode.OK,(await Unlink(material,classDetach)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Unlink(material,classDetach)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await ClassAttach(classAttachRequest,first,material)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Unlink(material,new{requestId=Guid.NewGuid(),linkKind="topic",linkId=topicLink})).StatusCode);
        var urlRequest=new{requestId=Guid.NewGuid(),classId=first,classKind="individual",title="Own URL",url="https://example.invalid/material"};
        var urlResult=await client.PostAsJsonAsync(api+"class-materials",urlRequest);
        Assert.Equal(HttpStatusCode.Created,urlResult.StatusCode);
        var urlReceipt=await urlResult.Content.ReadFromJsonAsync<JsonElement>();
        var urlMaterial=urlReceipt.GetProperty("materialId").GetGuid();
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"class-materials",urlRequest)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Unlink(urlMaterial,new{requestId=Guid.NewGuid(),linkKind="class",linkId=urlReceipt.GetProperty("id").GetGuid()})).StatusCode);
        Assert.Contains(await Rows("materials"),x=>x.GetProperty("id").GetGuid()==urlMaterial);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"materials/"+urlMaterial+"/delete",
            new{requestId=Guid.NewGuid(),expectedRevision=1})).StatusCode);
        Use(owner);
        var share=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(api+"workspace-access/material-shares",new{requestId=share,materialId=privateMaterial})).StatusCode);
        Use(teacher);
        var sharedLinkResponse=await ClassAttach(Guid.NewGuid(),first,privateMaterial);
        Assert.Equal(HttpStatusCode.Created,sharedLinkResponse.StatusCode);
        var sharedLink=(await sharedLinkResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"materials/"+privateMaterial+"/rename",
            new{requestId=Guid.NewGuid(),expectedRevision=1,title="No"})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Unlink(privateMaterial,new{requestId=Guid.NewGuid(),linkKind="class",linkId=sharedLink})).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(api+"workspace-access/material-shares/"+share+"/revoke",null)).StatusCode);
        Use(teacher);
        Assert.Empty(await Rows("schedule-rules"));
        var ruleRequest=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"schedule-rules",Rule(Guid.NewGuid(),other))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"schedule-rules",Rule(privateRuleRequest,first))).StatusCode);
        var newRule=await client.PostAsJsonAsync(api+"schedule-rules",Rule(ruleRequest,first));
        Assert.Equal(HttpStatusCode.Created,newRule.StatusCode);
        var ruleId=(await newRule.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"schedule-rules",Rule(ruleRequest,first))).StatusCode);
        Assert.Equal(ruleId,Assert.Single(await Rows("schedule-rules")).GetProperty("id").GetGuid());
        object RuleEdit(int revision)=>new{expectedRevision=revision,daysMask=127,startMinute=780,
            durationMinutes=60,timeZoneId="UTC",isActive=true};
        Assert.Equal(HttpStatusCode.NotFound,(await client.PatchAsJsonAsync(api+"schedule-rules/"+privateRuleId,RuleEdit(1))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"schedule-rules/"+privateRuleId+"/disable",new{expectedRevision=1})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.PatchAsJsonAsync(api+"schedule-rules/"+ruleId,RuleEdit(1))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await client.PatchAsJsonAsync(api+"schedule-rules/"+ruleId,RuleEdit(1))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"schedule-rules/period-preview",privatePeriod)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Plan(privatePlan)).StatusCode);
        var ownPeriod=new TeacherPeriodPreviewRequest(first,"individual",new DateOnly(2030,1,3),new DateOnly(2030,1,3));
        var candidates=await Preview(ownPeriod);Assert.Single(candidates);
        Assert.Equal(HttpStatusCode.NotFound,(await Plan(new TeacherPeriodPlanRequest(privatePlan.RequestId,ownPeriod,candidates))).StatusCode);
        var ownPlan=new TeacherPeriodPlanRequest(Guid.NewGuid(),ownPeriod,candidates);
        var planSaved=await Plan(ownPlan);Assert.Equal(HttpStatusCode.OK,planSaved.StatusCode);
        var receipt=await planSaved.Content.ReadFromJsonAsync<TeacherPeriodPlanResponse>();
        var plannedLesson=Assert.Single(receipt!.CreatedLessonIds);
        var planRetry=await Plan(ownPlan);Assert.Equal(HttpStatusCode.OK,planRetry.StatusCode);
        Assert.Equal(plannedLesson,Assert.Single((await planRetry.Content.ReadFromJsonAsync<TeacherPeriodPlanResponse>())!.CreatedLessonIds));
        Assert.Equal(plannedLesson,Assert.Single(Assert.Single(await Preview(ownPeriod)).ExistingLessonIds));
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"schedule-rules/"+ruleId+"/disable",new{expectedRevision=2})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Save(privateRequest,first)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Save(Guid.NewGuid(),other)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Save(Guid.NewGuid(),null)).StatusCode);
        var ownRequest=Guid.NewGuid();var own=await Save(ownRequest,first);Assert.Equal(HttpStatusCode.Created,own.StatusCode);
        var lessonId=(await own.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("lessonId").GetGuid();
        Assert.Equal(HttpStatusCode.OK,(await Save(ownRequest,first)).StatusCode);
        var lessons=await Rows("lessons");Assert.Equal(2,lessons.Length);
        Assert.Equal(lessons.Select(x=>x.GetRawText()),(await Rows("lessons?from=2030-01-01T00:00:00Z&to=2030-01-04T00:00:00Z")).Select(x=>x.GetRawText()));
        Assert.Contains(lessons,x=>x.GetProperty("id").GetGuid()==plannedLesson);
        var revision=lessons.Single(x=>x.GetProperty("id").GetGuid()==lessonId).GetProperty("revision").GetString();
        Task<HttpResponseMessage> AttachLesson(Guid req,Guid l,Guid mat)=>client.PostAsJsonAsync(api+"lesson-materials",
            new{requestId=req,lessonId=l,materialId=mat});
        Assert.Equal(HttpStatusCode.NotFound,(await AttachLesson(Guid.NewGuid(),privateId,material)).StatusCode);
        var lessonAttachRequest=Guid.NewGuid();
        var lessonLinkResponse=await AttachLesson(lessonAttachRequest,lessonId,material);
        Assert.Equal(HttpStatusCode.Created,lessonLinkResponse.StatusCode);
        var lessonLink=(await lessonLinkResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.OK,(await AttachLesson(lessonAttachRequest,lessonId,material)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Unlink(material,new{requestId=Guid.NewGuid(),linkKind="lesson",linkId=lessonLink})).StatusCode);
        Task<HttpResponseMessage> LessonTopics(Guid l,int rev,Guid[] topics)=>client.PostAsJsonAsync(api+"lesson-topics",
            new{lessonId=l,expectedRevision=rev,topicIds=topics});
        Assert.Equal(HttpStatusCode.NotFound,(await LessonTopics(privateId,0,new[]{privateTopic})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await LessonTopics(lessonId,0,new[]{privateTopic})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await LessonTopics(lessonId,0,new[]{newTopic,topic})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await LessonTopics(lessonId,0,new[]{topic,newTopic})).StatusCode);
        var topicSet=(await Rows("lesson-topics")).Single(x=>x.GetProperty("lessonId").GetGuid()==lessonId);
        Assert.Equal(1,topicSet.GetProperty("revision").GetInt32());
        Assert.Equal(new[]{newTopic,topic}.Order(),topicSet.GetProperty("topicIds").EnumerateArray().Select(x=>x.GetGuid()).Order());
        Assert.DoesNotContain(await Rows("lesson-topics"),x=>x.GetProperty("lessonId").GetGuid()==privateId);
        var ownRecordingRequest=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.NotFound,(await AddRecording(Guid.NewGuid(),privateId)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await AddRecording(privateRecordingRequest,lessonId)).StatusCode);
        var ownRecordingResult=await AddRecording(ownRecordingRequest,lessonId);
        Assert.Equal(HttpStatusCode.OK,ownRecordingResult.StatusCode);
        var ownRecording=(await ownRecordingResult.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.OK,(await AddRecording(ownRecordingRequest,lessonId)).StatusCode);
        Assert.Equal(ownRecording,Assert.Single(await Rows("recordings")).GetProperty("id").GetGuid());
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"recordings/"+privateRecording+"/edit",Recording(Guid.NewGuid(),lessonId,1))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"recordings/"+ownRecording+"/edit",Recording(Guid.NewGuid(),plannedLesson,1))).StatusCode);
        var recordingEdit=Recording(Guid.NewGuid(),lessonId,1);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"recordings/"+ownRecording+"/edit",recordingEdit)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"recordings/"+ownRecording+"/edit",recordingEdit)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(api+"recordings/"+ownRecording+"/source")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"lessons/"+privateId+"/participants/"+pupil+"/result",
            new{expectedRevision=revision,reaction="positive"})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"lessons/"+lessonId+"/participants/"+pupil+"/result",
            new{expectedRevision=revision,reaction="positive"})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Assign(Guid.NewGuid(),privateTask,first,lessonId,pupil)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Assign(Guid.NewGuid(),task,other,privateId,pupil)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Assign(Guid.NewGuid(),task,first,privateId,pupil)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Assign(Guid.NewGuid(),task,first,lessonId,otherPupil)).StatusCode);
        var assign=Guid.NewGuid();Assert.Equal(HttpStatusCode.Created,(await Assign(assign,task,first,lessonId,pupil)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Assign(assign,task,first,lessonId,pupil)).StatusCode);
        Assert.Single(await Rows("homework/native/assignments"));
        Assert.Single(await Rows("classes/"+first+"/homework"));
        object Combined(Guid id,Guid cls,Guid taskId,Guid[] members)=>new{
            lesson=new{requestId=id,individualClassId=cls,lessonAt=start.AddDays(10),
                participants=members.Select(m=>new{membershipId=m,durationMinutes=60,attendanceStatus="Unknown"})},
            nativeTaskId=taskId,deadlineHours=24};
        Task<HttpResponseMessage> Combine(object body)=>client.PostAsJsonAsync(api+"lessons-with-homework",body);
        var combinedId=Guid.NewGuid();
        var combined=Combined(combinedId,first,task,new[]{pupil});
        Assert.Equal(HttpStatusCode.NotFound,(await Combine(Combined(Guid.NewGuid(),other,task,new[]{pupil}))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Combine(Combined(Guid.NewGuid(),first,privateTask,new[]{pupil}))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Combine(Combined(Guid.NewGuid(),first,task,new[]{pupil,otherPupil}))).StatusCode);
        Assert.Equal(2,(await Rows("lessons")).Length);
        Assert.Single(await Rows("homework/native/assignments"));
        Assert.Equal(HttpStatusCode.NotFound,(await Combine(new{lesson=Lesson(Guid.NewGuid(),first),catalogItemId=Guid.NewGuid(),deadlineHours=24})).StatusCode);
        var combinedResult=await Combine(combined);
        Assert.Equal(HttpStatusCode.Created,combinedResult.StatusCode);
        var combinedReceipt=await combinedResult.Content.ReadFromJsonAsync<JsonElement>();
        var combinedLesson=combinedReceipt.GetProperty("lesson").GetProperty("lessonId").GetGuid();
        var combinedAssignment=Assert.Single(combinedReceipt.GetProperty("nativeAssignmentIds").EnumerateArray()).GetGuid();
        var combinedRetry=await Combine(combined);
        Assert.Equal(HttpStatusCode.OK,combinedRetry.StatusCode);
        var retryReceipt=await combinedRetry.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(combinedLesson,retryReceipt.GetProperty("lesson").GetProperty("lessonId").GetGuid());
        Assert.Equal(combinedAssignment,Assert.Single(retryReceipt.GetProperty("nativeAssignmentIds").EnumerateArray()).GetGuid());
        Assert.Equal(combinedAssignment,Assert.Single(await Rows("lessons/"+combinedLesson+"/homework")).GetProperty("id").GetGuid());
        Assert.Equal(3,(await Rows("lessons")).Length);
        // Same pupil, different class and missing legacy association: only the
        // explicitly linked assignment and its exact submission are visible.
        Guid visibleImported=Guid.NewGuid(),privateImported=Guid.NewGuid(),unlinkedImported=Guid.NewGuid();
        await using(var historyScope=factory.Services.CreateAsyncScope())
        {
            var db=historyScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            var ownLegacy=await db.Lessons.Where(x=>x.Id==lessonId).Select(x=>x.LegacyLessonId).SingleAsync();
            var privateLegacy=await db.Lessons.Where(x=>x.Id==privateId).Select(x=>x.LegacyLessonId).SingleAsync();
            foreach(var pair in new[]{(visibleImported,ownLegacy),(privateImported,privateLegacy),(unlinkedImported,(string?)null)})
            {
                db.HomeworkAssignments.Add(new HomeworkAssignment{Id=pair.Item1,WorkspaceId=north.WorkspaceId,
                    MembershipId=pupil,StudentId=m.StudentId,ProgramId=m.ProgramId,
                    AssignmentRecordId="fixture-"+pair.Item1.ToString("N"),HomeworkId="fixture",TaskNumber=1,
                    Name="Fixture history",Url="https://example.invalid/homework",AssignedAt=start,DeadlineAt=start.AddDays(1),
                    Status="assigned",ScorePercent=80,SchemaVersion="fixture",LegacyLessonId=pair.Item2});
                db.HomeworkSubmissions.Add(new HomeworkSubmission{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,
                    AssignmentId=pair.Item1,MembershipId=pupil,StudentId=m.StudentId,ProgramId=m.ProgramId,
                    EventId=Guid.NewGuid().ToString("N"),ScorePercent=80,DurationSeconds=60,CompletedAt=start.AddHours(1),
                    CreatedAt=start.AddHours(1),SchemaVersion="fixture"});
            }
            await db.SaveChangesAsync();
        }
        var pupilPath=api+"students/"+pupil;
        var imported=await client.GetFromJsonAsync<JsonElement>(pupilPath+"/history?source=imported&month=2030-01&results=true&page=999");
        Assert.Equal(1,imported.GetProperty("total").GetInt32());
        var importedRow=Assert.Single(imported.GetProperty("items").EnumerateArray());
        Assert.Equal(visibleImported,importedRow.GetProperty("id").GetGuid());
        Assert.Single(importedRow.GetProperty("attempts").EnumerateArray());
        var pupilHomework=await client.GetFromJsonAsync<JsonElement>(pupilPath+"/homework?classKind=individual&classId="+first);
        Assert.Equal(2,pupilHomework.GetProperty("total").GetInt32());
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(pupilPath+"/homework?classKind=individual&classId="+other)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"students/"+otherPupil+"/history?source=imported")).StatusCode);
        foreach(var source in new[]{"tests","liveTests","mocks","mockTasks","mockSessions"})
            Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(pupilPath+"/history?source="+source)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(pupilPath+"/feedback")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(api+"tests/history?membershipId="+pupil)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(api+"mocks/results?membershipId="+pupil)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"classes/"+other+"/homework")).StatusCode);
        var cabinet=await parent.GetFromJsonAsync<JsonElement>("/api/v1/representative/session");
        Assert.Equal("Ops pupil",cabinet.GetProperty("studentName").GetString());
        Assert.Equal(3,cabinet.GetProperty("lessons").GetArrayLength());
        Assert.False((await parent.GetAsync(api+"lessons")).IsSuccessStatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(Rep(first)+"/"+representative+"/revoke",null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await parent.GetAsync("/api/v1/representative/session")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(grants+"/"+grant+"/revoke",null)).StatusCode);
        Use(teacher);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(Ann(first))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsync(Ann(first)+"/"+announcement+"/withdraw",null)).StatusCode);
        Assert.Empty(await Rows("lessons"));Assert.Empty(await Rows("lessons?from=2030-01-01T00:00:00Z&to=2030-01-04T00:00:00Z"));Assert.Empty(await Rows("homework/native/assignments"));
        Assert.Empty(await Rows("schedule-rules"));
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"schedule-rules",Rule(ruleRequest,first))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PatchAsJsonAsync(api+"schedule-rules/"+ruleId,RuleEdit(3))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"schedule-rules/"+ruleId+"/disable",new{expectedRevision=3})).StatusCode);
        Assert.Equal(0,(await client.GetFromJsonAsync<JsonElement>(pupilPath+"/history?source=imported")).GetProperty("total").GetInt32());
        Assert.Equal(0,(await client.GetFromJsonAsync<JsonElement>(pupilPath+"/homework")).GetProperty("total").GetInt32());
        Assert.Empty(await Rows("class-topics"));
        Assert.Empty(await Rows("topic-tasks"));
        Assert.Equal(HttpStatusCode.NotFound,(await Unlink(material,classDetach)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await AttachLesson(lessonAttachRequest,lessonId,material)).StatusCode);
        Assert.Empty(await Rows("lesson-topics"));Assert.Empty(await Rows("recordings"));
        Assert.Equal(HttpStatusCode.NotFound,(await LessonTopics(lessonId,1,new[]{topic})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await AddRecording(ownRecordingRequest,lessonId)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"recordings/"+ownRecording+"/source")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await CreateTopic(topicRequest,first)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await CompleteTopic(newTopic,1)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await AttachTask(attachRequest,newTopic,ownedTask)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Combine(combined)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Plan(ownPlan)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"schedule-rules/period-preview",ownPeriod)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Save(ownRequest,first)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Assign(assign,task,first,lessonId,pupil)).StatusCode);
        Use(owner);Assert.Equal(5,(await Rows("lessons")).Length);
        Assert.Equal(2,(await Rows("recordings")).Length);
        Assert.Equal(3,(await client.GetFromJsonAsync<JsonElement>(pupilPath+"/history?source=imported")).GetProperty("total").GetInt32());
        var allRules=await Rows("schedule-rules");Assert.Equal(2,allRules.Length);
        Assert.True(allRules.Single(x=>x.GetProperty("id").GetGuid()==privateRuleId).GetProperty("isActive").GetBoolean());
        Assert.False(allRules.Single(x=>x.GetProperty("id").GetGuid()==ruleId).GetProperty("isActive").GetBoolean());
        Assert.Equal(2,(await Rows("homework/native/assignments")).Length);
        // Deterministic stale-snapshot exercise in the disposable integration DB.
        // Hold the exact revoke fence and change the grant in a separate transaction;
        // prove the restricted HTTP write is blocked before committing the revoke.
        var racingRequest=Guid.NewGuid();
        using(var racingClient=host.CreateClient())
        {
            racingClient.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
            await using var blockerScope=factory.Services.CreateAsyncScope();
            await using var observerScope=factory.Services.CreateAsyncScope();
            var blocker=blockerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var observer=observerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await using var revokeTx=await blocker.Database.BeginTransactionAsync();
            // Match WorkspaceAccessEndpoints.LockEditsAsync without exposing an internal type to tests.
            await blocker.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(8175201964312)");
            var blockerPid=await blocker.Database.SqlQueryRaw<int>("SELECT pg_backend_pid() AS \"Value\"").SingleAsync();
            Assert.Equal(1,await blocker.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherClassAssignments"
                SET revoked_at=greatest(now(),created_at),revoked_by={north.MembershipId},revoked_reason='owner'
                WHERE workspace_id={north.WorkspaceId} AND id={groupGrant} AND revoked_at IS NULL
                """));
            var pending=racingClient.PostAsJsonAsync(api+"schedule-rules",new{requestId=racingRequest,classId=group,
                classKind="group",daysMask=127,startMinute=840,durationMinutes=60,timeZoneId="UTC",isActive=true});
            var observed=false;
            for(var i=0;i<200&&!pending.IsCompleted;i++)
            {
                observed=await observer.Database.SqlQuery<bool>($"""
                    SELECT EXISTS(SELECT 1 FROM pg_stat_activity a
                        WHERE a.wait_event_type='Lock' AND {blockerPid}=ANY(pg_blocking_pids(a.pid))
                          AND a.query LIKE '%pg_advisory_xact_lock%') AS "Value"
                    """).SingleAsync();
                if(observed)break;
                await Task.Delay(50);
            }
            await revokeTx.CommitAsync();
            var racingResult=await pending;
            Assert.True(observed,"Expected exact advisory-lock wait before grant revoke commit.");
            Assert.Contains(racingResult.StatusCode,new[]{HttpStatusCode.Conflict,HttpStatusCode.NotFound});
            Assert.False(await observer.TeacherScheduleRules.AsNoTracking().AnyAsync(x=>x.RequestId==racingRequest));
        }
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(grants+"/"+groupGrant+"/revoke",null)).StatusCode);
        Use(teacher);
        Assert.Empty(await Rows("programs"));
        Assert.Empty(await Rows("students?summary=dashboard"));
        Assert.Equal(ownedTask,Assert.Single(await Rows("homework/native/tasks")).GetProperty("id").GetGuid());
        Assert.Equal(material,Assert.Single(await Rows("materials")).GetProperty("id").GetGuid());
        var delete=new{requestId=Guid.NewGuid(),expectedRevision=3};
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"materials/"+material+"/delete",delete)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"materials/"+material+"/delete",delete)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"files/"+ownFile+"/content")).StatusCode);
        Assert.Empty(await Rows("materials"));
        Assert.Empty((await client.GetFromJsonAsync<JsonElement>(api+"materials?pageSize=1")).GetProperty("items").EnumerateArray());
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync("/api/v1/teacher-sessions/logout",null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(api+"materials?pageSize=1")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(api+"me")).StatusCode);
        Use(owner);
        Assert.Equal(2,(await Rows("programs")).Length);
        Assert.Equal(3,(await Rows("homework/native/tasks")).Length);
        Assert.Equal(privateMaterial,Assert.Single(await Rows("materials")).GetProperty("id").GetGuid());
        Assert.Equal(2,(await Rows("library-folders")).Length);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(api+"workspace-access/members/"+member+"/revoke",null)).StatusCode);
        await using(var reinviteScope=factory.Services.CreateAsyncScope())
        {
            var db=reinviteScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."TeacherNativeTaskOwners"
                WHERE workspace_id={north.WorkspaceId} AND teacher_membership_id={member} AND task_id={ownedTask}
                  AND revoked_at IS NOT NULL AND revoked_by={north.MembershipId}
                """).SingleAsync());
            await db.WorkspaceMemberships.Where(m=>m.Id==member).ExecuteUpdateAsync(s=>s.SetProperty(m=>m.IsActive,true));
        }
        var reinvited=await SignIn("ops-north","ops-south@example.invalid");
        Use(reinvited);
        Assert.Empty(await Rows("homework/native/tasks"));
        Assert.Empty(await Rows("library-folders"));Assert.Empty(await Rows("materials"));
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"library-folders/"+folder+"/rename",
            new{requestId=Guid.NewGuid(),expectedRevision=2,title="No revive"})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await CreateTask(ownedRequest,programId)).StatusCode);
    }
}
