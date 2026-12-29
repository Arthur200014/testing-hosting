using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Exact reviewed, fixed original Base02 measurement corpora. This mode binds
// public text and source bank only; answers/solutions/asset data are not edited
// or independently certified. Four exponent-loss records and one missing
// source-defective record are explicitly not admissible.
internal static partial class PracticeBankMetadataBackfill
{
    private const string AttributionMeasurement="exact-native-measurement-table-v1";
    private const string MeasurementWitnessSha="009a30391e7a014a2d063a21c5a610a62bf5797bf4db71c98be175a87b313dcc";
    private const string MeasurementPrefix="Установите соответствие между величинами и их возможными значениями: к каждому элементу первого столбца подберите соответствующий элемент из второго.";
    private const string MeasurementSuffix="Запишите в порядке букв А, Б, В, Г номера соответствующих значений без пробелов.";
    private const string MeasurementSelected="EXACT_NATIVE_SINGLE_TEXT_SOURCE_CONDITION_CURRENT_CAS";
    private const string MeasurementScientific="HOLD_CURRENT_PLAINTEXT_SCIENTIFIC_EXPONENT_SEMANTIC_LOSS";
    private const string MeasurementAbsent="HOLD_SOURCE_DEFECT_AND_ABSENT_CURRENT";
    private sealed record MeasurementAnchor(string Name,PracticeSourceTableCaptureProof.Scope Scope,string ObservationSha,int SelectedCount);
    private sealed record MeasurementArtifact(string Sha256,string Base64);
    private sealed record MeasurementReceipt(string Schema,MeasurementArtifact Receipt,MeasurementArtifact Compact);
    internal sealed record MeasurementSelectedRow(int Ordinal,Guid TaskId,int ExpectedRevision,string ExpectedDigest,string SourceId,string Uuid,string Href,string StatementDigest,string ReadingDigest);
    internal sealed record MeasurementVerifiedCorpus(Dictionary<int,MeasurementSelectedRow> Selected);
    private static readonly MeasurementAnchor[] MeasurementAnchors=[
        new("mass",new("https://bank-zadach.ru/tasks/8910dca2-175a-49d5-9532-00eb1114066a","Оценка массы, времени и объёма",63,"2026-12-29T01:46:13.936Z","2026-12-29T01:46:34.639Z",
            "65c4ffc39d29a28ae98cd1b1203999823f113f29a6333f969cf9b1d25a5dbecd","9ecde619aba9d9b8259e70c8a5702c917b962b147c564fe10565a1b2fc768caa","630c0def6542e4f66a66045b0ead3247122b2fc3eb1b6316cba91294d0ba19fe","5a2da6d5219b056999dc58b2d3aa3113308ae69d396ac25503b677f07d219801"),"9745c89ab30e3f8b9d763f55cdfba7d1385e1e2f7030ed3ad6682c43eec6d4f2",58),
        new("length",new("https://bank-zadach.ru/tasks/38b71131-1ac1-41af-afc9-4275309207d3","Оценка длины и площади",38,"2026-12-29T01:52:17.998Z","2026-12-29T01:52:26.832Z",
            "dbdc1f6b5d1953107f699ff864dc49d0d6a1ddadaf983e1aa3847e52f5ac9833","e7b7d1fc2c994198e7e6953d93ef3d31efdd9cdf0fe72f8b503ca529122c5971","12c5d7aa32d1cd78b27e63f12d14d268af182a3595cb5c158df635d26d480ce5","f8a1dbdce109536394f1ee4a4e89ff1102c6deb0d9a007f0a0462520f399e448"),"55432e472fbef63edb98a674a8ee5e561bda5976c15f8d4267763bbcea76265a",38)];
    private static MeasurementAnchor RequireMeasurementAnchor(PdfAttributionProof p,Evidence review)
    {
        var a=MeasurementAnchors.SingleOrDefault(x=>x.Scope.PdfSha==p.SourcePdfSha256);
        Need(a is not null,"ATTRIBUTION_MEASUREMENT_REVIEWED_CORPUS");var scope=a!.Scope;
        Need(p.CorpusMode==AttributionMeasurement&&p.WitnessSha256==MeasurementWitnessSha&&p.ObservationSha256==a.ObservationSha&&
            review.CaptureSha256==scope.CaptureSha&&p.HistoricalPdfSha256==scope.PdfSha&&p.SourceCount==scope.Count&&p.ThematicUrl==scope.Page&&
            p.CapturedUtc==scope.ObservedAt&&p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==2&&
            p.Topic=="Размеры и единицы измерения"&&p.Subtopic==scope.Subtopic&&review.RawLabel=="ФИПИ"&&review.BankId=="bank-zadach-fipi",
            "ATTRIBUTION_MEASUREMENT_REVIEWED_CORPUS");return a;
    }
    private static byte[] MeasurementDecode(MeasurementArtifact x,string expected,int max)
    {
        Need(x is not null&&x.Sha256==expected&&x.Base64 is {Length:>0}&&x.Base64.Length<=((max+2)/3)*4,"ATTRIBUTION_MEASUREMENT_CAPTURE");
        var b=new byte[max];Need(Convert.TryFromBase64String(x!.Base64,b,out var written)&&written>0,"ATTRIBUTION_MEASUREMENT_CAPTURE");
        var result=b[..written];Need(Convert.ToBase64String(result)==x.Base64&&Hash(result)==expected,"ATTRIBUTION_MEASUREMENT_CAPTURE");return result;
    }
    private static string MeasurementLiteralCell(string cell,string prefix)
    {
        Need(cell is {Length:>0 and <=4000}&&cell.StartsWith(prefix,StringComparison.Ordinal)&&cell.Length>prefix.Length&&
            (cell.EndsWith(';')||cell.EndsWith('.'))&&!cell.Any(char.IsControl),"ATTRIBUTION_MEASUREMENT_CELL");
        var t=cell[prefix.Length..^1];
        // Only literal numeric source wrappers, with independently confirmed
        // grouped thousands and decimal comma. No arbitrary TeX/whitespace loss.
        t=Regex.Replace(t,@"\$([0-9]+(?:\\,[0-9]{3})*(?:\{,\}[0-9]+)?)\$",m=>m.Groups[1].Value.Replace("\\,"," ",StringComparison.Ordinal).Replace("{,}",",",StringComparison.Ordinal));
        Need(!t.Contains('$')&&!t.Contains('\\')&&t.Length>0&&t==AttributionText(t,false),"ATTRIBUTION_MEASUREMENT_CELL");
        // Reviewed PDF typographic age range; do not normalize other hyphens or
        // arbitrary whitespace. Exactly nine approved mass rows use this form.
        return t.Replace("16 – 17 лет","16–17 лет",StringComparison.Ordinal);
    }
    internal static string RenderMeasurementNative(string[][] sourceCells,string[][] pdfCells)
    {
        Need(sourceCells is {Length:5}&&pdfCells is {Length:5}&&sourceCells.All(x=>x is {Length:2})&&pdfCells.All(x=>x is {Length:2})&&
            sourceCells[0].SequenceEqual(new[]{"ВЕЛИЧИНЫ","ЗНАЧЕНИЯ"},StringComparer.Ordinal)&&pdfCells[0].SequenceEqual(sourceCells[0],StringComparer.Ordinal),"ATTRIBUTION_MEASUREMENT_CELL");
        var left=new string[4];var right=new string[4];
        for(int i=1;i<=4;i++)
        {
            var a="АБВГ"[i-1]+") ";var number=i.ToString(CultureInfo.InvariantCulture);var b=number+") ";var sourceNumber="$"+number+"$ ) ";
            left[i-1]=MeasurementLiteralCell(sourceCells[i][0],a);right[i-1]=MeasurementLiteralCell(sourceCells[i][1],sourceNumber);
            // PDF cells are independently extracted and pinned. Do not repair
            // scientific exponents or tolerate reordered cells.
            Need(pdfCells[i][0]==a+left[i-1]+(i==4?".":";")&&pdfCells[i][1]==b+right[i-1]+(i==4?".":";"),"ATTRIBUTION_MEASUREMENT_CELL");
        }
        return MeasurementPrefix+"\n\nВЕЛИЧИНЫ\n"+string.Join("\n",left.Select((s,i)=>"АБВГ"[i]+") "+s))+"\n\nЗНАЧЕНИЯ\n"+
            string.Join("\n",right.Select((s,i)=>(i+1).ToString(CultureInfo.InvariantCulture)+") "+s))+"\n\n"+MeasurementSuffix;
    }
    internal static string MeasurementOrdinalStatus(string name,int ordinal)
    {
        Need(name=="mass"&&ordinal is >=1 and <=63||name=="length"&&ordinal is >=1 and <=38,"ATTRIBUTION_MEASUREMENT_HELD");
        if(name=="mass"&&ordinal is 4 or 5 or 17 or 54)return MeasurementScientific;
        if(name=="mass"&&ordinal==60)return MeasurementAbsent;
        return MeasurementSelected;
    }
    private static bool MeasurementCellArrayEqual(string[][] a,string[][] b)=>a.Length==b.Length&&a.Zip(b).All(x=>x.First.SequenceEqual(x.Second,StringComparer.Ordinal));
    private static MeasurementVerifiedCorpus ValidateMeasurementCorpus(PdfAttributionProof p,Evidence review,byte[] raw,byte[] witnessBytes,byte[] observation,byte[] pdf,CancellationToken ct)
    {
        var a=RequireMeasurementAnchor(p,review);var scope=a.Scope;
        // Fixed hashes ensure this is exactly the independently reviewed 101
        // record witness, not a caller-authored source/PDF/identity mapping.
        Need(Hash(witnessBytes)==MeasurementWitnessSha&&Hash(observation)==a.ObservationSha,"ATTRIBUTION_MEASUREMENT_REVIEWED_CORPUS");
        using var od=JsonDocument.Parse(observation);var o=od.RootElement;Need(ExactHomogeneousFields(o,["schema","receipt","compact"])&&
            ExactHomogeneousFields(o.GetProperty("receipt"),["sha256","base64"])&&ExactHomogeneousFields(o.GetProperty("compact"),["sha256","base64"]),"ATTRIBUTION_MEASUREMENT_CAPTURE");
        var wrapper=JsonSerializer.Deserialize<MeasurementReceipt>(observation,Json);Need(wrapper is not null&&wrapper.Schema=="tas-measurement-observation-artifacts-v1","ATTRIBUTION_MEASUREMENT_CAPTURE");
        var receipt=MeasurementDecode(wrapper!.Receipt,scope.ReceiptSha,65536);var compact=MeasurementDecode(wrapper.Compact,scope.CompactSha,4*1024*1024);
        PracticeSourceTableCaptureProof.CapturedTable[] captured;
        try{captured=PracticeSourceTableCaptureProof.Validate(scope,raw,receipt,compact,pdf);}catch(FormatException){throw new PracticeImportRejected("ATTRIBUTION_MEASUREMENT_CAPTURE");}
        var byUuid=captured.ToDictionary(x=>x.SourceUuid,StringComparer.Ordinal);
        using var wd=JsonDocument.Parse(witnessBytes);var w=wd.RootElement;Need(UniqueKeys(w)&&w.GetProperty("schema").GetString()=="tas-base02-native-table-source-witness-v1"&&
            w.GetProperty("sourceCards").GetInt32()==101&&w.GetProperty("exactNative").GetInt32()==96&&w.GetProperty("scientificExponentGeometryCount").GetInt32()==7&&
            w.GetProperty("heldAbsentMass60").ValueKind==JsonValueKind.True&&w.GetProperty("heldScientificExponentRows").EnumerateArray().Select(x=>x.GetInt32()).SequenceEqual(new[]{4,5,17,54}),"ATTRIBUTION_MEASUREMENT_WITNESS");
        var groups=w.GetProperty("groups").EnumerateArray().ToArray();Need(groups.Length==2&&groups.Sum(x=>x.GetProperty("rows").GetArrayLength())==101,"ATTRIBUTION_MEASUREMENT_WITNESS");
        var g=groups.Single(x=>x.GetProperty("scope").GetString()==a.Name);Need(g.GetProperty("sourcePdfSha256").GetString()==scope.PdfSha&&
            g.GetProperty("sourceRawCaptureSha256").GetString()==scope.CaptureSha&&g.GetProperty("sourceReceiptSha256").GetString()==scope.ReceiptSha&&
            g.GetProperty("sourceRows").GetInt32()==scope.Count,"ATTRIBUTION_MEASUREMENT_WITNESS");
        var seen=new HashSet<int>();var usedUuids=new HashSet<string>(StringComparer.Ordinal);var digests=new HashSet<string>(StringComparer.Ordinal);var readingDigests=new HashSet<string>(StringComparer.Ordinal);var selected=new Dictionary<int,MeasurementSelectedRow>();
        foreach(var row in g.GetProperty("rows").EnumerateArray())
        {
            ct.ThrowIfCancellationRequested();var n=row.GetProperty("sourcePdfOrdinal").GetInt32();var uid=row.GetProperty("sourceUuid").GetString()!;
            var cap=byUuid.GetValueOrDefault(uid);
            Need(n>=1&&n<=scope.Count&&seen.Add(n)&&usedUuids.Add(uid)&&cap is not null&&row.GetProperty("sourceObservedOrdinal").GetInt32()==cap.ObservationOrdinal&&
                row.GetProperty("sourceUrl").GetString()==cap.SourceHref&&row.GetProperty("sourceConditionLatex").GetString()==cap.FullCondition&&
                row.GetProperty("rawBankBadge").GetString()=="ФИПИ"&&row.GetProperty("observedAt").GetString()==scope.ObservedAt&&row.GetProperty("exportedAt").GetString()==scope.ExportedAt&&
                row.GetProperty("applyReady").ValueKind==JsonValueKind.False,"ATTRIBUTION_MEASUREMENT_WITNESS");
            var source=JsonSerializer.Deserialize<string[][][]>(row.GetProperty("sourceTables"),Json)!;var cells=JsonSerializer.Deserialize<string[][]>(row.GetProperty("originalPdfTableCells"),Json)!;
            Need(source is {Length:1}&&MeasurementCellArrayEqual(source[0],cap!.OrderedCells)&&cells is {Length:5},"ATTRIBUTION_MEASUREMENT_CELL");
            var expectedStatus=MeasurementOrdinalStatus(a.Name,n);var status=row.GetProperty("status").GetString();Need(status==expectedStatus,"ATTRIBUTION_MEASUREMENT_HELD");
            bool scientific=expectedStatus==MeasurementScientific;bool absent=expectedStatus==MeasurementAbsent;
            if(scientific)
            {
                Need(status==MeasurementScientific&&row.TryGetProperty("pdfScientificExponentGeometry",out var geometry)&&geometry.GetArrayLength()==(n==54?1:2)&&
                    Regex.IsMatch(cap!.FullCondition,@"10\^\{(?:24|-27)\}"),"ATTRIBUTION_MEASUREMENT_HELD");continue;
            }
            if(absent){Need(status==MeasurementAbsent&&!row.TryGetProperty("current",out _),"ATTRIBUTION_MEASUREMENT_HELD");continue;}
            Need(status==MeasurementSelected,"ATTRIBUTION_MEASUREMENT_HELD");
            var text=RenderMeasurementNative(source[0],cells);var blocks=row.GetProperty("nativeCurrentPublicStatement");
            Need(ValidAttributionBlocks(blocks,AttributionMeasurement)&&blocks[0].GetProperty("text").GetString()==text,"ATTRIBUTION_MEASUREMENT_WITNESS");
            var fingerprints=PracticeAliasFingerprintV1.Statement(blocks);var current=row.GetProperty("current");
            var task=current.GetProperty("taskId").GetGuid();var revision=current.GetProperty("expectedRevision").GetInt32();var digest=current.GetProperty("expectedDigest").GetString()!;var sourceId=current.GetProperty("sourceId").GetString()!;
            Need(task!=Guid.Empty&&revision>0&&ValidHash(digest)&&sourceId=="pdf:"+scope.PdfSha+":"+n.ToString(CultureInfo.InvariantCulture)&&
                current.GetProperty("statementExactDigest").GetString()==fingerprints.StatementExactDigest&&current.GetProperty("readingCandidateDigest").GetString()==fingerprints.ReadingCandidateDigest&&
                digests.Add(fingerprints.StatementExactDigest)&&readingDigests.Add(fingerprints.ReadingCandidateDigest),"ATTRIBUTION_MEASUREMENT_WITNESS");
            selected.Add(n,new(n,task,revision,digest,sourceId,uid,cap!.SourceHref,fingerprints.StatementExactDigest,fingerprints.ReadingCandidateDigest));
        }
        Need(seen.Count==scope.Count&&usedUuids.Count==scope.Count&&selected.Count==a.SelectedCount,"ATTRIBUTION_MEASUREMENT_WITNESS");return new(selected);
    }
    private static void ValidateMeasurementSelected(Entry row,Evidence review,MeasurementVerifiedCorpus corpus)
    {
        var p=review.Attribution!;RequireMeasurementAnchor(p,review);
        Need(corpus.Selected.TryGetValue(p.SourcePdfOrdinal,out var selected)&&selected!.TaskId==row.TaskId&&selected.ExpectedRevision==row.ExpectedRevision&&
            selected.ExpectedDigest==row.ExpectedDigest&&selected.SourceId==row.SourceId&&selected.Uuid==review.ObservedSourceId&&selected.Href==review.SourceRef&&
            selected.StatementDigest==p.StatementExactDigest,"ATTRIBUTION_MEASUREMENT_HELD");
    }
    private static async Task RequireUniqueCurrentMeasurementsAsync(PlatformDbContext db,Guid workspace,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        var selected=evidence.Where(e=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionMeasurement).ToArray();if(selected.Length==0)return;
        var rows=await db.Database.SqlQuery<PublicStructuralRow>($"""
            SELECT t.id AS "Id",r.number AS "Number",
               CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE NULL END AS "Statement"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
                ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE t.workspace_id={workspace} AND r.exam='ЕГЭ (базовый уровень)' AND r.subject={PracticeMathBlueprint.Subject} AND r.number=2
            LIMIT 10001
            """).ToArrayAsync(ct);
        Need(rows.Length<=10000,"ATTRIBUTION_CURRENT_SCOPE");var reading=new Dictionary<string,int>(StringComparer.Ordinal);var chosen=selected.ToDictionary(x=>x.TaskId);var matches=new Dictionary<Guid,string>();
        foreach(var row in rows)
        {
            ct.ThrowIfCancellationRequested();if(row.Statement is null)continue;using var doc=JsonDocument.Parse(row.Statement);
            var blocks=doc.RootElement;
            if(blocks.ValueKind!=JsonValueKind.Array||blocks.GetArrayLength() is <1 or >64||!blocks.EnumerateArray().All(x=>
                ExactHomogeneousFields(x,["type","text"])&&x.GetProperty("type").ValueKind==JsonValueKind.String&&x.GetProperty("type").GetString()=="text"&&x.GetProperty("text").ValueKind==JsonValueKind.String))continue;
            var f=PracticeAliasFingerprintV1.Statement(blocks);reading[f.ReadingCandidateDigest]=reading.GetValueOrDefault(f.ReadingCandidateDigest)+1;
            if(chosen.TryGetValue(row.Id,out var e)&&ValidAttributionBlocks(blocks,AttributionMeasurement)&&e.Attribution!.StatementExactDigest==f.StatementExactDigest)matches.Add(row.Id,f.ReadingCandidateDigest);
        }
        foreach(var e in selected)Need(matches.TryGetValue(e.TaskId,out var k)&&reading.GetValueOrDefault(k)==1,"ATTRIBUTION_CURRENT_SCOPE");
    }
}
