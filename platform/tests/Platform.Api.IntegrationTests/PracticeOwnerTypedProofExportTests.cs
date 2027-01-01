using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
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
using NpgsqlTypes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeOwnerTypedProofRequestTests
{
    static readonly Guid Id=Guid.Parse("00000000-0000-4000-8000-000000000001");
    static readonly string Digest=new('a',64);
    static string Body(Guid id,int rev,string digest)=>JsonSerializer.Serialize(new{tasks=new[]{new{taskId=id,expectedRevision=rev,expectedDigest=digest}}});
    [Fact]
    public void StrictExplicitTaskIdsRevisionAndDigest()
    {
        using var valid=JsonDocument.Parse(Body(Id,1,Digest));
        Assert.Single(PracticeOwnerTypedProofExport.ParseRequest(valid.RootElement));
        var one=valid.RootElement.GetProperty("tasks")[0].GetRawText();
        foreach(var value in new[]{"{}","{\"tasks\":[]}","{\"tasks\":["+one+","+one+"]}","{\"tasks\":["+one+"],\"workspaceId\":\"foreign\"}",
            Body(Guid.Empty,1,Digest),Body(Id,0,Digest),Body(Id,1,"bad"),"{\"tasks\":["+string.Join(",",Enumerable.Range(1,26).Select(n=>JsonSerializer.Serialize(new{taskId=Guid.NewGuid(),expectedRevision=1,expectedDigest=Digest})))+"]}"})
        {using var doc=JsonDocument.Parse(value);Assert.Throws<FormatException>(()=>PracticeOwnerTypedProofExport.ParseRequest(doc.RootElement));}
    }
}
public sealed partial class TeacherSessionTests
{
    private sealed class TypedVisibleImageStore(PracticeAssetRef allowed,byte[] bytes):IPracticeAssetStore
    {
        internal List<string> Reads{get;}=[];
        public bool WritesTo(Guid workspace)=>false;
        public Task<PracticeAssetWrite> PutVerifiedAsync(PracticeAssetRef reference,byte[] bytes,CancellationToken ct)=>Task.FromResult(PracticeAssetWrite.Unavailable);
        public Task<byte[]?> ReadVerifiedAsync(PracticeAssetRef reference,CancellationToken ct){Reads.Add(reference.Id);return Task.FromResult<byte[]?>(reference==allowed?bytes:null);}
    }
    [PracticeQaLoopbackFact]
    public async Task PracticeQaOwnerTypedProofExplicitBoundedCurrentPrivateContentNoMutation()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Explicit disposable practice database required.");
        var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        using var life=new CancellationTokenSource(TimeSpan.FromSeconds(120));var ct=life.Token;
        await ResetAsync(factory);
        const string slug="qa-typed-proof-north";
        var north=await SeedAsync(factory,slug,"qa-typed-owner@example.invalid","owner");
        var south=await SeedAsync(factory,"qa-typed-proof-south","qa-typed-foreign@example.invalid","owner");
        _=await SeedAsync(factory,"qa-typed-proof-teacher","qa-typed-teacher@example.invalid","teacher");
        var learnerId=await SeedStudentAsync(factory,north.WorkspaceId,"Fixture learner",true);
        const string code="PRACTICE-TYPED-LEARNER";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var context=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalWorkspace));Assert.True(hasher.TryNormalizeCode(code,out var normalCode));
            (await context.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==learnerId,ct)).CodeHash=hasher.Hash(normalWorkspace,normalCode);await context.SaveChangesAsync(ct);
        }
        var id=Guid.NewGuid();var foreignId=Guid.NewGuid();var knownId=Guid.NewGuid();
        var visibleBytes=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+2sAAAAASUVORK5CYII=");var hiddenBytes=visibleBytes.Concat(new byte[]{1}).ToArray();var visibleSha=Convert.ToHexStringLower(SHA256.HashData(visibleBytes));var hiddenSha=Convert.ToHexStringLower(SHA256.HashData(hiddenBytes));var imageStore=new TypedVisibleImageStore(new(north.WorkspaceId,visibleSha,visibleSha,"image/png",visibleBytes.Length),visibleBytes);
        var digest=new string('a',64);var page="https://bank-zadach.ru/tasks/00000000-0000-4000-8000-000000000001";
        await using var db=new NpgsqlConnection(cs.ConnectionString);await db.OpenAsync(ct);
        await using(var tx=await db.BeginTransactionAsync(ct))
        {
            await using var seed=new NpgsqlCommand("""
                CREATE TEMP TABLE qa_typed(w uuid,id uuid,ordinal int,b text,marker text) ON COMMIT DROP;
                INSERT INTO qa_typed VALUES(@north,@id,1,'bank-not-verified','OWNER_FIXTURE'),(@south,@foreign,2,'bank-not-verified','FOREIGN_FIXTURE'),(@north,@known,3,'actual-fipi','KNOWN_FIXTURE');
                INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) SELECT DISTINCT w,b,b FROM qa_typed;
                INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision)
                  SELECT w,id,'bank-zadach-pdf','pdf:'||repeat('b',64)||':'||ordinal,1 FROM qa_typed;
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest)
                  SELECT w,id,1,@page,'ОГЭ','Математика',6,'topic','subtopic',
                    jsonb_build_array(jsonb_build_object('type','text','text',marker||'_CONDITION')),'exact',@digest FROM qa_typed;
                INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
                  SELECT w,id,1,jsonb_build_object('kind','exact','accepted',jsonb_build_array(marker||'_ANSWER')),
                    jsonb_build_array(jsonb_build_object('blocks',jsonb_build_array(jsonb_build_object('type','text','text',marker||'_SOLUTION')))) FROM qa_typed;
                INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic)
                  SELECT w,id,1,'ОГЭ','Математика',6,'topic','subtopic' FROM qa_typed;
                INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year)
                  SELECT w,id,1,b,@page,NULL FROM qa_typed;
                INSERT INTO platform."PracticeAssets"(workspace_id,id,sha256,media_type,size_bytes) VALUES(@north,@visible,@visible,'image/png',@visibleSize),(@north,@hidden,@hidden,'image/png',@hiddenSize);
                INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id) VALUES(@north,@known,1,@visible),(@north,@known,1,@hidden);
                UPDATE platform."PracticeTaskRevisions" SET statement=statement||jsonb_build_array(jsonb_build_object('type','image','assetId',@visible,'alt','VISIBLE')) WHERE workspace_id=@north AND task_id=@known AND revision=1;
                UPDATE platform."PracticeTaskAnswers" SET solutions=solutions||jsonb_build_array(jsonb_build_object('blocks',jsonb_build_array(jsonb_build_object('type','image','assetId',@hidden,'alt','PRIVATE_IMAGE')))) WHERE workspace_id=@north AND task_id=@known AND revision=1;
                """,db,tx);
            seed.Parameters.AddWithValue("north",NpgsqlDbType.Uuid,north.WorkspaceId);seed.Parameters.AddWithValue("south",NpgsqlDbType.Uuid,south.WorkspaceId);
            seed.Parameters.AddWithValue("id",NpgsqlDbType.Uuid,id);seed.Parameters.AddWithValue("foreign",NpgsqlDbType.Uuid,foreignId);
            seed.Parameters.AddWithValue("known",NpgsqlDbType.Uuid,knownId);seed.Parameters.AddWithValue("page",NpgsqlDbType.Text,page);
            seed.Parameters.AddWithValue("digest",NpgsqlDbType.Text,digest);
            seed.Parameters.AddWithValue("visible",NpgsqlDbType.Text,visibleSha);seed.Parameters.AddWithValue("hidden",NpgsqlDbType.Text,hiddenSha);seed.Parameters.AddWithValue("visibleSize",NpgsqlDbType.Integer,visibleBytes.Length);seed.Parameters.AddWithValue("hiddenSize",NpgsqlDbType.Integer,hiddenBytes.Length);
            await seed.ExecuteNonQueryAsync(ct);await tx.CommitAsync(ct);
        }
        using var login=factory.CreateClient();
        async Task<string> TeacherToken(string workspace,string email)
        {
            using var reply=await LoginAsync(login,workspace,email,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct)).AccessToken;
        }
        var owner=await TeacherToken(slug,"qa-typed-owner@example.invalid");
        var foreign=await TeacherToken("qa-typed-proof-south","qa-typed-foreign@example.invalid");
        var teacher=await TeacherToken("qa-typed-proof-teacher","qa-typed-teacher@example.invalid");
        using var studentReply=await login.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code},ct);studentReply.EnsureSuccessStatusCode();
        var student=Assert.IsType<StudentSessionResponse>(await studentReply.Content.ReadFromJsonAsync<StudentSessionResponse>(ct)).AccessToken;
        var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});b.WebHost.UseTestServer();
        b.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=north.WorkspaceId.ToString("D")});
        b.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));b.Services.AddSingleton(TimeProvider.System);
        b.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
        b.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new()
        {ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,ValidateIssuerSigningKey=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
        b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));
        b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});
        b.Services.AddSingleton<PracticeImportPlanSigner>();
        b.Services.AddSingleton<IPracticeAssetStore>(imageStore);
        await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerBankMetadataEndpoints.Map(app);await app.StartAsync(ct);
        using var client=app.GetTestClient();const string path="/api/v1/teacher/practice/bank-metadata/typed-proof-export";
        string Body(params Guid[] ids)=>JsonSerializer.Serialize(new{tasks=ids.Select(i=>new{taskId=i,expectedRevision=1,expectedDigest=digest})});
        async Task<HttpResponseMessage> Post(string? token,string body,string? origin=PracticeOwnerImportEndpoints.PrimarySite,string suffix="")
        {
            using var req=new HttpRequestMessage(HttpMethod.Post,path+suffix){Content=new StringContent(body,Encoding.UTF8,"application/json")};
            // Browser controller explicitly emits application/json without charset.
            req.Content.Headers.ContentType=new MediaTypeHeaderValue("application/json");
            if(token is not null)req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);if(origin is not null)req.Headers.Add("Origin",origin);return await client.SendAsync(req,ct);
        }
        foreach(var (token,status) in new (string?,HttpStatusCode)[]{(null,HttpStatusCode.Unauthorized),(student,HttpStatusCode.Forbidden),(teacher,HttpStatusCode.Forbidden),(foreign,HttpStatusCode.Forbidden)})
        {using var denied=await Post(token,Body(id));Assert.Equal(status,denied.StatusCode);Assert.DoesNotContain("OWNER_FIXTURE",await denied.Content.ReadAsStringAsync(ct));}
        foreach(var body in new[]{Body(foreignId),Body(knownId),Body(id,foreignId),Body(id,Guid.NewGuid()),Body(id).Replace(digest,new string('c',64))})
        {using var denied=await Post(owner,body);Assert.Equal(HttpStatusCode.Conflict,denied.StatusCode);Assert.DoesNotContain("FIXTURE",await denied.Content.ReadAsStringAsync(ct));}
        using(var noOrigin=await Post(owner,Body(id),null))Assert.Equal(HttpStatusCode.Forbidden,noOrigin.StatusCode);
        using(var cross=await Post(owner,Body(id),"https://example.invalid"))Assert.Equal(HttpStatusCode.Forbidden,cross.StatusCode);
        using(var tenant=await Post(owner,Body(id),suffix:"?workspace="+south.WorkspaceId))Assert.Equal(HttpStatusCode.Forbidden,tenant.StatusCode);
        using(var response=await Post(owner,Body(id)))
        {
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);Assert.Equal("application/json",response.Content.Headers.ContentType?.MediaType);
            Assert.True(response.Headers.CacheControl?.NoStore);Assert.Contains("tas-current-typed-proof.json",response.Content.Headers.ContentDisposition!.ToString());
            var text=await response.Content.ReadAsStringAsync(ct);Assert.Contains("OWNER_FIXTURE_CONDITION",text);Assert.Contains("OWNER_FIXTURE_ANSWER",text);Assert.Contains("OWNER_FIXTURE_SOLUTION",text);
            Assert.DoesNotContain("FOREIGN_FIXTURE",text);Assert.DoesNotContain("KNOWN_FIXTURE",text);
            using var doc=JsonDocument.Parse(text);Assert.Equal(north.WorkspaceId,doc.RootElement.GetProperty("workspaceId").GetGuid());
            Assert.Equal(1,doc.RootElement.GetProperty("count").GetInt32());var row=doc.RootElement.GetProperty("rows")[0];Assert.Equal(id,row.GetProperty("taskId").GetGuid());
            Assert.Equal(digest,row.GetProperty("contentDigest").GetString());Assert.Single(row.GetProperty("currentStoredContent").GetProperty("classifications").EnumerateArray());
        }
        using(var response=await Post(owner,Body(knownId),suffix:"?statements=true"))
        {Assert.Equal(HttpStatusCode.OK,response.StatusCode);Assert.True(response.Headers.CacheControl?.NoStore);var text=await response.Content.ReadAsStringAsync(ct);Assert.Contains("KNOWN_FIXTURE_CONDITION",text);Assert.DoesNotContain("KNOWN_FIXTURE_ANSWER",text);Assert.DoesNotContain("KNOWN_FIXTURE_SOLUTION",text);using var doc=JsonDocument.Parse(text);Assert.Equal("tas-owner-current-statements-v1",doc.RootElement.GetProperty("version").GetString());Assert.Equal(knownId,doc.RootElement.GetProperty("rows")[0].GetProperty("taskId").GetGuid());}
        using(var denied=await Post(owner,Body(id,foreignId),suffix:"?statements=true"))
        {Assert.Equal(HttpStatusCode.Conflict,denied.StatusCode);Assert.DoesNotContain("FIXTURE",await denied.Content.ReadAsStringAsync(ct));}
        using(var denied=await Post(teacher,Body(id),suffix:"?statements=true"))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
        using(var response=await Post(owner,Body(knownId),suffix:"?statements=with-images"))
        {Assert.Equal(HttpStatusCode.OK,response.StatusCode);Assert.True(response.Headers.CacheControl?.NoStore);var text=await response.Content.ReadAsStringAsync(ct);Assert.DoesNotContain("KNOWN_FIXTURE_ANSWER",text);Assert.DoesNotContain("PRIVATE_IMAGE",text);Assert.DoesNotContain(hiddenSha,text);using var doc=JsonDocument.Parse(text);Assert.Equal("tas-owner-current-statements-images-v1",doc.RootElement.GetProperty("version").GetString());var image=Assert.Single(doc.RootElement.GetProperty("images").EnumerateArray());Assert.Equal(visibleSha,image.GetProperty("assetId").GetString());Assert.Equal(visibleBytes,image.GetProperty("bytes").GetBytesFromBase64());Assert.Equal(visibleSha,Assert.Single(imageStore.Reads));}
        imageStore.Reads.Clear();
        using(var denied=await Post(owner,Body(knownId,foreignId),suffix:"?statements=with-images"))
        {Assert.Equal(HttpStatusCode.Conflict,denied.StatusCode);Assert.Empty(imageStore.Reads);Assert.DoesNotContain("FIXTURE",await denied.Content.ReadAsStringAsync(ct));}
        using(var denied=await Post(teacher,Body(knownId),suffix:"?statements=with-images"))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
        await using var verify=new NpgsqlCommand("""SELECT count(*)::int FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON(r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision) WHERE t.workspace_id=@w AND t.id=@id AND t.latest_revision=1 AND r.content_digest=@d""",db);
        verify.Parameters.AddWithValue("w",NpgsqlDbType.Uuid,north.WorkspaceId);verify.Parameters.AddWithValue("id",NpgsqlDbType.Uuid,id);verify.Parameters.AddWithValue("d",NpgsqlDbType.Text,digest);
        Assert.Equal(1,(int)(await verify.ExecuteScalarAsync(ct))!);
    }
}
