using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
using F=TestingHosting.Platform.Practice.PracticeOfficialFipiMembership;
using T=TestingHosting.Platform.IntegrationTests.PracticeOfficialFipiMembershipTests;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaOfficialFipiMembershipAtomicClone()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-fipi-member","qa-fipi-member@example.invalid","owner");var foreign=await SeedAsync(factory,"qa-fipi-foreign","qa-fipi-foreign@example.invalid","owner");
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var w=north.WorkspaceId;var provider="qa-fipi-source";var sourceId="qa-one";var id=PracticeImport.StableId(w,provider,"task",sourceId);
        var dir=Directory.CreateTempSubdirectory("qa-official-fipi-");
        try
        {
            var task=new PracticeImportTask(sourceId,"https://example.invalid/tasks/qa-only",F.Exam,F.Subject,6,"Уравнения","",null,"Средний",[new("qa-bank","QA bank","https://example.invalid/source",2026)], [new("text","Найдите значение выражения 15+8.",null,null,null,null)],new("exact",["23"],null),[new("QA solution",[new("text","Ответ: 23",null,null,null,null)])],null,null,null,null);
            var manifest=new PracticeImportManifest(1,new(provider,"fixture"),[task],[],[new("qa-variant","Synthetic pinned",F.Exam,F.Subject,[sourceId],"qa-bank",2026,null,null,null,null,null)],[],null,null);
            var filename=Path.Combine(dir.FullName,"manifest.json");await File.WriteAllTextAsync(filename,JsonSerializer.Serialize(manifest,T.Json),ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'qa-bank','QA bank'),({w},{F.BankId},{F.Title})",ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(filename,ct),0,ct);
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var statement=await db.Database.SqlQuery<string>($"SELECT statement::text AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var selection=T.Selection(id,provider,sourceId,digest,statement);var bundle=T.Bundle(w,[selection]);var alternate=T.Bundle(w,[selection with{ReviewNote="Alternate exact review"}]);
            async Task<int> Revision()=>await db.Database.SqlQuery<int>($"SELECT latest_revision AS \"Value\" FROM platform.\"PracticeTasks\" WHERE workspace_id={w} AND id={id}").SingleAsync(ct);
            var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));using var login=factory.CreateClient();async Task<string> Token(string workspace,string account){using var reply=await LoginAsync(login,workspace,account,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct)).AccessToken;}
            var ownerToken=await Token("qa-fipi-member","qa-fipi-member@example.invalid");var foreignToken=await Token("qa-fipi-foreign","qa-fipi-foreign@example.invalid");
            var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});b.WebHost.UseTestServer();b.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=w.ToString("D")});
            b.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));b.Services.AddSingleton(TimeProvider.System);b.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
            b.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new(){ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,ValidateIssuerSigningKey=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
            b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});b.Services.AddSingleton<PracticeImportPlanSigner>();b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
            await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerBankMetadataEndpoints.Map(app);await app.StartAsync(ct);using var client=app.GetTestClient();
            async Task<HttpResponseMessage> Post(bool apply,byte[] archive,string? token,string? plan=null)
            {
                using var msg=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/bank-metadata/"+(apply?"apply":"plan")){Content=new ByteArrayContent(archive)};msg.Content.Headers.ContentType=new MediaTypeHeaderValue("application/zip");msg.Headers.Add("Origin",PracticeOwnerImportEndpoints.PrimarySite);if(token is not null)msg.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);if(plan is not null)msg.Headers.Add("X-Practice-Plan",plan);return await client.SendAsync(msg,ct);
            }
            using(var denied=await Post(false,bundle,null))Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);
            using(var denied=await Post(false,bundle,foreignToken))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
            using(var reject=await Post(true,bundle,ownerToken,"forged"))Assert.Equal(HttpStatusCode.Conflict,reject.StatusCode);
            async Task<string> Plan(byte[] bytes){using var reply=await Post(false,bytes,ownerToken);var body=await reply.Content.ReadAsStringAsync(ct);Assert.True(reply.IsSuccessStatusCode,body);using var doc=JsonDocument.Parse(body);Assert.False(doc.RootElement.GetProperty("result").GetProperty("alreadyCommitted").GetBoolean());return doc.RootElement.GetProperty("plan").GetString()!;}
            var plan=await Plan(bundle);var alternatePlan=await Plan(alternate);Assert.Equal(1,await Revision());
            using(var mismatch=await Post(true,alternate,ownerToken,plan))Assert.Equal(HttpStatusCode.Conflict,mismatch.StatusCode);
            using(var good=await Post(true,bundle,ownerToken,plan)){var body=await good.Content.ReadAsStringAsync(ct);Assert.True(good.IsSuccessStatusCode,body);using var doc=JsonDocument.Parse(body);var change=Assert.Single(doc.RootElement.GetProperty("result").GetProperty("changes").EnumerateArray());Assert.Equal(2,change.GetProperty("newRevision").GetInt32());Assert.False(change.GetProperty("evidence")[0].GetProperty("privateContentReviewed").GetBoolean());Assert.False(change.GetProperty("evidence")[0].GetProperty("historicalImportOriginVerified").GetBoolean());}
            using(var replay=await Post(true,bundle,ownerToken,plan)){var body=await replay.Content.ReadAsStringAsync(ct);Assert.True(replay.IsSuccessStatusCode,body);using var doc=JsonDocument.Parse(body);Assert.True(doc.RootElement.GetProperty("result").GetProperty("alreadyCommitted").GetBoolean());}
            using(var stale=await Post(true,alternate,ownerToken,alternatePlan))Assert.Equal(HttpStatusCode.Conflict,stale.StatusCode);
            Assert.Equal(2,await Revision());var refUrl=F.Reference(selection.OfficialSourceId);
            Assert.True(await db.Database.SqlQuery<bool>($"""SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest')) AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AND EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE m.workspace_id={w} AND m.task_id={id} AND m.revision=2 AND m.bank_id='qa-bank') AND EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE m.workspace_id={w} AND m.task_id={id} AND m.revision=2 AND m.bank_id={F.BankId} AND m.source_ref={refUrl}) AND NOT EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE m.workspace_id={w} AND m.task_id={id} AND m.revision=1 AND m.bank_id={F.BankId}) AS "Value" FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id) JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision) JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision) WHERE a.workspace_id={w} AND a.task_id={id} AND a.revision=1 AND b.revision=2 """).SingleAsync(ct));
            var variant=PracticeImport.StableId(w,provider,"variant","qa-variant");Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT revision AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant}").SingleAsync(ct));
            Assert.Equal("PRACTICE_FIPI_MEMBERSHIP_AMBIGUOUS_SOURCE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>F.RequireNoOfficialAliasImport(db,w,"fipi-official",[task with{SourceId="fipi:"+selection.OfficialSourceId}],ct))).Message);
        }
        finally{dir.Delete(true);}
    }
}
