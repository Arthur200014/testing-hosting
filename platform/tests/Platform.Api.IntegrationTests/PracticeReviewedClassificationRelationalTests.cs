using System.Text.Json;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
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
using M=TestingHosting.Platform.Practice.PracticeReviewedClassification;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaReviewedClassificationAtomicClonePreservesContentBanksVariantsAndAliases()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-classification-north","qa-classification-north@example.invalid","owner");
        var south=await SeedAsync(factory,"qa-classification-south","qa-classification-south@example.invalid","owner");
        _=await SeedAsync(factory,"qa-classification-teacher","qa-classification-teacher@example.invalid","teacher");
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
        var w=north.WorkspaceId;var provider="qa-classification";var exam="ЕГЭ (профильный уровень)";var subject="Математика";
        var sourceId="qa-one";var secondSource="qa-two";var secondId=PracticeImport.StableId(w,provider,"task",secondSource);var id=PracticeImport.StableId(w,provider,"task",sourceId);var southId=PracticeImport.StableId(south.WorkspaceId,provider,"task",sourceId);
        var directory=Directory.CreateTempSubdirectory("qa-classification-");
        try
        {
            var fixture=new PracticeImportTask(sourceId,"https://example.invalid/tasks/qa-only",exam,subject,4,"Вероятность","", "qa-family",null,
                [new("qa-bank","QA bank","https://example.invalid/source",2026)], [new("text","Synthetic condition",null,null,null,null)],new("exact",["6"],null),
                [new("QA solution",[new("text","Synthetic solution",null,null,null,null)])], [new(exam,subject,4,"Теория вероятностей",""),new(exam,subject,4,"Начала теории вероятностей","Комбинаторная вероятность")],null,null,null);
            var manifest=new PracticeImportManifest(1,new(provider,"fixture"),[fixture,fixture with{SourceId=secondSource}],[],[new("qa-variant","Synthetic pinned",exam,subject,[sourceId],"qa-bank",2026,null,null,null,null,null)],[],null,null);
            // Pre-create actual bank title because source and variant both refer to it.
            var file=Path.Combine(directory.FullName,"manifest.json");await File.WriteAllTextAsync(file,JsonSerializer.Serialize(manifest,new JsonSerializerOptions(JsonSerializerDefaults.Web)),ct);
            foreach(var tenant in new[]{w,south.WorkspaceId})
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({tenant},'qa-bank','QA bank')",ct);
                await PracticeImport.ApplyAsync(db,store,tenant,await PracticeImport.LoadAsync(file,ct),0,ct);
            }
            // Synthetic link only: metadata clone must not access the object store.
            var asset=new string('b',64);await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeAssets\"(workspace_id,id,sha256,media_type,size_bytes) VALUES({w},{asset},{asset},'image/png',1)",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeTaskAssets\"(workspace_id,task_id,revision,asset_id) VALUES({w},{id},1,{asset})",ct);
            async Task<int> Rev(Guid workspace,Guid task)=>await db.Database.SqlQuery<int>($"SELECT latest_revision AS \"Value\" FROM platform.\"PracticeTasks\" WHERE workspace_id={workspace} AND id={task}").SingleAsync(ct);
            async Task<string> Digest(Guid workspace,Guid task)=>await db.Database.SqlQuery<string>($"SELECT r.content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" r JOIN platform.\"PracticeTasks\" t ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision) WHERE t.workspace_id={workspace} AND t.id={task}").SingleAsync(ct);
            var prior=await Digest(w,id);var alias=new M.Taxonomy(exam,subject,4,"Вероятность","");var canonical=alias with {Topic="Теория вероятностей"};var retained=new M.Taxonomy(exam,subject,4,"Начала теории вероятностей","Комбинаторная вероятность");
            var review=new M.Assessment(M.Rubric,"Средний",new(2,1,1,0),null,null,"Review of synthetic task","Synthetic reviewer");
            var entry=new M.Edit(id,1,prior,provider,sourceId,null,review,[new(alias,canonical)]);var request=new M.Request(M.Schema,[entry]);
            Assert.Equal("PRACTICE_CLASSIFICATION_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>M.ReadPlanAsync(db,w,new(M.Schema,[entry with{TaskId=southId}]),ct))).Message);
            Assert.Equal("PRACTICE_CLASSIFICATION_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>M.ReadPlanAsync(db,w,new(M.Schema,[entry,entry with{TaskId=Guid.NewGuid()}]),ct))).Message);
            var dry=Assert.Single(await M.ReadPlanAsync(db,w,request,ct));Assert.Equal(1,await Rev(w,id));Assert.Equal(2,dry.Classifications.Length);
            Assert.Contains(canonical,dry.Classifications);Assert.Contains(retained,dry.Classifications);
            // Exercise the real primary-bound owner HTTP surface with the same
            // authentication and PostgreSQL identity locks as production, on the
            // existing disposable test fixture only, no test admission override.
            var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
            using var login=factory.CreateClient();async Task<string> Token(string workspace,string account){using var reply=await LoginAsync(login,workspace,account,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct)).AccessToken;}
            var ownerToken=await Token("qa-classification-north","qa-classification-north@example.invalid");var foreignToken=await Token("qa-classification-south","qa-classification-south@example.invalid");var teacherToken=await Token("qa-classification-teacher","qa-classification-teacher@example.invalid");
            var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});b.WebHost.UseTestServer();b.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=w.ToString("D")});
            b.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));b.Services.AddSingleton(TimeProvider.System);b.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
            b.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new(){ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,ValidateIssuerSigningKey=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
            b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});b.Services.AddSingleton<PracticeImportPlanSigner>();
            b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
            await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerBankMetadataEndpoints.Map(app);await app.StartAsync(ct);using var client=app.GetTestClient();
            async Task<HttpResponseMessage> Post(string step,object body,string? auth,string? origin=null)
            {
                using var msg=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/bank-metadata/classification/"+step){Content=new ByteArrayContent(JsonSerializer.SerializeToUtf8Bytes(body,M.Json))};
                msg.Content.Headers.ContentType=new MediaTypeHeaderValue("application/json");msg.Headers.Add("Origin",origin??PracticeOwnerImportEndpoints.PrimarySite);if(auth is not null)msg.Headers.Authorization=new AuthenticationHeaderValue("Bearer",auth);return await client.SendAsync(msg,ct);
            }
            foreach(var (auth,status) in new(string?,HttpStatusCode)[]{(null,HttpStatusCode.Unauthorized),(foreignToken,HttpStatusCode.Forbidden),(teacherToken,HttpStatusCode.Forbidden)}){using var denied=await Post("plan",request,auth);Assert.Equal(status,denied.StatusCode);}
            using(var denied=await Post("plan",request,ownerToken,"https://example.invalid"))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
            using(var denied=await Post("apply",new{request,plan="bad"},ownerToken))Assert.Equal(HttpStatusCode.Conflict,denied.StatusCode);
            var secondEntry=entry with{TaskId=secondId,SourceId=secondSource,ExpectedDigest=await Digest(w,secondId)};var aggregate=new M.Request(M.Schema,[entry,secondEntry]);
            async Task<string> PlanToken(M.Request r){using var response=await Post("plan",r,ownerToken);response.EnsureSuccessStatusCode();var raw=await response.Content.ReadAsStringAsync(ct);Assert.DoesNotContain("Synthetic condition",raw);Assert.DoesNotContain("Synthetic solution",raw);using var doc=JsonDocument.Parse(raw);return doc.RootElement.GetProperty("plan").GetString()!;}
            var aggregateToken=await PlanToken(aggregate);var singleToken=await PlanToken(request);Assert.Equal(1,await Rev(w,id));Assert.Equal(1,await Rev(w,secondId));
            using(var applied=await Post("apply",new{request,plan=singleToken},ownerToken)){applied.EnsureSuccessStatusCode();using var doc=JsonDocument.Parse(await applied.Content.ReadAsByteArrayAsync(ct));Assert.False(doc.RootElement.GetProperty("alreadyCommitted").GetBoolean());}
            using(var replay=await Post("apply",new{request,plan=singleToken},ownerToken)){replay.EnsureSuccessStatusCode();using var doc=JsonDocument.Parse(await replay.Content.ReadAsByteArrayAsync(ct));Assert.True(doc.RootElement.GetProperty("alreadyCommitted").GetBoolean());}
            using(var stale=await Post("apply",new{request=aggregate,plan=aggregateToken},ownerToken))Assert.Equal(HttpStatusCode.Conflict,stale.StatusCode);
            Assert.Equal(1,await Rev(w,secondId));
            // Deliberately corrupt a synthetic receipt with no corresponding ledger.
            var forgedRequest=new M.Request(M.Schema,[secondEntry]);var forgedDigest=M.Hash(new{kind=M.Schema,request=forgedRequest});var forgedSnapshot=new string('d',64);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeImportReceipts\"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{M.ReceiptProvider},{forgedDigest},{forgedSnapshot},{DateTimeOffset.UtcNow})",ct);
            using(var forged=await Post("plan",forgedRequest,ownerToken)){Assert.Equal(HttpStatusCode.Conflict,forged.StatusCode);Assert.Contains("PRACTICE_CLASSIFICATION_RECEIPT_MISMATCH",await forged.Content.ReadAsStringAsync(ct));}
            Assert.Equal(1,await Rev(w,secondId));
            Assert.Equal(2,await Rev(w,id));Assert.Equal(1,await Rev(south.WorkspaceId,southId));Assert.Equal(dry.Change.NewDigest,await Digest(w,id));
            Assert.Equal("PRACTICE_CLASSIFICATION_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>M.ReadPlanAsync(db,w,request,ct))).Message);
            Assert.True(await db.Database.SqlQuery<bool>($"""
                SELECT ((to_jsonb(a)-'revision'-'content_digest'-'topic'-'subtopic'-'difficulty')=(to_jsonb(b)-'revision'-'content_digest'-'topic'-'subtopic'-'difficulty'))
                AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision'))
                AND EXISTS(SELECT 1 FROM platform."PracticeTaskAssets" z WHERE z.workspace_id={w} AND z.task_id={id} AND z.revision=2 AND z.asset_id={asset})
                AND EXISTS(SELECT 1 FROM platform."PracticeTaskBanks" q WHERE q.workspace_id={w} AND q.task_id={id} AND q.revision=2 AND q.bank_id='qa-bank' AND q.source_ref='https://example.invalid/source' AND q.year=2026)
                AND EXISTS(SELECT 1 FROM platform."PracticeTaskClassifications" z WHERE z.workspace_id={w} AND z.task_id={id} AND z.revision=1 AND z.topic='Вероятность')
                AND NOT EXISTS(SELECT 1 FROM platform."PracticeTaskClassifications" z WHERE z.workspace_id={w} AND z.task_id={id} AND z.revision=2 AND z.topic='Вероятность')
                AND b.difficulty='Средний' AS "Value"
                FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                WHERE a.workspace_id={w} AND a.task_id={id} AND a.revision=1 AND b.revision=2
                """).SingleAsync(ct));
            var variant=PracticeImport.StableId(w,provider,"variant","qa-variant");
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT revision AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant}").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."PracticeReviewedClassificationEvents" WHERE workspace_id={w} AND task_id={id} AND revision=2 AND previous_digest={prior}
                  AND evidence->'assessment'->>'method'={M.Rubric} AND evidence->'mappings'->0->'from'->>'topic'='Вероятность'
                """).SingleAsync(ct));
            Assert.Equal("PRACTICE_IMPORT_REVIEWED_CLASSIFICATION_EXISTS",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>M.RequireOrdinaryImportPreservationAsync(db,w,provider,[fixture],ct))).Message);
            // Rollback a newly prepared second taxonomy-only revision after cloning.
            var edit2=entry with{ExpectedRevision=2,ExpectedDigest=await Digest(w,id),ExpectedDifficulty="Средний",Assessment=null,Mappings=[new(retained,retained with{Topic="Теория вероятностей"})]};
            var plan2=Assert.Single(await M.ReadPlanAsync(db,w,new(M.Schema,[edit2]),ct));
            await using(var tx=await db.Database.BeginTransactionAsync(ct)){await M.CloneAsync(db,w,north.MembershipId,plan2,M.Hash(edit2),DateTimeOffset.UtcNow,ct);await tx.RollbackAsync(ct);}
            Assert.Equal(2,await Rev(w,id));
        }
        finally{directory.Delete(true);}
    }
}
