using System.Text;
using System.Text.Json;
using System.IO.Compression;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
using Core=TestingHosting.Platform.Practice.PracticeReviewedCurrentBulkSource;
namespace TestingHosting.Platform.IntegrationTests;
internal sealed class PrivateBulkFixtureFactAttribute:FactAttribute
{
    public PrivateBulkFixtureFactAttribute(){if(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("TAS_PROFILE_BULK_REVIEW_FIXTURES")))Skip="Private exact source fixture not present; never count as pass.";}
}
public sealed class PracticeReviewedCurrentBulkSourceTests
{
    private static string H(byte[] b)=>Convert.ToHexStringLower(SHA256.HashData(b));
    private static byte[] J(object x)=>JsonSerializer.SerializeToUtf8Bytes(x);
    private static PracticeBankMetadataBackfill.Evidence Evidence(Guid id)
    {
        const string raw="c8aaf89076ff5e82244b8703336b219d7f9c7b8c0e281f26278bea6a7c7bb60e",obs="e44aa6fc5ab52130cfca10da0d8008e106406a9f6b0d6f142302e8891a90ed83",wit="5f1bcfa85dabcfdd90629eea2ca3b90e77537842d9addce7cf35ab37d7244121",pdf="cf3a8f481941ab9dc26b31bacca90ba1f0d655d4886282935aa8416dd6fc40bc",archived="d03093fb7f538bd47d43803f235220daed2bfeb6cbd81d76ec50d4d55e7e5988";
        var hash=new string('a',64);var proof=new PracticeBankMetadataBackfill.CurrentSourceProof("captures/"+wit+".json",wit,"captures/"+obs+".json",obs,hash,hash,false,false,BulkDescriptor:new(Core.Mode,"profile10-concentration-fresh-1230","pdfs/"+pdf+".pdf",pdf));
        return new("reviewed-current-source-membership-v1",Guid.NewGuid(),id,"bank-zadach-pdf","pdf:"+archived+":1",1,hash,"synthetic-literal-slug","exact-reviewed-current-statement","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/synthetic-literal-slug",null,"TAS source observation agent","TAS independent public text reviewer","captures/"+raw+".json",raw,"current-source-membership-only-reviewed",Checks:new[]{"identity","statement","figures","bankBadge","sourceCorpus","currentScope"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:"https://bank-zadach.ru/tasks/ddf28525-be2e-4534-8a5b-ef3036128be9",CurrentSource:proof);
    }
    private static PracticeBankMetadataBackfill.Entry Entry(PracticeBankMetadataBackfill.Evidence e)=>new(e.TaskId,e.Provider,e.SourceId,e.ExpectedRevision,e.ExpectedDigest,[]);
    [Fact]
    public void BulkCurrentOnlyScopePinsAndLegacyCap()
    {
        var e=Evidence(Guid.NewGuid());var row=Entry(e);var p=e.CurrentSource!;var q=p.BulkDescriptor!;
        Assert.True(PracticeBankMetadataBackfill.CurrentSourceIdentity(e,row));
        var mixed=e with{CurrentSource=p with{SlugDescriptor=new("canonical-href-slug-v1","pct","1f20659e623aff313e59eab9bbe0e75d107765fd0108a106f650a319559ce458",null,null,false,false)}};
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(mixed,row));Assert.False(PracticeBankMetadataBackfill.CurrentBulkIdentity(mixed,row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{BulkDescriptor=q with{Scope="movement44"}}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{EvidencePageUrl="https://bank-zadach.ru/tasks/c77fad85-bc01-4366-85c3-ebc7aac389c9"},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{HistoricalImportOriginVerified=true}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{PrivateContentReviewed=true}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{BulkDescriptor=null}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{WitnessSha256=new string('b',64)}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{SourceRef=e.SourceRef+"?bank=x"},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e,row with{ExpectedRevision=2}));
        var held=e with{SourceId="pdf:eac387d05e9dd425ac0f19cbc4ced9aa6d520d65f44c54fb7aa6c60ed5bf1140:1"};Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(held,Entry(held)));
        var json=JsonSerializer.Serialize(p with{BulkDescriptor=null},new JsonSerializerOptions(JsonSerializerDefaults.Web));Assert.DoesNotContain("bulkDescriptor",json);
        Assert.Equal(25,PracticeOwnerBankMetadataEndpoints.MetadataArchiveLimit(false,false));Assert.Equal(100,PracticeOwnerBankMetadataEndpoints.MetadataArchiveLimit(true,false));Assert.Equal(100,PracticeOwnerBankMetadataEndpoints.MetadataArchiveLimit(false,true));
    }
    [Fact]
    public async Task BulkCurrentLoadRejectsRehashedCallerPin()
    {
        var tmp=Directory.CreateTempSubdirectory("bulk-proof-qa-");try{
            var e=Evidence(Guid.NewGuid());var id=PracticeImport.StableId(e.WorkspaceId,e.Provider,"task",e.SourceId);e=e with{TaskId=id};
            var bytes=Encoding.UTF8.GetBytes("{\"synthetic\":true}");var sha=H(bytes);e=e with{CaptureSha256=sha,CaptureFile="captures/"+sha+".json"};Directory.CreateDirectory(Path.Combine(tmp.FullName,"captures"));Directory.CreateDirectory(Path.Combine(tmp.FullName,"evidence"));File.WriteAllBytes(Path.Combine(tmp.FullName,e.CaptureFile),bytes);
            var j=new JsonSerializerOptions(JsonSerializerDefaults.Web);var ev=JsonSerializer.SerializeToUtf8Bytes(e,j);var hash=H(ev);var ef="evidence/"+hash+".json";File.WriteAllBytes(Path.Combine(tmp.FullName,ef),ev);
            var m=new PracticeBankMetadataBackfill.Manifest(1,e.WorkspaceId,"qa-bulk-fake",[new(id,e.Provider,e.SourceId,e.ExpectedRevision,e.ExpectedDigest,[new(e.BankId,e.RawLabel,ef,hash)])]);var path=Path.Combine(tmp.FullName,"manifest.json");File.WriteAllBytes(path,JsonSerializer.SerializeToUtf8Bytes(m,j));await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.LoadAsync(path,CancellationToken.None));
        }finally{tmp.Delete(true);}
    }
    [PrivateBulkFixtureFact]
    public async Task AuthenticBulkPrivateSourceFixtureLoad()
    {
        var root=Environment.GetEnvironmentVariable("TAS_PROFILE_BULK_REVIEW_FIXTURES")!;var bytes=File.ReadAllBytes(Path.Combine(root,"concentration.zip"));var tmp=Directory.CreateTempSubdirectory("bulk-proof-qa-");
        try{var loaded=await PracticeOwnerBankMetadataEndpoints.LoadZipAsync(bytes,tmp.FullName,CancellationToken.None);Assert.Equal(8,loaded.Manifest.Entries.Length);Assert.All(loaded.Evidence.Values.SelectMany(x=>x),e=>{Assert.False(e.CurrentSource!.HistoricalImportOriginVerified);Assert.False(e.CurrentSource.PrivateContentReviewed);});}finally{tmp.Delete(true);}
    }
    [Fact]
    public void BulkCurrentComplete60And100Rejects101AndMixed()
    {
        var a=Synthetic(1,60);var b=Synthetic(2,40);Core.RequireBatch([a],a.Rows.Values.ToArray());Core.RequireBatch([a,b],a.Rows.Values.Concat(b.Rows.Values).ToArray());
        Assert.Throws<FormatException>(()=>Core.RequireBatch([a],a.Rows.Values.Skip(1).ToArray()));Assert.Throws<FormatException>(()=>Core.RequireBatch([a,a],a.Rows.Values.Concat(a.Rows.Values).ToArray()));
        var d=Synthetic(3,1);Assert.Throws<FormatException>(()=>Core.RequireBatch([a,b,d],a.Rows.Values.Concat(b.Rows.Values).Concat(d.Rows.Values).ToArray()));Assert.Throws<FormatException>(()=>Synthetic(3,101));
        Assert.Throws<FormatException>(()=>Core.RequireBatch([a,b with{Pin=b.Pin with{AuditSha=new string('a',64)}}],a.Rows.Values.Concat(b.Rows.Values).ToArray()));
    }
    [Theory]
    [InlineData("Имеется $20\\,\\%$ меди.\n\n","Имеется 20% меди.")]
    [InlineData("$1,2$",null)]
    [InlineData("$B.$",null)]
    [InlineData("$1 2$",null)]
    [InlineData("$\\frac{1}{2}$",null)]
    [InlineData("Текст$20$буквы",null)]
    public void BulkCurrentRenderer(string source,string? want)=>Assert.Equal(want,Core.Render(source));
