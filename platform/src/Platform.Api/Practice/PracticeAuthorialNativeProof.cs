using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
namespace TestingHosting.Platform.Practice;

// A user-provided native authorial question is NOT an official bank card.
// Literal source occurrence identity is independent from the reviewed exam slot.
// The original PDF is registered in the existing immutable private source ledger;
// an exact reviewed manifest binds native condition, key, difficulty and either
// the original figure crop or an explicitly reviewed derived display drawing.
internal sealed record PracticeAuthorialNativeFigureReview(string SourceCropPngSha256,string AssetId,int AssetBytes,string Mode,string ReviewSha256,string? DerivationMethod=null);
internal sealed record PracticeAuthorialNativeEvidence(int PrintedOrdinal,string SourceRowReviewSha256,string DifficultyReviewSha256,PracticeAuthorialNativeFigureReview[] Figures);
internal static class PracticeAuthorialNativeProof
{
    internal const string SourceKind="authorial-task-collection",IndexKind="native-authorial-task-v1",LeafSchema="tas-native-authorial-task-v1";
    private const string OriginalMode="original-source-crop",DerivedMode="reviewed-derived-redraw";
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull,UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow};
    private sealed record SourceFigure(int PdfPage,double[] BboxPt,decimal RasterScale,int[] PixelDimensions,string CropSamplesSha256,string CropPngSha256,int CropPngBytes);
    private sealed record PrintedKey(int PdfPage,double[] PageBoxPt,double[] CellBoundsPt,string CellTextSha256,string RawGlyphSha256,string Literal,string Mode,string[] Values,int Ordinal);
    private sealed record SourceLeaf(string Schema,string SourcePdfSha256,int PrintedOrdinal,int PdfPage,double[] PageBoxPt,double[] ConditionGlyphBoundsPt,string ConditionTextSha256,string ConditionRawGlyphSha256,PrintedKey PrintedKey,SourceFigure[] Figures);
    private static bool Sha(string? v)=>PracticeAssetRef.ValidDigest(v);
    private static bool Text(string? v,int max)=>v is {Length:>0}&&v.Length<=max&&v==v.Trim()&&!v.Any(char.IsControl);
    private static bool OfficialLabel(string? s)=>s is not null&&(s.Contains("ФИПИ",StringComparison.OrdinalIgnoreCase)||s.Contains("FIPI",StringComparison.OrdinalIgnoreCase));
    // Exact currently supported EGE/OGE track/slot blueprints; no MCKO,
    // ambiguous bare EGE maths or unrelated Yashchenko-specific collection.
    internal static int SlotLimit(string? exam,string? subject)=>(exam,subject) switch{
        (PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.Subject)=>19,
        (PracticeMathBlueprint.Profile2027Exam,PracticeMathBlueprint.Subject)=>20,
        ("ЕГЭ (базовый уровень)",PracticeMathBlueprint.Subject)=>21,
        ("ЕГЭ","Информатика")=>27,("ЕГЭ","Русский язык")=>27,("ЕГЭ","Биология")=>28,
        ("ЕГЭ","Физика")=>26,("ЕГЭ","Химия")=>34,("ЕГЭ","Обществознание")=>25,
        ("ОГЭ",PracticeMathBlueprint.Subject)=>25,("ОГЭ","Информатика")=>16,
        _=>0};
    internal static bool IsSource(PracticeSourcePdfDescriptor d)=>d.SourceKind==SourceKind&&d.SourceIndexKind==IndexKind;
    internal static bool ValidDescriptorScope(PracticeSourcePdfDescriptor d)=>IsSource(d)&&d.Representation=="native-pdf"&&SlotLimit(d.Exam,d.Subject)>0&&d.SourceIndexEntryCount is >0 and <=20000&&
        d.Title is not null&&d.Title.StartsWith("Авторские задачи — ",StringComparison.Ordinal)&&d.Title.Length>"Авторские задачи — ".Length&&
        !OfficialLabel(d.Title)&&!OfficialLabel(d.Publisher)&&!OfficialLabel(d.Author)&&!d.OfficialFipiPerCardIdentityVerified;
    internal static string[] DedupExams(PracticeSourcePdfDescriptor d)=>d.Subject==PracticeMathBlueprint.Subject&&d.Exam is (PracticeMathBlueprint.ProfileExam or PracticeMathBlueprint.Profile2027Exam)?
        [PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.ProfileCollectionExam,PracticeMathBlueprint.Profile2027Exam]:[d.Exam];
    private static bool RectGood(double[]? a)=>a is {Length:4}&&a.All(x=>double.IsFinite(x)&&Math.Abs(x)<=10000)&&a[2]>a[0]&&a[3]>a[1];
    private static bool Within(double[]? a,double[]? b)=>RectGood(a)&&RectGood(b)&&a![0]>=b![0]-.001&&a[1]>=b[1]-.001&&a[2]<=b[2]+.001&&a[3]<=b[3]+.001;
    private static bool Overlap(double[] a,double[] b)=>Math.Min(a[2],b[2])>Math.Max(a[0],b[0])&&Math.Min(a[3],b[3])>Math.Max(a[1],b[1]);
    private static double Area(double[] a)=>(a[2]-a[0])*(a[3]-a[1]);
    private static bool Page(int n,PracticeSourcePdfDescriptor d)=>n>=1&&n<=d.PhysicalPages;
    private static bool Unique(JsonElement e)=>e.ValueKind==JsonValueKind.Object?e.EnumerateObject().Select(p=>p.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count()==e.EnumerateObject().Count()&&e.EnumerateObject().All(p=>Unique(p.Value)):e.ValueKind!=JsonValueKind.Array||e.EnumerateArray().All(Unique);
    private static bool Answer(PrintedKey key,PracticeImportUserPdfEvidence evidence,PracticeImportAnswer a)
    {
        if(key is null||!Text(key.Literal,2000)||key.Literal!=evidence.PrintedKeyLiteral||key.Values is not {Length:>=1 and <=5}||key.Values.Any(v=>!Text(v,1000))||
            a.Kind!="exact"||a.Accepted is not {Length:>=1 and <=20}||a.Choices is {Length:>0}||a.Spec is not null||a.AcceptedTables is not null)return false;
        // Generic native short exact literal keys are deliberately not coerced.
        // Numeric sources support comma/dot display and equivalent variants only
        // when all and only the literal printed numeric alternatives are present.
        if(key.Mode=="literal")return key.Values.Length==1&&key.Values[0]==key.Literal&&evidence.ReviewedReferenceAnswer==key.Literal&&a.Accepted is [var literal]&&literal==key.Literal;
        if(key.Mode!="numeric"||!PracticeCurriculumPlacement.Numeric(evidence.ReviewedReferenceAnswer,out var computed))return false;
        var printed=new HashSet<decimal>();var parts=key.Literal.Split(';');if(parts.Length is <1 or >5)return false;
        foreach(var part in parts){if(!PracticeCurriculumPlacement.Numeric(part.Trim(),out var n)||!printed.Add(n))return false;}
        var indexed=new HashSet<decimal>();foreach(var value in key.Values){if(!PracticeCurriculumPlacement.Numeric(value,out var n)||!indexed.Add(n))return false;}
        if(!printed.SetEquals(indexed)||!printed.Contains(computed))return false;
        var accepted=new HashSet<decimal>();foreach(var value in a.Accepted){if(!PracticeCurriculumPlacement.Numeric(value,out var n)||!printed.Contains(n))return false;accepted.Add(n);}
        return printed.SetEquals(accepted);
    }
    private static bool Figure(SourceFigure source,PracticeAuthorialNativeFigureReview review,SourceLeaf leaf,Dictionary<string,PracticeImportAsset> assets,string sourceReview)
    {
        if(source is null||review is null||source.PdfPage!=leaf.PdfPage||!Within(source.BboxPt,leaf.PageBoxPt)||Area(source.BboxPt)>.95*Area(leaf.PageBoxPt)||
           source.RasterScale is <1 or >4||source.PixelDimensions is not {Length:2}||source.PixelDimensions.Any(n=>n is <1 or >12000)||
           !Sha(source.CropSamplesSha256)||!Sha(source.CropPngSha256)||source.CropSamplesSha256==source.CropPngSha256||source.CropPngBytes is <1 or >PracticeAssetRef.MaxBytes||
           review.SourceCropPngSha256!=source.CropPngSha256||!Sha(review.AssetId)||!Sha(review.ReviewSha256)||review.ReviewSha256!=sourceReview||
           review.ReviewSha256==review.AssetId||review.ReviewSha256==source.CropPngSha256||!assets.TryGetValue(review.AssetId,out var asset)||asset.Sha256!=review.AssetId||asset.MediaType!="image/png"||asset.Bytes!=review.AssetBytes)return false;
        var scale=(double)source.RasterScale;var b=source.BboxPt;var width=Math.Ceiling(b[2]*scale)-Math.Floor(b[0]*scale);var height=Math.Ceiling(b[3]*scale)-Math.Floor(b[1]*scale);
        if(Math.Abs(source.PixelDimensions[0]-width)>1||Math.Abs(source.PixelDimensions[1]-height)>1)return false;
        return review.Mode switch{OriginalMode=>review.AssetId==source.CropPngSha256&&review.AssetBytes==source.CropPngBytes&&review.DerivationMethod is null,
            DerivedMode=>review.AssetId!=source.CropPngSha256&&Text(review.DerivationMethod,120)&&System.Text.RegularExpressions.Regex.IsMatch(review.DerivationMethod!,@"\A[a-z0-9][a-z0-9-]{0,119}\z"),_=>false};
    }
    internal static bool ValidTask(PracticeSourcePdfDescriptor d,PracticeImportTask t,Dictionary<string,PracticeImportAsset> assets)
    {
        if(!d.IsValid||!IsSource(d)||t.UserPdfEvidence is not {} p||p.NativeAuthorial is not {} a||p.Schema!=PracticeUserPdfProof.Schema||
           t.PdfEvidence is not null||t.AuthorPdfEvidence is not null||t.AuthorCorpusEvidence is not null||t.SourceUrl is not null||
           t.Exam!=d.Exam||t.Subject!=d.Subject||t.Number<1||t.Number>SlotLimit(t.Exam,t.Subject)||
           t.Difficulty is not ("Лёгкий" or "Средний" or "Сложный")||t.StimulusId is not null||t.Position is not null||t.Classifications is {Length:>0}||
           t.Solutions is not {Length:>0}||t.Solutions.Any(s=>s is null||s.Blocks is null||s.Blocks.Any(b=>b is null||b.Type is not ("text" or "math")))||
           t.Statement is not {Length:>0}||t.Statement.Any(b=>b is null||b.Type is not ("text" or "math" or "image"))||
           a.PrintedOrdinal is <1 or >10000||!Sha(a.SourceRowReviewSha256)||!Sha(a.DifficultyReviewSha256)||a.SourceRowReviewSha256==a.DifficultyReviewSha256||
           p.Variant is not null||p.Example is not null||p.StatementScan is not null||p.AnswerScan is not null||p.ScanKeyVariant is not null||
           p.SourceWorkedSolutionPages is not null||p.SourceConflictReason is not null||p.NativeWrittenReview is not null||
           p.Figures is not {Length:0}||p.AnswerMode!="exact-reviewed-printed-key"||p.SolutionAttribution!="TAS-authored"||!Text(p.ReviewedReferenceAnswer,4000)||
           p.NativeExample is not {} proof||!PracticeUserPdfProof.Inclusion(d,proof))return false;
        var expectedId=$"user-pdf:{d.PdfSha256}:position:{a.PrintedOrdinal}";
        if(t.SourceId!=expectedId||t.Memberships is not [var bank]||bank.BankId!=d.BankId||bank.Title!=d.Title||bank.SourceRef!=expectedId||bank.Year is not null)return false;
        try{
            using var doc=JsonDocument.Parse(proof.LeafJson,new JsonDocumentOptions{MaxDepth=20});if(!Unique(doc.RootElement))return false;
            var l=doc.RootElement.Deserialize<SourceLeaf>(Json);
            if(l is null||l.Schema!=LeafSchema||l.SourcePdfSha256!=d.PdfSha256||l.PrintedOrdinal!=a.PrintedOrdinal||!Page(l.PdfPage,d)||l.PdfPage!=p.PrintedBookPage||
               !Within(l.ConditionGlyphBoundsPt,l.PageBoxPt)||!Sha(l.ConditionTextSha256)||!Sha(l.ConditionRawGlyphSha256)||l.ConditionTextSha256==l.ConditionRawGlyphSha256||
               l.PrintedKey is not {} k||k.Ordinal!=a.PrintedOrdinal||!Page(k.PdfPage,d)||!Within(k.CellBoundsPt,k.PageBoxPt)||!Sha(k.CellTextSha256)||!Sha(k.RawGlyphSha256)||k.CellTextSha256==k.RawGlyphSha256||
               k.PdfPage==l.PdfPage&&Overlap(k.CellBoundsPt,l.ConditionGlyphBoundsPt)||
               p.PrintedKeyOrdinal!=$"printed ordinal {a.PrintedOrdinal}, key page {k.PdfPage}"||!Answer(k,p,t.Answer)||
               l.Figures is null||a.Figures is null||l.Figures.Length!=a.Figures.Length||l.Figures.Length>32)return false;
            var refs=t.Statement.Where(b=>b.Type=="image").Select(b=>b.AssetId).ToHashSet(StringComparer.Ordinal);
            return a.Figures.All(f=>f is not null)&&a.Figures.Select(f=>f.AssetId).Distinct(StringComparer.Ordinal).Count()==a.Figures.Length&&
                l.Figures.All(f=>f is not null)&&l.Figures.Select(f=>f.CropPngSha256).Distinct(StringComparer.Ordinal).Count()==l.Figures.Length&&
                refs.SetEquals(a.Figures.Select(f=>f.AssetId))&&l.Figures.Zip(a.Figures).All(pair=>Figure(pair.First,pair.Second,l,assets,a.SourceRowReviewSha256));
        }catch(Exception e)when(e is JsonException or InvalidOperationException or ArgumentException or KeyNotFoundException or FormatException or OverflowException or NullReferenceException){return false;}
    }
    internal static bool ValidManifest(PracticeImportManifest m,PracticeSourcePdfDescriptor d)=>IsSource(d)&&m.Tasks is {Length:>0}&&m.Tasks.Length<=d.SourceIndexEntryCount&&m.Tasks.All(t=>t?.UserPdfEvidence?.NativeExample is not null&&t.UserPdfEvidence.NativeAuthorial is not null)&&
        m.Tasks.Select(t=>t.UserPdfEvidence!.NativeExample!.LeafIndex).Distinct().Count()==m.Tasks.Length&&
        m.Tasks.Select(t=>t.UserPdfEvidence!.NativeAuthorial!.SourceRowReviewSha256).Distinct(StringComparer.Ordinal).Count()==m.Tasks.Length&&
        m.Tasks.Select(t=>t.UserPdfEvidence!.NativeAuthorial!.DifficultyReviewSha256).Distinct(StringComparer.Ordinal).Count()==m.Tasks.Length;
    private sealed record BankRow(string Id,string Title);
    internal static async Task RequireBankAsync(PlatformDbContext db,Guid w,PracticeSourcePdfDescriptor d,CancellationToken ct)
    {
        var rows=await db.Database.SqlQuery<BankRow>($"""SELECT bank_id AS "Id",title AS "Title" FROM platform."PracticeBanks" WHERE workspace_id={w} AND (lower(bank_id)=lower({d.BankId}) OR lower(title)=lower({d.Title})) LIMIT 3""").ToArrayAsync(ct);
        if(!(rows.Length==0||rows is [var b]&&b.Id==d.BankId&&b.Title==d.Title))throw new PracticeImportRejected("PRACTICE_USER_SOURCE_AUTHORIAL_BANK_CONFLICT");
    }
}
