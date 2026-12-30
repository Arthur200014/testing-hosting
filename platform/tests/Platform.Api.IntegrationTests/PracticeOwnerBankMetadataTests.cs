using System.IO.Compression;
using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeOwnerBankMetadataTests
{
    internal static byte[] Zip(params (string Name,byte[] Bytes,int Attr)[] entries)
    {
        using var buffer=new MemoryStream();
        using(var archive=new ZipArchive(buffer,ZipArchiveMode.Create,true))
            foreach(var (name,bytes,attr) in entries)
            {
                var e=archive.CreateEntry(name,CompressionLevel.Optimal);e.ExternalAttributes=attr;
                using var output=e.Open();output.Write(bytes);
            }
        return buffer.ToArray();
    }
    internal static (string Name,byte[] Bytes,int Attr)[] Fixture(Guid? workspace=null,string? sourceId=null,string? contentDigest=null)
    {
        var o=new JsonSerializerOptions(JsonSerializerDefaults.Web);
        string Hash(byte[] bytes)=>Convert.ToHexStringLower(SHA256.HashData(bytes));
        var w=workspace??Guid.NewGuid();var sid=sourceId??Guid.NewGuid().ToString("D");var provider="bank-zadach";
        var id=PracticeImport.StableId(w,provider,"task",sid);var expected=contentDigest??new string('a',64);
        var capture=JsonSerializer.SerializeToUtf8Bytes(new{synthetic=true,source=sid,bank="СтатГрад 17.12.2026"},o);
        var capHash=Hash(capture);var capPath="captures/"+capHash+".json";
        var evidence=new PracticeBankMetadataBackfill.Evidence("source-card-badge",w,id,provider,sid,1,expected,sid,"exact-source-id",
            "СтатГрад 17.12.2026","statgrad-date","https://bank-zadach.ru/task/"+sid,2026,"A","B",capPath,capHash,"independently-verified",SourceDate:"2026-12-17",
            Checks:new[]{"identity","statement","answer","solution","figures","bankBadge"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:"https://bank-zadach.ru/tasks/"+Guid.NewGuid().ToString("D")+"?bank=bank-statgrad");
        var review=JsonSerializer.SerializeToUtf8Bytes(evidence,o);var reviewHash=Hash(review);var reviewPath="evidence/"+reviewHash+".json";
        var manifest=new PracticeBankMetadataBackfill.Manifest(1,w,"synthetic",[new(id,provider,sid,1,expected,[new("statgrad-date","СтатГрад 17.12.2026",reviewPath,reviewHash)])]);
        return [("manifest.json",JsonSerializer.SerializeToUtf8Bytes(manifest,o),0),(reviewPath,review,0),(capPath,capture,0)];
    }
    [Fact]
    public async Task OwnerBankMetadataArchiveExactCaptureAndReview()
    {
        var dir=Directory.CreateTempSubdirectory("bank-meta-http-test-");
        try {
            var fixture=Fixture();
            var loaded=await PracticeOwnerBankMetadataEndpoints.LoadZipAsync(Zip(fixture),dir.FullName,CancellationToken.None);
            Assert.Single(loaded.Manifest.Entries);
            Assert.Single(loaded.Evidence);
            Assert.Equal(loaded.Manifest.Entries[0].SourceId,loaded.Evidence.Values.Single()[0].ObservedSourceId);
            Assert.Equal("СтатГрад 17.12.2026",loaded.Evidence.Values.Single()[0].RawLabel);
            Assert.Equal("2026-12-17",loaded.Evidence.Values.Single()[0].SourceDate);
            Assert.Equal(2026,loaded.Evidence.Values.Single()[0].Year);
            Assert.EndsWith("?bank=bank-statgrad",loaded.Evidence.Values.Single()[0].EvidencePageUrl);
        }finally{dir.Delete(true);}
    }

    [Theory]
    [InlineData("../bad.json",0)]
    [InlineData("manifest.json",0)]
    [InlineData("captures/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png",0)]
    [InlineData("evidence/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json",unchecked((int)0xa0000000))]
    public async Task OwnerBankMetadataArchiveRejectsUnreferencedTraversalDuplicateLinks(string name,int attrs)
    {
        var dir=Directory.CreateTempSubdirectory("bank-meta-http-test-");
        try{
            var zip=Zip([..Fixture(),(name,new byte[]{1,2,3},attrs)]);
            Assert.Equal("PRACTICE_BANK_METADATA_ARCHIVE_PATH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOwnerBankMetadataEndpoints.LoadZipAsync(zip,dir.FullName,CancellationToken.None))).Message);
        }finally{dir.Delete(true);}
    }
    [Fact]
    public async Task OwnerBankMetadataArchiveRejectsModifiedCapture()
    {
        var dir=Directory.CreateTempSubdirectory("bank-meta-http-test-");
        try{
            var fixture=Fixture();fixture[2]=(fixture[2].Name,new byte[]{1,2,3},0);
            Assert.Equal("PRACTICE_BANK_METADATA_CAPTURE_DIGEST",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOwnerBankMetadataEndpoints.LoadZipAsync(Zip(fixture),dir.FullName,CancellationToken.None))).Message);
        }finally{dir.Delete(true);}
    }
    [Fact]
    public void NormalImportTokenCannotAuthorizeMetadataRepair()
    {
        var signer=new PracticeImportPlanSigner();var w=Guid.NewGuid();var member=Guid.NewGuid();
        var zip=new string('a',64);var manifest=new string('b',64);var now=DateTimeOffset.UtcNow;
        var normal=signer.Create(w,member,zip,manifest,now);
        var bind=PracticeOwnerBankMetadataEndpoints.PlanBinding(zip);
        var meta=signer.Create(w,member,bind,manifest,now);
        Assert.False(signer.Verify(normal,w,member,bind,now,out _));
        Assert.False(signer.Verify(meta,w,member,zip,now,out _));
        Assert.True(signer.Verify(meta,w,member,bind,now,out _));
        Assert.False(signer.Verify(meta,Guid.NewGuid(),member,bind,now,out _));
        Assert.False(signer.Verify(meta,w,Guid.NewGuid(),bind,now,out _));
        Assert.False(signer.Verify(meta,w,member,bind,now.AddSeconds(601),out _));
    }
    [Fact]
    public async Task OwnerBankMetadataHttpRejectsAnonymousOtherRolesNonPrimaryBeforePayload()
    {
        var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="IntegrationTests"});
        b.WebHost.UseTestServer();
        b.Services.AddAuthentication("qa").AddScheme<AuthenticationSchemeOptions,QaAuth>("qa",_=>{});
        b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner")));
        b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=2;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});
        b.Services.AddDbContext<PlatformDbContext>();
        b.Services.AddSingleton<PracticeImportPlanSigner>();
        b.Services.AddSingleton(TimeProvider.System);
        b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
            await using var app=b.Build();
        app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerBankMetadataEndpoints.Map(app);
        await app.StartAsync();using var client=app.GetTestClient();
        foreach(var endpoint in new[]{"plan","apply","classification/plan","classification/apply"})
        foreach(var (role,status) in new (string?,HttpStatusCode)[]{
            (null,HttpStatusCode.Unauthorized),("student",HttpStatusCode.Forbidden),("teacher",HttpStatusCode.Forbidden),("owner",HttpStatusCode.Forbidden)})
        {
            using var request=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/bank-metadata/"+endpoint);
            if(role is not null)request.Headers.Add("X-QA-Role",role);
            request.Headers.Add("Origin",PracticeOwnerImportEndpoints.PrimarySite);
            request.Content=new ByteArrayContent(new byte[]{1,2,3});
            using var response=await client.SendAsync(request);
            Assert.Equal(status,response.StatusCode);
        }
    }
    private sealed class QaAuth(IOptionsMonitor<AuthenticationSchemeOptions> options,ILoggerFactory logger,UrlEncoder encoder)
        :AuthenticationHandler<AuthenticationSchemeOptions>(options,logger,encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if(!Request.Headers.TryGetValue("X-QA-Role",out var values))return Task.FromResult(AuthenticateResult.NoResult());
            var role=values.ToString();var p=new ClaimsPrincipal(new ClaimsIdentity(new[]{
                new Claim("role",role=="student"?"student":"teacher"),new Claim("workspace_role",role),
                new Claim("workspace_id",Guid.NewGuid().ToString("D")),new Claim("membership_id",Guid.NewGuid().ToString("D"))
            },Scheme.Name));
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(p,Scheme.Name)));
        }
    }
}
