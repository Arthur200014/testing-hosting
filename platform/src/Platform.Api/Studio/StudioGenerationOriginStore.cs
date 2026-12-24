using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

internal static class StudioGenerationOriginStore
{
    internal sealed record Origin(Guid LessonId,Guid RequestId,string OutputSha256);
    private sealed record Author(Guid TeacherUserId,string Role);

    // Owner may explicitly materialize an active instructor's generated
    // artifact on their behalf. Preserve the initiating creator; record the
    // actual acting membership separately in the origin, not as that teacher.
    // The durable author needs an active role/account, not a live browser JWT.
    internal static async Task<StudioTeacher?> ActiveCreator(PlatformDbContext db,Guid workspace,Guid member,CancellationToken ct)
    {
        if(member==Guid.Empty)return null;
        var author=await db.Database.SqlQuery<Author>($"""
            SELECT "TeacherUserId" AS "TeacherUserId","Role" AS "Role"
            FROM platform."WorkspaceMemberships" WHERE "WorkspaceId"={workspace} AND "Id"={member}
            """).SingleOrDefaultAsync(ct);
        if(author is null||author.Role is not ("owner" or "teacher"))return null;
        var tx=(NpgsqlTransaction)(db.Database.CurrentTransaction?.GetDbTransaction()
            ?? throw new InvalidOperationException("Studio author lock requires transaction."));
        try
        {
            await RealtimeWriteIdentity.RequireTeacherRowsAsync(tx.Connection!,tx,
                new RealtimeWriteIdentity.Scope(workspace,member,author.TeacherUserId,"teacher",author.Role,"",null,long.MaxValue),ct);
            return new StudioTeacher(workspace,member,author.Role=="owner");
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return null;}
    }

    internal static Task Lock(PlatformDbContext db,Guid workspace,Guid request,CancellationToken ct)
    {
        var key=$"tas-studio:materialize:{workspace:D}:{request:D}";
        return db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
    }

    internal static Task<Origin?> Read(PlatformDbContext db,Guid workspace,Guid request,CancellationToken ct) =>
        db.Database.SqlQuery<Origin>($"""
            SELECT lesson_id AS "LessonId",generation_request_id AS "RequestId",output_sha256 AS "OutputSha256"
            FROM platform."StudioGenerationOrigins" WHERE workspace_id={workspace} AND generation_request_id={request}
            """).SingleOrDefaultAsync(ct);

    internal static Task<List<Origin>> ReadPage(PlatformDbContext db,Guid workspace,Guid[] requests,CancellationToken ct) =>
        db.Database.SqlQuery<Origin>($"""
            SELECT lesson_id AS "LessonId",generation_request_id AS "RequestId",output_sha256 AS "OutputSha256"
            FROM platform."StudioGenerationOrigins" WHERE workspace_id={workspace} AND generation_request_id=ANY({requests})
            """).ToListAsync(ct);

    internal static Task<int> Insert(PlatformDbContext db,StudioTeacher actor,Guid lesson,Guid request,string outputSha256,
        DateTimeOffset now,CancellationToken ct) => db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."StudioGenerationOrigins" (workspace_id,lesson_id,generation_request_id,
                output_sha256,materialized_by_membership_id,materialized_at)
            VALUES ({actor.Workspace},{lesson},{request},{outputSha256},{actor.Membership},{now})
            """,ct);
}
