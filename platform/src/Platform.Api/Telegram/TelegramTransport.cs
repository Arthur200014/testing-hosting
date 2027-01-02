using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Telegram;

internal static class TelegramTransport
{
    internal const int MaximumBodyBytes=128*1024;
    internal static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
    internal static void Register(WebApplicationBuilder builder)
    {
        builder.Services.AddSingleton(sp=>TelegramOptions.Read(sp.GetRequiredService<IConfiguration>()));
        builder.Services.AddScoped<ITelegramOutbox,TelegramOutbox>();
        builder.Services.AddScoped<TelegramStore>();
        builder.Services.AddSingleton<TelegramClient>();
        builder.Services.AddSingleton<ITelegramClient>(sp=>sp.GetRequiredService<TelegramClient>());
        builder.Services.AddHostedService<TelegramWebhookRegistration>();
        builder.Services.AddHostedService<TelegramInboxWorker>();
        builder.Services.AddHostedService<TelegramOutboxWorker>();
        builder.Services.AddRateLimiter(o=>o.AddConcurrencyLimiter("telegram-webhook",l=>{l.PermitLimit=12;l.QueueLimit=0;}));
    }
    internal static void Map(WebApplication app) => app.MapPost("/api/telegram/webhook", ReceiveAsync)
        .AllowAnonymous().WithMetadata(new RequestSizeLimitAttribute(MaximumBodyBytes)).RequireRateLimiting("telegram-webhook");
    private static async Task<IResult> ReceiveAsync(HttpRequest request,TelegramOptions options,TelegramStore store,CancellationToken ct)
    {
        if(!options.IsOperational)return Results.NotFound();
        if(!request.Headers.TryGetValue("X-Telegram-Bot-Api-Secret-Token",out var secrets) || secrets.Count!=1 || !options.VerifySecret(secrets[0]??""))
            return Results.Unauthorized();
        if(request.ContentLength>MaximumBodyBytes)return Results.StatusCode(413);
        if(!request.HasJsonContentType())return Results.StatusCode(415);
        // Bound chunked bodies as well as requests with Content-Length.
        using var buffer = new MemoryStream();
        var chunk = new byte[8192];
        try
        {
            int n;
            while((n=await request.Body.ReadAsync(chunk,ct))>0)
            {
                if(buffer.Length+n>MaximumBodyBytes)return Results.StatusCode(413);
                await buffer.WriteAsync(chunk.AsMemory(0,n),ct);
            }
            buffer.Position=0;
            using var json=await JsonDocument.ParseAsync(buffer,new JsonDocumentOptions{MaxDepth=32},ct);
            if(json.RootElement.ValueKind!=JsonValueKind.Object || !json.RootElement.TryGetProperty("update_id",out var id) ||
                id.ValueKind!=JsonValueKind.Number || !id.TryGetInt64(out var updateId) || updateId<=0)return Results.BadRequest();
            var update=TelegramUpdate.Read(json.RootElement);
            // Deliberately ignore groups/channels and unsupported update types. No action or message to them.
            if(update is null)return Results.Ok();
            await store.AcceptAsync(update,ct);
            // Acknowledgement is emitted only after the durable insert or an exact update-id retry.
            // Telegram's webhook response supports a method invocation; this merely dismisses the callback spinner.
            return update.CallbackId is string callback ? Results.Json(new{method="answerCallbackQuery",callback_query_id=callback}) : Results.Ok();
        }
        catch(JsonException){return Results.BadRequest();}
        catch(BadHttpRequestException ex) when (ex.StatusCode==413){return Results.StatusCode(413);}
    }
}

