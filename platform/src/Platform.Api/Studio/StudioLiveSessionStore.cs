using Microsoft.AspNetCore.SignalR;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.IdentityAccess;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioLaunchBinding(Guid StudioLessonId, int Version, Guid CreatorMembership, bool Owner,
    Guid? ScheduledLessonId);
internal sealed record StudioSessionRecipient(Guid MembershipId, Guid AssignmentId, int Slot);
internal sealed record StudioSessionBinding(Guid StudioLessonId, int Version, Guid CreatorMembership,
    Guid? ScheduledLessonId, string Document, StudioSessionRecipient[] Recipients, DateTimeOffset? EndedAt)
{
    public string Status => EndedAt.HasValue ? "ended" : "active";
}
internal sealed record StudioSessionWriteScope(Guid StudioLessonId, int Version, bool Teacher, bool Owner);
internal sealed record StudioSessionSummary(Guid Id, Guid StudioLessonId, int Version, string Mode,
    string ClassKind, Guid ClassId, Guid? LessonId, string Title, int ParticipantCount, DateTimeOffset? EndedAt)
{
    public string Status => EndedAt.HasValue ? "ended" : "active";
}

internal static class StudioLiveSessionStore
{
    internal const int MaximumParticipants = 20;
    internal static string MaterialId(Guid lesson) => "studio:" + lesson.ToString("N");
    internal static bool IsNamespace(string material) => material.StartsWith("studio:", StringComparison.Ordinal);
    internal static bool Matches(Session session, StudioSessionBinding binding) =>
        session.MaterialId == MaterialId(binding.StudioLessonId) && session.MaterialVersion == binding.Version &&
        session.Mode is "shared" or "teacher-led" && binding.Recipients.Length is >= 1 and <= MaximumParticipants;

    private static NpgsqlCommand Command(NpgsqlConnection c, NpgsqlTransaction? tx, Guid workspace, Guid session, string sql)
    {
        var q = new NpgsqlCommand(sql, c, tx);
        q.Parameters.AddWithValue("w", workspace);
        q.Parameters.AddWithValue("s", session);
        return q;
    }

    // Invoked only inside InteractiveJournal.Create's existing transaction,
    // after its current identity/class/roster fence has authorized the actor.
    internal static async Task Bind(NpgsqlConnection c, NpgsqlTransaction tx, Guid workspace, Session session,
        Guid[] members, StudioLaunchBinding launch, bool inserted, DateTimeOffset now, CancellationToken ct)
    {
        if (launch.StudioLessonId == Guid.Empty || launch.CreatorMembership == Guid.Empty ||
            launch.Version < 1 || MaterialId(launch.StudioLessonId) != session.MaterialId ||
            launch.Version != session.MaterialVersion || session.Mode is not ("shared" or "teacher-led") ||
            members.Length is < 1 or > MaximumParticipants || members.Distinct().Count() != members.Length)
            throw new HubException("INVALID_EVENT");
        System.Text.Json.JsonElement validated;
        await using (var check = Command(c, tx, workspace, session.Id, """
            SELECT v.document::text FROM platform."StudioLessonVersions" v JOIN platform."StudioLessons" d
              ON d.workspace_id=v.workspace_id AND d.id=v.lesson_id
            WHERE v.workspace_id=@w AND v.lesson_id=@lesson AND v.version=@version
              AND (@owner OR d.creator_membership_id=@author) FOR SHARE OF v,d
            """))
        {
            check.Parameters.AddWithValue("lesson", launch.StudioLessonId);
            check.Parameters.AddWithValue("version", launch.Version);
            check.Parameters.AddWithValue("owner", launch.Owner);
            check.Parameters.AddWithValue("author", launch.CreatorMembership);
            if (await check.ExecuteScalarAsync(ct) is not string document || StudioDeliveryDocument.Read(document) is not { } result)
                throw new HubException("ACCESS_DENIED");
            validated = result;
        }
        if (launch.ScheduledLessonId.HasValue)
        {
            await using var scheduled = Command(c, tx, workspace, session.Id, """
                SELECT p."MembershipId" FROM platform."Lessons" l JOIN platform."LessonParticipants" p
                  ON p."WorkspaceId"=l."WorkspaceId" AND p."LessonId"=l."Id"
                JOIN platform."InteractiveParticipants" r ON r.workspace_id=p."WorkspaceId" AND r.session_id=@s
                  AND r.membership_id=p."MembershipId" AND r.student_id=p."StudentId"
                WHERE l."WorkspaceId"=@w AND l."Id"=@scheduled
                  AND ((@kind='individual' AND l."IndividualClassId"=@class) OR (@kind='group' AND l."GroupClassId"=@class))
                ORDER BY p."MembershipId" FOR SHARE OF l,p
                """);
            scheduled.Parameters.AddWithValue("scheduled", launch.ScheduledLessonId.Value);
            scheduled.Parameters.AddWithValue("kind", session.ClassKind);
            scheduled.Parameters.AddWithValue("class", session.ClassId);
            var actual = new HashSet<Guid>();
            await using var reader = await scheduled.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) actual.Add(reader.GetGuid(0));
            if (!actual.SetEquals(members)) throw new HubException("ACCESS_DENIED");
        }
        if (!inserted)
        {
            var prior = await Read(c, tx, workspace, session.Id, ct);
            if (prior is null || prior.CreatorMembership != launch.CreatorMembership ||
                prior.StudioLessonId != launch.StudioLessonId || prior.Version != launch.Version ||
                prior.ScheduledLessonId != launch.ScheduledLessonId ||
                !prior.Recipients.Select(r => r.MembershipId).ToHashSet().SetEquals(members))
                throw new HubException("OPERATION_CONFLICT");
            return;
        }

