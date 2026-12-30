using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
namespace TestingHosting.Platform.Practice;
// Offline metadata-only proof core. This is not a content-equivalence or private
// review claim. A production integration must use compiled independently reviewed
// pins and under-lock current public CAS/global uniqueness/alias/registry checks.
internal static class PracticeReviewedOriginalOccurrence
{
 internal const string Mode="reviewed-exact-original-pdf-occurrence-metadata-v1";internal const int MaximumBatch=100;
 internal sealed record Pin(string Name,string Route,int Number,string Topic,string Subtopic,string RawSha,string ReceiptSha,string PdfSha,string ReviewSha,string SelectionSha,string FingerprintSha,string AuditSha,int SourceCount,int PdfCount,int CurrentHistoricalCount,int SelectedCount,int RawBytes,int ReceiptBytes,int PdfBytes,int ReviewBytes,int SelectionBytes,string ReceiptKind);
 internal sealed record Item(Guid TaskId,string SourceId,int Revision,string Digest,string Exact,string Reading,int SourceOrdinal,int PdfOrdinal,string Href,string Label,string Bank);
 internal sealed record Corpus(Pin Scope,Dictionary<Guid,Item> Rows);
 static readonly UTF8Encoding Utf8=new(false,true);static readonly Dictionary<string,string> Banks=new(StringComparer.Ordinal){{"ФИПИ","bank-zadach-fipi"},{"Профиматика","bank-zadach-profimatika"},{"MathЕГЭ","bank-zadach-mathege"}};
 static void Need([DoesNotReturnIf(false)]bool b,string code){if(!b)throw new FormatException("ORIGINAL_OCCURRENCE_"+code);}
 static string H(byte[] b)=>Convert.ToHexStringLower(SHA256.HashData(b));static bool Hex(string? s)=>s is {Length:64}&&s.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
 static bool Uuid(string s)=>Guid.TryParseExact(s,"D",out var id)&&id!=Guid.Empty&&id.ToString("D")==s;
 static bool Slug(string s)=>s.Length is >=3 and <=160&&!Guid.TryParse(s,out _)&&Regex.IsMatch(s,@"\A[a-z0-9]+(?:-[a-z0-9]+)+\z",RegexOptions.CultureInvariant);
 static bool Route(string s)=>s.StartsWith("https://bank-zadach.ru/tasks/",StringComparison.Ordinal)&&Uuid(s[29..]);
 static bool Utc(string s)=>DateTimeOffset.TryParseExact(s,"yyyy-MM-dd'T'HH:mm:ss.fff'Z'",CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out _);
 static bool Text(string? s,int max)=>s is {Length:>0}&&s.Length<=max&&s==s.Trim()&&!s.Any(char.IsControl);
 static string S(JsonElement x,string k)=>x.GetProperty(k).GetString()??throw new FormatException("ORIGINAL_OCCURRENCE_STRING");static int N(JsonElement x,string k)=>x.GetProperty(k).GetInt32();static bool T(JsonElement x,string k)=>x.GetProperty(k).ValueKind==JsonValueKind.True;static bool F(JsonElement x,string k)=>x.GetProperty(k).ValueKind==JsonValueKind.False;
 static bool Unique(JsonElement x)=>x.ValueKind switch{JsonValueKind.Object=>x.EnumerateObject().Select(p=>p.Name).Distinct(StringComparer.Ordinal).Count()==x.EnumerateObject().Count()&&x.EnumerateObject().All(p=>Unique(p.Value)),JsonValueKind.Array=>x.EnumerateArray().All(Unique),_=>true};
 static bool Fields(JsonElement x,params string[] k)=>x.ValueKind==JsonValueKind.Object&&x.EnumerateObject().Select(p=>p.Name).Order(StringComparer.Ordinal).SequenceEqual(k.Order(StringComparer.Ordinal),StringComparer.Ordinal);
 static JsonDocument Read(byte[] b,int cap){Need(b.Length>0&&b.Length<=cap,"SIZE");var d=JsonDocument.Parse(b,new JsonDocumentOptions{MaxDepth=24});Need(Unique(d.RootElement),"DUPLICATE_KEY");return d;}
 // Deterministic canonical reviewer-row wire hash; not an authority by itself.
 static string CanonicalSha(JsonElement row){using var m=new MemoryStream();using(var w=new Utf8JsonWriter(m,new JsonWriterOptions{Encoder=JavaScriptEncoder.UnsafeRelaxedJsonEscaping})){void Write(JsonElement x){switch(x.ValueKind){case JsonValueKind.Object:w.WriteStartObject();foreach(var p in x.EnumerateObject().OrderBy(p=>p.Name,StringComparer.Ordinal)){w.WritePropertyName(p.Name);Write(p.Value);}w.WriteEndObject();break;case JsonValueKind.Array:w.WriteStartArray();foreach(var a in x.EnumerateArray())Write(a);w.WriteEndArray();break;case JsonValueKind.String:w.WriteStringValue(x.GetString());break;default:w.WriteRawValue(x.GetRawText());break;}}Write(row);}return H(m.ToArray());}
 static void CheckPin(Pin p){Need(Text(p.Name,100)&&Route(p.Route)&&p.Number is >=1 and <=19&&Text(p.Topic,180)&&Text(p.Subtopic,180)&&new[]{p.RawSha,p.ReceiptSha,p.PdfSha,p.ReviewSha,p.SelectionSha,p.FingerprintSha,p.AuditSha}.All(Hex)&&p.SourceCount is >=1 and <=1000&&p.PdfCount is >=1 and <=1000&&p.CurrentHistoricalCount>=p.SelectedCount&&p.CurrentHistoricalCount<=p.PdfCount&&p.SelectedCount is >=1 and <=MaximumBatch&&p.SelectedCount<=p.SourceCount&&p.RawBytes is >0 and <=8*1024*1024&&p.ReceiptBytes is >0 and <=65536&&p.PdfBytes is >0 and <=8*1024*1024&&p.ReviewBytes is >0 and <=4*1024*1024&&p.SelectionBytes is >0 and <=4*1024*1024&&p.ReceiptKind is "rechecked-original-v1" or "historical-original-pdf-v1","PIN");}
 static bool CurrentMatches(JsonElement fp,Item i,Pin p)=>fp.GetProperty("taskId").GetGuid()==i.TaskId&&S(fp,"provider")=="bank-zadach-pdf"&&S(fp,"sourceId")==i.SourceId&&N(fp,"revision")==i.Revision&&S(fp,"contentDigest")==i.Digest&&S(fp,"statementExactDigest")==i.Exact&&S(fp,"readingCandidateDigest")==i.Reading&&S(fp,"sourceUrl")==p.Route&&S(fp,"exam")=="ЕГЭ (профильный уровень)"&&S(fp,"subject")=="Математика"&&N(fp,"number")==p.Number&&S(fp,"topic")==p.Topic&&S(fp,"subtopic")==p.Subtopic&&T(fp,"unknownBank")&&T(fp,"statementMediaLinksPresent")&&N(fp,"statementMediaBlocks")==0&&S(fp,"fingerprintState")=="ready"&&fp.GetProperty("familyId").ValueKind==JsonValueKind.Null&&fp.GetProperty("stimulusId").ValueKind==JsonValueKind.Null&&fp.GetProperty("stimulusPosition").ValueKind==JsonValueKind.Null;
 static Dictionary<int,JsonElement> ReviewedRows(JsonElement review,Pin p)
 {
  var map=new Dictionary<int,JsonElement>();
  if(p.Name=="circle")
  {
   Need(S(review,"schema")=="reviewed-current-source-bulk-v1"&&S(review,"sourceCaptureSha256")==p.RawSha&&S(review,"sourceReceiptSha256")==p.ReceiptSha&&S(review,"sourcePdfSha256")==p.PdfSha&&S(review,"fingerprintSha256")==p.FingerprintSha&&S(review,"auditSha256")==p.AuditSha&&F(review,"applyReady")&&F(review,"historicalImportOriginVerified")&&F(review,"privateContentReviewed"),"INDEPENDENT_REVIEW");
   foreach(var x in review.GetProperty("rows").EnumerateArray())Need(map.TryAdd(N(x,"sourceOrdinal"),x),"INDEPENDENT_REVIEW");
  }
  else if(p.Name is "exp" or "trig")
  {
   Need(S(review,"schema")=="profile12-historical-exact-pdf-independent-review-v1"&&T(review,"sourceOnly")&&F(review,"privateContentReviewed")&&F(review,"productionWrite")&&S(review,"currentFingerprintSha256")==p.FingerprintSha&&S(review,"currentAuditSha256")==p.AuditSha,"INDEPENDENT_REVIEW");
   var scopes=review.GetProperty("scopes").EnumerateArray().Where(x=>S(x,"scope")==p.Name).ToArray();Need(scopes.Length==1,"INDEPENDENT_REVIEW");var scope=scopes[0];Need(S(scope,"rawSha256")==p.RawSha&&S(scope,"receiptSha256")==p.ReceiptSha&&S(scope,"pdfSha256")==p.PdfSha&&T(scope,"historicalPdfIdentityVerified")&&N(scope,"sourceObservedCards")==p.SourceCount&&N(scope,"currentHistoricalRows")==p.CurrentHistoricalCount,"INDEPENDENT_REVIEW");
   foreach(var x in scope.GetProperty("selection").EnumerateArray())Need(map.TryAdd(N(x,"rawUiOrdinal"),x),"INDEPENDENT_REVIEW");
  }
  else if(p.Name=="log")
  {
   Need(S(review,"status")=="REVIEW_ONLY_EXACT_HISTORICAL_BYTES_NOT_CURRENT_NATIVE_RECONSTRUCTION"&&S(review,"rawSha256")==p.RawSha&&S(review,"receiptSha256")==p.ReceiptSha&&S(review,"pdfSha256")==p.PdfSha&&S(review,"fingerprintSha256")==p.FingerprintSha&&S(review,"auditSha256")==p.AuditSha&&N(review,"writes")==0&&review.GetProperty("pdfWitness").GetArrayLength()==p.PdfCount&&review.GetProperty("sourceReview").GetArrayLength()==p.SourceCount,"INDEPENDENT_REVIEW");
   foreach(var x in review.GetProperty("sourceReview").EnumerateArray())if(x.GetProperty("reasons").GetArrayLength()==0)Need(map.TryAdd(N(x,"sourceOrdinal"),x),"INDEPENDENT_REVIEW");
  }
  else throw new FormatException("ORIGINAL_OCCURRENCE_UNSUPPORTED_REVIEW_FORMAT");
  Need(map.Count==p.SelectedCount,"INDEPENDENT_REVIEW_FULL_SELECTION");return map;
 }
 static bool ReviewMatches(Pin p,JsonElement x,Item i,JsonElement card)
 {
  if(N(x,"pdfOrdinal")!=i.PdfOrdinal)return false;
  if(p.Name=="circle")return x.GetProperty("taskId").GetGuid()==i.TaskId&&S(x,"historicalSourceId")==i.SourceId&&N(x,"expectedRevision")==i.Revision&&S(x,"expectedContentDigest")==i.Digest&&S(x,"statementExactDigest")==i.Exact&&S(x,"readingCandidateDigest")==i.Reading&&S(x,"sourceHref")==i.Href&&S(x,"rawLabel")==i.Label&&S(x,"bankId")==i.Bank&&F(x,"sourceUuidVerified")&&F(x,"historicalImportOriginVerified")&&F(x,"privateContentReviewed")&&F(x,"applyReady");
  if(p.Name is "exp" or "trig")return CurrentMatches(x.GetProperty("currentFingerprint"),i,p)&&JsonElement.DeepEquals(x.GetProperty("sourceLiteral"),card)&&S(x,"targetBankId")==i.Bank&&F(x,"privateContentReviewed")&&F(x,"sourceSlugHistoricalIdentityVerified")&&S(x,"sourceConditionCoordinateReview").StartsWith("Full source condition precisely matches PDF condition.",StringComparison.Ordinal);
  return p.Name=="log"&&CurrentMatches(x.GetProperty("candidate"),i,p)&&S(x,"href")==i.Href&&JsonElement.DeepEquals(x.GetProperty("labels"),card.GetProperty("labels"))&&JsonElement.DeepEquals(x.GetProperty("literalSourceCondition"),card.GetProperty("condition"))&&x.GetProperty("reasons").GetArrayLength()==0&&F(x,"applyReady")&&F(x,"currentNativeReconstructed")&&T(x,"historicalPdfByteIdentityVerified");
 }
 internal static Corpus Parse(Pin pin,byte[] raw,byte[] receipt,byte[] pdf,byte[] review,byte[] selection,CancellationToken ct=default)
 {
  CheckPin(pin);Need(raw.Length==pin.RawBytes&&receipt.Length==pin.ReceiptBytes&&pdf.Length==pin.PdfBytes&&review.Length==pin.ReviewBytes&&selection.Length==pin.SelectionBytes&&H(raw)==pin.RawSha&&H(receipt)==pin.ReceiptSha&&H(pdf)==pin.PdfSha&&H(review)==pin.ReviewSha&&H(selection)==pin.SelectionSha,"PIN_DIGEST");Need(pdf.Length>=16&&pdf.AsSpan().StartsWith("%PDF-"u8)&&pdf.AsSpan(Math.Max(0,pdf.Length-1024)).IndexOf("%%EOF"u8)>=0,"PDF");
  using var a=Read(raw,8*1024*1024);using var b=Read(receipt,65536);using var c=Read(review,4*1024*1024);using var d=Read(selection,4*1024*1024);var x=a.RootElement;var r=b.RootElement;var w=c.RootElement;var s=d.RootElement;
  const string all="Банк задач\nВсе банки";Need(Fields(x,"capturedUtc","filter","heading","rows","schema","url")&&S(x,"schema")=="source-observed-v1"&&S(x,"filter")==all&&S(x,"url")==pin.Route&&S(x,"heading")==pin.Subtopic&&Utc(S(x,"capturedUtc"))&&x.GetProperty("rows").ValueKind==JsonValueKind.Array&&x.GetProperty("rows").GetArrayLength()==pin.SourceCount,"RAW");
  string[] common=["schema","exam","subject","number","topic","subtopic","sourceUrl","filterLiteral","captureUtc","sourceUiRawSha256","exportStartedUtc","exportCompletedUtc","solutionsEnabled","exportControl","pdfSha256","pdfBytes","selectedBankVerified","sourceHrefsVerified","fullPdfNativeConversionVerified","productionWrite"];
  if(pin.ReceiptKind=="rechecked-original-v1")
  {
   Need(Fields(r,[..common,"selectedCards","sourceRowsFreshRecheckUtc","sourceRowsSha256"])&&N(r,"selectedCards")==pin.SourceCount&&pin.CurrentHistoricalCount==pin.PdfCount&&pin.SourceCount==pin.PdfCount&&Utc(S(r,"sourceRowsFreshRecheckUtc"))&&string.CompareOrdinal(S(r,"captureUtc"),S(r,"sourceRowsFreshRecheckUtc"))<=0&&string.CompareOrdinal(S(r,"sourceRowsFreshRecheckUtc"),S(r,"exportStartedUtc"))<=0&&S(r,"sourceRowsSha256")==H(Utf8.GetBytes(x.GetProperty("rows").GetRawText())),"RECHECK_RECEIPT");
  }
  else Need(Fields(r,[..common,"sourceObservedCards","historicalPdfHashes","exactHistoricalPdfBytesMatch"])&&N(r,"sourceObservedCards")==pin.SourceCount&&T(r,"exactHistoricalPdfBytesMatch")&&Fields(r.GetProperty("historicalPdfHashes"),pin.PdfSha)&&N(r.GetProperty("historicalPdfHashes"),pin.PdfSha)==pin.CurrentHistoricalCount,"ORIGINAL_RECEIPT");
  Need(S(r,"schema")=="source-export-receipt-v1"&&S(r,"exam")=="ЕГЭ (профильный уровень)"&&S(r,"subject")=="Математика"&&N(r,"number")==pin.Number&&S(r,"topic")==pin.Topic&&S(r,"subtopic")==pin.Subtopic&&S(r,"sourceUrl")==pin.Route&&S(r,"filterLiteral")==all&&S(r,"captureUtc")==S(x,"capturedUtc")&&S(r,"sourceUiRawSha256")==pin.RawSha&&Utc(S(r,"exportStartedUtc"))&&Utc(S(r,"exportCompletedUtc"))&&string.CompareOrdinal(S(r,"captureUtc"),S(r,"exportStartedUtc"))<=0&&string.CompareOrdinal(S(r,"exportStartedUtc"),S(r,"exportCompletedUtc"))<=0&&T(r,"solutionsEnabled")&&S(r,"exportControl")=="PDF → С решениями → Скачать"&&S(r,"pdfSha256")==pin.PdfSha&&N(r,"pdfBytes")==pin.PdfBytes&&T(r,"selectedBankVerified")&&T(r,"sourceHrefsVerified")&&F(r,"fullPdfNativeConversionVerified")&&F(r,"productionWrite"),"RECEIPT");
  Need(Fields(s,"schema","scope","rawSha256","receiptSha256","pdfSha256","reviewerWitnessSha256","currentFingerprintSha256","currentAuditSha256","historicalPdfOccurrenceVerified","sourceHrefHistoricalIdentityVerified","currentContentEqualityVerified","privateContentReviewed","applyReady","pdfWitness","selected")&&S(s,"schema")==Mode&&S(s,"scope")==pin.Name&&S(s,"rawSha256")==pin.RawSha&&S(s,"receiptSha256")==pin.ReceiptSha&&S(s,"pdfSha256")==pin.PdfSha&&S(s,"reviewerWitnessSha256")==pin.ReviewSha&&S(s,"currentFingerprintSha256")==pin.FingerprintSha&&S(s,"currentAuditSha256")==pin.AuditSha&&T(s,"historicalPdfOccurrenceVerified")&&F(s,"sourceHrefHistoricalIdentityVerified")&&F(s,"currentContentEqualityVerified")&&F(s,"privateContentReviewed")&&F(s,"applyReady"),"SELECTION");
  var reviews=ReviewedRows(w,pin);var cards=new Dictionary<int,JsonElement>();var hrefs=new HashSet<string>(StringComparer.Ordinal);int ordinal=0;
  foreach(var card in x.GetProperty("rows").EnumerateArray()){ct.ThrowIfCancellationRequested();ordinal++;Need(Fields(card,"condition","href","images","labels","ordinal")&&S(card,"ordinal")=="Задача "+ordinal.ToString(CultureInfo.InvariantCulture)&&N(card,"images")>=0&&card.GetProperty("condition").ValueKind==JsonValueKind.Array&&card.GetProperty("condition").EnumerateArray().All(z=>z.ValueKind==JsonValueKind.String)&&card.GetProperty("labels").ValueKind==JsonValueKind.Array&&card.GetProperty("labels").EnumerateArray().All(z=>z.ValueKind==JsonValueKind.String),"CARD");var href=S(card,"href");Need(href.StartsWith("/task/",StringComparison.Ordinal)&&(Slug(href[6..])||Uuid(href[6..]))&&hrefs.Add(href),"CARD_HREF");cards.Add(ordinal,card);}
  var pdfrows=s.GetProperty("pdfWitness");Need(pdfrows.ValueKind==JsonValueKind.Array&&pdfrows.GetArrayLength()==pin.PdfCount,"PDF_WITNESS");var witness=new Dictionary<int,string>();ordinal=0;
  foreach(var q in pdfrows.EnumerateArray()){ct.ThrowIfCancellationRequested();Need(Fields(q,"ordinal","coordinateEvidence")&&N(q,"ordinal")==++ordinal&&q.GetProperty("coordinateEvidence").ValueKind==JsonValueKind.Object&&q.GetProperty("coordinateEvidence").EnumerateObject().Any(),"PDF_WITNESS");witness.Add(ordinal,H(Utf8.GetBytes(q.GetRawText())));}
  var selected=s.GetProperty("selected");Need(selected.ValueKind==JsonValueKind.Array&&selected.GetArrayLength()==pin.SelectedCount,"FULL_SELECTION");var rows=new Dictionary<Guid,Item>();var sourceOrd=new HashSet<int>();var pdfOrd=new HashSet<int>();var oldIds=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);
  foreach(var q in selected.EnumerateArray())
  {
   ct.ThrowIfCancellationRequested();Need(Fields(q,"taskId","sourceId","expectedRevision","expectedContentDigest","currentPublicExactDigest","currentPublicReadingDigest","sourceOrdinal","pdfOrdinal","literalSourceHref","literalBankBadge","canonicalBankId","rawCardSha256","pdfCoordinateWitnessSha256","sourceReviewerRowSha256","historicalPdfOccurrenceVerified","sourceHrefHistoricalIdentityVerified","currentContentEqualityVerified","privateContentReviewed","applyReady"),"ROW");
   var i=new Item(q.GetProperty("taskId").GetGuid(),S(q,"sourceId"),N(q,"expectedRevision"),S(q,"expectedContentDigest"),S(q,"currentPublicExactDigest"),S(q,"currentPublicReadingDigest"),N(q,"sourceOrdinal"),N(q,"pdfOrdinal"),S(q,"literalSourceHref"),S(q,"literalBankBadge"),S(q,"canonicalBankId"));
   Need(i.TaskId!=Guid.Empty&&i.SourceId=="pdf:"+pin.PdfSha+":"+i.PdfOrdinal.ToString(CultureInfo.InvariantCulture)&&oldIds.Add(i.SourceId)&&i.Revision is >0 and <int.MaxValue&&Hex(i.Digest)&&Hex(i.Exact)&&Hex(i.Reading)&&exacts.Add(i.Exact)&&readings.Add(i.Reading)&&sourceOrd.Add(i.SourceOrdinal)&&pdfOrd.Add(i.PdfOrdinal)&&witness.TryGetValue(i.PdfOrdinal,out var pdfw)&&pdfw==S(q,"pdfCoordinateWitnessSha256")&&cards.ContainsKey(i.SourceOrdinal)&&reviews.ContainsKey(i.SourceOrdinal),"ROW_ASSOCIATION");
   var card=cards[i.SourceOrdinal];var rv=reviews[i.SourceOrdinal];var badge=card.GetProperty("labels");Need(N(card,"images")==0&&card.GetProperty("condition").GetArrayLength()==1&&badge.GetArrayLength()==1&&badge[0].GetString()==i.Label&&Banks.TryGetValue(i.Label,out var bank)&&bank==i.Bank&&i.Href=="https://bank-zadach.ru"+S(card,"href")&&S(q,"rawCardSha256")==H(Utf8.GetBytes(card.GetRawText()))&&CanonicalSha(rv)==S(q,"sourceReviewerRowSha256")&&ReviewMatches(pin,rv,i,card)&&T(q,"historicalPdfOccurrenceVerified")&&F(q,"sourceHrefHistoricalIdentityVerified")&&F(q,"currentContentEqualityVerified")&&F(q,"privateContentReviewed")&&F(q,"applyReady")&&rows.TryAdd(i.TaskId,i),"ROW_REVIEW");
  }
  Need(rows.Count==pin.SelectedCount,"FULL_SELECTION");return new(pin,rows);
 }
 internal static void RequireBatch(IReadOnlyCollection<Corpus> corpora,IReadOnlyCollection<Item> manifest)
 {
  Need(corpora.Count is >=1 and <=16&&manifest.Count is >=1 and <=MaximumBatch&&corpora.Sum(x=>x.Rows.Count)==manifest.Count&&manifest.Select(x=>x.TaskId).Distinct().Count()==manifest.Count&&corpora.Select(x=>(x.Scope.FingerprintSha,x.Scope.AuditSha)).Distinct().Count()==1,"BATCH");
  var ids=new HashSet<Guid>();var hrefs=new HashSet<string>(StringComparer.Ordinal);var old=new HashSet<string>(StringComparer.Ordinal);var exact=new HashSet<string>(StringComparer.Ordinal);var reading=new HashSet<string>(StringComparer.Ordinal);var routes=new HashSet<string>(StringComparer.Ordinal);var pdfs=new HashSet<string>(StringComparer.Ordinal);var m=manifest.ToDictionary(x=>x.TaskId);
  foreach(var c in corpora){Need(routes.Add(c.Scope.Route)&&pdfs.Add(c.Scope.PdfSha)&&c.Rows.Count==c.Scope.SelectedCount,"BATCH_SCOPE");foreach(var x in c.Rows.Values)Need(ids.Add(x.TaskId)&&hrefs.Add(x.Href)&&old.Add(x.SourceId)&&exact.Add(x.Exact)&&reading.Add(x.Reading)&&m.TryGetValue(x.TaskId,out var row)&&row==x,"BATCH_ASSOCIATION");}
 }
}
