using System.Data;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// A separate reviewed membership proof for a user-supplied official archive.
// This is not a bank-zadach card proof or an assertion of historical import origin.
internal static class PracticeOfficialFipiMembership
{
    internal const string Schema="official-fipi-archive-membership-v1";
    internal const string Provider="tas-bank-metadata-official-fipi-archive-v1";
    internal const string BankId="bank-zadach-fipi", Title="ФИПИ";
    internal const string Project="AC437B34557F88EA4115D2F374B0A07B";
    internal const string Url="https://ege.fipi.ru/bank/index.php?proj="+Project;
    internal const string Exam="ЕГЭ (профильный уровень)", Subject="Математика";
    private const int MaxInner=8*1024*1024, MaxExpanded=32*1024*1024, MaxEntries=5000, MaxRows=25;
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow};
    private static readonly JsonSerializerOptions OpenJson=new(JsonSerializerDefaults.Web);
    internal sealed record Asset(string Path,string Sha256);
    internal sealed record Selection(Guid TaskId,string Provider,string SourceId,int ExpectedRevision,string ExpectedDigest,string OfficialSourceId,int Number,
        string ConditionHtmlSha256,Asset[] SourceImages,string StatementExactDigest,string ReadingCandidateDigest,string FigureShapeDigest,string FigureByteRefDigest,
        string MatchKind,string Reviewer,string ReviewNote,string IndependentReviewer,string IndependentReviewNote);
    internal sealed record Request(string Schema,Guid WorkspaceId,string ArchiveSha256,Selection[] Entries);
    internal sealed record Loaded(Request Request,string ArchiveDigest,string RequestDigest,Dictionary<string,string> SourceHtml);
    private sealed record Current(Guid TaskId,string Provider,string SourceId,int Revision,string Digest,string Exam,string Subject,int Number,string Statement,bool MediaLinked);
    private sealed record PublicRow(Guid TaskId,string Statement);
    private sealed record Alias(string TaskId,string SourceRef);
    private sealed record ReplayRow(string OldDigest,string NewDigest,int LatestRevision,bool CurrentMembership,bool HistoricalMembership);
    private static string Hash(byte[] value)=>Convert.ToHexStringLower(SHA256.HashData(value));
    private static string Digest(object value)=>Hash(JsonSerializer.SerializeToUtf8Bytes(value,OpenJson));
    private static bool Sha(string? v)=>PracticeAssetRef.ValidDigest(v);
    private static bool Id(string? id)=>id is not null&&Regex.IsMatch(id,"\\A[0-9A-F]{6}\\z",RegexOptions.CultureInvariant);
    private static bool Text(string? v,int max)=>v is {Length:>0}&&v.Length<=max&&v==v.Trim()&&!v.Any(char.IsControl);
    internal static string Reference(string id)=>Url+" | ID "+id;
    private static void Need(bool condition,string code){if(!condition)throw new PracticeImportRejected("PRACTICE_FIPI_MEMBERSHIP_"+code);}
    private static bool UniqueKeys(JsonElement value)=>value.ValueKind switch{
        JsonValueKind.Object=>value.EnumerateObject().Select(p=>p.Name).Distinct(StringComparer.Ordinal).Count()==value.EnumerateObject().Count()&&value.EnumerateObject().All(p=>UniqueKeys(p.Value)),
        JsonValueKind.Array=>value.EnumerateArray().All(UniqueKeys),_=>true};
    private static string Str(JsonElement v,string p)=>v.TryGetProperty(p,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString()!:"";
    private static int Int(JsonElement v,string p)=>v.TryGetProperty(p,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out int n)?n:0;
    private static bool PathOk(string p)=>p.Length is >0 and <=200&&!p.StartsWith('/')&&!p.Contains('\\')&&p.Split('/').All(x=>x is not ("" or "." or ".."))&&!p.Any(char.IsControl);
    private static Dictionary<string,ZipArchiveEntry> Index(ZipArchive zip,int maxCount,int maxBytes)
    {
        var result=new Dictionary<string,ZipArchiveEntry>(StringComparer.Ordinal);long length=0;
        foreach(var e in zip.Entries){Need(PathOk(e.FullName)&&e.Length>=0&&e.Length<=maxBytes-length&&result.Count<maxCount&&result.TryAdd(e.FullName,e),"ARCHIVE_PATH");length+=e.Length;}
        return result;
    }
    private static async Task<byte[]> Bytes(ZipArchiveEntry e,int max,CancellationToken ct)
    {
        Need(e.Length is >0&&e.Length<=max,"ARCHIVE_SIZE");using var result=new MemoryStream((int)e.Length);await using var src=e.Open();await PracticeOwnerImportEndpoints.CopyBounded(src,result,max,ct);Need(result.Length==e.Length,"ARCHIVE_SIZE");return result.ToArray();
    }
    private static bool Valid(Selection e)=>e is not null&&e.TaskId!=Guid.Empty&&Text(e.Provider,100)&&Text(e.SourceId,300)&&e.ExpectedRevision is >0 and <int.MaxValue&&Sha(e.ExpectedDigest)&&Id(e.OfficialSourceId)&&e.Number is >=1 and <=19&&Sha(e.ConditionHtmlSha256)&&Sha(e.StatementExactDigest)&&Sha(e.ReadingCandidateDigest)&&Sha(e.FigureShapeDigest)&&Sha(e.FigureByteRefDigest)&&e.SourceImages is {Length:<=16}&&e.SourceImages.All(a=>a is not null&&PathOk(a.Path)&&a.Path.StartsWith("assets/"+e.OfficialSourceId+"-",StringComparison.Ordinal)&&a.Path.EndsWith(".png",StringComparison.Ordinal)&&Sha(a.Sha256))&&e.SourceImages.Select(a=>a.Path).Distinct().Count()==e.SourceImages.Length&&e.MatchKind is "reviewed-exact-format" or "reviewed-equivalent-statement" or "reviewed-visual-or-raster"&&Text(e.Reviewer,120)&&Text(e.IndependentReviewer,120)&&!e.Reviewer.Equals(e.IndependentReviewer,StringComparison.OrdinalIgnoreCase)&&Text(e.ReviewNote,1200)&&Text(e.IndependentReviewNote,1200)&&!e.ReviewNote.Equals(e.IndependentReviewNote,StringComparison.OrdinalIgnoreCase);
    // Returns null only for an ordinary existing owner metadata archive. A new
    // archive marker never falls through to a weaker legacy loader on error.
    internal static async Task<Loaded?> TryLoadAsync(byte[] outer,CancellationToken ct)
    {
        using var outerZip=new ZipArchive(new MemoryStream(outer,false),ZipArchiveMode.Read);
        if(!outerZip.Entries.Any(e=>e.FullName=="official-fipi-membership.json"))return null;
        var files=Index(outerZip,2,MaxInner+256*1024);Need(files.Count==2,"ARCHIVE_SHAPE");Need(files.TryGetValue("official-fipi-membership.json",out var spec),"ARCHIVE_SHAPE");Need(files.TryGetValue("source.zip",out var archive),"ARCHIVE_SHAPE");
        var specBytes=await Bytes(spec!,256*1024,ct);using var doc=JsonDocument.Parse(specBytes);Need(UniqueKeys(doc.RootElement),"REQUEST");
        var request=JsonSerializer.Deserialize<Request>(specBytes,Json);Need(request is not null&&request.Schema==Schema&&request.WorkspaceId!=Guid.Empty&&Sha(request.ArchiveSha256)&&request.Entries is {Length:>0 and <=MaxRows}&&request.Entries.All(Valid)&&request.Entries.Select(e=>e.TaskId).Distinct().Count()==request.Entries.Length&&request.Entries.Select(e=>e.OfficialSourceId).Distinct(StringComparer.Ordinal).Count()==request.Entries.Length,"REQUEST");
        var source=await Bytes(archive!,MaxInner,ct);Need(Hash(source)==request!.ArchiveSha256,"ARCHIVE_HASH");
        using var inner=new ZipArchive(new MemoryStream(source,false),ZipArchiveMode.Read);var entries=Index(inner,MaxEntries,MaxExpanded);
        Need(entries.TryGetValue("manifest.json",out var mf),"SOURCE_MANIFEST");Need(entries.TryGetValue("tasks.jsonl",out var tf),"SOURCE_MANIFEST");
        using var m=JsonDocument.Parse(await Bytes(mf!,64*1024,ct));var root=m.RootElement;
        Need(UniqueKeys(root)&&Str(root,"schema_version")=="fipi-tas-import-draft/2"&&Str(root,"source")==Title&&Str(root,"exam")=="ЕГЭ профиль"&&Str(root,"project_id")==Project&&Str(root,"source_url")==Url&&Str(root,"tasks_file")=="tasks.jsonl","SOURCE_MANIFEST");
        var count=Int(root,"expected_tasks");Need(count is >0 and <=MaxEntries&&Int(root,"extracted_tasks")==count,"SOURCE_COUNT");
        var selected=request.Entries.ToDictionary(e=>e.OfficialSourceId,StringComparer.Ordinal);var seen=new HashSet<string>(StringComparer.Ordinal);var matched=new HashSet<string>(StringComparer.Ordinal);var sourceHtml=new Dictionary<string,string>(StringComparer.Ordinal);
        var data=new UTF8Encoding(false,true).GetString(await Bytes(tf!,12*1024*1024,ct));
        foreach(var line in data.Split('\n',StringSplitOptions.RemoveEmptyEntries))
        {
            ct.ThrowIfCancellationRequested();Need(line.Length<=128*1024,"SOURCE_ROW");using var row=JsonDocument.Parse(line);var r=row.RootElement;var id=Str(r,"source_id");
            Need(UniqueKeys(r)&&Id(id)&&seen.Add(id)&&Str(r,"source")==Title&&Str(r,"exam")=="ЕГЭ профиль"&&Str(r,"source_url")==Url,"SOURCE_ROW");
            if(!selected.TryGetValue(id,out var e))continue;
            var html=Str(r,"condition_html");Need(html.Length is >0 and <=65536&&Hash(Encoding.UTF8.GetBytes(html))==e.ConditionHtmlSha256&&Str(r,"content_hash")==e.ConditionHtmlSha256&&Int(r,"number")==e.Number,"SOURCE_CONDITION");
            Need(r.TryGetProperty("assets",out var assets)&&assets.ValueKind==JsonValueKind.Array&&assets.GetArrayLength()==e.SourceImages.Length,"SOURCE_ASSETS");
            var actual=new List<Asset>();foreach(var a in assets.EnumerateArray())
            {
                var path=Str(a,"path");var sha=Str(a,"sha256");Need(entries.TryGetValue(path,out var asset)&&e.SourceImages.Contains(new Asset(path,sha))&&html.Contains("src=\""+path+"\"",StringComparison.Ordinal),"SOURCE_ASSETS");
                var bytes=await Bytes(asset!,PracticeAssetRef.MaxBytes,ct);Need(bytes.Length==Int(a,"bytes")&&new PracticeAssetRef(request.WorkspaceId,sha,sha,"image/png",bytes.Length).Matches(bytes),"SOURCE_IMAGE_HASH");actual.Add(new(path,sha));
            }
            Need(actual.Distinct().Count()==e.SourceImages.Length&&matched.Add(id),"SOURCE_ASSETS");sourceHtml.Add(id,html);
            // Every image in the original condition must be an admitted local PNG;
            // metadata proof never dereferences source URLs or executes HTML.
            var references=Regex.Matches(html,"<img\\b[^>]*\\bsrc=\"([^\"]+)\"[^>]*>",RegexOptions.CultureInvariant|RegexOptions.IgnoreCase,TimeSpan.FromSeconds(1)).Select(x=>x.Groups[1].Value).ToArray();
            Need(references.Length==e.SourceImages.Length&&references.ToHashSet(StringComparer.Ordinal).SetEquals(actual.Select(x=>x.Path)),"SOURCE_IMAGE_REFERENCE");
            if(e.MatchKind!="reviewed-visual-or-raster")Need(e.SourceImages.Length==0,"SOURCE_REVIEW_KIND");
            else Need(e.SourceImages.Length>0,"SOURCE_REVIEW_KIND");
        }
        Need(seen.Count==count&&matched.Count==selected.Count,"SOURCE_COUNT");return new(request,Hash(outer),Hash(specBytes),sourceHtml);
    }
    private static async Task<Current?> Read(PlatformDbContext db,Guid w,Guid id,CancellationToken ct)=>await db.Database.SqlQuery<Current>($"""
       SELECT t.id AS "TaskId",t.provider AS "Provider",t.source_id AS "SourceId",r.revision AS "Revision",r.content_digest AS "Digest",r.exam AS "Exam",r.subject AS "Subject",r.number AS "Number",r.statement::text AS "Statement",
       NOT EXISTS(SELECT FROM jsonb_array_elements(r.statement) b WHERE b->>'type' IN ('image','attachment') AND NOT EXISTS(SELECT FROM platform."PracticeTaskAssets" a JOIN platform."PracticeAssets" m ON (m.workspace_id,m.id)=(a.workspace_id,a.asset_id) WHERE (a.workspace_id,a.task_id,a.revision)=(r.workspace_id,r.task_id,r.revision) AND a.asset_id=b->>'assetId' AND m.sha256=m.id)) AS "MediaLinked"
       FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision) WHERE t.workspace_id={w} AND t.id={id}
       """).SingleOrDefaultAsync(ct);
    internal static bool Matches(Selection e,Guid id,string provider,string sourceId,int revision,string digest,string exam,string subject,int number,string statement,bool mediaLinked)
    {
        if(id!=e.TaskId||provider!=e.Provider||sourceId!=e.SourceId||revision!=e.ExpectedRevision||digest!=e.ExpectedDigest||exam!=Exam||subject!=Subject||number!=e.Number||!mediaLinked)return false;
        using var doc=JsonDocument.Parse(statement);var fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);
        return fp.StatementExactDigest==e.StatementExactDigest&&fp.ReadingCandidateDigest==e.ReadingCandidateDigest&&fp.FigureShapeDigest==e.FigureShapeDigest&&fp.FigureByteRefDigest==e.FigureByteRefDigest&&
            (e.MatchKind=="reviewed-visual-or-raster"||fp.StatementMediaBlocks==0);
    }
    // A reviewer can account for typography, mathematical notation and a redrawn
    // figure. They cannot waive the current pin or change the mathematical data.
    // Lexical/number anchors are an extra fail-closed check, not an automatic
    // equivalence decision, and no active HTML is executed.
    internal static bool ReadingAnchors(string html,string statement,string kind)
    {
        var source=System.Net.WebUtility.HtmlDecode(Regex.Replace(html,"<[^>]+>"," ",RegexOptions.CultureInvariant,TimeSpan.FromSeconds(1))).Normalize(NormalizationForm.FormC);
        using var doc=JsonDocument.Parse(statement);var current=string.Join(" ",doc.RootElement.EnumerateArray().Select(b=>Str(b,"type")=="math"?Str(b,"latex"):Str(b,"type")=="text"?Str(b,"text"):""));
        string[] Numbers(string v)=>Regex.Matches(v,"[0-9]+",RegexOptions.CultureInvariant,TimeSpan.FromSeconds(1)).Select(m=>m.Value).ToArray();
        HashSet<string> Words(string v)=>Regex.Matches(v.ToLowerInvariant(),"[а-яё]{3,}",RegexOptions.CultureInvariant,TimeSpan.FromSeconds(1)).Select(m=>m.Value).ToHashSet(StringComparer.Ordinal);
        var a=Words(source);var b=Words(current);var overlap=a.Count(b.Contains);
        if(kind!="reviewed-visual-or-raster"&&!Numbers(source).SequenceEqual(Numbers(current)))return false;
        return a.Count>=2&&b.Count>=2&&overlap>=2&&overlap*2>=Math.Min(a.Count,b.Count);
    }
    private static async Task UniqueCurrent(PlatformDbContext db,Guid w,Selection[] selected,CancellationToken ct)
    {
        var exact=selected.ToDictionary(x=>x.StatementExactDigest,x=>x.TaskId,StringComparer.Ordinal);var reading=selected.ToDictionary(x=>x.ReadingCandidateDigest,x=>x.TaskId,StringComparer.Ordinal);var found=new HashSet<Guid>();long bytes=0;int count=0;
        var rows=db.Database.SqlQuery<PublicRow>($"""SELECT t.id AS "TaskId",CASE WHEN octet_length(r.statement::text)<=65536 THEN r.statement::text ELSE 'null' END AS "Statement" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision) WHERE t.workspace_id={w} LIMIT 50001""").AsAsyncEnumerable();
        await foreach(var x in rows.WithCancellation(ct))
        {
            bytes+=Encoding.UTF8.GetByteCount(x.Statement);Need(++count<=50000&&bytes<=128L*1024*1024&&x.Statement!="null","UNIQUE_SCOPE");
            PracticeAliasFingerprintV1.StatementResult f;try{using var doc=JsonDocument.Parse(x.Statement);f=PracticeAliasFingerprintV1.Statement(doc.RootElement);}catch(FormatException){throw new PracticeImportRejected("PRACTICE_FIPI_MEMBERSHIP_UNIQUE_SCOPE");}
            var a=exact.TryGetValue(f.StatementExactDigest,out var exactId);var b=reading.TryGetValue(f.ReadingCandidateDigest,out var readingId);Need((!a||exactId==x.TaskId)&&(!b||readingId==x.TaskId),"AMBIGUOUS_CURRENT");if(a&&b)found.Add(x.TaskId);
        }
        Need(found.Count==selected.Length,"CURRENT_STATEMENT");
    }
    // Plan and apply share the catalogue lock. Owner is verified by the outer
    // route and reauthorized inside the transaction before any mutation.
    internal static async Task<PracticeBankMetadataBackfill.Result> ExecuteAsync(PlatformDbContext db,Loaded data,bool apply,string? expected,Func<CancellationToken,Task<bool>> authorize,CancellationToken ct)
    {
        var request=data.Request;var w=request.WorkspaceId;var selected=request.Entries.OrderBy(e=>e.TaskId).ToArray();
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);await db.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'",ct);var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
        Need(await authorize(ct),"OWNER_REVOKED");
        var previous=await db.Database.SqlQuery<string>($"SELECT manifest_digest AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={Provider} AND snapshot_id={data.ArchiveDigest}").SingleOrDefaultAsync(ct);
        if(previous is not null)
        {
            Need(!apply||previous==expected,"PLAN_MISMATCH");
            foreach(var e in selected){var refUrl=Reference(e.OfficialSourceId);var proofKey=$"{data.ArchiveDigest}:{e.TaskId:D}:{e.ExpectedRevision+1}";var proof=await db.Database.SqlQuery<string>($"SELECT manifest_digest AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={Provider} AND snapshot_id={proofKey}").SingleOrDefaultAsync(ct);var id=e.TaskId;var old=e.ExpectedRevision;var next=old+1;
                var row=await db.Database.SqlQuery<ReplayRow>($"""SELECT o.content_digest AS "OldDigest",n.content_digest AS "NewDigest",t.latest_revision AS "LatestRevision", EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE (b.workspace_id,b.task_id,b.revision)=(t.workspace_id,t.id,t.latest_revision) AND bank_id={BankId} AND source_ref={refUrl}) AS "CurrentMembership", EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE (b.workspace_id,b.task_id,b.revision)=(n.workspace_id,n.task_id,n.revision) AND bank_id={BankId} AND source_ref={refUrl}) AS "HistoricalMembership" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" o ON (t.workspace_id,t.id)=(o.workspace_id,o.task_id) AND o.revision={old} JOIN platform."PracticeTaskRevisions" n ON (t.workspace_id,t.id)=(n.workspace_id,n.task_id) AND n.revision={next} WHERE t.workspace_id={w} AND t.id={id} AND t.provider={e.Provider} AND t.source_id={e.SourceId}""").SingleOrDefaultAsync(ct);
                Need(row is not null&&row.OldDigest==e.ExpectedDigest&&row.LatestRevision>=next&&row.CurrentMembership&&row.HistoricalMembership&&proof==Digest(new{schema=Schema,data.RequestDigest,e,oldDigest=row.OldDigest,newDigest=row.NewDigest}),"REPLAY_MISMATCH");}
            return new(previous,true,[]);
        }
        Need(await PracticeCatalogSuppression.IsSelectable(db,w,selected.Select(x=>x.TaskId),ct),"STALE");
        Need(selected.Select(x=>x.StatementExactDigest).Distinct().Count()==selected.Length&&selected.Select(x=>x.ReadingCandidateDigest).Distinct().Count()==selected.Length,"AMBIGUOUS_CURRENT");
        Need(await db.Database.SqlQuery<string>($"SELECT title AS \"Value\" FROM platform.\"PracticeBanks\" WHERE workspace_id={w} AND bank_id={BankId}").SingleOrDefaultAsync(ct)==Title,"BANK_LABEL");
        await UniqueCurrent(db,w,selected,ct);var changes=new List<PracticeBankMetadataBackfill.Planned>();
        foreach(var e in selected)
        {
            var id=e.TaskId;var old=e.ExpectedRevision;var next=old+1;var current=await Read(db,w,id,ct);Need(current is not null&&Matches(e,current.TaskId,current.Provider,current.SourceId,current.Revision,current.Digest,current.Exam,current.Subject,current.Number,current.Statement,current.MediaLinked),"STALE");Need(ReadingAnchors(data.SourceHtml[e.OfficialSourceId],current!.Statement,e.MatchKind),"REVIEW_ANCHORS");
            var refUrl=Reference(e.OfficialSourceId);var sourceId="fipi:"+e.OfficialSourceId;
            Need(!await db.Database.SqlQuery<bool>($"""SELECT (EXISTS(SELECT FROM platform."PracticeTasks" WHERE workspace_id={w} AND id<>{id} AND source_id={sourceId}) OR EXISTS(SELECT FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND task_id<>{id} AND bank_id={BankId} AND source_ref={refUrl})) AS "Value" """).SingleAsync(ct),"AMBIGUOUS_SOURCE");
            var banks=await db.Database.SqlQuery<PracticeBankMetadataBackfill.Bank>($"""SELECT b.bank_id AS "BankId",b.title AS "Title",m.source_ref AS "SourceRef",m.year AS "Year" FROM platform."PracticeTaskBanks" m JOIN platform."PracticeBanks" b USING(workspace_id,bank_id) WHERE m.workspace_id={w} AND m.task_id={id} AND m.revision={old} ORDER BY b.bank_id,m.source_ref,m.year""").ToArrayAsync(ct);
            Need(banks.Length>0&&!banks.Any(b=>b.BankId==BankId),"BANK_ALREADY_PRESENT");var remove=banks.Any(b=>b.BankId=="bank-not-verified");Need(!remove||banks.Length==1,"MIXED_UNKNOWN_BANK");var preserved=banks.Where(b=>b.BankId!="bank-not-verified").ToArray();var added=new PracticeBankMetadataBackfill.Bank(BankId,Title,refUrl,null);var newDigest=Digest(new{schema=Schema,data.RequestDigest,e,previous=e.ExpectedDigest,preserved,added});
            var evidence=new PracticeBankMetadataBackfill.EvidenceReceipt(BankId,Title,refUrl,null,Schema,e.OfficialSourceId,Digest(e),request.ArchiveSha256,null,null,PrivateContentReviewed:false,HistoricalImportOriginVerified:false);
            changes.Add(new(id,old,next,e.ExpectedDigest,newDigest,preserved,[added],remove,[evidence]));
        }
        var snapshot=Digest(new{schema=Schema,data.RequestDigest,data.ArchiveDigest,changes});if(!apply)return new(snapshot,false,changes.ToArray());Need(expected==snapshot,"PLAN_MISMATCH");
        foreach(var c in changes)
        {
            var id=c.TaskId;var old=c.OldRevision;var next=c.NewRevision;var e=selected.Single(x=>x.TaskId==id);
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest) SELECT workspace_id,task_id,{next},source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,{c.NewDigest} FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={id} AND revision={old} AND content_digest={c.OldDigest}""",ct)==1,"STALE");
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions) SELECT workspace_id,task_id,{next},answer,solutions FROM platform."PracticeTaskAnswers" WHERE workspace_id={w} AND task_id={id} AND revision={old}""",ct)==1,"ANSWER_MISSING");
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) SELECT workspace_id,task_id,{next},exam,subject,number,topic,subtopic FROM platform."PracticeTaskClassifications" WHERE workspace_id={w} AND task_id={id} AND revision={old}""",ct)>0,"CLASSIFICATION_MISSING");
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id) SELECT workspace_id,task_id,{next},asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={old}""",ct);
            foreach(var b in c.Preserved.Concat(c.Added))await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year) VALUES({w},{id},{next},{b.BankId},{b.SourceRef},{b.Year})""",ct);
            var proofKey=$"{data.ArchiveDigest}:{id:D}:{next}";var proof=Digest(new{schema=Schema,data.RequestDigest,e,oldDigest=c.OldDigest,newDigest=c.NewDigest});await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{Provider},{proofKey},{proof},{DateTimeOffset.UtcNow})""",ct);
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET latest_revision={next} WHERE workspace_id={w} AND id={id} AND latest_revision={old}""",ct)==1,"STALE");
        }
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{Provider},{data.ArchiveDigest},{snapshot},{DateTimeOffset.UtcNow})""",ct);await tx.CommitAsync(ct);return new(snapshot,false,changes.ToArray());
    }
    internal static async Task RequireNoOfficialAliasImport(PlatformDbContext db,Guid workspace,string provider,PracticeImportTask[] tasks,CancellationToken ct)
    {
        var claims=new Dictionary<string,string>(StringComparer.Ordinal);var prefix=Url+" | ID ";
        foreach(var task in tasks)
        {
            var refs=task.Memberships.Where(m=>m.BankId==BankId&&m.SourceRef is not null&&m.SourceRef.StartsWith(prefix,StringComparison.Ordinal)&&Id(m.SourceRef[prefix.Length..])).Select(m=>m.SourceRef!).ToList();
            if(task.SourceId.StartsWith("fipi:",StringComparison.Ordinal)&&Id(task.SourceId[5..]))refs.Add(Reference(task.SourceId[5..]));
            foreach(var r in refs.Distinct(StringComparer.Ordinal))Need(claims.TryAdd(r,task.SourceId),"AMBIGUOUS_SOURCE");
        }
        if(claims.Count==0)return;var refsArray=claims.Keys.ToArray();
        var rows=await db.Database.SqlQuery<Alias>($"""SELECT DISTINCT task_id::text AS "TaskId",source_ref AS "SourceRef" FROM platform."PracticeTaskBanks" WHERE workspace_id={workspace} AND bank_id={BankId} AND source_ref=ANY({refsArray})""").ToArrayAsync(ct);
        foreach(var row in rows)Need(row.TaskId==PracticeImport.StableId(workspace,provider,"task",claims[row.SourceRef]).ToString("D"),"AMBIGUOUS_SOURCE");
    }
}
