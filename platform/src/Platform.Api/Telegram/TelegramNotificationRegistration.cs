using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Telegram;

internal static class TelegramNotificationRegistration
{
    internal static void AddTelegramNotifications(IServiceCollection services)
    {
        services.AddScoped<TelegramNotificationPreferences>();
        services.AddScoped<ITasLessonChangeSink,TelegramLessonChangeRecorder>();
        services.AddScoped<TelegramNotificationPlanner>();
        services.AddScoped<ITelegramOutboundPolicy>(p=>p.GetRequiredService<TelegramNotificationPlanner>());
        services.AddScoped<ITelegramUpdateHandler,TelegramNotificationCommands>();
        services.AddHostedService<TelegramNotificationWorker>();
    }
    internal static void MapTelegramNotifications(WebApplication app)
    {
        foreach(var role in new[]{"teacher","student"})
        {
            var routes=app.MapGroup($"/api/v1/{role}/telegram/notifications").RequireAuthorization(role)
                .WithMetadata(RestrictedAccessPilot.Covered).AddEndpointFilter((context,next)=>{
                    context.HttpContext.Response.Headers.CacheControl="private, no-store";return next(context);
                });
            routes.MapGet("", ReadAsync);
            routes.MapPost("", SaveAsync).WithMetadata(new RequestSizeLimitAttribute(2048));
        }
    }
    private static async Task<IResult> ReadAsync(ClaimsPrincipal p,TelegramNotificationPreferences prefs,TelegramOptions options,CancellationToken ct)
    {
        if(!options.IsOperational)return Results.NotFound();
        var link=await prefs.LinkAsync(p,ct);
        if(link is null||await prefs.ActivePrincipalAsync(link,ct) is null)return Results.NotFound();
        return Results.Ok(await prefs.ReadAsync(link.TelegramUserId,ct)??TelegramNotificationSettings.Default);
    }
    private static async Task<IResult> SaveAsync(TelegramNotificationSettings input,ClaimsPrincipal p,
        TelegramNotificationPreferences prefs,TelegramOptions options,PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(!options.IsOperational)return Results.NotFound();
        if(!input.IsValid())return Results.BadRequest(new {code="notification_settings_invalid"});
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        if(!Guid.TryParse(p.FindFirstValue("workspace_id"),out var workspace)||
            !(p.FindFirstValue("role")=="teacher"?await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock):
                await HttpWriteAuthorization.LockStudentAsync(p,db,workspace,clock,ct)))return Results.Forbid();
        var link=await prefs.LinkAsync(p,ct);
        if(link is null)return Results.NotFound();
        if(input.Enabled&&!link.BotSessionId.HasValue)return Results.Conflict(new {code="start_bot_first"});
        if(!await prefs.SaveAsync(link,input,ct))return Results.Conflict(new {code="notification_binding_changed"});
        await tx.CommitAsync(ct);
        return Results.Ok(input);
    }
}

internal sealed class TelegramNotificationWorker(TelegramOptions options,IServiceScopeFactory scopes,ILogger<TelegramNotificationWorker> logger):BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if(!options.IsOperational)return;
        long after=0;
        while(!stoppingToken.IsCancellationRequested)
        {
            try
            {
                // Bound each page and advance a cursor after every page. All
                // replicas are safe: the shared outbox unique key deduplicates.
                await using var scope=scopes.CreateAsyncScope();
                var prefs=scope.ServiceProvider.GetRequiredService<TelegramNotificationPreferences>();
                var recipients=await prefs.ScanAsync(after,50,stoppingToken);
                foreach(var recipient in recipients)
                {
                    after=recipient.TelegramUserId;
                    try
                    {
                        await using var child=scopes.CreateAsyncScope();
                        await child.ServiceProvider.GetRequiredService<TelegramNotificationPlanner>().ReconcileAsync(after,stoppingToken);
                    }
                    catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){throw;}
                    catch(Exception){logger.LogWarning("Telegram notification source reconciliation unavailable.");}
                }
                if(recipients.Count<50){after=0;await Task.Delay(TimeSpan.FromMinutes(1),stoppingToken);}
                else await Task.Delay(TimeSpan.FromMilliseconds(250),stoppingToken);
            }
            catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){break;}
            catch(Exception)
            {
                logger.LogWarning("Telegram notification scheduling unavailable.");
                try{await Task.Delay(TimeSpan.FromSeconds(15),stoppingToken);}
                catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){break;}
            }
        }
    }
}

