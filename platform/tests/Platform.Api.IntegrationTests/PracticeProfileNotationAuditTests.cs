using System.Text.Json;
using System.Net;
using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeProfileNotationAuditTests
{
    [Fact]
    public async Task ProfileV2RouteRejectsAnonymousOtherRolesAndNonPrimaryOwner()
    {
        var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="IntegrationTests"});b.WebHost.UseTestServer();
        b.Services.AddAuthentication("qa").AddScheme<AuthenticationSchemeOptions,QaAuth>("qa",_=>{});
        b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner")));
        b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=2;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=2;r.QueueLimit=0;});});
        b.Services.AddDbContext<PlatformDbContext>();b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();b.Services.AddSingleton<PracticeImportPlanSigner>();b.Services.AddSingleton(TimeProvider.System);
        await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerImportEndpoints.Map(app);await app.StartAsync();using var client=app.GetTestClient();
        foreach(var endpoint in new[]{"fingerprints","fingerprints/profile-notation-v2","fingerprints/profile-notation-v2?workspace=spoof"})
        foreach(var (role,status) in new (string?,HttpStatusCode)[]{(null,HttpStatusCode.Unauthorized),("student",HttpStatusCode.Forbidden),("teacher",HttpStatusCode.Forbidden),("owner",HttpStatusCode.Forbidden)})
        {using var req=new HttpRequestMessage(HttpMethod.Get,"/api/v1/teacher/practice/import/"+endpoint);if(role is not null)req.Headers.Add("X-QA-Role",role);req.Headers.Add("Origin",PracticeOwnerImportEndpoints.PrimarySite);using var res=await client.SendAsync(req);Assert.Equal(status,res.StatusCode);}
    }
    private sealed class QaAuth(IOptionsMonitor<AuthenticationSchemeOptions> options,ILoggerFactory logger,UrlEncoder encoder):AuthenticationHandler<AuthenticationSchemeOptions>(options,logger,encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if(!Request.Headers.TryGetValue("X-QA-Role",out var v))return Task.FromResult(AuthenticateResult.NoResult());var role=v.ToString();
            var p=new ClaimsPrincipal(new ClaimsIdentity(new[]{new Claim("role",role=="student"?"student":"teacher"),new Claim("workspace_role",role),new Claim("workspace_id",Guid.NewGuid().ToString("D")),new Claim("membership_id",Guid.NewGuid().ToString("D"))},Scheme.Name));return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(p,Scheme.Name)));
        }
    }
}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaProfileNotationV2DigestOnlyIsolationAndLegacyBytesUnchanged()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Explicit disposable database required.");
        var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        if(cs.Host!="127.0.0.1"||cs.Port!=15432||cs.Database!="platform_tests"||cs.Username!="platform_tests")throw new InvalidOperationException("Explicit disposable practice database required.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(120));var ct=lifetime.Token;await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-profile-v2-north","qa-profile-v2-north@example.invalid","owner");var south=await SeedAsync(factory,"qa-profile-v2-south","qa-profile-v2-south@example.invalid","owner");
        await using var db=new NpgsqlConnection(cs.ConnectionString);await db.OpenAsync(ct);
        var favorable=Guid.NewGuid();var unsupported=Guid.NewGuid();var held=Guid.NewGuid();var foreign=Guid.NewGuid();var other=Guid.NewGuid();var family=Guid.NewGuid();var heldPrefix=Guid.NewGuid();
        await using(var tx=await db.BeginTransactionAsync(ct))
        {
            await using var seed=new NpgsqlCommand("""
                CREATE TEMP TABLE qa_profile(w uuid,id uuid,source text,exam text,subject text,route text,latex text,family text) ON COMMIT DROP;
                INSERT INTO qa_profile VALUES
                (@north,@favorable,'ready',@exam,'Математика','https://example.invalid/ready','x+1',NULL),
                (@north,@unsupported,'unsupported',@exam,'Математика','https://example.invalid/unsupported','2x',NULL),
                (@north,@heldTask,'held',@exam,'Математика',@heldRoute,'x+1',NULL),
                (@north,@heldPrefixTask,@heldPrefix,@exam,'Математика','https://example.invalid/held','x+1',NULL),
                (@north,@family,'family',@exam,'Математика','https://example.invalid/family','x+1','linked'),
                (@south,@foreign,'foreign',@exam,'Математика','https://example.invalid/foreign','x+1',NULL),
                (@north,@other,'other','ОГЭ','Математика','https://example.invalid/other','x+1',NULL);
                INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) SELECT w,id,'synthetic',source,1 FROM qa_profile;
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest,family_id)
                  SELECT w,id,1,route,exam,subject,7,'topic','subtopic',jsonb_build_array(jsonb_build_object('type','text','text','PRIVATE_SENTINEL'),jsonb_build_object('type','math','latex',latex,'display',true)),'exact',repeat('a',64),family FROM qa_profile;
                INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) SELECT w,id,1,exam,subject,7,'topic','subtopic' FROM qa_profile;
                INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions) SELECT w,id,1,'{"kind":"exact","accepted":["PRIVATE_ANSWER"]}'::jsonb,'[{"blocks":[{"type":"text","text":"PRIVATE_SOLUTION"}]}]'::jsonb FROM qa_profile;
                """,db,tx);
            foreach(var (name,value) in new[]{("north",north.WorkspaceId),("south",south.WorkspaceId),("favorable",favorable),("unsupported",unsupported),("heldTask",held),("heldPrefixTask",heldPrefix),("family",family),("foreign",foreign),("other",other)})seed.Parameters.AddWithValue(name,NpgsqlDbType.Uuid,value);
            seed.Parameters.AddWithValue("exam",NpgsqlDbType.Text,PracticeMathBlueprint.ProfileExam);seed.Parameters.AddWithValue("heldRoute",NpgsqlDbType.Text,PracticeProfileNotationAudit.HeldRoutes[0]);seed.Parameters.AddWithValue("heldPrefix",NpgsqlDbType.Text,PracticeProfileNotationAudit.HeldSourcePrefixes[0]+"1");await seed.ExecuteNonQueryAsync(ct);await tx.CommitAsync(ct);
        }
        var before=new StringWriter();await PracticeBankFingerprintAudit.AuditAsync(db,north.WorkspaceId,before,ct);
        var report=await PracticeProfileNotationAudit.ExportAsync(db,north.WorkspaceId,ct);var after=new StringWriter();await PracticeBankFingerprintAudit.AuditAsync(db,north.WorkspaceId,after,ct);Assert.Equal(before.ToString(),after.ToString());
        Assert.DoesNotContain("PRIVATE_",report);Assert.DoesNotContain("x+1",report);Assert.DoesNotContain("https://",report);Assert.DoesNotContain(held.ToString(),report);Assert.DoesNotContain(heldPrefix.ToString(),report);Assert.DoesNotContain(foreign.ToString(),report);Assert.DoesNotContain(other.ToString(),report);
        var lines=report.Split('\n',StringSplitOptions.RemoveEmptyEntries).Select(s=>JsonDocument.Parse(s).RootElement.Clone()).ToArray();Assert.Equal(4,lines.Length);
        var rows=lines[..^1].ToDictionary(x=>x.GetProperty("taskId").GetGuid());Assert.Equal("ready",rows[favorable].GetProperty("state").GetString());Assert.Equal(64,rows[favorable].GetProperty("notationDigest").GetString()!.Length);Assert.Equal(JsonValueKind.Null,rows[unsupported].GetProperty("notationDigest").ValueKind);Assert.Equal(JsonValueKind.Null,rows[family].GetProperty("notationDigest").ValueKind);
        Assert.False(lines[^1].GetProperty("globalUniquenessVerified").GetBoolean());Assert.True(lines[^1].GetProperty("candidateOnly").GetBoolean());
        await Assert.ThrowsAsync<PracticeBankAuditRejected>(()=>PracticeProfileNotationAudit.ExportAsync(db,Guid.NewGuid(),ct));
    }
}
