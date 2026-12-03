using System.Security.Claims;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Persistence;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

internal static class InteractiveEndpoints
{
    internal const string Path = "/hubs/interactives";
    internal static void Register(WebApplicationBuilder builder) =>
        builder.Services.AddSingleton<InteractiveJournal>();

    internal static Guid Workspace(ClaimsPrincipal p) =>
        Guid.TryParse(p.FindFirstValue("workspace_id"),out var w) ? w : Guid.Empty;

    internal static void Map(WebApplication app)
    {
        // Pilot is opt-in. Existing Firebase lessons and production board remain unchanged.
        if (!app.Configuration.GetValue<bool>("InteractiveLessons:Enabled")) return;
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
        var teachers=app.MapGroup("/api/v1/teacher/interactive-lessons").RequireAuthorization("teacher");
        teachers.MapGet("/catalog",()=>Results.Ok(Catalog));
        teachers.MapPost("/sessions",async (CreateRequest request,ClaimsPrincipal p,PlatformDbContext db,InteractiveJournal journal,CancellationToken ct) =>
        {
            if (!Valid(request)) return Results.BadRequest();
            var workspace=Workspace(p);
            if (workspace==Guid.Empty || !await ClassBoardAccess.CanAccessAsync(p,"teacher",request.ClassKind,request.ClassId,db,ct))
                return Results.NotFound();
            try { return Results.Ok(await journal.Create(workspace,request,ct)); }
            catch (HubException) { return Results.Conflict(); }
        });
        foreach (var role in new[]{"teacher","student"})
        {
            var captured=role;
            app.MapGet("/api/v1/"+captured+"/interactive-lessons/sessions/{id:guid}",
                async (Guid id,ClaimsPrincipal p,PlatformDbContext db,InteractiveJournal journal,CancellationToken ct) =>
                {
                    var session=await journal.Get(Workspace(p),id,ct);
                    if (session is null || !await ClassBoardAccess.CanAccessAsync(p,captured,session.ClassKind,session.ClassId,db,ct))
                        return Results.NotFound();
                    return Results.Ok(session);
                }).RequireAuthorization(captured);
        }
    }
}
