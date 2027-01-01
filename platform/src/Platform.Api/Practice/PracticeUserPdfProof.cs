using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// The original PDF is registered in the private source ledger first. Source
// page/example leaves prove which original physical material was reviewed;
// OCR/transcription and mathematical correctness remain explicit independent
// review of the exact native manifest, not a server OCR or official-bank claim.
internal sealed record PracticeImportUserPdfSource(string DescriptorJson,string DescriptorSha256,string SourceDraftSha256,string SourceEvidenceSha256,string IndependentReviewSha256,string Reviewer,string IndependentReviewer,string? SecondIndependentReviewer=null,string? SecondIndependentReviewSha256=null);
internal sealed record PracticeUserPdfLeaf(string LeafJson,int LeafIndex,string[] Siblings);
internal sealed record PracticeUserPdfScanCrop(PracticeUserPdfLeaf Page,int PhysicalPdfPage,int PageXref,string SourceRawImageSha256,string SourceDecodedImageSha256,double[] BboxPt,decimal RasterScale,string CropSamplesSha256,string CropPngSha256,int[] PixelDimensions,string? RenderedPngSha256=null);
internal sealed record PracticeUserPdfFigure(string AssetId,int AssetBytes,PracticeUserPdfScanCrop? ScanCrop=null,double[]? NativeBboxPt=null,int[]? NativeImageOccurrences=null,int[]? NativeDrawingIndices=null,string? NativeGeometryReviewSha256=null);
internal sealed record PracticeUserPdfNativeWrittenRegion(int PhysicalPdfPage,int PrintedPage,double[] BboxPt,string SourceRawTextSha256,string SourceRenderedSamplesSha256,string SourceRenderedPngSha256,int[] PixelDimensions);
internal sealed record PracticeUserPdfNativeWrittenReview(string ProofSha256,string SourceAnchorGlyphSha256,int MaximumPoints,PracticeUserPdfNativeWrittenRegion[] Regions);
internal sealed record PracticeImportUserPdfEvidence(string Schema,int? Variant,int? Example,int PrintedBookPage,PracticeUserPdfScanCrop? StatementScan,PracticeUserPdfScanCrop? AnswerScan,PracticeUserPdfLeaf? NativeExample,
    string PrintedKeyLiteral,string PrintedKeyOrdinal,string AnswerMode,string ReviewedReferenceAnswer,string SolutionAttribution,PracticeUserPdfFigure[] Figures,
    PracticeUserPdfLeaf[]? SourceWorkedSolutionPages=null,string? SourceConflictReason=null,PracticeUserPdfLeaf? ScanKeyVariant=null,PracticeUserPdfNativeWrittenReview? NativeWrittenReview=null,PracticeAuthorialNativeEvidence? NativeAuthorial=null,PracticeOfficialPublicEvidence? NativeOfficial=null);
