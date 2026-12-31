using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Knowledge;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioReviewedKnowledgeMetadataNeverQueriesMissingOrUnobservableLedger()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await RequireActualStudioFixtureDatabase(db,ct);
        await db.Database.MigrateAsync(ct);
        Assert.Equal(StudioSchemaReadiness.State.Ready,await StudioReviewedKnowledgeStore.Schema(db,ct));
        await using(var tx=await db.Database.BeginTransactionAsync(ct))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE platform."StudioReviewedKnowledgeEvidence" RENAME COLUMN "answer_sha256" TO "answer_sha256_QaHidden" """,ct);
            Assert.Equal(StudioSchemaReadiness.State.Partial,await StudioReviewedKnowledgeStore.Schema(db,ct));
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE platform."StudioReviewedKnowledgeEvidence" RENAME TO "StudioReviewedKnowledgeEvidence_QaHidden" """,ct);
            Assert.Equal(StudioSchemaReadiness.State.Partial,await StudioReviewedKnowledgeStore.Schema(db,ct));
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE platform."StudioKnowledgeLearnerHeads" RENAME TO "StudioKnowledgeLearnerHeads_QaHidden" """,ct);
            Assert.Equal(StudioSchemaReadiness.State.Partial,await StudioReviewedKnowledgeStore.Schema(db,ct));
            await db.Database.ExecuteSqlRawAsync("""DELETE FROM public."__EFMigrationsHistory" WHERE "MigrationId"='20261231024000_StudioReviewedKnowledge' """,ct);
            Assert.Equal(StudioSchemaReadiness.State.Absent,await StudioReviewedKnowledgeStore.Schema(db,ct));
            await tx.RollbackAsync(ct);
        }
        await using(var tx=await db.Database.BeginTransactionAsync(ct))
        {
            var role="studio_qa_review_ledger_"+Guid.NewGuid().ToString("N");
            var connection=(NpgsqlConnection)db.Database.GetDbConnection();var pg=(NpgsqlTransaction)tx.GetDbTransaction();
            await using(var create=new NpgsqlCommand($"CREATE ROLE {role} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS",connection,pg))
                await create.ExecuteNonQueryAsync(ct);
            await using(var set=new NpgsqlCommand($"SET LOCAL ROLE {role}",connection,pg))
                await set.ExecuteNonQueryAsync(ct);
            Assert.False(await StudioSchemaReadiness.HistoryReadable(db,ct));
            Assert.Equal(StudioSchemaReadiness.State.Partial,await StudioReviewedKnowledgeStore.Schema(db,ct));
            await tx.RollbackAsync(ct);
        }
        Assert.Equal(StudioSchemaReadiness.State.Ready,await StudioReviewedKnowledgeStore.Schema(db,ct));
    }
}
