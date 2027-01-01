using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
namespace TestingHosting.Platform.Practice;

// A separately reviewed recovery is not a replay of lost source evidence.
// Exact original descriptor/receipt hashes remain immutable in the source ledger.
// The complete recovered raw manifest is archived atomically so its preimage
// cannot again disappear with a transient execution environment.
internal sealed record PracticeRecoveredSource(string OriginalDescriptorSha256,string RecoveryDescriptorJson,string RecoveryDescriptorSha256);
internal sealed record PracticeRecoveredPhysicalPin(string OriginalReceiptSha256,string CanonicalReviewSha256,PracticePlacementInput Source);
internal static class PracticeSourceRecovery
{
    internal const string Migration="20270101210000_PracticeSourceRecoveryArchives";
    private const string YashPdf="2d630a9bd2ef819d595a988854730541b5fd5875440f1b7c935a728d978980a3";
    private const string FipiPdf="2b12d43cd00b03dfc9755140d6c78276fab8a9c0a3dff2f7483d60dc68711c8c";
    private const string YashDescriptor="1fb114a15311bf28874bf54044e0c2bf4f212ef4fcd63eae29c56444999d61fa";
    private const string FipiDescriptor="34d8a122b22ffa1248e2a2c82f4d5ade3e446f1826872f13752401699af603e9";
    private const string YashPageRoot="c3187b9228dae35dbbb511a16dccb4fff192ea1b9825c2949c2d52dcda2e578d";
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull,UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow};
    private sealed record ApprovedReview(string Archive,string Manifest,string SourceReview,string AliasReview,string Disposition,int Placements,int Variants,int PhysicalPins);
    // Closed until independently verified artifacts are available and reviewed.
    // No HTTP registration mechanism; never accept arbitrary owner-supplied hash.
    private static readonly ApprovedReview[] ApprovedPackages=[new("7ccfb85eb57162daf8696a60751df1cba6ee880370c1c4ee3ecab6e2c48ca35f", "23d3281cdf448476ee4c3fc8d3b1ac8d8528980be7ea26a8cf8412b140e9c720", "88d86d109cbef76e99739142e028b874cb4359dceb9f37c4aa6c79e69bd3e460", "9df1b77eed83b75f4a26e002d13e7b02a21df1011ad55418f535da002ca4a457", "ca9e26de0980db8b6cb8e3df986ac29d61e1aabc9e103b129862f107c9b0b87d", 60, 13, 249)];
    private static bool Sha(string? v)=>PracticeAssetRef.ValidDigest(v);
    private static string Hash(byte[] bytes)=>Convert.ToHexStringLower(SHA256.HashData(bytes));
    private static string OriginalDigest(string sha)=>sha==YashPdf?YashDescriptor:sha==FipiPdf?FipiDescriptor:"";
    private static void Need([System.Diagnostics.CodeAnalysis.DoesNotReturnIf(false)] bool condition,string error)=>PracticeCurriculumPlacement.Need(condition,"RECOVERY_"+error);
    internal static bool Approved(PracticePlacementArchive x)=>x.Manifest.RecoverySources is {Length:>0}&&ApprovedPackages.Any(a=>a.Archive==x.ArchiveSha256&&a.Manifest==x.ManifestSha256&&a.SourceReview==x.Manifest.SourceReviewSha256&&a.AliasReview==x.Manifest.AliasReviewSha256&&a.Disposition==x.Manifest.SourceDispositionSha256&&a.Placements==x.Manifest.Placements?.Length&&a.Variants==x.Manifest.Variants?.Length&&a.PhysicalPins==x.Manifest.Variants?.Sum(v=>v.Pins?.Count(p=>p.Recovery is not null)??0));
    private static PracticeSourcePdfDescriptor Decode(PracticeRecoveredSource s)
    {
        Need(s is not null&&Sha(s.OriginalDescriptorSha256)&&Sha(s.RecoveryDescriptorSha256)&&s.RecoveryDescriptorJson is {Length:>0 and <=65536}&&
            Hash(Encoding.UTF8.GetBytes(s.RecoveryDescriptorJson))==s.RecoveryDescriptorSha256,"DESCRIPTOR");
        try{
            using var doc=JsonDocument.Parse(s.RecoveryDescriptorJson,new JsonDocumentOptions{MaxDepth=8});
            Need(doc.RootElement.ValueKind==JsonValueKind.Object&&doc.RootElement.EnumerateObject().Select(p=>p.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count()==doc.RootElement.EnumerateObject().Count(),"DESCRIPTOR");
            var d=doc.RootElement.Deserialize<PracticeSourcePdfDescriptor>(Json);
            Need(d is {IsValid:true}&&OriginalDigest(d.PdfSha256)==s.OriginalDescriptorSha256&&s.RecoveryDescriptorSha256!=s.OriginalDescriptorSha256,"DESCRIPTOR");
            return d!;
        }catch(JsonException){throw new PracticeImportRejected("PRACTICE_PLACEMENT_RECOVERY_DESCRIPTOR");}
    }
    internal static void ValidateManifest(PracticePlacementArchive x)
    {
        var m=x.Manifest;var rows=m.Placements??[];var variants=m.Variants??[];
        var pins=variants.Where(v=>v is not null).SelectMany(v=>v.Pins??[]).Where(p=>p?.Recovery is not null).ToArray();
        if(m.RecoverySources is null){Need(pins.Length==0&&rows.All(p=>p?.SourceProof?.RecoveryDescriptorSha256 is null&&p?.SourceProof?.RecoveryManualDiscrepancy is null),"UNREVIEWED");return;}
        Need(Approved(x)&&m.RecoverySources is {Length:2}&&x.RawManifestBytes is {Length:>0}&&x.RawManifestBytes.Length<=PracticeOwnerImportEndpoints.MaxManifestBytes&&Hash(x.RawManifestBytes)==x.ManifestSha256&&x.RawArchiveBytes is {Length:>0}&&x.RawArchiveBytes.Length<=PracticeOwnerImportEndpoints.MaxZipBytes&&Hash(x.RawArchiveBytes)==x.ArchiveSha256&&rows.All(p=>p is not null)&&variants.All(v=>v is not null&&v.Pins is not null&&v.Pins.All(p=>p is not null)),"UNREVIEWED");
        var ds=new Dictionary<string,PracticeRecoveredSource>(StringComparer.Ordinal);
        foreach(var s in m.RecoverySources){var d=Decode(s);Need(ds.TryAdd(d.PdfSha256,s),"DESCRIPTOR");}
        Need(ds.ContainsKey(YashPdf)&&ds.ContainsKey(FipiPdf),"DESCRIPTOR");
        void Check(PracticePlacementInput p)
        {
            Need(p is not null&&ds.TryGetValue(p.SourcePdfSha256,out var s)&&p.DescriptorSha256==s!.OriginalDescriptorSha256&&p.SourceProof?.RecoveryDescriptorSha256==s.RecoveryDescriptorSha256&&Sha(p.SourceProof.SourceRowReviewSha256),"DESCRIPTOR");
        }
        foreach(var p in rows)Check(p);
        var placed=rows.Select(p=>p.SourceId).ToHashSet(StringComparer.Ordinal);
        var physical=new HashSet<string>(StringComparer.Ordinal);
        foreach(var v in variants){Need(ds.TryGetValue(v.SourcePdfSha256,out var s)&&v.SourcePdfSha256==YashPdf&&v.DescriptorSha256==s!.OriginalDescriptorSha256,"DESCRIPTOR");foreach(var pin in v.Pins){
            if(placed.Contains(pin.SourceId)){Need(pin.Recovery is null&&pin.CanonicalEvidence is null&&pin.AdmittedSourceManifestSha256 is null,"PIN");continue;}
            Need(pin.Recovery is {},"PIN");var r=pin.Recovery!;Check(r.Source);var refs=new HashSet<string>(StringComparer.Ordinal);
            Need(physical.Add(pin.SourceId)&&Sha(r.OriginalReceiptSha256)&&Sha(r.CanonicalReviewSha256)&&new[]{r.OriginalReceiptSha256,r.CanonicalReviewSha256,r.Source.SourceProof.SourceRowReviewSha256}.Distinct(StringComparer.Ordinal).Count()==3&&pin.CanonicalEvidence is null&&pin.AdmittedSourceManifestSha256 is null&&r.Source.SourceId==pin.SourceId&&r.Source.Number==pin.Number&&r.Source.VariantNumber==v.VariantNumber&&r.Source.ExampleNumber is null&&r.Source.SourcePdfSha256==v.SourcePdfSha256&&r.Source.BankId==v.BankId&&r.Source.Exam==v.Exam&&r.Source.Subject==v.Subject&&r.Source.Canonical is {Id:not null,Revision:1,Provider:PracticeUserPdfProof.Provider}&&r.Source.Canonical.SourceId==pin.SourceId&&Sha(r.Source.Canonical.ContentDigest)&&Sha(r.Source.Canonical.StatementExactDigest)&&Sha(r.Source.Canonical.ReadingCandidateDigest)&&Sha(r.Source.Canonical.FigureByteRefDigest)&&r.Source.Canonical.AdmittedSourceEvidence is null&&r.Source.Canonical.AdmittedSourceManifestSha256 is null&&r.Source.Statement is {Length:>0}&&PracticeImport.Blocks(r.Source.Statement,refs)&&r.Source.Statement.All(b=>b.Type is "text" or "math" or "image"),"PIN");
        }}
    }
    internal static async Task<PracticeSourcePdfDescriptor> ResolveDescriptor(PracticePlacementArchive x,PracticeSourcePdfDescriptor original,string originalDigest,Guid w,IPracticeSourcePdfStore? store,CancellationToken ct)
    {
        if(x.Manifest.RecoverySources is null)return original;
        Need(Approved(x)&&store is not null&&OriginalDigest(original.PdfSha256)==originalDigest,"UNREVIEWED");
        var s=x.Manifest.RecoverySources.SingleOrDefault(r=>Decode(r).PdfSha256==original.PdfSha256);Need(s is not null&&s.OriginalDescriptorSha256==originalDigest,"DESCRIPTOR");var d=Decode(s!);
        Need(d.Schema==original.Schema&&d.PdfSha256==original.PdfSha256&&d.PdfBytes==original.PdfBytes&&d.PhysicalPages==original.PhysicalPages&&d.SourceKind==original.SourceKind&&d.Representation==original.Representation&&d.Title==original.Title&&d.Edition==original.Edition&&d.Author==original.Author&&d.Publisher==original.Publisher&&d.Exam==original.Exam&&d.Subject==original.Subject&&d.SourceIndexKind==original.SourceIndexKind&&d.SourceIndexEntryCount==original.SourceIndexEntryCount&&d.SourceKeyIndexEntryCount==original.SourceKeyIndexEntryCount&&d.OfficialFipiPerCardIdentityVerified==original.OfficialFipiPerCardIdentityVerified&&
            d.IndependentSourceReviewSha256!=original.IndependentSourceReviewSha256&&(d.PdfSha256!=YashPdf||d.SourceIndexRootSha256==YashPageRoot&&original.SourceIndexRootSha256==YashPageRoot),"SOURCE_IDENTITY");
        Need(await store!.ReadVerifiedAsync(new PracticeSourcePdfRef(w,d.PdfSha256,d.PdfBytes),ct),"ORIGINAL_BYTES");
        return d;
    }
    internal static bool ExpectedNumericKeys(PracticePlacementSourceProof proof,out HashSet<decimal> expected)
    {
        expected=[];if(!PracticeCurriculumPlacement.Numeric(proof.ReviewedReferenceAnswer,out var computed))return false;
        if(proof.PrintedKeyLiteral is null){expected.Add(computed);return true;}
        var values=proof.PrintedKeyLiteral.Split(';');if(values.Length is <1 or >5)return false;
        foreach(var value in values){if(!PracticeCurriculumPlacement.Numeric(value.Trim(),out var n)||!expected.Add(n))return false;}return expected.Contains(computed);
    }
    internal static bool RecoveredNumericMatch(PracticePlacementSourceProof proof,string json)
    {
        try{if(!ExpectedNumericKeys(proof,out var expected))return false;using var doc=JsonDocument.Parse(json);var a=doc.RootElement.GetProperty("accepted").EnumerateArray().Select(v=>v.GetString()!).ToArray();if(a.Length is <1 or >20)return false;var actual=new HashSet<decimal>();foreach(var value in a){if(!PracticeCurriculumPlacement.Numeric(value,out var n)||!expected.Contains(n))return false;actual.Add(n);}return expected.SetEquals(actual);}
        catch(Exception e)when(e is JsonException or InvalidOperationException or KeyNotFoundException or ArgumentNullException){return false;}
    }
    internal static async Task VerifyPhysical(PracticePlacementArchive x,PlatformDbContext db,Guid w,PracticePlacementVariantInput variant,PracticePlacementVariantPin pin,PracticeRecoveredPhysicalPin recovered,PracticeSourcePdfDescriptor source,Guid id,int rev,string digest,string answer,string answerKind,CancellationToken ct)
    {
        var p=recovered.Source;Need(Approved(x)&&rev==1&&id==PracticeImport.StableId(w,PracticeUserPdfProof.Provider,"task",pin.SourceId)&&p.Canonical.Id==id&&p.Canonical.ContentDigest==digest&&p.AnswerKind==answerKind&&p.Number==pin.Number&&p.SourceId==pin.SourceId&&p.VariantNumber==variant.VariantNumber&&p.SourcePdfSha256==source.PdfSha256&&p.BankId==source.BankId,"PIN");
        var key=$"{id:D}:{rev}:{pin.SourceId}";
        Need(await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" receipt JOIN platform."PracticeTaskBanks" membership ON membership.workspace_id=receipt.workspace_id WHERE receipt.workspace_id={w} AND receipt.provider={PracticeUserPdfProof.ReceiptProvider} AND receipt.snapshot_id={key} AND receipt.manifest_digest={recovered.OriginalReceiptSha256} AND membership.task_id={id} AND membership.revision={rev} AND membership.bank_id={source.BankId} AND membership.source_ref={pin.SourceId}) AS "Value" """).SingleAsync(ct),"ORIGINAL_RECEIPT");
        Need(PracticeUserPdfProof.ValidPlacementSource(source,p,true,true),"SOURCE_PROOF");
        if(answerKind=="exact")Need(RecoveredNumericMatch(p.SourceProof,answer),"ANSWER");
        else Need(answerKind=="manual"&&p.Number>=14,"ANSWER");
    }
    private sealed record ArchiveRow(string ArchiveSha256,byte[] ArchiveBytes,string ManifestSha256,byte[] ManifestBytes,string SourceReviewSha256,string AliasReviewSha256,string DispositionSha256);
    internal static async Task VerifyArchiveState(PlatformDbContext db,Guid w,PracticePlacementArchive x,bool replay,CancellationToken ct)
    {
        if(x.Manifest.RecoverySources is null)return;
        Need(Approved(x)&&(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration,StringComparer.Ordinal),"ARCHIVE");
        var a=await db.Database.SqlQuery<ArchiveRow>($"""SELECT archive_sha256 AS "ArchiveSha256",archive_bytes AS "ArchiveBytes",manifest_sha256 AS "ManifestSha256",manifest_bytes AS "ManifestBytes",source_review_sha256 AS "SourceReviewSha256",alias_review_sha256 AS "AliasReviewSha256",disposition_sha256 AS "DispositionSha256" FROM platform."PracticeSourceRecoveryArchives" WHERE workspace_id={w} AND snapshot_id={x.Manifest.SnapshotId}""").SingleOrDefaultAsync(ct);
        Need(!replay&&a is null||replay&&a is not null&&a.ArchiveSha256==x.ArchiveSha256&&Hash(a.ArchiveBytes)==x.ArchiveSha256&&a.ArchiveBytes.AsSpan().SequenceEqual(x.RawArchiveBytes!)&&a.ManifestSha256==x.ManifestSha256&&Hash(a.ManifestBytes)==x.ManifestSha256&&a.ManifestBytes.AsSpan().SequenceEqual(x.RawManifestBytes!)&&a.SourceReviewSha256==x.Manifest.SourceReviewSha256&&a.AliasReviewSha256==x.Manifest.AliasReviewSha256&&a.DispositionSha256==x.Manifest.SourceDispositionSha256,"ARCHIVE");
    }
    internal static async Task ArchiveAsync(PlatformDbContext db,Guid w,PracticePlacementArchive x,TimeProvider clock,CancellationToken ct)
    {
        if(x.Manifest.RecoverySources is null)return;
        Need(Approved(x)&&x.RawManifestBytes is {Length:>0}&&Hash(x.RawManifestBytes)==x.ManifestSha256&&x.RawArchiveBytes is {Length:>0}&&Hash(x.RawArchiveBytes)==x.ArchiveSha256,"ARCHIVE");
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeSourceRecoveryArchives"(workspace_id,provider,snapshot_id,archive_sha256,archive_bytes,manifest_sha256,manifest_bytes,source_review_sha256,alias_review_sha256,disposition_sha256,created_at) VALUES({w},{PracticeCurriculumPlacement.Provider},{x.Manifest.SnapshotId},{x.ArchiveSha256},{x.RawArchiveBytes},{x.ManifestSha256},{x.RawManifestBytes},{x.Manifest.SourceReviewSha256},{x.Manifest.AliasReviewSha256},{x.Manifest.SourceDispositionSha256},{clock.GetUtcNow()})""",ct);
    }
}
