using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Telegram;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task TelegramTeacherPrivateClassCreationVisibleOnSiteAndReplaySafe()
    {
        RequireHttpWriteTestDatabase();
        await using(var migration=factory.Services.CreateAsyncScope())
            await migration.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync();
        var name="telegram-teacher-"+Guid.NewGuid().ToString("N")[..10];
        var owner=await SeedAsync(factory,name,name+"@example.invalid","owner");
        var second=await SeedAsync(factory,name+"-other",name+"-other@example.invalid","owner");
        const string prefix="123456789";
        using var enabled=factory.WithWebHostBuilder(b=>
        {
            b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(new Dictionary<string,string?>
            {
                ["Telegram:BotUsername"]="tas_platform_bot",["Telegram:BotToken"]=prefix+":TEST_ONLY_NOT_A_REAL_TELEGRAM_BOT_TOKEN",
                ["Telegram:WebhookSecret"]="test-only-not-telegram-webhook-secret-1234",
                ["Telegram:PublicBaseUrl"]="https://tests.invalid",["Telegram:Oidc:ClientId"]=prefix,
                ["Telegram:Oidc:ClientSecret"]="synthetic-not-an-oidc-secret"
            }));
            b.ConfigureTestServices(services=>
            {
                // No provider calls from any Telegram background worker. Drive the real dispatcher manually.
                foreach(var d in services.Where(d=>d.ServiceType==typeof(IHostedService)&&
                    d.ImplementationType?.Name.StartsWith("Telegram",StringComparison.Ordinal)==true).ToArray())services.Remove(d);
            });
        });
        using var browser=enabled.CreateClient();
        var uid=Random.Shared.NextInt64(10_000_000_001,90_000_000_000);
        var firstUpdate=Random.Shared.NextInt64(1_000_000_000_001,9_000_000_000_000);
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var created=DateTimeOffset.UtcNow.AddMinutes(-1);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TelegramAccountLinks"(telegram_user_id,oidc_subject,role,account_id,membership_id,workspace_id,created_at,teacher_membership_id)
                VALUES({uid},{name},'teacher',{owner.TeacherId},{owner.MembershipId},{owner.WorkspaceId},{created},{owner.MembershipId})
                """);
        }
        async Task Dispatch(long update,string? text,string? callback)
        {
            await using var scope=enabled.Services.CreateAsyncScope();
            var store=scope.ServiceProvider.GetRequiredService<TelegramStore>();
            var actor=new{id=uid,is_bot=false};
            var chat=new{id=uid,type="private"};
            var payload=callback is null?JsonSerializer.Serialize(new{update_id=update,message=new{from=actor,chat,text}}):
                JsonSerializer.Serialize(new{update_id=update,callback_query=new{id="synthetic"+update,from=actor,data=callback,message=new{chat}}});
            using var json=JsonDocument.Parse(payload);
            var incoming=Assert.IsType<TelegramUpdate>(TelegramUpdate.Read(json.RootElement));
            await store.AcceptAsync(incoming,default);
            await store.ProcessOneAsync(scope.ServiceProvider.GetServices<ITelegramUpdateHandler>(),default);
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal("processed",await db.Database.SqlQuery<string>($"""
                SELECT state AS "Value" FROM platform."TelegramInbox" WHERE update_id={update}
                """).SingleAsync());
        }
        var classTitle="Synthetic class "+name;
        await Dispatch(firstUpdate,null,"t:new:i");
        await Dispatch(firstUpdate+1,classTitle,null);
        Guid nonce;
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            nonce=await db.Database.SqlQuery<Guid>($"""SELECT nonce AS "Value" FROM platform."TelegramTeacherDialogs" WHERE telegram_user_id={uid} AND flow='create-confirm'""").SingleAsync();
            Assert.False(await db.TeacherClasses.AnyAsync(c=>c.WorkspaceId==owner.WorkspaceId&&c.Title==classTitle));
        }
        using var login=await LoginAsync(browser,name,name+"@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        var session=Assert.IsType<TeacherLoginResponse>(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>());
        browser.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);
        using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var broker=enabled.Services.GetRequiredService<TelegramCabinetSignals>();
        var wrongKey=new CabinetSyncRecipient("teacher",second.WorkspaceId,second.MembershipId);
        var wrongChannel=broker.Subscribe(wrongKey)!;
        using var before=await browser.GetAsync("/api/v1/teacher/telegram/sync/revision");
        Assert.Equal("0",JsonDocument.Parse(await before.Content.ReadAsStringAsync()).RootElement.GetProperty("revision").GetString());
        using var stream=await browser.GetAsync("/api/v1/teacher/telegram/sync/events",HttpCompletionOption.ResponseHeadersRead,deadline.Token);
        stream.EnsureSuccessStatusCode();Assert.Equal("text/event-stream",stream.Content.Headers.ContentType?.MediaType);
        using var streamReader=new StreamReader(await stream.Content.ReadAsStreamAsync(deadline.Token));
        Assert.Equal(": ready",await streamReader.ReadLineAsync(deadline.Token));
        Assert.Equal("",await streamReader.ReadLineAsync(deadline.Token));
        await Dispatch(firstUpdate+2,null,"t:ok:"+nonce.ToString("N"));
        Assert.Equal("data: changed",await streamReader.ReadLineAsync(deadline.Token));
        Assert.False(wrongChannel.Reader.TryRead(out _));broker.Unsubscribe(wrongKey,wrongChannel);
        // Both Telegram redelivery and a second fresh press of a stale confirmation must be harmless.
        await Dispatch(firstUpdate+2,null,"t:ok:"+nonce.ToString("N"));
        await Dispatch(firstUpdate+3,null,"t:ok:"+nonce.ToString("N"));
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.TeacherClasses.CountAsync(c=>c.WorkspaceId==owner.WorkspaceId&&c.Title==classTitle));
            Assert.False(await db.TeacherClasses.AnyAsync(c=>c.WorkspaceId==second.WorkspaceId&&c.Title==classTitle));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."TelegramOutbox" WHERE chat_id={uid} AND dedupe_key LIKE {"teacher:%:"+(firstUpdate+2)}
                """).SingleAsync());
        }
        using var revised=await browser.GetAsync("/api/v1/teacher/telegram/sync/revision");
        revised.EnsureSuccessStatusCode();Assert.Equal("1",JsonDocument.Parse(await revised.Content.ReadAsStringAsync()).RootElement.GetProperty("revision").GetString());
        using var foreignBrowser=enabled.CreateClient();
        using var noAuth=await foreignBrowser.GetAsync("/api/v1/teacher/telegram/sync/revision");Assert.Equal(System.Net.HttpStatusCode.Unauthorized,noAuth.StatusCode);
        using var noAuthStream=await foreignBrowser.GetAsync("/api/v1/teacher/telegram/sync/events");Assert.Equal(System.Net.HttpStatusCode.Unauthorized,noAuthStream.StatusCode);
        using var wrongRole=await browser.GetAsync("/api/v1/student/telegram/sync/revision");Assert.Equal(System.Net.HttpStatusCode.Forbidden,wrongRole.StatusCode);
        using var wrongRoleStream=await browser.GetAsync("/api/v1/student/telegram/sync/events");Assert.Equal(System.Net.HttpStatusCode.Forbidden,wrongRoleStream.StatusCode);
        using var foreignLogin=await LoginAsync(foreignBrowser,name+"-other",name+"-other@example.invalid",Password);
        foreignLogin.EnsureSuccessStatusCode();var foreignSession=Assert.IsType<TeacherLoginResponse>(await foreignLogin.Content.ReadFromJsonAsync<TeacherLoginResponse>());
        foreignBrowser.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",foreignSession.AccessToken);
        using var otherRevision=await foreignBrowser.GetAsync("/api/v1/teacher/telegram/sync/revision");
        otherRevision.EnsureSuccessStatusCode();Assert.Equal("0",JsonDocument.Parse(await otherRevision.Content.ReadAsStringAsync()).RootElement.GetProperty("revision").GetString());
        using var visible=await browser.GetAsync("/api/v1/teacher/classes");
        visible.EnsureSuccessStatusCode();
        Assert.Contains(classTitle,await visible.Content.ReadAsStringAsync());
        // Revoke the already-open stream's exact teacher session. A later hint
        // must never be delivered even before JWT expiration.
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.TeacherSessions.Where(s=>s.MembershipId==owner.MembershipId&&s.RevokedAt==null)
                .ExecuteUpdateAsync(setters=>setters.SetProperty(s=>s.RevokedAt,DateTimeOffset.UtcNow));
        }
        broker.Publish([new("teacher",owner.WorkspaceId,owner.MembershipId)]);
        Assert.Equal("",await streamReader.ReadLineAsync(deadline.Token)); // trailing blank from prior hint
        Assert.Null(await streamReader.ReadLineAsync(deadline.Token));
        using var revoked=await browser.GetAsync("/api/v1/teacher/telegram/sync/revision");
        Assert.Equal(System.Net.HttpStatusCode.Forbidden,revoked.StatusCode);
        deadline.Cancel();
        // Clear only generated Telegram queue/link rows: leave all educational records as the test's evidence.
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"TelegramOutbox\" WHERE chat_id={uid}");
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"TelegramInbox\" WHERE chat_id={uid}");
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"TelegramAccountLinks\" WHERE telegram_user_id={uid}");
        }
    }
}
