using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
namespace TestingHosting.Platform.Practice;

// Official documentary provenance is distinct from individually verified FIPI bank cards.
// A duplicate source occurrence links to an existing canonical task without replacing its
// statement or answer. Permuted-option documents preserve the literal condition/key only
// in the occurrence ledger, never in the canonical bank filter.
internal sealed record PracticeOfficialPublicSourceMetadata(string SourceDocumentUrl,string SourceZipSha256,string ZipMember,string DocumentKind,int Year);
internal sealed record PracticeOfficialPublicEvidence(string SourceRowReviewSha256,string DifficultyReviewSha256,string AnswerReviewSha256);
internal sealed record PracticeOfficialPublicAlias(PracticeImportTask Source,string CanonicalSourceId,string CanonicalReviewSha256,string Mode);
internal static class PracticeOfficialPublicProof
{
    internal const string Provider="official-public-pdf",SourceKind="official-public-exam-document",IndexKind="native-official-public-task-v1",BankPrefix="official-public-pdf-sha256:",SourcePrefix="official-public-pdf:",Migration="20270101220000_PracticeOfficialDocumentOccurrences";
    private const string Base="ЕГЭ (базовый уровень)",Demo="official-demonstration-variant",Open="official-open-exam-variant",Publisher="ФГБНУ Федеральный институт педагогических измерений";
    private sealed record ApprovedDocument(string Pdf,string Zip,string Url,string Member,string Kind,int Year,int Bytes,int Pages,int Physical,int Aliases,string Exam,string Subject,string Title,int[] Slots,int PermutedAliases);
    private const string DemoUrl="https://doc.fipi.ru/ege/demoversii-specifikacii-kodifikatory/";
    // 2024 ZIP employs CP866 member-name bytes; the registered name is the exact decoded filename.
    private static readonly ApprovedDocument[] Documents=[
        new("7e7111654239dbf17c73786bccc9109f2f0f05d80039cfdeca114e83f67f5546","e818b3d928e9694acd83b1040027fc0dbcff52013c21af986e9cdd5a9b3ebce0",DemoUrl+"2024/ma_11_2024.zip","МА-11 ЕГЭ 2024 ДЕМО_базовый.pdf",Demo,2024,735361,13,8,3,Base,PracticeMathBlueprint.Subject,"ФИПИ — официальный демовариант ЕГЭ базовая математика 2024",[3,6,7,18],1),
        new("817197ea4ee8615322beacc1d2dace379f9da593e0f38b48cebc08d8be8ac452","06fff5c4a98079ab04d78c3fedb409f6d9dee22d2a363dcc5bf26b2cd2165a1f",DemoUrl+"2025/ma_11_2025.zip","МА-11 ЕГЭ 2025 ДЕМО_базовый.pdf",Demo,2025,1008934,13,5,6,Base,PracticeMathBlueprint.Subject,"ФИПИ — официальный демовариант ЕГЭ базовая математика 2025",[3,6,7,18],0),
        new("e5fc404729bfa3809b34f4cf481bc794cc13b455fa22e041b608421935a2cf57","d2c8475de61f1e7dac5ee1e4d3950998c55275f17a66b821a510da585920aead",DemoUrl+"2026/ma_11_2026.zip","МА-11 ЕГЭ 2026 ДЕМО_базовый.pdf",Demo,2026,875874,15,12,0,Base,PracticeMathBlueprint.Subject,"ФИПИ — официальный демовариант ЕГЭ базовая математика 2026",[3,6,7,18],0),
        new("a119296470467810624727168c171dd8c657278f8612ab0db86791ae7b35eaee","5ca480527a987176d8a0bdb1779260e785e7f53c367537808462e64e4a6ccd77",DemoUrl+"2027/ma_11_2027.zip","МА-11 ЕГЭ 2027 ДЕМО_базовый.pdf",Demo,2027,1484949,17,11,4,Base,PracticeMathBlueprint.Subject,"ФИПИ — официальный демовариант ЕГЭ базовая математика 2027",[3,6,7,18],0),
        new("1ffa6f2d9052cbd85b6bc630baba9d501f7faade78b07b3954a2a075fd960099","4c7a0742fcc079d41b5c0a65d41758c3977da66cc4c9e2f48a0a58bab44ea798","https://doc.fipi.ru/ege/otkrytyy-bank-zadaniy-ege/otkrytyye-varianty-kim-ege/2026/Mat_1_ege2026.zip","МАбаз.pdf",Open,2026,329302,7,4,0,Base,PracticeMathBlueprint.Subject,"ФИПИ — официальный открытый вариант ЕГЭ базовая математика 2026",[3,6,7,18],0)];
    private sealed record ApprovedPackage(string Pdf,string Descriptor,string Manifest,int Physical,int Aliases);
    // Closed until exact independently reviewed native package bytes are frozen.
    private static readonly ApprovedPackage[] Packages=[new("e5fc404729bfa3809b34f4cf481bc794cc13b455fa22e041b608421935a2cf57","8d5181e6c8b3471bdc9dd9f0a88538652b03e6365a8fe085294656b84fdf5b45","f578b488c1ffcb53cb296bf6a13c33f55a9497ae1f70cc692c883368f74a2231",12,0),
        new("a119296470467810624727168c171dd8c657278f8612ab0db86791ae7b35eaee","12328e0a60b531e6975a90fff7b32528489608028ed8bf05416ef8d0bebd3b0e","30e8249f97e6877af5459dc0968552d524bba0a31f5b84b69ca4a827bfee26a9",11,4),
        new("1ffa6f2d9052cbd85b6bc630baba9d501f7faade78b07b3954a2a075fd960099","ae96a6292184cca61eca584bfd0556952896667e252f0002fd9d7f23655e12ae","c5216c534acdfa5e8bfd4f0124298dc543a8528df0b2eed30815057015dac49e",4,0),
        new("7e7111654239dbf17c73786bccc9109f2f0f05d80039cfdeca114e83f67f5546","7827f2abc0f32e0e228469be57bd81aaf8fcc8044fa1b48942e4ea24c7af47d1","cacee9fe9ab8f04b6cd2327ac1d58cd6e3f65f9aa08ab7f9d48be74507a5ba52",8,3),
        new("817197ea4ee8615322beacc1d2dace379f9da593e0f38b48cebc08d8be8ac452","b0ed209b44f958229c327eb872db67c31608afb701886aafc47fc868d9a3d5b8","3c45e6041a6d8f57a30336fccf8481a466840f968a954d7f0ef4bde16d8605c7",5,6)];
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull,UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow};
    private static readonly JsonSerializerOptions TaskJson=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
    private sealed record SourceFigure(string Path,string Sha256,int[] SourcePagePixelBounds,string SourcePageWitnessSha256);
    private sealed record SourceKey(int[] CropPixelBounds,string CropPngSha256,string CropSamplesSha256,string[] LiteralAccepted,string PageWitnessSha256,int PrintedPage);
    private sealed record Leaf(string Schema,string SourcePdfSha256,string SourceZipSha256,string SourceDocumentUrl,string SourceKind,int Year,string SourceOccurrenceId,int Number,int Example,int PdfPhysicalPage,int? PrintedPage,string Side,string SourceNativeStatementSha256,string SourceRawGlyphSha256,string SourceRawTextSha256,string SourceStatementCropSha256,int[] SourceStatementPixelBounds,double[] SourceStatementRotatedPdfBounds,string SourceStatementSamplesSha256,string SourcePageWitnessSha256,string SourceAnswerKind,SourceKey? Key,SourceFigure? Figure);
    private static bool Sha(string? v)=>PracticeAssetRef.ValidDigest(v);
    private static string Hash(byte[] bytes)=>Convert.ToHexStringLower(SHA256.HashData(bytes));
    private static bool Text(string? v,int max)=>v is {Length:>0}&&v.Length<=max&&v==v.Trim()&&!v.Any(char.IsControl);
    private static void Need(bool b,string code){if(!b)throw new PracticeImportRejected("PRACTICE_OFFICIAL_DOCUMENT_"+code);}
    private static bool HasPrefix(string? s,string prefix)=>s?.StartsWith(prefix,StringComparison.OrdinalIgnoreCase)==true;
    internal static bool Reserved(PracticeImportManifest m)=>string.Equals(m.Source.Provider,Provider,StringComparison.OrdinalIgnoreCase)||m.OfficialDocumentAliases is not null||m.Tasks.Any(t=>t is not null&&(HasPrefix(t.SourceId,SourcePrefix)||t.UserPdfEvidence?.NativeOfficial is not null||t.Memberships?.Any(b=>HasPrefix(b?.BankId,BankPrefix))==true))||m.Variants.Any(v=>HasPrefix(v?.SourceId,SourcePrefix)||HasPrefix(v?.BankId,BankPrefix))||m.Skills.Any(v=>HasPrefix(v?.SourceId,SourcePrefix));
    internal static bool IsSource(PracticeSourcePdfDescriptor d)=>d.SourceKind==SourceKind&&d.SourceIndexKind==IndexKind;
    internal static bool ValidDescriptorScope(PracticeSourcePdfDescriptor d)
    {
        var a=Documents.SingleOrDefault(x=>x.Pdf==d.PdfSha256);var p=d.OfficialPublic;
        return IsSource(d)&&a is not null&&p is not null&&d.Representation=="native-pdf"&&d.Exam==a.Exam&&d.Subject==a.Subject&&PracticeAuthorialNativeProof.SlotLimit(d.Exam,d.Subject)>0&&d.Publisher==Publisher&&d.Author is null&&!d.OfficialFipiPerCardIdentityVerified&&d.Edition==a.Year.ToString(CultureInfo.InvariantCulture)&&d.Title==a.Title&&
            d.PdfBytes==a.Bytes&&d.PhysicalPages==a.Pages&&d.SourceIndexEntryCount==a.Physical+a.Aliases&&p.SourceDocumentUrl==a.Url&&p.SourceZipSha256==a.Zip&&p.ZipMember==a.Member&&p.DocumentKind==a.Kind&&p.Year==a.Year;
    }
    internal static bool ApprovedDescriptor(PracticeSourcePdfDescriptor d,string digest)=>ValidDescriptorScope(d)&&Packages.Any(p=>p.Pdf==d.PdfSha256&&p.Descriptor==digest);
    internal static void RequireApproved(PracticeImportLoaded x,PracticeSourcePdfDescriptor d)
    {
        var m=x.Manifest;Need(m.UserPdfSource is {} u&&m.Source.Provider==Provider&&Packages.Any(p=>p.Pdf==d.PdfSha256&&p.Descriptor==u.DescriptorSha256&&p.Manifest==x.Digest&&p.Physical==m.Tasks.Length&&p.Aliases==(m.OfficialDocumentAliases?.Length??-1)),"UNREVIEWED_PACKAGE");
    }
    private static bool Unique(JsonElement e)=>e.ValueKind==JsonValueKind.Object?e.EnumerateObject().Select(p=>p.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count()==e.EnumerateObject().Count()&&e.EnumerateObject().All(p=>Unique(p.Value)):e.ValueKind!=JsonValueKind.Array||e.EnumerateArray().All(Unique);
    private static bool Rect(int[]? p)=>p is {Length:4}&&p.All(x=>x>=0&&x<=12000)&&p[0]<p[2]&&p[1]<p[3];
    private static bool Inside(int[] a,int[] b)=>a[0]>=b[0]&&a[1]>=b[1]&&a[2]<=b[2]&&a[3]<=b[3];
    private static bool Rect(double[]? p)=>p is {Length:4}&&p.All(x=>double.IsFinite(x)&&Math.Abs(x)<=10000)&&p[0]<p[2]&&p[1]<p[3];
    private static bool ShaDistinct(params string[] values)=>values.All(Sha)&&values.Distinct(StringComparer.Ordinal).Count()==values.Length;
    // The independently reviewed source statement digest is exact canonical JSON:
    // UTF-8, compact, recursively ordinal-sorted keys, omit null typed fields.
    internal static string NativeStatementHash(PracticeImportBlock[] blocks)
    {
        var root=JsonSerializer.SerializeToElement(blocks,TaskJson);using var bytes=new MemoryStream();using(var writer=new Utf8JsonWriter(bytes,new(){Encoder=JavaScriptEncoder.UnsafeRelaxedJsonEscaping})){void Write(JsonElement e){if(e.ValueKind==JsonValueKind.Object){writer.WriteStartObject();foreach(var p in e.EnumerateObject().OrderBy(p=>p.Name,StringComparer.Ordinal)){writer.WritePropertyName(p.Name);Write(p.Value);}writer.WriteEndObject();}else if(e.ValueKind==JsonValueKind.Array){writer.WriteStartArray();foreach(var x in e.EnumerateArray())Write(x);writer.WriteEndArray();}else e.WriteTo(writer);}Write(root);}return Hash(bytes.ToArray());
    }
    private static bool AnswerValues(string[]? values,string[]? accepted,string reference)
    {
        if(values is not {Length:>=1 and <=20}||accepted is not {Length:>=1 and <=40}||!Text(reference,1000)||values.Any(v=>!Text(v,1000))||accepted.Any(v=>!Text(v,1000)))return false;
        if(values.All(v=>PracticeCurriculumPlacement.Numeric(v,out _))){var expected=new HashSet<decimal>();foreach(var v in values){PracticeCurriculumPlacement.Numeric(v,out var n);if(!expected.Add(n))return false;}var seen=new HashSet<decimal>();foreach(var v in accepted){if(!PracticeCurriculumPlacement.Numeric(v,out var n)||!expected.Contains(n))return false;seen.Add(n);}return expected.SetEquals(seen)&&PracticeCurriculumPlacement.Numeric(reference,out var r)&&expected.Contains(r);}
        return values.Distinct(StringComparer.Ordinal).Count()==values.Length&&values.ToHashSet(StringComparer.Ordinal).SetEquals(accepted)&&values.Contains(reference,StringComparer.Ordinal);
    }
    internal static bool SameAnswers(PracticeImportAnswer a,PracticeImportAnswer b)
    {
        if(a.Kind!="exact"||b.Kind!="exact"||a.Accepted is not {Length:>0} aa||b.Accepted is not {Length:>0} bb)return false;
        static HashSet<decimal>? NumericSet(string[] values){var set=new HashSet<decimal>();foreach(var v in values){if(!PracticeCurriculumPlacement.Numeric(v,out var n))return null;set.Add(n);}return set;}
        var an=NumericSet(aa);var bn=NumericSet(bb);if(an is not null||bn is not null)return an is not null&&bn is not null&&an.SetEquals(bn);
        if(aa.Any(v=>PracticeCurriculumPlacement.Numeric(v,out _))||bb.Any(v=>PracticeCurriculumPlacement.Numeric(v,out _)))return false;
        return aa.ToHashSet(StringComparer.Ordinal).SetEquals(bb);
    }
    internal static bool ValidTask(PracticeSourcePdfDescriptor d,PracticeImportTask t,Dictionary<string,PracticeImportAsset> assets)
    {
        var a=d.OfficialPublic;var approved=Documents.SingleOrDefault(x=>x.Pdf==d.PdfSha256);if(!d.IsValid||!IsSource(d)||a is null||approved is null||t.UserPdfEvidence is not {} p||p.NativeOfficial is not {} o||p.Schema!=PracticeUserPdfProof.Schema||p.NativeAuthorial is not null||
            t.PdfEvidence is not null||t.AuthorPdfEvidence is not null||t.AuthorCorpusEvidence is not null||t.SourceUrl!=a.SourceDocumentUrl||t.Exam!=d.Exam||t.Subject!=d.Subject||!approved.Slots.Contains(t.Number)||t.Number>PracticeAuthorialNativeProof.SlotLimit(t.Exam,t.Subject)||!Text(t.Topic,300)||!Text(t.Subtopic,300)||t.FamilyId is not null||t.Difficulty is not ("Лёгкий" or "Средний" or "Сложный")||t.StimulusId is not null||t.Position is not null||t.Classifications is {Length:>0}||
            t.Answer is not {Kind:"exact",Accepted:{Length:>0}}||t.Answer.Choices is {Length:>0}||t.Answer.Spec is not null||t.Answer.AcceptedTables is not null||t.Solutions is not {Length:>0}||t.Solutions.Any(s=>s is null||s.Blocks is not {Length:>0}||s.Blocks.Any(b=>b is null||b.Type is not ("text" or "math")))||t.Statement is not {Length:>0}||t.Statement.Any(b=>b is null||b.Type is not ("text" or "math" or "image"))||
            !ShaDistinct(o.SourceRowReviewSha256,o.DifficultyReviewSha256,o.AnswerReviewSha256)||p.Variant is not null||p.Example is not null||p.StatementScan is not null||p.AnswerScan is not null||p.ScanKeyVariant is not null||p.SourceWorkedSolutionPages is not null||p.SourceConflictReason is not null||p.NativeWrittenReview is not null||p.Figures is not {Length:0}||p.SolutionAttribution!="TAS-authored"||!Text(p.ReviewedReferenceAnswer,1000)||p.NativeExample is not {} proof||!PracticeUserPdfProof.Inclusion(d,proof))return false;
        var refs=new HashSet<string>(StringComparer.Ordinal);if(!PracticeImport.Blocks(t.Statement,refs)||t.Solutions.Any(s=>!PracticeImport.Blocks(s.Blocks,new())))return false;
        try{
            using var doc=JsonDocument.Parse(proof.LeafJson,new JsonDocumentOptions{MaxDepth=20});if(!Unique(doc.RootElement))return false;var l=doc.RootElement.Deserialize<Leaf>(Json);
            if(l is null||l.Schema!=IndexKind||l.SourcePdfSha256!=d.PdfSha256||l.SourceZipSha256!=a.SourceZipSha256||l.SourceDocumentUrl!=a.SourceDocumentUrl||l.SourceKind!=a.DocumentKind||l.Year!=a.Year||l.Number!=t.Number||l.Example is <1 or >10||l.PdfPhysicalPage<1||l.PdfPhysicalPage>d.PhysicalPages||l.Side is not ("left" or "right")||l.PrintedPage is <1 or >1000||p.PrintedBookPage!=(l.PrintedPage??l.PdfPhysicalPage)||
                !ShaDistinct(l.SourceNativeStatementSha256,l.SourceRawGlyphSha256,l.SourceRawTextSha256,l.SourceStatementCropSha256,l.SourceStatementSamplesSha256,l.SourcePageWitnessSha256)||!Rect(l.SourceStatementPixelBounds)||!Rect(l.SourceStatementRotatedPdfBounds)||l.SourceNativeStatementSha256!=NativeStatementHash(t.Statement))return false;
            var id=$"{SourcePrefix}{d.PdfSha256}:position:{l.Number}:example:{l.Example}";if(l.SourceOccurrenceId!=id||t.SourceId!=id||t.Memberships is not [var bank]||bank.BankId!=d.BankId||bank.Title!=d.Title||bank.SourceRef!=id||bank.Year!=a.Year)return false;
            if(l.Figure is {} fig){if(!Rect(fig.SourcePagePixelBounds)||!Inside(fig.SourcePagePixelBounds,l.SourceStatementPixelBounds)||!Sha(fig.Sha256)||fig.SourcePageWitnessSha256!=l.SourcePageWitnessSha256||!Text(fig.Path,300)||!(fig.Path.StartsWith("figures/",StringComparison.Ordinal)||fig.Path.StartsWith("native-figures/",StringComparison.Ordinal))||fig.Path.Contains("..",StringComparison.Ordinal)||!fig.Path.EndsWith(".png",StringComparison.Ordinal)||refs.Count!=1||!refs.Contains(fig.Sha256)||!assets.TryGetValue(fig.Sha256,out var asset)||asset.Id!=fig.Sha256||asset.Sha256!=fig.Sha256||asset.MediaType!="image/png")return false;}else if(refs.Count!=0)return false;
            if(a.DocumentKind==Open)return l.Example==1&&l.PrintedPage is null&&l.SourceAnswerKind=="no-source-key-published"&&l.Key is null&&p.PrintedKeyLiteral==""&&p.PrintedKeyOrdinal==""&&p.AnswerMode=="exact-independent-authored-no-key"&&AnswerValues([p.ReviewedReferenceAnswer],t.Answer.Accepted,p.ReviewedReferenceAnswer);
            if(l.PrintedPage is null||l.SourceAnswerKind!="printed-official-key"||l.Key is not {} k||k.PrintedPage<=l.PrintedPage||!Rect(k.CropPixelBounds)||!ShaDistinct(k.CropPngSha256,k.CropSamplesSha256,k.PageWitnessSha256)||k.LiteralAccepted is not {Length:>0}||p.AnswerMode!="exact-reviewed-printed-key"||p.PrintedKeyLiteral!=string.Join("; ",k.LiteralAccepted)||p.PrintedKeyOrdinal!=$"number {l.Number}, example {l.Example}, printed key page {k.PrintedPage}")return false;
            return AnswerValues(k.LiteralAccepted,t.Answer.Accepted,p.ReviewedReferenceAnswer);
        }catch(Exception e)when(e is JsonException or InvalidOperationException or ArgumentException or KeyNotFoundException or FormatException or OverflowException or NullReferenceException){return false;}
    }
    internal static bool ValidManifest(PracticeImportManifest m,PracticeSourcePdfDescriptor d,Dictionary<string,PracticeImportAsset> assets)
    {
        if(!IsSource(d))return !Reserved(m);
        var doc=Documents.Single(x=>x.Pdf==d.PdfSha256);if(m.Source.Provider!=Provider||m.Tasks.Length!=doc.Physical||m.OfficialDocumentAliases is not {} aliases||aliases.Length!=doc.Aliases)return false;
        if(aliases.Any(a=>a?.Source is null))return false;var rows=m.Tasks.Concat(aliases.Select(a=>a.Source)).ToArray();if(rows.Length!=d.SourceIndexEntryCount||rows.Any(t=>!ValidTask(d,t,assets))||rows.Select(t=>t.SourceId).Distinct(StringComparer.Ordinal).Count()!=rows.Length||rows.Select(t=>t.UserPdfEvidence!.NativeExample!.LeafIndex).Distinct().Count()!=rows.Length||rows.Select(t=>t.UserPdfEvidence!.NativeOfficial!.SourceRowReviewSha256).Distinct(StringComparer.Ordinal).Count()!=rows.Length)return false;
        return aliases.All(a=>a is not null&&a.Source is not null&&HasPrefix(a.CanonicalSourceId,SourcePrefix)&&!a.CanonicalSourceId.StartsWith(SourcePrefix+d.PdfSha256+":",StringComparison.Ordinal)&&a.CanonicalSourceId!=a.Source.SourceId&&Sha(a.CanonicalReviewSha256)&&a.Mode is "same-key" or "permuted-options-provenance-only")&&aliases.Count(a=>a.Mode=="permuted-options-provenance-only")== doc.PermutedAliases;
    }
    internal sealed record Target(Guid Id,int Revision,string Digest,string Answer,string SourceId,string ManifestDigest,string SourceProofSha,string SourceProof);
    internal static async Task<Target> Resolve(PlatformDbContext db,Guid w,PracticeOfficialPublicAlias a,CancellationToken ct,bool replay=false)
    {
        var target=await db.Database.SqlQuery<Target>($"""SELECT t.id AS "Id",r.revision AS "Revision",r.content_digest AS "Digest",ans.answer::text AS "Answer",t.source_id AS "SourceId",o.manifest_sha256 AS "ManifestDigest",o.source_proof_sha256 AS "SourceProofSha",o.source_proof AS "SourceProof" FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id)=(r.workspace_id,r.task_id) AND r.revision=1 JOIN platform."PracticeTaskAnswers" ans ON (r.workspace_id,r.task_id,r.revision)=(ans.workspace_id,ans.task_id,ans.revision) JOIN platform."PracticeOfficialDocumentOccurrences" o ON (o.workspace_id,o.canonical_task_id,o.canonical_revision)=(r.workspace_id,r.task_id,r.revision) AND o.source_id=t.source_id AND o.mode='physical' AND o.canonical_digest=r.content_digest JOIN platform."PracticeOfficialDocumentBatches" batch ON (batch.workspace_id,batch.manifest_sha256)=(o.workspace_id,o.manifest_sha256) JOIN platform."PracticeImportReceipts" receipt ON (receipt.workspace_id,receipt.provider,receipt.snapshot_id)=(batch.workspace_id,batch.provider,batch.snapshot_id) AND receipt.manifest_digest=batch.manifest_sha256 WHERE t.workspace_id={w} AND t.provider={Provider} AND t.source_id={a.CanonicalSourceId} AND r.exam={a.Source.Exam} AND r.subject={a.Source.Subject} AND r.number={a.Source.Number} AND r.revision=1 AND ({replay} OR t.latest_revision=1)""").SingleOrDefaultAsync(ct);
        Need(target is not null&&target.Id==PracticeImport.StableId(w,Provider,"task",a.CanonicalSourceId)&&Packages.Any(v=>v.Manifest==target.ManifestDigest)&&target.SourceProofSha==target.Digest&&EvidenceSha(target.SourceProof)==target.SourceProofSha,"CANONICAL_STALE");
        var answer=JsonSerializer.Deserialize<PracticeImportAnswer>(target!.Answer,Json);Need(answer is not null&&answer.Kind=="exact"&&SameAnswers(a.Source.Answer,answer)==(a.Mode=="same-key"),"CANONICAL_ANSWER");return target;
    }
    internal static async Task RequireFreshAsync(PlatformDbContext db,Guid w,PracticeImportLoaded x,PracticeSourcePdfDescriptor d,CancellationToken ct)
    {
        RequireApproved(x,d);Need((await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration,StringComparer.Ordinal),"MIGRATION_REQUIRED");var aliases=x.Manifest.OfficialDocumentAliases!;var ids=x.Manifest.Tasks.Select(t=>t.SourceId).Concat(aliases.Select(a=>a.Source.SourceId)).ToArray();
        Need(!await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentOccurrences" WHERE workspace_id={w} AND source_id=ANY({ids}) UNION ALL SELECT 1 FROM platform."PracticeTasks" WHERE workspace_id={w} AND provider={Provider} AND source_id=ANY({ids})) AS "Value" """).SingleAsync(ct),"OCCURRENCE_EXISTS");
        foreach(var a in aliases)await Resolve(db,w,a,ct);
    }
    private static string Evidence(PracticeImportTask t)=>JsonSerializer.Serialize(t,TaskJson);
    private static string EvidenceSha(string evidence)=>Hash(Encoding.UTF8.GetBytes(evidence));
    internal static async Task RecordOccurrencesAsync(PlatformDbContext db,Guid w,PracticeImportLoaded x,CancellationToken ct)
    {
        var m=x.Manifest;var d=PracticeUserPdfProof.Descriptor(m.UserPdfSource)!;await PracticeAuthorialNativeProof.RequireBankAsync(db,w,d,ct);Need(x.RawManifestBytes is {Length:>0 and <=16777216}&&Hash(x.RawManifestBytes)==x.Digest,"MANIFEST_BYTES");await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeOfficialDocumentBatches"(workspace_id,manifest_sha256,provider,snapshot_id,manifest_bytes,created_at) VALUES({w},{x.Digest},{Provider},{m.Source.SnapshotId},{x.RawManifestBytes},{DateTimeOffset.UtcNow})""",ct);
        foreach(var t in m.Tasks){var id=PracticeImport.StableId(w,Provider,"task",t.SourceId);var digest=await db.Database.SqlQuery<string>($"""SELECT r.content_digest AS "Value" FROM platform."PracticeTaskRevisions" r WHERE workspace_id={w} AND task_id={id} AND revision=1""").SingleAsync(ct);await Record(t,id,1,digest,"physical",null);}
        foreach(var a in m.OfficialDocumentAliases!){var c=await Resolve(db,w,a,ct);await Record(a.Source,c.Id,c.Revision,c.Digest,a.Mode,a.CanonicalReviewSha256);if(a.Mode=="same-key")await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year) VALUES({w},{c.Id},{c.Revision},{d.BankId},{a.Source.SourceId},{d.OfficialPublic!.Year})""",ct);}
        async Task Record(PracticeImportTask t,Guid id,int rev,string digest,string mode,string? review){var e=Evidence(t);Need(mode!="physical"||EvidenceSha(e)==digest,"PHYSICAL_DIGEST");await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeOfficialDocumentOccurrences"(workspace_id,source_id,source_pdf_sha256,descriptor_sha256,manifest_sha256,canonical_task_id,canonical_revision,canonical_digest,mode,source_proof,source_proof_sha256,canonical_review_sha256,created_at) VALUES({w},{t.SourceId},{d.PdfSha256},{m.UserPdfSource!.DescriptorSha256},{x.Digest},{id},{rev},{digest},{mode},{e},{EvidenceSha(e)},{review},{DateTimeOffset.UtcNow})""",ct);foreach(var asset in t.Statement.Where(b=>b.Type=="image").Select(b=>b.AssetId!).Distinct(StringComparer.Ordinal))await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeOfficialDocumentOccurrenceAssets"(workspace_id,source_id,asset_id) VALUES({w},{t.SourceId},{asset})""",ct);}
    }
    internal static async Task VerifyReplayAsync(PlatformDbContext db,Guid w,PracticeImportLoaded x,CancellationToken ct)
    {
        var m=x.Manifest;var d=PracticeUserPdfProof.Descriptor(m.UserPdfSource)!;RequireApproved(x,d);Need(x.RawManifestBytes is {Length:>0 and <=16777216}&&Hash(x.RawManifestBytes)==x.Digest&&await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentBatches" WHERE workspace_id={w} AND manifest_sha256={x.Digest} AND provider={Provider} AND snapshot_id={m.Source.SnapshotId} AND manifest_bytes={x.RawManifestBytes}) AS "Value" """).SingleAsync(ct),"REPLAY_MANIFEST");foreach(var t in m.Tasks)await Verify(t,PracticeImport.StableId(w,Provider,"task",t.SourceId),"physical",null);foreach(var a in m.OfficialDocumentAliases!){var target=await Resolve(db,w,a,ct,replay:true);await Verify(a.Source,target.Id,a.Mode,a.CanonicalReviewSha256);}
        async Task Verify(PracticeImportTask t,Guid id,string mode,string? review){var e=Evidence(t);Need(await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentOccurrences" o JOIN platform."PracticeTaskRevisions" r ON (o.workspace_id,o.canonical_task_id,o.canonical_revision)=(r.workspace_id,r.task_id,r.revision) WHERE o.workspace_id={w} AND o.source_id={t.SourceId} AND o.source_pdf_sha256={d.PdfSha256} AND o.descriptor_sha256={m.UserPdfSource!.DescriptorSha256} AND o.manifest_sha256={x.Digest} AND o.canonical_task_id={id} AND o.canonical_revision=1 AND o.canonical_digest=r.content_digest AND o.mode={mode} AND o.source_proof={e} AND o.source_proof_sha256={EvidenceSha(e)} AND o.canonical_review_sha256 IS NOT DISTINCT FROM {review} AND ((o.mode='permuted-options-provenance-only' AND NOT EXISTS(SELECT 1 FROM platform."PracticeTaskBanks" b WHERE b.workspace_id={w} AND b.bank_id={d.BankId} AND b.source_ref={t.SourceId})) OR (o.mode<>'permuted-options-provenance-only' AND EXISTS(SELECT 1 FROM platform."PracticeTaskBanks" b WHERE (b.workspace_id,b.task_id,b.revision)=(o.workspace_id,o.canonical_task_id,o.canonical_revision) AND b.bank_id={d.BankId} AND b.source_ref={t.SourceId} AND b.year={d.OfficialPublic!.Year})))) AS "Value" """).SingleAsync(ct),"REPLAY_MISMATCH");var actual=await db.Database.SqlQuery<string>($"""SELECT asset_id AS "Value" FROM platform."PracticeOfficialDocumentOccurrenceAssets" WHERE workspace_id={w} AND source_id={t.SourceId} ORDER BY asset_id""").ToArrayAsync(ct);Need(actual.SequenceEqual(t.Statement.Where(b=>b.Type=="image").Select(b=>b.AssetId!).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal)),"REPLAY_ASSETS");}
    }
}
