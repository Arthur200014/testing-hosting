using System.Security.Claims;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Studio;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

internal static class InteractiveEndpoints
{
    internal const string Path = "/hubs/interactives";
    internal static void Register(WebApplicationBuilder builder)
    {
        builder.Services.AddSingleton<InteractiveJournal>();
        builder.Services.AddSingleton<InteractiveCanary>();
    }

    internal static Guid Workspace(ClaimsPrincipal p) =>
        Guid.TryParse(p.FindFirstValue("workspace_id"),out var w) ? w : Guid.Empty;

    internal static Guid Member(ClaimsPrincipal p) =>
        Guid.TryParse(p.FindFirstValue("membership_id"),out var member) ? member : Guid.Empty;

    private static async Task<Guid[]> ClassMembers(PlatformDbContext db,Guid workspace,string kind,Guid classId,CancellationToken ct)
    {
        var ids=kind=="individual" ? db.TeacherClasses.Where(x=>x.WorkspaceId==workspace&&x.Id==classId&&!x.IsArchived&&x.StudentMembershipId.HasValue).Select(x=>x.StudentMembershipId!.Value)
            : db.TeacherGroupEnrollments.Where(x=>x.WorkspaceId==workspace&&x.GroupClassId==classId&&x.IsApproved).Select(x=>x.MembershipId);
        return await db.WorkspaceStudentMemberships.Where(m=>m.WorkspaceId==workspace&&m.IsActive&&m.Student.IsActive&&m.Program.IsActive&&ids.Contains(m.Id))
            .Select(m=>m.Id).ToArrayAsync(ct);
    }