private static Core.Corpus Synthetic(int scope,int count)
{
 var route=$"https://bank-zadach.ru/tasks/10000000-0000-4000-8000-{scope:D12}";var name=$"synthetic-{scope}";const string topic="Синтетика",sub="Проверка",at="2026-12-30T00:00:00.000Z",filter="Банк задач\nВсе банки";
 var src=new List<object>();var rows=new List<object>();var witnesses=new List<object>();var fakePdf=Encoding.UTF8.GetBytes("%PDF-1.7 synthetic test only corpus"+scope+"\n%%EOF");var sha=new string((char)('a'+scope),64);
 for(int i=1;i<=count;i++){
  var text=$"Условие синтетического теста {scope} — {i}.";var sid=$"synthetic-scope-{scope}-row-{i}";var h="/task/"+sid;var tid=Guid.Parse($"20000000-{scope:D4}-4000-8000-{i:D12}");var fp=PracticeAliasFingerprintV1.Statement(JsonSerializer.SerializeToElement(new[]{new{type="text",text}}));
  src.Add(new{condition=new[]{text},href=h,images=0,labels=new[]{"ФИПИ"},ordinal="Задача "+i});
  rows.Add(new{taskId=tid,historicalSourceId="pdf:"+sha+":"+i,expectedRevision=1,expectedContentDigest=sha,sourceId=sid,sourceHref="https://bank-zadach.ru"+h,rawLabel="ФИПИ",bankId="bank-zadach-fipi",sourceOrdinal=i,pdfOrdinal=i,pdfPopplerText=text,pdfFitzText=text,statementExactDigest=fp.StatementExactDigest,readingCandidateDigest=fp.ReadingCandidateDigest,sourceUuidVerified=false,historicalImportOriginVerified=false,privateContentReviewed=false,applyReady=false});witnesses.Add(new{ordinal=i,popplerText=text,fitzText=text});
 }
 byte[] a=J(new{capturedUtc=at,filter,heading=sub,rows=src,schema="source-observed-v1",url=route});byte[] b=J(new{schema="source-export-receipt-v1",exam="ЕГЭ (профильный уровень)",subject="Математика",number=10,topic,subtopic=sub,sourceUrl=route,filterLiteral=filter,captureUtc=at,sourceUiRawSha256=H(a),exportStartedUtc=at,exportCompletedUtc=at,solutionsEnabled=true,exportControl="PDF → С решениями → Скачать",selectedCards=count,pdfSha256=H(fakePdf),pdfBytes=fakePdf.Length,selectedBankVerified=true,sourceHrefsVerified=true,fullPdfNativeConversionVerified=false,productionWrite=false});
 byte[] s=J(new{schema=Core.Mode,scope=name,sourceCaptureSha256=H(a),sourceReceiptSha256=H(b),sourcePdfSha256=H(fakePdf),fingerprintSha256=new string('e',64),auditSha256=new string('f',64),applyReady=false,historicalImportOriginVerified=false,privateContentReviewed=false,pdfWitness=witnesses,rows});
 var p=new Core.ScopePin(name,route,10,topic,sub,H(a),H(b),H(fakePdf),H(s),new string('e',64),new string('f',64),count,count,a.Length,b.Length,fakePdf.Length,s.Length);
 return Core.Parse(p,a,b,fakePdf,s);
}

}
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaCurrentBulkSyntheticAliasDuplicateCasAndImmutableClone()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=lifetime.Token;await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-bulk-north","qa-bulk-north@example.invalid","owner");var south=await SeedAsync(factory,"qa-bulk-south","qa-bulk-south@example.invalid","owner");var w=north.WorkspaceId;
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        const string provider="bank-zadach-pdf",route="https://bank-zadach.ru/tasks/ddf28525-be2e-4534-8a5b-ef3036128be9",topic="Текстовые задачи",subtopic="Концентрация",archived="d03093fb7f538bd47d43803f235220daed2bfeb6cbd81d76ec50d4d55e7e5988",raw="c8aaf89076ff5e82244b8703336b219d7f9c7b8c0e281f26278bea6a7c7bb60e",obs="e44aa6fc5ab52130cfca10da0d8008e106406a9f6b0d6f142302e8891a90ed83",wit="5f1bcfa85dabcfdd90629eea2ca3b90e77537842d9addce7cf35ab37d7244121";
        var digest=new string('a',64);var json=new JsonSerializerOptions(JsonSerializerDefaults.Web);var rows=new List<PracticeBankMetadataBackfill.Entry>();var reviews=new Dictionary<Guid,PracticeBankMetadataBackfill.Evidence[]>();
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES({w},'bank-not-verified','Банк не установлен (PDF)'),({w},'bank-zadach-fipi','ФИПИ')""",ct);
        async Task Seed(Guid ws,Guid id,string srcProvider,string sid,string sourceUrl,string statement)
        {
            await using var tx=await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) VALUES({ws},{id},{srcProvider},{sid},1)""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest)
                VALUES({ws},{id},1,{sourceUrl},{PracticeMathBlueprint.ProfileExam},{PracticeMathBlueprint.Subject},10,{topic},{subtopic},CAST({statement} AS jsonb),'exact',{digest})
                """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) VALUES({ws},{id},1,{PracticeMathBlueprint.ProfileExam},{PracticeMathBlueprint.Subject},10,{topic},{subtopic})""",ct);
            const string answer="""{"kind":"exact","accepted":["6"]}""",solution="""[{"blocks":[{"type":"text","text":"Synthetic solution"}]}]""";
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions) VALUES({ws},{id},1,CAST({answer} AS jsonb),CAST({solution} AS jsonb))""",ct);
            await tx.CommitAsync(ct);
        }
        string Statement(string text)=>JsonSerializer.Serialize(new[]{new{type="text",text}},json);
        for(int i=1;i<=2;i++)
        {
            var sid="pdf:"+archived+":"+i;var id=PracticeImport.StableId(w,provider,"task",sid);var statement=Statement("Synthetic condition "+i);await Seed(w,id,provider,sid,route,statement);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year) VALUES({w},{id},1,'bank-not-verified',{route},NULL)""",ct);
            using var doc=JsonDocument.Parse(statement);var fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);var slug="qa-synthetic-bulk-"+i;var href="https://bank-zadach.ru/task/"+slug;
            var p=new PracticeBankMetadataBackfill.CurrentSourceProof("captures/"+wit+".json",wit,"captures/"+obs+".json",obs,fp.StatementExactDigest,fp.ReadingCandidateDigest,false,false,BulkDescriptor:new("reviewed-current-source-bulk-v1","profile10-concentration-fresh-1230","pdfs/cf3a8f481941ab9dc26b31bacca90ba1f0d655d4886282935aa8416dd6fc40bc.pdf","cf3a8f481941ab9dc26b31bacca90ba1f0d655d4886282935aa8416dd6fc40bc"));
            // Deliberately synthetic Loaded object to exercise only the relational guards and clone. Separate exact LoadAsync tests validate content pins.
            var e=new PracticeBankMetadataBackfill.Evidence("reviewed-current-source-membership-v1",w,id,provider,sid,1,digest,slug,"exact-reviewed-current-statement","ФИПИ","bank-zadach-fipi",href,null,"TAS source observation agent","TAS independent public text reviewer","captures/"+raw+".json",raw,"current-source-membership-only-reviewed",Checks:new[]{"identity","statement","figures","bankBadge","sourceCorpus","currentScope"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:route,CurrentSource:p);
            reviews[id]=[e];rows.Add(new(id,provider,sid,1,digest,[new(e.BankId,e.RawLabel,"evidence/"+digest+".json",digest)]));
        }
        var input=new PracticeBankMetadataBackfill.Loaded(new(1,w,"qa-bulk-synthetic-plan",rows.ToArray()),digest,reviews);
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
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-current-source-bulk-identity-v1',{e1.ObservedSourceId},{digest},now())""",ct);await Reject();await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-current-source-bulk-identity-v1'""",ct);
        // A prefixed source alias is an exact identity even when a legacy
        // receipt embeds its colon-delimited source ID rather than a bare slug.
        var prefixed="slug:"+e1.ObservedSourceId;var oldReceipt=$"{aliasId:D}:1:1:{prefixed}:review";
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-metadata-evidence-v1',{oldReceipt},{digest},now())""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-metadata-evidence-v1' AND snapshot_id={oldReceipt}""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-current-source-slug-identity-v1',{prefixed},{digest},now())""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-current-source-slug-identity-v1' AND snapshot_id={prefixed}""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-original-occurrence-alias-v1',{prefixed},{digest},now())""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-original-occurrence-alias-v1' AND snapshot_id={prefixed}""",ct);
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
