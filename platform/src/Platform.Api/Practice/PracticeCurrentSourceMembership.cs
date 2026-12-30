using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Globalization;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Current bank membership reviewed from the actual source card. This is
    // deliberately not an exact-historical-PDF provenance claim.
    private const string CurrentSourceType="reviewed-current-source-membership-v1";
    private const string CurrentSourceReceiptProvider="tas-bank-current-source-corpus-v1";
    private const string CurrentSourceRoute="https://bank-zadach.ru/tasks/959b487a-435a-485c-b978-d2a31841f43f";
    private const string CurrentSourceOldIdPrefix="pdf:45dd39d4b961c7456a83d1a82eaa829f5104880b964290b014ad712a973ef008:";
    private const string CurrentSourceCaptureSha="2d8db78d1ce4af480c07d7581a45bf382f3d4bc3439277f9dd174effecd3a50c";
    private const string CurrentSourceWitnessSha="f3a5e4473a08ec0958cabc997427611d9e7b148db7f5952e9676666eaf48225f";
    private const string CurrentSourceObservationSha="0ec0c4e305b4fd322cf7fc570d4e1dcd2ba608e4aa98f659377aaee72de16bc0";
    private const string CurrentSourcePrompt="Найдите значение выражения";
    internal sealed record CurrentSourceProof(string WitnessFile,string WitnessSha256,string ObservationFile,string ObservationSha256,string StatementExactDigest,string ReadingDigest,[property:JsonRequired] bool HistoricalImportOriginVerified,[property:JsonRequired] bool PrivateContentReviewed,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] CurrentTextDescriptorProof? TextDescriptor=null,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] CurrentBulkDescriptorProof? BulkDescriptor=null,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] CurrentSlugDescriptorProof? SlugDescriptor=null);
    private sealed record CurrentSourceCard(string Uuid,string Href,string Key);
    private sealed record CurrentSourceWitness(Guid TaskId,string Provider,string SourceId,string SourceUrl,int Revision,string ContentDigest,JsonElement Statement);
    private static bool IsCurrentSource(Evidence e)=>e.Type==CurrentSourceType;
    private static bool IsMetadataSourceOnly(Evidence e)=>IsAttribution(e)||IsCurrentSource(e)||IsOriginalOccurrence(e);
    internal static bool CurrentSourceIdentity(Evidence e,Entry row)
        =>IsCurrentBulkSource(e)?CurrentBulkIdentity(e,row):IsCurrentSlugSource(e)?CurrentSlugIdentity(e,row):IsCurrentTextSource(e)?CurrentTextIdentity(e,row):IsCurrentSource(e)&&e.TaskId==row.TaskId&&e.Provider==row.Provider&&e.SourceId==row.SourceId&&e.ExpectedRevision==row.ExpectedRevision&&e.ExpectedDigest==row.ExpectedDigest&&e.CurrentSource is {} p&&p.TextDescriptor is null&&p.BulkDescriptor is null&&p.SlugDescriptor is null&&e.Attribution is null&&e.DirectPdfV3 is null&&e.DirectPdf is null&&e.Filtered is null&&e.Homogeneous is null&&
          e.BankId=="bank-zadach-bank-oge"&&e.RawLabel=="Банк ОГЭ"&&e.MatchKind=="exact-reviewed-current-statement"&&
          e.ReviewStatus=="current-source-membership-only-reviewed"&&e.Reviewer=="TAS source observation agent"&&e.IndependentReviewer=="TAS independent structural reviewer"&&e.EvidencePageUrl==CurrentSourceRoute&&DirectV3SlugIdentity(e,row)&&
          row.SourceId.StartsWith(CurrentSourceOldIdPrefix,StringComparison.Ordinal)&&int.TryParse(row.SourceId[CurrentSourceOldIdPrefix.Length..],out var n)&&n is >=1 and <=19&&row.SourceId==CurrentSourceOldIdPrefix+n.ToString(CultureInfo.InvariantCulture)&&
          e.Year is null&&e.SourceDate is null&&p.WitnessSha256==CurrentSourceWitnessSha&&p.ObservationSha256==CurrentSourceObservationSha&&e.CaptureSha256==CurrentSourceCaptureSha&&e.CaptureFile=="captures/"+CurrentSourceCaptureSha+".json"&&p.WitnessFile=="captures/"+CurrentSourceWitnessSha+".json"&&p.ObservationFile=="captures/"+CurrentSourceObservationSha+".json"&&
          ValidHash(p.StatementExactDigest)&&ValidHash(p.ReadingDigest)&&!p.HistoricalImportOriginVerified&&!p.PrivateContentReviewed&&
          e.Checks is {Count:6}&&new[]{"identity","statement","figures","bankBadge","sourceCorpus","currentScope"}.All(k=>e.Checks.TryGetValue(k,out var v)&&v);
    internal static string? NativeCurrentSourceKey(JsonElement b,bool duplicateScan=false)
    {
        if(b.ValueKind!=JsonValueKind.Array||b.GetArrayLength() is not (2 or 3)||!UniqueKeys(b))return null;
        if(!ExactHomogeneousFields(b[0],["type","text"])||b[0].GetProperty("type").ValueKind!=JsonValueKind.String||b[0].GetProperty("text").ValueKind!=JsonValueKind.String||b[0].GetProperty("type").GetString()!="text"||(b[0].GetProperty("text").GetString()!=CurrentSourcePrompt&&(!duplicateScan||b[0].GetProperty("text").GetString()!=CurrentSourcePrompt+".")))return null;
        if(!ExactHomogeneousFields(b[1],["type","latex","display"])||b[1].GetProperty("type").ValueKind!=JsonValueKind.String||b[1].GetProperty("type").GetString()!="math"||(b[1].GetProperty("display").ValueKind!=JsonValueKind.True&&(!duplicateScan||b[1].GetProperty("display").ValueKind!=JsonValueKind.False))||b[1].GetProperty("latex").ValueKind!=JsonValueKind.String)return null;
        var math=PracticeCurrentSourceMathV1.Key(b[1].GetProperty("latex").GetString()!);if(math is null)return null;
        var tail="";
        if(b.GetArrayLength()==3){if(!ExactHomogeneousFields(b[2],["type","text"])||b[2].GetProperty("type").ValueKind!=JsonValueKind.String||b[2].GetProperty("type").GetString()!="text"||b[2].GetProperty("text").ValueKind!=JsonValueKind.String)return null;tail=b[2].GetProperty("text").GetString()!;if(!Regex.IsMatch(tail,@"\Aпри [abxy] = [1-9][0-9]*(?: и [abxy] = [1-9][0-9]*)?\.\z"))return null;}
        return math+"|"+tail;
    }
    internal static string? RawCurrentSourceKey(string text)
    {
        if(!text.StartsWith(CurrentSourcePrompt+" $",StringComparison.Ordinal)||!ValidText(text,4096))return null;
        var from=CurrentSourcePrompt.Length+2;var end=text.IndexOf('$',from);if(end<from)return null;
        var math=PracticeCurrentSourceMathV1.Key(text[from..end]);if(math is null)return null;var tail=text[(end+1)..];
        if(tail.Length==0)return math+"|";
        if(!Regex.IsMatch(tail,@"\A при \$[abxy]=[1-9][0-9]*\$(?: и \$[abxy]=[1-9][0-9]*\$)?\.\z"))return null;
        tail=Regex.Replace(tail[1..],@"\$([abxy])=([1-9][0-9]*)\$","$1 = $2");return math+"|"+tail;
    }
    private static async Task ValidateCurrentSourceAsync(string root,Entry row,Evidence e,byte[] raw,CancellationToken ct)
    {
        var p=e.CurrentSource!;Need(CurrentSourceIdentity(e,row),"CURRENT_SOURCE_IDENTITY");
        var witnessBytes=await Bytes(SafeFile(root,p.WitnessFile),64*1024,ct);var observation=await Bytes(SafeFile(root,p.ObservationFile),64*1024,ct);
        Need(raw.Length==6385&&Hash(raw)==CurrentSourceCaptureSha&&witnessBytes.Length==9809&&Hash(witnessBytes)==CurrentSourceWitnessSha&&observation.Length==1333&&Hash(observation)==CurrentSourceObservationSha,"CURRENT_SOURCE_REVIEWED_CORPUS");
        using var rd=JsonDocument.Parse(raw);using var wd=JsonDocument.Parse(witnessBytes);using var od=JsonDocument.Parse(observation);
        Need(UniqueKeys(rd.RootElement)&&UniqueKeys(wd.RootElement)&&UniqueKeys(od.RootElement)&&rd.RootElement.ValueKind==JsonValueKind.Array&&rd.RootElement.GetArrayLength()==19&&wd.RootElement.ValueKind==JsonValueKind.Array&&wd.RootElement.GetArrayLength()==19,"CURRENT_SOURCE_CORPUS");
        var cards=new Dictionary<string,CurrentSourceCard>(StringComparer.Ordinal);var hrefs=new HashSet<string>(StringComparer.Ordinal);var sourceKeys=new HashSet<string>(StringComparer.Ordinal);int ordinal=0;
        foreach(var c in rd.RootElement.EnumerateArray())
        {
            ct.ThrowIfCancellationRequested();Need(ExactHomogeneousFields(c,["n","uuid","href","badges","condition","images"])&&c.GetProperty("n").GetInt32()==++ordinal&&c.GetProperty("images").GetInt32()==0,"CURRENT_SOURCE_CAPTURE");
            var uuid=c.GetProperty("uuid").GetString()!;var href=c.GetProperty("href").GetString()!;var condition=c.GetProperty("condition").GetString()!;var badge=c.GetProperty("badges");
            Need(Guid.TryParseExact(uuid,"D",out var id)&&id!=Guid.Empty&&uuid==id.ToString("D")&&OgeNativeSlug(href)&&hrefs.Add(href)&&badge.ValueKind==JsonValueKind.Array&&badge.GetArrayLength()==1&&badge[0].GetString()=="Банк ОГЭ","CURRENT_SOURCE_CAPTURE");
            var key=RawCurrentSourceKey(condition);Need(key is not null&&sourceKeys.Add(key)&&cards.TryAdd(uuid,new(uuid,href,key)),"CURRENT_SOURCE_DUPLICATE");
        }
        var currentKeys=new HashSet<string>(StringComparer.Ordinal);var taskIds=new HashSet<Guid>();var oldIds=new HashSet<string>(StringComparer.Ordinal);CurrentSourceWitness? selected=null;string? selectedKey=null;
        foreach(var value in wd.RootElement.EnumerateArray())
        {
            Need(ExactHomogeneousFields(value,["taskId","provider","sourceId","sourceUrl","revision","contentDigest","statement"]),"CURRENT_SOURCE_WITNESS");
            var x=JsonSerializer.Deserialize<CurrentSourceWitness>(value,Json);Need(x is not null&&x.TaskId!=Guid.Empty&&taskIds.Add(x.TaskId)&&x.Provider=="bank-zadach-pdf"&&x.SourceUrl==CurrentSourceRoute&&x.SourceId.StartsWith(CurrentSourceOldIdPrefix,StringComparison.Ordinal)&&oldIds.Add(x.SourceId)&&x.Revision>0&&ValidHash(x.ContentDigest),"CURRENT_SOURCE_WITNESS");
            var key=NativeCurrentSourceKey(x.Statement);Need(key is not null&&currentKeys.Add(key),"CURRENT_SOURCE_DUPLICATE");
            if(x.TaskId==row.TaskId){selected=x;selectedKey=key;}
        }
        Need(currentKeys.SetEquals(sourceKeys)&&selected is not null&&selected.Provider==row.Provider&&selected.SourceId==row.SourceId&&selected.Revision==row.ExpectedRevision&&selected.ContentDigest==row.ExpectedDigest&&cards.TryGetValue(e.ObservedSourceId!,out var card)&&card.Href==e.SourceRef&&card.Key==selectedKey,"CURRENT_SOURCE_ASSOCIATION");
        var fp=PracticeAliasFingerprintV1.Statement(selected.Statement);Need(fp.StatementExactDigest==p.StatementExactDigest&&fp.ReadingCandidateDigest==p.ReadingDigest,"CURRENT_SOURCE_WITNESS");
    }
    private static async Task RequireCurrentSourceMembershipAsync(PlatformDbContext db,Guid w,Guid id,int rev,Evidence evidence,CancellationToken ct)
    {
        var p=evidence.CurrentSource!;var href=evidence.SourceRef;var observed=evidence.ObservedSourceId;
        // Exact current statement fingerprint, never expose private fields.
        var content=await db.Database.SqlQuery<string>($"""
            SELECT r.statement::text AS "Value" FROM platform."PracticeTaskRevisions" r
             JOIN platform."PracticeTaskAnswers" a USING(workspace_id,task_id,revision)
             WHERE r.workspace_id={w} AND r.task_id={id} AND r.revision={rev}
              AND r.source_url={CurrentSourceRoute} AND r.exam={"ОГЭ"} AND r.subject={PracticeMathBlueprint.Subject} AND r.number={8} AND r.topic={"Вычисления"} AND r.subtopic={"Вычисление значений иррациональных выражений"}
              AND r.stimulus_id IS NULL AND r.stimulus_position IS NULL AND r.family_id IS NULL
              AND r.answer_kind='exact' AND r.choices IS NULL AND r.answer_spec IS NULL AND a.answer->>'kind'='exact'
              AND jsonb_typeof(a.answer->'accepted')='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END)>0
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END) v WHERE jsonb_typeof(v)<>'string')
              AND NOT EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(a.answer)='object' THEN a.answer ELSE jsonb_build_object() END) k WHERE k NOT IN ('kind','accepted','choices','spec','acceptedTables'))
              AND NULLIF(a.answer->'choices','null'::jsonb) IS NULL AND NULLIF(a.answer->'spec','null'::jsonb) IS NULL
              AND NULLIF(a.answer->'acceptedTables','null'::jsonb) IS NULL
              AND jsonb_typeof(a.solutions)='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.solutions)='array' THEN a.solutions ELSE '[]'::jsonb END)>0
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.solutions)='array' THEN a.solutions ELSE '[]'::jsonb END) s WHERE jsonb_typeof(s)<>'object'
                OR jsonb_typeof(s->'blocks') IS DISTINCT FROM 'array' OR jsonb_array_length(CASE WHEN jsonb_typeof(s->'blocks')='array' THEN s->'blocks' ELSE '[]'::jsonb END)=0
                OR NULLIF(s->'title','null'::jsonb) IS NOT NULL AND jsonb_typeof(s->'title')<>'string'
                OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(s)='object' THEN s ELSE jsonb_build_object() END) k WHERE k NOT IN ('title','blocks'))
                OR EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s->'blocks')='array' THEN s->'blocks' ELSE '[]'::jsonb END) b WHERE
                   jsonb_typeof(b)<>'object' OR coalesce(b->>'type','') NOT IN ('text','math')
                   OR NULLIF(b->'assetId','null'::jsonb) IS NOT NULL OR NULLIF(b->'alt','null'::jsonb) IS NOT NULL
                   OR (b->>'type'='text' AND jsonb_typeof(b->'text') IS DISTINCT FROM 'string')
                   OR (b->>'type'='math' AND jsonb_typeof(b->'latex') IS DISTINCT FROM 'string')
                   OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(b)='object' THEN b ELSE jsonb_build_object() END) k WHERE k NOT IN ('type','text','latex','assetId','display','alt'))))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))
              AND (SELECT count(*) FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))=1
              AND EXISTS(SELECT FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision)
                 AND (x.exam,x.subject,x.number,x.topic,x.subtopic)=(r.exam,r.subject,r.number,r.topic,r.subtopic))
              AND (NOT EXISTS(SELECT FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" s
                 ON (t.workspace_id,t.id,t.latest_revision)=(s.workspace_id,s.task_id,s.revision)
                 WHERE t.workspace_id={w} AND t.id<>{id} AND s.statement=r.statement))
              AND NOT EXISTS(SELECT FROM platform."PracticeTasks" t WHERE t.workspace_id={w} AND t.id<>{id} AND (t.source_id={href} OR t.source_id={observed}))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskRevisions" s WHERE s.workspace_id={w} AND s.task_id<>{id} AND s.source_url={href})
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE b.workspace_id={w} AND b.task_id<>{id} AND b.source_ref={href})
            """).SingleOrDefaultAsync(ct);
        Need(content is not null,"CURRENT_SOURCE_CURRENT_SCOPE");
        using var doc=JsonDocument.Parse(content);var statement=doc.RootElement;
        var key=NativeCurrentSourceKey(statement);var fp=PracticeAliasFingerprintV1.Statement(statement);
        Need(key is not null&&fp.StatementExactDigest==p.StatementExactDigest&&fp.ReadingCandidateDigest==p.ReadingDigest,"CURRENT_SOURCE_CURRENT_STATEMENT");
    }

    private sealed record CurrentSourcePublicRow(Guid TaskId,string Statement);
    internal static async Task RequireCurrentSourceUniqueAsync(PlatformDbContext db,Guid w,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        var selected=evidence.Where(IsCurrentSource).ToArray();if(selected.Length==0)return;
        // Bounded one-query public scan, under the same catalogue lock as CAS.
        var rows=await db.Database.SqlQuery<CurrentSourcePublicRow>($"""
          SELECT t.id AS "TaskId", CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE 'null' END AS "Statement"
          FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
           ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
          WHERE t.workspace_id={w} AND r.statement->0->>'text' IN ({CurrentSourcePrompt},{CurrentSourcePrompt+"."})
          LIMIT 10001
          """).ToArrayAsync(ct);
        Need(rows.Length<=10000,"CURRENT_SOURCE_UNIQUE_SCOPE");
        var counts=new Dictionary<string,int>(StringComparer.Ordinal);var byId=new Dictionary<Guid,string>();
        foreach(var row in rows){ct.ThrowIfCancellationRequested();Need(row.Statement!="null","CURRENT_SOURCE_UNIQUE_SCOPE");using var doc=JsonDocument.Parse(row.Statement);var key=NativeCurrentSourceKey(doc.RootElement,true);if(key is null)continue;counts[key]=counts.GetValueOrDefault(key)+1;byId[row.TaskId]=key;}
        foreach(var item in selected)Need(byId.TryGetValue(item.TaskId,out var key)&&counts.GetValueOrDefault(key)==1,"CURRENT_SOURCE_AMBIGUOUS_CURRENT");
    }

}