internal sealed class TelegramOutbox(PlatformDbContext db,TelegramOptions options):ITelegramOutbox
{
    public async Task EnqueueAsync(long chatId,string text,string dedupeKey,TelegramInlineKeyboard? keyboard=null,CancellationToken ct=default)
    {
        if(!options.IsOperational)throw new InvalidOperationException("telegram_disabled");
        if(chatId<=0||string.IsNullOrWhiteSpace(text)||text.Length>4096||string.IsNullOrWhiteSpace(dedupeKey)||dedupeKey.Length>256||dedupeKey.Any(char.IsControl))
            throw new ArgumentException("telegram_message_invalid");
        ValidateKeyboard(keyboard,options);
        var payload=JsonSerializer.Serialize(new{chat_id=chatId,text,reply_markup=keyboard,link_preview_options=new{is_disabled=true},allow_paid_broadcast=false},TelegramTransport.Wire);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TelegramOutbox" (id,chat_id,dedupe_key,body)
            VALUES ({Guid.NewGuid()},{chatId},{dedupeKey},CAST({payload} AS jsonb)) ON CONFLICT(dedupe_key) DO NOTHING
            """,ct);
    }
    internal static void ValidateKeyboard(TelegramInlineKeyboard? keyboard,TelegramOptions options)
    {
        if(keyboard is null)return;
        if(keyboard.Rows is not {Length:>0 and <=20} || keyboard.Rows.Any(r=>r is not {Length:>0 and <=8}))
            throw new ArgumentException("telegram_keyboard_invalid");
        foreach(var b in keyboard.Rows.SelectMany(row=>row))
        {
            if(b is null || string.IsNullOrWhiteSpace(b.Text)||b.Text.Length>128 || (b.CallbackData is null)==(b.Url is null))
                throw new ArgumentException("telegram_button_invalid");
            if(b.CallbackData is string data && Encoding.UTF8.GetByteCount(data) is <1 or >64)throw new ArgumentException("telegram_callback_invalid");
            if(b.Url is string url && (!Uri.TryCreate(url,UriKind.Absolute,out var uri)||uri.Scheme!="https"||uri.UserInfo.Length!=0||
                !StringComparer.OrdinalIgnoreCase.Equals(uri.GetLeftPart(UriPartial.Authority),options.PublicBaseUrl)))
                throw new ArgumentException("telegram_url_forbidden");
        }
    }
}

// A plain HttpClient owned by this service avoids default IHttpClientFactory loggers that would record the token-bearing path.
// TLS is normal, redirects disabled, host fixed to Telegram. Never surface response content or exception details.
internal interface ITelegramClient { Task<TelegramSendOutcome> SendAsync(string body,CancellationToken ct); }
internal sealed record TelegramSendOutcome(string State,string Reason,int RetrySeconds=0,long? MessageId=null);
internal sealed class TelegramClient(TelegramOptions options):ITelegramClient, IDisposable
{
    private readonly HttpClient http=new(new SocketsHttpHandler{AllowAutoRedirect=false,ConnectTimeout=TimeSpan.FromSeconds(5)}){Timeout=TimeSpan.FromSeconds(15)};
    public void Dispose()=>http.Dispose();
    public async Task<TelegramSendOutcome> SendAsync(string body,CancellationToken ct)
    {
        if(!options.IsOperational)return new("canceled","disabled");
        using var requestTimeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        requestTimeout.CancelAfter(TimeSpan.FromSeconds(15));
        var deadline=requestTimeout.Token;
        try
        {
            using var request=new HttpRequestMessage(HttpMethod.Post,$"https://api.telegram.org/bot{options.BotToken}/sendMessage")
                { Content=new StringContent(body,Encoding.UTF8,"application/json") };
            using var response=await http.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,deadline);
            // Parse only bounded replies; an unclear result must NOT be blindly resent, as Bot API has no idempotency key.
            await using var stream=await response.Content.ReadAsStreamAsync(deadline);
            using var ms=new MemoryStream();var chunk=new byte[4096]; int n;
            while((n=await stream.ReadAsync(chunk,deadline))>0){if(ms.Length+n>128*1024)return new("ambiguous","oversize_response");await ms.WriteAsync(chunk.AsMemory(0,n),deadline);}
            ms.Position=0;
            using var json=await JsonDocument.ParseAsync(ms,new JsonDocumentOptions{MaxDepth=32},deadline);
            return Classify(response.StatusCode,json.RootElement);
        }
        catch(OperationCanceledException) when(ct.IsCancellationRequested){throw;}
        catch(HttpRequestException){return new("ambiguous","transport_unknown");}
        catch(OperationCanceledException){return new("ambiguous","transport_timeout");}
        catch(JsonException){return new("ambiguous","invalid_response");}
        catch(IOException){return new("ambiguous","transport_unknown");}
    }
    internal static TelegramSendOutcome Classify(HttpStatusCode status,JsonElement json)
    {
        if(json.ValueKind!=JsonValueKind.Object||!json.TryGetProperty("ok",out var ok))return new("ambiguous","invalid_response");
        if(ok.ValueKind==JsonValueKind.True && (int)status is >=200 and <300 && json.TryGetProperty("result",out var result) &&
            result.ValueKind==JsonValueKind.Object && result.TryGetProperty("message_id",out var id) && id.TryGetInt64(out var messageId) && messageId>0)
            return new("sent","accepted",MessageId:messageId);
        if(ok.ValueKind!=JsonValueKind.False)return new("ambiguous","inconsistent_response");
        if(status==HttpStatusCode.TooManyRequests)
        {
            var retry=60;
            if(json.TryGetProperty("parameters",out var p)&&p.ValueKind==JsonValueKind.Object&&p.TryGetProperty("retry_after",out var ra)&&ra.TryGetInt32(out var seconds))
                retry=Math.Clamp(seconds,1,86_400);
            return new("pending","rate_limited",retry);
        }
        if(status==HttpStatusCode.Forbidden)return new("failed","recipient_blocked");
        if(status==HttpStatusCode.Unauthorized)return new("failed","bot_unauthorized");
        if((int)status>=500)return new("pending","provider_rejected",30);
        if((int)status is >=400 and <500)return new("failed","provider_rejected");
        return new("ambiguous","inconsistent_response");
    }
}