internal static class PracticeUserPdfProof
{
    internal const string Provider="user-provided-pdf", Schema="reviewed-user-source-task-v1", RegistrationProvider="tas-bank-metadata-user-source-batch-v1", ReceiptProvider="tas-bank-metadata-user-source-task-v1";
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull,UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow};
    private static bool Sha(string? v)=>PracticeAssetRef.ValidDigest(v);
    private static string Hash(string v)=>Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(v)));
    private static bool Text(string? v,int max)=>v is {Length:>0}&&v.Length<=max&&v==v.Trim()&&!v.Any(char.IsControl);
    private static string Digest(object o)=>PracticeEndpoints.Digest(JsonSerializer.Serialize(o,Json));
    private static void Need(bool b,string code){if(!b)throw new PracticeImportRejected("PRACTICE_USER_SOURCE_"+code);}
    internal static bool IsUser(PracticeImportManifest m)=>m.Source.Provider==Provider||m.Source.Provider==PracticeOfficialPublicProof.Provider;
    private static bool Reserved(PracticeImportManifest m)=>PracticeOfficialPublicProof.Reserved(m)||string.Equals(m.Source.Provider,PracticeCurriculumPlacement.Provider,StringComparison.OrdinalIgnoreCase)||string.Equals(m.Source.Provider,Provider,StringComparison.OrdinalIgnoreCase)||m.UserPdfSource is not null||m.Tasks.Any(t=>t is not null&&(t.UserPdfEvidence is not null||t.SourceId?.StartsWith("user-pdf:",StringComparison.OrdinalIgnoreCase)==true||t.Memberships?.Any(b=>b?.BankId?.StartsWith("user-pdf-sha256:",StringComparison.OrdinalIgnoreCase)==true)==true))||m.Variants.Any(v=>v?.BankId?.StartsWith("user-pdf-sha256:",StringComparison.OrdinalIgnoreCase)==true||v?.SourceId?.StartsWith("user-pdf:",StringComparison.OrdinalIgnoreCase)==true)||m.Skills.Any(v=>v?.SourceId?.StartsWith("user-pdf:",StringComparison.OrdinalIgnoreCase)==true);
    internal static PracticeSourcePdfDescriptor? Descriptor(PracticeImportUserPdfSource? p)
    {
        if(p is null||p.DescriptorJson is not {Length:>0 and <=65536}||!Sha(p.DescriptorSha256)||Hash(p.DescriptorJson)!=p.DescriptorSha256||!Sha(p.SourceDraftSha256)||!Sha(p.SourceEvidenceSha256)||!Sha(p.IndependentReviewSha256)||new[]{p.DescriptorSha256,p.SourceDraftSha256,p.SourceEvidenceSha256,p.IndependentReviewSha256}.Distinct(StringComparer.Ordinal).Count()!=4||!Text(p.Reviewer,120)||!Text(p.IndependentReviewer,120)||string.Equals(p.Reviewer,p.IndependentReviewer,StringComparison.OrdinalIgnoreCase))return null;
        try{using var doc=JsonDocument.Parse(p.DescriptorJson,new JsonDocumentOptions{MaxDepth=8});if(doc.RootElement.ValueKind!=JsonValueKind.Object||doc.RootElement.EnumerateObject().Select(x=>x.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count()!=doc.RootElement.EnumerateObject().Count())return null;
            var d=JsonSerializer.Deserialize<PracticeSourcePdfDescriptor>(p.DescriptorJson,Json);if((p.SecondIndependentReviewer is null)!=(p.SecondIndependentReviewSha256 is null)||p.SecondIndependentReviewer is not null&&(!Text(p.SecondIndependentReviewer,120)||!Sha(p.SecondIndependentReviewSha256)||string.Equals(p.SecondIndependentReviewer,p.Reviewer,StringComparison.OrdinalIgnoreCase)||string.Equals(p.SecondIndependentReviewer,p.IndependentReviewer,StringComparison.OrdinalIgnoreCase)||new[]{p.DescriptorSha256,p.SourceDraftSha256,p.SourceEvidenceSha256,p.IndependentReviewSha256,p.SecondIndependentReviewSha256}.Distinct(StringComparer.Ordinal).Count()!=5))return null;
            return d?.IsValid==true&&(!PracticeOfficialPublicProof.IsSource(d)||PracticeOfficialPublicProof.ApprovedDescriptor(d,p.DescriptorSha256))?d:null;
        }catch(JsonException){return null;}
    }
    private static byte[] Node(byte tag,byte[] a,byte[]? b=null){var bytes=new byte[1+a.Length+(b?.Length??0)];bytes[0]=tag;a.CopyTo(bytes,1);if(b is not null)b.CopyTo(bytes,1+a.Length);return SHA256.HashData(bytes);}
    internal static bool Inclusion(PracticeSourcePdfDescriptor d,PracticeUserPdfLeaf p)
    {
        if(p is null||p.LeafJson is not {Length:>0 and <=262144}||p.LeafIndex<0||p.LeafIndex>=d.SourceIndexEntryCount||p.Siblings is null||p.Siblings.Length>16||p.Siblings.Any(x=>!Sha(x)))return false;
        var k=p.LeafIndex;var n=d.SourceIndexEntryCount;byte tag=d.SourceIndexKind=="scan-page-image-v1"?(byte)0x40:(byte)0x42;var h=Node(tag,Encoding.UTF8.GetBytes(p.LeafJson));
        foreach(var s in p.Siblings){if(n<=1)return false;var other=Convert.FromHexString(s);if(k%2==0){if(k+1>=n&&!h.SequenceEqual(other))return false;h=Node((byte)(tag+1),h,other);}else h=Node((byte)(tag+1),other,h);k/=2;n=(n+1)/2;}
        return n==1&&Convert.ToHexStringLower(h)==d.SourceIndexRootSha256;
    }
    private static bool KeyInclusion(PracticeSourcePdfDescriptor d,PracticeUserPdfLeaf p)
    {
        if(d.SourceKeyIndexEntryCount is not { } n||d.SourceKeyIndexRootSha256 is null||p is null||p.LeafJson is not {Length:>0 and <=262144}||p.LeafIndex<0||p.LeafIndex>=n||p.Siblings is null||p.Siblings.Length>16||p.Siblings.Any(x=>!Sha(x)))return false;
        var k=p.LeafIndex;var h=Node(0x44,Encoding.UTF8.GetBytes(p.LeafJson));foreach(var s in p.Siblings){if(n<=1)return false;var other=Convert.FromHexString(s);if(k%2==0){if(k+1>=n&&!h.SequenceEqual(other))return false;h=Node(0x45,h,other);}else h=Node(0x45,other,h);k/=2;n=(n+1)/2;}return n==1&&Convert.ToHexStringLower(h)==d.SourceKeyIndexRootSha256;
    }
    private static bool ScanKey(PracticeSourcePdfDescriptor d,PracticeImportUserPdfEvidence p,PracticeImportTask t,bool noKey)
    {
        if(p.ScanKeyVariant is not {} proof||p.Variant is not {} variant||proof.LeafIndex!=variant-1||!KeyInclusion(d,proof))return false;
        using var doc=JsonDocument.Parse(proof.LeafJson,new JsonDocumentOptions{MaxDepth=20});var l=doc.RootElement;
        if(l.GetProperty("schema").GetString()!="tas-user-source-key-variant-v1"||l.GetProperty("sourcePdfSha256").GetString()!=d.PdfSha256||l.GetProperty("variant").GetInt32()!=variant)return false;
        if(noKey)return l.GetProperty("status").GetString()=="absent-or-occluded-in-provided-scan"&&l.GetProperty("row").ValueKind==JsonValueKind.Null&&p.AnswerScan is null&&p.PrintedKeyLiteral==""&&p.PrintedKeyOrdinal=="";
        if(l.GetProperty("status").GetString()!="printed"||p.AnswerScan is not {} answer||!Scan(d,answer)||answer.RenderedPngSha256 is not null)return false;
        var row=l.GetProperty("row");if(row.GetProperty("variantNumber").GetInt32()!=variant||row.GetProperty("physicalPdfPage").GetInt32()!=answer.PhysicalPdfPage)return false;
        var cells=row.GetProperty("answerCells").EnumerateArray().Where(a=>a.GetProperty("printedTaskNumber").GetInt32()==t.Number).ToArray();if(cells.Length!=1)return false;var c=cells[0];var crop=Rect(c.GetProperty("conservativeCellCropPdfPoints"));
        if(c.GetProperty("sourcePhysicalPdfPage").GetInt32()!=answer.PhysicalPdfPage||c.GetProperty("cellLocator").GetString()!=p.PrintedKeyOrdinal||!answer.BboxPt.SequenceEqual(crop))return false;
        var literal=c.GetProperty("printedAnswerTranscription").GetString();var status=c.GetProperty("status").GetString();
        return p.AnswerMode=="manual-reviewed-source-conflict"?status=="held-source-operator-discrepancy"&&literal?.StartsWith(p.PrintedKeyLiteral+" (",StringComparison.Ordinal)==true:status=="legible-visually-transcribed"&&literal==p.PrintedKeyLiteral;
    }
    // Recovery-only key leaf: the original registered page tree is unchanged.
    // New reviewed key tree can prove a *specific* occluded cell without falsely
    // marking other visible cells in the same variant as absent.
    private static bool RecoveredScanKey(PracticeSourcePdfDescriptor d,PracticeImportUserPdfEvidence p,PracticeImportTask t,bool noKey)
    {
        if(p.ScanKeyVariant is not {} proof||p.Variant is not {} variant||proof.LeafIndex!=variant-1||!KeyInclusion(d,proof))return false;
        using var doc=JsonDocument.Parse(proof.LeafJson,new JsonDocumentOptions{MaxDepth=20});var l=doc.RootElement;
        if(l.GetProperty("schema").GetString()!="tas-user-source-key-variant-v1"||l.GetProperty("sourcePdfSha256").GetString()!=d.PdfSha256||l.GetProperty("variant").GetInt32()!=variant)return false;
        const string absent="absent-or-occluded-in-provided-scan";
        var status=l.GetProperty("status").GetString();var row=l.GetProperty("row");
        if(status==absent)return noKey&&row.ValueKind==JsonValueKind.Null&&p.AnswerScan is null&&p.PrintedKeyLiteral==""&&p.PrintedKeyOrdinal=="";
        if(status is not ("printed" or "partially-occluded-in-provided-scan")||row.GetProperty("variantNumber").GetInt32()!=variant||row.GetProperty("physicalPdfPage").GetInt32() is <1||row.GetProperty("physicalPdfPage").GetInt32()>d.PhysicalPages)return false;
        var cells=row.GetProperty("answerCells").EnumerateArray().Where(a=>a.GetProperty("printedTaskNumber").GetInt32()==t.Number).ToArray();if(cells.Length!=1)return false;var c=cells[0];
        if(c.GetProperty("sourcePhysicalPdfPage").GetInt32()!=row.GetProperty("physicalPdfPage").GetInt32())return false;
        if(noKey)return status=="partially-occluded-in-provided-scan"&&c.GetProperty("status").GetString()==absent&&c.GetProperty("printedAnswerTranscription").ValueKind==JsonValueKind.Null&&c.GetProperty("conservativeCellCropPdfPoints").ValueKind==JsonValueKind.Null&&p.AnswerScan is null&&p.PrintedKeyLiteral==""&&p.PrintedKeyOrdinal=="";
        if(p.AnswerScan is not {} answer||!Scan(d,answer)||answer.RenderedPngSha256 is not null||row.GetProperty("physicalPdfPage").GetInt32()!=answer.PhysicalPdfPage||c.GetProperty("cellLocator").GetString()!=p.PrintedKeyOrdinal||!answer.BboxPt.SequenceEqual(Rect(c.GetProperty("conservativeCellCropPdfPoints"))))return false;
        return c.GetProperty("status").GetString()=="legible-visually-transcribed"&&c.GetProperty("printedAnswerTranscription").GetString()==p.PrintedKeyLiteral;
    }
    private static double[] Rect(JsonElement v)=>v.EnumerateArray().Select(x=>x.GetDouble()).ToArray();
    private static bool RectGood(double[]? a)=>a is {Length:4}&&a.All(x=>double.IsFinite(x)&&Math.Abs(x)<=10000)&&a[2]>a[0]&&a[3]>a[1];
    private static bool Within(double[] a,double[] b)=>RectGood(a)&&RectGood(b)&&a[0]>=b[0]-.001&&a[1]>=b[1]-.001&&a[2]<=b[2]+.001&&a[3]<=b[3]+.001;
    private static double Area(double[] a)=>(a[2]-a[0])*(a[3]-a[1]);
    private static bool Overlap(double[] a,double[] b)=>RectGood(a)&&RectGood(b)&&Math.Max(a[0],b[0])<Math.Min(a[2],b[2])&&Math.Max(a[1],b[1])<Math.Min(a[3],b[3]);
    private static bool ScanPage(PracticeSourcePdfDescriptor d,PracticeUserPdfLeaf proof,int page,out JsonElement leaf)
    {
        leaf=default;if(d.SourceIndexKind!="scan-page-image-v1"||page<1||page>d.PhysicalPages||proof.LeafIndex!=page-1||!Inclusion(d,proof))return false;
        using var doc=JsonDocument.Parse(proof.LeafJson,new JsonDocumentOptions{MaxDepth=16});leaf=doc.RootElement.Clone();return leaf.GetProperty("physicalPdfPage").GetInt32()==page&&leaf.GetProperty("hasNativeText").ValueKind==JsonValueKind.False&&leaf.GetProperty("imageXref").GetInt32()>0&&Sha(leaf.GetProperty("imageRawStreamSha256").GetString())&&Sha(leaf.GetProperty("imageDecodedSamplesSha256").GetString())&&RectGood(Rect(leaf.GetProperty("pageBoxPt")))&&RectGood(Rect(leaf.GetProperty("imagePdfBboxPt")));
    }
    private static bool Scan(PracticeSourcePdfDescriptor d,PracticeUserPdfScanCrop p)
    {
        if(p is null||!ScanPage(d,p.Page,p.PhysicalPdfPage,out var leaf)||p.PageXref!=leaf.GetProperty("imageXref").GetInt32()||p.SourceRawImageSha256!=leaf.GetProperty("imageRawStreamSha256").GetString()||p.SourceDecodedImageSha256!=leaf.GetProperty("imageDecodedSamplesSha256").GetString()||!Sha(p.CropSamplesSha256)||!Sha(p.CropPngSha256)||p.CropSamplesSha256==p.CropPngSha256||p.RenderedPngSha256 is not null&&(!Sha(p.RenderedPngSha256)||p.RenderedPngSha256==p.CropPngSha256)||p.RasterScale is <1 or >4||p.PixelDimensions is not {Length:2}||p.PixelDimensions.Any(x=>x is <1 or >12000))return false;
        var box=Rect(leaf.GetProperty("pageBoxPt"));if(!Within(p.BboxPt,box)||!Within(p.BboxPt,Rect(leaf.GetProperty("imagePdfBboxPt")))||Area(p.BboxPt)>.85*Area(box))return false;
        var scale=(double)p.RasterScale;var width=Math.Ceiling(p.BboxPt[2]*scale)-Math.Floor(p.BboxPt[0]*scale);var height=Math.Ceiling(p.BboxPt[3]*scale)-Math.Floor(p.BboxPt[1]*scale);
        return Math.Abs(p.PixelDimensions[0]-width)<=1&&Math.Abs(p.PixelDimensions[1]-height)<=1;
    }
    private static bool Numeric(string s,out decimal value){var k=s.Replace('−','-').Replace('\u00a0',' ').Replace('\u202f',' ');if(System.Text.RegularExpressions.Regex.IsMatch(k,@"\A-?[0-9]{1,3}(?: [0-9]{3})+(?:[,.][0-9]+)?\z"))k=k.Replace(" ","");return decimal.TryParse(k.Replace(',','.'),NumberStyles.AllowLeadingSign|NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out value);}
    private static bool ExactNumericKey(PracticeImportUserPdfEvidence p,PracticeImportAnswer a,bool noKey)
    {
        if(!Numeric(p.ReviewedReferenceAnswer,out var computed)||a.Accepted is not {Length:>0 and <=20})return false;
        var expected=new HashSet<decimal>();if(noKey)expected.Add(computed);else{var literals=p.PrintedKeyLiteral.Split(';');if(literals.Length is <1 or >5)return false;foreach(var literal in literals){if(!Numeric(literal.Trim(),out var value)||!expected.Add(value))return false;}if(!expected.Contains(computed))return false;}
        var provided=new HashSet<decimal>();foreach(var value in a.Accepted){if(!Numeric(value,out var n)||!expected.Contains(n))return false;provided.Add(n);}return expected.SetEquals(provided);
    }
    private static bool Native(PracticeSourcePdfDescriptor d,PracticeImportUserPdfEvidence p,PracticeImportTask t,out JsonElement leaf)
    {
        leaf=default;if(d.SourceIndexKind!="native-example-v1"||p.NativeExample is null||p.Example is not >0 or >1000||p.Variant is not null||p.StatementScan is not null||p.AnswerScan is not null||!Inclusion(d,p.NativeExample))return false;
        using var doc=JsonDocument.Parse(p.NativeExample.LeafJson,new JsonDocumentOptions{MaxDepth=32});leaf=doc.RootElement.Clone();
        var box=Rect(leaf.GetProperty("rotatedCrop"));if(leaf.GetProperty("number").GetInt32()!=t.Number||leaf.GetProperty("example").GetInt32()!=p.Example||leaf.GetProperty("printedPage").GetInt32()!=p.PrintedBookPage||leaf.GetProperty("pdfPage").GetInt32() is <1||leaf.GetProperty("pdfPage").GetInt32()>d.PhysicalPages||!RectGood(box)||!Sha(leaf.GetProperty("sourceRawGlyphSha256").GetString())||!Sha(leaf.GetProperty("embeddedImageOccurrencesSha256").GetString())||!Sha(leaf.GetProperty("vectorAndLayoutDrawingSha256").GetString()))return false;
        // Long worked source answers are NOT short-cell keys. The registered
        // original source index contains a position-level region anchor; exact
        // reviewed example-specific source answer/criteria proof is separately
        // bound to its original source and exact native manifest.
        if(t.Number>13)return PracticeUserPdfWrittenReview.Valid(d,p,t,leaf);
        if(p.NativeWrittenReview is not null||leaf.GetProperty("answerStatus").GetString()!="printed-short-cell")return false;
        var answer=leaf.GetProperty("shortPrintedAnswer");return answer.GetProperty("rawPrintedAnswer").GetString()==p.PrintedKeyLiteral&&Sha(answer.GetProperty("rawGlyphSha256").GetString());
    }
    private static bool Figure(PracticeSourcePdfDescriptor d,PracticeImportUserPdfEvidence p,JsonElement native,PracticeUserPdfFigure f,Dictionary<string,PracticeImportAsset> assets,bool inStatement,bool inSolution)
    {
        if(f is null||!Sha(f.AssetId)||!assets.TryGetValue(f.AssetId,out var a)||a.Bytes!=f.AssetBytes||a.MediaType!="image/png")return false;
        if(d.Representation=="image-scan"){
            if(f.ScanCrop is not {} s||p.StatementScan is not {} q||!Scan(d,s)||s.CropPngSha256!=f.AssetId||f.NativeBboxPt is not null||f.NativeImageOccurrences is not null||f.NativeDrawingIndices is not null||f.NativeGeometryReviewSha256 is not null)return false;
            if(inStatement)return s.PhysicalPdfPage==q.PhysicalPdfPage&&Within(s.BboxPt,[q.BboxPt[0]-5,q.BboxPt[1]-5,q.BboxPt[2]+5,q.BboxPt[3]+5]);
            // A separately reviewed crop in the original worked solution may
            // appear ONLY among solution blocks; never turn it into a question
            // diagram or silently claim the alternative TAS proof is printed.
            if(!inSolution||p.SolutionAttribution is not ("source-method-native" or "TAS-authored-with-source-figures")||p.SourceWorkedSolutionPages?.Any(w=>w.LeafIndex==s.Page.LeafIndex&&w.LeafJson==s.Page.LeafJson&&w.Siblings.SequenceEqual(s.Page.Siblings))!=true||!ScanPage(d,s.Page,s.PhysicalPdfPage,out var leaf))return false;
            return Area(s.BboxPt)<=.5*Area(Rect(leaf.GetProperty("pageBoxPt")));
        }
        if(f.ScanCrop is not null||!RectGood(f.NativeBboxPt)||!Within(f.NativeBboxPt!,Rect(native.GetProperty("rotatedCrop")))||!Sha(f.NativeGeometryReviewSha256)||f.NativeImageOccurrences is null||f.NativeDrawingIndices is null||f.NativeImageOccurrences.Length+f.NativeDrawingIndices.Length==0||f.NativeImageOccurrences.Distinct().Count()!=f.NativeImageOccurrences.Length||f.NativeDrawingIndices.Distinct().Count()!=f.NativeDrawingIndices.Length)return false;
        var images=native.GetProperty("embeddedImageOccurrences");var drawings=native.GetProperty("vectorAndLayoutDrawingCandidates");
        return f.NativeImageOccurrences.All(i=>i>=0&&i<images.GetArrayLength()&&Overlap(f.NativeBboxPt!,Rect(images[i].GetProperty("bbox"))))&&f.NativeDrawingIndices.All(i=>i>=0&&i<drawings.GetArrayLength()&&Overlap(f.NativeBboxPt!,Rect(drawings[i].GetProperty("rotatedBBox"))));
    }
    internal static bool ValidTask(PracticeSourcePdfDescriptor d,PracticeImportTask t,Dictionary<string,PracticeImportAsset> assets)
    {
        if(PracticeOfficialPublicProof.IsSource(d))return PracticeOfficialPublicProof.ValidTask(d,t,assets);
        if(t.UserPdfEvidence?.NativeOfficial is not null)return false;
        if(PracticeAuthorialNativeProof.IsSource(d))return PracticeAuthorialNativeProof.ValidTask(d,t,assets);
        if(t.UserPdfEvidence?.NativeAuthorial is not null)return false;
        if(PracticeOgeProjectProof.IsSource(d))return PracticeOgeProjectProof.ValidTask(d,t,assets);
        var p=t.UserPdfEvidence;if(p is null||p.Schema!=Schema||t.PdfEvidence is not null||t.AuthorPdfEvidence is not null||t.AuthorCorpusEvidence is not null||t.Number is <1 or >20||t.Exam!=d.Exam||t.Subject!=d.Subject||t.SourceUrl is not null||t.StimulusId is not null||t.Position is not null||t.Classifications is {Length:>0}||t.Solutions.Length==0||!Text(p.ReviewedReferenceAnswer,4000)||p.PrintedBookPage is <1 or >10000)return false;
        try{
            JsonElement native=default;string id;var noKey=p.AnswerMode is "exact-independent-authored-no-key" or "manual-independent-authored-no-key";
            if(!noKey&&(!Text(p.PrintedKeyLiteral,2000)||!Text(p.PrintedKeyOrdinal,120)))return false;
            if(d.Representation=="image-scan"){
                if(p.NativeWrittenReview is not null||p.Variant is not >0 or >10000||p.Example is not null||p.NativeExample is not null||p.StatementScan is null||!Scan(d,p.StatementScan)||p.StatementScan.RenderedPngSha256 is not null||!ScanKey(d,p,t,noKey)||!noKey&&p.StatementScan.PhysicalPdfPage==p.AnswerScan!.PhysicalPdfPage)return false;
                id=$"user-pdf:{d.PdfSha256}:variant:{p.Variant}:position:{t.Number}";
            }else{
                if(noKey||p.ScanKeyVariant is not null||!Native(d,p,t,out native)||p.PrintedKeyOrdinal!=$"printed position {t.Number}, example {p.Example}"+(t.Number>13?": worked answer/criteria":""))return false;
                id=$"user-pdf:{d.PdfSha256}:position:{t.Number}:example:{p.Example}";
            }
            if(t.SourceId!=id||t.Memberships is not [var bank]||bank.BankId!=d.BankId||bank.Title!=d.Title||bank.SourceRef!=id||bank.Year is not null)return false;
            if(t.Number<=13){if(p.AnswerMode!=(noKey?"exact-independent-authored-no-key":"exact-reviewed-printed-key")||p.SourceConflictReason is not null||t.Answer.Kind!="exact"||t.Answer.Accepted is not {Length:>0}||t.Answer.Choices is {Length:>0}||!ExactNumericKey(p,t.Answer,noKey))return false;}
            else{
                if(t.Answer.Kind!="manual"||t.Answer.Accepted is {Length:>0}||t.Answer.Choices is {Length:>0}||t.Answer.Spec is not null||t.Answer.AcceptedTables is not null)return false;
                if(p.AnswerMode is "manual-reviewed-printed-key" or "manual-independent-authored-no-key" or "manual-reviewed-native-written"){if(p.SourceConflictReason is not null||((p.AnswerMode=="manual-reviewed-native-written")!=(p.NativeWrittenReview is not null)))return false;}
                else if(p.AnswerMode=="manual-reviewed-source-conflict"){if(!Text(p.SourceConflictReason,1000)||p.ReviewedReferenceAnswer==p.PrintedKeyLiteral||!t.Solutions.Any(x=>x.Title?.Contains("опечатка",StringComparison.OrdinalIgnoreCase)==true))return false;}
                else return false;
            }
            if(noKey&&p.SolutionAttribution!="TAS-authored")return false;
            if(p.SolutionAttribution is "source-method-native" or "TAS-authored-with-source-figures"){
                if(d.Representation!="image-scan"||p.SourceWorkedSolutionPages is not {Length:>0 and <=8}||!p.SourceWorkedSolutionPages.All(v=>ScanPage(d,v,v.LeafIndex+1,out _)&&v.LeafIndex!=p.StatementScan!.Page.LeafIndex&&v.LeafIndex!=p.AnswerScan!.Page.LeafIndex)||p.SourceWorkedSolutionPages.Select(v=>v.LeafIndex).Distinct().Count()!=p.SourceWorkedSolutionPages.Length)return false;
            }else if(p.SolutionAttribution=="TAS-authored"){if(p.SourceWorkedSolutionPages is not null)return false;}else return false;
            var statementRefs=t.Statement.Where(b=>b.Type=="image").Select(b=>b.AssetId).ToHashSet(StringComparer.Ordinal);var solutionRefs=t.Solutions.SelectMany(s=>s.Blocks).Where(b=>b.Type=="image").Select(b=>b.AssetId).ToHashSet(StringComparer.Ordinal);
            var refs=statementRefs.Concat(solutionRefs).ToHashSet(StringComparer.Ordinal);
            if(p.SolutionAttribution=="TAS-authored-with-source-figures"&&(p.Figures is null||!p.Figures.Any(f=>!statementRefs.Contains(f.AssetId)&&solutionRefs.Contains(f.AssetId))))return false;
            return p.Figures is not null&&p.Figures.Select(f=>f.AssetId).Distinct(StringComparer.Ordinal).Count()==p.Figures.Length&&refs.SetEquals(p.Figures.Select(f=>f.AssetId))&&p.Figures.All(f=>Figure(d,p,native,f,assets,statementRefs.Contains(f.AssetId),solutionRefs.Contains(f.AssetId)));
        }catch(Exception e)when(e is JsonException or InvalidOperationException or ArgumentException or KeyNotFoundException or FormatException or OverflowException){return false;}
    }
    internal static void Validate(PracticeImportManifest m)
    {
        if(!Reserved(m))return;
        var d=Descriptor(m.UserPdfSource);Need(IsUser(m)&&d is not null&&PracticeOfficialPublicProof.IsSource(d!)==(m.Source.Provider==PracticeOfficialPublicProof.Provider)&&m.InsertOnly==true&&m.Tasks.Length>0&&m.Variants.Length==0&&m.Skills.Length==0&&m.AuthorVectorPages is null,"MANIFEST");
        var assets=m.Assets.ToDictionary(a=>a.Id,StringComparer.Ordinal);Need(PracticeOfficialPublicProof.ValidManifest(m,d!,assets),"OFFICIAL_DOCUMENT");Need(m.Tasks.All(t=>ValidTask(d!,t,assets))&&PracticeUserPdfWrittenReview.ValidReview(m)&&(!PracticeAuthorialNativeProof.IsSource(d!)||PracticeAuthorialNativeProof.ValidManifest(m,d!)),"EVIDENCE");
        if(m.Tasks.Any(t=>t.UserPdfEvidence!.AnswerMode is "exact-independent-authored-no-key" or "manual-independent-authored-no-key"))Need(m.UserPdfSource!.SecondIndependentReviewer is not null&&m.UserPdfSource.SecondIndependentReviewSha256 is not null,"SECOND_REVIEW_REQUIRED");
    }
    private sealed record SourceRow(long Bytes,string Digest,DateTimeOffset? VerifiedAt);
    private sealed record Registration(string Key,string Digest);
    private static string Prefix(PracticeImportLoaded x,PracticeSourcePdfDescriptor d)=>$"{d.PdfSha256}:{x.Manifest.UserPdfSource!.DescriptorSha256}:{x.Digest}:";
    private static string RegistrationDigest(PracticeImportLoaded x,Guid actor)=>Digest(new{schema=Schema,manifest=x.Digest,review=x.Manifest.UserPdfSource,actor,rows=x.Manifest.Tasks.Select(t=>t.SourceId).ToArray()});
    private static async Task<PracticeSourcePdfDescriptor> RequireSource(PlatformDbContext db,Guid w,PracticeImportLoaded x,CancellationToken ct)
    {
        Validate(x.Manifest);var d=Descriptor(x.Manifest.UserPdfSource)!;if(PracticeOfficialPublicProof.IsSource(d))PracticeOfficialPublicProof.RequireApproved(x,d);var u=x.Manifest.UserPdfSource!;
        var row=await db.Database.SqlQuery<SourceRow>($"""SELECT size_bytes AS "Bytes",descriptor_sha256 AS "Digest",verified_at AS "VerifiedAt" FROM platform."PracticeSourceCorpora" WHERE workspace_id={w} AND pdf_sha256={d.PdfSha256}""").SingleOrDefaultAsync(ct);
        Need(row is not null&&row.Bytes==d.PdfBytes&&row.Digest==u.DescriptorSha256&&row.VerifiedAt is not null,"ORIGINAL_REGISTRATION_REQUIRED");return d;
    }
    internal static async Task<bool> RegisteredAsync(PlatformDbContext db,Guid w,PracticeImportLoaded x,CancellationToken ct)
    {
        if(!IsUser(x.Manifest))return true;var d=await RequireSource(db,w,x,ct);var prefix=Prefix(x,d);
        var rows=await db.Database.SqlQuery<Registration>($"""SELECT snapshot_id AS "Key",manifest_digest AS "Digest" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={RegistrationProvider} AND starts_with(snapshot_id,{prefix}) LIMIT 2""").ToArrayAsync(ct);
        if(rows.Length==0)return false;Need(rows.Length==1&&Guid.TryParseExact(rows[0].Key[prefix.Length..],"D",out var actor)&&actor!=Guid.Empty&&rows[0].Digest==RegistrationDigest(x,actor),"REVIEW_REGISTRATION_CONFLICT");return true;
    }
    private static readonly JsonSerializerOptions FingerprintJson=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
    internal static async Task RequireFreshAsync(PlatformDbContext db,Guid w,PracticeImportLoaded x,CancellationToken ct,bool reviewPlan=false)
    {
        if(!IsUser(x.Manifest))return;var d=await RequireSource(db,w,x,ct);Need(PracticeOgeProjectProof.ValidManifest(x,d)&&PracticeUserPdfWrittenReview.ValidManifest(x.Manifest,x.Digest),"NATIVE_WRITTEN_REVIEW");if(!reviewPlan)Need(await RegisteredAsync(db,w,x,ct),"REVIEW_REGISTRATION_REQUIRED");
        var sourceIds=x.Manifest.Tasks.Select(t=>t.SourceId).ToArray();Need(!await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements" WHERE workspace_id={w} AND source_id=ANY({sourceIds})) AS "Value" """).SingleAsync(ct),"OCCURRENCE_ALREADY_PLACED");
        var fps=x.Manifest.Tasks.Select(t=>PracticeAliasFingerprintV1.Statement(JsonSerializer.SerializeToElement(t.Statement,FingerprintJson))).ToArray();var exact=fps.Select(f=>f.StatementExactDigest).ToHashSet(StringComparer.Ordinal);var reading=fps.Select((f,i)=>(f,i)).ToLookup(v=>v.f.ReadingCandidateDigest,v=>v.i,StringComparer.Ordinal);var expectedCross=PracticeUserPdfVisualReview.ExpectedCross(x.Digest);Need(PracticeUserPdfVisualReview.ValidInternal(x.Manifest,x.Digest,fps),"DUPLICATE_CONDITION");
        // Existing profile conditions in the old/legacy/new tracks are held for
        // separate exact curriculum placement proof; never mutate those tasks.
        var authorial=PracticeAuthorialNativeProof.IsSource(d);var official=PracticeOfficialPublicProof.IsSource(d);if(authorial||official)await PracticeAuthorialNativeProof.RequireBankAsync(db,w,d,ct);if(official)await PracticeOfficialPublicProof.RequireFreshAsync(db,w,x,d,ct);
        var exams=official||authorial?PracticeAuthorialNativeProof.DedupExams(d):PracticeOgeProjectProof.IsSource(d)?new[]{d.Exam}:new[]{PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.ProfileCollectionExam,PracticeMathBlueprint.Profile2027Exam};long bytes=0;int count=0;
        await foreach(var row in db.Database.SqlQuery<PracticeUserPdfVisualReview.ExistingPin>($"""SELECT t.id AS "Id",t.provider AS "Provider",t.source_id AS "SourceId",r.revision AS "Revision",r.content_digest AS "Digest",CASE WHEN octet_length(r.statement::text)<=65536 THEN r.statement::text ELSE 'null' END AS "Statement" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision) WHERE t.workspace_id={w} AND ((r.exam=ANY({exams}) AND r.subject={d.Subject}) OR ({authorial||official} AND EXISTS(SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision) AND c.exam=ANY({exams}) AND c.subject={d.Subject}))) LIMIT 50001""").AsAsyncEnumerable().WithCancellation(ct)){
            Need(++count<=50000&&(bytes+=Encoding.UTF8.GetByteCount(row.Statement))<=128L*1024*1024&&row.Statement!="null","DUPLICATE_SCOPE");using var doc=JsonDocument.Parse(row.Statement);var f=PracticeAliasFingerprintV1.Statement(doc.RootElement);Need(!exact.Contains(f.StatementExactDigest),"DUPLICATE_CONDITION");foreach(var i in reading[f.ReadingCandidateDigest])Need(PracticeUserPdfVisualReview.ValidCross(x.Manifest,x.Digest,x.Manifest.Tasks[i],fps[i],row,f,out var pair)&&expectedCross.Remove(pair),"DUPLICATE_CONDITION");}
        Need(expectedCross.Count==0,"STALE_VISUAL_REVIEW");
    }
    internal static async Task<bool> RegisterAsync(PlatformDbContext db,Guid w,Guid actor,PracticeImportLoaded x,Func<CancellationToken,Task<bool>> authorize,CancellationToken ct)
    {
        Need(IsUser(x.Manifest)&&w!=Guid.Empty&&actor!=Guid.Empty,"REVIEW_REGISTRATION_REQUIRED");await using var tx=await db.Database.BeginTransactionAsync(ct);var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
        if(!await authorize(ct))throw new PracticeImportRejected("PRACTICE_IMPORT_OWNER_REVOKED");Need(await db.Workspaces.AsNoTracking().AnyAsync(v=>v.Id==w&&v.IsActive,ct),"WORKSPACE");var d=await RequireSource(db,w,x,ct);
        if(await RegisteredAsync(db,w,x,ct))return true;Need(await PracticeImport.ReadReceiptDigestAsync(db,w,x,ct) is null,"REVIEW_REGISTRATION_CONFLICT");await PracticeImport.RequireInsertOnlyAsync(db,w,x.Manifest,ct);await RequireFreshAsync(db,w,x,ct,reviewPlan:true);
        var snap=Prefix(x,d)+actor.ToString("D");var proof=RegistrationDigest(x,actor);await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{RegistrationProvider},{snap},{proof},{DateTimeOffset.UtcNow})""",ct);await tx.CommitAsync(ct);return false;
    }
    private static string RecordKey(Guid id,int rev,PracticeImportTask t)=>$"{id:D}:{rev}:{t.SourceId}";
    private static string RecordProof(Guid id,int rev,string digest,PracticeImportTask t)=>Digest(new{schema=Schema,id,rev,digest,evidence=t.UserPdfEvidence});
    internal static async Task RecordAsync(PlatformDbContext db,Guid w,Guid id,int rev,string digest,PracticeImportTask t,CancellationToken ct)
    {if(t.UserPdfEvidence is null)return;var key=RecordKey(id,rev,t);var proof=RecordProof(id,rev,digest,t);await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{ReceiptProvider},{key},{proof},{DateTimeOffset.UtcNow})""",ct);}
    internal static async Task VerifyReplayAsync(PlatformDbContext db,Guid w,PracticeImportLoaded x,CancellationToken ct)
    {
        if(!IsUser(x.Manifest))return;Need(await RegisteredAsync(db,w,x,ct),"REVIEW_REGISTRATION_REQUIRED");
        var provider=x.Manifest.Source.Provider;foreach(var t in x.Manifest.Tasks){var id=PracticeImport.StableId(w,provider,"task",t.SourceId);const int revision=1;var digest=await db.Database.SqlQuery<string>($"""SELECT r.content_digest AS "Value" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id)=(r.workspace_id,r.task_id) WHERE t.workspace_id={w} AND t.id={id} AND t.provider={provider} AND t.source_id={t.SourceId} AND r.revision={revision}""").SingleOrDefaultAsync(ct);var key=RecordKey(id,revision,t);var receipt=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={ReceiptProvider} AND snapshot_id={key}""").SingleOrDefaultAsync(ct);Need(digest is not null&&receipt==RecordProof(id,revision,digest,t),"REPLAY_MISMATCH");}
        if(provider==PracticeOfficialPublicProof.Provider)await PracticeOfficialPublicProof.VerifyReplayAsync(db,w,x,ct);
    }
    internal static async Task<bool> VerifyPlacementCanonicalReceipt(PlatformDbContext db,Guid w,Guid id,int rev,string digest,string sourceId,PracticeImportUserPdfEvidence evidence,CancellationToken ct)
    {
        if(rev!=1||evidence is null||id!=PracticeImport.StableId(w,Provider,"task",sourceId))return false;
        var key=$"{id:D}:{rev}:{sourceId}";var receipt=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={ReceiptProvider} AND snapshot_id={key}""").SingleOrDefaultAsync(ct);return receipt==Digest(new{schema=Schema,id,rev,digest,evidence});
    }
    internal static bool ValidPlacementSource(PracticeSourcePdfDescriptor d,PracticePlacementInput p,bool reviewed,bool recovery=false)
    {
        try{
            if(PracticeOgeProjectProof.IsSource(d))return PracticeOgeProjectProof.ValidPlacement(d,p,reviewed);
            var s=p.SourceProof;var refs=p.Statement.Where(b=>b.Type=="image").Select(b=>b.AssetId).Distinct(StringComparer.Ordinal).ToArray();var noKey=s.PrintedKeyLiteral is null;var proof=new PracticeImportUserPdfEvidence(Schema,p.VariantNumber,p.ExampleNumber,p.PrintedPage,s.StatementScan,s.AnswerScan,s.NativeExample,s.PrintedKeyLiteral??"",s.PrintedKeyOrdinal??"",noKey?"exact-independent-authored-no-key":p.AnswerKind=="exact"?"exact-reviewed-printed-key":"manual-reviewed-printed-key",s.ReviewedReferenceAnswer,"TAS-authored",[],ScanKeyVariant:s.ScanKeyVariant);
            if(p.AnswerKind=="manual"&&!reviewed)return false;
            if(recovery){if(!reviewed||!Sha(s.RecoveryDescriptorSha256)||s.RecoveryManualDiscrepancy is not null&&(p.AnswerKind!="manual"||string.IsNullOrEmpty(s.PrintedKeyLiteral)||!Text(s.RecoveryManualDiscrepancy,1000)))return false;if(p.AnswerKind=="exact"&&!PracticeSourceRecovery.ExpectedNumericKeys(s,out _))return false;}else if(s.RecoveryDescriptorSha256 is not null||s.RecoveryManualDiscrepancy is not null||p.AnswerKind=="exact"&&!noKey&&(!PracticeCurriculumPlacement.Numeric(s.PrintedKeyLiteral!,out var literal)||!PracticeCurriculumPlacement.Numeric(s.ReviewedReferenceAnswer,out var computed)||literal!=computed))return false;
            var t=new PracticeImportTask(p.SourceId,null,p.Exam,p.Subject,p.Number,p.Topic,p.Subtopic,null,p.Difficulty,[new(p.BankId,d.Title,p.SourceId,null)],p.Statement,new(p.AnswerKind,[],null),[],null,null,null);
            if(d.Representation=="image-scan"){
                if(p.VariantNumber is not >0||p.ExampleNumber is not null||s.NativeExample is not null||s.NativeWrittenRegions is not null||s.StatementScan is not {} a||!Scan(d,a)||a.RenderedPngSha256 is not null||!(recovery?RecoveredScanKey(d,proof,t,noKey):ScanKey(d,proof,t,noKey))||noKey&&!reviewed||!noKey&&a.PhysicalPdfPage==s.AnswerScan!.PhysicalPdfPage)return false;
                if(s.SourceFigure is {} fig&&fig.ValueKind==JsonValueKind.Object){var asset=fig.GetProperty("assetSha256").GetString();var crop=fig.GetProperty("scanCrop").Deserialize<PracticeUserPdfScanCrop>(Json);if(!reviewed||refs.Length!=1||refs[0]!=asset||crop is null||!Scan(d,crop)||crop.CropPngSha256!=asset||crop.PhysicalPdfPage!=a.PhysicalPdfPage||!Within(crop.BboxPt,[a.BboxPt[0]-5,a.BboxPt[1]-5,a.BboxPt[2]+5,a.BboxPt[3]+5]))return false;}
                else if(refs.Length!=0)return false;
                return true;
            }
            if(!reviewed||d.SourceIndexKind!="native-example-v1"||p.ExampleNumber is not >0||p.VariantNumber is not null||s.NativeExample is not {} n||!Inclusion(d,n)||s.StatementScan is not null||s.AnswerScan is not null||s.ScanKeyVariant is not null)return false;
            using var doc=JsonDocument.Parse(n.LeafJson);var q=doc.RootElement;if(q.GetProperty("number").GetInt32()!=p.Number||q.GetProperty("example").GetInt32()!=p.ExampleNumber||q.GetProperty("printedPage").GetInt32()!=p.PrintedPage||q.GetProperty("pdfPage").GetInt32()<1||q.GetProperty("pdfPage").GetInt32()>d.PhysicalPages||!Sha(q.GetProperty("sourceRawGlyphSha256").GetString()))return false;
            if(p.Number<=13){var answer=q.GetProperty("shortPrintedAnswer");if(q.GetProperty("answerStatus").GetString()!="printed-short-cell"||answer.GetProperty("rawPrintedAnswer").GetString()!=s.PrintedKeyLiteral||!Sha(answer.GetProperty("rawGlyphSha256").GetString())||s.NativeWrittenRegions is not null)return false;}
            else {var anchor=q.GetProperty("solutionNumberRegionWitness");if(q.GetProperty("answerStatus").GetString()!="long-solution-and-criteria-in-later-pages; needs example-level independent pairing"||s.NativeWrittenRegions is not {} regions||regions.ValueKind!=JsonValueKind.Array||regions.GetArrayLength() is <1 or >8||s.MaximumPoints is <1 or >4||!Text(s.PrintedKeyLiteral,4000))return false;var first=anchor.GetProperty("firstPrintedPage").GetInt32();var last=anchor.GetProperty("nextPositionBeginsPrintedPage").GetInt32();if(regions.EnumerateArray().Any(v=>v.GetProperty("printedPage").GetInt32()<first||v.GetProperty("printedPage").GetInt32()>last||v.GetProperty("pdfPage").GetInt32()<1||v.GetProperty("pdfPage").GetInt32()>d.PhysicalPages||!Sha(v.GetProperty("rawTextSha256").GetString())))return false;}
            if(s.SourceFigure is {} figure&&figure.ValueKind==JsonValueKind.Object){var asset=figure.GetProperty("sourceFigureAssetSha256").GetString();var original=figure.GetProperty("originalIsolatedFigure");if(refs.Length!=1||refs[0]!=asset||original.GetProperty("sha256").GetString()!=asset||!Within(Rect(original.GetProperty("rotatedCrop")),Rect(q.GetProperty("rotatedCrop")))||!Sha(original.GetProperty("originalSourcePathWitnessSha256").GetString()))return false;}
            else if(refs.Length!=0)return false;
            return true;
        }catch(Exception e)when(e is JsonException or InvalidOperationException or ArgumentException or KeyNotFoundException or FormatException or OverflowException){return false;}
    }
}
