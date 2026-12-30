using System.Text.Json;
using System.IO.Compression;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

internal sealed class PrivateSlugFixtureFactAttribute:FactAttribute
{
    public PrivateSlugFixtureFactAttribute(){if(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("TAS_PROFILE_SLUG_REVIEW_FIXTURES")))Skip="Private exact source fixture not present; never count as pass.";}
}

public sealed class PracticeReviewedCurrentSlugSourceTests
{
    private static PracticeBankMetadataBackfill.Evidence Percent(Guid id)
    {
        const string raw="415d0cd924f113ad44d766f07da2f62a7fe8a5f0667fc9514b737064062873f5",obs="8211efcf2205319d3303a53d736020e664270e00020241257539b487b2d96395",wit="35c4ea6e79ac4905afbb5d0dbfbb8d0ff86faf0eb45a525fd90bc5bce5415fb5",pdf="1f20659e623aff313e59eab9bbe0e75d107765fd0108a106f650a319559ce458",slug="protsenty-v-2008-godu-v-gorodskom-kvartale";
        var hash=new string('a',64);var descriptor=new PracticeBankMetadataBackfill.CurrentSlugDescriptorProof("canonical-href-slug-v1","pct",pdf,null,null,false,false);
        var proof=new PracticeBankMetadataBackfill.CurrentSourceProof("captures/"+wit+".json",wit,"captures/"+obs+".jsonl",obs,hash,hash,false,false,SlugDescriptor:descriptor);
        return new("reviewed-current-source-membership-v1",Guid.NewGuid(),id,"bank-zadach-pdf","pdf:"+pdf+":1",1,hash,slug,"exact-reviewed-current-statement","MathЕГЭ","bank-zadach-mathege","https://bank-zadach.ru/task/"+slug,null,"TAS source observation agent","TAS independent public text reviewer","captures/"+raw+".json",raw,"current-source-membership-only-reviewed",Checks:new[]{"identity","statement","figures","bankBadge","sourceCorpus","currentScope"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:"https://bank-zadach.ru/tasks/65dbff2e-6e5f-43c9-9c81-7756eb7ed35b",CurrentSource:proof);
    }
    private static PracticeBankMetadataBackfill.Entry Entry(PracticeBankMetadataBackfill.Evidence e)=>new(e.TaskId,e.Provider,e.SourceId,e.ExpectedRevision,e.ExpectedDigest,[]);
    [Fact]
    public void LiteralSlugModeIsSeparateAndRejectsClaimsOrAlterations()
    {
        var e=Percent(Guid.NewGuid());var row=Entry(e);var p=e.CurrentSource!;var s=p.SlugDescriptor!;
        foreach(var (wire,ok) in new[]{("{\"rawBankCanonicalVerified\":true}",true),("{\"rawBankCanonicalVerified\":false}",false),("{}",false),("{\"rawBankCanonicalVerified\":\"true\"}",false),("{\"rawBankCanonicalVerified\":false,\"rawBankCanonicalVerified\":true}",false)})
        {using var doc=JsonDocument.Parse(wire);Assert.Equal(ok,PracticeBankMetadataBackfill.FinalSlugRegistryFlag(doc.RootElement));}
        Assert.True(PracticeBankMetadataBackfill.CurrentSourceIdentity(e,row));
        var mixed=e with{CurrentSource=p with{BulkDescriptor=new("reviewed-current-source-bulk-v1","profile10-concentration-fresh-1230","pdfs/cf3a8f481941ab9dc26b31bacca90ba1f0d655d4886282935aa8416dd6fc40bc.pdf","cf3a8f481941ab9dc26b31bacca90ba1f0d655d4886282935aa8416dd6fc40bc")}};
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(mixed,row));Assert.False(PracticeBankMetadataBackfill.CurrentSlugIdentity(mixed,row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{SlugDescriptor=s with{SourceUuidVerified=true}}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{HistoricalImportOriginVerified=true}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{PrivateContentReviewed=true}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{SlugDescriptor=s with{SourcePdfWitnessPresent=true}}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{SlugDescriptor=s with{Scope="water"}}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{SlugDescriptor=null}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{WitnessSha256=new string('b',64)}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{RawLabel="ФИПИ"},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{SourceRef=e.SourceRef+"?bank=x"},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e,row with{ExpectedRevision=2}));
        var json=JsonSerializer.Serialize(p with{SlugDescriptor=null},new JsonSerializerOptions(JsonSerializerDefaults.Web));Assert.DoesNotContain("slugDescriptor",json);
        var required=JsonSerializer.Serialize(s,new JsonSerializerOptions(JsonSerializerDefaults.Web)).Replace("\"sourceUuidVerified\":false,","");Assert.Throws<JsonException>(()=>JsonSerializer.Deserialize<PracticeBankMetadataBackfill.CurrentSlugDescriptorProof>(required,new JsonSerializerOptions(JsonSerializerDefaults.Web)));
    }
    [Theory]
    [InlineData("protsenty-valid-2",true)]
    [InlineData("a9a4e91e-8ee8-482d-b31f-f56418a6f36f",false)]
    [InlineData("/task/protsenty-valid",false)]
    [InlineData("protsenty-valid?bank=x",false)]
    [InlineData("protsenty-%61",false)]
    [InlineData("Protsenty-valid",false)]
    [InlineData("protsenty--valid",false)]
    [InlineData("protsenty-валид",false)]
    public void SlugSpelling(string value,bool valid)=>Assert.Equal(valid,PracticeBankMetadataBackfill.ValidLiteralSlug(value));
    [Theory]
    [InlineData("В $2000$ году — $300\\%$.","В 2000 году — 300%.")]
    [InlineData("На $0{,}12$.","На 0,12.")]
    [InlineData("В $10{:}00$ из $A$ в $B$.","В 10:00 из A в B.")]
    [InlineData("На $7.$ Ответ", "На 7. Ответ")]
    [InlineData("$2x$",null)]
    [InlineData("$\\frac{1}{2}$",null)]
    [InlineData("$$1$$",null)]
    public void ExactClosedRenderer(string raw,string? text)=>Assert.Equal(text,PracticeBankMetadataBackfill.RenderCurrentSlug(raw));
    [Fact]
    public void FullScopeCannotBeSplitOrMixed()
    {
        var e=Percent(Guid.NewGuid());var all=Enumerable.Range(0,8).Select(_=>Percent(Guid.NewGuid())).ToArray();PracticeBankMetadataBackfill.RequireCurrentSlugBatch(all,8);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireCurrentSlugBatch(all[..7],7));
        var mixed=all.ToArray();mixed[0]=e with{CurrentSource=e.CurrentSource! with{SlugDescriptor=null}};Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireCurrentSlugBatch(mixed,8));
    }
    [Fact]
    public async Task CurrentSlugLoadAsyncRejectsSyntheticRecomputedCorpus()
    {
        var tmp=Directory.CreateTempSubdirectory("slug-proof-qa-");
        try
        {
            var e=Percent(Guid.NewGuid());var id=PracticeImport.StableId(e.WorkspaceId,e.Provider,"task",e.SourceId);e=e with{TaskId=id};
            var bytes=System.Text.Encoding.UTF8.GetBytes("{\"synthetic\":true}");var sha=Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes));
            // Recompute attacker-controlled raw and evidence digests. Compiled scope remains immutable.
            e=e with{CaptureSha256=sha,CaptureFile="captures/"+sha+".json"};Directory.CreateDirectory(Path.Combine(tmp.FullName,"captures"));Directory.CreateDirectory(Path.Combine(tmp.FullName,"evidence"));File.WriteAllBytes(Path.Combine(tmp.FullName,e.CaptureFile),bytes);
            var j=new JsonSerializerOptions(JsonSerializerDefaults.Web);var ev=JsonSerializer.SerializeToUtf8Bytes(e,j);var hash=Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(ev));var ef="evidence/"+hash+".json";File.WriteAllBytes(Path.Combine(tmp.FullName,ef),ev);
            var m=new PracticeBankMetadataBackfill.Manifest(1,e.WorkspaceId,"qa-slug-fake",[new(id,e.Provider,e.SourceId,e.ExpectedRevision,e.ExpectedDigest,[new(e.BankId,e.RawLabel,ef,hash)])]);var path=Path.Combine(tmp.FullName,"manifest.json");File.WriteAllBytes(path,JsonSerializer.SerializeToUtf8Bytes(m,j));
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.LoadAsync(path,CancellationToken.None));
        }
        finally{tmp.Delete(true);}
    }
    [PrivateSlugFixtureFact]
    public async Task AuthenticPinnedCorpusLoadAndTamperWhenPrivateFixtureDirectoryProvided()
    {
        // Explicit offline test input. No production DB/HTTP/owner session.
        var root=Environment.GetEnvironmentVariable("TAS_PROFILE_SLUG_REVIEW_FIXTURES");if(string.IsNullOrEmpty(root))throw new InvalidOperationException("Private offline review fixture directory required.");
        foreach(var (scope,count) in new[]{("pct",8),("prob",2),("water",2),("work",12)})
        {
            var bytes=File.ReadAllBytes(Path.Combine(root,scope+".zip"));var tmp=Directory.CreateTempSubdirectory("slug-proof-qa-");
            try{var loaded=await PracticeOwnerBankMetadataEndpoints.LoadZipAsync(bytes,tmp.FullName,CancellationToken.None);Assert.Equal(count,loaded.Manifest.Entries.Length);Assert.All(loaded.Evidence.Values.SelectMany(x=>x),e=>{Assert.False(e.CurrentSource!.HistoricalImportOriginVerified);Assert.False(e.CurrentSource.PrivateContentReviewed);Assert.False(e.CurrentSource.SlugDescriptor!.SourceUuidVerified);});}finally{tmp.Delete(true);}
            using var input=new MemoryStream(bytes);using var src=new ZipArchive(input,ZipArchiveMode.Read);using var changed=new MemoryStream();
            using(var dst=new ZipArchive(changed,ZipArchiveMode.Create,true))foreach(var f in src.Entries){var x=dst.CreateEntry(f.FullName);x.ExternalAttributes=0;using var rs=f.Open();using var ws=x.Open();await rs.CopyToAsync(ws);if(f.FullName.StartsWith("captures/",StringComparison.Ordinal))ws.WriteByte(0);}
            tmp=Directory.CreateTempSubdirectory("slug-proof-qa-");try{await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOwnerBankMetadataEndpoints.LoadZipAsync(changed.ToArray(),tmp.FullName,CancellationToken.None));}finally{tmp.Delete(true);}
        }
    }
}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaCurrentSlugSyntheticAliasDuplicateCasAndImmutableClone()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=lifetime.Token;await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-slug-north","qa-slug-north@example.invalid","owner");var south=await SeedAsync(factory,"qa-slug-south","qa-slug-south@example.invalid","owner");var w=north.WorkspaceId;
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        const string provider="bank-zadach-pdf",route="https://bank-zadach.ru/tasks/72c748b9-0504-4913-b093-8af4ffb2cddb",topic="Вероятности сложных событий",subtopic="Комбинаторная вероятность",archived="870de6d3f7b01e4f6afd8bd000d9b8bd4a175ba765551df21abcc90216efee02",raw="16de72fada0aea32b9613f61e130775c0d3ae7da59a2b4ead73fef4f4ae7e834",obs="362b896b86ff969b97765700edb72abd0ec628e1891778252576be37a12cc868",wit="8dfdcf19b361b7664d7450e9449e6069babb29598226a2a37c0930c39a8c1efa";
        var digest=new string('a',64);var json=new JsonSerializerOptions(JsonSerializerDefaults.Web);var rows=new List<PracticeBankMetadataBackfill.Entry>();var reviews=new Dictionary<Guid,PracticeBankMetadataBackfill.Evidence[]>();
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES({w},'bank-not-verified','Банк не установлен (PDF)'),({w},'bank-zadach-fipi','ФИПИ')""",ct);
        async Task Seed(Guid ws,Guid id,string srcProvider,string sid,string sourceUrl,string statement)
        {
            await using var tx=await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) VALUES({ws},{id},{srcProvider},{sid},1)""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest)
                VALUES({ws},{id},1,{sourceUrl},{PracticeMathBlueprint.ProfileExam},{PracticeMathBlueprint.Subject},5,{topic},{subtopic},CAST({statement} AS jsonb),'exact',{digest})
                """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) VALUES({ws},{id},1,{PracticeMathBlueprint.ProfileExam},{PracticeMathBlueprint.Subject},5,{topic},{subtopic})""",ct);
            const string answer="""{"kind":"exact","accepted":["6"]}""",solution="""[{"blocks":[{"type":"text","text":"Synthetic solution"}]}]""";
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions) VALUES({ws},{id},1,CAST({answer} AS jsonb),CAST({solution} AS jsonb))""",ct);
            await tx.CommitAsync(ct);
        }
        string Statement(string text)=>JsonSerializer.Serialize(new[]{new{type="text",text}},json);
        for(int i=1;i<=2;i++)
        {
            var sid="pdf:"+archived+":"+i;var id=PracticeImport.StableId(w,provider,"task",sid);var statement=Statement("Synthetic condition "+i);await Seed(w,id,provider,sid,route,statement);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year) VALUES({w},{id},1,'bank-not-verified',{route},NULL)""",ct);
            using var doc=JsonDocument.Parse(statement);var fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);var slug="qa-synthetic-slug-"+i;var href="https://bank-zadach.ru/task/"+slug;
            var p=new PracticeBankMetadataBackfill.CurrentSourceProof("captures/"+wit+".json",wit,"captures/"+obs+".jsonl",obs,fp.StatementExactDigest,fp.ReadingCandidateDigest,false,false,SlugDescriptor:new("canonical-href-slug-v1","prob",archived,null,null,false,false));
            // Deliberately synthetic Loaded object to exercise only the relational guards and clone. Separate exact LoadAsync tests validate content pins.
            var e=new PracticeBankMetadataBackfill.Evidence("reviewed-current-source-membership-v1",w,id,provider,sid,1,digest,slug,"exact-reviewed-current-statement","ФИПИ","bank-zadach-fipi",href,null,"TAS source observation agent","TAS independent public text reviewer","captures/"+raw+".json",raw,"current-source-membership-only-reviewed",Checks:new[]{"identity","statement","figures","bankBadge","sourceCorpus","currentScope"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:route,CurrentSource:p);
            reviews[id]=[e];rows.Add(new(id,provider,sid,1,digest,[new(e.BankId,e.RawLabel,"evidence/"+digest+".json",digest)]));
        }
        var input=new PracticeBankMetadataBackfill.Loaded(new(1,w,"qa-slug-synthetic-plan",rows.ToArray()),digest,reviews);
        var first=rows[0];var e1=reviews[first.TaskId][0];var aliasId=Guid.NewGuid();var foreign=Guid.NewGuid();await Seed(south.WorkspaceId,foreign,"qa-other",e1.SourceRef,e1.SourceRef,Statement("Synthetic condition 1"));
        async Task<int> Revision(Guid id)=>await db.Database.SqlQuery<int>($"""SELECT latest_revision AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={w} AND id={id}""").SingleAsync(ct);
        async Task Reject(){await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));}
        await Seed(w,aliasId,"qa-other","qa-alias-id","https://example.invalid/alias",Statement("Different synthetic condition"));
        foreach(var alias in new[]{e1.ObservedSourceId!,e1.SourceRef,"/task/"+e1.ObservedSourceId,"slug:"+e1.ObservedSourceId,first.SourceId})
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET source_id={alias} WHERE workspace_id={w} AND id={aliasId}""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
            await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET source_id='qa-alias-id' WHERE workspace_id={w} AND id={aliasId}""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET source_url={alias} WHERE workspace_id={w} AND task_id={aliasId}""",ct);await Reject();
            await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET source_url='https://example.invalid/alias' WHERE workspace_id={w} AND task_id={aliasId}""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year) VALUES({w},{aliasId},1,'bank-not-verified',{alias},NULL)""",ct);await Reject();
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND task_id={aliasId}""",ct);
        }
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET statement=CAST({Statement("Synthetic condition 1")} AS jsonb) WHERE workspace_id={w} AND task_id={aliasId}""",ct);await Reject();
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET statement=CAST({Statement("Different synthetic condition")} AS jsonb) WHERE workspace_id={w} AND task_id={aliasId}""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-current-source-slug-identity-v1',{e1.ObservedSourceId},{digest},now())""",ct);await Reject();await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-current-source-slug-identity-v1'""",ct);
        // A prefixed literal alias must conflict exactly, never by mere prefix.
        var prefixed="slug:"+e1.ObservedSourceId;var oldReceipt=$"{aliasId:D}:1:1:{prefixed}:review";
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-metadata-evidence-v1',{oldReceipt},{digest},now())""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-metadata-evidence-v1' AND snapshot_id={oldReceipt}""",ct);
        foreach(var providerName in new[]{"tas-bank-current-source-bulk-identity-v1","tas-bank-original-occurrence-alias-v1"})
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{providerName},{prefixed},{digest},now())""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={providerName} AND snapshot_id={prefixed}""",ct);
        }
        var nearAlias=prefixed+"-extra";var nearReceipt=$"{aliasId:D}:1:1:{nearAlias}:review";
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET source_id={nearAlias} WHERE workspace_id={w} AND id={aliasId}""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-metadata-evidence-v1',{nearReceipt},{digest},now())""",ct);
        Assert.Equal(2,(await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct)).Changes.Length);Assert.Equal(1,await Revision(first.TaskId));
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-metadata-evidence-v1' AND snapshot_id={nearReceipt}""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET source_id='qa-alias-id' WHERE workspace_id={w} AND id={aliasId}""",ct);
        var otherDigest=new string('b',64);await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET content_digest={otherDigest} WHERE workspace_id={w} AND task_id={first.TaskId}""",ct);await Reject();await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET content_digest={digest} WHERE workspace_id={w} AND task_id={first.TaskId}""",ct);
        var plan=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct);Assert.Equal(2,plan.Changes.Length);Assert.Equal(1,await Revision(first.TaskId));
        var applied=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct);Assert.Equal(2,applied.Changes.Length);
        foreach(var row in rows){Assert.Equal(2,await Revision(row.TaskId));Assert.True(await db.Database.SqlQuery<bool>($"""
            SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest')) AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AS "Value"
            FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b ON (b.workspace_id,b.task_id)=(a.workspace_id,a.task_id)
            JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
            JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
            WHERE a.workspace_id={w} AND a.task_id={row.TaskId} AND a.revision=1 AND b.revision=2
            """).SingleAsync(ct));}
        Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct)).AlreadyCommitted);
    }
}
