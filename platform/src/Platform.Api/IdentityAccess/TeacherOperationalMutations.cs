using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Isolated pilot only. Grant revocation and protected mutation share a
// transaction fence; existing service idempotency/revision rules stay intact.
internal static class TeacherOperationalMutations
{
    internal static async Task<IResult> Run(ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,
        Func<Task<IResult>> action,CancellationToken ct)
    {
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        if(!(await authorization.AuthorizeAsync(p,null,"teacher")).Succeeded)return Results.Forbid();
        var result=await action();
        if(result is IStatusCodeHttpResult status&&status.StatusCode is >=200 and <300)await tx.CommitAsync(ct);
        return result;
    }
    internal static Guid Workspace(ClaimsPrincipal p)=>Guid.Parse(p.FindFirstValue("workspace_id")!);

    private static async Task LockLessonWorkspace(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var key="lesson-workspace:"+Workspace(p).ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
    }
    private static async Task<bool> Class(ClaimsPrincipal p,PlatformDbContext db,Guid? individual,Guid? group,CancellationToken ct)
    {
        if(individual.HasValue==group.HasValue)return false;
        var workspace=Workspace(p);
        if(individual is Guid i)
            await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT 1 FROM platform."TeacherClasses" WHERE "WorkspaceId"={workspace} AND "Id"={i} FOR SHARE""",ct);
        else if(group is Guid g)
            await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT 1 FROM platform."TeacherGroupClasses" WHERE "WorkspaceId"={workspace} AND "Id"={g} FOR SHARE""",ct);
        return await ClassResourceAccess.CanAccessAssignedAsync(p,"teacher",individual.HasValue?"individual":"group",
            individual??group!.Value,db,ct);
    }
    internal static async Task<bool> NewLesson(ClaimsPrincipal p,PlatformDbContext db,TeacherLessonWriteRequest request,CancellationToken ct)
    {
        await LockLessonWorkspace(p,db,ct);
        if(!await Class(p,db,request.IndividualClassId,request.GroupClassId,ct))return false;
        var workspace=Workspace(p);
        var legacyId="api:"+request.RequestId.ToString("N");
        var prior=await db.Lessons.AsNoTracking().Where(l=>l.WorkspaceId==workspace&&l.LegacyLessonId==legacyId)
            .Select(l=>l.Id).SingleOrDefaultAsync(ct);
        return prior==Guid.Empty||await new TeacherEducationalScope(p,db).Lessons().AnyAsync(l=>l.Id==prior,ct);
    }
    internal static async Task<bool> ExistingLesson(ClaimsPrincipal p,PlatformDbContext db,Guid id,CancellationToken ct)
    {
        await LockLessonWorkspace(p,db,ct);
        var link=await db.Lessons.AsNoTracking().Where(l=>l.WorkspaceId==Workspace(p)&&l.Id==id)
            .Select(l=>new{l.IndividualClassId,l.GroupClassId}).SingleOrDefaultAsync(ct);
        return link is not null&&await Class(p,db,link.IndividualClassId,link.GroupClassId,ct)&&
            await new TeacherEducationalScope(p,db).Lessons().AnyAsync(l=>l.Id==id,ct);
    }
    internal static async Task<bool> Assignment(ClaimsPrincipal p,PlatformDbContext db,AssignNativeTaskRequest request,CancellationToken ct)
    {
        // Match native service lock order: request first, then class/lesson.
        var workspace=Workspace(p);var key="native-homework:"+workspace.ToString("N")+":"+request.RequestId.ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
        if(!await Class(p,db,request.IndividualClassId,request.GroupClassId,ct))return false;
        var scope=new TeacherEducationalScope(p,db);
        if(request.LessonId is Guid lesson&&!await scope.Lessons().AnyAsync(l=>l.Id==lesson&&
            l.IndividualClassId==request.IndividualClassId&&l.GroupClassId==request.GroupClassId,ct))return false;
        if(!await scope.NativeTasks().AnyAsync(t=>t.Id==request.TaskId,ct))return false;
        return !await db.NativeHomeworkAssignments.AsNoTracking().AnyAsync(a=>a.WorkspaceId==workspace&&
            a.RequestId==request.RequestId&&!scope.NativeHomework().Any(x=>x.Id==a.Id),ct);
    }
}
