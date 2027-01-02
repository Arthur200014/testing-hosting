using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Telegram;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private sealed class FakeTelegramOAuth(RSA rsa):HttpMessageHandler
    {
        internal string Nonce="",Challenge="";internal long UserId=987654321;internal string Subject="synthetic-subject";
        internal int Calls;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct)
        {
            Assert.Equal("oauth.telegram.org",request.RequestUri!.Host);
            if(request.RequestUri.AbsolutePath=="/token")
            {
                Calls++;Assert.Equal(HttpMethod.Post,request.Method);Assert.Equal("Basic",request.Headers.Authorization?.Scheme);
                var form=QueryHelpers.ParseQuery("?"+await request.Content!.ReadAsStringAsync(ct));
                Assert.Equal("authorization_code",form["grant_type"].Single());Assert.Equal(Challenge,TelegramOidc.Challenge(form["code_verifier"].Single()!));
                Assert.Equal("https://tests.invalid/api/v1/telegram/auth/callback",form["redirect_uri"].Single());
                var now=DateTimeOffset.UtcNow;var key=new RsaSecurityKey(rsa){KeyId="qa"};
                var token=new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(TelegramOidc.Issuer,"123456789",new[]{
                    new Claim("sub",Subject),new Claim("id",UserId.ToString(),ClaimValueTypes.Integer64),new Claim("nonce",Nonce),
                    new Claim("iat",now.ToUnixTimeSeconds().ToString(),ClaimValueTypes.Integer64)},now.AddSeconds(-1).UtcDateTime,
                    now.AddMinutes(2).UtcDateTime,new SigningCredentials(key,SecurityAlgorithms.RsaSha256)));
                return new(HttpStatusCode.OK){Content=JsonContent.Create(new{id_token=token})};
            }
            Assert.Equal("/.well-known/jwks.json",request.RequestUri.AbsolutePath);
            var p=rsa.ExportParameters(false);
            return new(HttpStatusCode.OK){Content=JsonContent.Create(new{keys=new[]{new{kty="RSA",kid="qa",alg="RS256",use="sig",n=WebEncoders.Base64UrlEncode(p.Modulus!),e=WebEncoders.Base64UrlEncode(p.Exponent!)}}})};
        }
        // Same fake handler may serve several ephemeral OIDC HttpClients.
        protected override void Dispose(bool disposing) { }
    }

    [PracticeQaLoopbackFact]
    public async Task TelegramOidcBindingLoginAndUnlink()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable loopback database required.");
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"tg-qa-owner","tg-qa-owner@example.invalid","owner");
        var other=await SeedAsync(factory,"tg-qa-other","tg-qa-other@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Telegram synthetic pupil",true);
        const string code="TELEGRAM-SYNTHETIC-CODE";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("tg-qa-owner",out var w));Assert.True(hasher.TryNormalizeCode(code,out var c));
            (await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil)).CodeHash=hasher.Hash(w,c);await db.SaveChangesAsync();
        }
        using var rsa=RSA.Create(2048);using var oauth=new FakeTelegramOAuth(rsa);
        using var enabled=factory.WithWebHostBuilder(builder=>{
            builder.ConfigureAppConfiguration((_,cfg)=>cfg.AddInMemoryCollection(TelegramOidcContractTests.Config()));
            builder.ConfigureServices(services=>{
                // No real Telegram transport or background notification delivery in this relational auth test.
                foreach(var descriptor in services.Where(d=>d.ServiceType==typeof(IHostedService)&&d.ImplementationType?.Namespace=="TestingHosting.Platform.Telegram").ToList())services.Remove(descriptor);
                services.AddHttpClient(TelegramOidc.ClientName).ConfigurePrimaryHttpMessageHandler(()=>oauth);
            });
        });
        HttpClient Client()=>enabled.CreateClient(new WebApplicationFactoryClientOptions{BaseAddress=new Uri("https://tests.invalid"),AllowAutoRedirect=false,HandleCookies=true});
        HttpClient Browser(){var c=Client();c.DefaultRequestHeaders.Add("Origin","https://tests.invalid");c.DefaultRequestHeaders.Add("Sec-Fetch-Site","same-origin");return c;}
        async Task<string> Start(HttpClient client,string path,object? body=null)
        {
            using var result=await client.PostAsJsonAsync(path,body??new{});result.EnsureSuccessStatusCode();
            var uri=new Uri((await result.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("url").GetString()!);
            var parameters=QueryHelpers.ParseQuery(uri.Query);oauth.Nonce=parameters["nonce"].Single()!;oauth.Challenge=parameters["code_challenge"].Single()!;
            Assert.Equal("openid profile",parameters["scope"].Single());Assert.Equal("S256",parameters["code_challenge_method"].Single());
            return "/api/v1/telegram/auth/callback?state="+parameters["state"].Single()+"&code=synthetic-code";
        }
        async Task<TeacherLoginResponse> PasswordLogin(HttpClient client,string slug,string email)
        {
            using var result=await client.PostAsJsonAsync("/api/v1/teacher-sessions",new{workspace=slug,email,password=Password,persistent=true});result.EnsureSuccessStatusCode();
            return (await result.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
        }
        using var ownerBrowser=Browser();using var unrelated=Browser();using var newBrowser=Browser();
        var original=await PasswordLogin(ownerBrowser,"tg-qa-owner","tg-qa-owner@example.invalid");ownerBrowser.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",original.AccessToken);
        var otherSession=await PasswordLogin(unrelated,"tg-qa-other","tg-qa-other@example.invalid");unrelated.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",otherSession.AccessToken);
        var callback=await Start(ownerBrowser,"/api/v1/teacher/telegram/account/link");
        // A copied callback URL without the original browser challenge cannot bind anything.
        var before=oauth.Calls;using(var wrong=await newBrowser.GetAsync(callback))Assert.Equal(HttpStatusCode.BadRequest,wrong.StatusCode);Assert.Equal(before,oauth.Calls);
        using(var success=await ownerBrowser.GetAsync(callback)){Assert.Equal(HttpStatusCode.Found,success.StatusCode);Assert.Contains("telegram=linked",success.Headers.Location!.OriginalString);}
        using(var replay=await ownerBrowser.GetAsync(callback))Assert.Equal(HttpStatusCode.BadRequest,replay.StatusCode);Assert.Equal(before+1,oauth.Calls);
        // Existing Telegram ID cannot be rebound to a different authenticated TAS account.
        var conflictPath=await Start(unrelated,"/api/v1/teacher/telegram/account/link");
        using(var denied=await unrelated.GetAsync(conflictPath))Assert.Contains("telegram=conflict",denied.Headers.Location!.OriginalString);
        var direct="/board-pilot/cabinet/teacher.html?tas-view=lessons";
        var login=await Start(newBrowser,"/api/v1/telegram/auth/login/teacher",new{returnPath=direct});
        using(var done=await newBrowser.GetAsync(login))Assert.Equal(direct,done.Headers.Location!.OriginalString);
        var restored=(await newBrowser.GetFromJsonAsync<TeacherLoginResponse>("/api/v1/teacher-sessions/current"))!;
        Assert.Equal(owner.TeacherId,restored.TeacherId);Assert.Equal(owner.WorkspaceId,restored.WorkspaceId);
        // Direct bot claims are not a second account; they must match exact TAS identity and be revocable.
        string? pendingKey=null;
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();using var tx=await db.Database.BeginTransactionAsync();
            var links=scope.ServiceProvider.GetRequiredService<TelegramAccountLinks>();var principal=await links.ResolvePrincipalAsync(oauth.UserId,CancellationToken.None);
            Assert.NotNull(principal);Assert.Equal(owner.TeacherId.ToString(),principal.FindFirstValue("sub"));Assert.Equal(owner.WorkspaceId.ToString(),principal.FindFirstValue("workspace_id"));
            Assert.Null(await links.ResolvePrincipalAsync(oauth.UserId,CancellationToken.None,DateTimeOffset.UnixEpoch));
            pendingKey="teacher:"+Guid.Parse(principal.FindFirstValue("jti")!).ToString("N")+":990123";
            await scope.ServiceProvider.GetRequiredService<ITelegramOutbox>().EnqueueAsync(oauth.UserId,"synthetic",pendingKey,ct:CancellationToken.None);
            await tx.CommitAsync();
        }
        using(var removed=await ownerBrowser.PostAsJsonAsync("/api/v1/teacher/telegram/account/unlink",new{}))removed.EnsureSuccessStatusCode();
        using(var revoked=await newBrowser.GetAsync("/api/v1/teacher-sessions/current"))Assert.Equal(HttpStatusCode.NoContent,revoked.StatusCode);
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal("canceled",await db.Database.SqlQuery<string>($"SELECT state AS \"Value\" FROM platform.\"TelegramOutbox\" WHERE dedupe_key={pendingKey}").SingleAsync());
            Assert.False(await scope.ServiceProvider.GetServices<ITelegramOutboundPolicy>().OfType<TelegramLinkedOutboundPolicy>().Single().CanSendAsync(oauth.UserId,pendingKey!,CancellationToken.None));
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"TelegramOutbox\" WHERE dedupe_key={pendingKey}");
        }
        // Student uses exactly its existing membership; no new student is created by Telegram sign-in.
        oauth.UserId=987654322;oauth.Subject="synthetic-pupil-subject";
        using var learner=Browser();using var pupilNew=Browser();
        using(var signed=await learner.PostAsJsonAsync("/api/v1/student-sessions",new{workspace="tg-qa-owner",code,persistent=true}))
        {signed.EnsureSuccessStatusCode();learner.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await signed.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken);}
        var pupilCallback=await Start(learner,"/api/v1/student/telegram/account/link");
        using(var joined=await learner.GetAsync(pupilCallback))Assert.Contains("telegram=linked",joined.Headers.Location!.OriginalString);
        var pupilTarget="/board-pilot/cabinet/student.html#practice";
        var pupilLogin=await Start(pupilNew,"/api/v1/telegram/auth/login/student",new{returnPath=pupilTarget});
        using(var done=await pupilNew.GetAsync(pupilLogin))Assert.Equal(pupilTarget,done.Headers.Location!.OriginalString);
        var student=(await pupilNew.GetFromJsonAsync<StudentSessionResponse>("/api/v1/student-sessions/current"))!;
        Assert.Equal(owner.WorkspaceId,student.Student.WorkspaceId);
        await using(var scope=enabled.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();Assert.Equal(1,await db.Students.CountAsync());Assert.Equal(2,await db.TeacherUsers.CountAsync());
            Assert.Equal(pupil,await db.Database.SqlQuery<Guid>($"SELECT membership_id AS \"Value\" FROM platform.\"TelegramAccountLinks\" WHERE telegram_user_id={oauth.UserId}").SingleAsync());
        }
    }
}
