using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;

namespace TestingHosting.Platform.IdentityAccess;

// A quick link is an explicit teacher grant. A previously printed invitation code
// has no row here and cannot be exchanged for a student account.
internal sealed class StudentInvitations(PlatformDbContext db, TimeProvider clock,
    TeacherClassInvitationService individual, TeacherGroupService groups, IAuthorizationService authorization)
{
    internal sealed record Invite(Guid WorkspaceId, Guid ClassId, string Kind, string Title,
        DateTimeOffset ExpiresAt, string? TeacherDisplayName, bool AutoApprove, bool CanRegister,
        StudentSessionIdentity? Pupil = null, Guid? ProgramId = null, bool Full = false, Guid? EnrollmentId = null);

    private sealed record Link(Guid WorkspaceId, Guid? IndividualId, Guid? GroupId, Guid? ProgramId, Guid? EnrollmentId,
        DateTimeOffset? ExpiresAt, string? TeacherDisplayName);

    internal Task<IResult> IssueAsync(ClaimsPrincipal principal, Guid id, bool group,
        TeacherInvitationRequest request, CancellationToken ct) =>
        TeacherOperationalMutations.Run(principal, db, authorization,
            () => IssueCoreAsync(principal,id,group,request,ct), ct);

    // Reuse the exact quick-link writer from an already durable bot inbox
    // transaction. HTTP policy for this route remains unchanged. This route
    // is not covered for restricted teachers; never bypass that restriction.
    // A savepoint preserves HTTP rollback semantics if the class rotation was
    // followed by failed program selection or a concurrency conflict.
    internal async Task<IResult> IssueFromTelegramAsync(ClaimsPrincipal principal, Guid id, bool group,
        TeacherInvitationRequest request, CancellationToken ct)
    {
        if (!request.QuickLink || request.MembershipId.HasValue ||
            await db.IsRestrictedTeacherAsync(principal,ct)) return Results.Forbid();
        var tx=db.Database.CurrentTransaction ?? throw new InvalidOperationException("Telegram invite requires inbox transaction.");
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        if (!await HttpWriteAuthorization.TeacherAsync(principal,db,authorization,ct,clock)) return Results.Forbid();
        const string savepoint="telegram_invite";
        await tx.CreateSavepointAsync(savepoint,ct);
        var result=await IssueCoreAsync(principal,id,group,request,ct);
        if (result is not IStatusCodeHttpResult {StatusCode:>=200 and <300})
        {
            await tx.RollbackToSavepointAsync(savepoint,ct);
            db.ChangeTracker.Clear();
        }
        await tx.ReleaseSavepointAsync(savepoint,ct);
        return result;
    }

    private async Task<IResult> IssueCoreAsync(ClaimsPrincipal principal,Guid id,bool group,
        TeacherInvitationRequest request,CancellationToken ct)
    {
        var workspace = Guid.Parse(principal.FindFirstValue("workspace_id")!);
        var issuer = Guid.Parse(principal.FindFirstValue("membership_id")!);
        if (request.ExpectedRevision < 1) return Results.BadRequest();
        ClassInviteIssueResponse issued;
        Guid? programId = null;
        if (group)
        {
            var result = await groups.InviteAsync(workspace, id, new(request.ExpectedRevision), false, ct);
            if (result.Status == TeacherGroupStatus.NotFound) return Results.NotFound();
            if (result.Response is not ClassInviteIssueResponse ok) return Conflict("changed");
            programId = await GroupProgramAsync(workspace, id, request.ProgramId, ct);
            // Failed selection rolls back the rotation and class revision.
            if (programId is null) return Conflict("program_required");
            issued = ok;
        }
        else
        {
            var target = await db.TeacherClasses.AsNoTracking().Where(x => x.WorkspaceId == workspace && x.Id == id)
                .Select(x => new { x.StudentMembershipId }).SingleOrDefaultAsync(ct);
            if (target is null) return Results.NotFound();
            if (target.StudentMembershipId is null)
            {
                programId = await ActiveProgramAsync(workspace, request.ProgramId, ct);
                if (programId is null) return Conflict("program_required");
            }
            else if (request.ProgramId.HasValue) return Results.BadRequest();
            var result = await individual.IssueAsync(workspace, id, request.ExpectedRevision, ct, allowUnclaimed: programId.HasValue);
            if (result.Status == ClassInviteStatus.NotFound) return Results.NotFound();
            if (result.Response is not ClassInviteIssueResponse ok) return Conflict("changed");
            issued = ok;
        }

        // The class update above locks and rotates the single current grant.
        // Retain at most one digest per class and no copies of the secret.
        var hash = SHA256.HashData(Convert.FromHexString(issued.Code));
        Guid? individualId = group ? null : id;
        Guid? groupId = group ? id : null;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            DELETE FROM platform."StudentInvitationLinks"
            WHERE "WorkspaceId"={workspace} AND ("IndividualId"={individualId} OR "GroupId"={groupId});
            INSERT INTO platform."StudentInvitationLinks"
              ("CodeHash","WorkspaceId","IssuerId","IndividualId","GroupId","ProgramId")
              VALUES ({hash},{workspace},{issuer},{individualId},{groupId},{programId});
            """, ct);
        return Results.Ok(issued);
    }

    // Existing group pupils use a distinct, one-time grant. It cannot
    // change enrollment, take a place, or invalidate another pupil's link.
    internal Task<IResult> MemberAsync(ClaimsPrincipal principal, Guid groupId,
        TeacherInvitationRequest request, bool revoke, CancellationToken ct) =>
        TeacherOperationalMutations.Run(principal, db, authorization, async () =>
        {
            if (!request.QuickLink || request.MembershipId is not Guid member || request.ProgramId.HasValue ||
                request.ExpectedRevision < 1) return Results.BadRequest();
            var workspace = Guid.Parse(principal.FindFirstValue("workspace_id")!);
            var issuer = Guid.Parse(principal.FindFirstValue("membership_id")!);
            var row = await db.Database.SqlQuery<Enrollment>($"""
                SELECT e."Id", e."MembershipId", e."IsApproved", g."Id" AS "GroupId", g."Revision"
                FROM platform."TeacherGroupEnrollments" e JOIN platform."TeacherGroupClasses" g
                  ON g."WorkspaceId"=e."WorkspaceId" AND g."Id"=e."GroupClassId" AND NOT g."IsArchived"
                WHERE e."WorkspaceId"={workspace} AND e."GroupClassId"={groupId} AND e."MembershipId"={member}
                FOR SHARE OF g,e
                """).SingleOrDefaultAsync(ct);
            if (row is null) return Results.NotFound();
            if (row.Revision != request.ExpectedRevision) return Conflict("changed");
            if (revoke)
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    DELETE FROM platform."StudentInvitationLinks" WHERE "WorkspaceId"={workspace} AND "EnrollmentId"={row.Id}
                    """, ct);
                return Results.Ok(new { status = "revoked", row.Revision });
            }
            if (await StudentAccounts.ActiveAsync(db, workspace, member, ct) is null) return Results.NotFound();
            var code = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            var hash = SHA256.HashData(Convert.FromHexString(code));
            var until = clock.GetUtcNow().AddDays(7);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."StudentInvitationLinks"
                  ("CodeHash","WorkspaceId","IssuerId","EnrollmentId","ExpiresAt")
                  VALUES ({hash},{workspace},{issuer},{row.Id},{until})
                ON CONFLICT ("EnrollmentId") DO UPDATE SET "CodeHash"=EXCLUDED."CodeHash",
                    "ExpiresAt"=EXCLUDED."ExpiresAt","IssuerId"=EXCLUDED."IssuerId"
                """, ct);
            return Results.Ok(new ClassInviteIssueResponse(code, until, row.Revision));
        }, ct);

    private sealed record Enrollment(Guid Id, Guid MembershipId, bool IsApproved, Guid GroupId, int Revision);

    private Task<bool> NoLoginAsync(Guid member, CancellationToken ct) =>
        db.Database.SqlQuery<bool>($"""
            SELECT NOT EXISTS (SELECT 1 FROM platform."StudentLogins" WHERE "MembershipId"={member}) AS "Value"
            """).SingleAsync(ct);

    // Bind new group pupils to the teacher's program at issue time. Do not
    // silently choose the first subject in a workspace with several programs.
    private async Task<Guid?> GroupProgramAsync(Guid workspace, Guid id, Guid? requested, CancellationToken ct)
    {
        var active = db.Programs.AsNoTracking().Where(p => p.WorkspaceId == workspace && p.IsActive);
        if (requested is Guid selected)
            return await active.AnyAsync(p => p.Id == selected, ct) ? selected : null;
        var enrolled = await db.TeacherGroupEnrollments.AsNoTracking()
            .Where(e => e.WorkspaceId == workspace && e.GroupClassId == id && e.IsApproved &&
                e.Membership.IsActive && e.Membership.Student.IsActive && e.Membership.Program.IsActive)
            .Select(e => e.Membership.ProgramId).Distinct().Take(2).ToListAsync(ct);
        if (enrolled.Count == 1) return enrolled[0];
        return await ActiveProgramAsync(workspace, null, ct);
    }

    private async Task<Guid?> ActiveProgramAsync(Guid workspace, Guid? requested, CancellationToken ct)
    {
        var active = db.Programs.AsNoTracking().Where(p => p.WorkspaceId == workspace && p.IsActive);
        if (requested is Guid selected)
            return await active.AnyAsync(p => p.Id == selected, ct) ? selected : null;
        var programs = await active.OrderByDescending(p => p.Code == "GENERAL").ThenBy(p => p.Id)
            .Select(p => new { p.Id, p.Code }).Take(2).ToListAsync(ct);
        return programs.Count == 1 || programs.FirstOrDefault()?.Code == "GENERAL" ? programs[0].Id : null;
    }

    internal static IResult Conflict(string reason) => Results.Problem(statusCode: 409,
        title: "Приглашение не удалось принять.", extensions: new Dictionary<string, object?> { ["reason"] = reason });

    // Public preview never consumes an invitation, creates a session, or reveals
    // individual class titles, learner names, internal IDs, slugs or contacts.
    internal async Task<Invite?> ResolveAsync(string? code, CancellationToken ct)
    {
        if (code is not { Length: 64 } || !code.All(Uri.IsHexDigit)) return null;
        var hash = SHA256.HashData(Convert.FromHexString(code));
        var link = await db.Database.SqlQuery<Link>($"""
            SELECT l."WorkspaceId",l."IndividualId",l."GroupId",l."ProgramId",
                   l."EnrollmentId",l."ExpiresAt",p."DisplayName" AS "TeacherDisplayName"
            FROM platform."StudentInvitationLinks" l
            JOIN platform."Workspaces" w ON w."Id"=l."WorkspaceId" AND w."IsActive"
            JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=w."Id" AND m."Id"=l."IssuerId" AND m."IsActive"
            JOIN platform."TeacherUsers" t ON t."Id"=m."TeacherUserId" AND t."IsActive"
            LEFT JOIN platform."TeacherProfiles" p ON p."TeacherUserId"=t."Id"
            LEFT JOIN platform."WorkspaceAccessModes" a ON a.workspace_id=w."Id"
            WHERE l."CodeHash"={hash} AND (m."Role"='owner' OR (m."Role"='teacher' AND COALESCE(a.mode,'legacy')='legacy'))
            FOR SHARE OF w,m,t
            """).SingleOrDefaultAsync(ct);
        if (link is null) return null;

        var workspace = link.WorkspaceId;
        if (link.EnrollmentId is Guid enrollment)
        {
            if (link.ExpiresAt is not DateTimeOffset until || until <= clock.GetUtcNow()) return null;
            var row = await db.Database.SqlQuery<Enrollment>($"""
                SELECT e."Id", e."MembershipId", e."IsApproved", g."Id" AS "GroupId", g."Revision"
                FROM platform."TeacherGroupEnrollments" e JOIN platform."TeacherGroupClasses" g
                  ON g."WorkspaceId"=e."WorkspaceId" AND g."Id"=e."GroupClassId" AND NOT g."IsArchived"
                WHERE e."WorkspaceId"={workspace} AND e."Id"={enrollment} FOR SHARE OF g,e
                """).SingleOrDefaultAsync(ct);
            if (row is null) return null;
            var pupil = await StudentAccounts.ActiveAsync(db, workspace, row.MembershipId, ct);
            if (pupil is null) return null;
            return new(workspace, row.GroupId, "group", "Групповой класс", until,
                link.TeacherDisplayName, row.IsApproved, await NoLoginAsync(row.MembershipId, ct),
                Pupil: pupil, EnrollmentId: enrollment);
        }
        if (link.IndividualId is Guid id)
        {
            // Registration and authenticated acceptance hold this row until the pupil,
            // account, one-time claim and session commit atomically. Preview does not lock.
            var individualQuery = db.Database.CurrentTransaction is null
                ? db.TeacherClasses.AsNoTracking()
                : db.TeacherClasses.FromSql($"""
                    SELECT * FROM platform."TeacherClasses"
                    WHERE "WorkspaceId"={workspace} AND "Id"={id} FOR UPDATE
                    """).AsNoTracking();
            var item = await individualQuery.SingleOrDefaultAsync(x =>
                x.WorkspaceId == workspace && x.Id == id && x.InvitationCodeHash == hash &&
                !x.IsArchived && x.InvitationStatus == "pending" && x.InvitationExpiresAt > clock.GetUtcNow(), ct);
            if (item is null) return null;
            if (item.StudentMembershipId is not Guid member)
            {
                if (link.ProgramId is not Guid individualProgram || await ActiveProgramAsync(workspace, individualProgram, ct) is null)
                    return null;
                return new(workspace, id, "individual", "Индивидуальный класс", item.InvitationExpiresAt!.Value,
                    link.TeacherDisplayName, true, true, ProgramId: individualProgram);
            }
            var pupil = await StudentAccounts.ActiveAsync(db, workspace, member, ct);
            if (pupil is null || item.StudentId != pupil.StudentId) return null;
            // An explicit one-time link from this teacher can migrate the
            // prelinked pupil without losing imported history or active sessions.
            // A second link must never replace an established login.
            var canRegister = await NoLoginAsync(pupil.MembershipId, ct);
            return new(workspace, id, "individual", "Индивидуальный класс", item.InvitationExpiresAt!.Value,
                link.TeacherDisplayName, true, canRegister, Pupil: pupil);
        }

        // Lock group writes before counting pending and approved places. Preview
        // is not a reservation: the authoritative capacity check is in JoinAsync.
        var query = db.Database.CurrentTransaction is null
            ? db.TeacherGroupClasses.AsNoTracking()
            : db.TeacherGroupClasses.FromSql($"""
                SELECT * FROM platform."TeacherGroupClasses"
                WHERE "Id"={link.GroupId} AND "WorkspaceId"={workspace} FOR UPDATE
                """).AsNoTracking();
        var group = await query.Where(x => x.WorkspaceId == workspace && x.Id == link.GroupId &&
                x.InvitationCodeHash == hash && !x.IsArchived && x.InvitationStatus == "pending" &&
                x.InvitationExpiresAt > clock.GetUtcNow())
            .Select(x => new { x.Id, x.Title, x.InvitationExpiresAt, x.AutoApproveInvites, x.Capacity,
                Count = x.Members.Count }).SingleOrDefaultAsync(ct);
        if (group is null) return null;
        if (link.ProgramId is not Guid program || !await db.Programs.AsNoTracking().AnyAsync(p =>
            p.WorkspaceId == workspace && p.Id == program && p.IsActive, ct)) return null;
        var full = group.Count >= group.Capacity;
        return new(workspace, group.Id, "group", group.Title, group.InvitationExpiresAt!.Value,
            link.TeacherDisplayName, group.AutoApproveInvites, !full, ProgramId: program, Full: full);
    }

    // Reuse the normal enrollment services and their revision checks, including
    // one-time individual use, capacity, pending approval, and idempotent rejoin.
    internal async Task<string?> JoinAsync(Invite invite, StudentSessionIdentity pupil, string code, CancellationToken ct)
    {
        if (invite.WorkspaceId != pupil.WorkspaceId) return null;
        if (invite.Pupil is not null)
        {
            if (invite.Pupil.MembershipId != pupil.MembershipId) return null;
            if (invite.EnrollmentId is Guid enrollment)
            {
                var hash = SHA256.HashData(Convert.FromHexString(code));
                var used = await db.Database.ExecuteSqlInterpolatedAsync($"""
                    DELETE FROM platform."StudentInvitationLinks"
                    WHERE "CodeHash"={hash} AND "WorkspaceId"={pupil.WorkspaceId}
                      AND "EnrollmentId"={enrollment} AND "ExpiresAt">{clock.GetUtcNow()}
                    """, ct);
                return used == 1 ? invite.AutoApprove ? "approved" : "pending" : null;
            }
            var result = await individual.AcceptAsync(pupil.WorkspaceId, pupil.MembershipId, pupil.StudentId, code, ct);
            return result.Status == ClassInviteStatus.Updated ? "accepted" : null;
        }
        if (invite.Kind == "individual")
        {
            if (db.Database.CurrentTransaction is null || invite.ProgramId is not Guid program ||
                !await db.WorkspaceStudentMemberships.AsNoTracking().AnyAsync(m => m.WorkspaceId == pupil.WorkspaceId &&
                    m.Id == pupil.MembershipId && m.StudentId == pupil.StudentId && m.ProgramId == program &&
                    m.IsActive && m.Student.IsActive && m.Program.IsActive, ct)) return null;
            var hash = SHA256.HashData(Convert.FromHexString(code));
            var now = clock.GetUtcNow();
            var updated = await db.TeacherClasses.Where(x => x.WorkspaceId == invite.WorkspaceId && x.Id == invite.ClassId &&
                x.StudentMembershipId == null && x.StudentId == null && !x.IsArchived && x.InvitationStatus == "pending" &&
                x.InvitationExpiresAt > now && x.InvitationCodeHash == hash).ExecuteUpdateAsync(setters => setters
                    .SetProperty(x => x.StudentMembershipId, pupil.MembershipId).SetProperty(x => x.StudentId, pupil.StudentId)
                    .SetProperty(x => x.InvitationCodeHash, (byte[]?)null).SetProperty(x => x.InvitationStatus, "accepted")
                    .SetProperty(x => x.InvitationAcceptedAt, now).SetProperty(x => x.Revision, x => x.Revision + 1), ct);
            if (updated != 1) return null;
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                DELETE FROM platform."StudentInvitationLinks" WHERE "CodeHash"={hash} AND "WorkspaceId"={invite.WorkspaceId}
                    AND "IndividualId"={invite.ClassId}
                """, ct);
            return "accepted";
        }
        var joined = await groups.JoinAsync(pupil.WorkspaceId, pupil.MembershipId, pupil.StudentId, code, ct);
        if (joined.Status is not (TeacherGroupStatus.Updated or TeacherGroupStatus.Unchanged)) return null;
        return await db.TeacherGroupEnrollments.AsNoTracking().Where(e => e.WorkspaceId == invite.WorkspaceId &&
                e.GroupClassId == invite.ClassId && e.MembershipId == pupil.MembershipId)
            .Select(e => e.IsApproved ? "approved" : "pending").SingleOrDefaultAsync(ct);
    }
}
