using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Offline-reviewed native text table proof. No SVG renderer, private solution
// comparison, or bank registry admission is performed here.
internal static partial class PracticeBankMetadataBackfill
{
    private const string AttributionNativeSelection="exact-native-selection-table-v1";
    private static readonly string[] NativeSourceCardFields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceConditionLatex","sourceFigureCount","sourceFigureMetadata","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
    private static readonly string[] NativeFigureFields=["src","alt","naturalWidth","naturalHeight","loaded","mediaPayloadVerified"];
    private static readonly string[] NativeSvgFields=["observedOrdinal","sourceUuid","rawBankBadge","observedSrc","downloadFileUuid","svgSha256","svgBytes"];
    private const string NativeOldSourceProof="user-visible hydrated card; exact full stem and source image metadata only, source SVG content NOT captured or matched; PDF exported with solutions, main method, explanations off; TAS join must be held pending independent media proof";
    private static readonly Dictionary<string,(string Noun,string Unit,string Separator)> NativeHeaders=new(StringComparer.Ordinal)
    {
        ["Номер экскурсии|Посещаемые объекты|Стоимость (руб.)"]=("Экскурсия","руб.","таблице."),
        ["Номер маршрута|Посещаемые города|Стоимость (руб.)"]=("Маршрут","руб.","таблице."),
        ["Номер билета|Набор аттракционов|Стоимость (руб.)"]=("Билет","руб.","таблице."),
        ["Номер билета|Аттракционы|Стоимость (руб.)"]=("Билет","руб.","два аттракциона."),
        ["Номер переводчика|Языки|Стоимость услуг (руб. в день)"]=("Переводчик","руб. в день","таблице."),
        ["Номер маршрута|Посещаемые объекты|Стоимость (руб.)"]=("Маршрут","руб.","таблице."),
        ["Номер набора|Инструменты|Стоимость (руб.)"]=("Набор","руб.","таблице."),
        ["Номер пиццы|Состав|Тип|Стоимость (руб.)"]=("Пицца","руб.","интернет-магазине."),
        ["Номер пиццы|Состав / название|Тип|Стоимость (руб.)"]=("Пицца","руб.","интернет-магазине.")
    };
    private static string NativeRenderSourceProse(string raw)
    {
        Need(raw is {Length:>0 and <=20000},"ATTRIBUTION_NATIVE_SOURCE");
        var rendered=Regex.Replace(raw,@"(?<![\p{L}\p{N}])\$([0-9]+(?:\\,[0-9]{3})*)\$(?![\p{L}\p{N}])",
            m=>m.Groups[1].Value.Replace("\\,"," ",StringComparison.Ordinal));
        Need(rendered==AttributionText(rendered,false),"ATTRIBUTION_NATIVE_SOURCE");return rendered;
    }
    private static string[] NativeSemanticTable(string[] lines,string[][] table,bool trailingSpace)
    {
        Need(lines is {Length:>0 and <=128}&&lines.All(x=>x is {Length:>0 and <=4000}&&!x.Any(char.IsControl))&&table is {Length:7}
            &&table.All(r=>r is {Length:3 or 4}&&r.All(x=>x is {Length:>0 and <=2000}&&!x.Any(char.IsControl)&&!x.Contains('|'))),
            "ATTRIBUTION_NATIVE_TABLE");
        Need(NativeHeaders.TryGetValue(string.Join("|",table[0]),out var h)&&
            (!trailingSpace||table[0].Length==3&&h.Unit=="руб."),"ATTRIBUTION_NATIVE_TABLE");
        var prose=string.Join(" ",lines);
        var at=prose.IndexOf(h.Separator,StringComparison.Ordinal);
        Need(at>0&&prose.IndexOf(h.Separator,at+h.Separator.Length,StringComparison.Ordinal)<0,"ATTRIBUTION_NATIVE_TABLE");
        var after=prose[(at+h.Separator.Length)..].Trim(' ');
        Need(after.Length>0,"ATTRIBUTION_NATIVE_TABLE");
        var result=new string[8];result[0]=prose[..(at+h.Separator.Length)]; result[7]=after;
        for(var i=1;i<=6;i++)
        {
            var cells=table[i];
            Need(cells.Length==table[0].Length&&cells[0]==i.ToString(CultureInfo.InvariantCulture)&&
                Regex.IsMatch(cells[^1],@"\A[0-9]+(?: [0-9]{3})*\z"),"ATTRIBUTION_NATIVE_TABLE");
            result[i]=cells.Length==3?$"{h.Noun} №{i}: {cells[1]} — {cells[2]} {h.Unit}":$"{h.Noun} №{i}: {cells[1]}; тип — {cells[2]}; стоимость — {cells[3]} {h.Unit}";
            if(trailingSpace)result[i]+=" ";
        }
        return result;
    }
    private static string NativeTableDigest(string[] lines,string[][] table,JsonElement blocks)
    {
        Need(blocks.ValueKind==JsonValueKind.Array&&blocks.GetArrayLength()==8&&UniqueKeys(blocks)&&
            blocks.EnumerateArray().All(x=>ExactHomogeneousFields(x,["type","text"])&&
                x.GetProperty("type").ValueKind==JsonValueKind.String&&x.GetProperty("type").GetString()=="text"&&
                x.GetProperty("text").ValueKind==JsonValueKind.String),"ATTRIBUTION_NATIVE_TABLE");
        var actual=blocks.EnumerateArray().Select(x=>x.GetProperty("text").GetString()!).ToArray();
        bool trailing=actual[1].EndsWith(' ');
        Need(actual.SequenceEqual(NativeSemanticTable(lines,table,trailing),StringComparer.Ordinal),"ATTRIBUTION_NATIVE_TABLE");
        return PracticeAliasFingerprintV1.Statement(blocks).StatementExactDigest;
    }

