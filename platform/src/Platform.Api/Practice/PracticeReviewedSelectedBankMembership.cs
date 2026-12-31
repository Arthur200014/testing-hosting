using System.Data;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Registered, independently reviewed selected-bank PDF receipts: evidence-only,
// never a claim of original import identity or a new answer/solution review.
internal static class PracticeReviewedSelectedBankMembership
{
    internal const string Schema="reviewed-selected-bank-pdf-membership-v1", Provider="tas-bank-metadata-selected-bank-pdf-v1", AliasProvider="tas-bank-metadata-selected-bank-alias-v1";
    private const string Exam="ЕГЭ (профильный уровень)", Subject="Математика", Marker="review-only-evidence.json";
    internal sealed record Scope(string ArchiveSha,string ReviewSha,string FingerprintSha,int Entries,int Past,int Profi);
    internal static readonly Scope[] Scopes=[new("d4c5b0c660476868b0a01825c0b374307ca7ef26d1dd66d833a8e58755b971a2","8171c8dff06eb4a6cd26bbd166df8cb1a7ea239419639f704e6f6b3822b61d0e","04b5c8747c1d9c51bc7a1e6b8ac78064e41697e4274b3c5231efd6dbc89bf3dd",9,6,3)];
    internal sealed record Selection(Guid TaskId,string Provider,string SourceId,string SourceUrl,int Revision,string Digest,int Number,string Topic,string Subtopic,string Exact,string Reading,string FigureShape,string FigureBytes,string BankId,string Label,string Href,string Selector,string PdfSha,string ReceiptSha,int Ordinal, string[] Badges,PracticeBankMetadataBackfill.Bank[] Existing);
    internal sealed record Loaded(string ArchiveSha,string ReviewSha,Selection[] Entries);
    private sealed record Current(Guid Id,string Provider,string SourceId,string SourceUrl,int Revision,string Digest,string Exam,string Subject,int Number,string Topic,string Subtopic,string Statement,string? FamilyId,string? StimulusId);
    private sealed record Public(Guid Id,string Statement);
    private sealed record Replay(string OldDigest,string NewDigest,int Latest,bool Historical,bool Current);
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){AllowDuplicateProperties=false,MaxDepth=20};
    private static void Need(bool condition,string code){if(!condition)throw new PracticeImportRejected("PRACTICE_SELECTED_BANK_"+code);}
    private static string Hash(byte[] bytes)=>Convert.ToHexStringLower(SHA256.HashData(bytes));
    private static string Digest(object value)=>Hash(JsonSerializer.SerializeToUtf8Bytes(value,Json));
    private static bool Sha(string s)=>PracticeAssetRef.ValidDigest(s);
    private static string S(JsonElement x,string k)=>x.GetProperty(k).GetString()??throw new JsonException();
    private static int I(JsonElement x,string k)=>x.GetProperty(k).GetInt32();
    private static bool False(JsonElement x,string k)=>x.GetProperty(k).ValueKind==JsonValueKind.False;
    private static bool Unique(JsonElement x)=>x.ValueKind switch{JsonValueKind.Object=>x.EnumerateObject().Select(p=>p.Name).Distinct().Count()==x.EnumerateObject().Count()&&x.EnumerateObject().All(p=>Unique(p.Value)),JsonValueKind.Array=>x.EnumerateArray().All(Unique),_=>true};
    private static JsonElement Parse(byte[] b){using var d=JsonDocument.Parse(b,new JsonDocumentOptions{MaxDepth=20});Need(Unique(d.RootElement),"JSON");return d.RootElement.Clone();}
    private static string? Slug(string? s){if(s is null)return null;foreach(var prefix in new[]{"https://bank-zadach.ru/task/","/task/","slug:"})if(s.StartsWith(prefix,StringComparison.Ordinal)){s=s[prefix.Length..];break;}return PracticeBankMetadataBackfill.ValidLiteralSlug(s)?s:null;}
    private static string[] Aliases(string href){var s=Slug(href)!;return [href,s,"slug:"+s,"/task/"+s];}
    private static bool PathOk(string s)=>s.Length is >0 and <=200&&!s.StartsWith('/')&&!s.Contains('\\')&&s.Split('/').All(p=>p is not ("" or "." or ".."))&&!s.Any(char.IsControl);
    internal static bool ValidBank(string bank,string label,string selector,string[] badges)
    {
        if(!Regex.IsMatch(selector,@"\Ahttps://bank-zadach\.ru/tasks/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\?bank=(Real-EGE|profimatika)\z"))return false;
        return bank switch{"bank-zadach-past-ege"=>label=="ЕГЭ прошлых лет"&&selector.EndsWith("?bank=Real-EGE",StringComparison.Ordinal)&&badges.Any(b=>Regex.IsMatch(b,@"\AЕГЭ 20[0-9]{2} \(.+\)\z")),"bank-zadach-profimatika"=>label=="Профиматика"&&selector.EndsWith("?bank=profimatika",StringComparison.Ordinal)&&badges.Contains(label),_=>false};
    }
    // Raw receipt, literal selected filter, exact row/physical ordinal and source PDF
    // byte hash are all independently pinned. No automatic PDF text equivalence claim.
    internal static bool MatchesReceipt(JsonElement receipt,JsonElement row,int ordinal,int number,string label,string selector,string pdfSha,string href)
    {
        var rows=receipt.GetProperty("rows");if(rows.ValueKind!=JsonValueKind.Array||I(receipt,"sourceCount")!=rows.GetArrayLength()||ordinal<1||ordinal>rows.GetArrayLength()||I(receipt,"number")!=number||S(receipt,"selectedBank")!=label||S(receipt,"sourceUrl")!=selector||S(receipt,"pdfSha256")!=pdfSha)return false;
        if(!rows.EnumerateArray().Select(x=>I(x,"ordinal")).SequenceEqual(Enumerable.Range(1,rows.GetArrayLength()))||rows.EnumerateArray().Select(x=>S(x,"href")).Distinct().Count()!=rows.GetArrayLength())return false;
        return JsonElement.DeepEquals(rows[ordinal-1],row)&&I(row,"ordinal")==ordinal&&S(row,"href")==href&&Slug(href) is not null&&href=="https://bank-zadach.ru/task/"+Slug(href);
    }
    internal static async Task<Loaded?> TryLoadAsync(byte[] bytes,CancellationToken ct)
    {
        using var zip=new ZipArchive(new MemoryStream(bytes,false),ZipArchiveMode.Read);
        if(!zip.Entries.Any(e=>e.FullName==Marker))return null;
        var sha=Hash(bytes);var scope=Scopes.SingleOrDefault(x=>x.ArchiveSha==sha);Need(scope is not null,"UNREGISTERED_PROOF");
        var files=new Dictionary<string,byte[]>(StringComparer.Ordinal);long expanded=0;
        foreach(var f in zip.Entries){ct.ThrowIfCancellationRequested();Need(PathOk(f.FullName)&&f.Length is >0 and <=8*1024*1024&&files.Count<256&&(expanded+=f.Length)<=16*1024*1024&&!files.ContainsKey(f.FullName),"ARCHIVE");using var result=new MemoryStream((int)f.Length);await using var src=f.Open();await PracticeOwnerImportEndpoints.CopyBounded(src,result,f.Length,ct);Need(result.Length==f.Length,"ARCHIVE");files.Add(f.FullName,result.ToArray());}
        var raw=files[Marker];Need(Hash(raw)==scope!.ReviewSha,"REVIEW");var proof=Parse(raw);
        Need(S(proof,"schema")=="review-only-cross-bank-membership-proof-v1"&&False(proof,"applyReady")&&proof.GetProperty("explicitNoDbWrites").ValueKind==JsonValueKind.True&&S(proof,"freshFingerprintSha256")==scope.FingerprintSha&&I(proof,"reviewedCount")==scope.Entries&&I(proof,"pendingReviewCount")==0,"REVIEW");
        var checkedFiles=proof.GetProperty("portableFilesSha256").EnumerateObject().ToDictionary(p=>p.Name,p=>p.Value.GetString()!);Need(checkedFiles.Count==files.Count-1&&files.Keys.Where(x=>x!=Marker).ToHashSet().SetEquals(checkedFiles.Keys)&&checkedFiles.All(x=>Sha(x.Value)&&Hash(files[x.Key])==x.Value),"PROOF_FILES");
        byte[] File(string path,string expected){Need(checkedFiles.GetValueOrDefault(path)==expected,"PROOF_FILES");return files[path];}
        var fpFile=File(S(proof,"freshFingerprintPortableFile"),scope.FingerprintSha);var fps=new Dictionary<Guid,JsonElement>();
        foreach(var line in new UTF8Encoding(false,true).GetString(fpFile).Split('\n',StringSplitOptions.RemoveEmptyEntries)){ct.ThrowIfCancellationRequested();var fp=Parse(Encoding.UTF8.GetBytes(line));if(S(fp,"kind")=="taskFingerprint")Need(fps.TryAdd(fp.GetProperty("taskId").GetGuid(),fp),"FINGERPRINT");}
        Need(fps.Count is >0 and <=50000,"FINGERPRINT");var selections=new List<Selection>();
        foreach(var entry in proof.GetProperty("entries").EnumerateArray())
        {
            var f=entry.GetProperty("currentFingerprint");var id=f.GetProperty("taskId").GetGuid();var provider=S(f,"provider");var source=S(f,"sourceId");var revision=I(f,"revision");var digest=S(f,"contentDigest");var number=I(f,"number");var bank=S(entry,"targetBankId");var label=S(entry,"sourceSelectedLabel");var selector=S(entry,"sourceSelectedFilterUrl");var receiptSha=S(entry,"sourceReceiptSha256");var pdfSha=S(entry,"sourcePdfSha256");var row=entry.GetProperty("sourceOriginalRow");var href=S(row,"href");var ordinal=I(entry,"sourcePhysicalOrdinal");var badges=row.GetProperty("badges").EnumerateArray().Select(b=>b.GetString()!).ToArray();
            Need(fps.TryGetValue(id,out var prior)&&JsonElement.DeepEquals(f,prior)&&provider is "bank-zadach" or "bank-zadach-pdf"&&revision>0&&revision<int.MaxValue&&Sha(digest)&&S(f,"exam")==Exam&&S(f,"subject")==Subject&&number is >=1 and <=19&&I(f,"statementMediaBlocks")==0&&f.GetProperty("familyId").ValueKind==JsonValueKind.Null&&f.GetProperty("stimulusId").ValueKind==JsonValueKind.Null&&False(f,"unknownBank")&&S(entry,"evidenceReviewStatus")=="TWO_INDEPENDENT_REVIEWS_PASS_CONTRACT_HOLD"&&S(entry,"sourceIdentityMode")=="literal_href_slug_only"&&entry.GetProperty("sourceUuid").ValueKind==JsonValueKind.Null&&False(entry,"historicalImportOriginVerified")&&False(entry,"privateContentReviewed")&&S(entry,"reviewer")!=S(entry,"independentReviewer")&&S(entry,"reviewNote").Length>0&&S(entry,"independentReviewNote").Length>0&&S(entry,"sourceConditionText").Length>0&&ValidBank(bank,label,selector,badges),"REVIEW_ROW");
            var receipt=Parse(File(S(entry,"sourceReceiptPortableFile"),receiptSha));var pdf=File(S(entry,"sourcePdfPortableFile"),pdfSha);Need(pdf.AsSpan().StartsWith("%PDF-"u8)&&MatchesReceipt(receipt,row,ordinal,number,label,selector,pdfSha,href)&&S(receipt,"observedUtc")==S(entry,"sourceObservedUtc"),"SOURCE_RECEIPT");
            var mf=Parse(File(S(entry,"currentAdmittedManifestPortableFile"),S(entry,"currentAdmittedManifestSha256")));var admitted=mf.GetProperty("tasks").EnumerateArray().Where(t=>S(t,"sourceId")==source).ToArray();var statement=entry.GetProperty("currentNativeStatement");var memberships=entry.GetProperty("currentExistingBankMemberships");
            Need(S(mf.GetProperty("source"),"provider")==provider&&admitted.Length==1&&JsonElement.DeepEquals(admitted[0].GetProperty("statement"),statement)&&JsonElement.DeepEquals(admitted[0].GetProperty("memberships"),memberships)&&S(admitted[0],"exam")==Exam&&S(admitted[0],"subject")==Subject&&I(admitted[0],"number")==number,"CURRENT_WITNESS");
            var native=PracticeAliasFingerprintV1.Statement(statement);var exact=S(f,"statementExactDigest");var reading=S(f,"readingCandidateDigest");var figure=S(f,"figureShapeDigest");var figureBytes=S(f,"figureByteRefDigest");Need(native.StatementExactDigest==exact&&native.ReadingCandidateDigest==reading&&native.FigureShapeDigest==figure&&native.FigureByteRefDigest==figureBytes&&native.StatementMediaBlocks==0&&fps.Values.Count(v=>S(v,"statementExactDigest")==exact)==1&&fps.Values.Count(v=>S(v,"readingCandidateDigest")==reading)==1,"CURRENT_WITNESS");
            var old=JsonSerializer.Deserialize<PracticeBankMetadataBackfill.Bank[]>(memberships,Json);Need(old is {Length:>0}&&old.All(b=>b.BankId!="bank-not-verified"&&b.BankId!=bank),"BANK_SCOPE");
            selections.Add(new(id,provider,source,S(f,"sourceUrl"),revision,digest,number,S(f,"topic"),S(f,"subtopic"),exact,reading,figure,figureBytes,bank,label,href,selector,pdfSha,receiptSha,ordinal,badges,old!));
        }
        Need(selections.Count==scope.Entries&&selections.Count(e=>e.BankId=="bank-zadach-past-ege")==scope.Past&&selections.Count(e=>e.BankId=="bank-zadach-profimatika")==scope.Profi&&selections.Select(e=>e.TaskId).Distinct().Count()==selections.Count&&selections.Select(e=>e.Href).Distinct().Count()==selections.Count,"REVIEW_COUNT");return new(sha,scope.ReviewSha,selections.ToArray());
    }
    private static string AliasDigest(Guid id,string href)=>Digest(new{kind=AliasProvider,id,href});
    private static async Task RequireUnique(PlatformDbContext db,Guid w,Selection[] selected,CancellationToken ct)
    {
        var exact=selected.ToDictionary(x=>x.Exact,x=>x.TaskId);var reading=selected.ToDictionary(x=>x.Reading,x=>x.TaskId);var found=new HashSet<Guid>();long bytes=0;int count=0;
        await foreach(var row in db.Database.SqlQuery<Public>($"""SELECT t.id AS "Id",CASE WHEN octet_length(r.statement::text)<=65536 THEN r.statement::text ELSE 'null' END AS "Statement" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision) WHERE t.workspace_id={w} LIMIT 50001""").AsAsyncEnumerable().WithCancellation(ct))
        {Need(++count<=50000&&(bytes+=Encoding.UTF8.GetByteCount(row.Statement))<=128L*1024*1024&&row.Statement!="null","UNIQUE_SCOPE");using var doc=JsonDocument.Parse(row.Statement);var f=PracticeAliasFingerprintV1.Statement(doc.RootElement);var a=exact.TryGetValue(f.StatementExactDigest,out var id);var b=reading.TryGetValue(f.ReadingCandidateDigest,out var rid);Need((!a||id==row.Id)&&(!b||rid==row.Id),"AMBIGUOUS_CURRENT");if(a&&b)found.Add(row.Id);}
        Need(found.Count==selected.Length,"STALE");
    }
    internal static async Task<PracticeBankMetadataBackfill.Result> ExecuteAsync(PlatformDbContext db,Guid w,Loaded data,bool apply,string? expected,Func<CancellationToken,Task<bool>> authorize,CancellationToken ct)
    {
        var selected=data.Entries.OrderBy(e=>e.TaskId).ToArray();Need(selected.All(e=>e.TaskId==PracticeImport.StableId(w,e.Provider,"task",e.SourceId)),"IDENTITY");
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);await db.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'",ct);var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);Need(await authorize(ct),"OWNER_REVOKED");
        var prior=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={Provider} AND snapshot_id={data.ArchiveSha}""").SingleOrDefaultAsync(ct);
        if(prior is not null){Need(!apply||prior==expected,"PLAN_MISMATCH");foreach(var e in selected){var id=e.TaskId;var rev=e.Revision;var next=rev+1;var proofKey=$"{data.ArchiveSha}:{id:D}:{next}";
            var r=await db.Database.SqlQuery<Replay>($"""SELECT o.content_digest AS "OldDigest",n.content_digest AS "NewDigest",t.latest_revision AS "Latest",EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE (m.workspace_id,m.task_id,m.revision)=(n.workspace_id,n.task_id,n.revision) AND m.bank_id={e.BankId} AND m.source_ref={e.Href}) AS "Historical",EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE (m.workspace_id,m.task_id,m.revision)=(t.workspace_id,t.id,t.latest_revision) AND m.bank_id={e.BankId} AND m.source_ref={e.Href}) AS "Current" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" o ON (o.workspace_id,o.task_id)=(t.workspace_id,t.id) AND o.revision={rev} JOIN platform."PracticeTaskRevisions" n ON (n.workspace_id,n.task_id)=(t.workspace_id,t.id) AND n.revision={next} WHERE t.workspace_id={w} AND t.id={id} AND t.provider={e.Provider} AND t.source_id={e.SourceId}""").SingleOrDefaultAsync(ct);
            var proof=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={Provider} AND snapshot_id={proofKey}""").SingleOrDefaultAsync(ct);
            var alias=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={AliasProvider} AND snapshot_id={e.Href}""").SingleOrDefaultAsync(ct);
            Need(r is not null&&r.OldDigest==e.Digest&&r.Latest>=next&&r.Historical&&r.Current&&alias==AliasDigest(id,e.Href)&&proof==Digest(new{kind=Schema,data.ReviewSha,e,oldDigest=r.OldDigest,newDigest=r.NewDigest}),"REPLAY_MISMATCH");}return new(prior,true,[]);}
        Need(await PracticeCatalogSuppression.IsSelectable(db,w,selected.Select(e=>e.TaskId),ct),"STALE");await RequireUnique(db,w,selected,ct);var changes=new List<PracticeBankMetadataBackfill.Planned>();
        foreach(var e in selected){var id=e.TaskId;var rev=e.Revision;var current=await db.Database.SqlQuery<Current>($"""SELECT t.id AS "Id",t.provider AS "Provider",t.source_id AS "SourceId",r.source_url AS "SourceUrl",r.revision AS "Revision",r.content_digest AS "Digest",r.exam AS "Exam",r.subject AS "Subject",r.number AS "Number",r.topic AS "Topic",r.subtopic AS "Subtopic",r.statement::text AS "Statement",r.family_id AS "FamilyId",r.stimulus_id AS "StimulusId" FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision) WHERE t.workspace_id={w} AND t.id={id}""").SingleOrDefaultAsync(ct);
            Need(current is not null&&current.Provider==e.Provider&&current.SourceId==e.SourceId&&current.SourceUrl==e.SourceUrl&&current.Revision==rev&&current.Digest==e.Digest&&current.Exam==Exam&&current.Subject==Subject&&current.Number==e.Number&&current.Topic==e.Topic&&current.Subtopic==e.Subtopic&&current.FamilyId is null&&current.StimulusId is null,"STALE");using var st=JsonDocument.Parse(current!.Statement);var f=PracticeAliasFingerprintV1.Statement(st.RootElement);Need(f.StatementExactDigest==e.Exact&&f.ReadingCandidateDigest==e.Reading&&f.FigureShapeDigest==e.FigureShape&&f.FigureByteRefDigest==e.FigureBytes&&f.StatementMediaBlocks==0,"STALE");
            Need(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,e.Provider,e.BankId,e.Label,ct),"BANK_LABEL");var aliases=Aliases(e.Href);
            Need(!await db.Database.SqlQuery<bool>($"""SELECT (EXISTS(SELECT FROM platform."PracticeTasks" WHERE workspace_id={w} AND id<>{id} AND source_id=ANY({aliases})) OR EXISTS(SELECT FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id<>{id} AND source_url=ANY({aliases})) OR EXISTS(SELECT FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND task_id<>{id} AND source_ref=ANY({aliases}))) AS "Value" """).SingleAsync(ct),"AMBIGUOUS_SOURCE");
            var alias=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={AliasProvider} AND snapshot_id={e.Href}""").SingleOrDefaultAsync(ct);Need(alias is null||alias==AliasDigest(id,e.Href),"AMBIGUOUS_SOURCE");
            var banks=await db.Database.SqlQuery<PracticeBankMetadataBackfill.Bank>($"""SELECT b.bank_id AS "BankId",b.title AS "Title",m.source_ref AS "SourceRef",m.year AS "Year" FROM platform."PracticeTaskBanks" m JOIN platform."PracticeBanks" b USING(workspace_id,bank_id) WHERE m.workspace_id={w} AND m.task_id={id} AND m.revision={rev} ORDER BY b.bank_id,m.source_ref,m.year""").ToArrayAsync(ct);Need(banks.Length==e.Existing.Length&&banks.ToHashSet().SetEquals(e.Existing)&&!banks.Any(b=>b.BankId==e.BankId),"STALE_BANK");
            var added=new PracticeBankMetadataBackfill.Bank(e.BankId,e.Label,e.Href,null);var newDigest=Digest(new{kind=Schema,data.ReviewSha,e,previous=e.Digest,preserved=banks,added});var evidence=new PracticeBankMetadataBackfill.EvidenceReceipt(e.BankId,e.Label,e.Href,null,Schema,Slug(e.Href),data.ReviewSha,e.ReceiptSha,null,e.Selector,null,null,e.PdfSha,e.Ordinal,e.ReceiptSha,Exam,Subject,SourceObservedBadges:e.Badges,SourceHrefMode:"literal_href_slug_only",PrivateContentReviewed:false,HistoricalImportOriginVerified:false);changes.Add(new(id,rev,rev+1,e.Digest,newDigest,banks,[added],false,[evidence]));}
        var snapshot=Digest(new{kind=Schema,data.ArchiveSha,data.ReviewSha,changes});if(!apply)return new(snapshot,false,changes.ToArray());Need(expected==snapshot,"PLAN_MISMATCH");
        foreach(var c in changes){var id=c.TaskId;var rev=c.OldRevision;var next=c.NewRevision;var e=selected.Single(e=>e.TaskId==id);
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest) SELECT workspace_id,task_id,{next},source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,{c.NewDigest} FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={id} AND revision={rev} AND content_digest={c.OldDigest}""",ct)==1,"STALE");
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions) SELECT workspace_id,task_id,{next},answer,solutions FROM platform."PracticeTaskAnswers" WHERE workspace_id={w} AND task_id={id} AND revision={rev}""",ct)==1,"ANSWER_MISSING");
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) SELECT workspace_id,task_id,{next},exam,subject,number,topic,subtopic FROM platform."PracticeTaskClassifications" WHERE workspace_id={w} AND task_id={id} AND revision={rev}""",ct)>0,"CLASSIFICATION_MISSING");
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id) SELECT workspace_id,task_id,{next},asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={rev}""",ct);
            foreach(var b in c.Preserved.Concat(c.Added))await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year) VALUES({w},{id},{next},{b.BankId},{b.SourceRef},{b.Year})""",ct);
            var proofKey=$"{data.ArchiveSha}:{id:D}:{next}";var proof=Digest(new{kind=Schema,data.ReviewSha,e,oldDigest=c.OldDigest,newDigest=c.NewDigest});await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{Provider},{proofKey},{proof},{DateTimeOffset.UtcNow})""",ct);await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{AliasProvider},{e.Href},{AliasDigest(id,e.Href)},{DateTimeOffset.UtcNow}) ON CONFLICT DO NOTHING""",ct);
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET latest_revision={next} WHERE workspace_id={w} AND id={id} AND latest_revision={rev}""",ct)==1,"STALE");}
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{Provider},{data.ArchiveSha},{snapshot},{DateTimeOffset.UtcNow})""",ct);await tx.CommitAsync(ct);return new(snapshot,false,changes.ToArray());
    }
    private sealed record AliasRow(string Href,string Digest);
    internal static async Task RequireNoAliasImport(PlatformDbContext db,Guid w,string provider,PracticeImportTask[] tasks,CancellationToken ct)
    {
        var claims=new Dictionary<string,HashSet<Guid>>(StringComparer.Ordinal);
        foreach(var task in tasks){var id=PracticeImport.StableId(w,provider,"task",task.SourceId);var refs=new[]{task.SourceId,task.SourceUrl}.Concat(task.Memberships.Select(m=>m.SourceRef)).Select(Slug).Where(s=>s is not null).Distinct().Select(s=>"https://bank-zadach.ru/task/"+s).ToArray();foreach(var href in refs){if(!claims.TryGetValue(href,out var ids))claims[href]=ids=[];ids.Add(id);}}
        if(claims.Count==0)return;var keys=claims.Keys.ToArray();var rows=await db.Database.SqlQuery<AliasRow>($"""SELECT snapshot_id AS "Href",manifest_digest AS "Digest" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={AliasProvider} AND snapshot_id=ANY({keys})""").ToArrayAsync(ct);
        foreach(var row in rows)Need(claims[row.Href].Count==1&&row.Digest==AliasDigest(claims[row.Href].Single(),row.Href),"AMBIGUOUS_SOURCE");
    }
}
