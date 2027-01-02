using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.Telegram;

// Full explicitly supplied bot credentials opt in automatically. Idempotent setup
// preserves all queued updates; it never registers another bot or a webhook on an arbitrary third-party host.
internal sealed class TelegramWebhookRegistration(TelegramOptions options,ILogger<TelegramWebhookRegistration> logger):BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if(!options.RegisterWebhook)return;
        if(!options.CanRegisterWebhook){logger.LogWarning("Telegram webhook registration rejected by configuration.");return;}
        using var http=new HttpClient(new SocketsHttpHandler{AllowAutoRedirect=false,ConnectTimeout=TimeSpan.FromSeconds(5)}){Timeout=TimeSpan.FromSeconds(15)};
        for(var attempt=0;attempt<3&&!stoppingToken.IsCancellationRequested;attempt++)
        {
            try
            {
                var me=await Call(http,"getMe",new{},stoppingToken);
                if(me is not {ValueKind:JsonValueKind.Object} identity||!identity.TryGetProperty("id",out var id)||!id.TryGetInt64(out var actual)||actual!=options.ExpectedBotId||
                    !identity.TryGetProperty("is_bot",out var isBot)||isBot.ValueKind!=JsonValueKind.True||
                    (options.ExpectedBotUsername is string expectedUsername && (!identity.TryGetProperty("username",out var username)||username.ValueKind!=JsonValueKind.String||
                       !StringComparer.OrdinalIgnoreCase.Equals(username.GetString(),expectedUsername))))
                {
                    logger.LogWarning("Telegram webhook registration could not verify the configured bot identity.");return;
                }
                var url=options.PublicBaseUrl+"/api/telegram/webhook";
                var result=await Call(http,"setWebhook",new{url,secret_token=options.WebhookSecret,allowed_updates=new[]{"message","callback_query"},max_connections=10,drop_pending_updates=false},stoppingToken);
                if(result is not {ValueKind:JsonValueKind.True})throw new InvalidOperationException("telegram_registration_rejected");
                var info=await Call(http,"getWebhookInfo",new{},stoppingToken);
                if(info is not {ValueKind:JsonValueKind.Object} webhook || !webhook.TryGetProperty("url",out var registered)||registered.GetString()!=url)
                    throw new InvalidOperationException("telegram_registration_unverified");
                logger.LogInformation("Telegram webhook registered and URL verified.");
                var commands=await Call(http,"setMyCommands",new{commands=new[]{
                    new{command="start",description="Открыть TAS"},new{command="menu",description="Главное меню"},
                    new{command="help",description="Помощь"},new{command="connect",description="Привязать Telegram к TAS"},new{command="notifications",description="Настроить уведомления"}}},stoppingToken);
                if(commands is not {ValueKind:JsonValueKind.True})logger.LogWarning("Telegram command menu registration is unverified.");
                return;
            }
            catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){return;}
            catch(Exception){logger.LogWarning("Telegram webhook registration attempt failed.");}
            try{await Task.Delay(TimeSpan.FromSeconds(3*(attempt+1)),stoppingToken);}catch(OperationCanceledException){return;}
        }
        logger.LogWarning("Telegram webhook registration could not be verified; TAS remains available.");
    }
    private async Task<JsonElement?> Call(HttpClient http,string method,object payload,CancellationToken ct)
    {
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);timeout.CancelAfter(TimeSpan.FromSeconds(15));
        using var request=new HttpRequestMessage(HttpMethod.Post,$"https://api.telegram.org/bot{options.BotToken}/{method}")
            {Content=new StringContent(JsonSerializer.Serialize(payload,TelegramTransport.Wire),Encoding.UTF8,"application/json")};
        using var response=await http.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,timeout.Token);
        if(!response.IsSuccessStatusCode)return null;
        await using var stream=await response.Content.ReadAsStreamAsync(timeout.Token);
        using var ms=new MemoryStream();var chunk=new byte[4096];int n;
        while((n=await stream.ReadAsync(chunk,timeout.Token))>0){if(ms.Length+n>64*1024)return null;await ms.WriteAsync(chunk.AsMemory(0,n),timeout.Token);}
        ms.Position=0;using var doc=await JsonDocument.ParseAsync(ms,new JsonDocumentOptions{MaxDepth=16},timeout.Token);
        var root=doc.RootElement;
        return root.ValueKind==JsonValueKind.Object&&root.TryGetProperty("ok",out var ok)&&ok.ValueKind==JsonValueKind.True&&root.TryGetProperty("result",out var result)?result.Clone():null;
    }
}
