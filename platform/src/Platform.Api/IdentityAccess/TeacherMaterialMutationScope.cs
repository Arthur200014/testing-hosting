using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

internal static class TeacherMaterialMutationScope
{
    internal sealed record Context(Guid? IndividualClassId,Guid? GroupClassId,Guid? TopicId,Guid? LessonId);
    internal sealed record Detach(Guid MaterialId,Guid LinkId,Guid? IndividualClassId,Guid? GroupClassId,Guid? TopicId,Guid? LessonId);
    private sealed record SharedKey(Guid WorkspaceId,Guid MaterialId);
    private static Guid Workspace(ClaimsPrincipal p)=>TeacherOperationalMutations.Workspace(p);

    // Link-only visibility is not permission to redistribute to another class.
    // Own assets and explicitly shared assets can be used in assigned contexts.
    private static async Task<bool> Reusable(ClaimsPrincipal p,PlatformDbContext db,Guid id,CancellationToken ct)
    {
        if(!await new TeacherEducationalScope(p,db).Materials().AnyAsync(m=>m.Id==id,ct))return false;
        if(await TeacherLibraryOwnership.Materials(p,db).AnyAsync(o=>o.ResourceId==id,ct))return true;
        return await db.Database.SqlQuery<SharedKey>($"""
            SELECT workspace_id AS "WorkspaceId",material_id AS "MaterialId"
            FROM platform."TeacherMaterialShares" WHERE workspace_id={Workspace(p)} AND material_id={id} AND revoked_at IS NULL
            """).AnyAsync(ct);
    }
    private static async Task<bool> Allowed(ClaimsPrincipal p,PlatformDbContext db,Context c,CancellationToken ct)
    {
        if(c.LessonId is Guid lesson)return await TeacherOperationalMutations.ExistingLesson(p,db,lesson,ct);
        if(c.TopicId is Guid topic)return await TeacherOperationalMutations.Topic(p,db,topic,ct);
        if(c.IndividualClassId.HasValue==c.GroupClassId.HasValue)return false;
        return await TeacherOperationalMutations.AssignedClassLocked(p,db,c.IndividualClassId.HasValue?"individual":"group",
            c.IndividualClassId??c.GroupClassId!.Value,ct);
    }
    internal static async Task<bool> ClassAttach(ClaimsPrincipal p,PlatformDbContext db,TeacherClassMaterialWriteRequest request,CancellationToken ct)
    {
        if(!await TeacherOperationalMutations.AssignedClassLocked(p,db,request.ClassKind,request.ClassId,ct))return false;
        var workspace=Workspace(p);
        await TeacherMaterialManagement.LockAsync(db,workspace,ct);
        var prior=await db.TeacherClassMaterialLinks.AsNoTracking().SingleOrDefaultAsync(l=>l.WorkspaceId==workspace&&l.RequestId==request.RequestId,ct);
        if(await TeacherMaterialManagement.RevokedAsync(db,workspace,request.RequestId,"class",ct))return false;
        if(prior is not null)
        {
            if(prior.IndividualClassId!=(request.ClassKind=="individual"?request.ClassId:(Guid?)null)||
               prior.GroupClassId!=(request.ClassKind=="group"?request.ClassId:(Guid?)null))return false;
            if(request.MaterialId is Guid id&&id!=prior.MaterialId)return false;
            if(request.MaterialId is null&&!await TeacherLibraryOwnership.Materials(p,db).AnyAsync(o=>o.ResourceId==prior.MaterialId,ct))return false;
            return await new TeacherEducationalScope(p,db).Materials().AnyAsync(m=>m.Id==prior.MaterialId,ct);
        }
        return request.MaterialId is null||await Reusable(p,db,request.MaterialId.Value,ct);
    }
    internal static async Task<bool> TopicAttach(ClaimsPrincipal p,PlatformDbContext db,TeacherTopicMaterialRequest request,CancellationToken ct)
    {
        if(!await TeacherOperationalMutations.Topic(p,db,request.TopicId,ct))return false;
        var workspace=Workspace(p);
        await TeacherMaterialManagement.LockAsync(db,workspace,ct);
        if(await TeacherMaterialManagement.RevokedAsync(db,workspace,request.RequestId,"topic",ct))return false;
        var prior=await db.TeacherTopicMaterialLinks.AsNoTracking().SingleOrDefaultAsync(l=>l.WorkspaceId==workspace&&l.RequestId==request.RequestId,ct);
        if(prior is not null)return prior.TopicId==request.TopicId&&prior.MaterialId==request.MaterialId&&
            await new TeacherEducationalScope(p,db).Materials().AnyAsync(m=>m.Id==request.MaterialId,ct);
        return await Reusable(p,db,request.MaterialId,ct);
    }
    internal static async Task<bool> LessonAttach(ClaimsPrincipal p,PlatformDbContext db,TeacherLessonMaterialWriteRequest request,CancellationToken ct)
    {
        if(!await TeacherOperationalMutations.ExistingLesson(p,db,request.LessonId,ct))return false;
        var workspace=Workspace(p);
        await TeacherMaterialManagement.LockAsync(db,workspace,ct);
        if(await TeacherMaterialManagement.RevokedAsync(db,workspace,request.RequestId,"lesson",ct))return false;
        var prior=await db.TeacherLessonMaterialLinks.AsNoTracking().SingleOrDefaultAsync(l=>l.WorkspaceId==workspace&&l.RequestId==request.RequestId,ct);
        if(prior is not null)return prior.LessonId==request.LessonId&&prior.MaterialId==request.MaterialId&&
            await new TeacherEducationalScope(p,db).Materials().AnyAsync(m=>m.Id==request.MaterialId,ct);
        return await Reusable(p,db,request.MaterialId,ct);
    }
    private static Task<Detach?> Receipt(PlatformDbContext db,Guid workspace,Guid request,string kind,CancellationToken ct)=>
        db.Database.SqlQuery<Detach>($"""
            SELECT material_id AS "MaterialId",link_id AS "LinkId",individual_class_id AS "IndividualClassId",
                group_class_id AS "GroupClassId",topic_id AS "TopicId",lesson_id AS "LessonId"
            FROM platform."TeacherScopedDetachReceipts"
            WHERE workspace_id={workspace} AND request_id={request} AND kind={kind}
            """).SingleOrDefaultAsync(ct);
    private static async Task<Detach?> Link(PlatformDbContext db,Guid workspace,Guid material,UnlinkMaterialRequest request,CancellationToken ct)
    {
        if(request.LinkKind=="class")return await db.TeacherClassMaterialLinks.AsNoTracking()
            .Where(l=>l.WorkspaceId==workspace&&l.MaterialId==material&&l.Id==request.LinkId)
            .Select(l=>new Detach(l.MaterialId,l.Id,l.IndividualClassId,l.GroupClassId,null,null)).SingleOrDefaultAsync(ct);
        if(request.LinkKind=="topic")return await db.TeacherTopicMaterialLinks.AsNoTracking()
            .Where(l=>l.WorkspaceId==workspace&&l.MaterialId==material&&l.Id==request.LinkId)
            .Select(l=>new Detach(l.MaterialId,l.Id,null,null,l.TopicId,null)).SingleOrDefaultAsync(ct);
        if(request.LinkKind=="lesson")return await db.TeacherLessonMaterialLinks.AsNoTracking()
            .Where(l=>l.WorkspaceId==workspace&&l.MaterialId==material&&l.Id==request.LinkId)
            .Select(l=>new Detach(l.MaterialId,l.Id,null,null,null,l.LessonId)).SingleOrDefaultAsync(ct);
        return null;
    }
    internal static async Task<(int Status,object? Value)> Unlink(ClaimsPrincipal p,PlatformDbContext db,
        TeacherMaterialManagement service,Guid id,UnlinkMaterialRequest request,CancellationToken ct)
    {
        if(request.LinkKind is not ("class" or "topic" or "lesson")||request.RequestId==Guid.Empty||request.LinkId==Guid.Empty)return (400,null);
        var workspace=Workspace(p);var kind="unlink-"+request.LinkKind;
        var previous=await Receipt(db,workspace,request.RequestId,kind,ct);
        var target=previous??await Link(db,workspace,id,request,ct);
        if(target is null||target.MaterialId!=id||target.LinkId!=request.LinkId||
            !await Allowed(p,db,new(target.IndividualClassId,target.GroupClassId,target.TopicId,target.LessonId),ct))return (404,null);
        await TeacherMaterialManagement.LockAsync(db,workspace,ct);
        // File lock acquired after the class/lesson lock. Re-read all IDs under it.
        var receipt=await Receipt(db,workspace,request.RequestId,kind,ct);
        if(receipt is not null&&receipt!=target)return (404,null);
        if(receipt is null&&await Link(db,workspace,id,request,ct)!=target)return (404,null);
        if(receipt is null&&await db.TeacherMaterialOperations.AsNoTracking().AnyAsync(o=>o.WorkspaceId==workspace&&
            o.RequestId==request.RequestId&&o.Kind==kind,ct))return (404,null);
        var result=await service.UnlinkAsync(workspace,id,request,ct);
        if(result.Status==200&&receipt is null)
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherScopedDetachReceipts"
                    (workspace_id,request_id,kind,material_id,link_id,individual_class_id,group_class_id,topic_id,lesson_id)
                VALUES ({workspace},{request.RequestId},{kind},{id},{request.LinkId},{target.IndividualClassId},
                    {target.GroupClassId},{target.TopicId},{target.LessonId})
                """,ct);
        return result;
    }
}
