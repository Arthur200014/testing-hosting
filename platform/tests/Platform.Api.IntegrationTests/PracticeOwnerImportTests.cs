using System.IO.Compression;
using System.Net;
using System.Security.Claims;
using System.Text.Encodings.Web;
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
using System.Security.Cryptography;
using System.Text;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeOwnerImportTests
{
    private static readonly byte[] EmptyManifest=Encoding.UTF8.GetBytes("""
        {"schemaVersion":1,"source":{"provider":"qa","snapshotId":"owner-import-plan"},"tasks":[],"assets":[],"variants":[],"skills":[],"quarantine":[]}
        """);
    private static byte[] Zip(params (string Name,byte[] Bytes,int Attr)[] entries)
    {
        using var buffer=new MemoryStream();
        using(var archive=new ZipArchive(buffer,ZipArchiveMode.Create,true))
        {
            foreach(var (name,bytes,attr) in entries)
            {
                var e=archive.CreateEntry(name,CompressionLevel.Optimal);e.ExternalAttributes=attr;
                using var output=e.Open();output.Write(bytes);
            }
        }
        return buffer.ToArray();
    }

    [Fact]
    public async Task OwnerImportZipPlanReadsOnlyManifestAndExactDigest()
    {
        var temp=Directory.CreateTempSubdirectory("practice-owner-test-");
        try
        {
            var bytes=Zip(("manifest.json",EmptyManifest,0));
            var plan=await PracticeOwnerImportEndpoints.LoadZipAsync(bytes,temp.FullName,CancellationToken.None);
            Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(bytes)),plan.ArchiveDigest);
            Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(EmptyManifest)),plan.Content.Digest);
            Assert.Equal(0,plan.Content.Summary.Tasks);
            Assert.Equal(0,plan.Content.Summary.AssetBytes);
            Assert.Single(Directory.GetFiles(temp.FullName));
            Assert.Equal(EmptyManifest,File.ReadAllBytes(Path.Combine(temp.FullName,"manifest.json")));
            // LoadZipAsync has no database, S3, or writer dependency.
        }
        finally{temp.Delete(true);}
    }

    [Fact]
    public async Task OwnerImportInsertOnlyIsExplicitTasksOnlyAndRejectsEmptyOrMixedPackages()
    {
        var root=System.Text.Json.Nodes.JsonNode.Parse(EmptyManifest)!;
        root["tasks"]=System.Text.Json.Nodes.JsonNode.Parse("""
            [{"sourceId":"qa-new","exam":"ОГЭ","subject":"Математика","number":2,"topic":"QA","subtopic":"QA",
            "memberships":[{"bankId":"qa","title":"QA"}],"statement":[{"type":"text","text":"QA"}],"answer":{"kind":"exact","accepted":["1"]},
            "solutions":[{"blocks":[{"type":"text","text":"QA solution"}]}],"stimulusId":"qa-stimulus","position":2}]
            """);
        async Task<PracticeImportArchiveLoaded> Load(System.Text.Json.Nodes.JsonNode value)
        {
            var temp=Directory.CreateTempSubdirectory("practice-insert-only-");
            try{return await PracticeOwnerImportEndpoints.LoadZipAsync(Zip(("manifest.json",Encoding.UTF8.GetBytes(value.ToJsonString()),0)),temp.FullName,CancellationToken.None);}
            finally{temp.Delete(true);}
        }
        Assert.Null((await Load(root)).Content.Manifest.InsertOnly);
        root["insertOnly"]=true;Assert.True((await Load(root)).Content.Manifest.InsertOnly);
        foreach(var field in new[]{"variants","skills"})
        {
            var mixed=root.DeepClone();mixed[field]=new System.Text.Json.Nodes.JsonArray(new System.Text.Json.Nodes.JsonObject());
            Assert.Equal("PRACTICE_IMPORT_INSERT_ONLY_SHAPE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(mixed))).Message);
        }
        foreach(var quarantine in new[]{"[{}]","{}","123","\"broken\""})
        {
            var held=root.DeepClone();held["quarantine"]=System.Text.Json.Nodes.JsonNode.Parse(quarantine);
            Assert.Equal("PRACTICE_IMPORT_INSERT_ONLY_QUARANTINE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(held))).Message);
        }
        var normalHeld=root.DeepClone();normalHeld["insertOnly"]=false;
        normalHeld["quarantine"]=System.Text.Json.Nodes.JsonNode.Parse("[{}]");
        // Ordinary archive imports retain their existing quarantine handling.
        Assert.Equal("PRACTICE_ARCHIVE_MANIFEST_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(normalHeld))).Message);
        var empty=root.DeepClone();empty["tasks"]=new System.Text.Json.Nodes.JsonArray();
        Assert.Equal("PRACTICE_IMPORT_INSERT_ONLY_SHAPE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(empty))).Message);
        root["insertOnly"]="true";
        Assert.Equal("PRACTICE_IMPORT_INVALID_JSON",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(root))).Message);
    }

    [Theory]
    [InlineData("../manifest.json",0)]
    [InlineData("/manifest.json",0)]
    [InlineData("assets/../../escape.png",0)]
    [InlineData("assets\\evil.png",0)]
    [InlineData("ASSETS/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png",0)]
    [InlineData("assets/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.svg",0)]
    [InlineData("assets/",0)]
    [InlineData("not-in-manifest.txt",0)]
    [InlineData("manifest.json",0)]
    [InlineData("assets/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png",unchecked((int)0xa0000000))]
    [InlineData("assets/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png",0x400)]
    public async Task OwnerImportRejectsUnexpectedTraversalDuplicatesAndLinks(string name,int attrs)
    {
        var temp=Directory.CreateTempSubdirectory("practice-owner-test-");
        try
        {
            var zip=Zip(("manifest.json",EmptyManifest,0),(name,new byte[]{1,2,3},attrs));
            var rejected=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOwnerImportEndpoints.LoadZipAsync(zip,temp.FullName,CancellationToken.None));
            Assert.Equal("PRACTICE_ARCHIVE_ENTRY_REJECTED",rejected.Message);
        }
        finally{temp.Delete(true);}
    }

    [Fact]
    public async Task OwnerImportRejectsUnusedAssetsAndExpansion()
    {
        var path="assets/"+new string('a',64)+".png";
        var temp=Directory.CreateTempSubdirectory("practice-owner-test-");
        try{
            var zip=Zip(("manifest.json",EmptyManifest,0),(path,new byte[]{1,2,3},0));
            Assert.Equal("PRACTICE_ARCHIVE_MANIFEST_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOwnerImportEndpoints.LoadZipAsync(zip,temp.FullName,CancellationToken.None))).Message);
        }finally{temp.Delete(true);}
        temp=Directory.CreateTempSubdirectory("practice-owner-test-");
        try{
            var zip=Zip(("manifest.json",EmptyManifest,0),(path,new byte[PracticeOwnerImportEndpoints.MaxAssetBytes+1],0));
            Assert.Equal("PRACTICE_ARCHIVE_SIZE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOwnerImportEndpoints.LoadZipAsync(zip,temp.FullName,CancellationToken.None))).Message);
        }finally{temp.Delete(true);}
    }

    [Fact]
    public async Task OwnerImportValidatedImagePackagePlansWithoutStorage()
    {
        var image=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDb8AAAAASUVORK5CYII=");
        var digest=Convert.ToHexStringLower(SHA256.HashData(image));
        var name="assets/"+digest+".png";
        var manifest=System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(new{
            schemaVersion=1,source=new{provider="qa",snapshotId="asset-plan"},
            assets=new[]{new{id=digest,sha256=digest,mediaType="image/png",file=name,bytes=image.Length}},
            quarantine=Array.Empty<object>(),variants=Array.Empty<object>(),skills=Array.Empty<object>(),
            tasks=new[]{new{sourceId="qa-task",exam="ЕГЭ",subject="Физика",number=1,topic="QA",subtopic="QA",
                memberships=new[]{new{bankId="qa",title="QA"}},statement=new[]{new{type="image",assetId=digest,alt="QA figure"}},
                answer=new{kind="exact",accepted=new[]{"1"}},solutions=new[]{new{title="QA",blocks=new[]{new{type="text",text="QA solution"}}}}}}
        });
        var temp=Directory.CreateTempSubdirectory("practice-owner-test-");
        try{
            var plan=await PracticeOwnerImportEndpoints.LoadZipAsync(Zip(("manifest.json",manifest,0),(name,image,unchecked((int)0x81a40000))),temp.FullName,CancellationToken.None);
            Assert.Equal(1,plan.Content.Summary.Tasks);
            Assert.Equal(1,plan.Content.Summary.Assets);
            Assert.Equal((long)image.Length,plan.Content.Summary.AssetBytes);
            Assert.Equal(image,File.ReadAllBytes(Path.Combine(temp.FullName,name)));
        }finally{temp.Delete(true);}
    }

    [Theory]
    [InlineData("17.txt", "attachment", "text/plain", "txt", true)]
    [InlineData("data file.txt", "attachment", "text/plain", "txt", true)]
    [InlineData("../17.txt", "attachment", "text/plain", "txt", false)]
    [InlineData("bad..txt", "attachment", "text/plain", "txt", false)]
    [InlineData("bad .txt", "attachment", "text/plain", "txt", false)]
    [InlineData("bad.txt ", "attachment", "text/plain", "txt", false)]
    [InlineData("data.html", "attachment", "text/plain", "txt", false)]
    [InlineData("17.txt", "image", "text/plain", "txt", false)]
    [InlineData("17.txt", "attachment", "text/html", "txt", false)]
    [InlineData("17.txt", "attachment", "text/plain", "jpg", false)]
    public async Task OwnerImportTextAssetUseRequiresCanonicalTypeAndName(string name,string block,string mime,string extension,bool valid)
    {
        var payload=Encoding.UTF8.GetBytes("42\r\n-17\t43\nПример");
        var digest=Convert.ToHexStringLower(SHA256.HashData(payload));
        var file=$"assets/{digest}.{extension}";
        var manifest=System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(new{
            schemaVersion=1,source=new{provider="qa",snapshotId="attachment-plan"},
            assets=new[]{new{id=digest,sha256=digest,mediaType=mime,file,bytes=payload.Length}},
            quarantine=Array.Empty<object>(),variants=Array.Empty<object>(),skills=Array.Empty<object>(),
            tasks=new[]{new{sourceId="qa-attachment",exam="ЕГЭ",subject="Информатика",number=17,topic="QA",subtopic="QA",
                memberships=new[]{new{bankId="qa",title="QA"}},statement=new[]{new{type=block,assetId=digest,alt=name}},
                answer=new{kind="exact",accepted=new[]{"2 42"}},solutions=new[]{new{blocks=new[]{new{type="text",text="QA solution"}}}}}}
        });
        var tmp=Directory.CreateTempSubdirectory("practice-attachment-test-");
        try
        {
            var zip=Zip(("manifest.json",manifest,0),(file,payload,0));
            if(valid)
            {
                var plan=await PracticeOwnerImportEndpoints.LoadZipAsync(zip,tmp.FullName,CancellationToken.None);
                Assert.Equal(1,plan.Content.Summary.Assets);
                Assert.Equal(payload,File.ReadAllBytes(Path.Combine(tmp.FullName,file)));
            }
            else await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOwnerImportEndpoints.LoadZipAsync(zip,tmp.FullName,CancellationToken.None));
        }
        finally{tmp.Delete(true);}
    }

    [Fact]
    public void PracticeTextAssetRejectsControlInvalidUtf8OversizeAndWrongDigest()
    {
        foreach(var bytes in new[]{new byte[]{0},new byte[]{0xc2,0x85},new byte[]{0x7f},new byte[]{0xc0,0x80},new byte[]{0xff},new byte[PracticeAssetRef.MaxTextBytes+1]})
        {
            var digest=Convert.ToHexStringLower(SHA256.HashData(bytes));
            Assert.False(new PracticeAssetRef(Guid.NewGuid(),digest,digest,"text/plain",bytes.Length).Matches(bytes));
        }
        var payload=Encoding.UTF8.GetBytes("-1\t2\nтретье\r\n");
        var sha=Convert.ToHexStringLower(SHA256.HashData(payload));
        var reference=new PracticeAssetRef(Guid.NewGuid(),sha,sha,"text/plain",payload.Length);
        Assert.True(reference.Matches(payload));Assert.False(reference.Matches(new byte[payload.Length]));
    }

    [Fact]
    public void OwnerImportBudgetUsesProvisioned1GBTotalAndBoundedLargerArchives()
    {
        const long cap=1_000_000_000L;
        Assert.Equal(cap,PracticeOwnerImportEndpoints.MaxTotalPracticeAssetBytes);
        Assert.Equal(1024*1024,PracticeOwnerImportEndpoints.MaxAssetBytes);
        Assert.Equal(8*1024*1024,PracticeOwnerImportEndpoints.MaxArchiveAssetBytes);
        var atLimit=PracticeImport.CalculateAssetBudget(cap-19,19,cap);
        Assert.True(atLimit.Fits);Assert.Equal(cap,atLimit.ProjectedBytes);Assert.Equal(0,atLimit.RemainingBytes);
        var oneOver=PracticeImport.CalculateAssetBudget(cap-19,20,cap);
        Assert.False(oneOver.Fits);Assert.Equal(cap+1,oneOver.ProjectedBytes);Assert.Equal(0,oneOver.RemainingBytes);
        var knownOnly=PracticeImport.CalculateAssetBudget(cap-19,0,cap);
        Assert.True(knownOnly.Fits);Assert.Equal(19,knownOnly.RemainingBytes);
        Assert.False(PracticeImport.CalculateAssetBudget(cap+1,0,cap).Fits);
        Assert.Throws<PracticeImportRejected>(()=>PracticeImport.CalculateAssetBudget(long.MaxValue,1,cap));
        Assert.Throws<PracticeImportRejected>(()=>PracticeImport.CalculateAssetBudget(-1,0,cap));
    }

    [Fact]
    public void OwnerImportPlanTokenBindsBothHashesActorAndExpiry()
    {
        var signer=new PracticeImportPlanSigner();
        var w=Guid.NewGuid();var m=Guid.NewGuid();var archive=new string('a',64);var manifest=new string('b',64);
        var now=DateTimeOffset.FromUnixTimeSeconds(1800000000);var token=signer.Create(w,m,archive,manifest,now);
        Assert.True(signer.Verify(token,w,m,archive,now,out var match));Assert.Equal(manifest,match);
        Assert.False(signer.Verify(token,Guid.NewGuid(),m,archive,now,out _));
        Assert.False(signer.Verify(token,w,Guid.NewGuid(),archive,now,out _));
        Assert.False(signer.Verify(token,w,m,new string('d',64),now,out _));
        Assert.False(signer.Verify(token.Replace(manifest,new string('c',64),StringComparison.Ordinal),w,m,archive,now,out _));
        Assert.False(signer.Verify(token,w,m,archive,now.AddSeconds(601),out _));
        Assert.False(new PracticeImportPlanSigner().Verify(token,w,m,archive,now,out _));
    }

    [Fact]
    public async Task OwnerImportHttpRejectsAnonymousOtherRolesAndNonPrimaryOwner()
    {
        // TestHost only, no database provider and no real network/browser.
        // Route's existing named owner policy is required; the lightweight
        // synthetic policy/identity handler proves HTTP authorization runs
        // before ZIP parsing, and non-production owner fails the primary gate.
        var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="IntegrationTests"});
        b.WebHost.UseTestServer();
        b.Services.AddAuthentication("qa").AddScheme<AuthenticationSchemeOptions,QaAuth>("qa",_=>{});
        b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser()
            .RequireClaim("role","teacher").RequireClaim("workspace_role","owner")));
        b.Services.AddRateLimiter(o=>o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=2;r.QueueLimit=0;}));
        b.Services.AddDbContext<PlatformDbContext>();
        b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
        b.Services.AddSingleton<PracticeImportPlanSigner>();
        b.Services.AddSingleton(TimeProvider.System);
        await using var app=b.Build();
        app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();
        PracticeOwnerImportEndpoints.Map(app);
        await app.StartAsync();
        using var client=app.GetTestClient();
        foreach(var endpoint in new[]{"plan","apply"})
        foreach(var (role,status) in new (string?,HttpStatusCode)[]{
            (null,HttpStatusCode.Unauthorized),("student",HttpStatusCode.Forbidden),
            ("teacher",HttpStatusCode.Forbidden),("owner",HttpStatusCode.Forbidden)})
        {
            using var request=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/import/"+endpoint);
            if(role is not null)request.Headers.Add("X-QA-Role",role);
            request.Headers.Add("Origin",PracticeOwnerImportEndpoints.PrimarySite);
            // Intentionally invalid ZIP; none of these requests may parse it.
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
            var role=values.ToString();
            var principal=new ClaimsPrincipal(new ClaimsIdentity(new[]{
                new Claim("role",role=="student"?"student":"teacher"),new Claim("workspace_role",role),
                new Claim("workspace_id",Guid.NewGuid().ToString("D")),new Claim("membership_id",Guid.NewGuid().ToString("D"))
            },Scheme.Name));
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(principal,Scheme.Name)));
        }
    }

}
