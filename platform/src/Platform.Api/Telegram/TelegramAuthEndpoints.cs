using System.Security.Claims;
using Microsoft.AspNetCore.WebUtilities;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Telegram;

internal sealed record TelegramOidcAttempt(string Verifier,string Nonce,string Purpose,string Role,
    Guid? InitiatorAccount,Guid? InitiatorMembership,Guid? InitiatorWorkspace,Guid? InitiatorSession,
    string? InitiatorWorkspaceRole,string? InitiatorStamp,string? ReturnPath,DateTimeOffset ExpiresAt)
{
    internal TelegramAuthenticationActor? Actor=>InitiatorAccount is Guid account&&InitiatorMembership is Guid membership&&
        InitiatorWorkspace is Guid workspace&&InitiatorSession is Guid session?
        new(Role,account,membership,workspace,session,InitiatorWorkspaceRole,InitiatorStamp,ExpiresAt.ToUnixTimeSeconds()):null;
}

internal sealed record TelegramLoginStart(string? ReturnPath);

internal static class TelegramAuthEndpoints
{
    private const string CookieName="tas_telegram_oidc";
    internal static void Register(IServiceCollection services)
    {
        services.AddSingleton<TelegramOidcOptions>();
        services.AddScoped<TelegramAccountLinks>();services.AddScoped<TelegramOidc>();
        services.AddScoped<ITelegramUpdateHandler,TelegramConnectionHandler>();
        services.AddScoped<ITelegramOutboundPolicy,TelegramLinkedOutboundPolicy>();
        services.AddHttpClient(TelegramOidc.ClientName,c=>c.Timeout=TimeSpan.FromSeconds(15))
            .ConfigurePrimaryHttpMessageHandler(()=>new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false});
    }
    internal static void Map(WebApplication app)
    {
        var root=app.MapGroup("/api/v1").AddEndpointFilter(async(context,next)=>{
            SecureResponse(context.HttpContext);return await next(context);
        });
        root.MapGet("/telegram/auth/status",(TelegramOidcOptions options)=>Results.Ok(new{enabled=options.Enabled}));
        root.MapPost("/telegram/auth/login/{role}",StartLogin).RequireRateLimiting("teacher-sessions");
        root.MapGet("/telegram/auth/callback",Callback).RequireRateLimiting("teacher-sessions");
        foreach(var role in new[]{"teacher","student"})
        {
            var fixedRole=role;
            var scope=root.MapGroup("/"+role+"/telegram/account").RequireAuthorization(role);
            scope.WithMetadata(RestrictedAccessPilot.Covered);
            scope.MapGet("",(ClaimsPrincipal p,TelegramAccountLinks links,PlatformDbContext db,TelegramOidcOptions options,IConfiguration cfg,CancellationToken ct)=>
                Status(fixedRole,p,links,db,options,cfg,ct));
            scope.MapPost("/link",(ClaimsPrincipal p,TelegramAccountLinks links,TelegramOidcOptions options,TelegramOidc oidc,PlatformDbContext db,
                HttpContext http,IConfiguration cfg,TimeProvider clock,CancellationToken ct)=>
                StartLink(fixedRole,p,links,options,oidc,db,http,cfg,clock,ct)).RequireRateLimiting("teacher-sessions");
            scope.MapPost("/unlink",(ClaimsPrincipal p,TelegramAccountLinks links,PlatformDbContext db,HttpContext http,IConfiguration cfg,CancellationToken ct)=>
                Unlink(fixedRole,p,links,db,http,cfg,ct)).RequireRateLimiting("teacher-sessions");
        }
    }
    private static void SecureResponse(HttpContext http)
    {
        http.Response.Headers.CacheControl="no-store";http.Response.Headers["Referrer-Policy"]="no-referrer";
    }
    private static CookieOptions ChallengeCookie(DateTimeOffset now)=>new(){Secure=true,HttpOnly=true,SameSite=SameSiteMode.Lax,
        Path=TelegramOidcOptions.CallbackPath,Expires=now.AddMinutes(6),IsEssential=true};
    private static bool ValidRole(string role)=>role is "teacher" or "student";
    private static bool SameOrigin(HttpContext http,IConfiguration cfg,TelegramOidcOptions options)=>
        options.PublicOrigin is string configured && new Uri(configured).Authority.Equals(http.Request.Host.Value,StringComparison.OrdinalIgnoreCase) &&
        BrowserSessions.IsSameOriginMutation(http,cfg);
    internal static string CabinetPath(string role,string? status=null,bool profile=false)=>role=="student"
        ?"/board-pilot/cabinet/student.html"+(status is null?"":"?telegram="+status)+(profile?"#studentAccount":"")
        :"/board-pilot/cabinet/teacher.html"+(profile?"?tas-view=profile":"")+(status is null?"":(profile?"&":"?")+"telegram="+status);
    // Allow only known, read-only cabinet addresses. Never redirect to arbitrary URLs or preserve tokens/invitations.
    internal static string? SafeReturn(string role,string? path)
    {
        if(!ValidRole(role)||path is not {Length:>0 and <=512}||path.Any(c=>char.IsControl(c)||c=='\\')||path.Contains('%'))return null;
        var cabinet=CabinetPath(role);
        if(path==cabinet)return path;
        if(!path.StartsWith(cabinet,StringComparison.Ordinal))return null;
        var remainder=path[cabinet.Length..];
        if(role=="student")
        {
            if(remainder is "#assignments" or "#studentMaterials" or "#studentAccount" or "#practice")return path;
            return Regex.IsMatch(remainder,@"\A#(?:lesson-call|lesson-room|studio-assignment|studio-session|interactive)=[0-9a-fA-F-]{36}\z") && Guid.TryParse(remainder.Split('=')[1],out var id) && id!=Guid.Empty?path:null;
        }
        if(remainder is "#formula17")return path;
        if(!remainder.StartsWith('?')||remainder.Contains('#'))return null;
        var query=QueryHelpers.ParseQuery(remainder);
        if(!query.TryGetValue("tas-view",out var view)||view.Count!=1||view[0] is not("home" or "overview" or "students" or "lessons" or "boards" or "homework" or "library" or "studio" or "practice" or "results" or "report" or "invoices" or "subscriptions" or "profile" or "workspaceAccess"))return null;
        foreach(var (key,values) in query)
        {
            if(values.Count!=1)return null;var value=values[0];
            if(key=="tas-view")continue;
            if(key is "tas-class" or "tas-lesson" or "tas-member") {if(!Guid.TryParseExact(value,"D",out var id)||id==Guid.Empty)return null;continue;}
            if(key=="tas-kind"&&value is "individual" or "group" || key=="tas-legacy"&&value=="1" || key=="tas-class-work"&&value=="1" ||
               key=="tas-class-tab"&&value is "summary" or "materials" or "program" or "homework" or "payment" ||
               key=="tas-student-tab"&&value is "attendance" or "tasks" or "results" or "feedback" or "classes" or "profile" ||
               key=="tas-mode"&&value is "day" or "week" or "month" || key=="tas-library"&&value is "materials" or "recordings" or "interactives")continue;
            if(key=="tas-day"&&DateOnly.TryParseExact(value,"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out _))continue;
            return null;
        }
        return path;
    }
    private static async Task<IResult> StartLogin(string role,TelegramLoginStart request,TelegramOidcOptions options,TelegramOidc oidc,PlatformDbContext db,HttpContext http,
        IConfiguration cfg,TimeProvider clock,CancellationToken ct)
    {
        if(!options.Enabled)return Results.NotFound();
        if(!ValidRole(role)||!SameOrigin(http,cfg,options))return Results.BadRequest();
        return await StoreAttempt(role,"login",null,SafeReturn(role,request.ReturnPath),options,oidc,db,http,clock,ct);
    }
    private static async Task<IResult> StartLink(string role,ClaimsPrincipal p,TelegramAccountLinks links,TelegramOidcOptions options,TelegramOidc oidc,
        PlatformDbContext db,HttpContext http,IConfiguration cfg,TimeProvider clock,CancellationToken ct)
    {
        if(!options.Enabled)return Results.NotFound();
        if(!SameOrigin(http,cfg,options))return Results.BadRequest();
        var actor=TelegramAuthenticationActor.From(p,role);if(actor is null)return Results.Unauthorized();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        // Link authorization survives the OAuth round trip only while this exact revocable session is active.
        if(!await links.IsCurrentActorAsync(actor,ct))return Results.Unauthorized();
        var result=await StoreAttempt(role,"link",actor,null,options,oidc,db,http,clock,ct);
        await tx.CommitAsync(ct);return result;
    }
    private static async Task<IResult> StoreAttempt(string role,string purpose,TelegramAuthenticationActor? actor,string? returnPath,
        TelegramOidcOptions options,TelegramOidc oidc,PlatformDbContext db,HttpContext http,TimeProvider clock,CancellationToken ct)
    {
        var now=clock.GetUtcNow();var expiry=now.AddMinutes(5);
        if(actor is not null && actor.Expiration<expiry.ToUnixTimeSeconds())expiry=DateTimeOffset.FromUnixTimeSeconds(actor.Expiration);
        if(expiry<=now)return Results.Unauthorized();
        var state=TelegramOidc.Random();var nonce=TelegramOidc.Random();var verifier=TelegramOidc.Random();var browser=TelegramOidc.Random();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            DELETE FROM platform."TelegramOidcAttempts" WHERE expires_at<={now};
            INSERT INTO platform."TelegramOidcAttempts"(state_hash,browser_hash,verifier,nonce,purpose,role,
                initiator_account,initiator_membership,initiator_workspace,initiator_session,initiator_workspace_role,initiator_stamp,return_path,expires_at)
            VALUES({TelegramOidc.Hash(state)},{TelegramOidc.Hash(browser)},{verifier},{nonce},{purpose},{role},
                {actor?.AccountId},{actor?.MembershipId},{actor?.WorkspaceId},{actor?.SessionId},{actor?.WorkspaceRole},{actor?.Stamp},{returnPath},{expiry})
            """,ct);
        http.Response.Cookies.Append(CookieName,browser,ChallengeCookie(now));
        return Results.Ok(new{url=oidc.AuthorizationUrl(state,nonce,verifier)});
    }
    private static async Task<IResult> Callback(TelegramOidcOptions options,TelegramOidc oidc,TelegramAccountLinks links,PlatformDbContext db,
        HttpContext http,TimeProvider clock,CancellationToken ct)
    {
        if(!options.Enabled)return Results.NotFound();
        if(!new Uri(options.PublicOrigin!).Authority.Equals(http.Request.Host.Value,StringComparison.OrdinalIgnoreCase))return Results.BadRequest();
        var now=clock.GetUtcNow();
        var state=http.Request.Query["state"];var code=http.Request.Query["code"];
        if(state.Count!=1 || !TelegramOidc.IsSecret(state[0]) || !http.Request.Cookies.TryGetValue(CookieName,out var browser)||!TelegramOidc.IsSecret(browser))
            return Results.BadRequest(new {title="Запрос входа устарел. Откройте TAS и повторите вход."});
        var stateHash=TelegramOidc.Hash(state[0]!);var browserHash=TelegramOidc.Hash(browser);
        TelegramOidcAttempt? attempt;
        // Consume once before calling Telegram. No external HTTP inside database transactions.
        await using(var tx=await db.Database.BeginTransactionAsync(ct))
        {
            attempt=await db.Database.SqlQuery<TelegramOidcAttempt>($"""
                SELECT verifier AS "Verifier",nonce AS "Nonce",purpose AS "Purpose",role AS "Role",
                    initiator_account AS "InitiatorAccount",initiator_membership AS "InitiatorMembership",initiator_workspace AS "InitiatorWorkspace",
                    initiator_session AS "InitiatorSession",initiator_workspace_role AS "InitiatorWorkspaceRole",initiator_stamp AS "InitiatorStamp",return_path AS "ReturnPath",expires_at AS "ExpiresAt"
                FROM platform."TelegramOidcAttempts" WHERE state_hash={stateHash} AND browser_hash={browserHash} AND expires_at>{now} FOR UPDATE
                """).SingleOrDefaultAsync(ct);
            if(attempt is null)return Results.BadRequest(new {title="Запрос входа устарел. Откройте TAS и повторите вход."});
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"TelegramOidcAttempts\" WHERE state_hash={stateHash}",ct);
            await tx.CommitAsync(ct);
        }
        http.Response.Cookies.Delete(CookieName,ChallengeCookie(now));
        var isLink=attempt.Purpose=="link";
        IResult Fail(string reason="error")=>Results.LocalRedirect(CabinetPath(attempt.Role,reason,isLink));
        if(code.Count!=1||string.IsNullOrEmpty(code[0])||http.Request.Query.ContainsKey("error"))return Fail();
        var identity=await oidc.ExchangeAsync(code[0]!,attempt.Nonce,attempt.Verifier,ct);
        if(identity is null || attempt.ExpiresAt<=clock.GetUtcNow())return Fail();
        await using(var tx=await db.Database.BeginTransactionAsync(ct))
        {
            await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
            var ok=isLink?attempt.Actor is {} actor&&await links.BindAsync(actor,identity.UserId,identity.Subject,ct):
                await links.LoginAsync(identity.UserId,identity.Subject,attempt.Role,http,ct);
            if(!ok)return Fail(isLink?"conflict":"not-linked");
            await tx.CommitAsync(ct);
        }
        return Results.LocalRedirect(!isLink?SafeReturn(attempt.Role,attempt.ReturnPath)??CabinetPath(attempt.Role):CabinetPath(attempt.Role,"linked",true));
    }
    // Status and unlink remain accessible when the integration is temporarily disabled.
    private static async Task<IResult> Status(string role,ClaimsPrincipal p,TelegramAccountLinks links,PlatformDbContext db,TelegramOidcOptions options,IConfiguration cfg,CancellationToken ct)
    {
        var actor=TelegramAuthenticationActor.From(p,role);
        if(actor is null)return Results.Ok(new{enabled=false,linked=false});
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var link=await links.ForAccountAsync(actor,ct);if(!await links.IsCurrentActorAsync(actor,ct))return Results.Unauthorized();
        await tx.CommitAsync(ct);
        var bot=cfg["Telegram:BotUsername"];
        string? botUrl=bot is {Length:>=5 and <=32}&&bot.All(c=>char.IsAsciiLetterOrDigit(c)||c=='_')?"https://t.me/"+bot:null;
        var here=link is not null&&link.WorkspaceId==actor.WorkspaceId&&link.MembershipId==actor.MembershipId;
        return Results.Ok(new{enabled=options.Enabled,linked=link is not null,boundHere=here,botContacted=here&&link!.BotSessionId is not null,botUrl});
    }
    private static async Task<IResult> Unlink(string role,ClaimsPrincipal p,TelegramAccountLinks links,PlatformDbContext db,HttpContext http,IConfiguration cfg,CancellationToken ct)
    {
        if(!BrowserSessions.IsSameOriginMutation(http,cfg))return Results.BadRequest();
        var actor=TelegramAuthenticationActor.From(p,role);if(actor is null)return Results.Unauthorized();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        if(!await links.UnlinkAsync(actor,ct))return Results.Conflict();
        await tx.CommitAsync(ct);return Results.Ok(new{linked=false});
    }
}
