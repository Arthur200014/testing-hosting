using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// v2 pins the independently reproduced, source-only original PDF index. A leaf
// locates actual glyphs/answer/figures; it is NOT evidence that a converted
// task is mathematically correct. Exact reviewed native packages are separately
// authorized by the owner, once and without publication, before ordinary import.
internal sealed record PracticeAuthorCorpusFigure(int Page,int Xref,int[] Rect,string SourceSha256,int SourceBytes,int? MaskXref,string? MaskSha256,int? MaskBytes,string Mode,string AssetId,int AssetBytes);
internal sealed record PracticeImportAuthorCorpusEvidence(string Schema,string LeafJson,int LeafIndex,string[] Siblings,string AnswerGlyphJson,
    string PrintedAnswer,string[] Accepted,int? SharedBlockCount,PracticeAuthorCorpusFigure[] Figures,string FigureReviewStatus,
    string SourceDraftSha256,string SourceEvidenceSha256,string IndependentReviewSha256,string Reviewer,string IndependentReviewer,bool OfficialFipiPerCardIdentityVerified,PracticeAuthorVectorFigure[]? VectorFigures=null,PracticeImportBlock[]? ReviewedManualAnswer=null,PracticeAuthorDerivedSolutionFigure[]? DerivedSolutionFigures=null,string? ManualReason=null);
