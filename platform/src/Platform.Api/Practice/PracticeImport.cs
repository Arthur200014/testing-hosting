using System.Security.Cryptography;
using System.Diagnostics.CodeAnalysis;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Offline conversion contract. JSON is validated before any object or DB write;
// all references are explicitly resolved and the input cannot choose a bucket.
internal sealed record PracticeImportSource(string Provider,string SnapshotId);
internal sealed record PracticeImportBlock(string Type,string? Text,string? Latex,string? AssetId,bool? Display,string? Alt);
internal sealed record PracticeImportAnswer(string Kind,string[]? Accepted,string[]? Choices,
    PracticeOrderedTableSpec? Spec=null,string[][][]? AcceptedTables=null);
internal sealed record PracticeImportSolution(string? Title,PracticeImportBlock[] Blocks);
internal sealed record PracticeImportBank(string BankId,string? Title,string? SourceRef,int? Year);
internal sealed record PracticeImportClassification(string Exam,string Subject,int Number,string Topic,string Subtopic);
internal sealed record PracticeImportPdfEvidence(string PdfSha256,int Ordinal,string ReviewStatus,string? Extractor=null,string? Verifier=null,string? RecordSha256=null,string? VerificationReportSha256=null, Dictionary<string,bool>? Checks=null,string? StaticCollectionId=null,string? StaticSourceKey=null);
internal sealed record PracticeImportTask(string SourceId,string? SourceUrl,string Exam,string Subject,int Number,string Topic,string Subtopic,
    string? FamilyId,string? Difficulty,PracticeImportBank[] Memberships,PracticeImportBlock[] Statement,
    PracticeImportAnswer Answer,PracticeImportSolution[] Solutions,PracticeImportClassification[]? Classifications,
    string? StimulusId,int? Position,PracticeImportPdfEvidence? PdfEvidence=null,PracticeImportAuthorPdfEvidence? AuthorPdfEvidence=null,PracticeImportAuthorCorpusEvidence? AuthorCorpusEvidence=null,PracticeImportUserPdfEvidence? UserPdfEvidence=null);
internal sealed record PracticeImportAsset(string Id,string Sha256,string MediaType,string File,int Bytes);
internal sealed record PracticeImportTaskRef(string Provider,string SourceId);
internal sealed record PracticeImportVariant(string SourceId,string Title,string Exam,string Subject,string[]? TaskSourceIds,
    string? BankId,int? Year,string? Difficulty,int? Minutes,string? SourceUrl,string? CollectionId,string? CollectionTitle,
    PracticeImportTaskRef[]? TaskRefs=null,PracticeImportTaskRef? SkillRef=null);
internal sealed record PracticeImportVariantPin(Guid Id,int Revision,string Exam,string Subject);
internal sealed record PracticeImportSkill(string SourceId,string Title,string Exam,string Subject,string Category,string[] TaskSourceIds,
    PracticeImportBlock[] Theory,string? TrainerRef,string? SourceUrl);
internal sealed record PracticeImportManifest(int SchemaVersion,PracticeImportSource Source,PracticeImportTask[] Tasks,
    PracticeImportAsset[] Assets,PracticeImportVariant[] Variants,PracticeImportSkill[] Skills,JsonElement? Quarantine,JsonElement? Counts,bool? InsertOnly=null,PracticeImportAuthorVectorPage[]? AuthorVectorPages=null,PracticeImportUserPdfSource? UserPdfSource=null,PracticeOfficialPublicAlias[]? OfficialDocumentAliases=null);
internal sealed record PracticeImportResult(int Tasks,int Variants,int Skills,int Assets,long AssetBytes,int Quarantined,int Manual,
    int WithoutSolutions,bool AlreadyCommitted=false,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] int? OfficialOccurrences=null,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] int? OfficialAliases=null,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] int? OfficialProvenanceOnly=null);
internal sealed record PracticeImportAssetBudgetCounts(long ExistingBytes,long NewUniqueBytes);
internal sealed record PracticeImportAssetBudget(long ExistingBytes,long NewUniqueBytes,long ProjectedBytes,long RemainingBytes,bool Fits);
internal sealed record PracticeImportLoaded(PracticeImportManifest Manifest,string Directory,string Digest,PracticeImportResult Summary,byte[]? RawManifestBytes=null);
internal sealed record PracticeImportRevision(Guid Id,int Revision,string Digest);
internal sealed record PracticeImportedMetadata(Guid Id,string Digest);

internal sealed class PracticeImportRejected(string code):Exception(code);

