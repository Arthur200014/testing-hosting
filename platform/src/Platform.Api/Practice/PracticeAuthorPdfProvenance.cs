using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// A supplied author's PDF is not a bank-zadach export and does not establish
// official per-card FIPI identity. The exact independently reviewed compact
// import manifest is registered; the original PDF stays in the source library.
internal sealed record PracticeAuthorPdfFigure(string AssetId,int Xref,int Page,int Bytes);
internal sealed record PracticeImportAuthorPdfEvidence(string Schema,string PdfSha256,long PdfBytes,int PageCount,string Edition,string Author,string SourceTitle,string PublisherUrl,
    string SectionId,int QuestionPage,int AnswerPage,string AnswerDestination,string PrintedAnswer,string[] Accepted,int? SharedPage,string? SharedLabel,int? SharedBlockCount,string? SharedBlocksSha256,
    PracticeAuthorPdfFigure[] Figures,string SourceDraftSha256,string SourceEvidenceSha256,string Reviewer,string IndependentReviewer,bool OfficialFipiPerCardIdentityVerified);
internal static class PracticeAuthorPdfProvenance
{
    internal const string Schema="reviewed-author-pdf-v1", ReceiptProvider="tas-bank-metadata-author-pdf-v1";
    internal sealed record Scope(string Provider,string IdPrefix,string PdfSha,long PdfBytes,int Pages,string Edition,string Author,string Title,string Publisher,string BankId,string BankTitle,string SourceLabel,string Exam,string Subject,
        string DraftSha,string EvidenceSha,string ManifestSha,int TaskCount,bool LinkedOnly,string Reviewer,string IndependentReviewer);
    internal static readonly Scope[] Scopes=[new("mathstart-pdf","mathstart","a9098cc42ce21a07c160c98dc0a4c001a6e8f18b63d007a26ce08b995bdd45aa",16861298,1258,"26.02.2026","Остромогильский А. Д.","Открытый банк задач ФИПИ. ОГЭ по математике — сборник MathStart","https://mathstart.ru/library","mathstart-oge-2026","MathStart — ОГЭ, сборник 26.02.2026","MathStart","ОГЭ","Математика","52e5602d5603f8def67f9732861a7dcf91b8ba569ec7e1611c6784dcd1f2caaf","c9cf4c93926ef82d58b4168562953b4b60ea71c56c7ac7a809bde0b2e6e15626","dd220a8bed6ffe1fb6a59596426ab55dcd6d0e0e7720e64a8622c9b6cefa8e7b",15,true,"fipi_dedup","fipi_part2")];
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull};
    private static void Need([System.Diagnostics.CodeAnalysis.DoesNotReturnIf(false)] bool condition,string code){if(!condition)throw new PracticeImportRejected("PRACTICE_AUTHOR_PDF_"+code);}
    private static bool Sha(string? v)=>PracticeAssetRef.ValidDigest(v);
    private static bool Text(string? v,int max)=>v is {Length:>0}&&v.Length<=max&&v==v.Trim()&&!v.Any(char.IsControl);
    private static bool Reserved(PracticeImportManifest m)=>Scopes.Any(s=>string.Equals(m.Source.Provider,s.Provider,StringComparison.OrdinalIgnoreCase)||m.Tasks.Any(t=>t is not null&&(t.SourceId?.StartsWith(s.IdPrefix+":",StringComparison.OrdinalIgnoreCase)==true||t.Memberships?.Any(b=>b is not null&&(string.Equals(b.BankId,s.BankId,StringComparison.OrdinalIgnoreCase)||string.Equals(b.Title,s.BankTitle,StringComparison.OrdinalIgnoreCase)))==true))||m.Variants.Any(v=>string.Equals(v?.BankId,s.BankId,StringComparison.OrdinalIgnoreCase)))||m.Tasks.Any(t=>t?.AuthorPdfEvidence is not null||t?.AuthorCorpusEvidence is not null)||m.AuthorVectorPages is not null;
    internal static string Ref(Scope scope,PracticeImportAuthorPdfEvidence p)=>$"{scope.SourceLabel} | PDF SHA-256 {p.PdfSha256} | №{p.SectionId} | с. {p.QuestionPage} | ответ с. {p.AnswerPage} ({p.AnswerDestination})";
    // Proof source is the registered original PDF and independently reviewed
    // exact source-draft/evidence hashes; not an invented physical ordinal.
    internal static bool ValidTask(Scope scope,PracticeImportTask t,Dictionary<string,PracticeImportAsset> assets)
    {
        var p=t.AuthorPdfEvidence;if(p is null||t.PdfEvidence is not null||p.Schema!=Schema||p.PdfSha256!=scope.PdfSha||p.PdfBytes!=scope.PdfBytes||p.PageCount!=scope.Pages||p.Edition!=scope.Edition||p.Author!=scope.Author||p.SourceTitle!=scope.Title||p.PublisherUrl!=scope.Publisher||p.SourceDraftSha256!=scope.DraftSha||p.SourceEvidenceSha256!=scope.EvidenceSha||p.Reviewer!=scope.Reviewer||p.IndependentReviewer!=scope.IndependentReviewer||p.Reviewer==p.IndependentReviewer||p.OfficialFipiPerCardIdentityVerified)return false;
        if(!Regex.IsMatch(p.SectionId??"",@"\A[1-9][0-9]*\.[1-9][0-9]*\z")||!int.TryParse(p.SectionId!.Split('.')[0],out var n)||t.Number!=n||t.SourceId!=scope.IdPrefix+":"+scope.PdfSha+":"+p.SectionId||t.SourceUrl!=scope.Publisher||t.Exam!=scope.Exam||t.Subject!=scope.Subject||p.QuestionPage<1||p.QuestionPage>scope.Pages||p.AnswerPage<1||p.AnswerPage>scope.Pages||p.AnswerDestination!="ans::"+p.SectionId||!Text(p.PrintedAnswer,1000)||p.Accepted is not {Length:>0}||t.Answer.Kind!="exact"||t.Answer.Accepted is null||!p.Accepted.SequenceEqual(t.Answer.Accepted)||t.Solutions.Length==0)return false;
        if(t.Memberships is not [var bank]||bank.BankId!=scope.BankId||bank.Title!=scope.BankTitle||bank.Year is not null||bank.SourceRef!=Ref(scope,p))return false;
        if(p.Figures is null||p.Figures.Any(f=>f is null||!Sha(f.AssetId)||f.Xref<=0||f.Page<1||f.Page>scope.Pages||f.Bytes<=0||!assets.TryGetValue(f.AssetId,out var a)||a.Bytes!=f.Bytes||a.MediaType is not ("image/png" or "image/jpeg"))||p.Figures.Select(f=>f.AssetId).Distinct().Count()!=p.Figures.Length)return false;
        var refs=t.Statement.Concat(t.Solutions.SelectMany(s=>s.Blocks)).Where(b=>b.Type=="image").Select(b=>b.AssetId).ToHashSet(StringComparer.Ordinal);if(!refs.SetEquals(p.Figures.Select(f=>f.AssetId)))return false;
        if(t.StimulusId is null)return !scope.LinkedOnly&&t.Position is null&&p.SharedPage is null&&p.SharedLabel is null&&p.SharedBlockCount is null&&p.SharedBlocksSha256 is null;
        var group=p.SectionId.Split('.')[1];return t.Position==t.Number&&t.Number is >=1 and <=5&&t.StimulusId==scope.BankId+":"+scope.PdfSha+":group:"+group&&p.SharedPage is >=1&&p.SharedPage<=scope.Pages&&p.QuestionPage>=p.SharedPage&&p.SharedLabel=="Текст к задачам 1."+group+"–5."+group&&p.SharedBlockCount is >0&&p.SharedBlockCount<t.Statement.Length&&Sha(p.SharedBlocksSha256)&&p.Figures.All(f=>f.Page==p.SharedPage||f.Page==p.QuestionPage);
    }
    internal static bool ValidGroups(PracticeImportTask[] tasks)
    {
        foreach(var group in tasks.Where(t=>t.StimulusId is not null).GroupBy(t=>t.StimulusId))
        {
            var rows=group.OrderBy(t=>t.Position).ToArray();if(rows.Length!=5||!rows.Select(t=>t.Position).SequenceEqual(new int?[]{1,2,3,4,5})||!rows.Select(t=>t.Number).SequenceEqual(new[]{1,2,3,4,5}))return false;
            var p=rows[0].AuthorPdfEvidence!;var count=p.SharedBlockCount!.Value;var prefix=rows[0].Statement.Take(count);
            if(rows.Any(t=>{var e=t.AuthorPdfEvidence!;return e.SharedPage!=p.SharedPage||e.SharedLabel!=p.SharedLabel||e.SharedBlockCount!=count||e.SharedBlocksSha256!=p.SharedBlocksSha256||!t.Statement.Take(count).SequenceEqual(prefix);}))return false;
        }
        return true;
    }
    internal static Scope? Validate(PracticeImportManifest m,string manifestSha)
    {
        if(!Reserved(m))return null;if(PracticeAuthorCorpusProof.IsV2(m)){Need(PracticeAuthorCorpusProof.Valid(Scopes[0],m),"CORPUS_EVIDENCE");return Scopes[0];}var scope=Scopes.SingleOrDefault(x=>x.Provider==m.Source.Provider&&x.ManifestSha==manifestSha);Need(scope is not null,"UNREGISTERED_PROOF");
        Need(m.InsertOnly==true&&m.Variants.Length==0&&m.Skills.Length==0&&m.Tasks.Length==scope!.TaskCount,"SCOPE");
        var assets=m.Assets.ToDictionary(a=>a.Id,StringComparer.Ordinal);Need(m.Tasks.All(t=>ValidTask(scope,t,assets))&&ValidGroups(m.Tasks),"EVIDENCE");return scope;
    }
    private sealed record Bank(string Id,string Title);
    private sealed record Existing(Guid Id,string Statement);
    // Read-only plan and commit share this check; commit invokes it under the
    // existing workspace catalogue lock before any asset provider I/O.
    internal static async Task RequireFreshAsync(PlatformDbContext db,Guid w,PracticeImportLoaded loaded,CancellationToken ct,bool reviewPlan=false)
    {
        var scope=Validate(loaded.Manifest,loaded.Digest);if(scope is null)return;
        if(PracticeAuthorCorpusProof.IsV2(loaded.Manifest)&&!reviewPlan)Need(await PracticeAuthorCorpusProof.RegisteredAsync(db,w,loaded,ct),"CORPUS_REGISTRATION_REQUIRED");
        var bank=await db.Database.SqlQuery<Bank>($"""SELECT bank_id AS "Id",title AS "Title" FROM platform."PracticeBanks" WHERE workspace_id={w} AND (lower(bank_id)=lower({scope.BankId}) OR lower(title)=lower({scope.BankTitle})) LIMIT 3""").ToArrayAsync(ct);Need(bank.Length==0||bank is [var b]&&b.Id==scope.BankId&&b.Title==scope.BankTitle,"BANK_CONFLICT");
        var fps=loaded.Manifest.Tasks.Select(t=>{var doc=JsonSerializer.SerializeToElement(t.Statement,Json);return PracticeAliasFingerprintV1.Statement(doc);}).ToArray();
        var exact=fps.Select(x=>x.StatementExactDigest).ToHashSet(StringComparer.Ordinal);var reading=fps.Select(x=>x.ReadingCandidateDigest).ToHashSet(StringComparer.Ordinal);Need(PracticeAuthorVisualConditions.ValidInternal(loaded.Manifest,loaded.Digest,fps),"DUPLICATE_CONDITION");long bytes=0;int count=0;
        await foreach(var row in db.Database.SqlQuery<Existing>($"""SELECT t.id AS "Id",CASE WHEN octet_length(r.statement::text)<=65536 THEN r.statement::text ELSE 'null' END AS "Statement" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision) WHERE t.workspace_id={w} AND r.exam={scope.Exam} AND r.subject={scope.Subject} LIMIT 50001""").AsAsyncEnumerable().WithCancellation(ct))
        {
            Need(++count<=50000&&(bytes+=System.Text.Encoding.UTF8.GetByteCount(row.Statement))<=128L*1024*1024&&row.Statement!="null","DUPLICATE_SCOPE");using var doc=JsonDocument.Parse(row.Statement);var f=PracticeAliasFingerprintV1.Statement(doc.RootElement);Need(!exact.Contains(f.StatementExactDigest)&&!reading.Contains(f.ReadingCandidateDigest),"DUPLICATE_CONDITION");
        }
    }
    private static string Key(Guid id,int rev,PracticeImportAuthorPdfEvidence p)=>$"{id:D}:{rev}:{p.PdfSha256}:{p.SectionId}";
    private static string ProofDigest(Guid id,int rev,string digest,PracticeImportAuthorPdfEvidence p)=>PracticeEndpoints.Digest(JsonSerializer.Serialize(new{kind=Schema,id,rev,digest,evidence=p},Json));
    internal static async Task RecordAsync(PlatformDbContext db,Guid w,Guid id,int rev,string digest,PracticeImportAuthorPdfEvidence? p,CancellationToken ct)
    {
        if(p is null)return;var key=Key(id,rev,p);var hash=ProofDigest(id,rev,digest,p);await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{ReceiptProvider},{key},{hash},{DateTimeOffset.UtcNow})""",ct);
    }
    internal static async Task VerifyReplayAsync(PlatformDbContext db,Guid w,PracticeImportLoaded loaded,CancellationToken ct)
    {
        var scope=Validate(loaded.Manifest,loaded.Digest);if(scope is null)return;
        if(PracticeAuthorCorpusProof.IsV2(loaded.Manifest)){await PracticeAuthorCorpusProof.ReplayAsync(db,w,loaded,ct);return;}
        foreach(var t in loaded.Manifest.Tasks){var p=t.AuthorPdfEvidence!;var id=PracticeImport.StableId(w,scope.Provider,"task",t.SourceId);const int revision=1;var digest=await db.Database.SqlQuery<string>($"""SELECT r.content_digest AS "Value" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id)=(r.workspace_id,r.task_id) WHERE t.workspace_id={w} AND t.id={id} AND t.provider={scope.Provider} AND t.source_id={t.SourceId} AND r.revision={revision}""").SingleOrDefaultAsync(ct);var key=Key(id,revision,p);var receipt=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={ReceiptProvider} AND snapshot_id={key}""").SingleOrDefaultAsync(ct);Need(digest is not null&&receipt==ProofDigest(id,revision,digest,p),"REPLAY_MISMATCH");}
    }
}
