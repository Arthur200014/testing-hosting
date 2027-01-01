using System.IO.Compression;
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
using NpgsqlTypes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaOwnerBankAuditHttpLiveOwnerOnlyAndNoForeignInfo()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Explicit disposable practice database required.");
        var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(150));var ct=lifetime.Token;
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-audit-http-north","qa-audit-http-north@example.invalid","owner");
        var south=await SeedAsync(factory,"qa-audit-http-south","qa-audit-http-south@example.invalid","owner");
        _=await SeedAsync(factory,"qa-audit-http-teacher","qa-audit-http-teacher@example.invalid","teacher");
        var learnerId=await SeedStudentAsync(factory,north.WorkspaceId,"Fixture learner",true);
        const string slug="qa-audit-http-north",code="PRACTICE-AUDIT-LEARNER";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var context=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalWorkspace));Assert.True(hasher.TryNormalizeCode(code,out var normalCode));
            (await context.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==learnerId,ct)).CodeHash=hasher.Hash(normalWorkspace,normalCode);await context.SaveChangesAsync(ct);
        }
        await using var db=new NpgsqlConnection(cs.ConnectionString);await db.OpenAsync(ct);
        await using(var tx=await db.BeginTransactionAsync(ct))
        {
            await using var seed=new NpgsqlCommand("""
                CREATE TEMP TABLE qa_audit_http(w uuid,id uuid,source text) ON COMMIT DROP;
                INSERT INTO qa_audit_http VALUES(@north,gen_random_uuid(),'north-unknown'),(@north,gen_random_uuid(),'north-known'),(@south,gen_random_uuid(),'foreign-unknown'),(@south,gen_random_uuid(),'foreign-known');
                INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) SELECT DISTINCT w,'bank-not-verified','Банк не установлен (PDF)' FROM qa_audit_http;
                INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES(@north,'actual-fipi','ФИПИ'),(@south,'foreign-bank','FOREIGN_BANK');
                INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES
                    (@north,'registry-prof-orphan','Профиматика'),(@north,'registry-prof-other','Профиматика'),
                    (@north,'registry-math-exact','mathЕГЭ'),
                    (@south,'foreign-registry-prof','Профиматика'),(@south,'foreign-registry-fipi','ФИПИ');

                INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) SELECT w,id,'synthetic',source,1 FROM qa_audit_http;
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest)
                  SELECT w,id,1,'https://example.invalid/tasks/fixture','ОГЭ','Математика',6,'topic','subtopic','[{"type":"text","text":"PRIVATE_STATEMENT"}]'::jsonb,'exact',repeat('a',64) FROM qa_audit_http;
                INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
                  SELECT w,id,1,'{"kind":"exact","accepted":["PRIVATE_ANSWER"]}'::jsonb,'[]'::jsonb FROM qa_audit_http;
                INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year)
                  SELECT w,id,1,CASE source WHEN 'north-known' THEN 'actual-fipi' WHEN 'foreign-known' THEN 'foreign-bank' ELSE 'bank-not-verified' END,'https://example.invalid/tasks/fixture',NULL FROM qa_audit_http;
                """,db,tx);
            seed.Parameters.AddWithValue("north",NpgsqlDbType.Uuid,north.WorkspaceId);seed.Parameters.AddWithValue("south",NpgsqlDbType.Uuid,south.WorkspaceId);
            await seed.ExecuteNonQueryAsync(ct);await tx.CommitAsync(ct);
        }
        using var login=factory.CreateClient();
        async Task<string> TeacherToken(string workspace,string email)
        {
            using var reply=await LoginAsync(login,workspace,email,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct)).AccessToken;
        }
        var owner=await TeacherToken(slug,"qa-audit-http-north@example.invalid");var foreign=await TeacherToken("qa-audit-http-south","qa-audit-http-south@example.invalid");var teacher=await TeacherToken("qa-audit-http-teacher","qa-audit-http-teacher@example.invalid");
        using var studentReply=await login.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code},ct);studentReply.EnsureSuccessStatusCode();var student=Assert.IsType<StudentSessionResponse>(await studentReply.Content.ReadFromJsonAsync<StudentSessionResponse>(ct)).AccessToken;
        // TestHost tests the real primary-binding and actual active-owner guard,
        // with only a synthetic loopback PostgreSQL and locally issued JWTs.
        var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});b.WebHost.UseTestServer();
        b.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=north.WorkspaceId.ToString("D")});
        b.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));b.Services.AddSingleton(TimeProvider.System);
        b.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
        b.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new()
        {ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,ValidateIssuerSigningKey=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
        b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));
        b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});
        b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();b.Services.AddSingleton<PracticeImportPlanSigner>();
        await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerImportEndpoints.Map(app);await app.StartAsync(ct);
        using var client=app.GetTestClient();const string path="/api/v1/teacher/practice/import/audit";
        async Task<HttpResponseMessage> Get(string? token,string suffix="",string? origin=null,bool fingerprints=false)
        {
            using var req=new HttpRequestMessage(HttpMethod.Get,(fingerprints?"/api/v1/teacher/practice/import/fingerprints":path)+suffix);if(token is not null)req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);if(origin is not null)req.Headers.Add("Origin",origin);return await client.SendAsync(req,ct);
        }
        foreach(var (token,status) in new (string?,HttpStatusCode)[]{(null,HttpStatusCode.Unauthorized),(student,HttpStatusCode.Forbidden),(teacher,HttpStatusCode.Forbidden),(foreign,HttpStatusCode.Forbidden)})
        {using var denied=await Get(token);Assert.Equal(status,denied.StatusCode);}
        string baselineAudit;
        using(var response=await Get(owner))
        {
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);Assert.Equal("application/x-ndjson",response.Content.Headers.ContentType?.MediaType);Assert.True(response.Headers.CacheControl?.NoStore);Assert.Contains("tas-bank-provenance-audit.jsonl",response.Content.Headers.ContentDisposition!.ToString());
            var text=await response.Content.ReadAsStringAsync(ct);baselineAudit=text;Assert.Contains("north-unknown",text);Assert.DoesNotContain("foreign-unknown",text);Assert.DoesNotContain("PRIVATE_",text);var final=text.Split('\n',StringSplitOptions.RemoveEmptyEntries)[^1];using var json=JsonDocument.Parse(final);Assert.Equal(north.WorkspaceId,json.RootElement.GetProperty("workspaceId").GetGuid());Assert.Equal("complete",json.RootElement.GetProperty("kind").GetString());
        }
        foreach(var (token,status) in new (string?,HttpStatusCode)[]{(null,HttpStatusCode.Unauthorized),(student,HttpStatusCode.Forbidden),(teacher,HttpStatusCode.Forbidden),(foreign,HttpStatusCode.Forbidden)})
        {using var denied=await Get(token,fingerprints:true);Assert.Equal(status,denied.StatusCode);}
        using(var response=await Get(owner,fingerprints:true))
        {
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);Assert.Contains("tas-bank-alias-fingerprints.jsonl",response.Content.Headers.ContentDisposition!.ToString());
            var text=await response.Content.ReadAsStringAsync(ct);Assert.Contains("north-unknown",text);Assert.DoesNotContain("foreign-unknown",text);Assert.DoesNotContain("PRIVATE_",text);
            var lines=text.Split('\n',StringSplitOptions.RemoveEmptyEntries);Assert.Equal(6,lines.Length);Assert.DoesNotContain("foreign-bank",text);Assert.DoesNotContain("FOREIGN_BANK",text);
            using var task=JsonDocument.Parse(lines[1]);Assert.Equal("ready",task.RootElement.GetProperty("fingerprintState").GetString());Assert.Equal(64,task.RootElement.GetProperty("statementExactDigest").GetString()!.Length);
            using var header=JsonDocument.Parse(lines[0]);Assert.Equal(2,header.RootElement.GetProperty("latestTasks").GetInt32());Assert.Equal(2,header.RootElement.GetProperty("bankCatalogRows").GetInt32());
            Assert.Equal("tas-bank-title-registry-v1",header.RootElement.GetProperty("bankIdentityRegistryVersion").GetString());
            var identities=header.RootElement.GetProperty("bankIdentityRegistry").EnumerateArray().ToArray();
            Assert.Equal(4,identities.Length);
            JsonElement Entry(string title)=>Assert.Single(identities,x=>x.GetProperty("title").GetString()==title);
            Assert.Equal(1,Entry("ФИПИ").GetProperty("registryRows").GetInt32()); // foreign same title excluded
            var prof=Entry("Профиматика");Assert.Equal(2,prof.GetProperty("registryRows").GetInt32());
            Assert.All(prof.GetProperty("banks").EnumerateArray(),x=>{Assert.Equal(0,x.GetProperty("membershipRows").GetInt64());Assert.Empty(x.GetProperty("scopes").EnumerateArray());});
            Assert.Equal(1,Entry("mathЕГЭ").GetProperty("registryRows").GetInt32());
            Assert.Equal(0,Entry("MathЕГЭ").GetProperty("registryRows").GetInt32());
            Assert.DoesNotContain("foreign-registry",text);

            var catalog=lines.Skip(3).Take(2).Select(x=>JsonSerializer.Deserialize<JsonElement>(x)).ToArray();
            Assert.All(catalog,x=>Assert.Equal("bankCatalog",x.GetProperty("kind").GetString()));
            Assert.Contains(catalog,x=>x.GetProperty("bankId").GetString()=="actual-fipi"&&x.GetProperty("title").GetString()=="ФИПИ"&&x.GetProperty("tasks").GetInt32()==1);
            using var footer=JsonDocument.Parse(lines[^1]);Assert.Equal("practiceAliasFingerprints",footer.RootElement.GetProperty("audit").GetString());Assert.Equal(5,footer.RootElement.GetProperty("rows").GetInt32());
        }
        using(var cross=await Get(owner,origin:"https://example.invalid",fingerprints:true))Assert.Equal(HttpStatusCode.Forbidden,cross.StatusCode);
        using(var injection=await Get(owner,"?workspace="+south.WorkspaceId,fingerprints:true))Assert.Equal(HttpStatusCode.Forbidden,injection.StatusCode);
        using(var cross=await Get(owner,origin:"https://example.invalid"))Assert.Equal(HttpStatusCode.Forbidden,cross.StatusCode);
        using(var injection=await Get(owner,"?workspace="+south.WorkspaceId))Assert.Equal(HttpStatusCode.Forbidden,injection.StatusCode);
        // Quality is an explicit opt-in on the existing audit route. The default
        // provenance and fingerprint contracts above remain untouched.
        await using(var qualitySeed=new NpgsqlCommand("""
            WITH fixture AS (
              SELECT gen_random_uuid() AS id,* FROM (VALUES
                ('quality-manual','ЕГЭ','Физика','manual','{"kind":"manual"}','[{"blocks":[{"type":"text","text":"Решение не добавлено."}]}]'),
                ('quality-empty','ОГЭ','Информатика','exact','{"kind":"exact","accepted":[]}','[{"blocks":[{"type":"text","text":"PRIVATE_SOLUTION"}]}]'),
                ('quality-excluded','МЦКО','Математика','manual','{"kind":"manual"}','[]')) v(source,exam,subject,kind,answer,solutions)
            ), tasks AS (
              INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision)
                SELECT @north,id,'quality-fixture',source,1 FROM fixture RETURNING id
            ), revisions AS (
              INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest)
                SELECT @north,f.id,1,'https://example.invalid/tasks/quality-fixture',f.exam,f.subject,6,'topic','subtopic',
                    '[{"type":"text","text":"PRIVATE_QUALITY_STATEMENT"}]'::jsonb,f.kind,repeat('b',64)
                FROM fixture f JOIN tasks t USING(id) RETURNING task_id
            )
            INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
              SELECT @north,f.id,1,f.answer::jsonb,f.solutions::jsonb FROM fixture f JOIN revisions r ON r.task_id=f.id
            """,db))
        {
            qualitySeed.Parameters.AddWithValue("north",NpgsqlDbType.Uuid,north.WorkspaceId);
            await qualitySeed.ExecuteNonQueryAsync(ct);
        }
        // The registry includes every bank row and all referenced scopes,
        // even when a same-title bank has only non-mathematics memberships.
        await using(var registrySeed=new NpgsqlCommand("""
            INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year)
              SELECT workspace_id,id,latest_revision,'registry-prof-other','https://example.invalid/tasks/registry',NULL
              FROM platform."PracticeTasks" WHERE workspace_id=@north AND source_id='quality-manual'
            """,db))
        {
            registrySeed.Parameters.AddWithValue("north",NpgsqlDbType.Uuid,north.WorkspaceId);
            Assert.Equal(1,await registrySeed.ExecuteNonQueryAsync(ct));
        }
        using(var response=await Get(owner,fingerprints:true))
        {
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            var text=await response.Content.ReadAsStringAsync(ct);
            Assert.DoesNotContain("PRIVATE_",text);Assert.DoesNotContain("foreign-registry",text);Assert.DoesNotContain("quality-manual",text);
            using var header=JsonDocument.Parse(text.Split('\n',StringSplitOptions.RemoveEmptyEntries)[0]);
            Assert.Equal(2,header.RootElement.GetProperty("latestTasks").GetInt32());Assert.Equal(2,header.RootElement.GetProperty("bankCatalogRows").GetInt32());
            var prof=Assert.Single(header.RootElement.GetProperty("bankIdentityRegistry").EnumerateArray(),x=>x.GetProperty("title").GetString()=="Профиматика");
            Assert.Equal(2,prof.GetProperty("registryRows").GetInt32());
            var bank=Assert.Single(prof.GetProperty("banks").EnumerateArray(),x=>x.GetProperty("bankId").GetString()=="registry-prof-other");
            Assert.Equal(1,bank.GetProperty("latestTasks").GetInt64());Assert.Equal(1,bank.GetProperty("membershipRows").GetInt64());
            var scope=Assert.Single(bank.GetProperty("scopes").EnumerateArray());
            Assert.Equal("ЕГЭ",scope.GetProperty("exam").GetString());Assert.Equal("Физика",scope.GetProperty("subject").GetString());
            Assert.Equal("quality-fixture",scope.GetProperty("provider").GetString());Assert.Equal(6,scope.GetProperty("number").GetInt32());
            var orphan=Assert.Single(prof.GetProperty("banks").EnumerateArray(),x=>x.GetProperty("bankId").GetString()=="registry-prof-orphan");
            Assert.Equal(0,orphan.GetProperty("membershipRows").GetInt64());Assert.Empty(orphan.GetProperty("scopes").EnumerateArray());
        }
        foreach(var (token,status) in new (string?,HttpStatusCode)[]{(null,HttpStatusCode.Unauthorized),(student,HttpStatusCode.Forbidden),(teacher,HttpStatusCode.Forbidden),(foreign,HttpStatusCode.Forbidden)})
        {using var denied=await Get(token,"?quality=true");Assert.Equal(status,denied.StatusCode);}
        foreach(var query in new[]{"?quality=false","?quality=true&quality=true","?quality=true&workspace="+south.WorkspaceId,"?quality=True","?QUALITY=true"})
        {using var denied=await Get(owner,query);Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);}
        using(var denied=await Get(owner,"?quality=true",fingerprints:true))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
        using(var denied=await Get(owner,"?quality=true",origin:"https://example.invalid"))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
        using(var response=await Get(owner,"?quality=true"))
        {
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.Contains("tas-bank-quality-audit.jsonl",response.Content.Headers.ContentDisposition!.ToString());
            var text=await response.Content.ReadAsStringAsync(ct);
            Assert.DoesNotContain("PRIVATE_",text);Assert.DoesNotContain("quality-excluded",text);Assert.DoesNotContain("foreign-",text);
            Assert.DoesNotContain("МЦКО",text);
            var lines=text.Split('\n',StringSplitOptions.RemoveEmptyEntries).Select(x=>JsonSerializer.Deserialize<JsonElement>(x)).ToArray();
            Assert.All(lines,x=>Assert.Equal(PracticeBankQualityAudit.Name,x.GetProperty("audit").GetString()));
            Assert.Equal(4,lines[0].GetProperty("latestTasks").GetInt32());Assert.Equal(2,lines[0].GetProperty("mathLatest").GetInt32());
            Assert.False(lines[0].GetProperty("storageBytesChecked").GetBoolean());
            Assert.Contains(lines,x=>x.GetProperty("kind").GetString()=="track"&&x.GetProperty("subject").GetString()=="Физика"&&x.GetProperty("manualOnly").GetInt32()==1);
            Assert.Contains(lines,x=>x.GetProperty("kind").GetString()=="flagCount"&&x.GetProperty("flag").GetString()=="solution_placeholder_only"&&x.GetProperty("subject").GetString()=="Физика");
            Assert.Contains(lines,x=>x.GetProperty("kind").GetString()=="flagCount"&&x.GetProperty("flag").GetString()=="automatic_answer_empty_or_bad_shape"&&x.GetProperty("subject").GetString()=="Информатика");
            Assert.DoesNotContain(lines,x=>x.GetProperty("kind").GetString()=="flagCount"&&x.GetProperty("flag").GetString()=="automatic_answer_empty_or_bad_shape"&&x.GetProperty("subject").GetString()=="Физика");
            Assert.Contains(lines,x=>x.GetProperty("kind").GetString()=="duplicateSummary"&&x.GetProperty("statementCandidateGroups").GetInt32()==1&&x.GetProperty("candidateTasks").GetInt32()==2);
            Assert.Equal(north.WorkspaceId,lines[^1].GetProperty("workspaceId").GetGuid());Assert.Equal(lines.Length-1,lines[^1].GetProperty("rows").GetInt32());
        }
        using(var unchanged=await Get(owner))
        {
            Assert.Equal(HttpStatusCode.OK,unchanged.StatusCode);
            Assert.Equal(baselineAudit,await unchanged.Content.ReadAsStringAsync(ct));
        }
        foreach(var (token,status) in new (string?,HttpStatusCode)[]{(null,HttpStatusCode.Unauthorized),(student,HttpStatusCode.Forbidden),(teacher,HttpStatusCode.Forbidden),(foreign,HttpStatusCode.Forbidden)})
        {using var denied=await Get(token,"?sourceRecovery=true");Assert.Equal(status,denied.StatusCode);}
        foreach(var query in new[]{"?sourceRecovery=false","?sourceRecovery=true&sourceRecovery=true","?sourceRecovery=true&workspace="+south.WorkspaceId,"?sourceRecovery=True","?SOURCERECOVERY=true"})
        {using var denied=await Get(owner,query);Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);}
        using(var denied=await Get(owner,"?sourceRecovery=true",fingerprints:true))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
        using(var denied=await Get(owner,"?sourceRecovery=true",origin:"https://example.invalid"))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
        // No published source corpus exists in this fixture: valid complete marker,
        // zero rows, and no unrelated task or learner data. The query still runs.
        using(var response=await Get(owner,"?sourceRecovery=true"))
        {Assert.Equal(HttpStatusCode.OK,response.StatusCode);Assert.Contains("tas-source-recovery-audit.jsonl",response.Content.Headers.ContentDisposition!.ToString());var text=await response.Content.ReadAsStringAsync(ct);Assert.DoesNotContain("PRIVATE_",text);var line=Assert.Single(text.Split('\n',StringSplitOptions.RemoveEmptyEntries));using var marker=JsonDocument.Parse(line);Assert.Equal("practiceSourceRecovery",marker.RootElement.GetProperty("audit").GetString());Assert.Equal(0,marker.RootElement.GetProperty("rows").GetInt32());}
        // Ordinary owner imports also protect already-known banks, including
        // memberships added after an older archive's plan was issued.
        const string guardSource="qa-owner-bank-guard",sourceUrl="https://example.invalid/tasks/guard";
        const string guardProvider="synthetic",regression="PRACTICE_IMPORT_REPAIRED_BANK_REGRESSION";
        var unknownBanks=new object[]{new{bankId="bank-not-verified",title="Банк не установлен (PDF)",sourceRef=sourceUrl}};
        var bankA=new{bankId="actual-fipi",title="ФИПИ",sourceRef="qa-source-A",year=2025};
        var bankB=new{bankId="actual-fipi",title="ФИПИ",sourceRef="qa-source-B",year=2026};
        byte[] Package(string snapshot,object[] memberships,string answer="1")
        {
            var bytes=JsonSerializer.SerializeToUtf8Bytes(new{
                schemaVersion=1,source=new{provider=guardProvider,snapshotId=snapshot},
                assets=Array.Empty<object>(),variants=Array.Empty<object>(),skills=Array.Empty<object>(),quarantine=Array.Empty<object>(),
                tasks=new[]{new{sourceId=guardSource,sourceUrl,exam="ОГЭ",subject="Математика",number=6,topic="QA",subtopic="QA",
                    memberships,statement=new[]{new{type="text",text="Synthetic guard task"}},
                    answer=new{kind="exact",accepted=new[]{answer}},solutions=new[]{new{blocks=new[]{new{type="text",text="Synthetic guard solution"}}}}}}
            });
            using var output=new MemoryStream();
            using(var zip=new ZipArchive(output,ZipArchiveMode.Create,true))
            {using var entry=zip.CreateEntry("manifest.json").Open();entry.Write(bytes);}
            return output.ToArray();
        }
        async Task<HttpResponseMessage> Post(string step,byte[] archive,string? token=null)
        {
            using var req=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/import/"+step);
            req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",owner);
            req.Headers.Add("Origin",PracticeOwnerImportEndpoints.PrimarySite);
            if(token is not null)req.Headers.Add("X-Practice-Plan",token);
            var form=new MultipartFormDataContent();
            form.Add(new ByteArrayContent(archive),"file","package.zip");req.Content=form;
            return await client.SendAsync(req,ct);
        }
        async Task<string> PlanToken(byte[] archive)
        {
            using var planned=await Post("plan",archive);
            Assert.Equal(HttpStatusCode.OK,planned.StatusCode);
            return (await planned.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("plan").GetString()!;
        }
        async Task Publish(byte[] archive)
        {
            using var applied=await Post("apply",archive,await PlanToken(archive));
            Assert.Equal(HttpStatusCode.OK,applied.StatusCode);
        }
        async Task ExpectConflict(string step,byte[] archive,string? token=null)
        {
            using var rejected=await Post(step,archive,token);
            Assert.Equal(HttpStatusCode.Conflict,rejected.StatusCode);
            Assert.Equal(regression,(await rejected.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("code").GetString());
        }
        var original=Package("guard-unknown",unknownBanks);
        await Publish(original); // Legitimate unknown provenance is still admitted.
        var stale=Package("guard-stale",unknownBanks,"2");
        var staleToken=await PlanToken(stale);
        var known=Package("guard-known",[bankA,bankB]);
        await Publish(known); // Unknown-only row may gain both confirmed memberships.
        await ExpectConflict("apply",stale,staleToken); // Stale plan rechecked under lock.
        await ExpectConflict("plan",Package("guard-lost",[bankA],"3")); // Same bank ID, missing the second source/year.
        await ExpectConflict("plan",Package("guard-downgrade",unknownBanks,"3"));
        await Publish(Package("guard-preserved",[bankA,bankB],"3")); // Content update with all memberships retained.
        // Exact committed replay remains idempotent even though the old snapshot
        // predates the confirmed memberships.
        await Publish(original);
        var guardedId=PracticeImport.StableId(north.WorkspaceId,guardProvider,"task",guardSource);
        await using(var guardCheck=new NpgsqlCommand("""
            SELECT t.latest_revision,
              (SELECT count(*)::int FROM platform."PracticeTaskRevisions" r WHERE r.workspace_id=t.workspace_id AND r.task_id=t.id),
              (SELECT count(*)::int FROM platform."PracticeTaskBanks" m WHERE m.workspace_id=t.workspace_id AND m.task_id=t.id AND m.revision=1 AND m.bank_id='bank-not-verified'),
              (SELECT count(*)::int FROM platform."PracticeTaskBanks" m WHERE m.workspace_id=t.workspace_id AND m.task_id=t.id AND m.revision IN (2,3) AND m.bank_id='actual-fipi'),
              (SELECT count(*)::int FROM platform."PracticeImportReceipts" r WHERE r.workspace_id=t.workspace_id AND r.provider=@provider AND r.snapshot_id IN ('guard-stale','guard-lost','guard-downgrade'))
            FROM platform."PracticeTasks" t WHERE t.workspace_id=@workspace AND t.id=@task
            """,db))
        {
            guardCheck.Parameters.AddWithValue("provider",guardProvider);
            guardCheck.Parameters.AddWithValue("workspace",north.WorkspaceId);
            guardCheck.Parameters.AddWithValue("task",guardedId);
            await using var rows=await guardCheck.ExecuteReaderAsync(ct);
            Assert.True(await rows.ReadAsync(ct));
            Assert.Equal(new[]{3,3,1,4,0},Enumerable.Range(0,5).Select(rows.GetInt32).ToArray());
            Assert.False(await rows.ReadAsync(ct));
        }
        await using(var revoke=new NpgsqlCommand("UPDATE platform.\"TeacherSessions\" SET \"RevokedAt\"=now() WHERE \"MembershipId\"=@id",db))
        {revoke.Parameters.AddWithValue("id",NpgsqlDbType.Uuid,north.MembershipId);await revoke.ExecuteNonQueryAsync(ct);}
        using(var revoked=await Get(owner))Assert.Equal(HttpStatusCode.Forbidden,revoked.StatusCode);
        using(var revoked=await Get(owner,fingerprints:true))Assert.Equal(HttpStatusCode.Forbidden,revoked.StatusCode);
        using(var revoked=await Get(owner,"?quality=true"))Assert.Equal(HttpStatusCode.Forbidden,revoked.StatusCode);
        await using(var count=new NpgsqlCommand("SELECT count(*) FROM platform.\"PracticeTasks\"",db))Assert.Equal(8L,await count.ExecuteScalarAsync(ct));
    }
}

