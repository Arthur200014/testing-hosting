using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task NativeHomeworkTemplateMigrationReadinessTestsPreservePriorRowsAndRefusePopulatedDowngrade()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"version-migration","version-migration@example.invalid","owner");
        var memberId=await SeedStudentAsync(factory,owner.WorkspaceId,"VersionMigrationPupil",true);
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var member=await db.WorkspaceStudentMemberships.AsNoTracking().SingleAsync(m=>m.Id==memberId);
        var workspace=owner.WorkspaceId;var program=member.ProgramId;var student=member.StudentId;
        var taskId=Guid.NewGuid();var practiceId=Guid.NewGuid();var assignmentId=Guid.NewGuid();
        var spec=System.Text.Json.JsonSerializer.Serialize(new{items=new[]{new{taskId=practiceId,revision=1,maxPoints=2}},
            policy=new{timerMinutes=(int?)null,allowLate=true,allowResubmission=false,reveal="afterGrading"}});
        var requestId=Guid.NewGuid();var assignmentRequestId=Guid.NewGuid();
        var state=System.Text.Json.JsonSerializer.Serialize(new{version=0,id=Guid.NewGuid(),drafts=new Dictionary<string,string>()});
        var migrator=db.Database.GetService<IMigrator>();
        const string previous="20261228000000_StructuredNativeHomework";
        const string ogePdf="4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44";
        // An unverified reservation is also part of immutable source history.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeSourceCorpora" (workspace_id,pdf_sha256,size_bytes,descriptor_sha256,descriptor,registered_by,reserved_at)
            VALUES ({workspace},{ogePdf},1,repeat('a',64),jsonb_build_object(),{Guid.NewGuid()},now())
            """);
        try
        {
            var ogeRefusal=await Assert.ThrowsAsync<PostgresException>(()=>migrator.MigrateAsync(previous));
            Assert.Contains("Cannot downgrade populated immutable recovered OGE source proof",ogeRefusal.MessageText);
            Assert.True(await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeSourceCorpora" WHERE workspace_id={workspace} AND pdf_sha256={ogePdf}) AS "Value"
                """).SingleAsync());
        }
        finally
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                DELETE FROM platform."PracticeSourceCorpora" WHERE workspace_id={workspace} AND pdf_sha256={ogePdf}
                """);
        }
        await migrator.MigrateAsync(previous);
        try
        {
            await using(var tx=await db.Database.BeginTransactionAsync())
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTasks" (workspace_id,id,provider,source_id,latest_revision)
                    VALUES ({workspace},{practiceId},'version-qa','prior-practice',1);
                    INSERT INTO platform."PracticeTaskRevisions" (workspace_id,task_id,revision,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest)
                    VALUES ({workspace},{practiceId},1,'ОГЭ','Математика',6,'Числа','','[]'::jsonb,'exact',repeat('a',64));
                    INSERT INTO platform."NativeHomeworkTasks" ("Id","WorkspaceId","ProgramId","RequestId","Title","Prompt","CreatedAt","StructuredSpec")
                    VALUES ({taskId},{workspace},{program},{requestId},'Prior template','Prior prompt',now(),{spec});
                    INSERT INTO platform."NativeHomeworkTaskPracticePins" (workspace_id,native_task_id,program_id,position,practice_task_id,revision)
                    VALUES ({workspace},{taskId},{program},1,{practiceId},1);
                    INSERT INTO platform."NativeHomeworkAssignments" ("Id","WorkspaceId","TaskId","ProgramId","MembershipId","StudentId","RequestId","AssignedAt","DeadlineAt","StructuredState")
                    VALUES ({assignmentId},{workspace},{taskId},{program},{memberId},{student},{assignmentRequestId},now(),now()+interval '1 day',{state});
                    """);
                await tx.CommitAsync();
            }
            await migrator.MigrateAsync();
            var old=await db.NativeHomeworkTasks.AsNoTracking().SingleAsync(t=>t.Id==taskId);
            Assert.Equal(spec,old.StructuredSpec);Assert.Null(old.SupersedesTaskId);Assert.Equal("Prior template",old.Title);
            var prior=await db.NativeHomeworkAssignments.AsNoTracking().SingleAsync(a=>a.Id==assignmentId);
            Assert.Equal(taskId,prior.TaskId);Assert.Equal(state,prior.StructuredState);
            Assert.Equal(practiceId,await db.Database.SqlQuery<Guid>($"""
                SELECT practice_task_id AS "Value" FROM platform."NativeHomeworkTaskPracticePins"
                WHERE workspace_id={workspace} AND native_task_id={taskId} AND position=1 AND revision=1
                """).SingleAsync());
            var next=Guid.NewGuid();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."NativeHomeworkTasks" ("Id","WorkspaceId","ProgramId","RequestId","Title","Prompt","CreatedAt","StructuredSpec","SupersedesTaskId")
                VALUES ({next},{workspace},{program},{Guid.NewGuid()},'New template','New prompt',now(),{spec},{taskId})
                """);
            var refusal=await Assert.ThrowsAsync<PostgresException>(()=>migrator.MigrateAsync(previous));
            Assert.Contains("Cannot remove populated template version history",refusal.MessageText);
            Assert.Equal(taskId,(await db.NativeHomeworkTasks.AsNoTracking().SingleAsync(t=>t.Id==next)).SupersedesTaskId);
            Assert.Equal(taskId,(await db.NativeHomeworkAssignments.AsNoTracking().SingleAsync(a=>a.Id==assignmentId)).TaskId);
        }
        finally { await migrator.MigrateAsync(); }
    }
}