    internal static void Map(WebApplication app)
    {
        // Pilot is opt-in. Existing Firebase lessons and production board remain unchanged.
        var enabled=app.Configuration.GetValue<bool>("InteractiveLessons:Enabled");
        var canary=app.Services.GetRequiredService<InteractiveCanary>();
        // Always return an explicit disabled state so the regular results
        // journal remains available on installations without the pilot.
        app.MapGet("/api/v1/teacher/interactive-lessons/practice-results",
            async (ClaimsPrincipal p,PlatformDbContext db,InteractiveJournal journal,CancellationToken ct) =>
            {
                if(!await canary.Allows(Workspace(p),db,ct))
                    return Results.Ok(new InteractiveJournal.PracticeFeed(false,false,[]));
                var classes=await ClassBoardAccess.ListAsync(p,"teacher",db,ct);
                return Results.Ok(await journal.PracticeHistory(Workspace(p),
                    classes.Where(x=>x.Kind=="individual").Select(x=>x.Id).ToArray(),
                    classes.Where(x=>x.Kind=="group").Select(x=>x.Id).ToArray(),ct));
            }).RequireAuthorization("teacher");
        // Native Studio shares the existing hub's transport but has an
        // independent strict session/binding/assignment admission check.
        StudioRealtimeEndpoints.Map(app);
        var allowed = StartupConfiguration.GetAllowedOrigins(app.Configuration);
        app.Use(async (http,next) =>
        {
            if (http.Request.Path.StartsWithSegments(Path) &&
                (!http.Request.Headers.TryGetValue("Origin",out var origin) || origin.Count != 1 ||
                 !allowed.Contains(origin.ToString(),StringComparer.Ordinal)))
            { http.Response.StatusCode=403;return; }
            await next(http);
        });
        app.MapHub<InteractiveHub>(Path,options=>options.Transports=HttpTransportType.WebSockets);
        if (!enabled) return;
        app.Use(async (http,next) =>
        {
            var path=http.Request.Path;
            if(http.User.Identity?.IsAuthenticated==true &&
                (path.StartsWithSegments("/api/v1/teacher/interactive-lessons") ||
                 path.StartsWithSegments("/api/v1/student/interactive-lessons")) &&
                path!="/api/v1/teacher/interactive-lessons/practice-results" &&
                !await canary.Allows(Workspace(http.User),
                    http.RequestServices.GetRequiredService<PlatformDbContext>(),http.RequestAborted))
            {http.Response.StatusCode=404;return;}
            await next(http);
        });
        var teachers=app.MapGroup("/api/v1/teacher/interactive-lessons").RequireAuthorization("teacher")
            .WithMetadata(RestrictedAccessPilot.Covered);
        teachers.MapGet("/catalog",()=>Results.Ok(Catalog));
        app.MapGet("/api/v1/student/interactive-lessons/catalog",()=>Results.Ok(Catalog)).RequireAuthorization("student");
        teachers.MapPost("/sessions",async (CreateRequest request,ClaimsPrincipal p,PlatformDbContext db,InteractiveJournal journal,CancellationToken ct) =>
        {
            if (!Valid(request)) return Results.BadRequest();
            var workspace=Workspace(p);
            if (workspace==Guid.Empty || !await ClassBoardAccess.CanAccessAsync(p,"teacher",request.ClassKind,request.ClassId,db,ct))
                return Results.NotFound();
            var available=await ClassMembers(db,workspace,request.ClassKind,request.ClassId,ct);
            var members=request.ParticipantIds??available;
            if(members.Length==0||members.Length>100||members.Except(available).Any()||
                request.MaterialId==SpongeGuideEventPolicy.MaterialId&&members.Length>8||
                (request.MaterialId is "ege-task17-planimetry-kitchen-v1" or "ege-task17-planimetry-tasks-v1" or TrigTheoryEventPolicy.MaterialId or MudTrigEventPolicy.MaterialId or LogTheoryEventPolicy.MaterialId or AlgebraGuideEventPolicy.MaterialId or Probability5EventPolicy.MaterialId or MinecraftGuideEventPolicy.MaterialId or EquationsGuideEventPolicy.MaterialId or Swamp7EventPolicy.MaterialId or Derivative12EventPolicy.MaterialId or Vector2EventPolicy.MaterialId or Finance16EventPolicy.MaterialId or Simpsons16EventPolicy.MaterialId)&&members.Length>2)return Results.BadRequest();
            try
            {
                var writeScope=await db.IsRestrictedWorkspaceAsync(workspace,ct)
                    ? RestrictedTeacherClassWrite.FromClaims(p,workspace,request.ClassId,request.ClassKind!) : null;
                return Results.Ok(await journal.Create(workspace,request,members,ct,writeScope));
            }
            catch (HubException e) when (e.Message=="ACCESS_DENIED") { return Results.NotFound(); }
            catch (HubException) { return Results.Conflict(); }
        });
        teachers.MapGet("/sessions/{id:guid}/participants",async (Guid id,ClaimsPrincipal p,PlatformDbContext db,InteractiveJournal journal,CancellationToken ct) =>
        {
            var workspace=Workspace(p);
            var session=await journal.Get(workspace,id,ct);
            if(session is null || StudioLiveSessionStore.IsNamespace(session.MaterialId) || !await ClassBoardAccess.CanAccessAsync(p,"teacher",session.ClassKind,session.ClassId,db,ct))
                return Results.NotFound();
            var roster=await journal.ParticipantRoster(workspace,id,ct);
            var names=await db.WorkspaceStudentMemberships.AsNoTracking()
                .Where(m=>m.WorkspaceId==workspace&&roster.Contains(m.Id))
                .Select(m=>new {m.Id,m.Student.DisplayName}).ToDictionaryAsync(m=>m.Id,m=>m.DisplayName,ct);
            // Only the trusted teacher cabinet receives membership IDs/names.
            // The sandbox receives an ordinal and sanitized event values.
            return Results.Ok(roster.Select((member,index)=>new {membershipId=member,slot=index+1,
                displayName=names.GetValueOrDefault(member,"Ученик")}));
        });
        foreach (var role in new[]{"teacher","student"})
        {
            var captured=role;
            app.MapGet("/api/v1/"+captured+"/interactive-lessons/sessions",
                async (string classKind,Guid classId,ClaimsPrincipal p,PlatformDbContext db,InteractiveJournal journal,CancellationToken ct) =>
                {
                    if(!await ClassBoardAccess.CanAccessAsync(p,captured,classKind,classId,db,ct))return Results.NotFound();
                    return Results.Ok(await journal.List(Workspace(p),classId,classKind,captured=="student"?Member(p):null,ct));
                }).RequireAuthorization(captured).WithMetadata(RestrictedAccessPilot.Covered);
            app.MapGet("/api/v1/"+captured+"/interactive-lessons/sessions/{id:guid}/formula-results",
                async (Guid id,ClaimsPrincipal p,PlatformDbContext db,InteractiveJournal journal,CancellationToken ct) =>
                {
                    var workspace=Workspace(p);
                    var session=await journal.Get(workspace,id,ct);
                    if(session is null||session.MaterialId!="ege-task17-planimetry-kitchen-v1"||
                        !await ClassBoardAccess.CanAccessAsync(p,captured,session.ClassKind,session.ClassId,db,ct)||
                        captured=="student"&&!await journal.IsParticipant(workspace,id,Member(p),ct))
                        return Results.NotFound();
                    return Results.Ok(await journal.FormulaResults(workspace,session,captured=="student"?Member(p):null,ct));
                }).RequireAuthorization(captured).WithMetadata(RestrictedAccessPilot.Covered);
            app.MapGet("/api/v1/"+captured+"/interactive-lessons/sessions/{id:guid}",
                async (Guid id,ClaimsPrincipal p,PlatformDbContext db,InteractiveJournal journal,CancellationToken ct) =>
                {
                    var session=await journal.Get(Workspace(p),id,ct);
                    if (session is null || StudioLiveSessionStore.IsNamespace(session.MaterialId) || !await ClassBoardAccess.CanAccessAsync(p,captured,session.ClassKind,session.ClassId,db,ct) ||
                        captured=="student" && !await journal.IsParticipant(Workspace(p),id,Member(p),ct))
                        return Results.NotFound();
                    return Results.Ok(session);
                }).RequireAuthorization(captured).WithMetadata(RestrictedAccessPilot.Covered);
        }
    }
}
