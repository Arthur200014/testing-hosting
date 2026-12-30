using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
using Original=TestingHosting.Platform.Practice.PracticeReviewedOriginalOccurrence;
namespace TestingHosting.Platform.IntegrationTests;
internal sealed class PrivateOriginalOccurrenceFixtureFactAttribute:FactAttribute
{
    public PrivateOriginalOccurrenceFixtureFactAttribute(){if(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("TAS_PROFILE_ORIGINAL_REVIEW_FIXTURES")))Skip="Private exact source fixture not present; never count as pass.";}
}
public sealed class PracticeReviewedOriginalOccurrenceTests
{
    private static PracticeBankMetadataBackfill.Evidence Evidence(Guid id)
    {
        const string raw="0dd29919ad231ec21c553860713fcff142e9450bf5214bd90f69e82ffede0374",obs="75f664e8dd1a8cbc2687b0018eb2d9b3c1284a14cb97886e86a2a13aaf965e33",wit="25b64e270c5e08ff244eece64b1fb0a1b2fa11be0814f14ac991336dece2795a",pdf="691d645f898b5b69c19480de5727e3cd1c3cfea53562a1a80b54c23a0c934774",review="ac783cc8ffdff925c96dfc368b8dc5b557d197971ee8b2eda382289b465a30e0";
        var hash=new string('a',64);var proof=new PracticeBankMetadataBackfill.OriginalOccurrenceProof(Original.Mode,"circle","pdfs/"+pdf+".pdf",pdf,1,"captures/"+obs+".json",obs,"captures/"+review+".json",review,"captures/"+wit+".json",wit,hash,hash,true,false,false,false);
        return new(Original.Mode,Guid.NewGuid(),id,"bank-zadach-pdf","pdf:"+pdf+":1",1,hash,"synthetic-literal-slug","reviewed-exact-original-pdf-occurrence-metadata-only","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/synthetic-literal-slug",null,"TAS source observation agent","TAS independent original PDF occurrence reviewer","captures/"+raw+".json",raw,"reviewed-original-pdf-occurrence-metadata-only",Checks:new[]{"identity","originalPdfOccurrence","bankBadge","sourceCorpus","currentScope","currentCas"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:"https://bank-zadach.ru/tasks/2ddfd347-949b-4b80-ba59-2b33777efe14",OriginalOccurrence:proof);
    }
    private static PracticeBankMetadataBackfill.Entry Entry(PracticeBankMetadataBackfill.Evidence e)=>new(e.TaskId,e.Provider,e.SourceId,e.ExpectedRevision,e.ExpectedDigest,[]);
    [Fact]
    public void OriginalOccurrenceRequiresDistinctClaimsAndPins()
    {
        var e=Evidence(Guid.NewGuid());var row=Entry(e);var p=e.OriginalOccurrence!;Assert.True(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e,row));
        Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e with{OriginalOccurrence=p with{Scope="movement44"}},row));
        Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e with{OriginalOccurrence=p with{HistoricalPdfOccurrenceVerified=false}},row));
        Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e with{OriginalOccurrence=p with{SourceHrefHistoricalIdentityVerified=true}},row));
        Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e with{OriginalOccurrence=p with{CurrentContentEqualityVerified=true}},row));
        Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e with{OriginalOccurrence=p with{PrivateContentReviewed=true}},row));
        Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e with{OriginalOccurrence=p with{PdfOrdinal=2}},row));
        Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e with{OriginalOccurrence=null},row));
        Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e with{OriginalOccurrence=p with{SelectionSha256=new string('b',64)}},row));
        Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(e,row with{ExpectedRevision=2}));
        var held=e with{SourceId="pdf:eac387d05e9dd425ac0f19cbc4ced9aa6d520d65f44c54fb7aa6c60ed5bf1140:1"};Assert.False(PracticeBankMetadataBackfill.OriginalOccurrenceIdentity(held,Entry(held)));
        var json=JsonSerializer.Serialize(e with{OriginalOccurrence=null},new JsonSerializerOptions(JsonSerializerDefaults.Web));Assert.DoesNotContain("originalOccurrence",json);
        Assert.Equal(25,PracticeOwnerBankMetadataEndpoints.MetadataArchiveLimit(false,false));Assert.Equal(100,PracticeOwnerBankMetadataEndpoints.MetadataArchiveLimit(true,false));Assert.Equal(100,PracticeOwnerBankMetadataEndpoints.MetadataArchiveLimit(false,true));Assert.Equal(100,PracticeOwnerBankMetadataEndpoints.MetadataArchiveLimit(false,false,true));
    }
    [Fact]
    public async Task OriginalOccurrenceLoadRejectsRehashedCallerPin()
    {
        var tmp=Directory.CreateTempSubdirectory("original-proof-qa-");try{
            var e=Evidence(Guid.NewGuid());var id=PracticeImport.StableId(e.WorkspaceId,e.Provider,"task",e.SourceId);e=e with{TaskId=id};
            var bytes=Encoding.UTF8.GetBytes("{\"synthetic\":true}");var sha=Convert.ToHexStringLower(SHA256.HashData(bytes));e=e with{CaptureSha256=sha,CaptureFile="captures/"+sha+".json"};Directory.CreateDirectory(Path.Combine(tmp.FullName,"captures"));Directory.CreateDirectory(Path.Combine(tmp.FullName,"evidence"));File.WriteAllBytes(Path.Combine(tmp.FullName,e.CaptureFile),bytes);
            var j=new JsonSerializerOptions(JsonSerializerDefaults.Web);var ev=JsonSerializer.SerializeToUtf8Bytes(e,j);var hash=Convert.ToHexStringLower(SHA256.HashData(ev));var ef="evidence/"+hash+".json";File.WriteAllBytes(Path.Combine(tmp.FullName,ef),ev);
            var m=new PracticeBankMetadataBackfill.Manifest(1,e.WorkspaceId,"qa-original-fake",[new(id,e.Provider,e.SourceId,e.ExpectedRevision,e.ExpectedDigest,[new(e.BankId,e.RawLabel,ef,hash)])]);var path=Path.Combine(tmp.FullName,"manifest.json");File.WriteAllBytes(path,JsonSerializer.SerializeToUtf8Bytes(m,j));await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.LoadAsync(path,CancellationToken.None));
        }finally{tmp.Delete(true);}
    }
    [Fact]
    public void OriginalOccurrenceSyntheticCompleteBatch100Rejects101AndPartial()
    {
        Original.Corpus Synthetic(int scope,int count)
        {
            var h=new string((char)('a'+scope),64);var pin=new Original.Pin("synthetic"+scope,"synthetic-route-"+scope,10,"Synthetic","Synthetic",h,h,h,h,h,new string('d',64),new string('e',64),count,count,count,count,1,1,1,1,1,"historical-original-pdf-v1");
            var rows=new Dictionary<Guid,Original.Item>();for(int i=1;i<=count;i++){var id=Guid.Parse($"30000000-{scope:D4}-4000-8000-{i:D12}");rows.Add(id,new(id,"pdf:"+h+":"+i,1,h,$"exact-{scope}-{i}",$"read-{scope}-{i}",i,i,$"https://example.invalid/synthetic/{scope}/{i}","Synthetic","bank-synthetic"));}return new(pin,rows);
        }
        var a=Synthetic(0,60);var b=Synthetic(1,40);var c=Synthetic(2,1);Original.RequireBatch([a],a.Rows.Values.ToArray());Original.RequireBatch([a,b],a.Rows.Values.Concat(b.Rows.Values).ToArray());
        Assert.Throws<FormatException>(()=>Original.RequireBatch([a,b,c],a.Rows.Values.Concat(b.Rows.Values).Concat(c.Rows.Values).ToArray()));Assert.Throws<FormatException>(()=>Original.RequireBatch([a],a.Rows.Values.Skip(1).ToArray()));Assert.Throws<FormatException>(()=>Original.RequireBatch([a,a],a.Rows.Values.Concat(a.Rows.Values).ToArray()));
    }
    [PrivateOriginalOccurrenceFixtureFact]
    public async Task AuthenticOriginalOccurrencePrivateFixtureLoad()
    {
        var root=Environment.GetEnvironmentVariable("TAS_PROFILE_ORIGINAL_REVIEW_FIXTURES")!;var bytes=File.ReadAllBytes(Path.Combine(root,"original23.zip"));var tmp=Directory.CreateTempSubdirectory("original-proof-qa-");
        try{var loaded=await PracticeOwnerBankMetadataEndpoints.LoadZipAsync(bytes,tmp.FullName,CancellationToken.None);Assert.Equal(23,loaded.Manifest.Entries.Length);Assert.All(loaded.Evidence.Values.SelectMany(x=>x),e=>{Assert.True(e.OriginalOccurrence!.HistoricalPdfOccurrenceVerified);Assert.False(e.OriginalOccurrence.SourceHrefHistoricalIdentityVerified);Assert.False(e.OriginalOccurrence.CurrentContentEqualityVerified);Assert.False(e.OriginalOccurrence.PrivateContentReviewed);});}finally{tmp.Delete(true);}
    }
}
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaOriginalOccurrenceSyntheticAliasCountCasAndImmutableClone()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=lifetime.Token;await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-original-north","qa-original-north@example.invalid","owner");var south=await SeedAsync(factory,"qa-original-south","qa-original-south@example.invalid","owner");var w=north.WorkspaceId;
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        const string provider="bank-zadach-pdf",route="https://bank-zadach.ru/tasks/2ddfd347-949b-4b80-ba59-2b33777efe14",topic="Текстовые задачи",subtopic="Движение по окружности",archived="691d645f898b5b69c19480de5727e3cd1c3cfea53562a1a80b54c23a0c934774",raw="0dd29919ad231ec21c553860713fcff142e9450bf5214bd90f69e82ffede0374",obs="75f664e8dd1a8cbc2687b0018eb2d9b3c1284a14cb97886e86a2a13aaf965e33",wit="25b64e270c5e08ff244eece64b1fb0a1b2fa11be0814f14ac991336dece2795a";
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
            var sid="pdf:"+archived+":"+i;var id=PracticeImport.StableId(w,provider,"task",sid);var statement=i==1?Statement("Synthetic condition "+i):JsonSerializer.Serialize(new[]{(object)new{type="text",text="Synthetic native math"},new{type="math",latex="x+1",display=true}},json);await Seed(w,id,provider,sid,route,statement);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year) VALUES({w},{id},1,'bank-not-verified',{route},NULL)""",ct);
            using var doc=JsonDocument.Parse(statement);var fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);var slug="qa-synthetic-original-"+i;var href="https://bank-zadach.ru/task/"+slug;
            var p=new PracticeBankMetadataBackfill.OriginalOccurrenceProof("reviewed-exact-original-pdf-occurrence-metadata-v1","circle","pdfs/"+archived+".pdf",archived,i,"captures/"+obs+".json",obs,"captures/ac783cc8ffdff925c96dfc368b8dc5b557d197971ee8b2eda382289b465a30e0.json","ac783cc8ffdff925c96dfc368b8dc5b557d197971ee8b2eda382289b465a30e0","captures/"+wit+".json",wit,fp.StatementExactDigest,fp.ReadingCandidateDigest,true,false,false,false);
            // Deliberately synthetic Loaded object to exercise only the relational guards and clone. Separate exact LoadAsync tests validate content pins.
            var e=new PracticeBankMetadataBackfill.Evidence("reviewed-exact-original-pdf-occurrence-metadata-v1",w,id,provider,sid,1,digest,slug,"reviewed-exact-original-pdf-occurrence-metadata-only","ФИПИ","bank-zadach-fipi",href,null,"TAS source observation agent","TAS independent original PDF occurrence reviewer","captures/"+raw+".json",raw,"reviewed-original-pdf-occurrence-metadata-only",Checks:new[]{"identity","originalPdfOccurrence","bankBadge","sourceCorpus","currentScope","currentCas"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:route,OriginalOccurrence:p);
            reviews[id]=[e];rows.Add(new(id,provider,sid,1,digest,[new(e.BankId,e.RawLabel,"evidence/"+digest+".json",digest)]));
        }
        // Original PDF has five current occurrences, including three unselected
        // rows that must remain untouched. Count and exact ordinal set are fenced.
        var fillerIds=new List<Guid>();for(int i=3;i<=5;i++){var sid="pdf:"+archived+":"+i;var id=PracticeImport.StableId(w,provider,"task",sid);await Seed(w,id,provider,sid,route,Statement("Synthetic untouched condition "+i));fillerIds.Add(id);}
        var input=new PracticeBankMetadataBackfill.Loaded(new(1,w,"qa-original-synthetic-plan",rows.ToArray()),digest,reviews);
        var first=rows[0];var e1=reviews[first.TaskId][0];var aliasId=Guid.NewGuid();var foreign=Guid.NewGuid();await Seed(south.WorkspaceId,foreign,"qa-other",e1.SourceRef,e1.SourceRef,Statement("Synthetic condition 1"));
        async Task<int> Revision(Guid id)=>await db.Database.SqlQuery<int>($"""SELECT latest_revision AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={w} AND id={id}""").SingleAsync(ct);
        async Task Reject(){await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));}
        var fill=fillerIds[0];var fillSid="pdf:"+archived+":3";
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET source_id='qa-wrong-original' WHERE workspace_id={w} AND id={fill}""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET source_id={"pdf:"+archived+":99"} WHERE workspace_id={w} AND id={fill}""",ct);await Reject();
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET source_id={fillSid} WHERE workspace_id={w} AND id={fill}""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET source_url='https://example.invalid/wrong' WHERE workspace_id={w} AND task_id={fill}""",ct);await Reject();
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET source_url={route} WHERE workspace_id={w} AND task_id={fill}""",ct);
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
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-original-occurrence-alias-v1',{e1.ObservedSourceId},{digest},now())""",ct);await Reject();await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-original-occurrence-alias-v1'""",ct);
        // A prefixed source alias is an exact identity even when a legacy
        // receipt embeds its colon-delimited source ID rather than a bare slug.
        var prefixed="slug:"+e1.ObservedSourceId;var oldReceipt=$"{aliasId:D}:1:1:{prefixed}:review";
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-metadata-evidence-v1',{oldReceipt},{digest},now())""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-metadata-evidence-v1' AND snapshot_id={oldReceipt}""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-current-source-slug-identity-v1',{prefixed},{digest},now())""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-current-source-slug-identity-v1' AND snapshot_id={prefixed}""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},'tas-bank-current-source-bulk-identity-v1',{prefixed},{digest},now())""",ct);await Reject();Assert.Equal(1,await Revision(first.TaskId));
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider='tas-bank-current-source-bulk-identity-v1' AND snapshot_id={prefixed}""",ct);
        var otherDigest=new string('b',64);await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET content_digest={otherDigest} WHERE workspace_id={w} AND task_id={first.TaskId}""",ct);await Reject();await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET content_digest={digest} WHERE workspace_id={w} AND task_id={first.TaskId}""",ct);
        var plan=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct);Assert.Equal(2,plan.Changes.Length);Assert.Equal(1,await Revision(first.TaskId));Assert.All(plan.Changes.SelectMany(x=>x.Evidence),e=>{Assert.False(e.HistoricalImportOriginVerified);Assert.True(e.OriginalOccurrence!.HistoricalPdfOccurrenceVerified);Assert.False(e.PrivateContentReviewed);Assert.False(e.OriginalOccurrence!.CurrentContentEqualityVerified);Assert.False(e.OriginalOccurrence.SourceHrefHistoricalIdentityVerified);});foreach(var filler in fillerIds)Assert.Equal(1,await Revision(filler));
        var applied=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct);Assert.Equal(2,applied.Changes.Length);
        foreach(var row in rows){Assert.Equal(2,await Revision(row.TaskId));Assert.True(await db.Database.SqlQuery<bool>($"""
            SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest')) AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AS "Value"
            FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b ON (b.workspace_id,b.task_id)=(a.workspace_id,a.task_id)
            JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
            JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
            WHERE a.workspace_id={w} AND a.task_id={row.TaskId} AND a.revision=1 AND b.revision=2
            """).SingleAsync(ct));}
        foreach(var filler in fillerIds)Assert.Equal(1,await Revision(filler));
        Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct)).AlreadyCommitted);
    }
}
