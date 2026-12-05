using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

public sealed record ActivationClassGrant(Guid TeacherMembershipId,string? ClassKind,Guid ClassId);
public sealed record ActivationFinanceGrant(Guid TeacherMembershipId,string? Permission);
public sealed record WorkspaceActivationRequest(Guid WorkspaceId,Guid OwnerMembershipId,string? OwnerPassword,
    long ExpectedRevision,string? Confirmation,Guid[]? Teachers,ActivationClassGrant[]? Classes,
    ActivationFinanceGrant[]? Finance,Guid[]? SharedMaterials);
public sealed record WorkspaceActivationResult(string Status,bool DatabaseClosed=false);

// Intentionally offline only; never mapped to an HTTP endpoint. The operator
// must stop and verify ALL API/worker/importer processes before attempting it,
// including older binaries. Keep admission sealed after commit until a fresh
// compatible deployment is ready. No termination of existing DB clients.
public static class WorkspaceOfflineActivation
{
    private static bool Valid(WorkspaceActivationRequest x) =>
        x.WorkspaceId!=Guid.Empty && x.OwnerMembershipId!=Guid.Empty &&
        x.OwnerPassword is {Length:>0 and <=1024} &&
        x.ExpectedRevision is >=0 and <long.MaxValue &&
        x.Confirmation=="ACTIVATE-RESTRICTED-OFFLINE" &&
        x.Teachers is {Length:<=2000} && x.Classes is {Length:<=10000} &&
        x.Finance is {Length:<=4000} && x.SharedMaterials is {Length:<=10000} &&
        x.Teachers.All(i=>i!=Guid.Empty) && x.Teachers.Distinct().Count()==x.Teachers.Length &&
        x.SharedMaterials.All(i=>i!=Guid.Empty) && x.SharedMaterials.Distinct().Count()==x.SharedMaterials.Length &&
        x.Classes.All(g=>g is not null && g.ClassKind is ("individual" or "group") &&
            g.ClassId!=Guid.Empty && x.Teachers.Contains(g.TeacherMembershipId)) &&
        x.Classes.Distinct().Count()==x.Classes.Length &&
        x.Finance.All(g=>g is not null && g.Permission is ("finance.read" or "finance.write") &&
            x.Teachers.Contains(g.TeacherMembershipId)) && x.Finance.Distinct().Count()==x.Finance.Length;

