using System.Text.Json;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.IO.Compression;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
using C=TestingHosting.Platform.Practice.PracticeAuthorCorpusProof;
namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact] public async Task PracticeQaAuthorCorpusRegistrationOnlyThenExactImport()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=timeout.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-corpus-proof","qa-corpus-proof@example.invalid","owner");var south=await SeedAsync(factory,"qa-corpus-foreign","qa-corpus-foreign@example.invalid","owner");var w=north.WorkspaceId;
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=new AuthorPdfFixture(w);var dir=Directory.CreateTempSubdirectory("qa-author-corpus-relational-");
        try{
            var manifest=PracticeAuthorCorpusProofTests.Fixture();var path=Path.Combine(dir.FullName,"manifest.json");await File.WriteAllTextAsync(path,JsonSerializer.Serialize(manifest,PracticeOfficialFipiMembershipTests.Json),ct);var data=await PracticeImport.LoadAsync(path,ct);
            Assert.False(await C.RegisteredAsync(db,w,data,ct));Assert.False(await C.RegisteredAsync(db,south.WorkspaceId,data,ct));
            Assert.Equal("PRACTICE_AUTHOR_PDF_CORPUS_REGISTRATION_REQUIRED",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.ApplyAsync(db,store,w,data,0,ct))).Message);
            Task<int> Tasks()=>db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={w}""").SingleAsync(ct);
            Assert.Equal(0,await Tasks());Assert.Equal(0,store.Count);
            Assert.Equal("PRACTICE_IMPORT_OWNER_REVOKED",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>C.RegisterAsync(db,w,north.MembershipId,data,_=>Task.FromResult(false),ct))).Message);
            Assert.False(await C.RegisteredAsync(db,w,data,ct));
            // Same standard in-process authenticated HTTP harness as the existing owner tests.
            using var login=factory.CreateClient();async Task<string> Token(string slug,string email){using var reply=await LoginAsync(login,slug,email,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TestingHosting.Platform.IdentityAccess.TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TestingHosting.Platform.IdentityAccess.TeacherLoginResponse>(ct)).AccessToken;}
            var ownerToken=await Token("qa-corpus-proof","qa-corpus-proof@example.invalid");var foreignToken=await Token("qa-corpus-foreign","qa-corpus-foreign@example.invalid");
            var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
            var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});b.WebHost.UseTestServer();b.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=w.ToString("D")});
            b.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));b.Services.AddSingleton(TimeProvider.System);b.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
            b.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new(){ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,ValidateIssuerSigningKey=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
            b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});b.Services.AddSingleton<PracticeImportPlanSigner>();b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
            await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerImportEndpoints.Map(app);await app.StartAsync(ct);using var client=app.GetTestClient();
            using var zipped=new MemoryStream();using(var za=new ZipArchive(zipped,ZipArchiveMode.Create,true)){var entry=za.CreateEntry("manifest.json");using var sink=entry.Open();await sink.WriteAsync(await File.ReadAllBytesAsync(path,ct),ct);}var zip=zipped.ToArray();
            async Task<HttpResponseMessage> Post(string step,string? token,string? plan=null){using var req=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/import/"+step);req.Headers.Add("Origin",PracticeOwnerImportEndpoints.PrimarySite);if(token is not null)req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);if(plan is not null)req.Headers.Add("X-Practice-Plan",plan);using var form=new MultipartFormDataContent();form.Add(new ByteArrayContent(zip),"file","reviewed.zip");req.Content=form;return await client.SendAsync(req,ct);}
            using(var denied=await Post("plan",null))Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);using(var denied=await Post("plan",foreignToken))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
            string registrationToken;using(var plan=await Post("plan",ownerToken)){plan.EnsureSuccessStatusCode();using var pd=JsonDocument.Parse(await plan.Content.ReadAsStringAsync(ct));Assert.True(pd.RootElement.GetProperty("authorReviewRegistrationRequired").GetBoolean());registrationToken=pd.RootElement.GetProperty("plan").GetString()!;}
            using(var registration=await Post("apply",ownerToken,registrationToken)){registration.EnsureSuccessStatusCode();using var rd=JsonDocument.Parse(await registration.Content.ReadAsStringAsync(ct));Assert.True(rd.RootElement.GetProperty("authorReviewRegistered").GetBoolean());Assert.False(rd.RootElement.GetProperty("summary").GetProperty("alreadyCommitted").GetBoolean());}
            Assert.True(await C.RegisteredAsync(db,w,data,ct));Assert.True(await C.RegisterAsync(db,w,north.MembershipId,data,_=>Task.FromResult(true),ct));Assert.False(await C.RegisteredAsync(db,south.WorkspaceId,data,ct));
            Assert.Equal(0,await Tasks());Assert.Equal(0,store.Count);Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider IN ({C.RegistrationProvider},{C.CorpusProvider})""").SingleAsync(ct));
            var changed=manifest with{Tasks=[manifest.Tasks[0] with{Solutions=[new("Другой способ",manifest.Tasks[0].Solutions[0].Blocks)]}]};await File.WriteAllTextAsync(path,JsonSerializer.Serialize(changed,PracticeOfficialFipiMembershipTests.Json),ct);var other=await PracticeImport.LoadAsync(path,ct);Assert.NotEqual(data.Digest,other.Digest);Assert.False(await C.RegisteredAsync(db,w,other,ct));Assert.Equal("PRACTICE_AUTHOR_PDF_CORPUS_REGISTRATION_REQUIRED",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.ApplyAsync(db,store,w,other,0,ct))).Message);
            string publicationToken;using(var plan=await Post("plan",ownerToken)){plan.EnsureSuccessStatusCode();using var pd=JsonDocument.Parse(await plan.Content.ReadAsStringAsync(ct));Assert.False(pd.RootElement.GetProperty("authorReviewRegistrationRequired").GetBoolean());publicationToken=pd.RootElement.GetProperty("plan").GetString()!;}Assert.NotEqual(registrationToken,publicationToken);
            using(var publish=await Post("apply",ownerToken,publicationToken)){publish.EnsureSuccessStatusCode();using var pd=JsonDocument.Parse(await publish.Content.ReadAsStringAsync(ct));Assert.False(pd.RootElement.TryGetProperty("authorReviewRegistered",out _));Assert.Equal(1,pd.RootElement.GetProperty("summary").GetProperty("tasks").GetInt32());Assert.False(pd.RootElement.GetProperty("summary").GetProperty("alreadyCommitted").GetBoolean());}Assert.True((await PracticeImport.ApplyAsync(db,store,w,data,0,ct)).AlreadyCommitted);Assert.Equal(1,await Tasks());Assert.Equal(0,store.Count);
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={C.ReceiptProvider}""").SingleAsync(ct));Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND bank_id='mathstart-oge-2026'""").SingleAsync(ct));Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND bank_id='bank-zadach-fipi'""").SingleAsync(ct));
        }finally{dir.Delete(true);}
    }
}
