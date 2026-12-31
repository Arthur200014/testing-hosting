using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Migrations.Operations;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioOldSchemaPreservesNativePublishButBlocksNewReceiptsAndCorruption()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await RequireActualStudioFixtureDatabase(db,ct);
        await db.Database.MigrateAsync(ct);
        var tag="studio-schema-"+Guid.NewGuid().ToString("N")[..10];var email=tag+"@example.invalid";
        var seeded=await SeedAsync(factory,tag,email,"owner");
        using var teacher=factory.CreateClient();
        using(var response=await LoginAsync(teacher,tag,email,Password))
        {
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            teacher.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                Assert.IsType<TeacherLoginResponse>(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct)).AccessToken);
        }
        var id=Guid.NewGuid();var path=$"{StudioLessons}/{id:D}";var receipt=$"/api/v1/teacher/studio/compositions/{id:D}";
        using(var response=await teacher.PutAsJsonAsync(path+"/draft",new{expectedRevision=0,document=Lesson("Native before migration",4)},ct))
            Assert.Equal(HttpStatusCode.Created,response.StatusCode);
        const string migration="20261231012000_StudioCompositionProvenance";
        // Presence is checked in a database transaction; all tests in this
        // assembly are serial. Rename, not DROP, so other synthetic tests'
        // historical rows remain intact. Always restore both table and ledger.
        Assert.Equal(StudioSchemaReadiness.State.Ready,await StudioSchemaReadiness.Provenance(db,ct));
        var product=await db.Database.SqlQuery<string>($"""
            SELECT "ProductVersion" AS "Value" FROM public."__EFMigrationsHistory" WHERE "MigrationId"={migration}
            """).SingleAsync(ct);
        bool renamed=false,ledgerRemoved=false;
        try
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE platform."StudioCompositionProvenance" RENAME TO "StudioCompositionProvenance_QaHidden" """,ct);
            renamed=true;
            Assert.Equal(StudioSchemaReadiness.State.Partial,await StudioSchemaReadiness.Provenance(db,ct));
            using(var response=await teacher.PostAsJsonAsync(path+"/publish",new{expectedRevision=1},ct))
            {
                Assert.Equal(HttpStatusCode.ServiceUnavailable,response.StatusCode);
                Assert.Equal("composition_schema_unavailable",(await response.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("code").GetString());
            }
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM public."__EFMigrationsHistory" WHERE "MigrationId"={migration} """,ct);
            ledgerRemoved=true;
            Assert.Equal(StudioSchemaReadiness.State.Absent,await StudioSchemaReadiness.Provenance(db,ct));
            using(var response=await teacher.PostAsJsonAsync(path+"/publish",new{expectedRevision=1},ct))
                Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            using(var response=await teacher.GetAsync(receipt+"/versions/1",ct))
                Assert.Equal(HttpStatusCode.ServiceUnavailable,response.StatusCode);
            var definition=new{schemaVersion=1,title="Reviewed",minutes=1,steps=new[]{new{id="theory",kind="theory",text="Теория",minutes=1}}};
            using(var response=await teacher.PutAsJsonAsync(receipt+"/draft",new{expectedRevision=1,definition,expectedDocumentSha256=new string('a',64),reviewed=true},ct))
                Assert.Equal(HttpStatusCode.ServiceUnavailable,response.StatusCode);
        }
        finally
        {
            if(renamed)await db.Database.ExecuteSqlRawAsync("""ALTER TABLE platform."StudioCompositionProvenance_QaHidden" RENAME TO "StudioCompositionProvenance" """,CancellationToken.None);
            if(ledgerRemoved)await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO public."__EFMigrationsHistory"("MigrationId","ProductVersion") VALUES({migration},{product})
                """,CancellationToken.None);
        }
        Assert.Equal(StudioSchemaReadiness.State.Ready,await StudioSchemaReadiness.Provenance(db,ct));
        using(var response=await teacher.GetAsync(receipt+"/versions/1",ct))
            Assert.Equal(HttpStatusCode.NotFound,response.StatusCode);
        // Existing bank guard: all three real tables plus migration ledger must
        // agree. Exercise old and damaged schema at actual PostgreSQL metadata
        // layer without exposing HTTP traffic or deleting any test rows.
        await using(var tx=await db.Database.BeginTransactionAsync(ct))
        {
            Assert.Equal(PracticeRevealGuard.BankSchema.Ready,await PracticeRevealGuard.Schema(db,ct));
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE platform."StudioBankAssessmentAnswers" RENAME COLUMN "correct" TO "correct_QaHidden" """,ct);
            Assert.Equal(PracticeRevealGuard.BankSchema.Partial,await PracticeRevealGuard.Schema(db,ct));
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE platform."StudioBankAssessmentAnswers" RENAME COLUMN "correct_QaHidden" TO "correct" """,ct);
            await db.Database.ExecuteSqlRawAsync("""
                ALTER TABLE platform."StudioBankAssessmentAnswers" RENAME TO "StudioBankAssessmentAnswers_QaHidden";
                ALTER TABLE platform."StudioBankAssessmentItems" RENAME TO "StudioBankAssessmentItems_QaHidden";
                ALTER TABLE platform."StudioBankAssessments" RENAME TO "StudioBankAssessments_QaHidden";
                """,ct);
            Assert.Equal(PracticeRevealGuard.BankSchema.Partial,await PracticeRevealGuard.Schema(db,ct));
            var task=Guid.NewGuid();var w=Guid.NewGuid();var m=Guid.NewGuid();
            Assert.True(await PracticeRevealGuard.StudioTaskProtected(db,w,m,task,ct));
            Assert.Contains(task,await PracticeRevealGuard.StudioProtectedTasks(db,w,m,[task],ct));
            await db.Database.ExecuteSqlRawAsync("""DELETE FROM public."__EFMigrationsHistory" WHERE "MigrationId" IN ('20261231023000_StudioBankAssessment','20261231024500_StudioBankAssessmentCancellation') """,ct);
            Assert.Equal(PracticeRevealGuard.BankSchema.Absent,await PracticeRevealGuard.Schema(db,ct));
            Assert.False(await PracticeRevealGuard.StudioTaskProtected(db,w,m,task,ct));
            Assert.Empty(await PracticeRevealGuard.StudioProtectedTasks(db,w,m,[task],ct));
            await tx.RollbackAsync(ct);
        }
        Assert.Equal(PracticeRevealGuard.BankSchema.Ready,await PracticeRevealGuard.Schema(db,ct));
        // A disposable, nonlogin role with no EF ledger SELECT must not get a
        // PostgreSQL permission error or be mistaken for an absent schema.
        await using(var roleTx=await db.Database.BeginTransactionAsync(ct))
        {
            var role="studio_qa_ledger_"+Guid.NewGuid().ToString("N"); // generated identifier, not input
            var connection=(NpgsqlConnection)db.Database.GetDbConnection();var pg=(NpgsqlTransaction)roleTx.GetDbTransaction();
            await using(var createRole=new NpgsqlCommand($"CREATE ROLE {role} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS",connection,pg))
                await createRole.ExecuteNonQueryAsync(ct);
            await using(var setRole=new NpgsqlCommand($"SET LOCAL ROLE {role}",connection,pg))
                await setRole.ExecuteNonQueryAsync(ct);
            Assert.False(await StudioSchemaReadiness.HistoryReadable(db,ct));
            Assert.Equal(StudioSchemaReadiness.State.Partial,await StudioSchemaReadiness.Provenance(db,ct));
            Assert.Equal(StudioSchemaReadiness.State.Partial,await StudioSchemaReadiness.Games(db,ct));
            Assert.Equal(PracticeRevealGuard.BankSchema.Partial,await PracticeRevealGuard.Schema(db,ct));
            Assert.True(await PracticeRevealGuard.StudioTaskProtected(db,Guid.NewGuid(),Guid.NewGuid(),Guid.NewGuid(),ct));
            await roleTx.RollbackAsync(ct); // role creation is transactional
        }
        // A genuine reviewed receipt makes the actual migration Down reject and
        // preserve data before it can drop a table. Run only on isolated PG.
        var composedId=Guid.NewGuid();var composedPath=$"/api/v1/teacher/studio/compositions/{composedId:D}";
        var plan=new{schemaVersion=1,title="Reviewed rollback witness",minutes=1,steps=new[]{new{id="theory",kind="theory",text="Теория",minutes=1}}};
        using(var response=await teacher.PostAsJsonAsync("/api/v1/teacher/studio/compositions/preview",plan,ct))
        {
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            var preview=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
            using var saved=await teacher.PutAsJsonAsync(composedPath+"/draft",new{expectedRevision=0,definition=plan,
                expectedDocumentSha256=preview.GetProperty("documentSha256").GetString(),reviewed=true},ct);
            Assert.Equal(HttpStatusCode.Created,saved.StatusCode);
        }
        await AssertStudioDownRefusesNonempty(db,new TestingHosting.Platform.Persistence.Migrations.StudioCompositionProvenance(),
            "Cannot remove saved Studio composition provenance",ct);
        using var beforeRace=await teacher.GetAsync(composedPath+"/draft/1",ct);
        Assert.Equal(HttpStatusCode.OK,beforeRace.StatusCode);
        var receiptBefore=await beforeRace.Content.ReadAsStringAsync(ct);
        await AssertStudioDownWaitsForWriterAndRefuses(db,seeded.WorkspaceId,composedId,ct);
        using var afterRace=await teacher.GetAsync(composedPath+"/draft/1",ct);
        Assert.Equal(HttpStatusCode.OK,afterRace.StatusCode);
        Assert.Equal(receiptBefore,await afterRace.Content.ReadAsStringAsync(ct));
        Assert.Equal(StudioSchemaReadiness.State.Ready,await StudioSchemaReadiness.Games(db,ct));
    }

    private static async Task RequireActualStudioFixtureDatabase(PlatformDbContext db,CancellationToken ct)
    {
        RequireHttpWriteTestDatabase();
        var configured=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        var actual=new NpgsqlConnectionStringBuilder(db.Database.GetDbConnection().ConnectionString);
        Assert.Equal("platform_tests",actual.Database);Assert.Equal("platform_tests",actual.Username);
        Assert.Contains(actual.Host,new[]{"test-db","localhost","127.0.0.1","::1"});
        Assert.Equal(configured.Host,actual.Host);Assert.Equal(configured.Port,actual.Port);
        Assert.Equal("platform_tests",await db.Database.SqlQueryRaw<string>("""SELECT current_database()::text AS "Value" """).SingleAsync(ct));
        Assert.Equal("platform_tests",await db.Database.SqlQueryRaw<string>("""SELECT current_user::text AS "Value" """).SingleAsync(ct));
    }

    // Actual lock-order proof on an already nonempty synthetic table: a writer
    // holding ROW EXCLUSIVE must block the exact migration Down until released.
    // This does not claim an empty-to-first-insert race or online DDL safety.
    private async Task AssertStudioDownWaitsForWriterAndRefuses(PlatformDbContext writerDb,Guid workspace,Guid lesson,CancellationToken ct)
    {
        await using var downScope=factory.Services.CreateAsyncScope();
        await using var observerScope=factory.Services.CreateAsyncScope();
        var downDb=downScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var observer=observerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await RequireActualStudioFixtureDatabase(writerDb,ct);
        await RequireActualStudioFixtureDatabase(downDb,ct);
        await RequireActualStudioFixtureDatabase(observer,ct);
        var migration=new TestingHosting.Platform.Persistence.Migrations.StudioCompositionProvenance();
        var down=Assert.Single(migration.DownOperations.OfType<SqlOperation>());
        Assert.False(down.SuppressTransaction);
        Assert.StartsWith("LOCK TABLE",down.Sql.TrimStart(),StringComparison.Ordinal);
        using var budget=CancellationTokenSource.CreateLinkedTokenSource(ct);
        budget.CancelAfter(TimeSpan.FromSeconds(25));var token=budget.Token;
        await using var writer=await writerDb.Database.BeginTransactionAsync(token);
        var pid=await writerDb.Database.SqlQueryRaw<int>("""SELECT pg_backend_pid() AS "Value" """).SingleAsync(token);
        // Preserve the exact existing receipt; the no-op update takes the same
        // relation lock as an insert without introducing a fake new revision.
        Assert.Equal(1,await writerDb.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."StudioCompositionProvenance" SET reviewed_at=reviewed_at
            WHERE workspace_id={workspace} AND lesson_id={lesson} AND draft_revision=1
            """,token));
        await using var downTx=await downDb.Database.BeginTransactionAsync(token);
        var pending=downDb.Database.ExecuteSqlRawAsync(down.Sql,token);
        bool committed=false;
        try
        {
            var blocked=false;
            const string match="%LOCK TABLE platform.\"StudioCompositionProvenance\" IN ACCESS EXCLUSIVE MODE%";
            for(var i=0;i<100&&!pending.IsCompleted;i++)
            {
                blocked=await observer.Database.SqlQuery<bool>($"""
                    SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE a.wait_event_type='Lock'
                        AND {pid}=ANY(pg_blocking_pids(a.pid)) AND a.query LIKE {match}) AS "Value"
                    """).SingleAsync(token);
                if(blocked)break;
                await Task.Delay(50,token);
            }
            Assert.True(blocked,"Exact Down must wait for the real synthetic writer; no early emptiness decision.");
            await writer.CommitAsync(token);committed=true;
            var refusal=await Assert.ThrowsAsync<PostgresException>(async()=>{await pending;});
            Assert.Equal(PostgresErrorCodes.RaiseException,refusal.SqlState);
            Assert.Contains("Cannot remove saved Studio composition provenance",refusal.MessageText);
        }
        finally
        {
            try {if(!committed)await writer.RollbackAsync(CancellationToken.None);}
            finally
            {
                if(!pending.IsCompleted)budget.Cancel();
                // Await the exact command before rolling back its SQL transaction.
                // Any unexpected success/failure was asserted above; cleanup must
                // never commit the migration, even when a test assertion fails.
                try{await pending;}catch(Exception) when(pending.IsFaulted||pending.IsCanceled){}
                finally{await downTx.RollbackAsync(CancellationToken.None);}
            }
        }
    }

    private static async Task AssertStudioDownRefusesNonempty(PlatformDbContext db,Migration migration,string message,CancellationToken ct)
    {
        await RequireActualStudioFixtureDatabase(db,ct);
        var down=Assert.Single(migration.DownOperations.OfType<SqlOperation>());
        Assert.False(down.SuppressTransaction);
        Assert.StartsWith("LOCK TABLE",down.Sql.TrimStart(),StringComparison.Ordinal);
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        try
        {
            var refusal=await Assert.ThrowsAsync<PostgresException>(()=>db.Database.ExecuteSqlRawAsync(down.Sql,ct));
            Assert.Equal(PostgresErrorCodes.RaiseException,refusal.SqlState);
            Assert.Contains(message,refusal.MessageText);
        }
        finally {await tx.RollbackAsync(CancellationToken.None);}
    }
}