internal static class PracticeAuthorCorpusProof
{
    internal const string Schema="reviewed-author-corpus-v2", PdfSha="a9098cc42ce21a07c160c98dc0a4c001a6e8f18b63d007a26ce08b995bdd45aa", Root="d0e80f20095e8a9ef3ed9d17987e3bc93cd6e9176ae82a6e00b2c4d58ba73f14", IndexSha="0cada87aef68372d0b691383aa3735b25cebdf5f8ef510985abe33c83b6e9903", RegistrationProvider="tas-bank-metadata-author-pdf-registration-v2",CorpusProvider="tas-bank-metadata-author-pdf-corpus-v2",ReceiptProvider="tas-bank-metadata-author-pdf-v2";
    internal const string AuthoredProofSchema="reviewed-author-corpus-v3-proof", AuthoredProofReason="authored-proof-no-printed-key", AuthoredProofTitle="Доказательство TAS (авторское решение)";
    internal const int LeafCount=3964;
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull};
    private static void Need(bool condition,string code){if(!condition)throw new PracticeImportRejected("PRACTICE_AUTHOR_CORPUS_"+code);}
    private static bool Sha(string? v)=>PracticeAssetRef.ValidDigest(v);
    private static bool Text(string? v,int max)=>v is {Length:>0}&&v.Length<=max&&v==v.Trim()&&!v.Any(char.IsControl);
    private static string Digest(object x)=>PracticeEndpoints.Digest(JsonSerializer.Serialize(x,Json));
    private static string Hash(string x)=>Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(x)));
    internal static bool IsV2(PracticeImportManifest m)=>m.Tasks.Any(t=>t?.AuthorCorpusEvidence is not null);
    private static byte[] Node(byte tag,byte[] a,byte[]? b=null){var bytes=new byte[1+a.Length+(b?.Length??0)];bytes[0]=tag;a.CopyTo(bytes,1);if(b is not null)b.CopyTo(bytes,1+a.Length);return SHA256.HashData(bytes);}
    internal static bool Inclusion(PracticeImportAuthorCorpusEvidence p)
    {
        if(p.LeafIndex<0||p.LeafIndex>=LeafCount||p.LeafJson is not {Length:>0 and <=4096}||p.Siblings is not {Length:12}||p.Siblings.Any(x=>!Sha(x)))return false;
        var k=p.LeafIndex;var n=LeafCount;var h=Node(0,Encoding.UTF8.GetBytes(p.LeafJson));
        foreach(var s in p.Siblings){if(n<=1)return false;var other=Convert.FromHexString(s);if(k%2==0){if(k+1>=n&&!h.SequenceEqual(other))return false;h=Node(1,h,other);}else h=Node(1,other,h);k/=2;n=(n+1)/2;}
        return n==1&&Convert.ToHexStringLower(h)==Root;
    }
    private static bool Number(string? s,out decimal v)=>decimal.TryParse(s?.Replace(',','.'),NumberStyles.AllowLeadingSign|NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out v);
    private static bool SameNullableInt(JsonElement v,int? n)=>v.ValueKind==JsonValueKind.Null?n is null:v.GetInt32()==n;
    private static bool SameNullableText(JsonElement v,string? s)=>v.ValueKind==JsonValueKind.Null?s is null:v.GetString()==s;
    private static string NormalizePrinted(string x)=>Regex.Replace(x.Replace('−','-').Trim(),@"\s+"," ").TrimEnd('.').TrimEnd();
    private static bool PrintedWitness(PracticeImportAuthorCorpusEvidence p,string id)
    {
        using var d=JsonDocument.Parse(p.AnswerGlyphJson,new JsonDocumentOptions{MaxDepth=8});var text=new StringBuilder();
        foreach(var g in d.RootElement.EnumerateArray())foreach(var c in g[5].EnumerateArray())text.Append(char.ConvertFromUtf32(c.GetInt32()));
        var raw=text.ToString().Trim();var label="№"+id;if(!raw.StartsWith(label,StringComparison.Ordinal))return false;
        return NormalizePrinted(raw[label.Length..])==NormalizePrinted(p.PrintedAnswer);
    }
    private static bool V3NumericKey(string s,out decimal v)=>Number(Regex.IsMatch(s,@"\A-?[0-9]{1,3}(?: [0-9]{3})+(?:[,.][0-9]+)?\z")?s.Replace(" ",""):s,out v);
    private static int Page(JsonElement crops)=>crops[0][0].GetInt32();
    private static string SectionSuffix(string id)=>id[(id.IndexOf('.')+1)..];
    internal static string Ref(PracticeAuthorPdfProvenance.Scope s,JsonElement l)=>$"{s.SourceLabel} | PDF SHA-256 {PdfSha} | №{l[2].GetString()} | с. {Page(l[6])} | "+(l[8].GetString()=="proof-no-printed"?"печатного ответа нет; авторское доказательство TAS":$"ответ с. {l[9].GetInt32()} ({l[10].GetString()})");
    private static bool Figure(PracticeAuthorCorpusFigure f,JsonElement occurrence,Dictionary<string,PracticeImportAsset> assets)
    {
        if(f is null||f.Page!=occurrence[0].GetInt32()||f.Xref!=occurrence[1].GetInt32()||f.Rect is null||!f.Rect.SequenceEqual(occurrence[2].EnumerateArray().Select(x=>x.GetInt32()))||f.SourceSha256!=occurrence[3].GetString()||f.SourceBytes!=occurrence[4].GetInt32()||!SameNullableInt(occurrence[6],f.MaskXref)||!SameNullableText(occurrence[7],f.MaskSha256)||!SameNullableInt(occurrence[8],f.MaskBytes)||!Sha(f.AssetId)||!assets.TryGetValue(f.AssetId,out var a)||a.Bytes!=f.AssetBytes||a.MediaType is not ("image/png" or "image/jpeg"))return false;
        // Exact embedded original, or explicitly reviewed mask composition.
        // Original-with-opaque-mask is distinguishable from no mask. The source
        // index commits actual mask bytes; independent review binds output bytes.
        return f.Mode switch{"original-embedded"=>f.MaskXref is null&&f.AssetId==f.SourceSha256&&f.AssetBytes==f.SourceBytes,
            "opaque-mask-original"=>f.MaskXref is not null&&f.AssetId==f.SourceSha256&&f.AssetBytes==f.SourceBytes,
            "reviewed-mask-composite"=>f.MaskXref is not null&&f.AssetId!=f.SourceSha256&&a.MediaType=="image/png",_=>false};
    }
    internal static bool ValidTask(PracticeAuthorPdfProvenance.Scope s,PracticeImportTask t,Dictionary<string,PracticeImportAsset> assets,Dictionary<int,PracticeAuthorVectorProof.Page>? vectorPages=null)
    {
        var p=t.AuthorCorpusEvidence;
        if(p is null||p.Schema is not (Schema or PracticeAuthorVectorProof.Schema or AuthoredProofSchema)||t.AuthorPdfEvidence is not null||t.PdfEvidence is not null||p.OfficialFipiPerCardIdentityVerified||!Inclusion(p)||
            !Sha(p.SourceDraftSha256)||!Sha(p.SourceEvidenceSha256)||!Sha(p.IndependentReviewSha256)||p.SourceEvidenceSha256==p.IndependentReviewSha256||!Text(p.Reviewer,120)||!Text(p.IndependentReviewer,120)||string.Equals(p.Reviewer,p.IndependentReviewer,StringComparison.OrdinalIgnoreCase)||p.FigureReviewStatus!="reviewed-complete")return false;
        try{
            using var doc=JsonDocument.Parse(p.LeafJson,new JsonDocumentOptions{MaxDepth=12});var l=doc.RootElement;
            if(l.ValueKind!=JsonValueKind.Array||l.GetArrayLength()!=24||l[0].GetString()!="tas-mathstart-source-leaf-v1"||l[1].GetString()!=PdfSha||l[23].GetString()!="vector-association-unreviewed")return false;
            var id=l[2].GetString()!;var n=l[3].GetInt32();if(!Regex.IsMatch(id,@"\A[1-9][0-9]*(?:\.[1-9][0-9]*){1,2}\z")||n is <1 or >25||t.Number!=n||t.SourceId!=s.IdPrefix+":"+PdfSha+":"+id||t.SourceUrl!=s.Publisher||t.Exam!=s.Exam||t.Subject!=s.Subject||Page(l[6]) is <1 or >1150||!Sha(l[7].GetString()))return false;
            if(p.Schema==AuthoredProofSchema)return AuthoredProof(s,t,p,l,assets);
            if(l[8].GetString()!="printed"||l[10].GetString()!="ans::"+id||l[9].GetInt32() is <1151 or >1253||!Sha(l[15].GetString()))return false;
            if(!Text(p.PrintedAnswer,1000)||p.AnswerGlyphJson is not {Length:>0 and <=131072}||Hash(p.AnswerGlyphJson)!=l[15].GetString()||!PrintedWitness(p,id)||p.Accepted is null||t.Solutions.Length==0)return false;
            // Source index scalar key is evaluated exactly (decimal rational); no
            // coercion of complex alternatives, which require the pinned raw glyph
            // witness plus independent review of the exact native accepted set.
            var manual=t.Answer.Kind=="manual";var v3=p.Schema==PracticeAuthorVectorProof.Schema;
            if(manual){var scalar=l[16].ValueKind!=JsonValueKind.Null;if(!v3||(scalar?(p.ManualReason!="written-solution-required"||n is <20 or >25):(p.ManualReason!="complex-key-manual"))||p.Accepted.Length!=0||t.Answer.Accepted is {Length:>0}||t.Answer.Choices is {Length:>0}||p.ReviewedManualAnswer is not {Length:>=1 and <=8} answer||answer[0].Type!="text"||answer[0].Text is not { } marker||!marker.Trim().StartsWith("Ответ:",StringComparison.Ordinal)||answer.Length==1&&marker.Trim()=="Ответ:"||answer.Any(b=>b.Type is not ("text" or "math"))||!t.Solutions.Any(x=>x.Blocks.TakeLast(answer.Length).SequenceEqual(answer)))return false;if(scalar){var expected=l[16][0].GetInt64()/(decimal)l[16][1].GetInt64();if(!Number(NormalizePrinted(p.PrintedAnswer),out var printed)||printed!=expected)return false;}}
            else if(t.Answer.Kind!="exact"||p.Accepted.Length==0||t.Answer.Accepted is null||!p.Accepted.SequenceEqual(t.Answer.Accepted)||p.ReviewedManualAnswer is not null||p.ManualReason is not null)return false;
            if(!manual&&l[16].ValueKind!=JsonValueKind.Null){var value=l[16][0].GetInt64()/(decimal)l[16][1].GetInt64();var key=NormalizePrinted(p.PrintedAnswer);if(!Number(key,out var printed)||printed!=value||p.Accepted.Any(a=>!Number(a,out var v)||v!=value))return false;if(Regex.IsMatch(key,@"\A0[0-9]+\z")&&p.Accepted.Any(a=>a!=key))return false;}
            else if(!manual){var keys=NormalizePrinted(p.PrintedAnswer).Split(" или ",StringSplitOptions.None);if(v3){if(!keys.All(k=>V3NumericKey(k,out _)))return false;var expected=keys.Select(k=>{V3NumericKey(k,out var v);return v;}).ToHashSet();if(p.Accepted.Any(a=>!Number(a,out _))||!expected.SetEquals(p.Accepted.Select(a=>{Number(a,out var v);return v;})))return false;}else if(keys.All(k=>Number(k,out _))){var expected=keys.Select(k=>{Number(k,out var v);return v;}).ToHashSet();if(p.Accepted.Any(a=>!Number(a,out _))||!expected.SetEquals(p.Accepted.Select(a=>{Number(a,out var v);return v;})))return false;}}
            if(t.Memberships is not [var bank]||bank.BankId!=s.BankId||bank.Title!=s.BankTitle||bank.Year is not null||bank.SourceRef!=Ref(s,l))return false;
            var occurrence=l[21].EnumerateArray().ToArray();if(p.Figures is null||p.Figures.Length!=occurrence.Length)return false;
            // Match each physical occurrence once; repeated source bytes may
            // share the existing content-addressed asset but not lose provenance.
            for(var i=0;i<occurrence.Length;i++)if(!Figure(p.Figures[i],occurrence[i],assets))return false;
            var refs=t.Statement.Concat(t.Solutions.SelectMany(x=>x.Blocks)).Where(b=>b.Type=="image").Select(b=>b.AssetId).ToHashSet(StringComparer.Ordinal);
            var embedded=p.Figures.Select(f=>f.AssetId);var vf=p.VectorFigures??[];var derived=p.DerivedSolutionFigures??[];
            if(!v3&&(p.VectorFigures is not null||p.DerivedSolutionFigures is not null)||vf.Length>0&&(vectorPages is null||!vf.All(f=>PracticeAuthorVectorProof.Figure(f,l,vectorPages,assets)))||vf.Select(f=>f.AssetId).Distinct(StringComparer.Ordinal).Count()!=vf.Length||vf.Any(f=>embedded.Contains(f.AssetId,StringComparer.Ordinal)))return false;
            var actual=t.Statement.Where(b=>b.Type=="image").Select(b=>b.AssetId).ToHashSet(StringComparer.Ordinal);var solution=t.Solutions.SelectMany(s=>s.Blocks).Where(b=>b.Type=="image").Select(b=>b.AssetId).ToHashSet(StringComparer.Ordinal);var sourceAssets=embedded.Concat(vf.Select(f=>f.AssetId)).ToHashSet(StringComparer.Ordinal);
            if(derived.Select(f=>f.AssetId).Distinct(StringComparer.Ordinal).Count()!=derived.Length||derived.Any(f=>!PracticeAuthorVectorProof.Derived(f,assets)||sourceAssets.Contains(f.AssetId)||actual.Contains(f.AssetId)||!solution.Contains(f.AssetId))||!refs.SetEquals(sourceAssets.Concat(derived.Select(f=>f.AssetId))))return false;
            if(n>5)return t.StimulusId is null&&t.Position is null&&p.SharedBlockCount is null&&l[17].ValueKind==JsonValueKind.Null&&l[20].GetArrayLength()==0;
            var suf=SectionSuffix(id);return t.Position==n&&t.StimulusId==s.BankId+":"+PdfSha+":group:"+suf&&l[17].GetString()==suf&&l[20].EnumerateArray().Select(x=>x.GetString()).SequenceEqual(Enumerable.Range(1,5).Select(i=>$"{i}.{suf}"))&&p.SharedBlockCount is >0&&p.SharedBlockCount<t.Statement.Length&&Sha(l[19].GetString());
        }catch(Exception e) when(e is JsonException or InvalidOperationException or FormatException or ArgumentException or OverflowException or DivideByZeroException){return false;}
    }
    // Explicit no-key authored proof, never a printed-source answer or auto score.
    // Initially text/native math only; no figure attribution/review is inferred.
    private static bool AuthoredProof(PracticeAuthorPdfProvenance.Scope s,PracticeImportTask t,PracticeImportAuthorCorpusEvidence p,JsonElement l,Dictionary<string,PracticeImportAsset> assets)
    {
        return t.Number==24&&l[8].GetString()=="proof-no-printed"&&Enumerable.Range(9,8).All(i=>l[i].ValueKind==JsonValueKind.Null)&&
            p.AnswerGlyphJson==""&&p.PrintedAnswer==""&&p.Accepted is {Length:0}&&p.ManualReason==AuthoredProofReason&&p.ReviewedManualAnswer is null&&
            t.Answer.Kind=="manual"&&t.Answer.Accepted is not {Length:>0}&&t.Answer.Choices is not {Length:>0}&&t.Answer.Spec is null&&t.Answer.AcceptedTables is null&&
            t.Solutions is [var method]&&method.Title==AuthoredProofTitle&&method.Blocks.Length>=3&&method.Blocks[^1].Type=="text"&&method.Blocks[^1].Text=="Что и требовалось доказать."&&
            method.Blocks.All(b=>b.Type is "text" or "math")&&t.Statement.All(b=>b.Type is "text" or "math")&&
            p.Figures is {Length:0}&&l[21].GetArrayLength()==0&&p.VectorFigures is null&&p.DerivedSolutionFigures is null&&assets.Count==0&&
            t.Memberships is [var bank]&&bank.BankId==s.BankId&&bank.Title==s.BankTitle&&bank.Year is null&&bank.SourceRef==Ref(s,l)&&
            t.StimulusId is null&&t.Position is null&&p.SharedBlockCount is null&&l[17].ValueKind==JsonValueKind.Null&&l[18].ValueKind==JsonValueKind.Null&&l[19].ValueKind==JsonValueKind.Null&&l[20].GetArrayLength()==0;
    }
    internal static bool Valid(PracticeAuthorPdfProvenance.Scope s,PracticeImportManifest m)
    {
        if(m.Source.Provider!=s.Provider||m.InsertOnly!=true||m.Tasks.Length is <1 or >LeafCount||m.Variants.Length!=0||m.Skills.Length!=0)return false;
        var vectorPages=PracticeAuthorVectorProof.VerifyPages(m.AuthorVectorPages);if(vectorPages is null)return false;
        var assets=m.Assets.ToDictionary(a=>a.Id,StringComparer.Ordinal);if(!m.Tasks.All(t=>ValidTask(s,t,assets,vectorPages)))return false;
        var first=m.Tasks[0].AuthorCorpusEvidence!;
        if(m.Tasks.Select(t=>t.AuthorCorpusEvidence!.LeafIndex).Distinct().Count()!=m.Tasks.Length||m.Tasks.Any(t=>{var p=t.AuthorCorpusEvidence!;return p.Schema!=first.Schema||p.SourceDraftSha256!=first.SourceDraftSha256||p.SourceEvidenceSha256!=first.SourceEvidenceSha256||p.IndependentReviewSha256!=first.IndependentReviewSha256||p.Reviewer!=first.Reviewer||p.IndependentReviewer!=first.IndependentReviewer;}))return false;
        if(!vectorPages.Keys.ToHashSet().SetEquals(m.Tasks.SelectMany(t=>t.AuthorCorpusEvidence!.VectorFigures??[]).Select(f=>f.Page)))return false;
        if((first.Schema is Schema or AuthoredProofSchema)&&m.AuthorVectorPages is not null)return false;
        foreach(var g in m.Tasks.Where(t=>t.StimulusId is not null).GroupBy(t=>t.StimulusId)){
            var rows=g.OrderBy(t=>t.Position).ToArray();if(rows.Length!=5||!rows.Select(t=>t.Position).SequenceEqual(new int?[]{1,2,3,4,5}))return false;
            var count=rows[0].AuthorCorpusEvidence!.SharedBlockCount!.Value;var prefix=rows[0].Statement.Take(count);using var d=JsonDocument.Parse(rows[0].AuthorCorpusEvidence!.LeafJson);var raw=d.RootElement[19].GetString();
            foreach(var t in rows){using var q=JsonDocument.Parse(t.AuthorCorpusEvidence!.LeafJson);if(t.AuthorCorpusEvidence.SharedBlockCount!=count||!prefix.SequenceEqual(t.Statement.Take(count))||q.RootElement[19].GetString()!=raw)return false;}
        }
        return true;
    }
    private sealed record Registration(string Key,string Digest);
    private static string Prefix(PracticeImportLoaded x)=>$"{PdfSha}:{Root}:{x.Digest}:";
    private static string VectorCorpusDigest()=>Digest(new{schema=PracticeAuthorVectorProof.Schema,pdf=PdfSha,root=PracticeAuthorVectorProof.Root,index=PracticeAuthorVectorProof.IndexSha,count=PracticeAuthorVectorProof.PageCount});
    private static string CorpusDigest()=>Digest(new{schema=Schema,pdf=PdfSha,root=Root,index=IndexSha,count=LeafCount});
    private static string RegistrationDigest(PracticeImportLoaded x,Guid member)=>Digest(new{schema=Schema,pdf=PdfSha,root=Root,index=IndexSha,manifest=x.Digest,member,
        rows=x.Manifest.Tasks.Select(t=>new{t.SourceId,t.AuthorCorpusEvidence!.LeafIndex,t.AuthorCorpusEvidence.SourceDraftSha256,t.AuthorCorpusEvidence.SourceEvidenceSha256,t.AuthorCorpusEvidence.IndependentReviewSha256,t.AuthorCorpusEvidence.Reviewer,t.AuthorCorpusEvidence.IndependentReviewer}).ToArray()});
    internal static async Task<bool> RegisteredAsync(PlatformDbContext db,Guid w,PracticeImportLoaded x,CancellationToken ct)
    {
        if(!IsV2(x.Manifest))return true;
        var prefix=Prefix(x);var corpus=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={CorpusProvider} AND snapshot_id={PdfSha}""").SingleOrDefaultAsync(ct);
        Need(corpus is null||corpus==CorpusDigest(),"CORPUS_CONFLICT");
        var rows=await db.Database.SqlQuery<Registration>($"""SELECT snapshot_id AS "Key",manifest_digest AS "Digest" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={RegistrationProvider} AND starts_with(snapshot_id,{prefix}) LIMIT 2""").ToArrayAsync(ct);
        string? vectorCorpus=null;if(x.Manifest.AuthorVectorPages is not null){vectorCorpus=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={PracticeAuthorVectorProof.ReceiptProvider} AND snapshot_id={PdfSha}""").SingleOrDefaultAsync(ct);Need(vectorCorpus is null||vectorCorpus==VectorCorpusDigest(),"VECTOR_CORPUS_CONFLICT");}
        if(rows.Length==0)return false;
        Need((x.Manifest.AuthorVectorPages is null||vectorCorpus is not null)&&corpus is not null&&rows.Length==1&&Guid.TryParseExact(rows[0].Key[prefix.Length..],"D",out var actor)&&actor!=Guid.Empty&&rows[0].Digest==RegistrationDigest(x,actor),"REGISTRATION_CONFLICT");return true;
    }
    internal static async Task<bool> RegisterAsync(PlatformDbContext db,Guid w,Guid member,PracticeImportLoaded x,Func<CancellationToken,Task<bool>> authorize,CancellationToken ct)
    {
        Need(IsV2(x.Manifest)&&member!=Guid.Empty&&w!=Guid.Empty,"REGISTRATION_REQUIRED");PracticeAuthorPdfProvenance.Validate(x.Manifest,x.Digest);
        await using var tx=await db.Database.BeginTransactionAsync(ct);var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
        if(!await authorize(ct))throw new PracticeImportRejected("PRACTICE_IMPORT_OWNER_REVOKED");Need(await db.Workspaces.AsNoTracking().AnyAsync(a=>a.Id==w&&a.IsActive,ct),"WORKSPACE");
        if(await RegisteredAsync(db,w,x,ct))return true;
        Need(await PracticeImport.ReadReceiptDigestAsync(db,w,x,ct) is null,"REGISTRATION_CONFLICT");await PracticeImport.RequireInsertOnlyAsync(db,w,x.Manifest,ct);await PracticeAuthorPdfProvenance.RequireFreshAsync(db,w,x,ct,reviewPlan:true);
        var snap=Prefix(x)+member.ToString("D");var proof=RegistrationDigest(x,member);var now=DateTimeOffset.UtcNow;
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{CorpusProvider},{PdfSha},{CorpusDigest()},{now}) ON CONFLICT DO NOTHING""",ct);
        if(x.Manifest.AuthorVectorPages is not null)await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{PracticeAuthorVectorProof.ReceiptProvider},{PdfSha},{VectorCorpusDigest()},{now}) ON CONFLICT DO NOTHING""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{RegistrationProvider},{snap},{proof},{now})""",ct);
        await tx.CommitAsync(ct);return false;
    }
    private static string Key(Guid id,int rev,PracticeImportTask t)=>$"{id:D}:{rev}:{PdfSha}:{t.SourceId.Split(':')[^1]}";
    private static string Proof(Guid id,int rev,string digest,PracticeImportAuthorCorpusEvidence p)=>Digest(new{schema=Schema,id,rev,digest,evidence=p});
    internal static async Task RecordAsync(PlatformDbContext db,Guid w,Guid id,int rev,string digest,PracticeImportTask t,CancellationToken ct)
    {
        if(t.AuthorCorpusEvidence is not { } p)return;var key=Key(id,rev,t);var hash=Proof(id,rev,digest,p);await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{ReceiptProvider},{key},{hash},{DateTimeOffset.UtcNow})""",ct);
    }
    internal static async Task ReplayAsync(PlatformDbContext db,Guid w,PracticeImportLoaded x,CancellationToken ct)
    {
        Need(await RegisteredAsync(db,w,x,ct),"REGISTRATION_REQUIRED");var provider=x.Manifest.Source.Provider;
        foreach(var t in x.Manifest.Tasks){var id=PracticeImport.StableId(w,provider,"task",t.SourceId);const int revision=1;
            var digest=await db.Database.SqlQuery<string>($"""SELECT r.content_digest AS "Value" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id)=(r.workspace_id,r.task_id) WHERE t.workspace_id={w} AND t.id={id} AND t.provider={provider} AND t.source_id={t.SourceId} AND r.revision={revision}""").SingleOrDefaultAsync(ct);var key=Key(id,revision,t);var receipt=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={ReceiptProvider} AND snapshot_id={key}""").SingleOrDefaultAsync(ct);Need(digest is not null&&receipt==Proof(id,revision,digest,t.AuthorCorpusEvidence!),"REPLAY_MISMATCH");}
    }
}
