using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    // Real scoped HTTP and disposable PostgreSQL; only object I/O is a bounded
    // in-memory fixture behind the exact storage interface. Explicit gates
    // place revocation/removal and quota races after durable reservation.
    [Fact]
    public async Task Sa11AttachmentProviderReceiptRevocationAndQuotaFences()
    {
        var connection=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ?? throw new InvalidOperationException("Disposable SA11 attachment test database is required."));
        bool loopback=connection.Host is "127.0.0.1" or "localhost" or "::1";
        bool compose=connection.Host=="test-db"&&connection.Database=="platform_tests"&&connection.Username=="platform_tests";
        if((!loopback||connection.Database?.Contains("test",StringComparison.OrdinalIgnoreCase)!=true)&&!compose)
            throw new InvalidOperationException("SA11 attachment test requires the isolated loopback or Compose fixture database.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(90));var ct=lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];var slug="sa11-attach-race-"+tag;var staffSlug="sa11-attach-staff-"+tag;
        var owner=await SeedAsync(factory,slug,slug+"@example.invalid","owner");
        var staffIdentity=await SeedAsync(factory,staffSlug,staffSlug+"@example.invalid","owner");
        var pupils=new[]{await SeedStudentAsync(factory,owner.WorkspaceId,"SA11 upload revoke "+tag,true),
            await SeedStudentAsync(factory,owner.WorkspaceId,"SA11 attachment active "+tag,true)};
        var codes=new[]{"SA11-R0-"+tag,"SA11-R1-"+tag};var classes=new[]{Guid.NewGuid(),Guid.NewGuid()};
        var assignments=Enumerable.Range(0,6).Select(_=>Guid.NewGuid()).ToArray();
        var grant=Guid.NewGuid();var staffMember=Guid.NewGuid();
        Guid programId,activeStudent;
        var pdf=Encoding.ASCII.GetBytes("%PDF-1.4\n% isolated neutral fixture\n%%EOF\n");
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalSlug));
            var members=await db.WorkspaceStudentMemberships.Where(m=>pupils.Contains(m.Id)).ToDictionaryAsync(m=>m.Id,ct);
            programId=members[pupils[1]].ProgramId;activeStudent=members[pupils[1]].StudentId;
            for(var i=0;i<2;i++)
            {
                var m=members[pupils[i]];Assert.Equal(programId,m.ProgramId);Assert.True(hasher.TryNormalizeCode(codes[i],out var normalized));
                m.CodeHash=hasher.Hash(normalSlug,normalized);
                db.TeacherClasses.Add(new TeacherClass{Id=classes[i],WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),StudentMembershipId=m.Id,StudentId=m.StudentId,Title="SA11 isolated class "+i});
            }
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=staffMember,WorkspaceId=owner.WorkspaceId,TeacherUserId=staffIdentity.TeacherId,Role="teacher"});
            var now=DateTimeOffset.UtcNow;
            for(var i=0;i<assignments.Length;i++)
            {
                var member=members[pupils[i==0?0:1]];var task=Guid.NewGuid();
                db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=task,WorkspaceId=owner.WorkspaceId,ProgramId=programId,RequestId=Guid.NewGuid(),Title="SA11 attachment race "+i,Prompt="Send neutral fixture.",CreatedAt=now});
                db.NativeHomeworkAssignments.Add(new NativeHomeworkAssignment{Id=assignments[i],WorkspaceId=owner.WorkspaceId,ProgramId=programId,TaskId=task,MembershipId=member.Id,StudentId=member.StudentId,RequestId=Guid.NewGuid(),
                    IndividualClassId=classes[i==0?0:1],AssignedAt=now.AddMinutes(-1),DeadlineAt=now.AddDays(1)});
            }
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """,ct);
        }
        var storage=new AttachmentRaceStore(owner.WorkspaceId);
        using var host=factory.WithWebHostBuilder(builder=>builder
            .ConfigureAppConfiguration((_,config)=>config.AddInMemoryCollection(new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true"}))
            .ConfigureTestServices(services=>{services.RemoveAll<IHomeworkAttachmentStore>();services.AddSingleton<IHomeworkAttachmentStore>(storage);}));
        using var teacher=host.CreateClient();using var staff=host.CreateClient();using var revokedPupil=host.CreateClient();using var pupil=host.CreateClient();
        async Task LoginTeacher(HttpClient c,string email)
        {
            using var response=await LoginAsync(c,slug,email,Password);Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        async Task LoginPupil(HttpClient c,string code)
        {
            using var response=await c.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code},ct);Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken);
        }
        await LoginTeacher(teacher,slug+"@example.invalid");await LoginTeacher(staff,staffSlug+"@example.invalid");
        await LoginPupil(revokedPupil,codes[0]);await LoginPupil(pupil,codes[1]);
        const string grantPath="/api/v1/teacher/workspace-access/class-assignments";
        using(var allowed=await teacher.PostAsJsonAsync(grantPath,new{requestId=grant,teacherMembershipId=staffMember,classKind="individual",classId=classes[1]},ct))
            Assert.Equal(HttpStatusCode.Created,allowed.StatusCode);
        string PathFor(int i,bool isTeacher=false)=>"/api/v1/"+(isTeacher?"teacher/":"")+"homework/native/assignments/"+assignments[i]+"/attachments";
        async Task<HttpResponseMessage> Put(HttpClient c,int i,Guid id)
        {
            using var body=new MultipartFormDataContent();
            using var bytes=new ByteArrayContent(pdf);bytes.Headers.ContentType=new MediaTypeHeaderValue("application/pdf");
            body.Add(bytes,"file","fixture.pdf");return await c.PutAsync(PathFor(i)+"/"+id,body,ct);
        }
        async Task<NativeHomeworkAttachmentStore.Row?> Row(int i,Guid id)
        {
            await using var scope=factory.Services.CreateAsyncScope();
            return await NativeHomeworkAttachmentStore.Read(scope.ServiceProvider.GetRequiredService<PlatformDbContext>(),owner.WorkspaceId,assignments[i],id,ct);
        }
        async Task<long> Usage()
        {
            await using var scope=factory.Services.CreateAsyncScope();
            return await NativeHomeworkAttachmentStore.UsedBytes(scope.ServiceProvider.GetRequiredService<PlatformDbContext>(),owner.WorkspaceId,ct);
        }
        static async Task<JsonElement> Json(HttpResponseMessage response,HttpStatusCode status,CancellationToken ct)
        { Assert.Equal(status,response.StatusCode);return await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct); }

        // First upload has been persisted by the provider but its API response
        // is held. Pupil revocation must be able to commit without waiting on
        // our object I/O. Finalization must deny and never produce staged data.
        var id0=Guid.NewGuid();var heldPut=storage.HoldPut(id0);
        var upload=Put(revokedPupil,0,id0);
        await heldPut.Entered.Task.WaitAsync(ct);
        try
        {
            Assert.Equal("uploading",(await Row(0,id0))!.State);
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(m=>m.Id==pupils[0],ct);member.IsActive=false;
            await db.SaveChangesAsync(ct);
        }
        finally { heldPut.Release.TrySetResult(true); }
        using(var denied=await upload)
            Assert.Contains(denied.StatusCode,new[]{HttpStatusCode.Unauthorized,HttpStatusCode.NotFound});
        Assert.Equal("uploading",(await Row(0,id0))!.State);Assert.Equal((long)pdf.Length,await Usage());
        using(var denied=await revokedPupil.GetAsync(PathFor(0)+"/"+id0+"/content",ct))
            Assert.Contains(denied.StatusCode,new[]{HttpStatusCode.Unauthorized,HttpStatusCode.NotFound});
        Assert.Equal(0,storage.Reads);

        // Provider response loss after object create: no fake verification.
        // Exact retry uses the same canonical object and one durable reservation.
        var id1=Guid.NewGuid();storage.LosePutOnce(id1);
        using(var uncertain=await Put(pupil,1,id1))await Json(uncertain,HttpStatusCode.ServiceUnavailable,ct);
        Assert.Equal("uploading",(await Row(1,id1))!.State);Assert.Equal(2,storage.Objects);
        using(var staged=await Put(pupil,1,id1))
        {
            var envelope=await Json(staged,HttpStatusCode.Created,ct);
            Assert.Equal(id1,envelope.GetProperty("attachment").GetProperty("id").GetGuid());
            Assert.Equal("staged",envelope.GetProperty("attachment").GetProperty("state").GetString());
        }
        Assert.Equal(2,storage.Objects);Assert.Equal(2L*pdf.Length,await Usage());
        int beforeReplay=storage.Puts;
        using(var replay=await Put(pupil,1,id1))await Json(replay,HttpStatusCode.OK,ct);
        Assert.Equal(beforeReplay,storage.Puts);Assert.Equal(2L*pdf.Length,await Usage());

        // Stage is not teacher-visible. Seal via existing submission writer.
        using(var pending=await staff.GetAsync(PathFor(1,true),ct))
            Assert.Equal(JsonValueKind.Null,(await Json(pending,HttpStatusCode.OK,ct)).GetProperty("attachment").ValueKind);
        var submission=Guid.NewGuid();
        using(var submit=await pupil.PostAsJsonAsync("/api/v1/homework/native/submissions",new {assignmentId=assignments[1],submissionId=submission,answer=(string?)null,attachmentIds=new[]{id1}},ct))
            Assert.Equal(HttpStatusCode.Created,submit.StatusCode);
        Assert.Equal("sealed",(await Row(1,id1))!.State);

        // Staff grant is current at request start and revoked while private
        // bytes are being fetched. No protected bytes may escape after I/O.
        var heldRead=storage.HoldRead(id1);
        var pendingRead=staff.GetAsync(PathFor(1,true)+"/"+id1+"/content",ct);
        await heldRead.Entered.Task.WaitAsync(ct);
        try
        {
            using var revoke=await teacher.PostAsync(grantPath+"/"+grant+"/revoke",null,ct);
            Assert.Equal(HttpStatusCode.NoContent,revoke.StatusCode);
        }
        finally { heldRead.Release.TrySetResult(true); }
        using(var denied=await pendingRead)Assert.Contains(denied.StatusCode,new[]{HttpStatusCode.Forbidden,HttpStatusCode.NotFound});
        var readCount=storage.Reads;
        using(var denied=await staff.GetAsync(PathFor(1,true)+"/"+id1+"/content",ct))
            Assert.Contains(denied.StatusCode,new[]{HttpStatusCode.Forbidden,HttpStatusCode.NotFound});
        Assert.Equal(readCount,storage.Reads);
        using(var allowed=await teacher.GetAsync(PathFor(1,true)+"/"+id1+"/content",ct))
        { Assert.Equal(HttpStatusCode.OK,allowed.StatusCode);Assert.Equal(pdf,await allowed.Content.ReadAsByteArrayAsync(ct));Assert.True(allowed.Headers.CacheControl?.NoStore); }

        // A logical remove can also win over a pending verified upload; the
        // retained reservation remains charged but can never become staged.
        var id2=Guid.NewGuid();var removalGate=storage.HoldPut(id2);var pendingRemoval=Put(pupil,2,id2);
        await removalGate.Entered.Task.WaitAsync(ct);
        try
        {
            using var removal=await pupil.PostAsync(PathFor(2)+"/"+id2+"/remove",null,ct);
            Assert.Equal(JsonValueKind.Null,(await Json(removal,HttpStatusCode.OK,ct)).GetProperty("attachment").ValueKind);
        }
        finally { removalGate.Release.TrySetResult(true); }
        using(var removed=await pendingRemoval)await Json(removed,HttpStatusCode.Conflict,ct);
        Assert.Equal("removed",(await Row(2,id2))!.State);Assert.Equal(3L*pdf.Length,await Usage());

        // Seed metadata-only retained synthetic history just below the actual
        // homework suballocation; no large fixture bytes and no production
        // objects. Two different assignments contend for the last available
        // bytes. Reservation must win under the shared quota lock even while
        // provider I/O of the successful contender is blocked.
        long target=NativeHomeworkAttachmentStore.MaxHomeworkWorkspaceBytes-pdf.Length;
        long remaining=target-await Usage();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var now=DateTimeOffset.UtcNow;
            var digest=new string('a',64);
            while(remaining>0)
            {
                int size=(int)Math.Min(remaining,HomeworkAttachmentBinary.MaxBytes);remaining-=size;var id=Guid.NewGuid();
                Assert.Equal(1,await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."NativeHomeworkSubmissionAttachments"
                       (workspace_id,assignment_id,id,membership_id,student_id,program_id,file_name,content_type,size_bytes,sha256,state,created_at,removed_at)
                    VALUES ({owner.WorkspaceId},{assignments[3]},{id},{pupils[1]},{activeStudent},{programId},'retained-history.pdf','application/pdf',{size},{digest},'removed',{now},{now})
                    """,ct));
            }
        }
        Assert.Equal(target,await Usage());
        var id4=Guid.NewGuid();var id5=Guid.NewGuid();var quotaGate=storage.HoldPut(id4);var quotaFirst=Put(pupil,4,id4);
        await quotaGate.Entered.Task.WaitAsync(ct);
        try
        {
            Assert.Equal(NativeHomeworkAttachmentStore.MaxHomeworkWorkspaceBytes,await Usage());
            int puts=storage.Puts;
            using var denied=await Put(pupil,5,id5);
            Assert.Equal("attachment_quota",(await Json(denied,HttpStatusCode.Conflict,ct)).GetProperty("code").GetString());
            Assert.Equal(puts,storage.Puts);Assert.Null(await Row(5,id5));
        }
        finally { quotaGate.Release.TrySetResult(true); }
        using(var accepted=await quotaFirst)await Json(accepted,HttpStatusCode.Created,ct);
        Assert.Equal("staged",(await Row(4,id4))!.State);
        Assert.Equal(NativeHomeworkAttachmentStore.MaxHomeworkWorkspaceBytes,await Usage());

        // None of these operations writes an official grade or replaces any
        // answer. Only explicit selected-file submit sealed its exact receipt.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var actual=await db.NativeHomeworkAssignments.AsNoTracking().Where(a=>assignments.Contains(a.Id)).ToListAsync(ct);
            Assert.Equal(assignments.Length,actual.Count);Assert.All(actual,a=>{Assert.Null(a.GradeRequestId);Assert.Null(a.ScorePercent);Assert.Null(a.Answer);});
            Assert.Single(actual.Where(a=>a.SubmissionId.HasValue));
            Assert.Equal(submission,actual.Single(a=>a.Id==assignments[1]).SubmissionId);
        }
    }

    private sealed class AttachmentRaceStore(Guid workspace) : IHomeworkAttachmentStore
    {
        internal sealed record Gate(TaskCompletionSource<bool> Entered,TaskCompletionSource<bool> Release);
        private readonly ConcurrentDictionary<Guid,(HomeworkAttachmentObject Reference,byte[] Bytes)> objects=new();
        private readonly ConcurrentDictionary<Guid,Gate> putGates=new(),readGates=new();
        private readonly ConcurrentDictionary<Guid,byte> lost=new();
        private int puts,reads;
        public int Puts=>Volatile.Read(ref puts);public int Reads=>Volatile.Read(ref reads);public int Objects=>objects.Count;
        private static Gate NewGate()=>new(new(TaskCreationOptions.RunContinuationsAsynchronously),new(TaskCreationOptions.RunContinuationsAsynchronously));
        public Gate HoldPut(Guid id)=>putGates.GetOrAdd(id,_=>NewGate());
        public Gate HoldRead(Guid id)=>readGates.GetOrAdd(id,_=>NewGate());
        public void LosePutOnce(Guid id)=>lost.TryAdd(id,0);
        public bool WritesTo(Guid w)=>w==workspace;
        public async Task<HomeworkAttachmentWrite> PutVerifiedAsync(HomeworkAttachmentObject reference,byte[] bytes,CancellationToken ct)
        {
            Interlocked.Increment(ref puts);
            if(!WritesTo(reference.WorkspaceId)||!HomeworkAttachmentBinary.Matches(reference,bytes))return HomeworkAttachmentWrite.Conflict;
            var value=objects.GetOrAdd(reference.Id,_=>(reference,bytes.ToArray()));
            if(value.Reference!=reference||!value.Bytes.SequenceEqual(bytes))return HomeworkAttachmentWrite.Conflict;
            if(putGates.TryRemove(reference.Id,out var gate)){gate.Entered.TrySetResult(true);await gate.Release.Task.WaitAsync(ct);}
            return lost.TryRemove(reference.Id,out _)?HomeworkAttachmentWrite.Unavailable:HomeworkAttachmentWrite.Verified;
        }
        public async Task<byte[]?> ReadVerifiedAsync(HomeworkAttachmentObject reference,CancellationToken ct)
        {
            Interlocked.Increment(ref reads);
            if(!WritesTo(reference.WorkspaceId)||!objects.TryGetValue(reference.Id,out var value)||value.Reference!=reference)return null;
            if(readGates.TryRemove(reference.Id,out var gate)){gate.Entered.TrySetResult(true);await gate.Release.Task.WaitAsync(ct);}
            return value.Bytes.ToArray();
        }
    }
}