internal static class PracticeImport
{
    internal const string PlanCommand="--practice-import-plan";
    internal const string ApplyCommand="--practice-import-apply";
    private const int MaxManifestBytes=64*1024*1024;
    // Recovery receipts are system-owned; ordinary import must never create or reuse them.
    private static void RequireOrdinaryProvider(string provider)=>Need(!provider.StartsWith("tas-bank-metadata-",StringComparison.OrdinalIgnoreCase),"PRACTICE_IMPORT_RESERVED_PROVIDER");
    private const int MaxTasks=10000;
    private const int MaxAssets=10000;
    private const int MaxVariants=5000;
    private const int MaxSkills=5000;
    private static readonly JsonSerializerOptions Strict=new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow,
        PropertyNameCaseInsensitive=false,
        AllowDuplicateProperties=false,
        NumberHandling=JsonNumberHandling.Strict,
        MaxDepth=20,
        DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull
    };
    private static bool Text(string? text,int max,bool empty=false,bool controls=false)=>text is not null&&text.Length<=max&&
        (empty||!string.IsNullOrWhiteSpace(text))&&(controls?!text.Any(c=>char.IsControl(c)&&c is not ('\n' or '\r' or '\t')):!text.Any(char.IsControl));
    private static bool Optional(string? text,int max)=>text is null||Text(text,max,true);
    // Explicit provider-qualified references follow the offline export identifier grammar.
    private static bool QualifiedId(string? value,int max)=>value is not null&&value.Length<=max&&
        Regex.IsMatch(value,@"\A[A-Za-z0-9][A-Za-z0-9._:/-]*\z",RegexOptions.CultureInvariant)&&!value.Contains("..",StringComparison.Ordinal);
    private static bool VariantReferences(PracticeImportVariant v)
    {
        if(v.TaskRefs is null)
            return v.TaskSourceIds is {Length:>=1 and <=500}&&v.TaskSourceIds.All(s=>Text(s,300))&&
                v.TaskSourceIds.Distinct(StringComparer.Ordinal).Count()==v.TaskSourceIds.Length;
        return v.TaskSourceIds is null&&v.TaskRefs is {Length:>=1 and <=500}&&
            v.TaskRefs.All(r=>r is not null&&QualifiedId(r.Provider,100)&&QualifiedId(r.SourceId,256))&&
            v.TaskRefs.Select(r=>(r.Provider,r.SourceId)).Distinct().Count()==v.TaskRefs.Length;
    }
    internal const string SkillPracticePrefix="tas-skill-practice:";
    internal static string SkillPracticeSourceId(string provider,string sourceId)=>
        SkillPracticePrefix+PracticeEndpoints.Digest(provider+"\n"+sourceId);
    private static bool ValidSkillPractice(string provider,PracticeImportVariant v)
    {
        bool reserved=(v.SourceId.StartsWith(SkillPracticePrefix,StringComparison.Ordinal)||
            v.CollectionId?.StartsWith(SkillPracticePrefix,StringComparison.Ordinal)==true);
        if(!reserved)return v.SkillRef is null;
        return provider=="tas-original"&&v.SkillRef is {} skill&&QualifiedId(skill.Provider,100)&&
            QualifiedId(skill.SourceId,256)&&v.SourceId==SkillPracticeSourceId(skill.Provider,skill.SourceId)&&
            v.CollectionId==v.SourceId&&v.TaskRefs is {Length:>=1 and <=10}&&v.TaskSourceIds is null&&
            v.SourceUrl is null&&v.BankId is null&&v.Year is null&&v.Difficulty is null&&v.Minutes is null&&
            v.CollectionTitle=="Практика TAS по навыку";
    }
    private static void Need([DoesNotReturnIf(false)] bool condition,string code){if(!condition)throw new PracticeImportRejected(code);}
    private static string Encode<T>(T value)=>JsonSerializer.Serialize(value,Strict);
    internal static Guid StableId(Guid workspace,string provider,string kind,string sourceId)
    {
        // Length-delimited JSON avoids ambiguous concatenation and type collision.
        var hash=PracticeEndpoints.Digest(Encode(new[]{workspace.ToString("D"),provider,kind,sourceId}));
        return Guid.ParseExact(hash[..32],"N");
    }
    private static string FilePath(string root,string relative)
    {
        Need(Text(relative,500)&&!Path.IsPathRooted(relative)&&!relative.Contains('\\')&&
             relative.Split('/').All(part=>part is not ("" or "." or "..")),"PRACTICE_IMPORT_INVALID_ASSET_PATH");
        var path=root;
        foreach(var part in relative.Split('/'))
        {
            path=Path.Combine(path,part);
            // Do not follow a symlink out of the selected export directory.
            var info=File.Exists(path)?(FileSystemInfo)new FileInfo(path):new DirectoryInfo(path);
            Need(info.LinkTarget is null,"PRACTICE_IMPORT_INVALID_ASSET_PATH");
        }
        Need(Path.GetFullPath(path).StartsWith(Path.TrimEndingDirectorySeparator(root)+Path.DirectorySeparatorChar,StringComparison.Ordinal)&&
            File.Exists(path),"PRACTICE_IMPORT_MISSING_ASSET");
        return path;
    }
    internal static bool Blocks(PracticeImportBlock[]? blocks,HashSet<string> referenced,bool allowEmpty=false)
    {
        if(blocks is null||blocks.Length>1024||!allowEmpty&&blocks.Length==0)return false;
        foreach(var b in blocks)
        {
            if(b is null)return false;
            if(b.Type=="text")
            {
                if(!Text(b.Text,65536,true,true)||b.Latex is not null||b.AssetId is not null||(b.Display is not null||b.Alt is not null))return false;
            }
            else if(b.Type=="math")
            {
                if(!Text(b.Latex,8192,false,true)||b.Text is not null||(b.AssetId is not null||b.Alt is not null))return false;
                string[] unsafeCommands=["\\href","\\url","\\includegraphics","\\html","\\style","\\class","\\def","\\gdef","\\newcommand"];
                if(unsafeCommands.Any(c=>b.Latex!.Contains(c,StringComparison.OrdinalIgnoreCase)))return false;
            }
            else if(b.Type is "image" or "attachment")
            {
                if(!PracticeAssetRef.ValidDigest(b.AssetId)||b.Latex is not null||b.Display is not null||
                    b.Text is not null||(b.Type=="attachment"?!PracticeAssetRef.ValidAttachmentName(b.Alt):!Optional(b.Alt,1024)))return false;
                referenced.Add(b.AssetId!);
            }
            else return false;
        }
        return true;
    }
    private static bool Classification(PracticeImportClassification? c)=>c is not null&&Text(c.Exam,128)&&
        Text(c.Subject,200)&&c.Number is >=1 and <=1000&&Text(c.Topic,300)&&Text(c.Subtopic,300,true);
    private static bool Answer(PracticeImportAnswer? answer)
    {
        if(answer is null)return false;
        if(answer.Kind==PracticeOrderedTable.Kind)return answer.Accepted is null&&answer.Choices is null&&
            PracticeOrderedTable.ValidAccepted(answer.Spec,answer.AcceptedTables);
        if(answer.Spec is not null||answer.AcceptedTables is not null)return false;
        if(answer.Kind=="manual")return answer.Accepted is null or {Length:0}&&answer.Choices is null or {Length:0};
        if(answer.Kind is not ("exact" or "choice")||answer.Accepted is not{Length:>=1 and <=100}||
            answer.Accepted.Any(s=>!Text(s,1000))||answer.Accepted.Distinct(StringComparer.Ordinal).Count()!=answer.Accepted.Length)return false;
        return answer.Kind=="choice" ? answer.Choices is{Length:>=2 and <=100} &&
            answer.Choices.All(s=>Text(s,1000))&&answer.Choices.Distinct(StringComparer.Ordinal).Count()==answer.Choices.Length&&
            answer.Accepted.All(s=>answer.Choices.Contains(s,StringComparer.Ordinal)):answer.Choices is null or {Length:0};
    }
    private static bool SourceUrl(string? url)=>url is null || Text(url,2000)&&Uri.TryCreate(url,UriKind.Absolute,out var uri)&&
        uri.Scheme=="https"&&uri.UserInfo.Length==0;
    private static HashSet<string> References(PracticeImportTask t)
    {
        var refs=new HashSet<string>(StringComparer.Ordinal);
        Need(Blocks(t.Statement,refs),"PRACTICE_IMPORT_INVALID_BLOCK");
        foreach(var sol in t.Solutions)
            Need(sol is not null&&Optional(sol.Title,256)&&Blocks(sol.Blocks,refs),"PRACTICE_IMPORT_INVALID_SOLUTION");
        return refs;
    }
    private static HashSet<string> References(PracticeImportSkill s)
    {
        var refs=new HashSet<string>(StringComparer.Ordinal);
        Need(Blocks(s.Theory,refs,allowEmpty:true),"PRACTICE_IMPORT_INVALID_SKILL_BLOCK");
        return refs;
    }
    private static bool ValidStaticPdfEvidence(PracticeImportPdfEvidence? ev)=>
        ev is not null&&ev.ReviewStatus=="machine-verified"&&
        ((ev.StaticCollectionId=="bank-zadach-static-100-parameters"&&ev.StaticSourceKey is not null&&
          Regex.IsMatch(ev.StaticSourceKey,@"\Aparam(?:00[1-9]|01[0-9]|020)\z",RegexOptions.CultureInvariant))||
         (ev.StaticCollectionId=="bank-zadach-static-trigonometry-intensive"&&ev.StaticSourceKey is not null&&
          Regex.IsMatch(ev.StaticSourceKey,@"\Atrig00[1-6]\z",RegexOptions.CultureInvariant)));
    private static bool ValidPdfProvenance(PracticeImportTask task,string provider)
    {
        var ev=task.PdfEvidence;
        var isPdf=task.SourceId.StartsWith("pdf:",StringComparison.Ordinal);
        // Match the literal authorized variant locator, not a URI-normalized alias.
        // Thus ports, encoded paths, query/fragment/userinfo and alternate hosts fail closed.
        var variantPdf=task.SourceUrl is not null&&Regex.IsMatch(task.SourceUrl,
            @"\Ahttps://bank-zadach\.ru/variant/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/pdf/solutions\z",RegexOptions.CultureInvariant);
        if(variantPdf&&(!isPdf||ev?.ReviewStatus!="machine-verified"))return false;
        var staticPdf=task.SourceUrl=="https://bank-zadach.ru/variants";
        if(staticPdf&&(!isPdf||provider!="bank-zadach-pdf"||!ValidStaticPdfEvidence(ev)))return false;
        if(!staticPdf&&(ev?.StaticCollectionId is not null||ev?.StaticSourceKey is not null))return false;
        if(isPdf)
        {
            var m=Regex.Match(task.SourceId,@"^pdf:([0-9a-f]{64}):([1-9][0-9]{0,8})$",RegexOptions.CultureInvariant);
            if(!m.Success||ev is null||ev.PdfSha256!=m.Groups[1].Value||!int.TryParse(m.Groups[2].Value,out var ordinal)||ordinal!=ev.Ordinal||!Uri.TryCreate(task.SourceUrl,UriKind.Absolute,out var url)||url.Scheme!="https"||(!url.AbsolutePath.StartsWith("/tasks/",StringComparison.Ordinal)&&!variantPdf&&!staticPdf)||url.Query.Length!=0||url.Fragment.Length!=0)return false;
        }
        if(ev is null)return true;
        if(!PracticeAssetRef.ValidDigest(ev.PdfSha256)||ev.Ordinal is <1 or >999999999)return false;
        if(ev.ReviewStatus=="human-reviewed")return isPdf&&ev.Extractor is null&&ev.Verifier is null&&ev.RecordSha256 is null&&ev.VerificationReportSha256 is null&&ev.Checks is null;
        if(ev.ReviewStatus!="machine-verified")return false;
        string[] checks=["statement","solution","answer","math","figures","readingOrder"];
        return Text(ev.Extractor,100)&&Text(ev.Verifier,100)&&ev.Extractor!=ev.Verifier&&PracticeAssetRef.ValidDigest(ev.RecordSha256)&&PracticeAssetRef.ValidDigest(ev.VerificationReportSha256)&&new[]{ev.PdfSha256,ev.RecordSha256,ev.VerificationReportSha256}.Distinct(StringComparer.Ordinal).Count()==3&&ev.Checks is not null&&ev.Checks.Count==checks.Length&&checks.All(k=>ev.Checks.TryGetValue(k,out var ok)&&ok);
    }
    internal static async Task<PracticeImportLoaded> LoadAsync(string path,CancellationToken ct)
    {
        var manifestPath=Path.GetFullPath(path);
        var directory=Path.GetDirectoryName(manifestPath)!;
        var info=new FileInfo(manifestPath);
        Need(info.Exists&&info.LinkTarget is null&&info.Length is >0 and <=MaxManifestBytes,"PRACTICE_IMPORT_INVALID_MANIFEST_FILE");
        var bytes=await File.ReadAllBytesAsync(manifestPath,ct);
        Need(bytes.Length<=MaxManifestBytes,"PRACTICE_IMPORT_INVALID_MANIFEST_FILE");
        PracticeImportManifest? m;
        try{m=JsonSerializer.Deserialize<PracticeImportManifest>(bytes,Strict);}
        catch(JsonException){throw new PracticeImportRejected("PRACTICE_IMPORT_INVALID_JSON");}
        Need(m is not null&&m.SchemaVersion==1&&m.Source is not null&&Text(m.Source.Provider,100)&&Text(m.Source.SnapshotId,300)&&
            m.Tasks is {Length:<=MaxTasks}&&m.Assets is {Length:<=MaxAssets}&&m.Variants is {Length:<=MaxVariants}&&
            m.Skills is {Length:<=MaxSkills},"PRACTICE_IMPORT_INVALID_MANIFEST");
        var manifest=m!;
        RequireOrdinaryProvider(manifest.Source.Provider);
        Need(manifest.InsertOnly!=true||manifest.Tasks.Length>0&&manifest.Variants.Length==0&&manifest.Skills.Length==0,
            "PRACTICE_IMPORT_INSERT_ONLY_SHAPE");
        var sourceIds=new HashSet<string>(StringComparer.Ordinal);
        var groupPositions=new HashSet<(string,string,string,int)>();
        var refs=new HashSet<string>(StringComparer.Ordinal);
        var banks=new Dictionary<string,string?>(StringComparer.Ordinal);
        foreach(var task in manifest.Tasks)
        {
            Need(task is not null&&Text(task.SourceId,300)&&sourceIds.Add(task.SourceId)&&SourceUrl(task.SourceUrl)&&ValidPdfProvenance(task,manifest.Source.Provider)&&
                Classification(new(task.Exam,task.Subject,task.Number,task.Topic,task.Subtopic))&&Optional(task.FamilyId,300)&&
                Optional(task.Difficulty,100)&&Optional(task.StimulusId,300)&&
                (task.StimulusId is null&&task.Position is null||Text(task.StimulusId,300)&&task.Position is >=1 and <=1000&&
                    groupPositions.Add((task.Exam,task.Subject,task.StimulusId!,task.Position.Value)))&&
                task.Classifications is null or {Length:<=100}&&
                (task.Classifications is null||task.Classifications.All(Classification)&&task.Classifications.Distinct().Count()==task.Classifications.Length)&&
                task.Memberships is {Length:>=1 and <=1000}&&task.Solutions is {Length:<=100}&&Answer(task.Answer),
                "PRACTICE_IMPORT_INVALID_TASK");
            foreach(var b in task.Memberships)
            {
                Need(b is not null&&Text(b.BankId,120)&&Optional(b.Title,256)&&Optional(b.SourceRef,2048)&&
                    b.Year is null or >=1900 and <=2200,"PRACTICE_IMPORT_INVALID_MEMBERSHIP");
                if(b.BankId=="bank-not-verified")
                    Need(task.Memberships.Length==1&&b.Title=="Банк не установлен (PDF)"&&task.SourceUrl is not null&&b.SourceRef==task.SourceUrl&&b.Year is null,"PRACTICE_IMPORT_INVALID_UNKNOWN_BANK");
                if(banks.TryGetValue(b.BankId,out var previous)&&!string.IsNullOrWhiteSpace(previous)&&!string.IsNullOrWhiteSpace(b.Title))
                    Need(previous==b.Title,"PRACTICE_IMPORT_BANK_CONFLICT");
                if(!banks.ContainsKey(b.BankId)||!string.IsNullOrWhiteSpace(b.Title))banks[b.BankId]=b.Title;
            }
            Need(task.Memberships.Select(b=>(b.BankId,b.SourceRef??"",b.Year)).Distinct().Count()==task.Memberships.Length,
                "PRACTICE_IMPORT_DUPLICATE_MEMBERSHIP");
            refs.UnionWith(References(task));
        }
        if(manifest.OfficialDocumentAliases is { } aliases){Need(manifest.Source.Provider==PracticeOfficialPublicProof.Provider&&aliases.Length<=2000,"PRACTICE_IMPORT_OFFICIAL_ALIAS");foreach(var alias in aliases){Need(alias?.Source is not null&&sourceIds.Add(alias.Source.SourceId)&&Answer(alias.Source.Answer)&&alias.Source.Solutions is {Length:<=100},"PRACTICE_IMPORT_OFFICIAL_ALIAS");refs.UnionWith(References(alias.Source));}}
        sourceIds.Clear();
        foreach(var v in manifest.Variants)
            Need(v is not null&&Text(v.SourceId,300)&&sourceIds.Add(v.SourceId)&&Text(v.Title,256)&&Text(v.Exam,128)&&SourceUrl(v.SourceUrl)&&Optional(v.CollectionId,300)&&Optional(v.CollectionTitle,256)&&
                Text(v.Subject,200)&&Optional(v.BankId,120)&&Optional(v.Difficulty,100)&&v.Year is null or >=1900 and <=2200&&
                v.Minutes is null or >=1 and <=1440&&VariantReferences(v)&&ValidSkillPractice(manifest.Source.Provider,v),"PRACTICE_IMPORT_INVALID_VARIANT");
        sourceIds.Clear();
        foreach(var skill in manifest.Skills)
        {
            Need(skill is not null&&Text(skill.SourceId,300)&&sourceIds.Add(skill.SourceId)&&Text(skill.Title,256)&&SourceUrl(skill.SourceUrl)&&
                Text(skill.Exam,128)&&Text(skill.Subject,200)&&Text(skill.Category,200)&&Optional(skill.TrainerRef,1024)&&
                skill.TaskSourceIds is {Length:<=500}&&skill.TaskSourceIds.All(s=>Text(s,300))&&skill.TaskSourceIds.Distinct().Count()==skill.TaskSourceIds.Length,
                "PRACTICE_IMPORT_INVALID_SKILL");
            refs.UnionWith(References(skill));
        }
        var mediaIds=new HashSet<string>(StringComparer.Ordinal);long mediaBytes=0;
        var mediaTypes=new Dictionary<string,string>(StringComparer.Ordinal);
        foreach(var asset in manifest.Assets)
        {
            Need(asset is not null&&PracticeAssetRef.ValidDigest(asset.Id)&&mediaIds.Add(asset.Id)&&asset.Id==asset.Sha256&&
                PracticeAssetRef.ValidTypeSize(asset.MediaType,asset.Bytes)&&
                (!PracticeAssetRef.IsAttachment(asset.MediaType)||asset.File=="assets/"+asset.Id+PracticeAssetRef.Extension(asset.MediaType)),
                "PRACTICE_IMPORT_INVALID_ASSET");
            var assetFile=FilePath(directory,asset.File);
            Need(new FileInfo(assetFile).Length==asset.Bytes,"PRACTICE_IMPORT_ASSET_SIZE");
            var contents=await File.ReadAllBytesAsync(assetFile,ct);
            Need(new PracticeAssetRef(new Guid("00000000-0000-0000-0000-000000000001"),asset.Id,asset.Sha256,asset.MediaType,asset.Bytes).Matches(contents),
                "PRACTICE_IMPORT_ASSET_DIGEST");
            mediaTypes.Add(asset.Id,asset.MediaType);
            mediaBytes+=asset.Bytes;
        }
        Need(refs.SetEquals(mediaIds),"PRACTICE_IMPORT_ASSET_REFERENCE_MISMATCH");
        var contentBlocks=manifest.Tasks.SelectMany(t=>t.Statement.Concat(t.Solutions.SelectMany(s=>s.Blocks)))
            .Concat(manifest.Skills.SelectMany(s=>s.Theory)).Concat((manifest.OfficialDocumentAliases??[]).SelectMany(a=>a.Source.Statement.Concat(a.Source.Solutions.SelectMany(s=>s.Blocks))));
        foreach(var block in contentBlocks.Where(b=>b.Type is "image" or "attachment"))
            Need((block.Type=="attachment")==PracticeAssetRef.IsAttachment(mediaTypes[block.AssetId!])&&
                (block.Type!="attachment"||block.Alt!.EndsWith(PracticeAssetRef.Extension(mediaTypes[block.AssetId!])!,StringComparison.Ordinal)),
                "PRACTICE_IMPORT_ASSET_TYPE_MISMATCH");
        var quarantine=manifest.Quarantine is{ValueKind:JsonValueKind.Array} q?q.GetArrayLength():0;
        Need(manifest.InsertOnly!=true||quarantine==0&&
            (manifest.Quarantine is null or {ValueKind:JsonValueKind.Null or JsonValueKind.Array}),
            "PRACTICE_IMPORT_INSERT_ONLY_QUARANTINE");
        PracticeAuthorPdfProvenance.Validate(manifest,Convert.ToHexStringLower(SHA256.HashData(bytes)));
        PracticeUserPdfProof.Validate(manifest);
        var digest=Convert.ToHexStringLower(SHA256.HashData(bytes));if(manifest.Source.Provider==PracticeOfficialPublicProof.Provider)PracticeOfficialPublicProof.RequireApproved(new(manifest,directory,digest,new(0,0,0,0,0,0,0,0)),PracticeUserPdfProof.Descriptor(manifest.UserPdfSource)!);
        var summary=new PracticeImportResult(manifest.Tasks.Length,manifest.Variants.Length,manifest.Skills.Length,
            manifest.Assets.Length,mediaBytes,quarantine,manifest.Tasks.Count(x=>x.Answer.Kind=="manual"),
            manifest.Tasks.Count(x=>x.Solutions.Length==0),OfficialOccurrences:manifest.OfficialDocumentAliases is {} oa?manifest.Tasks.Length+oa.Length:null,OfficialAliases:manifest.OfficialDocumentAliases?.Length,OfficialProvenanceOnly:manifest.OfficialDocumentAliases?.Count(a=>a.Mode=="permuted-options-provenance-only"));
        return new(manifest,directory,digest,summary,manifest.Source.Provider==PracticeOfficialPublicProof.Provider?bytes:null);
    }

    private static async Task Bank(PlatformDbContext db,Guid workspace,string id,string? title,CancellationToken ct)
    {
        var name=string.IsNullOrWhiteSpace(title)?id:title;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES({workspace},{id},{name})
            ON CONFLICT(workspace_id,bank_id) DO NOTHING
            """,ct);
        var existing=await db.Database.SqlQuery<string>($"""
            SELECT title AS "Value" FROM platform."PracticeBanks" WHERE workspace_id={workspace} AND bank_id={id}
            """).SingleAsync(ct);
        if(!string.IsNullOrWhiteSpace(title)&&existing!=title)
        {
            Need(existing==id,"PRACTICE_IMPORT_BANK_CONFLICT");
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."PracticeBanks" SET title={title} WHERE workspace_id={workspace} AND bank_id={id} AND title={id}
                """,ct);
        }
    }

    // Keep the original generic fallback for disabled/unknown adapters; the
    // dedicated primary S3 adapter exposes only the fixed diagnostic allowlist.
    internal static string PrivateStoreWriteFailure(PracticeAssetWrite outcome)=>outcome switch
    {
        PracticeAssetWrite.WriteAccessDenied=>"PRACTICE_IMPORT_PRIVATE_STORE_WRITE_ACCESS_DENIED",
        PracticeAssetWrite.SignatureRejected=>"PRACTICE_IMPORT_PRIVATE_STORE_SIGNATURE_REJECTED",
        PracticeAssetWrite.ReadAccessDenied=>"PRACTICE_IMPORT_PRIVATE_STORE_READ_ACCESS_DENIED",
        PracticeAssetWrite.Timeout=>"PRACTICE_IMPORT_PRIVATE_STORE_TIMEOUT",
        PracticeAssetWrite.Integrity or PracticeAssetWrite.Conflict=>"PRACTICE_IMPORT_PRIVATE_STORE_INTEGRITY",
        PracticeAssetWrite.Other=>"PRACTICE_IMPORT_PRIVATE_STORE_OTHER",
        _=>"PRACTICE_IMPORT_PRIVATE_STORE_WRITE_FAILED"
    };

    // Read-only, single statement snapshot. Asset IDs are content-addressed and
    // validated unique by LoadAsync. Match only this workspace; existing objects
    // count once and the manifest contributes the bytes of new unique IDs only.
    internal static async Task<PracticeImportAssetBudget> ReadAssetBudgetAsync(PlatformDbContext db,Guid workspace,
        PracticeImportAsset[] assets,long limit,CancellationToken ct)
    {
        var ids=assets.Select(a=>a.Id).ToArray();
        var sizes=assets.Select(a=>(long)a.Bytes).ToArray();
        var counts=await db.Database.SqlQuery<PracticeImportAssetBudgetCounts>($"""
            SELECT
              ((SELECT COALESCE(SUM(size_bytes),0)::bigint FROM platform."PracticeAssets" WHERE workspace_id={workspace})+
               (SELECT COALESCE(SUM(size_bytes),0)::bigint FROM platform."PracticeSourceCorpora" WHERE workspace_id={workspace})) AS "ExistingBytes",
              (SELECT COALESCE(SUM(input.bytes),0)::bigint
                FROM unnest({ids}::text[],{sizes}::bigint[]) AS input(id,bytes)
                WHERE NOT EXISTS (SELECT 1 FROM platform."PracticeAssets" a
                  WHERE a.workspace_id={workspace} AND a.id=input.id)) AS "NewUniqueBytes"
            """).SingleAsync(ct);
        return CalculateAssetBudget(counts.ExistingBytes,counts.NewUniqueBytes,limit);
    }
    internal static PracticeImportAssetBudget CalculateAssetBudget(long existing,long addition,long limit)
    {
        Need(existing>=0&&addition>=0&&limit>=0&&addition<=long.MaxValue-existing,"PRACTICE_IMPORT_BUDGET_REJECTED");
        var projected=existing+addition;
        return new(existing,addition,projected,projected<=limit?limit-projected:0,projected<=limit);
    }
    internal static async Task<string?> ReadReceiptDigestAsync(PlatformDbContext db,Guid workspace,PracticeImportLoaded loaded,CancellationToken ct)
    {
        RequireOrdinaryProvider(loaded.Manifest.Source.Provider);
        return await db.Database.SqlQuery<string>($"""
            SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={workspace} AND
                provider={loaded.Manifest.Source.Provider} AND snapshot_id={loaded.Manifest.Source.SnapshotId}
            """).SingleOrDefaultAsync(ct);
    }

    internal static async Task<bool> AssetSchemaReadyAsync(PlatformDbContext db,PracticeImportLoaded loaded,CancellationToken ct)
    {
        var requiresOds=loaded.Manifest.Assets.Any(a=>a.MediaType==PracticeOdsValidator.MediaType);
        // Every newly written task revision has an answer_spec column (null for
        // scalar kinds). Metadata-only imports have no such schema dependency.
        if(!requiresOds&&loaded.Manifest.Tasks.Length==0)return true;
        var migrations=await db.Database.GetAppliedMigrationsAsync(ct);
        return (!requiresOds||migrations.Contains("20261227020000_PracticeOdsAttachments",StringComparer.Ordinal))&&
            (loaded.Manifest.Tasks.Length==0||migrations.Contains("20261227030000_PracticeOrderedTableAnswers",StringComparer.Ordinal));
    }

    private sealed record RepairedBank(Guid TaskId,string BankId,string SourceRef,int? Year);
    private sealed record RepairedAlias(string TaskId,string SourceId);
    // A later ordinary content import may have archived, incomplete provenance.
    // Retain every confirmed membership on the current revision, whether it came
    // from an ordinary import or the independent metadata operator. Unknown-only
    // rows can still gain confirmed memberships; old revisions/pins stay intact.
    internal static async Task RequireRepairedBankPreservationAsync(PlatformDbContext db,Guid workspace,string provider,
        PracticeImportTask[] tasks,CancellationToken ct)
    {
        if(tasks.Length==0)return;
        var ids=tasks.Select(t=>StableId(workspace,provider,"task",t.SourceId)).ToArray();
        Need(ids.Distinct().Count()==ids.Length,"PRACTICE_IMPORT_ID_CONFLICT");
        var byId=ids.Zip(tasks).ToDictionary(x=>x.First,x=>x.Second);
        var evidenceProvider=PracticeBankMetadataBackfill.EvidenceReceiptProvider;
        var sourceIds=tasks.Select(x=>x.SourceId).ToArray();
        var aliases=await db.Database.SqlQuery<RepairedAlias>($"""
            SELECT DISTINCT split_part(snapshot_id,':',1) AS "TaskId",split_part(snapshot_id,':',4) AS "SourceId"
            FROM platform."PracticeImportReceipts" WHERE workspace_id={workspace} AND provider={evidenceProvider}
                AND split_part(snapshot_id,':',4)=ANY({sourceIds})
            """).ToArrayAsync(ct);
        foreach(var alias in aliases)
            Need(alias.TaskId==StableId(workspace,provider,"task",alias.SourceId).ToString("D"),
                "PRACTICE_IMPORT_REPAIRED_ALIAS_CONFLICT");
        var existing=await db.Database.SqlQuery<RepairedBank>($"""
            SELECT t.id AS "TaskId",b.bank_id AS "BankId",b.source_ref AS "SourceRef",b.year AS "Year"
            FROM platform."PracticeTasks" t
            JOIN platform."PracticeTaskBanks" b ON (b.workspace_id,b.task_id,b.revision)=(t.workspace_id,t.id,t.latest_revision)
            WHERE t.workspace_id={workspace} AND t.provider={provider} AND t.id=ANY({ids}) AND b.bank_id<>'bank-not-verified'
            """).ToArrayAsync(ct);
        foreach(var bank in existing)
        {
            Need(byId[bank.TaskId].Memberships.Any(m=>m.BankId==bank.BankId&&(m.SourceRef??"")==bank.SourceRef&&m.Year==bank.Year),
                "PRACTICE_IMPORT_REPAIRED_BANK_REGRESSION");
        }
    }

    // Explicit, optional insert-only imports never revise an existing task.
    // The owner preview uses this read-only check, and ApplyAsync repeats it
    // under the catalog lock before any asset I/O or database publication.
    internal static async Task RequireInsertOnlyAsync(PlatformDbContext db,Guid workspace,PracticeImportManifest m,CancellationToken ct)
    {
        RequireOrdinaryProvider(m.Source.Provider);
        if(m.InsertOnly!=true)return;
        Need(m.Tasks.Length>0&&m.Variants.Length==0&&m.Skills.Length==0,"PRACTICE_IMPORT_INSERT_ONLY_SHAPE");
        var provider=m.Source.Provider;
        var sourceIds=m.Tasks.Select(t=>t.SourceId).ToArray();
        var ids=sourceIds.Select(s=>StableId(workspace,provider,"task",s)).ToArray();
        Need(ids.Distinct().Count()==ids.Length,"PRACTICE_IMPORT_ID_CONFLICT");
        var exists=await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM platform."PracticeTasks" t
                WHERE t.workspace_id={workspace} AND (t.id=ANY({ids}) OR (t.provider={provider} AND t.source_id=ANY({sourceIds})))) AS "Value"
            """).SingleAsync(ct);
        Need(!exists,"PRACTICE_IMPORT_INSERT_ONLY_EXISTING_TASK");
        var grouped=m.Tasks.Where(t=>t.StimulusId is not null).ToArray();
        if(grouped.Length==0)return;
        var exams=grouped.Select(t=>t.Exam).ToArray();var subjects=grouped.Select(t=>t.Subject).ToArray();
        var stimuli=grouped.Select(t=>t.StimulusId!).ToArray();var positions=grouped.Select(t=>t.Position!.Value).ToArray();
        var occupied=await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM platform."PracticeTasks" t
                JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
                JOIN unnest({exams},{subjects},{stimuli},{positions}) AS target(exam,subject,stimulus_id,position)
                  ON (r.exam,r.subject,r.stimulus_id,r.stimulus_position)=(target.exam,target.subject,target.stimulus_id,target.position)
                WHERE t.workspace_id={workspace} AND t.provider={provider}) AS "Value"
            """).SingleAsync(ct);
        Need(!occupied,"PRACTICE_IMPORT_INSERT_ONLY_OCCUPIED_POSITION");
    }

    // Never rewrite a signed import or a historical pin. Once this exact
    // workspace has reviewed the source bank alias, require producers to
    // use its canonical ID for new memberships/variants; exact old replays
    // remain valid. Check before any object storage I/O.
    internal static async Task RequireCanonicalBankImportsAsync(PlatformDbContext db,Guid workspace,string provider,PracticeImportManifest m,CancellationToken ct)
    {
        await PracticeMathEgeRegistration.RequireImportsAsync(db,workspace,provider,m,ct);
        if(!PracticeBankCanonicalIdentity.SourceFamily(provider))return;
        var tasks=m.Tasks.Where(t=>t.Memberships.Any(b=>b.BankId==PracticeBankCanonicalIdentity.Alias)).ToArray();
        var variants=m.Variants.Where(v=>v.BankId==PracticeBankCanonicalIdentity.Alias).ToArray();
        if(tasks.Length==0&&variants.Length==0)return;
        if(await PracticeBankCanonicalIdentity.CurrentAsync(db,workspace,ct) is null)return;
        foreach(var task in tasks)
        {
            var current=await db.Database.SqlQuery<string>($"""
                SELECT r.content_digest AS "Value" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
                    ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
                WHERE t.workspace_id={workspace} AND t.provider={provider} AND t.source_id={task.SourceId}
                """).SingleOrDefaultAsync(ct);
            Need(current==PracticeEndpoints.Digest(Encode(task)),"PRACTICE_IMPORT_BANK_ALIAS_CANONICAL_REQUIRED");
        }
        foreach(var variant in variants)
        {
            // Existing variants are checked against their exact immutable
            // digest later in ApplyAsync; no variant ID is rewritten.
            var exists=await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeVariants" WHERE workspace_id={workspace} AND provider={provider} AND source_id={variant.SourceId}) AS "Value"
                """).SingleAsync(ct);
            Need(exists,"PRACTICE_IMPORT_BANK_ALIAS_CANONICAL_REQUIRED");
        }
    }

    internal static async Task<PracticeImportResult> ApplyAsync(PlatformDbContext db,IPracticeAssetStore store,Guid workspace,
        PracticeImportLoaded loaded,long maxAssetBytes,CancellationToken ct,
        Func<CancellationToken,Task<bool>>? authorize=null,long? maxTotalAssetBytes=null)
    {
        var m=loaded.Manifest;var provider=m.Source.Provider;var snapshot=m.Source.SnapshotId;
        RequireOrdinaryProvider(provider);
        Need(workspace!=Guid.Empty&&maxAssetBytes>=0&&loaded.Summary.AssetBytes<=maxAssetBytes,
            "PRACTICE_IMPORT_BUDGET_REJECTED");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var key=$"tas-practice:catalog:{workspace:D}";
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
        if(authorize is not null)Need(await authorize(ct),"PRACTICE_IMPORT_OWNER_REVOKED");
        Need(await db.Workspaces.AsNoTracking().AnyAsync(w=>w.Id==workspace&&w.IsActive,ct),"PRACTICE_IMPORT_WORKSPACE_REJECTED");
        var receipt=await ReadReceiptDigestAsync(db,workspace,loaded,ct);
        if(receipt is not null)
        {
            Need(receipt==loaded.Digest,"PRACTICE_IMPORT_SNAPSHOT_CONFLICT");
            await PracticeAuthorPdfProvenance.VerifyReplayAsync(db,workspace,loaded,ct);
            await PracticeUserPdfProof.VerifyReplayAsync(db,workspace,loaded,ct);
            return loaded.Summary with {AlreadyCommitted=true};
        }
        Need(await AssetSchemaReadyAsync(db,loaded,ct),"PRACTICE_IMPORT_MIGRATION_REQUIRED");
        await RequireInsertOnlyAsync(db,workspace,m,ct);
        await PracticeAuthorPdfProvenance.RequireFreshAsync(db,workspace,loaded,ct);
        await PracticeUserPdfProof.RequireFreshAsync(db,workspace,loaded,ct);
        await RequireRepairedBankPreservationAsync(db,workspace,provider,m.Tasks,ct);
        await PracticeOfficialFipiMembership.RequireNoOfficialAliasImport(db,workspace,provider,m.Tasks,ct);
        await PracticeReviewedSelectedBankMembership.RequireNoAliasImport(db,workspace,provider,m.Tasks,ct);
        await PracticeReviewedClassification.RequireOrdinaryImportPreservationAsync(db,workspace,provider,m.Tasks,ct);
        await PracticeReviewedSolutions.RequireOrdinaryImportPreservationAsync(db,workspace,provider,m.Tasks,ct);
        await PracticeCatalogSuppression.GuardImports(db,workspace,provider,m.Tasks,ct);
        await RequireCanonicalBankImportsAsync(db,workspace,provider,m,ct);
        Need(m.Assets.Length==0||store.WritesTo(workspace),"PRACTICE_IMPORT_PRIVATE_STORE_UNAVAILABLE");
        // The owner HTTP path has a separate bounded cumulative budget. CLI
        // callers retain their expressly supplied per-operation budget.
        // Exact committed retries returned above; new unique bytes are counted
        // under the same catalog transaction lock before any provider I/O.
        if(maxTotalAssetBytes is long totalLimit&&m.Assets.Length>0)
        {
            var budget=await ReadAssetBudgetAsync(db,workspace,m.Assets,totalLimit,ct);
            Need(budget.Fits,"PRACTICE_IMPORT_BUDGET_REJECTED");
        }

        // Resolve every asset before relational publication. A failed transaction
        // may leave immutable, inaccessible content-addressed S3 bytes; retry checks
        // exact bytes, never overwrites or deletes another object's content.
        foreach(var asset in m.Assets)
        {
            var reference=new PracticeAssetRef(workspace,asset.Id,asset.Sha256,asset.MediaType,asset.Bytes);
            var prior=await db.Database.SqlQuery<PracticeAssetRef>($"""
                SELECT workspace_id AS "WorkspaceId",id AS "Id",sha256 AS "Sha256",media_type AS "MediaType",size_bytes AS "SizeBytes"
                FROM platform."PracticeAssets" WHERE workspace_id={workspace} AND id={asset.Id}
                """).SingleOrDefaultAsync(ct);
            if(prior is not null)
            {
                Need(prior==reference,"PRACTICE_IMPORT_ASSET_CONFLICT");
                var verified=await store.ReadVerifiedAsync(reference,ct);
                Need(verified is not null&&reference.Matches(verified),"PRACTICE_IMPORT_PRIVATE_STORE_READ_FAILED");
                continue;
            }
            var file=FilePath(loaded.Directory,asset.File);
            Need(new FileInfo(file).Length==asset.Bytes,"PRACTICE_IMPORT_ASSET_SIZE");
            var bytes=await File.ReadAllBytesAsync(file,ct);
            Need(reference.Matches(bytes),"PRACTICE_IMPORT_ASSET_DIGEST");
            var written=await store.PutVerifiedAsync(reference,bytes,ct);
            Need(written==PracticeAssetWrite.Verified,PrivateStoreWriteFailure(written));
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeAssets"(workspace_id,id,sha256,media_type,size_bytes)
                VALUES({workspace},{asset.Id},{asset.Sha256},{asset.MediaType},{asset.Bytes})
                """,ct);
        }
        var pins=new Dictionary<string,PracticeTaskPin>(StringComparer.Ordinal);
        foreach(var task in m.Tasks)
        {
            var id=StableId(workspace,provider,"task",task.SourceId);
            var digest=PracticeEndpoints.Digest(Encode(task));
            var previous=await db.Database.SqlQuery<PracticeImportRevision>($"""
                SELECT t.id AS "Id",r.revision AS "Revision",r.content_digest AS "Digest" FROM platform."PracticeTasks" t
                JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
                WHERE t.workspace_id={workspace} AND t.provider={provider} AND t.source_id={task.SourceId}
                """).SingleOrDefaultAsync(ct);
            if(previous is not null)
            {
                Need(previous.Id==id,"PRACTICE_IMPORT_ID_CONFLICT");
                if(previous.Digest==digest) {pins.Add(task.SourceId,new(id,previous.Revision));continue;}
            }
            var revision=checked((previous?.Revision??0)+1);
            if(previous is null)
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision)
                    VALUES({workspace},{id},{provider},{task.SourceId},{revision})
                    """,ct);
            var statement=Encode(task.Statement);var choices=task.Answer.Choices is null?"null":Encode(task.Answer.Choices);
            var answerSpec=task.Answer.Spec is null?"null":Encode(task.Answer.Spec);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,
                    family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest)
                VALUES({workspace},{id},{revision},{task.SourceUrl},{task.Exam},{task.Subject},{task.Number},{task.Topic},{task.Subtopic},
                    {task.FamilyId},{task.Difficulty},{task.StimulusId},{task.Position},CAST({statement} AS jsonb),{task.Answer.Kind},
                    NULLIF(CAST({choices} AS jsonb),'null'::jsonb),NULLIF(CAST({answerSpec} AS jsonb),'null'::jsonb),{digest})
                """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
                VALUES({workspace},{id},{revision},CAST({Encode(task.Answer)} AS jsonb),CAST({Encode(task.Solutions)} AS jsonb))
                """,ct);
            foreach(var c in (task.Classifications??[]).Append(new(task.Exam,task.Subject,task.Number,task.Topic,task.Subtopic)).Distinct())
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic)
                    VALUES({workspace},{id},{revision},{c.Exam},{c.Subject},{c.Number},{c.Topic},{c.Subtopic})
                    """,ct);
            foreach(var bank in task.Memberships)
            {
                await Bank(db,workspace,bank.BankId,bank.Title,ct);
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year)
                    VALUES({workspace},{id},{revision},{bank.BankId},{bank.SourceRef??""},{bank.Year})
                    """,ct);
            }
            foreach(var asset in References(task))
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id)
                    VALUES({workspace},{id},{revision},{asset})
                    """,ct);
            if(previous is not null)
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    UPDATE platform."PracticeTasks" SET latest_revision={revision} WHERE workspace_id={workspace} AND id={id}
                    """,ct);
            await PracticeAuthorPdfProvenance.RecordAsync(db,workspace,id,revision,digest,task.AuthorPdfEvidence,ct);
            await PracticeAuthorCorpusProof.RecordAsync(db,workspace,id,revision,digest,task,ct);
            await PracticeUserPdfProof.RecordAsync(db,workspace,id,revision,digest,task,ct);
            pins.Add(task.SourceId,new(id,revision));
        }
        async Task<PracticeTaskPin> Pin(string sourceId)
        {
            if(pins.TryGetValue(sourceId,out var p))return p;
            var stored=await db.Database.SqlQuery<PracticeTaskPin>($"""
                SELECT id AS "Id",latest_revision AS "Revision" FROM platform."PracticeCatalogTasks" WHERE workspace_id={workspace}
                    AND provider={provider} AND source_id={sourceId}
                """).SingleOrDefaultAsync(ct);
            Need(stored is not null,"PRACTICE_IMPORT_MISSING_TASK_REFERENCE");
            return stored!;
        }
        async Task<PracticeTaskPin> VariantPin(PracticeImportTaskRef reference,PracticeImportVariant variant)
        {
            // No provider fallback, no caller-selected workspace/revision. Resolve under the same
            // catalog transaction lock after task writes, and require the latest primary track.
            var stored=await db.Database.SqlQuery<PracticeImportVariantPin>($"""
                SELECT t.id AS "Id",t.latest_revision AS "Revision",r.exam AS "Exam",r.subject AS "Subject"
                FROM platform."PracticeCatalogTasks" t
                JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
                WHERE t.workspace_id={workspace} AND t.provider={reference.Provider} AND t.source_id={reference.SourceId}
                """).SingleOrDefaultAsync(ct);
            Need(stored is not null,"PRACTICE_IMPORT_MISSING_TASK_REFERENCE");
            Need(stored.Exam==variant.Exam&&stored.Subject==variant.Subject,"PRACTICE_IMPORT_VARIANT_TRACK_MISMATCH");
            return new(stored.Id,stored.Revision);
        }
        foreach(var v in m.Variants)
        {
            if(v.SkillRef is {} skillReference)
            {
                var skill=await db.Database.SqlQuery<PracticeImportVariantPin>($"""
                    SELECT id AS "Id",1 AS "Revision",exam AS "Exam",subject AS "Subject" 
                    FROM platform."PracticeSkills" WHERE workspace_id={workspace} AND provider={skillReference.Provider}
                      AND source_id={skillReference.SourceId}
                    """).SingleOrDefaultAsync(ct);
                Need(skill is not null,"PRACTICE_IMPORT_MISSING_SKILL_REFERENCE");
                Need(skill.Exam==v.Exam&&skill.Subject==v.Subject,"PRACTICE_IMPORT_SKILL_TRACK_MISMATCH");
            }
            var id=StableId(workspace,provider,"variant",v.SourceId);
            var taskPins=new List<PracticeTaskPin>();
            var references=v.TaskRefs??v.TaskSourceIds!.Select(source=>new PracticeImportTaskRef(provider,source)).ToArray();
            foreach(var reference in references)taskPins.Add(await VariantPin(reference,v));
            var digest=PracticeEndpoints.Digest(Encode(new{variant=v,tasks=taskPins}));
            var prior=await db.Database.SqlQuery<PracticeImportedMetadata>($"""
                SELECT id AS "Id",request_digest AS "Digest" FROM platform."PracticeVariants" WHERE workspace_id={workspace}
                  AND provider={provider} AND source_id={v.SourceId}
                """).SingleOrDefaultAsync(ct);
            if(prior is not null){Need(prior.Id==id&&prior.Digest==digest,"PRACTICE_IMPORT_VARIANT_CONFLICT");continue;}
            if(!string.IsNullOrEmpty(v.BankId))await Bank(db,workspace,v.BankId,null,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeVariants"(workspace_id,id,provider,source_id,title,exam,subject,bank_id,year,
                    difficulty,minutes,request_digest,created_at,source_url,collection_id,collection_title)
                VALUES({workspace},{id},{provider},{v.SourceId},{v.Title},{v.Exam},{v.Subject},{v.BankId},{v.Year},
                    {v.Difficulty},{v.Minutes},{digest},{DateTimeOffset.UtcNow},{v.SourceUrl},{v.CollectionId},{v.CollectionTitle})
                """,ct);
            for(var i=0;i<taskPins.Count;i++)
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeVariantTasks"(workspace_id,variant_id,position,task_id,revision)
                    VALUES({workspace},{id},{i+1},{taskPins[i].Id},{taskPins[i].Revision})
                    """,ct);
        }
        foreach(var skill in m.Skills)
        {
            var id=StableId(workspace,provider,"skill",skill.SourceId);
            var taskPins=new List<PracticeTaskPin>();
            foreach(var source in skill.TaskSourceIds)taskPins.Add(await Pin(source));
            var digest=PracticeEndpoints.Digest(Encode(new{skill,tasks=taskPins}));
            var prior=await db.Database.SqlQuery<PracticeImportedMetadata>($"""
                SELECT id AS "Id",content_digest AS "Digest" FROM platform."PracticeSkills" WHERE workspace_id={workspace}
                    AND provider={provider} AND source_id={skill.SourceId}
                """).SingleOrDefaultAsync(ct);
            if(prior is not null){Need(prior.Id==id&&prior.Digest==digest,"PRACTICE_IMPORT_SKILL_CONFLICT");continue;}
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeSkills"(workspace_id,id,provider,source_id,title,exam,subject,category,theory,content_digest,source_url,trainer_ref)
                VALUES({workspace},{id},{provider},{skill.SourceId},{skill.Title},{skill.Exam},{skill.Subject},{skill.Category},
                    CAST({Encode(skill.Theory)} AS jsonb),{digest},{skill.SourceUrl},{skill.TrainerRef})
                """,ct);
            for(var i=0;i<taskPins.Count;i++)
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeSkillTasks"(workspace_id,skill_id,position,task_id,revision)
                    VALUES({workspace},{id},{i+1},{taskPins[i].Id},{taskPins[i].Revision})
                    """,ct);
            foreach(var asset in References(skill))
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeSkillAssets"(workspace_id,skill_id,asset_id) VALUES({workspace},{id},{asset})
                    """,ct);
        }
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at)
            VALUES({workspace},{provider},{snapshot},{loaded.Digest},{DateTimeOffset.UtcNow})
            """,ct);
        if(provider==PracticeOfficialPublicProof.Provider)await PracticeOfficialPublicProof.RecordOccurrencesAsync(db,workspace,loaded,ct);
        await tx.CommitAsync(ct);
        return loaded.Summary;
    }

    internal static async Task RunOperatorAsync(string[] args)
    {
        var plan=args[0]==PlanCommand;
        Need(plan?args.Length==2:args.Length==4&&args[0]==ApplyCommand,"PRACTICE_IMPORT_COMMAND_REJECTED");
        using var timeout=new CancellationTokenSource(TimeSpan.FromMinutes(90));
        var ct=timeout.Token;
        var loaded=await LoadAsync(args[1],ct);
        if(plan){WriteSummary("PRACTICE_IMPORT_PLAN",loaded.Summary);return;}
        Need(Guid.TryParseExact(args[2],"D",out var workspace)&&workspace!=Guid.Empty,"PRACTICE_IMPORT_COMMAND_REJECTED");
        Need(long.TryParse(args[3],out var budget)&&budget is >=0 and <=1024L*1024*1024,"PRACTICE_IMPORT_COMMAND_REJECTED");
        // This is an explicit primary-site operator command, never startup or HTTP.
        // Confirm capacity externally and pass the actual approved maximum new bytes.
        var builder=WebApplication.CreateBuilder([]);
        Need(builder.Environment.IsProduction()&&builder.Configuration["BoardPrototype:HostedOrigin"]=="https://arthur200014-testing-hosting-8c4e.twc1.net"&&
            string.IsNullOrEmpty(builder.Configuration["StagingPilotGate:Origin"])&&
            Guid.TryParseExact(builder.Configuration["Sa09MaterialProducer:WorkspaceId"],"D",out var configured)&&configured==workspace,
            "PRACTICE_IMPORT_PRIMARY_BINDING_REJECTED");
        var connection=StartupConfiguration.GetConnectionString(builder.Configuration);
        builder.Services.AddDbContext<PlatformDbContext>((_,options)=>options.UseNpgsql(connection,
            postgres=>postgres.MigrationsHistoryTable("__EFMigrationsHistory","public")));
        builder.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
        Sa09PrimaryMaterialStore.Register(builder);
        await using var app=builder.Build();
        await using var scope=app.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Need((await db.Database.GetAppliedMigrationsAsync(ct)).Contains("20261227000000_PracticeCatalog"),
            "PRACTICE_IMPORT_MIGRATION_REQUIRED");
        var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
        WriteSummary("PRACTICE_IMPORT_COMMITTED",await ApplyAsync(db,store,workspace,loaded,budget,ct));
    }
    private static void WriteSummary(string status,PracticeImportResult result)=>Console.WriteLine(FormattableString.Invariant(
        $"{status} tasks={result.Tasks} variants={result.Variants} skills={result.Skills} assets={result.Assets} bytes={result.AssetBytes} quarantine={result.Quarantined} manual={result.Manual} without_solutions={result.WithoutSolutions} already_committed={result.AlreadyCommitted}"));
}