internal sealed class TelegramNotificationCommands(TelegramAccountLinks auth,TelegramNotificationPreferences prefs,
    ITelegramOutbox outbox):ITelegramUpdateHandler
{
    internal static bool TryMinute(string value,out int minute)
    {
        minute=0;
        if(!TimeOnly.TryParseExact(value,"HH:mm",CultureInfo.InvariantCulture,DateTimeStyles.None,out var time))return false;
        minute=time.Hour*60+time.Minute;return true;
    }
    private static string At(int minute)=>FormattableString.Invariant($"{minute/60:D2}:{minute%60:D2}");
    private static string Mark(bool on)=>on?"✓":"○";
    public async Task<bool> HandleAsync(TelegramUpdate update,CancellationToken ct)
    {
        if(update.ChatId!=update.UserId||update.UserId<=0)return false;
        var text=update.Text?.Trim()??"";var parts=text.Split(' ',StringSplitOptions.RemoveEmptyEntries);
        var command=parts.Length==0?"":parts[0].Split('@')[0];
        var operation=update.CallbackData;
        if(operation is not null&&!operation.StartsWith("ns-pref:",StringComparison.Ordinal))return false;
        if(operation is null&&command is not ("/notifications" or "/notifications_on" or "/notifications_off" or "/timezone" or "/quiet" or "/remind" or "/summary"))return false;
        var key=$"auth:{update.UpdateId}";
        var p=await auth.ResolvePrincipalAsync(update.UserId,ct,update.ReceivedAt);
        var link=p is null?null:await prefs.LinkAsync(p,ct);
        if(link is null)
        {
            await outbox.EnqueueAsync(update.ChatId,"Сначала привяжите Telegram в настройках своего аккаунта TAS.",key,ct:ct);
            return true;
        }
        if(!Guid.TryParse(p!.FindFirstValue("jti"),out var session)||session==Guid.Empty)return true;
        key=$"{link.Role}:{session:N}:{update.UpdateId}";
        var old=await prefs.ReadAsync(update.UserId,ct)??TelegramNotificationSettings.Default;
        TelegramNotificationSettings next=old;
        string? hint=null;
        switch(operation??command)
        {
            case "/notifications":case "ns-pref:menu":break;
            case "/notifications_on":case "ns-pref:on":
                // Explicit named opt-in for lesson/homework categories, never
                // auto-enable finance or a daily summary.
                next=old with{Enabled=true,Lessons=true,Homework=true};break;
            case "/notifications_off":case "ns-pref:off":next=old with{Enabled=false};break;
            case "ns-pref:lessons":next=old with{Lessons=!old.Lessons};break;
            case "ns-pref:homework":next=old with{Homework=!old.Homework};break;
            case "ns-pref:finance":next=old with{Finance=!old.Finance};break;
            case "ns-pref:summary":next=old with{DailySummary=!old.DailySummary};break;
            case "/timezone":
                if(parts.Length==2&&TelegramNotificationSettings.TryZone(parts[1],out _))next=old with{Timezone=parts[1]};
                else hint="Часовой пояс: /timezone Europe/Moscow или /timezone Asia/Yekaterinburg.";
                break;
            case "/quiet":
                if(parts.Length==3&&TryMinute(parts[1],out var start)&&TryMinute(parts[2],out var end))next=old with{QuietStartMinute=start,QuietEndMinute=end};
                else hint="Тихие часы: /quiet 22:00 08:00. Одинаковое время отключает тихие часы.";
                break;
            case "/remind":
                if(parts.Length==2&&int.TryParse(parts[1],out var mins)&&mins is 15 or 30 or 60 or 120)next=old with{LeadMinutes=mins};
                else hint="Напомнить об уроке за 15, 30, 60 или 120 минут: /remind 30.";
                break;
            case "/summary":
                if(parts.Length==2&&TryMinute(parts[1],out var at))next=old with{SummaryMinute=at};
                else hint="Время ежедневной сводки: /summary 08:00.";
                break;
            default:return false;
        }
        if(next!=old&&!await prefs.SaveAsync(link,next,ct))
        {
            await outbox.EnqueueAsync(update.ChatId,"Не удалось сохранить настройки. Проверьте привязку Telegram и повторите.",key,ct:ct);return true;
        }
        var output=(hint is null?"":hint+"\n\n")+"Уведомления TAS: "+(next.Enabled?"включены":"отключены")+
            $"\nЧасовой пояс: {next.Timezone}\nНапоминание за {next.LeadMinutes} мин.\nТихие часы: {At(next.QuietStartMinute)}–{At(next.QuietEndMinute)}\nВремя сводки: {At(next.SummaryMinute)}"+
            "\nКоманды настройки: /timezone, /quiet, /remind, /summary.";
        var keyboard=new TelegramInlineKeyboard(
            [new TelegramInlineButton(next.Enabled?"Выключить уведомления":"Включить уроки и ДЗ",next.Enabled?"ns-pref:off":"ns-pref:on")],
            [new TelegramInlineButton(Mark(next.Lessons)+" Уроки","ns-pref:lessons"),new TelegramInlineButton(Mark(next.Homework)+" ДЗ","ns-pref:homework")],
            [new TelegramInlineButton(Mark(next.Finance)+" Оплата","ns-pref:finance"),new TelegramInlineButton(Mark(next.DailySummary)+" Сводка","ns-pref:summary")]);
        await outbox.EnqueueAsync(update.ChatId,output,key,keyboard,ct);return true;
    }
}
