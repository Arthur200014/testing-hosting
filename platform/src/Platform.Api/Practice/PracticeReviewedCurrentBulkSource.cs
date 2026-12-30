using System.Globalization;
using System.Diagnostics.CodeAnalysis;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

// Pure validated proof core; the separate operator supplies server-side pins.
// A future admission registry must supply independently reviewed immutable pins
// from server code, never from untrusted archive fields. Old proof modes/caps
// remain untouched. Exact current owner CAS and global DB checks are separate.
internal static class PracticeReviewedCurrentBulkSource
{
    internal const int MaximumBatch=100;
    internal const string Mode="reviewed-current-source-bulk-v1";
    internal sealed record ScopePin(string Name,string Route,int Number,string Topic,string Subtopic,
        string RawSha,string ReceiptSha,string PdfSha,string SelectionSha,string FingerprintSha,string AuditSha,
        int RawCount,int SelectedCount,int RawBytes,int ReceiptBytes,int PdfBytes,int SelectionBytes);
    internal sealed record Selected(Guid TaskId,string HistoricalSourceId,int ExpectedRevision,string ExpectedContentDigest,
        string SourceId,string SourceHref,string RawLabel,string BankId,int SourceOrdinal,int PdfOrdinal,string Exact,string Reading,string Text);
    internal sealed record Corpus(ScopePin Pin,Dictionary<Guid,Selected> Rows);
    static readonly UTF8Encoding Utf8=new(false,true);
    static readonly Dictionary<string,string> Banks=new(StringComparer.Ordinal){{"ФИПИ","bank-zadach-fipi"},{"Профиматика","bank-zadach-profimatika"},{"MathЕГЭ","bank-zadach-mathege"}};
    static void Need([DoesNotReturnIf(false)] bool b,string code){if(!b)throw new FormatException("CURRENT_BULK_"+code);}
    static string Hash(byte[] b)=>Convert.ToHexStringLower(SHA256.HashData(b));
    static bool IsHash(string? s)=>s is {Length:64}&&s.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
    static string S(JsonElement x,string k)=>x.GetProperty(k).GetString()??throw new FormatException("CURRENT_BULK_STRING");
    static int N(JsonElement x,string k)=>x.GetProperty(k).GetInt32();
    static bool T(JsonElement x,string k)=>x.GetProperty(k).ValueKind==JsonValueKind.True;
    static bool F(JsonElement x,string k)=>x.GetProperty(k).ValueKind==JsonValueKind.False;
    static bool Unique(JsonElement x)=>x.ValueKind switch {JsonValueKind.Object=>x.EnumerateObject().Select(p=>p.Name).Distinct(StringComparer.Ordinal).Count()==x.EnumerateObject().Count()&&x.EnumerateObject().All(p=>Unique(p.Value)),JsonValueKind.Array=>x.EnumerateArray().All(Unique),_=>true};
    static bool Fields(JsonElement x,params string[] k)=>x.ValueKind==JsonValueKind.Object&&x.EnumerateObject().Select(x=>x.Name).Order(StringComparer.Ordinal).SequenceEqual(k.Order(StringComparer.Ordinal),StringComparer.Ordinal);
    static JsonDocument Read(byte[] b,int cap){Need(b.Length>0&&b.Length<=cap,"SIZE");var d=JsonDocument.Parse(b,new JsonDocumentOptions{MaxDepth=12});Need(Unique(d.RootElement),"DUPLICATE_KEY");return d;}
    static bool Text(string? s,int max)=>s is {Length:>0}&&s.Length<=max&&s==s.Trim()&&s.IsNormalized(NormalizationForm.FormC)&&!s.Any(char.IsControl);
    static bool Uuid(string s)=>Guid.TryParseExact(s,"D",out var id)&&id!=Guid.Empty&&id.ToString("D")==s;
    static bool Slug(string s)=>s.Length is >=3 and <=160&&!Guid.TryParse(s,out _)&&Regex.IsMatch(s,@"\A[a-z0-9]+(?:-[a-z0-9]+)+\z",RegexOptions.CultureInvariant);
    internal static bool SourceId(string s)=>Uuid(s)||Slug(s);
    static bool Route(string s)=>s.StartsWith("https://bank-zadach.ru/tasks/",StringComparison.Ordinal)&&Uuid(s[29..]);
    static bool Historical(string s)=>Regex.IsMatch(s,@"\Apdf:[0-9a-f]{64}:(?:[1-9][0-9]{0,3}|10000)\z",RegexOptions.CultureInvariant)&&int.Parse(s[69..],CultureInfo.InvariantCulture)<=10000;
    static bool Utc(string s)=>DateTimeOffset.TryParseExact(s,"yyyy-MM-dd'T'HH:mm:ss.fff'Z'",CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out _);
    static string Normalize(string s)=>Regex.Replace(s.Normalize(NormalizationForm.FormC),@"[ \t\n\v\f\r\u00a0\u202f]+"," ").Trim(' ');
    // Exact legacy inline renderer only, not a math solver. The extra explicit
    // thin-space immediately before percent is presentation-only; never strip
    // general TeX spaces, math expressions, ambiguous commas or operator forms.
    internal static string? Render(string raw)
    {
        if(raw.Length is <=0 or >8192||raw.Any(c=>char.IsControl(c)&&c is not ('\t' or '\n' or '\v' or '\f' or '\r'))||raw.Contains("$$",StringComparison.Ordinal))return null;
        raw=Normalize(raw);if(!Text(raw,8192))return null;
        var rendered=Regex.Replace(raw,@"(?<![\p{L}\p{N}_])\$([0-9]+(?:\{,\}[0-9]+)?(?:(?:\\,| )?\\%)?|[AB])\$(?![\p{L}\p{N}_])",m=>m.Groups[1].Value.Replace("{,}",",",StringComparison.Ordinal).Replace("\\,","",StringComparison.Ordinal).Replace(" ","",StringComparison.Ordinal).Replace("\\%","%",StringComparison.Ordinal));
        return !rendered.Contains('$')&&!rendered.Contains('\\')&&Text(rendered,8192)&&Normalize(rendered)==rendered?rendered:null;
    }
    static void CheckPin(ScopePin p)
    {
        Need(Text(p.Name,100)&&Route(p.Route)&&p.Number is >=1 and <=19&&Text(p.Topic,180)&&Text(p.Subtopic,180)&&p.RawCount is >=1 and <=1000&&p.SelectedCount is >=1 and <=MaximumBatch&&p.SelectedCount<=p.RawCount&&new[]{p.RawSha,p.ReceiptSha,p.PdfSha,p.SelectionSha,p.FingerprintSha,p.AuditSha}.All(IsHash)&&p.RawBytes is >0 and <=8*1024*1024&&p.ReceiptBytes is >0 and <=65536&&p.PdfBytes is >0 and <=8*1024*1024&&p.SelectionBytes is >0 and <=512*1024,"PIN");
    }
    internal static Corpus Parse(ScopePin pin,byte[] raw,byte[] receipt,byte[] pdf,byte[] selection,CancellationToken ct=default)
    {
        CheckPin(pin);Need(raw.Length==pin.RawBytes&&receipt.Length==pin.ReceiptBytes&&pdf.Length==pin.PdfBytes&&selection.Length==pin.SelectionBytes&&Hash(raw)==pin.RawSha&&Hash(receipt)==pin.ReceiptSha&&Hash(pdf)==pin.PdfSha&&Hash(selection)==pin.SelectionSha,"PIN_DIGEST");
        Need(pdf.Length>=16&&pdf.AsSpan().StartsWith("%PDF-"u8)&&pdf.AsSpan(Math.Max(0,pdf.Length-1024)).IndexOf("%%EOF"u8)>=0,"PDF");
        using var a=Read(raw,8*1024*1024);using var b=Read(receipt,65536);using var c=Read(selection,512*1024);var x=a.RootElement;var r=b.RootElement;var s=c.RootElement;
        const string all="Банк задач\nВсе банки";const string exam="ЕГЭ (профильный уровень)";
        Need(Fields(x,"capturedUtc","filter","heading","rows","schema","url")&&S(x,"schema")=="source-observed-v1"&&S(x,"filter")==all&&S(x,"url")==pin.Route&&S(x,"heading")==pin.Subtopic&&Utc(S(x,"capturedUtc"))&&x.GetProperty("rows").ValueKind==JsonValueKind.Array&&x.GetProperty("rows").GetArrayLength()==pin.RawCount,"RAW");
        Need(Fields(r,"schema","exam","subject","number","topic","subtopic","sourceUrl","filterLiteral","captureUtc","sourceUiRawSha256","exportStartedUtc","exportCompletedUtc","solutionsEnabled","exportControl","selectedCards","pdfSha256","pdfBytes","selectedBankVerified","sourceHrefsVerified","fullPdfNativeConversionVerified","productionWrite")&&S(r,"schema")=="source-export-receipt-v1"&&S(r,"exam")==exam&&S(r,"subject")=="Математика"&&N(r,"number")==pin.Number&&S(r,"topic")==pin.Topic&&S(r,"subtopic")==pin.Subtopic&&S(r,"sourceUrl")==pin.Route&&S(r,"filterLiteral")==all&&S(r,"captureUtc")==S(x,"capturedUtc")&&S(r,"sourceUiRawSha256")==pin.RawSha&&Utc(S(r,"exportStartedUtc"))&&Utc(S(r,"exportCompletedUtc"))&&string.CompareOrdinal(S(r,"captureUtc"),S(r,"exportStartedUtc"))<=0&&string.CompareOrdinal(S(r,"exportStartedUtc"),S(r,"exportCompletedUtc"))<=0&&T(r,"solutionsEnabled")&&S(r,"exportControl")=="PDF → С решениями → Скачать"&&N(r,"selectedCards")==pin.RawCount&&S(r,"pdfSha256")==pin.PdfSha&&N(r,"pdfBytes")==pin.PdfBytes&&T(r,"selectedBankVerified")&&T(r,"sourceHrefsVerified")&&F(r,"fullPdfNativeConversionVerified")&&F(r,"productionWrite"),"RECEIPT");
        Need(Fields(s,"schema","scope","sourceCaptureSha256","sourceReceiptSha256","sourcePdfSha256","fingerprintSha256","auditSha256","applyReady","historicalImportOriginVerified","privateContentReviewed","pdfWitness","rows")&&S(s,"schema")==Mode&&S(s,"scope")==pin.Name&&S(s,"sourceCaptureSha256")==pin.RawSha&&S(s,"sourceReceiptSha256")==pin.ReceiptSha&&S(s,"sourcePdfSha256")==pin.PdfSha&&S(s,"fingerprintSha256")==pin.FingerprintSha&&S(s,"auditSha256")==pin.AuditSha&&F(s,"applyReady")&&F(s,"historicalImportOriginVerified")&&F(s,"privateContentReviewed")&&s.GetProperty("rows").ValueKind==JsonValueKind.Array&&s.GetProperty("rows").GetArrayLength()==pin.SelectedCount,"SELECTION");
        var cards=new Dictionary<int,(string Id,string Href,string? Text,string? Label)>() ;var hrefs=new HashSet<string>(StringComparer.Ordinal);var stems=new Dictionary<string,int>(StringComparer.Ordinal);int ordinal=0;
        foreach(var card in x.GetProperty("rows").EnumerateArray())
        {
            ct.ThrowIfCancellationRequested();ordinal++;Need(Fields(card,"condition","href","images","labels","ordinal")&&S(card,"ordinal")=="Задача "+ordinal.ToString(CultureInfo.InvariantCulture)&&N(card,"images")>=0,"CARD");
            var href=S(card,"href");Need(href.StartsWith("/task/",StringComparison.Ordinal)&&SourceId(href[6..])&&hrefs.Add(href),"CARD_ID");
            var conditions=card.GetProperty("condition");var labels=card.GetProperty("labels");Need(conditions.ValueKind==JsonValueKind.Array&&labels.ValueKind==JsonValueKind.Array&&conditions.EnumerateArray().All(v=>v.ValueKind==JsonValueKind.String)&&labels.EnumerateArray().All(v=>v.ValueKind==JsonValueKind.String),"CARD_SHAPE");
            string? stem=conditions.GetArrayLength()==1?Render(conditions[0].GetString()!):null;string? text=N(card,"images")==0?stem:null;string? label=labels.GetArrayLength()==1?labels[0].GetString():null;
            if(stem is not null)stems[stem]=stems.GetValueOrDefault(stem)+1;cards.Add(ordinal,(href[6..],"https://bank-zadach.ru"+href,text,label));
        }
        var pdfWitness=s.GetProperty("pdfWitness");Need(pdfWitness.ValueKind==JsonValueKind.Array&&pdfWitness.GetArrayLength()==pin.RawCount,"PDF_WITNESS");
        var pdfRows=new Dictionary<int,(string Poppler,string Fitz)>();var popCount=new Dictionary<string,int>(StringComparer.Ordinal);var fitzCount=new Dictionary<string,int>(StringComparer.Ordinal);int pdfOrdinal=0;
        foreach(var q in pdfWitness.EnumerateArray()){Need(Fields(q,"ordinal","popplerText","fitzText")&&N(q,"ordinal")==++pdfOrdinal,"PDF_WITNESS");var pop=S(q,"popplerText");var fitz=S(q,"fitzText");Need(Text(pop,20000)&&Text(fitz,20000)&&Normalize(pop)==pop&&Normalize(fitz)==fitz,"PDF_WITNESS");pdfRows.Add(pdfOrdinal,(pop,fitz));popCount[pop]=popCount.GetValueOrDefault(pop)+1;fitzCount[fitz]=fitzCount.GetValueOrDefault(fitz)+1;}
        var selected=new Dictionary<Guid,Selected>();var sourceOrd=new HashSet<int>();var pdfOrd=new HashSet<int>();var oldIds=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);
        foreach(var row in s.GetProperty("rows").EnumerateArray())
        {
            ct.ThrowIfCancellationRequested();Need(Fields(row,"taskId","historicalSourceId","expectedRevision","expectedContentDigest","sourceId","sourceHref","rawLabel","bankId","sourceOrdinal","pdfOrdinal","pdfPopplerText","pdfFitzText","statementExactDigest","readingCandidateDigest","sourceUuidVerified","historicalImportOriginVerified","privateContentReviewed","applyReady"),"ROW");
            var id=row.GetProperty("taskId").GetGuid();var old=S(row,"historicalSourceId");var rev=N(row,"expectedRevision");var digest=S(row,"expectedContentDigest");var si=S(row,"sourceId");var href=S(row,"sourceHref");var label=S(row,"rawLabel");var bank=S(row,"bankId");var so=N(row,"sourceOrdinal");var po=N(row,"pdfOrdinal");var ed=S(row,"statementExactDigest");var rd=S(row,"readingCandidateDigest");
            Need(id!=Guid.Empty&&Historical(old)&&oldIds.Add(old)&&rev is >0 and <int.MaxValue&&IsHash(digest)&&SourceId(si)&&cards.ContainsKey(so)&&sourceOrd.Add(so)&&po>=1&&po<=pin.RawCount&&pdfOrd.Add(po)&&cards[so].Id==si&&cards[so].Href==href&&cards[so].Label==label&&Banks.TryGetValue(label,out var canonical)&&bank==canonical&&cards[so].Text is not null&&stems[cards[so].Text!]==1,"ROW_BINDING");
            var card=cards[so];
            // These are independently reviewed, immutable source witness strings;
            // exact equality to the raw renderer is replayed here. The PDF bytes
            // are pinned, not silently equated to an archived import origin.
            Need(S(row,"pdfPopplerText")==card.Text&&S(row,"pdfFitzText")==card.Text&&pdfRows[po].Poppler==card.Text&&pdfRows[po].Fitz==card.Text&&popCount[card.Text!]==1&&fitzCount[card.Text!]==1&&F(row,"historicalImportOriginVerified")&&F(row,"privateContentReviewed")&&F(row,"applyReady")&&(Uuid(si)?T(row,"sourceUuidVerified"):F(row,"sourceUuidVerified"))&&IsHash(ed)&&IsHash(rd)&&exacts.Add(ed)&&readings.Add(rd),"ROW_WITNESS");
            var blocks=JsonSerializer.SerializeToElement(new[]{new{type="text",text=card.Text}});var fp=PracticeAliasFingerprintV1.Statement(blocks);
            Need(fp.StatementExactDigest==ed&&fp.ReadingCandidateDigest==rd&&selected.TryAdd(id,new(id,old,rev,digest,si,href,label,bank,so,po,ed,rd,card.Text)),"ROW_FINGERPRINT");
        }
        Need(selected.Count==pin.SelectedCount,"FULL_SELECTION");return new(pin,selected);
    }
    // Selection registry is server-owned; all registered selected rows must occur
    // exactly once per corpus, and all corpora remain distinct. No legacy type
    // enters this batch function. Call after complete per-scope Parse validation.
    internal static void RequireBatch(IReadOnlyCollection<Corpus> corpora,IReadOnlyCollection<Selected> manifest)
    {
        Need(corpora.Count is >=1 and <=16&&manifest.Count is >=1 and <=MaximumBatch&&corpora.Sum(c=>c.Rows.Count)==manifest.Count&&manifest.Select(x=>x.TaskId).Distinct().Count()==manifest.Count&&corpora.Select(c=>(c.Pin.FingerprintSha,c.Pin.AuditSha)).Distinct().Count()==1,"BATCH");
        var names=new HashSet<string>(StringComparer.Ordinal);var routes=new HashSet<string>(StringComparer.Ordinal);var raw=new HashSet<string>(StringComparer.Ordinal);var pdf=new HashSet<string>(StringComparer.Ordinal);var ids=new HashSet<Guid>();var hrefs=new HashSet<string>(StringComparer.Ordinal);var olds=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var reads=new HashSet<string>(StringComparer.Ordinal);var m=manifest.ToDictionary(x=>x.TaskId);
        foreach(var c in corpora){Need(names.Add(c.Pin.Name)&&routes.Add(c.Pin.Route)&&raw.Add(c.Pin.RawSha)&&pdf.Add(c.Pin.PdfSha)&&c.Rows.Count==c.Pin.SelectedCount,"BATCH_SCOPE");foreach(var x in c.Rows.Values)Need(ids.Add(x.TaskId)&&hrefs.Add(x.SourceHref)&&olds.Add(x.HistoricalSourceId)&&exacts.Add(x.Exact)&&reads.Add(x.Reading)&&m.TryGetValue(x.TaskId,out var row)&&row==x,"BATCH_ASSOCIATION");}
    }
}
