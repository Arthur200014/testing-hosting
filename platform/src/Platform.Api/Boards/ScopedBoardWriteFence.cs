using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Boards;

// Restricted workspace write fence for all board permit forms. The concrete
// positive authorization rows are locked by the journal transaction, then
// the canonical existing resource predicate is read on that same connection.
// Lesson roster checks additionally lock the lesson key against FK inserts.
internal sealed class ScopedBoardWriteFence(NpgsqlConnection c,NpgsqlTransaction tx,
    RealtimeWriteIdentity.Scope identity,TimeProvider clock,CancellationToken ct)
{
    private sealed record Link(Guid? Individual,Guid? Group,Guid? Lesson)
    {
        internal bool HasClass=>Individual.HasValue||Group.HasValue;
        internal (string Kind,Guid Id) Class()=> (Individual,Group) switch
        {
            (Guid i,null)=>("individual",i),
            (null,Guid g)=>("group",g),
            _=>throw new HubException("ACCESS_DENIED")
        };
        internal bool SameClass(Link other)=>Individual==other.Individual&&Group==other.Group;
    }
    private sealed record Board(Guid Owner,Link Link);
    private static HubException Denied()=>new("ACCESS_DENIED");

    internal static async Task RequireAsync(NpgsqlConnection c,NpgsqlTransaction tx,
        BoardPrototypeEndpoints.Permit permit,IConfiguration config,IWebHostEnvironment env,TimeProvider clock,CancellationToken ct)
    {
        if(!Guid.TryParse(permit.workspace,out var workspace))throw Denied();
        // Mode is read on the exact journal connection/transaction, not a
        // host flag or stale permit claim. Test override remains test-only.
        await using var db=new PlatformDbContext(new DbContextOptionsBuilder<PlatformDbContext>()
            .UseNpgsql(c).Options,config,env);
        await db.Database.UseTransactionAsync(tx,ct);
        if(!await BoardPrototypeEndpoints.ModeRevisionMatchesAsync(permit,db,ct))throw Denied();
        if(!await db.IsRestrictedWorkspaceAsync(workspace,ct))return;
        if(permit.role!="editor"||!Guid.TryParse(permit.member,out var member)||
            !Guid.TryParse(permit.user,out var actor))throw Denied();
        var identity=new RealtimeWriteIdentity.Scope(workspace,member,actor,permit.authRole,permit.workspaceRole,
            permit.session,permit.credentialStamp,permit.exp);
        var fence=new ScopedBoardWriteFence(c,tx,identity,clock,ct);
        if(identity.Role=="teacher")await fence.Teacher(permit);
        else if(identity.Role=="student")await fence.Student(permit);
        else throw Denied();

        // Existing EF policy remains authoritative, including complex scoped
        // share and lesson predicates. External transaction is NOT owned by EF.
        if(permit.exp<=clock.GetUtcNow().ToUnixTimeSeconds()||
            !await BoardPrototypeEndpoints.CanUseResourceAsync(permit,BoardPrototypeEndpoints.PermitPrincipal(permit),db,ct))
            throw Denied();
    }

    private NpgsqlCommand Command(string sql,params (string Name,object Value)[] parameters)
    {
        var q=new NpgsqlCommand(sql,c,tx);q.Parameters.AddWithValue("w",identity.Workspace);
        foreach(var (name,value) in parameters)q.Parameters.AddWithValue(name,value);
        return q;
    }
    private async Task Require(string sql,params (string Name,object Value)[] parameters)
    {
        await using var q=Command(sql,parameters);
        if(await q.ExecuteScalarAsync(ct) is null)throw Denied();
    }
    private static Guid? NullableGuid(NpgsqlDataReader r,int i)=>r.IsDBNull(i)?null:r.GetGuid(i);
    private async Task<Board> ReadBoard(Guid id,bool locked)
    {
        await using var q=Command("""
            SELECT "OwnerId","IndividualClassId","GroupClassId","LessonId" FROM platform."IndependentBoards"
            WHERE "WorkspaceId"=@w AND "Id"=@id
            """+(locked?" FOR SHARE":""),("id",id));
        await using var row=await q.ExecuteReaderAsync(ct);
        if(!await row.ReadAsync(ct))throw Denied();
        return new(row.GetGuid(0),new(NullableGuid(row,1),NullableGuid(row,2),NullableGuid(row,3)));
    }
    private async Task<Link> ReadLesson(Guid id,bool locked,bool fullRoster)
    {
        await using var q=Command("""
            SELECT "IndividualClassId","GroupClassId" FROM platform."Lessons"
            WHERE "WorkspaceId"=@w AND "Id"=@id
            """+(locked?(fullRoster?" FOR UPDATE":" FOR SHARE"):""),("id",id));
        await using var row=await q.ExecuteReaderAsync(ct);
        if(!await row.ReadAsync(ct))throw Denied();
        return new(NullableGuid(row,0),NullableGuid(row,1),id);
    }
    private async Task TeacherIdentity()
    {
        await RealtimeWriteIdentity.RequireTeacherRowsAsync(c,tx,identity,ct);
        await RealtimeWriteIdentity.RequireTeacherSessionAsync(c,tx,identity,clock,ct);
    }
    private async Task TeacherClass(Link link)
    {
        var (kind,id)=link.Class();
        if(!Guid.TryParse(identity.Session,out var session))throw Denied();
        await RestrictedTeacherClassWrite.RequireAsync(c,tx,
            new(identity.Workspace,identity.Member,identity.Actor,session,id,kind,identity.ExpiresAt,identity.WorkspaceRole),clock,ct);
    }
    private Task LockClass(Link link)
    {
        var (kind,id)=link.Class();
        return RestrictedTeacherClassWrite.LockClassAsync(c,tx,identity.Workspace,id,kind,ct);
    }
    private Task Eligible(Link link,Guid[] members)
    {
        var (kind,id)=link.Class();
        return RestrictedTeacherClassWrite.RequireParticipantsAsync(c,tx,identity.Workspace,id,kind,members,ct);
    }
    private async Task FullLesson(Guid lesson,Link expected)
    {
        // FOR UPDATE on the lesson also conflicts with the FK key-share lock
        // of any newly added participant. Existing roster rows stay locked.
        var locked=await ReadLesson(lesson,true,true);
        if(!locked.SameClass(expected))throw Denied();
        Guid[] members;
        await using(var q=Command("""
            SELECT "MembershipId" FROM platform."LessonParticipants"
            WHERE "WorkspaceId"=@w AND "LessonId"=@id ORDER BY "MembershipId" FOR SHARE
            """,("id",lesson)))
        await using(var reader=await q.ExecuteReaderAsync(ct))
        {
            var list=new List<Guid>();while(await reader.ReadAsync(ct))list.Add(reader.GetGuid(0));
            members=list.ToArray();
        }
        await Eligible(expected,members);
    }
    private async Task Teacher(BoardPrototypeEndpoints.Permit permit)
    {
        var restricted=identity.WorkspaceRole=="teacher";
        if(permit.classId is Guid classId)
        {
            await TeacherClass(permit.classKind=="individual"?new(classId,null,null):new(null,classId,null));
            return;
        }
        if(permit.independentBoard is Guid id)
        {
            var initial=await ReadBoard(id,false);
            if(initial.Owner!=identity.Actor)throw Denied();
            if(restricted&&initial.Link.HasClass)await TeacherClass(initial.Link);
            else await TeacherIdentity();
            if(await ReadBoard(id,true)!=initial)throw Denied();
            if(restricted&&initial.Link.Lesson is Guid lesson)
                await FullLesson(lesson,initial.Link);
            return;
        }
        var link=await ReadLesson(permit.lesson,false,false);
        if(restricted)await TeacherClass(link);
        else
        {
            await TeacherIdentity();
            if(link.HasClass)await LockClass(link);
        }
        if(restricted)await FullLesson(permit.lesson,link);
        else if(!link.SameClass(await ReadLesson(permit.lesson,true,false)))throw Denied();
    }

    private async Task<RealtimeWriteIdentity.Scope> OwnerIdentity(Guid owner)
    {
        Guid member;string role;
        await using(var q=Command("""
            SELECT "Id","Role" FROM platform."WorkspaceMemberships"
            WHERE "WorkspaceId"=@w AND "TeacherUserId"=@owner AND "IsActive" AND "Role" IN ('owner','teacher')
            """,("owner",owner)))
        await using(var row=await q.ExecuteReaderAsync(ct))
        {
            if(!await row.ReadAsync(ct))throw Denied();member=row.GetGuid(0);role=row.GetString(1);
            if(await row.ReadAsync(ct))throw Denied();
        }
        var scope=new RealtimeWriteIdentity.Scope(identity.Workspace,member,owner,"teacher",role,"",null,identity.ExpiresAt);
        await RealtimeWriteIdentity.RequireTeacherRowsAsync(c,tx,scope,ct);
        return scope;
    }
    private async Task<Link> ScopedShare(Guid board,Guid grant,Guid ownerMember)
    {
        await using var q=Command("""
            SELECT a.individual_class_id,a.group_class_id FROM platform."IndependentBoardScopedShares" s
            JOIN platform."TeacherClassAssignments" a ON a.workspace_id=s.workspace_id AND a.id=s.assignment_id
            WHERE s.workspace_id=@w AND s.board_id=@board AND s.membership_id=@member AND s.board_grant_id=@grant
              AND a.teacher_membership_id=@ownerMember AND a.revoked_at IS NULL
            FOR SHARE OF s,a
            """,("board",board),("member",identity.Member),("grant",grant),("ownerMember",ownerMember));
        await using var row=await q.ExecuteReaderAsync(ct);
        if(!await row.ReadAsync(ct))throw Denied();
        return new(NullableGuid(row,0),NullableGuid(row,1),null);
    }
    private async Task Student(BoardPrototypeEndpoints.Permit permit)
    {
        await RealtimeWriteIdentity.RequireStudentAsync(c,tx,identity,clock,ct);
        if(permit.classId is Guid classId)
        {
            var link=permit.classKind=="individual"?new Link(classId,null,null):new Link(null,classId,null);
            await LockClass(link);await Eligible(link,[identity.Member]);return;
        }
        if(permit.independentBoard is Guid id)
        {
            var board=await ReadBoard(id,true);
            if(permit.grant is not Guid grant||grant==Guid.Empty)throw Denied();
            await Require("""
                SELECT 1 FROM platform."IndependentBoardGrants"
                WHERE "BoardId"=@id AND "MembershipId"=@member AND "GrantId"=@grant AND "Role"='editor' FOR SHARE
                """,("id",id),("member",identity.Member),("grant",grant));
            var owner=await OwnerIdentity(board.Owner);
            if(owner.WorkspaceRole=="teacher")
            {
                var source=await ScopedShare(id,grant,owner.Member);
                await LockClass(source);await Eligible(source,[identity.Member]);
                if(board.Link.Lesson is Guid lesson)await FullLesson(lesson,source);
            }
            return;
        }
        var linkLesson=await ReadLesson(permit.lesson,false,false);
        if(linkLesson.HasClass)await LockClass(linkLesson);
        if(!linkLesson.SameClass(await ReadLesson(permit.lesson,true,false)))throw Denied();
        await Require("""
            SELECT 1 FROM platform."LessonParticipants"
            WHERE "WorkspaceId"=@w AND "LessonId"=@id AND "MembershipId"=@member AND "StudentId"=@actor FOR SHARE
            """,("id",permit.lesson),("member",identity.Member),("actor",identity.Actor));
        if(linkLesson.Group is Guid group)
            await Require("""
                SELECT 1 FROM platform."TeacherGroupEnrollments"
                WHERE "WorkspaceId"=@w AND "GroupClassId"=@id AND "MembershipId"=@member AND "IsApproved" FOR SHARE
                """,("id",group),("member",identity.Member));
    }
}
