using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Subscriptions;

// Package exhaustion is not a payment or invoice. Imported snapshots do not
// establish the semantics of a nonzero baseline. Compute only when the package
// start is known and the baseline is absent/zero; surface other rows as unknown.
// One confirmed attendance (Present) consumes one lesson, irrespective of
// duration. Imported lessons can have null CompletedAt; historical Present is
// still authoritative, as in the existing finance attendance projection.
internal static class SubscriptionDashboard
{
    internal sealed record Item(Guid MembershipId, string Name, int Remaining, Guid? ClassId, string? ClassKind);
    internal sealed record Summary(long Total, long Unknown, Item[] Items);
    private sealed record Row(long Total, long Unknown, Guid? MembershipId, string? Name, int? Remaining,
        Guid? ClassId, string? ClassKind);

    internal static async Task<Summary> ReadAsync(PlatformDbContext db, ClaimsPrincipal principal,
        Guid workspace, DateTimeOffset now, CancellationToken ct, Guid? onlyMembership = null)
    {
        // The composite membership/lesson joins prohibit cross-workspace and
        // cross-program counts. Limit counted rows to the package size: after
        // exhaustion an additional attended lesson cannot affect this summary.
        // Aggregate and top-three in one statement, including an empty queue.
        var rows = await db.Database.SqlQuery<Row>($"""
            WITH balances AS MATERIALIZED (
                SELECT s."MembershipId", s."StudentId", st."DisplayName" AS "Name",
                    CASE WHEN s."ResetAt" IS NOT NULL AND s."ResetAt" <= {now}
                              AND COALESCE(s."BaseLessonCount", 0) = 0
                        THEN s."PackageSize" - (
                            SELECT COUNT(*)::integer FROM (
                                SELECT DISTINCT p."LessonId"
                                FROM platform."LessonParticipants" p
                                JOIN platform."Lessons" l ON l."WorkspaceId" = p."WorkspaceId" AND l."Id" = p."LessonId"
                                WHERE p."WorkspaceId" = s."WorkspaceId" AND p."MembershipId" = s."MembershipId"
                                    AND p."StudentId" = s."StudentId" AND p."ProgramId" = s."ProgramId"
                                    AND p."AttendanceStatus" = 'Present'
                                    AND l."LessonAt" >= s."ResetAt" AND l."LessonAt" <= {now}
                                LIMIT s."PackageSize"
                            ) attended
                        ) ELSE NULL END AS "Remaining"
                FROM platform."SubscriptionSnapshots" s
                JOIN platform."WorkspaceStudentMemberships" m ON m."WorkspaceId" = s."WorkspaceId"
                    AND m."Id" = s."MembershipId" AND m."StudentId" = s."StudentId" AND m."ProgramId" = s."ProgramId"
                JOIN platform."Students" st ON st."Id" = m."StudentId" AND st."IsActive"
                JOIN platform."Programs" pr ON pr."Id" = m."ProgramId" AND pr."WorkspaceId" = m."WorkspaceId" AND pr."IsActive"
                WHERE s."WorkspaceId" = {workspace} AND m."IsActive"
                    AND ({onlyMembership.HasValue} = false OR s."MembershipId" = {onlyMembership})
            ), totals AS (
                SELECT COUNT(*) FILTER (WHERE "Remaining" <= 1) AS "Total",
                    COUNT(*) FILTER (WHERE "Remaining" IS NULL) AS "Unknown" FROM balances
            ), pending AS (
                SELECT "MembershipId", "StudentId", "Name", "Remaining" FROM balances
                WHERE "Remaining" <= 1 ORDER BY "Remaining", "Name", "MembershipId" LIMIT 3
            )
            SELECT totals."Total", totals."Unknown", p."MembershipId", p."Name", p."Remaining",
                link."ClassId", link."ClassKind"
            FROM totals LEFT JOIN pending p ON true
            LEFT JOIN LATERAL (
                SELECT CASE WHEN COUNT(*) = 1 THEN (array_agg(c."ClassId"))[1] END AS "ClassId",
                    CASE WHEN COUNT(*) = 1 THEN (array_agg(c."ClassKind"))[1] END AS "ClassKind"
                FROM (
                    SELECT c."Id" AS "ClassId", 'individual'::text AS "ClassKind"
                    FROM platform."TeacherClasses" c
                    WHERE c."WorkspaceId" = {workspace} AND c."StudentMembershipId" = p."MembershipId"
                        AND c."StudentId" = p."StudentId" AND NOT c."IsArchived"
                    UNION ALL
                    SELECT g."Id", 'group'::text
                    FROM platform."TeacherGroupEnrollments" e
                    JOIN platform."TeacherGroupClasses" g ON g."WorkspaceId" = e."WorkspaceId" AND g."Id" = e."GroupClassId"
                    WHERE e."WorkspaceId" = {workspace} AND e."MembershipId" = p."MembershipId"
                        AND e."StudentId" = p."StudentId" AND e."IsApproved" AND NOT g."IsArchived"
                ) c
            ) link ON true
            ORDER BY p."Remaining", p."Name", p."MembershipId"
            """).ToListAsync(ct);

        // Finance permission does not imply educational class access. For the
        // limited teacher scope, verify the (at most three) singular link targets
        // using the same assigned-class policy as the existing class route.
        var restricted = principal.FindFirstValue("workspace_role") == "teacher" &&
            await db.IsRestrictedTeacherAsync(principal, ct);
        var items = new List<Item>(3);
        foreach (var row in rows.Where(r => r.MembershipId.HasValue))
        {
            var classId = row.ClassId;
            var classKind = row.ClassKind;
            if (restricted && classId.HasValue && classKind is not null &&
                !await ClassResourceAccess.CanAccessAssignedAsync(principal, "teacher", classKind, classId.Value, db, ct))
            {
                classId = null;
                classKind = null;
            }
            items.Add(new(row.MembershipId!.Value, row.Name!, row.Remaining!.Value, classId, classKind));
        }
        return new(rows[0].Total, rows[0].Unknown, items.ToArray());
    }
}
