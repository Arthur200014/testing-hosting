using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

// Check actual relation plus EF ledger. Missing relation after recorded migration
// is corruption, never equivalent to the supported pre-feature schema. The caller
// must run DDL with traffic quiesced; this is not an online migration fence.
internal static class StudioSchemaReadiness
{
    internal enum State { Absent, Ready, Partial }
    private sealed record Probe(bool Present,bool Applied,bool ColumnsReady);
    internal static State Classify(bool present,bool applied,bool columnsReady) =>
        !present&&!applied&&!columnsReady?State.Absent:
        present&&applied&&columnsReady?State.Ready:State.Partial;

    // PostgreSQL still checks SELECT privilege for a relation referenced in an
    // unexecuted CASE branch. Probe catalog permissions in a separate statement
    // before ever naming the EF ledger in data SQL. No grant changes or retries.
    internal static Task<bool> HistoryReadable(PlatformDbContext db,CancellationToken ct) =>
        db.Database.SqlQueryRaw<bool>("""
            SELECT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                JOIN pg_attribute a ON a.attrelid=c.oid
                WHERE n.nspname='public' AND c.relname='__EFMigrationsHistory' AND c.relkind='r'
                  AND a.attname='MigrationId' AND a.attnum>0 AND NOT a.attisdropped
                  AND has_schema_privilege(n.oid,'USAGE') AND has_column_privilege(c.oid,a.attnum,'SELECT')
                  AND NOT row_security_active(c.oid)) AS "Value"
            """).SingleAsync(ct);

    internal static async Task<State> Check(PlatformDbContext db,string relation,string migration,string[] columns,CancellationToken ct)
    {
        if(!await HistoryReadable(db,ct))return State.Partial; // unobservable is not genuinely absent
        var row=await db.Database.SqlQuery<Probe>($"""
            SELECT to_regclass({relation}) IS NOT NULL AS "Present",
                EXISTS(SELECT 1 FROM public."__EFMigrationsHistory" WHERE "MigrationId"={migration}) AS "Applied",
                (EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass({relation}) AND relkind='r')
                  AND (SELECT count(*) FROM pg_attribute WHERE attrelid=to_regclass({relation})
                    AND attnum>0 AND NOT attisdropped AND attname::text=ANY({columns}))={columns.Length}) AS "ColumnsReady"
            """).SingleAsync(ct);
        return Classify(row.Present,row.Applied,row.ColumnsReady);
    }

    internal static Task<State> Provenance(PlatformDbContext db,CancellationToken ct) =>
        Check(db,"platform.\"StudioCompositionProvenance\"","20261231012000_StudioCompositionProvenance",
            ["workspace_id","lesson_id","draft_revision","definition","definition_sha256","document_sha256","source_pins","reviewed_by_membership_id","reviewed_at"],ct);

    internal static Task<State> Games(PlatformDbContext db,CancellationToken ct) =>
        Check(db,"platform.\"StudioFormativeGames\"","20261231010000_StudioFormativeGames",
            ["workspace_id","assignment_id","recipient_membership_id","recipient_student_id","studio_lesson_id","published_version","block_id","revision","commands","created_at","updated_at"],ct);
}