    public static async Task<WorkspaceActivationResult> ActivateAsync(string connectionString,
        WorkspaceActivationRequest request,CancellationToken ct=default)
    {
        if(!Valid(request))return new("invalid_manifest");
        var tag="tas-offline-activation-"+Guid.NewGuid().ToString("N");
        var targetBuilder=new NpgsqlConnectionStringBuilder(connectionString){Pooling=false,KeepAlive=5,ApplicationName=tag};
        // Reject ambiguous multi-host/control routing. Also verify the actual
        // target PID and unique tag in the control database before any DDL.
        if(targetBuilder.Host?.Contains(',')==true)return new("invalid_database");
        if(targetBuilder.Database is null or "" or "postgres" or "template0" or "template1")
            return new("invalid_database");
        var name=targetBuilder.Database;
        var controlBuilder=new NpgsqlConnectionStringBuilder(targetBuilder.ConnectionString){Database="postgres"};
        await using var target=new NpgsqlConnection(targetBuilder.ConnectionString);
        await target.OpenAsync(ct);
        await using(var lockCommand=new NpgsqlCommand("SELECT pg_try_advisory_lock(@key)",target))
        {
            lockCommand.Parameters.AddWithValue("key",WorkspaceMaintenanceAdmission.Key);
            if(await lockCommand.ExecuteScalarAsync(ct) is not true)return new("busy");
        }
        await using var control=new NpgsqlConnection(controlBuilder.ConnectionString);
        await control.OpenAsync(ct);
        // A second connection is mandatory: PostgreSQL cannot disallow
        // connections to the database of the issuing ALTER DATABASE session.
        var pid=target.ProcessID;
        await using(var verify=new NpgsqlCommand("""
            SELECT EXISTS (SELECT 1 FROM pg_stat_activity
                WHERE datname=@name AND pid=@pid AND application_name=@tag)
            """,control))
        {
            verify.Parameters.AddWithValue("name",name);
            verify.Parameters.AddWithValue("pid",pid);
            verify.Parameters.AddWithValue("tag",tag);
            if(await verify.ExecuteScalarAsync(ct) is not true)return new("control_mismatch");
        }
        async Task<bool> Quiescent(bool requireClosed)
        {
            await using var q=new NpgsqlCommand("""
                SELECT NOT EXISTS (SELECT 1 FROM pg_stat_activity
                    WHERE datname=@name AND pid<>@pid AND backend_type IS DISTINCT FROM 'autovacuum worker')
                   AND NOT EXISTS (SELECT 1 FROM pg_prepared_xacts WHERE database=@name)
                   AND EXISTS (SELECT 1 FROM pg_database WHERE datname=@name AND datallowconn<>@requireClosed)
                """,control);
            q.Parameters.AddWithValue("name",name);q.Parameters.AddWithValue("pid",pid);
            q.Parameters.AddWithValue("requireClosed",requireClosed);
            return await q.ExecuteScalarAsync(ct) is true;
        }
        async Task Gate(bool allow,CancellationToken token)
        {
            using var quoting=new NpgsqlCommandBuilder();
            await using var q=new NpgsqlCommand("ALTER DATABASE "+quoting.QuoteIdentifier(name)+
                " ALLOW_CONNECTIONS "+(allow?"true":"false"),control);
            await q.ExecuteNonQueryAsync(token);
        }
        // Never close admission while an active or idle external backend exists.
        if(!await Quiescent(requireClosed:false))return new("busy");
        var sealedGate=false;var commitAttempted=false;
        try
        {
            await Gate(false,ct);sealedGate=true;
            await using(var gateCheck=new NpgsqlCommand("SELECT NOT datallowconn FROM pg_database WHERE datname=@name",control))
            {
                gateCheck.Parameters.AddWithValue("name",name);
                if(await gateCheck.ExecuteScalarAsync(ct) is not true)
                    throw new InvalidOperationException("Database admission was not sealed.");
            }
            if(!await Quiescent(requireClosed:true))return new("busy");
            await using var db=new PlatformDbContext(new DbContextOptionsBuilder<PlatformDbContext>()
                .UseNpgsql(target).Options);
            await using var tx=await db.Database.BeginTransactionAsync(ct);
            var workspace=request.WorkspaceId;var actor=request.OwnerMembershipId;
            var owner=await db.WorkspaceMemberships.AsNoTracking().Include(x=>x.TeacherUser)
                .SingleOrDefaultAsync(x=>x.WorkspaceId==workspace&&x.Id==actor&&x.Role=="owner"&&
                    x.IsActive&&x.Workspace.IsActive&&x.TeacherUser.IsActive,ct);
            if(owner?.TeacherUser.PasswordHash is not {Length:>0} hash ||
                new PasswordHasher<TeacherUser>().VerifyHashedPassword(owner.TeacherUser,hash,request.OwnerPassword!)
                    ==PasswordVerificationResult.Failed)
                return new("owner_denied");
            var mode=await WorkspaceAccessModeReader.ReadAsync(db,workspace,ct);
            if(mode.Mode!=WorkspaceAccessMode.Legacy||mode.Revision!=request.ExpectedRevision)
                return new("mode_conflict");
            var members=await db.WorkspaceMemberships.AsNoTracking().Where(x=>x.WorkspaceId==workspace&&
                x.Role=="teacher"&&x.IsActive&&x.TeacherUser.IsActive).Select(x=>x.Id).ToArrayAsync(ct);
            if(!members.ToHashSet().SetEquals(request.Teachers!))return new("roster_changed");

            var classes=request.Classes!;var finance=request.Finance!;var materials=request.SharedMaterials!;
            var individual=classes.Where(x=>x.ClassKind=="individual").Select(x=>x.ClassId).Distinct().ToArray();
            var groups=classes.Where(x=>x.ClassKind=="group").Select(x=>x.ClassId).Distinct().ToArray();
            if(await db.TeacherClasses.CountAsync(x=>x.WorkspaceId==workspace&&!x.IsArchived&&individual.Contains(x.Id),ct)!=individual.Length||
               await db.TeacherGroupClasses.CountAsync(x=>x.WorkspaceId==workspace&&!x.IsArchived&&groups.Contains(x.Id),ct)!=groups.Length||
               await db.TeacherMaterials.CountAsync(x=>x.WorkspaceId==workspace&&x.DeletedAt==null&&
                    (x.FileAssetId==null||x.FileAsset!.DeletedAt==null)&&materials.Contains(x.Id),ct)!=materials.Length)
                return new("invalid_resource");

            // Existing shadow grants must be explicitly present in the
            // confirmed manifest. Never silently revoke or retain extras.
            var priorClasses=(await db.Database.SqlQuery<ActivationClassGrant>($"""
                SELECT teacher_membership_id AS "TeacherMembershipId",
                    CASE WHEN individual_class_id IS NOT NULL THEN 'individual' ELSE 'group' END AS "ClassKind",
                    COALESCE(individual_class_id,group_class_id) AS "ClassId"
                FROM platform."TeacherClassAssignments" WHERE workspace_id={workspace} AND revoked_at IS NULL
                """).ToListAsync(ct)).ToHashSet();
            var priorFinance=(await db.Database.SqlQuery<ActivationFinanceGrant>($"""
                SELECT teacher_membership_id AS "TeacherMembershipId",permission AS "Permission"
                FROM platform."TeacherFinanceGrants" WHERE workspace_id={workspace} AND revoked_at IS NULL
                """).ToListAsync(ct)).ToHashSet();
            var priorMaterials=(await db.Database.SqlQuery<Guid>($"""
                SELECT material_id AS "Value" FROM platform."TeacherMaterialShares"
                WHERE workspace_id={workspace} AND revoked_at IS NULL
                """).ToListAsync(ct)).ToHashSet();
            if(!priorClasses.IsSubsetOf(classes)||!priorFinance.IsSubsetOf(finance)||!priorMaterials.IsSubsetOf(materials))
                return new("unconfirmed_grants");

            var now=DateTimeOffset.UtcNow;
            foreach(var grant in classes.Where(g=>!priorClasses.Contains(g)))
            {
                Guid? i=grant.ClassKind=="individual"?grant.ClassId:null;
                Guid? g=grant.ClassKind=="group"?grant.ClassId:null;
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."TeacherClassAssignments"
                      (workspace_id,id,teacher_membership_id,individual_class_id,group_class_id,created_by,created_at)
                    VALUES ({workspace},{Guid.NewGuid()},{grant.TeacherMembershipId},{i},{g},{actor},{now})
                    """,ct);
            }
            foreach(var grant in finance.Where(g=>!priorFinance.Contains(g)))
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."TeacherFinanceGrants"
                      (workspace_id,id,teacher_membership_id,permission,created_by,created_at)
                    VALUES ({workspace},{Guid.NewGuid()},{grant.TeacherMembershipId},{grant.Permission},{actor},{now})
                    """,ct);
            foreach(var material in materials.Where(g=>!priorMaterials.Contains(g)))
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."TeacherMaterialShares"
                      (workspace_id,id,material_id,created_by,created_at)
                    VALUES ({workspace},{Guid.NewGuid()},{material},{actor},{now})
                    """,ct);

            var revision=checked(mode.Revision+1);
            var changed=await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({workspace},'restricted',{revision},{actor},{now})
                ON CONFLICT (workspace_id) DO UPDATE SET mode='restricted',revision=EXCLUDED.revision,
                    changed_by=EXCLUDED.changed_by,changed_at=EXCLUDED.changed_at
                WHERE platform."WorkspaceAccessModes".mode='legacy'
                  AND platform."WorkspaceAccessModes".revision={request.ExpectedRevision}
                """,ct);
            if(changed!=1)return new("mode_conflict");
            await db.TeacherSessions.Where(s=>s.Membership.WorkspaceId==workspace&&s.RevokedAt==null)
                .ExecuteUpdateAsync(s=>s.SetProperty(x=>x.RevokedAt,now),ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."StudentBrowserSessions" s SET "RevokedAt"={now}
                FROM platform."WorkspaceStudentMemberships" m
                WHERE m."WorkspaceId"={workspace} AND m."Id"=s."MembershipId" AND s."RevokedAt" IS NULL
                """,ct);
            // Hash the canonical confirmed grant manifest, never the password.
            var manifest=JsonSerializer.Serialize(new{workspace,actor,revision,
                teachers=request.Teachers!.OrderBy(x=>x),
                classes=classes.OrderBy(x=>x.TeacherMembershipId).ThenBy(x=>x.ClassKind,StringComparer.Ordinal).ThenBy(x=>x.ClassId),
                finance=finance.OrderBy(x=>x.TeacherMembershipId).ThenBy(x=>x.Permission,StringComparer.Ordinal),
                materials=materials.OrderBy(x=>x)});
            var digest=SHA256.HashData(Encoding.UTF8.GetBytes(manifest));
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessActivationReceipts"
                  (workspace_id,revision,owner_membership_id,activated_at,manifest_sha256,teacher_count,class_count,finance_count,material_count)
                VALUES ({workspace},{revision},{actor},{now},{digest},{members.Length},{classes.Length},{finance.Length},{materials.Length})
                """,ct);
            if(!await Quiescent(requireClosed:true))return new("busy");
            // Ambiguous commit is never followed by automatic reopening.
            commitAttempted=true;
            await tx.CommitAsync(ct);
            return new("activated",true);
        }
        finally
        {
            // On a known rejection/rollback restore the previous admission.
            // After commit (or uncertain commit), leave it sealed for operator
            // verification and explicit fresh-process resume from postgres.
            if(sealedGate&&!commitAttempted)await Gate(true,CancellationToken.None);
        }
    }
}
