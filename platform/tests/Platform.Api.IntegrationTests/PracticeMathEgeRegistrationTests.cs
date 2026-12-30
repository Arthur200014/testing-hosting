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
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeMathEgeRegistrationTests
{
    internal static PracticeMathEgeRegistration.PublicCandidate ReviewedCandidate()=>new(Guid.Parse("1f92d788-47c6-8f71-3e1f-2e063d106209"),1,"43239abf5fa499d7b5a092dd491868c915416df40bf992d029edebfa2bac65e8","bank-zadach-pdf","pdf:1fcc43f6f0bf38868191689df9f4756223ca2b0f93162a6effea827167c47999:34","https://bank-zadach.ru/tasks/4193db0b-64a5-4291-90c2-395661c3b8d7","ЕГЭ (профильный уровень)","Математика",7,"Вычисления и преобразования","Логарифмы","c4f284873cebefd9c7e066ff7fd9149fc906702d6df2fa292d9af63ade979395",true);
    [Theory]
    [InlineData("bank-zadach-mathege",null)]
    [InlineData("BANK-ZADACH-MATHEGE",null)]
    [InlineData("other","MathЕГЭ")]
    [InlineData("other","mathЕГЭ")]
    [InlineData("other","MathEGE")]
    [InlineData("other","MathΕΓΕ")]
    [InlineData("other","Маth-ЕГЭ")]
    [InlineData("other","Math\u200bЕГЭ")]
    public void MathEgeRegistryRejectsReservedConfusables(string id,string? title)=>Assert.True(PracticeMathEgeRegistration.IsReservedIdentity(id,title));
    [Theory]
    [InlineData("bank-zadach-fipi","ФИПИ")]
    [InlineData("bank-zadach-profimatika","Профиматика")]
    [InlineData("profimatika",null)]
    public void MathEgeRegistryDoesNotConflateOtherBanks(string id,string? title)=>Assert.False(PracticeMathEgeRegistration.IsReservedIdentity(id,title));
    [Fact]
    public void MathEgeRegistryRequiresExactReviewedCandidateAndExplicitReceipt()
    {
        var c=ReviewedCandidate();var state=new PracticeMathEgeRegistration.Snapshot([],null,c,new string('a',64));
        Assert.True(PracticeMathEgeRegistration.CandidateAdmissible(c));Assert.True(PracticeMathEgeRegistration.CanRegister(state));
        Assert.False(PracticeMathEgeRegistration.CanRegister(state with{Candidate=c with{Revision=2}}));Assert.False(PracticeMathEgeRegistration.CanRegister(state with{Candidate=c with{Unknown=false}}));
        Assert.False(PracticeMathEgeRegistration.CanRegister(state with{Candidate=c with{ContentDigest=new string('b',64)}}));
        Assert.False(PracticeMathEgeRegistration.CanRegister(state with{Collisions=[new("other","mathЕГЭ")]}));
        Assert.False(PracticeMathEgeRegistration.ValidRequest(new("register",0,state.SnapshotDigest,null),state));
        Assert.False(PracticeMathEgeRegistration.ValidRequest(new("register",0,state.SnapshotDigest,Convert.ToBase64String(new byte[2560])),state));
        Assert.False(PracticeMathEgeRegistration.ReviewedReceipt(new byte[2560]));
        Assert.False(PracticeMathEgeRegistration.ReviewedReceipt("{}"u8.ToArray()));
    }
}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaOwnerMathEgeRegistrySignedRevokePreservesCatalogueAndRejectsConfusables()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(4));var ct=life.Token;
        await ResetAsync(factory);const string slug="qa-mathege-registration",email="qa-mathege-owner@example.invalid";
        var owner=await SeedAsync(factory,slug,email,"owner");var foreign=await SeedAsync(factory,"qa-mathege-foreign","qa-mathege-foreign@example.invalid","owner");
        _=await SeedAsync(factory,"qa-mathege-teacher","qa-mathege-teacher@example.invalid","teacher");var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-mathege-registration-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var json=PracticePdfSourceAttributionTests.Json;
            var provider=PracticePdfSourceAttributionTests.Provider;var page=PracticePdfSourceAttributionTests.Page;var source=PracticePdfSourceAttributionTests.Source(1);
            var task=new PracticeImportTask(source,page,"ЕГЭ (профильный уровень)","Математика",16,"QA","",null,null,[new("bank-not-verified","Банк не установлен (PDF)",page,null)],
                [new("text","Synthetic untouched task",null,null,null,null)],new("exact",["SYNTHETIC_ANSWER"],null),[new("Synthetic",[new("text","Synthetic solution",null,null,null,null)])],null,null,null,new(PracticePdfSourceAttributionTests.HistoricalSha,1,"human-reviewed"));
            var manifest=new PracticeImportManifest(1,new(provider,"qa-mathege-existing-task"),[task],[],[],[],null,null);var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(manifest,json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);var id=PracticeImport.StableId(w,provider,"task",source);
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var reserved=manifest with{Tasks=[task with{Memberships=[new(PracticeMathEgeRegistration.BankId,PracticeMathEgeRegistration.Label,page,null)]}]};
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.RequireCanonicalBankImportsAsync(db,w,provider,reserved,ct));
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,provider,PracticeMathEgeRegistration.BankId,PracticeMathEgeRegistration.Label,ct));
            var before=await PracticeMathEgeRegistration.ReadAsync(db,w,ct);Assert.False(PracticeMathEgeRegistration.CanRegister(before));Assert.Empty(before.Collisions);
            // Synthetic already reviewed relational fixture; production register
            // route additionally requires exact actual scoped candidate and the
            // pinned raw two-reviewer source attestation bytes. Never embed them
            // or provide a test admission override to HTTP.
            await using(var tx=await db.Database.BeginTransactionAsync(ct))
            {
                var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
                var reviewed=before with{Candidate=PracticeMathEgeRegistrationTests.ReviewedCandidate()};
                await PracticeMathEgeRegistration.RecordReviewedRegistrationAsync(db,w,Guid.NewGuid(),"register",0,reviewed,DateTimeOffset.UtcNow,ct);await tx.CommitAsync(ct);
            }
            Assert.True(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,provider,PracticeMathEgeRegistration.BankId,PracticeMathEgeRegistration.Label,ct));
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,foreign.WorkspaceId,provider,PracticeMathEgeRegistration.BankId,PracticeMathEgeRegistration.Label,ct));
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,provider,"mathege",PracticeMathEgeRegistration.Label,ct));
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,"other",PracticeMathEgeRegistration.BankId,PracticeMathEgeRegistration.Label,ct));
            await PracticeImport.RequireCanonicalBankImportsAsync(db,w,provider,reserved,ct);
            Assert.True(await PracticeMathEgeRegistration.IsReviewedCurrentScopeAsync(db,w,id,1,ct));
            Assert.False(await PracticeMathEgeRegistration.IsReviewedCurrentScopeAsync(db,foreign.WorkspaceId,id,1,ct));
            foreach(var bad in new[]{reserved.Tasks[0] with{Exam="ЕГЭ (базовый уровень)"},reserved.Tasks[0] with{Subject="Физика"},reserved.Tasks[0] with{Classifications=[new("ОГЭ","Математика",1,"QA","")]}})
                await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.RequireCanonicalBankImportsAsync(db,w,provider,reserved with{Tasks=[bad]},ct));
            var variant=new PracticeImportVariant("qa-variant","QA","ЕГЭ (профильный уровень)","Математика",[source],PracticeMathEgeRegistration.BankId,null,null,null,null,null,null);
            await PracticeImport.RequireCanonicalBankImportsAsync(db,w,provider,reserved with{Variants=[variant]},ct);
            foreach(var bad in new[]{variant with{Exam="ЕГЭ (базовый уровень)"},variant with{Subject="Физика"}})
                await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.RequireCanonicalBankImportsAsync(db,w,provider,reserved with{Variants=[bad]},ct));
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) VALUES({w},{id},1,'ОГЭ','Математика',1,'QA','')""",ct);
            Assert.False(await PracticeMathEgeRegistration.IsReviewedCurrentScopeAsync(db,w,id,1,ct));
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeTaskClassifications" WHERE workspace_id={w} AND task_id={id} AND revision=1 AND exam='ОГЭ'""",ct);

            var wrong=reserved with{Tasks=[task with{Memberships=[new("mathege","mathЕГЭ",page,null)]}]};await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.RequireCanonicalBankImportsAsync(db,w,provider,wrong,ct));
            // A conflicting new registry row makes active resolution fail
            // closed, yet must not prevent an explicit owner revocation.
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'math-ege-conflict','mathЕГЭ')",ct);
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,provider,PracticeMathEgeRegistration.BankId,PracticeMathEgeRegistration.Label,ct));
            var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
            using var login=factory.CreateClient();async Task<string> Token(string workspace,string account){using var reply=await LoginAsync(login,workspace,account,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct)).AccessToken;}
            var token=await Token(slug,email);var foreignToken=await Token("qa-mathege-foreign","qa-mathege-foreign@example.invalid");var teacherToken=await Token("qa-mathege-teacher","qa-mathege-teacher@example.invalid");
            var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});b.WebHost.UseTestServer();b.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=w.ToString("D")});
            b.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));b.Services.AddSingleton(TimeProvider.System);b.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
            b.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new(){ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
            b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});b.Services.AddSingleton<PracticeImportPlanSigner>();
            b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
            await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerBankMetadataEndpoints.Map(app);await app.StartAsync(ct);using var client=app.GetTestClient();
            async Task<HttpResponseMessage> Post(string step,object body,string? auth,string? origin=null)
            {
                using var request=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/bank-metadata/registration/"+step){Content=new ByteArrayContent(JsonSerializer.SerializeToUtf8Bytes(body,new JsonSerializerOptions(JsonSerializerDefaults.Web)))};
                request.Content.Headers.ContentType=new MediaTypeHeaderValue("application/json");request.Headers.Add("Origin",origin??PracticeOwnerImportEndpoints.PrimarySite);if(auth is not null)request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",auth);return await client.SendAsync(request,ct);
            }
            foreach(var (auth,status)in new(string?,HttpStatusCode)[]{(null,HttpStatusCode.Unauthorized),(foreignToken,HttpStatusCode.Forbidden),(teacherToken,HttpStatusCode.Forbidden)}){using var denied=await Post("inspect",new{},auth);Assert.Equal(status,denied.StatusCode);}
            using(var denied=await Post("inspect",new{},token,"https://example.invalid")){Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);}
            using var inspect=await Post("inspect",new{},token);inspect.EnsureSuccessStatusCode();using var inspected=JsonDocument.Parse(await inspect.Content.ReadAsByteArrayAsync(ct));var s=inspected.RootElement;
            Assert.Equal(2,s.GetProperty("collisionCount").GetInt32());Assert.False(s.GetProperty("active").GetBoolean());Assert.True(s.GetProperty("registered").GetBoolean());
            var request=new{action="revoke",expectedRevision=1,expectedSnapshotDigest=s.GetProperty("snapshotDigest").GetString(),receiptBase64=(string?)null};
            using(var invalid=await Post("plan",new{action="register",expectedRevision=1,expectedSnapshotDigest=request.expectedSnapshotDigest,receiptBase64="invalid"},token))Assert.Equal(HttpStatusCode.Conflict,invalid.StatusCode);
            using var plan=await Post("plan",request,token);plan.EnsureSuccessStatusCode();using var pd=JsonDocument.Parse(await plan.Content.ReadAsByteArrayAsync(ct));var signed=pd.RootElement.GetProperty("plan").GetString();
            Assert.Equal(1,(await PracticeMathEgeRegistration.CurrentAsync(db,w,ct))!.Revision);
            using(var denied=await Post("apply",new{request,plan=signed},foreignToken))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
            using(var denied=await Post("apply",new{request,plan="bad"},token))Assert.Equal(HttpStatusCode.Conflict,denied.StatusCode);
            using var applied=await Post("apply",new{request,plan=signed},token);applied.EnsureSuccessStatusCode();var mapping=await PracticeMathEgeRegistration.CurrentAsync(db,w,ct);Assert.NotNull(mapping);Assert.Equal(2,mapping!.Revision);Assert.False(mapping.Active);
            using(var stale=await Post("apply",new{request,plan=signed},token))Assert.Equal(HttpStatusCode.Conflict,stale.StatusCode);
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,provider,PracticeMathEgeRegistration.BankId,PracticeMathEgeRegistration.Label,ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeBanks\" WHERE workspace_id={w} AND bank_id={PracticeMathEgeRegistration.BankId}").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id}").SingleAsync(ct));
            Assert.Equal(digest,await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND bank_id={PracticeMathEgeRegistration.BankId}").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
