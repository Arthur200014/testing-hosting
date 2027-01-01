using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
namespace TestingHosting.Platform.Practice;
// A separately reviewed user-held project, not a final official KIM. The
// closed reviewed manifests pin native transcription and geometry; Merkle
// leaves pin the actual original physical regions and source grading.
internal static class PracticeOgeProjectProof
{
    internal const string IndexKind="native-oge-project-v1",Pdf="4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44",Group="fipi-oge-project-2027-shared-tyres-175-70-R12",DescriptorSha="a4acb96467d783a18dd29bdf64470357b1f9f47e81d34be07267181d28ff17f5",NewManifest="cf281acff591f389e9bbd60bde4fa3715695fc55e23e67e458b3bccdb278ef1e",PlacementManifest="69d75a21e5dcdf3028027ed85c8f5a177a24bdda253f974aa6607100202a0da2",Review="58397f38b46e95274385130f211d3f2dfb79c3885bb82906500cd34165bdcf72";
    internal const string GraphAsset="d25cc60b2e22b5fde57b017b439298725b6b2c8f0ae7912b5ed0b40fb2938b73";
    internal const string NewSourceId="user-pdf:"+Pdf+":position:4:example:1";
    internal static Task<bool> Pending(PlatformDbContext db,Guid w,Guid id,CancellationToken ct)=>id!=PracticeImport.StableId(w,PracticeUserPdfProof.Provider,"task",NewSourceId)?Task.FromResult(false):db.Database.SqlQuery<bool>($"""SELECT NOT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={PracticeCurriculumPlacement.Provider} AND snapshot_id={"oge-project-2027-placement24-variant1-reviewed-v1"} AND manifest_digest={PlacementManifest}) AS "Value" """).SingleAsync(ct);
    internal static bool IsTrack(string exam,string subject)=>exam=="ОГЭ"&&subject=="Математика";
    internal static bool IsSource(PracticeSourcePdfDescriptor d)=>IsTrack(d.Exam,d.Subject)&&d.SourceIndexKind==IndexKind;
    internal static bool Approved(PracticePlacementArchive x)=>x.ManifestSha256==PlacementManifest&&x.Manifest.SourceReviewSha256==Review;
    internal static bool ValidManifest(PracticeImportLoaded x,PracticeSourcePdfDescriptor d)=>!IsSource(d)||x.Digest==NewManifest&&x.Manifest.UserPdfSource?.DescriptorSha256==DescriptorSha&&x.Manifest.Tasks is [{ Number:4 }];
    private static bool Sha(string? v)=>PracticeAssetRef.ValidDigest(v);
    private static bool Witness(JsonElement w,PracticeSourcePdfDescriptor d)=>w.GetProperty("physicalPdfPage").GetInt32() is int p&&p>=1&&p<=d.PhysicalPages&&w.GetProperty("rotation").GetInt32() is 0 or 90 or 180 or 270&&w.GetProperty("renderedCropPt").GetArrayLength()==4&&w.GetProperty("pixelDimensions").EnumerateArray().All(v=>v.GetInt32() is >0 and <=12000)&&Sha(w.GetProperty("glyphSpanSha256").GetString())&&Sha(w.GetProperty("cropSamplesSha256").GetString())&&Sha(w.GetProperty("cropPngSha256").GetString());
    private static bool Leaf(PracticeSourcePdfDescriptor d,PracticeUserPdfLeaf? proof,int number,int printedPage,string? group,int? position,string literal,string ordinal,string reference,PracticeImportBlock[] blocks,out JsonElement r)
    {
        r=default;if(!IsSource(d)||d.PdfSha256!=Pdf||d.SourceIndexEntryCount!=25||proof is null||proof.LeafIndex!=number-1||!PracticeUserPdfProof.Inclusion(d,proof))return false;
        using var doc=JsonDocument.Parse(proof.LeafJson);r=doc.RootElement.Clone();if(r.GetProperty("schema").GetString()!="tas-user-native-oge-project-leaf-v1"||r.GetProperty("sourcePdfSha256").GetString()!=d.PdfSha256||r.GetProperty("number").GetInt32()!=number||r.GetProperty("example").GetInt32()!=1||r.GetProperty("printedPage").GetInt32()!=printedPage||!Witness(r.GetProperty("statement"),d)||!Sha(r.GetProperty("nativeStatementSha256").GetString())||!Sha(r.GetProperty("sourceRowReviewSha256").GetString()))return false;
        var a=r.GetProperty("answer");if(a.GetProperty("literal").GetString()!=literal||a.GetProperty("maxPoints").GetInt32()!=(number<=19?1:2)||!Witness(a.GetProperty("witness"),d)||ordinal!=$"printed position {number}, example 1"+(number>=20?": worked answer/criteria":""))return false;
        if(number<=19&&(a.GetProperty("kind").GetString()!="printedKeyTableCell"||a.GetProperty("ordinal").GetInt32()!=number||!PracticeCurriculumPlacement.Numeric(literal,out var l)||!PracticeCurriculumPlacement.Numeric(reference,out var c)||l!=c))return false;
        if(number>=20&&(a.GetProperty("kind").GetString()!="workedSourcePageWitness"||a.GetProperty("ordinal").ValueKind!=JsonValueKind.Null))return false;
        var refs=new HashSet<string>(StringComparer.Ordinal);bool Figure(JsonElement f){var id=f.GetProperty("assetSha256").GetString();var witness=f.GetProperty("witness");return Sha(id)&&Witness(witness,d)&&id==witness.GetProperty("cropPngSha256").GetString()&&refs.Add(id!);}
        var g=r.GetProperty("group");if(number<=5){if(g.ValueKind!=JsonValueKind.Object||group!=Group||position!=number||g.GetProperty("id").GetString()!=group||!g.GetProperty("positions").EnumerateArray().Select(v=>v.GetInt32()).SequenceEqual(Enumerable.Range(1,5))||!Witness(g.GetProperty("stem"),d)||!Sha(g.GetProperty("nativeSharedStatementSha256").GetString())||!g.GetProperty("figures").EnumerateArray().All(Figure))return false;}
        else if(g.ValueKind!=JsonValueKind.Null||group is not null||position is not null)return false;
        var f=r.GetProperty("figure");if(f.ValueKind!=JsonValueKind.Null&&!Figure(f))return false;
        return refs.SetEquals(blocks.Where(b=>b.Type=="image").Select(b=>b.AssetId!));
    }
    internal static bool ValidTask(PracticeSourcePdfDescriptor d,PracticeImportTask t,Dictionary<string,PracticeImportAsset> assets)
    {
        try{var p=t.UserPdfEvidence;if(p is null||t.Number!=4||t.Exam!=d.Exam||t.Subject!=d.Subject||t.SourceId!=$"user-pdf:{d.PdfSha256}:position:4:example:1"||t.SourceUrl is not null||t.PdfEvidence is not null||t.AuthorPdfEvidence is not null||t.AuthorCorpusEvidence is not null||t.Classifications is {Length:>0}||t.Solutions.Length==0||p.Schema!=PracticeUserPdfProof.Schema||p.Example!=1||p.Variant is not null||p.StatementScan is not null||p.AnswerScan is not null||p.ScanKeyVariant is not null||p.SourceWorkedSolutionPages is not null||p.NativeWrittenReview is not null||p.SourceConflictReason is not null||p.AnswerMode!="exact-reviewed-printed-key"||p.SolutionAttribution!="TAS-authored"||t.Answer.Kind!="exact"||t.Answer.Accepted is not {Length:>0}||t.Answer.Choices is {Length:>0}||t.Answer.Spec is not null||t.Answer.AcceptedTables is not null||t.Memberships is not [var bank]||bank.BankId!=d.BankId||bank.Title!=d.Title||bank.SourceRef!=t.SourceId||bank.Year is not null)return false;
        if(!Leaf(d,p.NativeExample,4,p.PrintedBookPage,t.StimulusId,t.Position,p.PrintedKeyLiteral,p.PrintedKeyOrdinal,p.ReviewedReferenceAnswer,t.Statement,out _))return false;
        var refs=t.Statement.Where(b=>b.Type=="image").Select(b=>b.AssetId!).ToHashSet(StringComparer.Ordinal);return PracticeCurriculumPlacement.Numeric(p.ReviewedReferenceAnswer,out var expected)&&t.Answer.Accepted.All(v=>PracticeCurriculumPlacement.Numeric(v,out var c)&&c==expected)&&p.Figures is not null&&p.Figures.Length==refs.Count&&refs.SetEquals(p.Figures.Select(f=>f.AssetId))&&p.Figures.All(f=>assets.TryGetValue(f.AssetId,out var m)&&m.Bytes==f.AssetBytes&&m.MediaType=="image/png"&&f.ScanCrop is null&&f.NativeBboxPt is null&&f.NativeImageOccurrences is null&&f.NativeDrawingIndices is null&&f.NativeGeometryReviewSha256 is null)&&!t.Solutions.SelectMany(s=>s.Blocks).Any(b=>b.Type=="image");}
        catch(Exception e)when(e is JsonException or InvalidOperationException or ArgumentException or KeyNotFoundException or FormatException or OverflowException){return false;}
    }
    internal static bool ValidPlacement(PracticeSourcePdfDescriptor d,PracticePlacementInput p,bool reviewed)
    {
        try{var s=p.SourceProof;return reviewed&&p.ExampleNumber==1&&p.VariantNumber is null&&p.Number!=4&&p.Exam==d.Exam&&p.Subject==d.Subject&&s.StatementScan is null&&s.AnswerScan is null&&s.ScanKeyVariant is null&&s.NativeWrittenRegions is null&&s.SourceFigure is null&&s.PrintedKeyLiteral is not null&&s.PrintedKeyOrdinal is not null&&s.MaximumPoints==(p.Number<=19?1:2)&&Leaf(d,s.NativeExample,p.Number,p.PrintedPage,p.StimulusId,p.StimulusPosition,s.PrintedKeyLiteral,s.PrintedKeyOrdinal,s.ReviewedReferenceAnswer,p.Statement,out var r)&&s.SourceRowReviewSha256==r.GetProperty("sourceRowReviewSha256").GetString()&&(p.Number<=19?p.Solutions is null:p.Solutions is {Length:2});}
        catch(Exception e)when(e is JsonException or InvalidOperationException or ArgumentException or KeyNotFoundException or FormatException or OverflowException){return false;}
    }
}
