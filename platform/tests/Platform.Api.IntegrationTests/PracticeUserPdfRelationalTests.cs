using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
using U=TestingHosting.Platform.Practice.PracticeUserPdfProof;
namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    private sealed class TestSourceStore(Guid workspace):IPracticeSourcePdfStore
    {
        private byte[]? stored;internal bool FailNext;internal int Writes,Reads;
        public bool WritesTo(Guid w)=>w==workspace;
        public async Task<PracticeAssetWrite> PutVerifiedAsync(PracticeSourcePdfRef r,Stream bytes,CancellationToken ct){if(!WritesTo(r.WorkspaceId)||!r.IsValid)return PracticeAssetWrite.Unavailable;if(FailNext){FailNext=false;return PracticeAssetWrite.Unavailable;}using var o=new MemoryStream();await bytes.CopyToAsync(o,ct);var data=o.ToArray();using var c=new MemoryStream(data);if(await TeacherFileCopyVerifier.VerifySourcePdfBytesAsync(r.SizeBytes,r.Sha256,c,ct)!=TeacherFileCopyVerification.Verified)return PracticeAssetWrite.Integrity;stored??=data;if(!stored.SequenceEqual(data))return PracticeAssetWrite.Conflict;Writes++;return PracticeAssetWrite.Verified;}
        public async Task<bool> ReadVerifiedAsync(PracticeSourcePdfRef r,CancellationToken ct){Reads++;if(!WritesTo(r.WorkspaceId)||stored is null)return false;using var c=new MemoryStream(stored);return await TeacherFileCopyVerifier.VerifySourcePdfBytesAsync(r.SizeBytes,r.Sha256,c,ct)==TeacherFileCopyVerification.Verified;}
    }
    private static string HexSha(byte[] b)=>Convert.ToHexStringLower(SHA256.HashData(b));
    private static byte[] SourceTestNode(byte tag,byte[] a,byte[]? b=null)=>SHA256.HashData([tag,..a,..b??[]]);
    [PracticeQaLoopbackFact] public async Task PracticeQaUserPdfOriginalThenReviewedTaskOwnerHttpAtomicAndQuota()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=timeout.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-user-source-north","qa-user-source-north@example.invalid","owner");var south=await SeedAsync(factory,"qa-user-source-south","qa-user-source-south@example.invalid","owner");var w=north.WorkspaceId;
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=new TestSourceStore(w);var json=PracticeOfficialFipiMembershipTests.Json;
        // Explicit synthetic fixture, not a purported external source or OCR. Real HTTP and DB gates, memory-only S3 substitute.
        var pdf=Encoding.UTF8.GetBytes("%PDF-1.6\nQA inert source fixture\n%%EOF\n");var sha=HexSha(pdf);
        string Page(int n)=>JsonSerializer.Serialize(new{physicalPdfPage=n,hasNativeText=false,imageXref=n+10,imageRawStreamSha256=new string('a',64),imageDecodedSamplesSha256=new string('b',64),pageBoxPt=new[]{0,0,100,100},imagePdfBboxPt=new[]{0,0,100,100}},json);
        var p1=Page(1);var p2=Page(2);var l1=SourceTestNode(0x40,Encoding.UTF8.GetBytes(p1));var l2=SourceTestNode(0x40,Encoding.UTF8.GetBytes(p2));var root=Convert.ToHexStringLower(SourceTestNode(0x41,l1,l2));
        var key=JsonSerializer.Serialize(new{schema="tas-user-source-key-variant-v1",sourcePdfSha256=sha,variant=1,status="printed",row=new{variantNumber=1,physicalPdfPage=2,answerCells=new[]{new{printedTaskNumber=1,sourcePhysicalPdfPage=2,cellLocator="printed column 1",conservativeCellCropPdfPoints=new[]{10,10,20,20},printedAnswerTranscription="5",status="legible-visually-transcribed"}}}},json);var keyRoot=Convert.ToHexStringLower(SourceTestNode(0x44,Encoding.UTF8.GetBytes(key)));
        var descriptor=new PracticeSourcePdfDescriptor(PracticeSourcePdfDescriptor.Version,sha,pdf.Length,2,"author-collection","image-scan","QA user-provided original fixture","2027","QA",null,PracticeMathBlueprint.Profile2027Exam,PracticeMathBlueprint.Subject,"scan-page-image-v1",2,new string('c',64),root,new string('d',64),"qa-source-author","qa-source-reviewer",false,1,new string('e',64),keyRoot);
        var descriptorBytes=JsonSerializer.SerializeToUtf8Bytes(descriptor,json);var descriptorSha=HexSha(descriptorBytes);
        PracticeUserPdfScanCrop Crop(int n,string leaf,int index,byte[] sibling)=>new(new(leaf,index,[Convert.ToHexStringLower(sibling)]),n,n+10,new string('a',64),new string('b',64),[10,10,20,20],1,new string('c',64),new string('d',64),[10,10]);
        var sourceId=$"user-pdf:{sha}:variant:1:position:1";var task=new PracticeImportTask(sourceId,null,descriptor.Exam,descriptor.Subject,1,"QA","QA",null,"Лёгкий",[new(descriptor.BankId,descriptor.Title,sourceId,null)],[new("text","QA independently reviewed original fixture condition",null,null,null,null)],new("exact",["5"],null),[new("Решение TAS",[new("text","QA computed answer 5",null,null,null,null)])],null,null,null,UserPdfEvidence:new(U.Schema,1,null,10,Crop(1,p1,0,l2),Crop(2,p2,1,l1),null,"5","printed column 1","exact-reviewed-printed-key","5","TAS-authored",[],ScanKeyVariant:new(key,0,[])));
        var manifest=new PracticeImportManifest(1,new(U.Provider,"qa-user-source-task"),[task],[],[],[],null,null,true,UserPdfSource:new(Encoding.UTF8.GetString(descriptorBytes),descriptorSha,new string('1',64),new string('2',64),new string('3',64),"qa-native-author","qa-native-reviewer"));U.Validate(manifest);
        using var zipped=new MemoryStream();using(var z=new ZipArchive(zipped,ZipArchiveMode.Create,true)){var entry=z.CreateEntry("manifest.json");await using var s=entry.Open();await s.WriteAsync(JsonSerializer.SerializeToUtf8Bytes(manifest,json),ct);}var zip=zipped.ToArray();
        using var login=factory.CreateClient();async Task<string> Token(string slug,string email){using var reply=await LoginAsync(login,slug,email,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TestingHosting.Platform.IdentityAccess.TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TestingHosting.Platform.IdentityAccess.TeacherLoginResponse>(ct)).AccessToken;}
        var owner=await Token("qa-user-source-north","qa-user-source-north@example.invalid");var foreign=await Token("qa-user-source-south","qa-user-source-south@example.invalid");var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});b.WebHost.UseTestServer();b.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=w.ToString("D")});
        b.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));b.Services.AddSingleton(TimeProvider.System);b.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
        b.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new(){ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,ValidateIssuerSigningKey=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
        b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});b.Services.AddSingleton<PracticeImportPlanSigner>();b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();b.Services.AddSingleton<IPracticeSourcePdfStore>(store);
        await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerImportEndpoints.Map(app);await app.StartAsync(ct);using var client=app.GetTestClient();
        async Task<HttpResponseMessage> Post(string step,string? token,string? plan=null,byte[]? meta=null){using var req=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/import/"+step);req.Headers.Add("Origin",PracticeOwnerImportEndpoints.PrimarySite);if(token is not null)req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);if(plan is not null)req.Headers.Add("X-Practice-Plan",plan);using var form=new MultipartFormDataContent();var source=step.StartsWith("source/",StringComparison.Ordinal);form.Add(new ByteArrayContent(source?pdf:zip),"file",source?"original.pdf":"reviewed.zip");if(source)form.Add(new ByteArrayContent(meta??descriptorBytes),"descriptor","source.json");req.Content=form;return await client.SendAsync(req,ct);}
        Task<int> Sources()=>db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeSourceCorpora" WHERE workspace_id={w}""").SingleAsync(ct);
        Task<int> Verified()=>db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeSourceCorpora" WHERE workspace_id={w} AND verified_at IS NOT NULL""").SingleAsync(ct);
        Task<int> Tasks()=>db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={w}""").SingleAsync(ct);
        using(var denied=await Post("source/plan",null))Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);using(var denied=await Post("source/plan",foreign))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
        using(var denied=await Post("plan",owner)){Assert.Equal(HttpStatusCode.Conflict,denied.StatusCode);Assert.Contains("ORIGINAL_REGISTRATION_REQUIRED",await denied.Content.ReadAsStringAsync(ct));}
        string sourcePlan;using(var result=await Post("source/plan",owner)){result.EnsureSuccessStatusCode();using var j=JsonDocument.Parse(await result.Content.ReadAsByteArrayAsync(ct));sourcePlan=j.RootElement.GetProperty("plan").GetString()!;Assert.True(j.RootElement.GetProperty("canApply").GetBoolean());}Assert.Equal(0,await Sources());Assert.Equal(0,store.Writes);
        var old=app.Services.GetRequiredService<PracticeImportPlanSigner>().Create(w,north.MembershipId,sha,descriptorSha,DateTimeOffset.UtcNow);using(var denied=await Post("source/apply",owner,old))Assert.Equal(HttpStatusCode.Conflict,denied.StatusCode);Assert.Equal(0,await Sources());
        store.FailNext=true;using(var failure=await Post("source/apply",owner,sourcePlan))Assert.Equal(HttpStatusCode.ServiceUnavailable,failure.StatusCode);Assert.Equal(1,await Sources());Assert.Equal(0,await Verified());Assert.Equal(0,store.Writes);
        var budget=await PracticeImport.ReadAssetBudgetAsync(db,w,[],10000,ct);Assert.Equal(pdf.Length,budget.ExistingBytes);var projected=await PracticeImport.ReadAssetBudgetAsync(db,w,[new(new string('f',64),new string('f',64),"image/png","assets/f.png",100)],pdf.Length+99,ct);Assert.False(projected.Fits);
        using(var applied=await Post("source/apply",owner,sourcePlan)){applied.EnsureSuccessStatusCode();using var j=JsonDocument.Parse(await applied.Content.ReadAsByteArrayAsync(ct));Assert.True(j.RootElement.GetProperty("originalBytesVerified").GetBoolean());Assert.False(j.RootElement.GetProperty("alreadyRegistered").GetBoolean());}Assert.Equal(1,await Verified());Assert.Equal(1,store.Writes);
        using(var replay=await Post("source/apply",owner,sourcePlan)){replay.EnsureSuccessStatusCode();using var j=JsonDocument.Parse(await replay.Content.ReadAsByteArrayAsync(ct));Assert.True(j.RootElement.GetProperty("alreadyRegistered").GetBoolean());}Assert.Equal(1,store.Writes);Assert.Equal(1,store.Reads);
        var changed=JsonSerializer.SerializeToUtf8Bytes(descriptor with{Title="Changed original title"},json);using(var denied=await Post("source/plan",owner,meta:changed))Assert.Equal(HttpStatusCode.Conflict,denied.StatusCode);Assert.Equal(1,await Sources());
        string registration;using(var plan=await Post("plan",owner)){plan.EnsureSuccessStatusCode();using var j=JsonDocument.Parse(await plan.Content.ReadAsByteArrayAsync(ct));Assert.True(j.RootElement.GetProperty("authorReviewRegistrationRequired").GetBoolean());registration=j.RootElement.GetProperty("plan").GetString()!;}Assert.Equal(0,await Tasks());
        using(var registered=await Post("apply",owner,registration)){registered.EnsureSuccessStatusCode();using var j=JsonDocument.Parse(await registered.Content.ReadAsByteArrayAsync(ct));Assert.True(j.RootElement.GetProperty("authorReviewRegistered").GetBoolean());}Assert.Equal(0,await Tasks());
        string publication;using(var plan=await Post("plan",owner)){plan.EnsureSuccessStatusCode();using var j=JsonDocument.Parse(await plan.Content.ReadAsByteArrayAsync(ct));Assert.False(j.RootElement.GetProperty("authorReviewRegistrationRequired").GetBoolean());publication=j.RootElement.GetProperty("plan").GetString()!;}
        using(var imported=await Post("apply",owner,publication)){imported.EnsureSuccessStatusCode();using var j=JsonDocument.Parse(await imported.Content.ReadAsByteArrayAsync(ct));Assert.Equal(1,j.RootElement.GetProperty("summary").GetProperty("tasks").GetInt32());Assert.False(j.RootElement.GetProperty("summary").GetProperty("alreadyCommitted").GetBoolean());}
        using(var replay=await Post("apply",owner,publication)){replay.EnsureSuccessStatusCode();using var j=JsonDocument.Parse(await replay.Content.ReadAsByteArrayAsync(ct));Assert.True(j.RootElement.GetProperty("summary").GetProperty("alreadyCommitted").GetBoolean());}
        Assert.Equal(1,await Tasks());Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={U.ReceiptProvider}""").SingleAsync(ct));Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND bank_id={descriptor.BankId}""").SingleAsync(ct));Assert.Equal(1,await Verified());Assert.Equal(1,store.Writes);
    }
}
