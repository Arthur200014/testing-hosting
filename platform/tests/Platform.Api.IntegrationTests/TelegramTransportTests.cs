using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Telegram;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class TelegramTransportTests(ApiFactory factory):IClassFixture<ApiFactory>
{
    private const string Secret="test-only-not-telegram-webhook-secret-1234";
    private const string Token="123456789:TEST_ONLY_NOT_A_REAL_TELEGRAM_BOT_TOKEN";
    private static Dictionary<string,string?> Config()=>new()
    {
        ["Telegram:BotToken"]=Token,["Telegram:WebhookSecret"]=Secret,["Telegram:PublicBaseUrl"]="https://tests.invalid",
        ["Telegram:BotUsername"]="tas_platform_bot",["Telegram:Oidc:ClientId"]="123456789",["Telegram:Oidc:ClientSecret"]="synthetic-test-secret-123456",
        ["Cors:AllowedOrigins:0"]="https://tests.invalid"
    };
    private static TelegramOptions Options(Dictionary<string,string?>? cfg=null)=>TelegramOptions.Read(new ConfigurationBuilder().AddInMemoryCollection(cfg??Config()).Build());

    [Fact]
    public void OptionsAndProtocolRejectUnsafeInputsAndClassifyTransportResults()
    {
        Assert.False(TelegramOptions.Read(new ConfigurationBuilder().Build()).IsOperational);
        Assert.True(Options().VerifySecret(Secret));Assert.False(Options().VerifySecret(Secret+"x"));
        Assert.True(Options().IsOperational);Assert.True(Options().CanRegisterWebhook);
        Assert.Equal("tas_platform_bot",Options().ExpectedBotUsername);
        var cfg=Config();cfg["Telegram:BotUsername"]="@tas_platform_bot";Assert.True(Options(cfg).CanRegisterWebhook);
        cfg["Telegram:Oidc:ClientId"]="123456780";Assert.False(Options(cfg).IsOperational);Assert.False(Options(cfg).CanRegisterWebhook);
        cfg=Config();cfg["Telegram:BotUsername"]="https://wrong.invalid";Assert.False(Options(cfg).IsOperational);
        cfg=Config();cfg["Telegram:PublicBaseUrl"]="https://other.invalid";Assert.False(Options(cfg).IsOperational);
        cfg=Config();cfg["Telegram:PublicBaseUrl"]="https://tests.invalid/a";Assert.False(Options(cfg).IsOperational);
        cfg=Config();cfg["Telegram:Oidc:ClientSecret"]="too-short";Assert.False(Options(cfg).IsOperational);
        cfg=Config();cfg["Telegram:WebhookSecret"]="too-short";Assert.False(Options(cfg).IsOperational);
        cfg=Config();cfg["Telegram:BotToken"]="malformed";Assert.False(Options(cfg).IsOperational);
        cfg=Config();cfg["Telegram:Enabled"]="false";Assert.False(Options(cfg).IsOperational);Assert.False(Options(cfg).CanRegisterWebhook);
        cfg=Config();cfg["Telegram:Enabled"]="invalid";Assert.False(Options(cfg).IsOperational);
        cfg=Config();cfg["Telegram:RegisterWebhook"]="false";Assert.True(Options(cfg).IsOperational);Assert.False(Options(cfg).CanRegisterWebhook);
        cfg=Config();cfg["Telegram:RegisterWebhook"]="invalid";Assert.True(Options(cfg).IsOperational);Assert.False(Options(cfg).CanRegisterWebhook);
        foreach(var field in Config().Keys.Where(x=>x.StartsWith("Telegram:",StringComparison.Ordinal)))
        {
            cfg=Config();cfg.Remove(field);Assert.False(Options(cfg).IsOperational,field);Assert.False(Options(cfg).CanRegisterWebhook,field);
            cfg["Telegram:Enabled"]="true";cfg["Telegram:RegisterWebhook"]="true";Assert.False(Options(cfg).IsOperational,field);
        }
        Assert.Throws<ArgumentException>(()=>TelegramOutbox.ValidateKeyboard(new TelegramInlineKeyboard([new TelegramInlineButton("Open",Url:"https://other.invalid")]),Options()));
        Assert.Throws<ArgumentException>(()=>TelegramOutbox.ValidateKeyboard(new TelegramInlineKeyboard([new TelegramInlineButton("Open",CallbackData:new string('я',33))]),Options()));
        TelegramOutbox.ValidateKeyboard(new TelegramInlineKeyboard([new TelegramInlineButton("Open",Url:"https://tests.invalid/cabinet")],[new TelegramInlineButton("Next",CallbackData:"next")]),Options());
        using var success=JsonDocument.Parse("""{"ok":true,"result":{"message_id":17}}""");
        Assert.Equal(17,TelegramClient.Classify(HttpStatusCode.OK,success.RootElement).MessageId);
        using var throttle=JsonDocument.Parse("""{"ok":false,"parameters":{"retry_after":37}}""");
        Assert.Equal(new TelegramSendOutcome("pending","rate_limited",37),TelegramClient.Classify(HttpStatusCode.TooManyRequests,throttle.RootElement));
        Assert.Equal("recipient_blocked",TelegramClient.Classify(HttpStatusCode.Forbidden,throttle.RootElement).Reason);
        Assert.Equal("ambiguous",TelegramClient.Classify(HttpStatusCode.BadGateway,success.RootElement).State);
    }

    [Fact]
    public async Task DisabledRouteRejectsAndEnabledWebhookPersistsOnePrivateUpdateWithoutNetwork()
    {
        using var disabled=factory.CreateClient();
        using(var absent=await disabled.PostAsync("/api/telegram/webhook",new StringContent("{}",Encoding.UTF8,"application/json")))
            Assert.Equal(HttpStatusCode.NotFound,absent.StatusCode);
        // Full credentials with absent flags enable this synthetic host, but remove every
        // Telegram hosted worker including auto-registration. No Telegram network call.
        using var enabled=factory.WithWebHostBuilder(b=>
        {
            b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(Config()));
            b.ConfigureTestServices(services=>
            {
                foreach(var d in services.Where(d=>d.ServiceType==typeof(IHostedService)&&
                    d.ImplementationType?.Namespace=="TestingHosting.Platform.Telegram").ToArray())services.Remove(d);
            });
        });
        await using var scope=enabled.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await db.Database.MigrateAsync();
        var store=scope.ServiceProvider.GetRequiredService<TelegramStore>();
        var queue=scope.ServiceProvider.GetRequiredService<ITelegramOutbox>();
        // Unique synthetic positive IDs; only loopback PostgreSQL test fixture used by integration suite.
        var chat=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();var update=chat;
        using var client=enabled.CreateClient();
        string Json(long id,string type="private",long? sender=null)=>JsonSerializer.Serialize(new{update_id=id,message=new{chat=new{id=chat,type},from=new{id=sender??chat,is_bot=false},text="/test"}});
        async Task<HttpResponseMessage> Post(string data,string secret=Secret)
        {
            using var request=new HttpRequestMessage(HttpMethod.Post,"/api/telegram/webhook")
                { Content=new StringContent(data,Encoding.UTF8,"application/json") };
            request.Headers.Add("X-Telegram-Bot-Api-Secret-Token",secret);
            return await client.SendAsync(request);
        }
        using(var bad=await Post(Json(update),"incorrect"))Assert.Equal(HttpStatusCode.Unauthorized,bad.StatusCode);
        using(var group=await Post(Json(update+1,"group")))Assert.Equal(HttpStatusCode.OK,group.StatusCode);
        using(var foreign=await Post(Json(update+2,sender:chat+99)))Assert.Equal(HttpStatusCode.OK,foreign.StatusCode);
        using(var malformed=await Post("{"))Assert.Equal(HttpStatusCode.BadRequest,malformed.StatusCode);
        using(var huge=await Post(new string('x',TelegramTransport.MaximumBodyBytes+1)))Assert.Equal(HttpStatusCode.RequestEntityTooLarge,huge.StatusCode);
        using(var ok=await Post(Json(update)))Assert.Equal(HttpStatusCode.OK,ok.StatusCode);
        using(var repeat=await Post(Json(update)))Assert.Equal(HttpStatusCode.OK,repeat.StatusCode);
        Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."TelegramInbox" WHERE chat_id={chat}""").SingleAsync());
        var key=$"test:{chat}:one";
        // Handler failure after enqueue must roll back both the outbox entry and domain transaction.
        var fail=new ProbeHandler(queue,key,true);
        Assert.True(await store.ProcessOneAsync([fail],default));
        Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."TelegramOutbox" WHERE dedupe_key={key}""").SingleAsync());
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"TelegramInbox\" SET available_at=clock_timestamp()-interval '1 second' WHERE update_id={update}");
        Assert.True(await store.ProcessOneAsync([new ProbeHandler(queue,key,false)],default));
        Assert.Equal("processed",await db.Database.SqlQuery<string>($"""SELECT state AS "Value" FROM platform."TelegramInbox" WHERE update_id={update}""").SingleAsync());
        Assert.True(await db.Database.SqlQuery<bool>($"""SELECT payload IS NULL AS "Value" FROM platform."TelegramInbox" WHERE update_id={update}""").SingleAsync());
        Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."TelegramOutbox" WHERE dedupe_key={key}""").SingleAsync());
        var row=Assert.IsType<OutboxRow>(await store.ClaimAsync(default));Assert.Equal(key,row.DedupeKey);
        // Simulate crash after send but before acknowledgement. Expired lease is parked, not resent.
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"TelegramOutbox\" SET lease_until=clock_timestamp()-interval '1 second' WHERE id={row.Id}");
        await db.Database.ExecuteSqlRawAsync("UPDATE platform.\"TelegramDispatchState\" SET next_send_at=clock_timestamp()-interval '1 second' WHERE singleton=true");
        Assert.Null(await store.ClaimAsync(default));
        Assert.Equal("ambiguous",await db.Database.SqlQuery<string>($"""SELECT state AS "Value" FROM platform."TelegramOutbox" WHERE id={row.Id}""").SingleAsync());
        Assert.True(await db.Database.SqlQuery<bool>($"""SELECT body IS NULL AS "Value" FROM platform."TelegramOutbox" WHERE id={row.Id}""").SingleAsync());
        // Only remove this synthetic test fixture's rows. No shared domain tables are changed.
        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"TelegramInbox\" WHERE chat_id={chat}");
        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"TelegramOutbox\" WHERE chat_id={chat}");
    }
    private sealed class ProbeHandler(ITelegramOutbox outbox,string key,bool fail):ITelegramUpdateHandler
    {
        public async Task<bool> HandleAsync(TelegramUpdate update,CancellationToken ct)
        {
            await outbox.EnqueueAsync(update.ChatId,"Synthetic test",key,ct:ct);
            await outbox.EnqueueAsync(update.ChatId,"Synthetic test",key,ct:ct);
            if(fail)throw new InvalidOperationException("synthetic-rollback");
            return true;
        }
    }
}
