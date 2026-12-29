using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.Practice;

// Offline provenance preflight ONLY. Not wired to metadata plan/apply and cannot
// certify current content, original PDF semantics, source aliases or bank IDs.
internal static class PracticeSourceTableCaptureProof
{
    internal sealed record Scope(string Page,string Subtopic,int Count,string ObservedAt,string ExportedAt,
        string CaptureSha,string ReceiptSha,string CompactSha,string PdfSha);
    internal sealed record CapturedTable(int ObservationOrdinal,string SourceUuid,string SourceHref,
        string FullCondition,string[][] OrderedCells);
    private static readonly UTF8Encoding Utf8 = new(false,true);
    private const string Topic = "Размеры и единицы измерения";
    private const string Exam = "ЕГЭ (базовый уровень)";
    private const string Filter = "Все банки";
    private const string Badge = "ФИПИ";
    private const string Proof = "user-visible hydrated card; exact structured table cells and full condition; PDF with solutions main method explanations off; TAS join still pending";
    private const string Prefix = "Установите соответствие между величинами и их возможными значениями: к каждому элементу первого столбца подберите соответствующий элемент из второго. ";
    private const string Suffix = " В таблице под каждой буквой, соответствующей величине, укажите номер её возможного значения.";
    private const string Caveat = "Source evidence only, not matched TAS IDs, private source answer/solution keys not read from cards, independent PDF table and solution verification pending.";
    internal static string Sha(byte[] b)=>Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant();
    internal static string Fnv(string s)
    {
        uint h=2166136261;
        foreach(char ch in s) h=unchecked((h^(uint)ch)*16777619);
        return h.ToString("x",CultureInfo.InvariantCulture);
    }
    private static void Need(bool b)
    {
        if(!b) throw new FormatException("TABLE_SOURCE_CAPTURE_REJECTED");
    }
    private static void Keys(JsonElement e,params string[] keys)
    {
        Need(e.ValueKind==JsonValueKind.Object);
        var names=e.EnumerateObject().Select(x=>x.Name).ToArray();
        Need(names.Length==keys.Length&&names.Distinct(StringComparer.Ordinal).Count()==keys.Length
            &&keys.All(k=>names.Contains(k,StringComparer.Ordinal)));
    }
    private static string Str(JsonElement e,string k)=>Text(e.GetProperty(k));
    private static string Text(JsonElement v)
    {
        Need(v.ValueKind==JsonValueKind.String);
        var s=v.GetString()!;
        Need(s.Length>0&&s.Length<=16384&&s.Trim()==s&&!s.Any(c=>char.IsControl(c)||c=='\uFFFD')&&Utf8.GetByteCount(s)>0);
        return s;
    }
    private static int Int(JsonElement e,string k)
    {
        var v=e.GetProperty(k);
        Need(v.ValueKind==JsonValueKind.Number&&v.TryGetInt32(out _));
        var n=v.GetInt32();
        Need(v.GetRawText()==n.ToString(CultureInfo.InvariantCulture));
        return n;
    }
    private static bool CanonUuid(string s)=>Guid.TryParseExact(s,"D",out var g)&&g!=Guid.Empty&&g.ToString("D")==s;
    private static bool ExactUtc(string s)=>DateTimeOffset.TryParseExact(s,"yyyy-MM-dd'T'HH:mm:ss.fff'Z'",
        CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out _);
    // The four expected digests come from separately trusted immutable evidence, never
    // self-asserted by the caller's capture. Receipt FNV is a secondary completeness check.
    internal static CapturedTable[] Validate(Scope scope,byte[] capture,byte[] receipt,byte[] compact,byte[] pdf)
    {
        Need(scope.Count is >0 and <=10000&&capture.Length<=4*1024*1024&&receipt.Length<=65536&&compact.Length<=4*1024*1024
            &&pdf.Length<=16*1024*1024&&pdf.Length>5&&pdf.AsSpan(0,5).SequenceEqual("%PDF-"u8));
        Need(Sha(capture)==scope.CaptureSha&&Sha(receipt)==scope.ReceiptSha&&Sha(compact)==scope.CompactSha&&Sha(pdf)==scope.PdfSha);
        const string pagePrefix="https://bank-zadach.ru/tasks/";
        Need(scope.Page.StartsWith(pagePrefix,StringComparison.Ordinal)&&CanonUuid(scope.Page[pagePrefix.Length..])
            &&scope.Subtopic is "Оценка массы, времени и объёма" or "Оценка длины и площади"
            &&ExactUtc(scope.ObservedAt)&&ExactUtc(scope.ExportedAt)&&string.CompareOrdinal(scope.ObservedAt,scope.ExportedAt)<=0);
        using var r=JsonDocument.Parse(receipt);
        var root=r.RootElement;
        Keys(root,"source","sourceCardsObserved","distinctSourceUuids","selectedFilter","rawBadges","conditionFigures","structuredTablesPerCondition",
            "observedAt","downloadedAt","pdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions","uiConditionWithRawRenderedTexFNV1a32",
            "uiConditionPacketCharacters","compactTablePacketFNV1a32","manifestSha256","caveat");
        var badges=root.GetProperty("rawBadges"); Keys(badges,Badge);
        Need(Str(root,"source")==scope.Page&&Int(root,"sourceCardsObserved")==scope.Count&&Int(root,"distinctSourceUuids")==scope.Count
            &&Str(root,"selectedFilter")==Filter&&Int(badges,Badge)==scope.Count&&Int(root,"conditionFigures")==0&&Int(root,"structuredTablesPerCondition")==1
            &&Str(root,"observedAt")==scope.ObservedAt&&Str(root,"downloadedAt")==scope.ExportedAt&&Str(root,"pdfSha256")==scope.PdfSha
            &&Int(root,"pdfPages")==scope.Count&&root.GetProperty("pdfHashMatchesHistorical").ValueKind==JsonValueKind.True
            &&Str(root,"pdfOptions")=="С решениями; Основной способ; Включить пояснения OFF"
            &&Str(root,"manifestSha256")==scope.CaptureSha&&Str(root,"caveat")==Caveat);
        var lines=Utf8.GetString(capture).Split('\n');
        Need(lines.Length==scope.Count+1&&lines[^1]=="");
        var seen=new HashSet<string>(StringComparer.Ordinal);
        var conditions=new List<string>();
        var tables=new List<string>();
        var result=new List<CapturedTable>();
        for(int i=0;i<scope.Count;i++)
        {
            using var doc=JsonDocument.Parse(lines[i]);
            var row=doc.RootElement;
            Keys(row,"exam","exportedAt","number","observedAt","observedOrdinal","rawBankBadge","reexportPdfSha256","selectedFilter",
                "sourceConditionLatex","sourceFigureCount","sourceProof","sourceTables","sourceUrl","sourceUuid","subject","subtopic","thematicUrl","topic");
            var uuid=Str(row,"sourceUuid");
            var href=Str(row,"sourceUrl");
            int ordinal=i+1;
            Need(Int(row,"observedOrdinal")==ordinal&&CanonUuid(uuid)&&seen.Add(uuid)&&href=="https://bank-zadach.ru/task/"+uuid
                &&Str(row,"topic")==Topic&&Str(row,"subtopic")==scope.Subtopic&&Int(row,"number")==2&&Str(row,"exam")==Exam
                &&Str(row,"subject")=="Математика"&&Str(row,"thematicUrl")==scope.Page&&Str(row,"selectedFilter")==Filter&&Str(row,"rawBankBadge")==Badge
                &&Int(row,"sourceFigureCount")==0&&Str(row,"observedAt")==scope.ObservedAt&&Str(row,"exportedAt")==scope.ExportedAt
                &&Str(row,"reexportPdfSha256")==scope.PdfSha&&Str(row,"sourceProof")==Proof);
            var ts=row.GetProperty("sourceTables");
            Need(ts.ValueKind==JsonValueKind.Array&&ts.GetArrayLength()==1);
            var t=ts[0];
            Need(t.ValueKind==JsonValueKind.Array&&t.GetArrayLength()==5);
            var cells=new string[5][];
            var compactCells=new List<string>();
            for(int j=0;j<5;j++)
            {
                var rr=t[j]; Need(rr.ValueKind==JsonValueKind.Array&&rr.GetArrayLength()==2);
                var a=Text(rr[0]); var b=Text(rr[1]); cells[j]=new[]{a,b};
                if(j==0) Need(a=="ВЕЛИЧИНЫ"&&b=="ЗНАЧЕНИЯ");
                else
                {
                    var left="АБВГ"[j-1]+") ";
                    var right="$"+j.ToString(CultureInfo.InvariantCulture)+"$ ) ";
                    Need(a.StartsWith(left,StringComparison.Ordinal)&&a.Length>left.Length&&b.StartsWith(right,StringComparison.Ordinal)&&b.Length>right.Length
                        &&!a.Contains('|')&&!b.Contains('|'));
                    compactCells.Add(a[left.Length..]); compactCells.Add(b[right.Length..]);
                }
            }
            var condition=Str(row,"sourceConditionLatex");
            Need(condition==Prefix+string.Join(" ",cells.SelectMany(x=>x))+Suffix);
            var n=ordinal.ToString(CultureInfo.InvariantCulture);
            conditions.Add(n+"\t"+uuid+"\t"+condition);
            tables.Add(n+"|"+uuid+"|"+string.Join("|",compactCells));
            result.Add(new(ordinal,uuid,href,condition,cells));
        }
        var cPacket=string.Join("\n",conditions); var tPacket=string.Join("\n",tables);
        Need(Fnv(cPacket)==Str(root,"uiConditionWithRawRenderedTexFNV1a32")&&cPacket.Length==Int(root,"uiConditionPacketCharacters")
            &&Fnv(tPacket)==Str(root,"compactTablePacketFNV1a32")&&Utf8.GetString(compact)==tPacket+"\n");
        return result.ToArray();
    }
}