    internal sealed record NativeSelectionProof(string SvgFile,string SvgCaptureSha256);
    private sealed record NativeArtifact(string Sha256,string Base64);
    private sealed record NativeSelectionReceipt(string Schema,NativeArtifact OriginalObservation,NativeArtifact SvgManifest,
        NativeArtifact ObservedPathMap,NativeArtifact PdfUiMap,NativeArtifact VectorProof,NativeArtifact PdfTables,NativeArtifact VectorCells,NativeArtifact CellLabels);
    private sealed record NativeSourceCard(int ObservedOrdinal,string SourceUuid,string SourceUrl,string Topic,string Subtopic,int Number,string Exam,string Subject,
        string ThematicUrl,string SelectedFilter,string RawBankBadge,string SourceConditionLatex,int SourceFigureCount,NativeFigure[] SourceFigureMetadata,
        string ObservedAt,string ExportedAt,string ReexportPdfSha256,string SourceProof);
    private sealed record NativeFigure(string Src,string Alt,int NaturalWidth,int NaturalHeight,bool Loaded,bool MediaPayloadVerified);
    internal sealed record NativeSvg(int ObservedOrdinal,string SourceUuid,string RawBankBadge,string ObservedSrc,string DownloadFileUuid,string SvgSha256,int SvgBytes);
    internal sealed record NativeMapped(int ObservedOrdinal,string SourceUuid,string SourceUrl,string RawBankBadge,string SvgSha256,double NormalizedVectorRelativeError);
    internal sealed record NativeCurrent(Guid TaskId,int ExpectedRevision,string ExpectedDigest,string SourceId);
    internal sealed record NativeWitnessRow(int Ordinal,string[] ConditionLines,string[][] Table,JsonElement Blocks,string StatementExactDigest,string ReadingCandidateDigest,
        NativeMapped? Source,string Status,NativeCurrent? Current=null);
    internal sealed record NativeWitness(string Schema,string SourcePdfSha256,int Count,int Selected,int[] HeldPdfOrdinals,Dictionary<string,int> BankCounts,
        string SourceCaptureSha256,string SourceSvgManifestSha256,string VectorProofSha256,string PdfTableExtractionSha256,string VectorCellsSha256,
        string CellLabelsSha256,string Status,NativeWitnessRow[] Rows);
    internal sealed record NativeVerifiedCorpus(NativeWitness Witness,NativeSvg[] Svgs,Dictionary<string,int> StatementCounts,Dictionary<string,int> CanonicalCounts);
    internal sealed record NativeSvgCapture(string Schema,string SvgSha256,string Base64);
    // Fixed reviewed source corpus anchor. The server verifies exact reviewed
    // artifacts and semantic replay; it does NOT independently extract SVG/PDF
    // geometry. A different corpus needs a separately reviewed version, never a
    // caller-supplied replacement. This gate is mandatory at the owner endpoint.
    private static void RequireReviewedNativeCorpus(PdfAttributionProof p,Evidence review,byte[] observationBytes)
    {
        Need(p.SourcePdfSha256=="ee21b4df5389839574d717ca54567871c983c93e2d326eb45eaaf1d1294c8280"&&
            p.WitnessSha256=="2b0d84dda3903ed3fb8aa40b3a0c0d4d2cdca50c9f0cd7153f3bf377c987059d"&&
            review.CaptureSha256=="0bfb59c2b8b3f418f26fffb33d0678475c04b809337a4ed28b79c9f2189df378",
            "ATTRIBUTION_NATIVE_REVIEWED_CORPUS");
        var r=NativeJson<NativeSelectionReceipt>(observationBytes);
        Need(r.OriginalObservation?.Sha256=="94214e822eeae2992d6c1eac9b01f831038999dd65d294fc8bcca99c620eb54a"&&
            r.ObservedPathMap?.Sha256=="6faab7251401437c30ab1dfafb8c6b90a27de0b85376359452adcf2f49cdc963"&&
            r.PdfUiMap?.Sha256=="101f999f3168c0cb9dcd3db8b87142934f50a351aebbd9af80aa25665f8ed4ae"&&
            r.SvgManifest?.Sha256=="89a51f2b30942c50df0c196d0612f8d06ca85f81cc37cff460434e6e1b39ad0a"&&
            r.VectorProof?.Sha256=="fc74397ec300f4b67019ab8722d96281ac5e9aafd3730f5909682398d94fde44"&&
            r.PdfTables?.Sha256=="feefa62c440b4e33a13d55d491805e1f78b3ffdd7f4df014a239253bea303b96"&&
            r.VectorCells?.Sha256=="f0ae001ad076cc5340dd2a4d437a6db68947a495b7c0f751c38ec0a9c14b7f89"&&
            r.CellLabels?.Sha256=="645ba97cabd162798710230d8f48f48cd16ba1cb3ec80dacda5b929b55323c61",
            "ATTRIBUTION_NATIVE_REVIEWED_CORPUS");
    }
    private static byte[] NativeArtifactBytes(NativeArtifact? value,int max,string? expected=null)
    {
        Need(value is not null&&ValidHash(value.Sha256)&&(expected is null||expected==value.Sha256)&&
            value.Base64 is {Length:>0}&&value.Base64.Length<=((max+2)/3)*4,"ATTRIBUTION_NATIVE_ARTIFACT");
        var data=new byte[max];
        Need(Convert.TryFromBase64String(value.Base64,data,out int length)&&length>0&&length<=max,"ATTRIBUTION_NATIVE_ARTIFACT");
        Array.Resize(ref data,length);
        Need(Convert.ToBase64String(data)==value.Base64&&Hash(data)==value.Sha256,"ATTRIBUTION_NATIVE_ARTIFACT");
        return data;
    }
    private static byte[] NativeMap(NativeArtifact artifact,int bytes)
    {
        var raw=NativeArtifactBytes(artifact,((bytes+2)/3)*4+1);
        var text=new UTF8Encoding(false,true).GetString(raw);
        Need(text.EndsWith('\n'),"ATTRIBUTION_NATIVE_MAP");text=text[..^1];
        var decoded=new byte[bytes];
        Need(Convert.TryFromBase64String(text,decoded,out var n)&&n==bytes&&Convert.ToBase64String(decoded)==text,"ATTRIBUTION_NATIVE_MAP");
        return decoded;
    }
    private static T NativeJson<T>(byte[] bytes) where T:class
    {
        using var doc=JsonDocument.Parse(bytes);
        Need(UniqueKeys(doc.RootElement),"ATTRIBUTION_NATIVE_ARTIFACT");
        var value=JsonSerializer.Deserialize<T>(bytes,Json);
        Need(value is not null,"ATTRIBUTION_NATIVE_ARTIFACT");return value;
    }
    private static T[] NativeJsonLines<T>(byte[] raw,string[] fields,int count) where T:class
    {
        var lines=new UTF8Encoding(false,true).GetString(raw).Split('\n');
        if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];
        Need(lines.Length==count&&lines.All(x=>x.Length is >0 and <=65536),"ATTRIBUTION_NATIVE_CAPTURE");
        return lines.Select(x=>{
            using var doc=JsonDocument.Parse(x);
            Need(UniqueKeys(doc.RootElement)&&ExactHomogeneousFields(doc.RootElement,fields),"ATTRIBUTION_NATIVE_CAPTURE");
            if(typeof(T)==typeof(NativeSourceCard))
            {
                var figs=doc.RootElement.GetProperty("sourceFigureMetadata");
                Need(figs.ValueKind==JsonValueKind.Array&&figs.GetArrayLength()==1&&ExactHomogeneousFields(figs[0],NativeFigureFields),"ATTRIBUTION_NATIVE_CAPTURE");
            }
            var value=JsonSerializer.Deserialize<T>(x,Json);
            Need(value is not null,"ATTRIBUTION_NATIVE_CAPTURE");return value;
        }).ToArray();
    }
    private static bool NativeUuid(string? s)=>Guid.TryParseExact(s,"D",out var u)&&u!=Guid.Empty&&s==u.ToString("D");
    private static bool NativeBadge(string? s)=>s is "ФИПИ" or "Профиматика";
    // Original compact artifact is the observed downloaded-file UUID map
    // (network order), not the separate source image-path UUID. Its historical
    // wrapper field name is kept unchanged because original bytes are pinned.
    internal static bool NativeDownloadMapRowMatches(byte[] map,int ordinal,string downloadUuid)
        =>map.Length%16==0&&ordinal>0&&ordinal<=map.Length/16&&NativeUuid(downloadUuid)&&
            Convert.ToHexString(map.AsSpan((ordinal-1)*16,16)).Equals(downloadUuid.Replace("-","",StringComparison.Ordinal),StringComparison.OrdinalIgnoreCase);
    private static string NativePathUuid(string? s)
    {
        Need(s is {Length:>0 and <=200}&&Regex.IsMatch(s,@"\A/api/v1/task-images/[0-9a-f-]{36}/original\.svg\?v=[0-9a-f]{12}\z"),"ATTRIBUTION_NATIVE_CAPTURE");
        var id=s.Substring("/api/v1/task-images/".Length,36);
        Need(NativeUuid(id),"ATTRIBUTION_NATIVE_CAPTURE");return id;
    }
    private static string NativeText(JsonElement r,string name)
    {
        Need(r.ValueKind==JsonValueKind.Object&&r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String,"ATTRIBUTION_NATIVE_ARTIFACT");
        return r.GetProperty(name).GetString()!;
    }
    private static int NativeInt(JsonElement r,string name)
    {
        Need(r.ValueKind==JsonValueKind.Object&&r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out _),"ATTRIBUTION_NATIVE_ARTIFACT");
        return r.GetProperty(name).GetInt32();
    }
    private static string[][] NativeDecodeCells(JsonElement page,string[] labels,int ordinal)
    {
        Need(ExactHomogeneousFields(page,["page","gridX","gridY","cells"])&&NativeInt(page,"page")==ordinal,"ATTRIBUTION_NATIVE_CELLS");
        var cells=page.GetProperty("cells");var gridX=page.GetProperty("gridX");var gridY=page.GetProperty("gridY");
        Need(cells.ValueKind==JsonValueKind.Array&&cells.GetArrayLength()==7&&gridX.ValueKind==JsonValueKind.Array&&gridX.GetArrayLength() is 4 or 5&&
            gridY.ValueKind==JsonValueKind.Array&&gridY.GetArrayLength()==8,"ATTRIBUTION_NATIVE_CELLS");
        foreach(var g in new[]{gridX,gridY})
        {
            double previous=-1;
            foreach(var v in g.EnumerateArray())
            {
                Need(v.ValueKind==JsonValueKind.Number&&v.TryGetDouble(out var n)&&double.IsFinite(n)&&n>previous&&n<10000,"ATTRIBUTION_NATIVE_CELLS");
                previous=v.GetDouble();
            }
        }
        var result=new string[7][];
        for(var i=0;i<7;i++)
        {
            var row=cells[i];Need(row.ValueKind==JsonValueKind.Array&&row.GetArrayLength()==gridX.GetArrayLength()-1,"ATTRIBUTION_NATIVE_CELLS");
            result[i]=row.EnumerateArray().Select(c=>{
                Need(c.ValueKind==JsonValueKind.Array&&c.GetArrayLength() is 1 or 2,"ATTRIBUTION_NATIVE_CELLS");
                var glyphs=c.EnumerateArray().Select(l=>{
                    Need(l.ValueKind==JsonValueKind.Number&&l.TryGetInt32(out var n)&&n>=0&&n<labels.Length,"ATTRIBUTION_NATIVE_CELLS");return labels[l.GetInt32()];
                });
                return string.Join(" ",glyphs).Replace("пе- реводчика","переводчика",StringComparison.Ordinal);
            }).ToArray();
        }
        return result;
    }
    private static bool NativeTableEquals(string[][] left,string[][] right)=>left.Length==right.Length&&left.Zip(right).All(x=>x.First is not null&&x.Second is not null&&x.First.SequenceEqual(x.Second,StringComparer.Ordinal));

    // The full reviewed corpus is checked once per archive. Every original row
    // remains in the proof, including held rows; only selected SVG byte evidence
    // is supplied separately and never returned or rendered.
    internal static NativeVerifiedCorpus ValidateNativeSelectionCorpus(PdfAttributionProof p,Evidence review,byte[] raw,byte[] witnessBytes,byte[] observationBytes,CancellationToken ct)
    {
        Need(p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==6&&
            p.Topic=="Выбор оптимального варианта"&&p.Subtopic=="Подбор набора по нескольким условиям"&&p.SourceCount==136,"ATTRIBUTION_NATIVE_SCOPE");
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var wr=wd.RootElement;Need(UniqueKeys(wr)&&ExactHomogeneousFields(wr,["schema","sourcePdfSha256","count","selected","heldPdfOrdinals","bankCounts",
                "sourceCaptureSha256","sourceSvgManifestSha256","vectorProofSha256","pdfTableExtractionSha256","vectorCellsSha256","cellLabelsSha256","status","rows"])&&
                wr.GetProperty("rows").ValueKind==JsonValueKind.Array,"ATTRIBUTION_NATIVE_WITNESS");
            foreach(var r in wr.GetProperty("rows").EnumerateArray())
            {
                bool hasCurrent=r.ValueKind==JsonValueKind.Object&&r.TryGetProperty("current",out _);
                string[] fields=["ordinal","conditionLines","table","blocks","statementExactDigest","readingCandidateDigest","source","status"];
                Need(ExactHomogeneousFields(r,hasCurrent?[..fields,"current"]:fields)&&
                    (r.GetProperty("source").ValueKind==JsonValueKind.Null||ExactHomogeneousFields(r.GetProperty("source"),["observedOrdinal","sourceUuid","sourceUrl","rawBankBadge","svgSha256","normalizedVectorRelativeError"]))&&
                    (!hasCurrent||ExactHomogeneousFields(r.GetProperty("current"),["taskId","expectedRevision","expectedDigest","sourceId"])),"ATTRIBUTION_NATIVE_WITNESS");
            }
        }
        var w=NativeJson<NativeWitness>(witnessBytes);
        using(var od=JsonDocument.Parse(observationBytes))
        {
            var oroot=od.RootElement;
            string[] artifacts=["originalObservation","svgManifest","observedPathMap","pdfUiMap","vectorProof","pdfTables","vectorCells","cellLabels"];
            Need(UniqueKeys(oroot)&&ExactHomogeneousFields(oroot,[..artifacts,"schema"])&&
                artifacts.All(n=>ExactHomogeneousFields(oroot.GetProperty(n),["sha256","base64"])),"ATTRIBUTION_NATIVE_ARTIFACT");
        }
        var receipt=NativeJson<NativeSelectionReceipt>(observationBytes);
        Need(receipt.Schema=="tas-native-selection-source-receipt-v1"&&w.Schema=="tas-native-selection-source-witness-v1"&&
            w.SourcePdfSha256==p.SourcePdfSha256&&w.SourceCaptureSha256==review.CaptureSha256&&w.Count==p.SourceCount&&w.Rows is {Length:136}&&
            w.Rows.All(r=>r is not null)&&w.Rows.Select(r=>r.Ordinal).SequenceEqual(Enumerable.Range(1,p.SourceCount))&&w.Selected==133&&
            w.HeldPdfOrdinals is not null&&w.HeldPdfOrdinals.SequenceEqual(new[]{8,67,73})&&
            w.Status=="SOURCE_ONLY_NATIVE_PUBLIC_EXACT_REGISTRY_NOT_VALIDATED_NO_PRIVATE_QA","ATTRIBUTION_NATIVE_WITNESS");
        using var oldDoc=JsonDocument.Parse(NativeArtifactBytes(receipt.OriginalObservation,64*1024));
        var old=oldDoc.RootElement;
        Need(UniqueKeys(old)&&ExactHomogeneousFields(old,["source","sourceCardsObserved","distinctSourceUuids","selectedFilter","rawBadges","conditionFigures","loadedConditionFigures","figureFormat","observedAt","downloadedAt","pdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions","uiConditionWithRawRenderedTexFNV1a32","uiConditionPacketCharacters","visibleImageMetadataPacketFNV1a32","visibleImageMetadataPacketCharacters","manifestSha256","caveat"])&&
            NativeText(old,"source")==p.ThematicUrl&&NativeInt(old,"sourceCardsObserved")==p.SourceCount&&NativeInt(old,"distinctSourceUuids")==p.SourceCount&&
            NativeText(old,"selectedFilter")=="Все банки"&&NativeInt(old,"conditionFigures")==p.SourceCount&&NativeInt(old,"loadedConditionFigures")==p.SourceCount&&
            NativeText(old,"observedAt")==p.CapturedUtc&&ExactUtc(NativeText(old,"downloadedAt"))&&
            DateTimeOffset.Parse(NativeText(old,"downloadedAt"),CultureInfo.InvariantCulture)>=DateTimeOffset.Parse(p.CapturedUtc,CultureInfo.InvariantCulture)&&
            NativeText(old,"pdfSha256")==p.SourcePdfSha256&&NativeInt(old,"pdfPages")==p.SourceCount&&old.GetProperty("pdfHashMatchesHistorical").ValueKind==JsonValueKind.True&&
            NativeText(old,"pdfOptions")=="С решениями; Основной способ; Включить пояснения OFF"&&NativeText(old,"manifestSha256")==review.CaptureSha256&&
            NativeText(old,"figureFormat")=="SVG visible HTML image src; actual media payload not captured/verified; no native HTML table","ATTRIBUTION_NATIVE_OBSERVATION");
        var cards=NativeJsonLines<NativeSourceCard>(raw,NativeSourceCardFields,p.SourceCount);
        var svgs=NativeJsonLines<NativeSvg>(NativeArtifactBytes(receipt.SvgManifest,256*1024,w.SourceSvgManifestSha256),NativeSvgFields,p.SourceCount);
        var downloadMap=NativeMap(receipt.ObservedPathMap,p.SourceCount*16);
        var pdfMap=NativeMap(receipt.PdfUiMap,p.SourceCount);
        Need(pdfMap.Count(x=>x==0)==2&&pdfMap.Where(x=>x!=0).Distinct().Count()==p.SourceCount-2&&pdfMap.All(x=>x<=p.SourceCount),"ATTRIBUTION_NATIVE_MAP");
        var sourceIds=new HashSet<string>(StringComparer.Ordinal);var pathIds=new HashSet<string>(StringComparer.Ordinal);var downloadIds=new HashSet<string>(StringComparer.Ordinal);
        for(var n=1;n<=p.SourceCount;n++)
        {
            ct.ThrowIfCancellationRequested();var c=cards[n-1];var s=svgs[n-1];
            Need(c.ObservedOrdinal==n&&NativeUuid(c.SourceUuid)&&sourceIds.Add(c.SourceUuid)&&c.SourceUrl=="https://bank-zadach.ru/task/"+c.SourceUuid&&
                c.Topic==p.Topic&&c.Subtopic==p.Subtopic&&c.Number==p.Number&&c.Exam==p.Exam&&c.Subject==p.Subject&&c.ThematicUrl==p.ThematicUrl&&
                c.SelectedFilter=="Все банки"&&NativeBadge(c.RawBankBadge)&&c.SourceFigureCount==1&&c.SourceFigureMetadata is {Length:1}&&c.SourceFigureMetadata[0] is not null&&
                c.ObservedAt==p.CapturedUtc&&c.ExportedAt==NativeText(old,"downloadedAt")&&c.ReexportPdfSha256==p.SourcePdfSha256&&c.SourceProof==NativeOldSourceProof,
                "ATTRIBUTION_NATIVE_CAPTURE");
            var f=c.SourceFigureMetadata[0];var path=NativePathUuid(f.Src);
            Need(pathIds.Add(path)&&f.Loaded&&!f.MediaPayloadVerified&&f.NaturalWidth is >0 and <=10000&&f.NaturalHeight is >0 and <=10000&&ValidText(f.Alt,300)&&
                s.ObservedOrdinal==n&&s.SourceUuid==c.SourceUuid&&s.RawBankBadge==c.RawBankBadge&&s.ObservedSrc==f.Src&&NativeUuid(s.DownloadFileUuid)&&
                downloadIds.Add(s.DownloadFileUuid)&&NativeDownloadMapRowMatches(downloadMap,n,s.DownloadFileUuid)&&
                ValidHash(s.SvgSha256)&&s.SvgBytes is >0 and <=256*1024,"ATTRIBUTION_NATIVE_CAPTURE");
        }
        Need(!pathIds.Overlaps(downloadIds)&&!sourceIds.Overlaps(downloadIds)&&!sourceIds.Overlaps(pathIds)&&
            NativeInt(old.GetProperty("rawBadges"),"Профиматика")==cards.Count(c=>c.RawBankBadge=="Профиматика")&&
            NativeInt(old.GetProperty("rawBadges"),"ФИПИ")==cards.Count(c=>c.RawBankBadge=="ФИПИ")&&ExactHomogeneousFields(old.GetProperty("rawBadges"),["Профиматика","ФИПИ"]),"ATTRIBUTION_NATIVE_CAPTURE");
        using var vectorDoc=JsonDocument.Parse(NativeArtifactBytes(receipt.VectorProof,256*1024,w.VectorProofSha256));
        var vectors=vectorDoc.RootElement;
        Need(vectors.ValueKind==JsonValueKind.Array&&vectors.GetArrayLength()==p.SourceCount-2&&UniqueKeys(vectors),"ATTRIBUTION_NATIVE_VECTOR");
        var errors=new Dictionary<int,double>();var observedVector=new HashSet<int>();
        foreach(var v in vectors.EnumerateArray())
        {
            Need(v.ValueKind==JsonValueKind.Array&&v.GetArrayLength()==5&&v[0].ValueKind==JsonValueKind.Number&&v[0].TryGetInt32(out var o)&&o>=1&&o<=p.SourceCount&&
                v[1].ValueKind==JsonValueKind.Number&&v[1].TryGetInt32(out var i)&&i>=1&&i<=p.SourceCount&&
                v[2].ValueKind==JsonValueKind.Number&&v[2].TryGetDouble(out var e)&&double.IsFinite(e)&&e>=0&&e<0.0005&&
                v[3].ValueKind==JsonValueKind.String&&v[4].ValueKind==JsonValueKind.String,"ATTRIBUTION_NATIVE_VECTOR");
            var o2=v[0].GetInt32();var i2=v[1].GetInt32();var s=svgs[o2-1];
            Need(pdfMap[i2-1]==o2&&observedVector.Add(o2)&&errors.TryAdd(i2,v[2].GetDouble())&&v[3].GetString()==s.SvgSha256&&v[4].GetString()==s.RawBankBadge,
                "ATTRIBUTION_NATIVE_VECTOR");
        }
        using var tablesDoc=JsonDocument.Parse(NativeArtifactBytes(receipt.PdfTables,1024*1024,w.PdfTableExtractionSha256));
        using var cellsDoc=JsonDocument.Parse(NativeArtifactBytes(receipt.VectorCells,1024*1024,w.VectorCellsSha256));
        var tables=tablesDoc.RootElement;var cellRoot=cellsDoc.RootElement;
        Need(UniqueKeys(tables)&&tables.ValueKind==JsonValueKind.Array&&tables.GetArrayLength()==p.SourceCount&&UniqueKeys(cellRoot)&&ExactHomogeneousFields(cellRoot,["pages","groups"])&&
            cellRoot.GetProperty("pages").ValueKind==JsonValueKind.Array&&cellRoot.GetProperty("pages").GetArrayLength()==p.SourceCount&&
            cellRoot.GetProperty("groups").ValueKind==JsonValueKind.Array&&cellRoot.GetProperty("groups").GetArrayLength()==290,"ATTRIBUTION_NATIVE_CELLS");
        var labelText=new UTF8Encoding(false,true).GetString(NativeArtifactBytes(receipt.CellLabels,64*1024,w.CellLabelsSha256));
        Need(labelText.EndsWith('\n')&&!labelText.Contains('\r')&&!labelText.Contains('\uFEFF'),"ATTRIBUTION_NATIVE_CELLS");
        var labels=labelText[..^1].Split('\n');Need(labels.Length==290&&labels.All(x=>x.Length is >0 and <=300&&!x.Any(char.IsControl)),"ATTRIBUTION_NATIVE_CELLS");
        var counts=new Dictionary<string,int>(StringComparer.Ordinal);var canonicalCounts=new Dictionary<string,int>(StringComparer.Ordinal);var selectedIds=new HashSet<Guid>();var selectedBadges=new Dictionary<string,int>(StringComparer.Ordinal);
        foreach(var row in w.Rows)
        {
            ct.ThrowIfCancellationRequested();var n=row.Ordinal;var table=tables[n-1];var observed=pdfMap[n-1];
            Need(NativeInt(table,"ordinal")==n&&table.TryGetProperty("conditionLines",out var lines)&&lines.ValueKind==JsonValueKind.Array&&
                table.TryGetProperty("table",out var nativeTable)&&nativeTable.ValueKind==JsonValueKind.Array,"ATTRIBUTION_NATIVE_CELLS");
            var extractedLines=JsonSerializer.Deserialize<string[]>(table.GetProperty("conditionLines"),Json);
            var extractedTable=JsonSerializer.Deserialize<string[][]>(table.GetProperty("table"),Json);
            Need(extractedLines is not null&&extractedTable is not null&&row.ConditionLines is not null&&row.Table is not null&&
                extractedLines.SequenceEqual(row.ConditionLines,StringComparer.Ordinal)&&NativeTableEquals(extractedTable,row.Table)&&
                NativeTableEquals(NativeDecodeCells(cellRoot.GetProperty("pages")[n-1],labels,n),row.Table),"ATTRIBUTION_NATIVE_CELLS");
            var digest=NativeTableDigest(row.ConditionLines,row.Table,row.Blocks);
            var fp=PracticeAliasFingerprintV1.Statement(row.Blocks);
            Need(digest==row.StatementExactDigest&&fp.ReadingCandidateDigest==row.ReadingCandidateDigest,"ATTRIBUTION_NATIVE_WITNESS");
            counts[digest]=counts.GetValueOrDefault(digest)+1;
            var canonical=Hash(JsonSerializer.SerializeToUtf8Bytes(NativeSemanticTable(row.ConditionLines,row.Table,false),Json));
            canonicalCounts[canonical]=canonicalCounts.GetValueOrDefault(canonical)+1;
            if(observed==0)Need(row.Source is null&&!errors.ContainsKey(n),"ATTRIBUTION_NATIVE_VECTOR");
            else
            {
                var c=cards[observed-1];var s=svgs[observed-1];
                Need(row.Source is {} source&&source.ObservedOrdinal==observed&&source.SourceUuid==c.SourceUuid&&source.SourceUrl==c.SourceUrl&&
                    source.RawBankBadge==c.RawBankBadge&&source.SvgSha256==s.SvgSha256&&errors.TryGetValue(n,out var error)&&source.NormalizedVectorRelativeError==error&&
                    NativeRenderSourceProse(c.SourceConditionLatex)==string.Join(" ",row.ConditionLines),"ATTRIBUTION_NATIVE_SOURCE");
            }
            if(w.HeldPdfOrdinals.Contains(n))Need(row.Status=="HELD_NOT_SELECTED"&&row.Current is null,"ATTRIBUTION_NATIVE_WITNESS");
            else
            {
                Need(row.Status=="PUBLIC_NATIVE_EXACT_SOURCE_MATCH"&&row.Source is not null&&row.Current is {} current&&current.TaskId!=Guid.Empty&&
                    selectedIds.Add(current.TaskId)&&current.ExpectedRevision>0&&ValidHash(current.ExpectedDigest)&&
                    current.SourceId=="pdf:"+p.SourcePdfSha256+":"+n.ToString(CultureInfo.InvariantCulture),"ATTRIBUTION_NATIVE_WITNESS");
                var badge=row.Source.RawBankBadge;selectedBadges[badge]=selectedBadges.GetValueOrDefault(badge)+1;
            }
        }
        Need(selectedIds.Count==w.Selected&&w.BankCounts is not null&&selectedBadges.Count==w.BankCounts.Count&&selectedBadges.All(x=>w.BankCounts.GetValueOrDefault(x.Key)==x.Value),"ATTRIBUTION_NATIVE_WITNESS");
        return new(w,svgs,counts,canonicalCounts);
    }
    internal static async Task ValidateNativeSelectedSvgAsync(string root,Entry row,Evidence review,NativeVerifiedCorpus corpus,CancellationToken ct)
    {
        var p=review.Attribution!;var n=p.SourcePdfOrdinal;var selected=corpus.Witness.Rows[n-1];var proof=p.NativeSelection;
        Need(proof is not null&&ValidHash(proof.SvgCaptureSha256)&&proof.SvgFile=="captures/"+proof.SvgCaptureSha256+".json"&&
            !corpus.Witness.HeldPdfOrdinals.Contains(n)&&selected.Status=="PUBLIC_NATIVE_EXACT_SOURCE_MATCH"&&
            selected.Current is {} current&&current.TaskId==row.TaskId&&current.ExpectedRevision==row.ExpectedRevision&&current.ExpectedDigest==row.ExpectedDigest&&current.SourceId==row.SourceId&&
            selected.Source is {} source&&source.SourceUuid==review.ObservedSourceId&&source.SourceUrl==review.SourceRef&&source.RawBankBadge==review.RawLabel&&
            selected.StatementExactDigest==p.StatementExactDigest&&corpus.StatementCounts.GetValueOrDefault(p.StatementExactDigest)==1&&
            corpus.CanonicalCounts.GetValueOrDefault(Hash(JsonSerializer.SerializeToUtf8Bytes(NativeSemanticTable(selected.ConditionLines,selected.Table,false),Json)))==1,"ATTRIBUTION_NATIVE_SELECTED");
        var s=corpus.Svgs[selected.Source!.ObservedOrdinal-1];
        var bytes=await Bytes(SafeFile(root,proof.SvgFile),512*1024,ct);
        Need(Hash(bytes)==proof.SvgCaptureSha256,"ATTRIBUTION_NATIVE_SVG");
        using(var sd=JsonDocument.Parse(bytes))
            Need(UniqueKeys(sd.RootElement)&&ExactHomogeneousFields(sd.RootElement,["schema","svgSha256","base64"]),"ATTRIBUTION_NATIVE_SVG");
        var captured=NativeJson<NativeSvgCapture>(bytes);
        Need(captured.Schema=="tas-native-source-svg-v1"&&captured.SvgSha256==s.SvgSha256,"ATTRIBUTION_NATIVE_SVG");
        var rawSvg=NativeArtifactBytes(new(captured.SvgSha256,captured.Base64),256*1024,s.SvgSha256);
        Need(rawSvg.Length==s.SvgBytes,"ATTRIBUTION_NATIVE_SVG"); // opaque, inert, never rendered
    }

    // A native current row with the historical six-row ASCII-space variant
    // must not evade uniqueness. Only the exact native ordered eight text
    // blocks are considered; no prose, amounts, order or operator is changed.
    internal static string? NativeCurrentCanonicalKey(JsonElement blocks)
    {
        if(blocks.ValueKind!=JsonValueKind.Array||blocks.GetArrayLength()!=8||!UniqueKeys(blocks))return null;
        var texts=new List<string>();
        foreach(var b in blocks.EnumerateArray())
        {
            if(!ExactHomogeneousFields(b,["type","text"])||b.GetProperty("type").ValueKind!=JsonValueKind.String||
                b.GetProperty("type").GetString()!="text"||b.GetProperty("text").ValueKind!=JsonValueKind.String)return null;
            texts.Add(b.GetProperty("text").GetString()!);
        }
        var rows=texts.Skip(1).Take(6).ToArray();
        if(rows.All(r=>r.EndsWith(" руб. ",StringComparison.Ordinal)))
            for(int i=1;i<=6;i++)texts[i]=texts[i][..^1];
        else if(rows.Any(r=>r.EndsWith(' ')))return null;
        return Hash(JsonSerializer.SerializeToUtf8Bytes(texts,Json));
    }
    private static async Task RequireUniqueCurrentNativeTablesAsync(PlatformDbContext db,Guid workspace,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        var selected=evidence.Where(e=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionNativeSelection).ToArray();
        if(selected.Length==0)return;
        var rows=await db.Database.SqlQuery<PublicStructuralRow>($"""
            SELECT t.id AS "Id",r.number AS "Number",
               CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE NULL END AS "Statement"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
                ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE t.workspace_id={workspace} AND r.exam='ЕГЭ (базовый уровень)' AND r.subject={PracticeMathBlueprint.Subject}
                AND r.number=6
            LIMIT 10001
            """).ToArrayAsync(ct);
        Need(rows.Length<=10000,"ATTRIBUTION_CURRENT_SCOPE");
        var canonical=new Dictionary<string,int>(StringComparer.Ordinal);
        var selectedById=selected.ToDictionary(x=>x.TaskId);var matches=new Dictionary<Guid,string>();
        foreach(var row in rows)
        {
            ct.ThrowIfCancellationRequested();if(row.Statement is null)continue;
            using var doc=JsonDocument.Parse(row.Statement);
            var key=NativeCurrentCanonicalKey(doc.RootElement);if(key is null)continue;
            canonical[key]=canonical.GetValueOrDefault(key)+1;
            if(selectedById.TryGetValue(row.Id,out var chosen)&&PracticeAliasFingerprintV1.Statement(doc.RootElement).StatementExactDigest==chosen.Attribution!.StatementExactDigest)
                matches.Add(row.Id,key);
        }
        foreach(var e in selected)Need(matches.TryGetValue(e.TaskId,out var key)&&canonical.GetValueOrDefault(key)==1,"ATTRIBUTION_CURRENT_SCOPE");
    }
}