        if (!await StudioMediaPolicy.AttachedToClass(c, tx, workspace, session.ClassKind, session.ClassId, validated, ct))
            throw new HubException("ATTACH_CLASS_MATERIALS_FIRST");

        await using (var q = Command(c, tx, workspace, session.Id, """
            INSERT INTO platform."StudioInteractiveSessionBindings" (workspace_id,session_id,studio_lesson_id,
                published_version,creator_membership_id,scheduled_lesson_id)
            VALUES (@w,@s,@lesson,@version,@author,@scheduled)
            """))
        {
            q.Parameters.AddWithValue("lesson", launch.StudioLessonId);
            q.Parameters.AddWithValue("version", launch.Version);
            q.Parameters.AddWithValue("author", launch.CreatorMembership);
            q.Parameters.AddWithValue("scheduled", NpgsqlDbType.Uuid, (object?)launch.ScheduledLessonId ?? DBNull.Value);
            if (await q.ExecuteNonQueryAsync(ct) != 1) throw new InvalidOperationException("Studio room binding missing.");
        }
        // Exactly the same assignment/attempt store as the personal mode. The
        // roster, room, binding and every entitlement commit atomically.
        await using (var q = Command(c, tx, workspace, session.Id, """
            WITH entitlements AS (
              SELECT p.membership_id,p.student_id,x.assignment_id FROM platform."InteractiveParticipants" p
              JOIN unnest(@members::uuid[],@assignments::uuid[]) x(member,assignment_id) ON x.member=p.membership_id
              WHERE p.workspace_id=@w AND p.session_id=@s
            ), issued AS (
              INSERT INTO platform."StudioAssignments" (workspace_id,id,studio_lesson_id,published_version,
                individual_class_id,group_class_id,recipient_membership_id,recipient_student_id,
                created_by_membership_id,lesson_id,created_at)
              SELECT @w,assignment_id,@lesson,@version,@individual,@group,membership_id,student_id,@author,@scheduled,@now
              FROM entitlements RETURNING id,recipient_membership_id,recipient_student_id
            )
            INSERT INTO platform."StudioInteractiveSessionRecipients" (workspace_id,session_id,studio_lesson_id,
               published_version,membership_id,student_id,assignment_id)
            SELECT @w,@s,@lesson,@version,recipient_membership_id,recipient_student_id,id FROM issued
            """))
        {
            q.Parameters.AddWithValue("members", members);
            q.Parameters.AddWithValue("assignments", members.Select(_ => Guid.NewGuid()).ToArray());
            q.Parameters.AddWithValue("lesson", launch.StudioLessonId);
            q.Parameters.AddWithValue("version", launch.Version);
            q.Parameters.AddWithValue("individual", NpgsqlDbType.Uuid, session.ClassKind == "individual" ? (object)session.ClassId : DBNull.Value);
            q.Parameters.AddWithValue("group", NpgsqlDbType.Uuid, session.ClassKind == "group" ? (object)session.ClassId : DBNull.Value);
            q.Parameters.AddWithValue("author", launch.CreatorMembership);
            q.Parameters.AddWithValue("scheduled", NpgsqlDbType.Uuid, (object?)launch.ScheduledLessonId ?? DBNull.Value);
            q.Parameters.AddWithValue("now", now);
            if (await q.ExecuteNonQueryAsync(ct) != members.Length) throw new HubException("OPERATION_CONFLICT");
        }
    }

    internal static async Task<StudioSessionBinding?> Read(NpgsqlConnection c, NpgsqlTransaction? tx,
        Guid workspace, Guid session, CancellationToken ct)
    {
        Guid lesson, creator;
        int version;
        Guid? scheduled;
        string document;
        int count;
        DateTimeOffset? endedAt;
        await using (var q = Command(c, tx, workspace, session, """
            SELECT b.studio_lesson_id,b.published_version,b.creator_membership_id,b.scheduled_lesson_id,v.document::text,
              (SELECT count(*)::int FROM platform."InteractiveParticipants" p WHERE p.workspace_id=@w AND p.session_id=@s),
              b.ended_at
            FROM platform."StudioInteractiveSessionBindings" b JOIN platform."StudioLessonVersions" v
              ON v.workspace_id=b.workspace_id AND v.lesson_id=b.studio_lesson_id AND v.version=b.published_version
            WHERE b.workspace_id=@w AND b.session_id=@s
            """))
        await using (var r = await q.ExecuteReaderAsync(ct))
        {
            if (!await r.ReadAsync(ct)) return null;
            lesson = r.GetGuid(0); version = r.GetInt32(1); creator = r.GetGuid(2);
            scheduled = r.IsDBNull(3) ? null : r.GetGuid(3); document = r.GetString(4); count = r.GetInt32(5);
            endedAt = r.IsDBNull(6) ? null : r.GetFieldValue<DateTimeOffset>(6);
        }
        await using var roster = Command(c, tx, workspace, session, """
            SELECT a.membership_id,a.assignment_id FROM platform."StudioInteractiveSessionRecipients" a
            JOIN platform."InteractiveParticipants" p ON p.workspace_id=a.workspace_id AND p.session_id=a.session_id
               AND p.membership_id=a.membership_id AND p.student_id=a.student_id
            WHERE a.workspace_id=@w AND a.session_id=@s ORDER BY a.membership_id LIMIT 21
            """);
        var recipients = new List<StudioSessionRecipient>();
        await using var rr = await roster.ExecuteReaderAsync(ct);
        while (await rr.ReadAsync(ct)) recipients.Add(new(rr.GetGuid(0), rr.GetGuid(1), recipients.Count + 1));
        return count == recipients.Count && count is >= 1 and <= MaximumParticipants
            ? new(lesson, version, creator, scheduled, document, recipients.ToArray(), endedAt) : null;
    }

    // A close serializes with RequireWriter's shared binding lock. The
    // transaction takes the current teacher/class locks first; it never
    // acquires stream locks. Already committed events and assignments survive.
    internal static async Task<DateTimeOffset> End(NpgsqlConnection c, NpgsqlTransaction tx, Guid session,
        RestrictedTeacherClassWrite.Scope scope, TimeProvider clock, CancellationToken ct)
    {
        await RestrictedTeacherClassWrite.RequireAsync(c, tx, scope, clock, ct);
        DateTimeOffset? previous;
        await using (var q = Command(c, tx, scope.Workspace, session, """
            SELECT b.ended_at FROM platform."StudioInteractiveSessionBindings" b
            JOIN platform."InteractiveSessions" i ON i.workspace_id=b.workspace_id AND i.id=b.session_id
            WHERE b.workspace_id=@w AND b.session_id=@s
              AND i.material_id='studio:'||replace(b.studio_lesson_id::text,'-','') AND i.material_version=b.published_version
              AND i.mode IN ('shared','teacher-led')
              AND ((@kind='individual' AND i.individual_class_id=@class) OR (@kind='group' AND i.group_class_id=@class))
              AND (@owner OR b.creator_membership_id=@actor)
            FOR NO KEY UPDATE OF b
            """))
        {
            q.Parameters.AddWithValue("kind", scope.ClassKind);
            q.Parameters.AddWithValue("class", scope.ClassId);
            q.Parameters.AddWithValue("owner", scope.WorkspaceRole == "owner");
            q.Parameters.AddWithValue("actor", scope.Member);
            await using var r = await q.ExecuteReaderAsync(ct);
            if (!await r.ReadAsync(ct)) throw new HubException("ACCESS_DENIED");
            previous = r.IsDBNull(0) ? null : r.GetFieldValue<DateTimeOffset>(0);
        }
        // Repeat uses exactly the first committed timestamp, without touching
        // the closed row even when another authorized owner repeats it.
        if (previous.HasValue) return previous.Value;
        await using var end = Command(c, tx, scope.Workspace, session, """
            UPDATE platform."StudioInteractiveSessionBindings"
            SET ended_at=@now,ended_by_membership_id=@actor
            WHERE workspace_id=@w AND session_id=@s AND ended_at IS NULL RETURNING ended_at
            """);
        end.Parameters.AddWithValue("now", clock.GetUtcNow());
        end.Parameters.AddWithValue("actor", scope.Member);
        await using var reader = await end.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) throw new InvalidOperationException("Studio end receipt missing.");
        return reader.GetFieldValue<DateTimeOffset>(0);
    }

    // A scheduled annotation only belongs to a still-open exact lesson roster.
    // The caller already holds class/identity locks. Do not lock the binding
    // before the lesson: activation acquires class, lesson, then binding.
    internal static async Task RequireScheduledAnnotationWriter(NpgsqlConnection c, NpgsqlTransaction tx,
        Guid workspace, Guid session, Guid member, bool teacher, Guid? studentActor, CancellationToken ct)
    {
        Guid lesson;
        await using(var q=Command(c,tx,workspace,session,"""
            SELECT l."Id" FROM platform."StudioInteractiveSessionBindings" b
            JOIN platform."InteractiveSessions" i ON i.workspace_id=b.workspace_id AND i.id=b.session_id
            JOIN platform."Lessons" l ON l."WorkspaceId"=b.workspace_id AND l."Id"=b.scheduled_lesson_id
            WHERE b.workspace_id=@w AND b.session_id=@s AND l."CompletedAt" IS NULL
              AND ((i.individual_class_id=l."IndividualClassId" AND i.group_class_id IS NULL AND l."GroupClassId" IS NULL)
                OR (i.group_class_id=l."GroupClassId" AND i.individual_class_id IS NULL AND l."IndividualClassId" IS NULL))
            FOR SHARE OF l
            """))
        {
            if(await q.ExecuteScalarAsync(ct) is not Guid id)throw new HubException("ACCESS_DENIED");
            lesson=id;
        }
        if(teacher)return;
        if(studentActor is null || studentActor==Guid.Empty)throw new HubException("ACCESS_DENIED");
        await using var participant=Command(c,tx,workspace,session,"""
            SELECT 1 FROM platform."LessonParticipants" p
            JOIN platform."WorkspaceStudentMemberships" m ON m."WorkspaceId"=p."WorkspaceId" AND m."Id"=p."MembershipId"
              AND m."StudentId"=p."StudentId" AND m."ProgramId"=p."ProgramId"
            WHERE p."WorkspaceId"=@w AND p."LessonId"=@lesson AND p."MembershipId"=@member AND p."StudentId"=@actor
            FOR SHARE OF p
            """);
        participant.Parameters.AddWithValue("lesson",lesson);
        participant.Parameters.AddWithValue("member",member);
        participant.Parameters.AddWithValue("actor",studentActor.Value);
        if(await participant.ExecuteScalarAsync(ct) is null)throw new HubException("ACCESS_DENIED");
    }

    // Recheck the exact immutable binding and authorized entitlement inside the
    // existing journal transaction, after identity/class/roster write locks.
    internal static async Task RequireWriter(NpgsqlConnection c, NpgsqlTransaction tx, Guid workspace, Guid session,
        Guid actor, StudioSessionWriteScope scope, CancellationToken ct)
    {
        await using var q = Command(c, tx, workspace, session, """
            SELECT b.ended_at FROM platform."StudioInteractiveSessionBindings" b JOIN platform."InteractiveSessions" i
              ON i.workspace_id=b.workspace_id AND i.id=b.session_id
            WHERE b.workspace_id=@w AND b.session_id=@s AND b.studio_lesson_id=@lesson AND b.published_version=@version
              AND i.material_id=@material AND i.material_version=b.published_version
              AND ((@teacher AND (@owner OR b.creator_membership_id=@actor)) OR (NOT @teacher AND EXISTS
                 (SELECT 1 FROM platform."StudioInteractiveSessionRecipients" r
                    WHERE r.workspace_id=b.workspace_id AND r.session_id=b.session_id AND r.membership_id=@actor)))
            FOR SHARE OF b,i
            """);
        q.Parameters.AddWithValue("lesson", scope.StudioLessonId);
        q.Parameters.AddWithValue("version", scope.Version);
        q.Parameters.AddWithValue("material", MaterialId(scope.StudioLessonId));
        q.Parameters.AddWithValue("teacher", scope.Teacher);
        q.Parameters.AddWithValue("owner", scope.Owner);
        q.Parameters.AddWithValue("actor", actor);
        await using var reader = await q.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) throw new HubException("ACCESS_DENIED");
        if (!reader.IsDBNull(0)) throw new HubException("ROOM_ENDED");
    }

    internal static async Task<StudioSessionSummary[]> List(NpgsqlConnection c, Guid w, string role, Guid member,
        bool owner, Guid[] individual, Guid[] groups, CancellationToken ct)
    {
        await using var q = new NpgsqlCommand("""
            SELECT i.id,b.studio_lesson_id,b.published_version,i.mode,i.individual_class_id,i.group_class_id,
               b.scheduled_lesson_id,v.document->>'title',
               (SELECT count(*)::int FROM platform."StudioInteractiveSessionRecipients" p WHERE p.workspace_id=b.workspace_id AND p.session_id=b.session_id),
               b.ended_at
            FROM platform."StudioInteractiveSessionBindings" b JOIN platform."InteractiveSessions" i
              ON i.workspace_id=b.workspace_id AND i.id=b.session_id
            JOIN platform."StudioLessonVersions" v
              ON v.workspace_id=b.workspace_id AND v.lesson_id=b.studio_lesson_id AND v.version=b.published_version
            WHERE b.workspace_id=@w AND (i.individual_class_id=ANY(@individual) OR i.group_class_id=ANY(@groups))
              AND (@teacher OR b.ended_at IS NULL)
              AND i.material_id='studio:'||replace(b.studio_lesson_id::text,'-','') AND i.material_version=b.published_version
              AND ((@teacher AND (@owner OR b.creator_membership_id=@member)) OR (NOT @teacher AND EXISTS
                 (SELECT 1 FROM platform."StudioInteractiveSessionRecipients" p WHERE p.workspace_id=b.workspace_id
                    AND p.session_id=b.session_id AND p.membership_id=@member)))
            ORDER BY (b.ended_at IS NOT NULL),i.created_at DESC,i.id DESC LIMIT 100
            """, c);
        q.Parameters.AddWithValue("w", w);
        q.Parameters.AddWithValue("member", member);
        q.Parameters.AddWithValue("teacher", role == "teacher");
        q.Parameters.AddWithValue("owner", owner);
        q.Parameters.AddWithValue("individual", individual);
        q.Parameters.AddWithValue("groups", groups);
        var result = new List<StudioSessionSummary>();
        await using var r = await q.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct)) result.Add(new(r.GetGuid(0), r.GetGuid(1), r.GetInt32(2), r.GetString(3),
            r.IsDBNull(4) ? "group" : "individual", r.GetGuid(r.IsDBNull(4) ? 5 : 4), r.IsDBNull(6) ? null : r.GetGuid(6),
            r.GetString(7), r.GetInt32(8), r.IsDBNull(9) ? null : r.GetFieldValue<DateTimeOffset>(9)));
        return result.ToArray();
    }
}
