using System.Data;
using System.Diagnostics.CodeAnalysis;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Separate operator: no content, asset, answer, family, variant or skill input is accepted.
internal static partial class PracticeBankMetadataBackfill
{
    internal const string PlanCommand = "--practice-bank-metadata-plan";
    internal const string ApplyCommand = "--practice-bank-metadata-apply";
    private const string ReceiptProvider = "tas-bank-metadata-backfill-v1";
    private const string Unknown = "bank-not-verified";
    internal const string EvidenceReceiptProvider = "tas-bank-metadata-evidence-v1";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        PropertyNameCaseInsensitive = false,
        AllowDuplicateProperties = false,
        NumberHandling = JsonNumberHandling.Strict,
        MaxDepth = 12
    };
    internal sealed record Manifest(int SchemaVersion,Guid WorkspaceId,string SnapshotId,Entry[] Entries);
    internal sealed record Entry(Guid TaskId,string Provider,string SourceId,int ExpectedRevision,string ExpectedDigest,Membership[] Memberships);
    internal sealed record Membership(string BankId,string RawLabel,string EvidenceFile,string EvidenceSha256);
    // A reviewer attestation, not automatic evidence authentication. The raw original capture
    // must be retained alongside it; both are hashed and bound to the exact target identity.
    internal sealed record Evidence(string Type,Guid WorkspaceId,Guid TaskId,string Provider,string SourceId,
        int ExpectedRevision,string ExpectedDigest,string? ObservedSourceId,string MatchKind,string RawLabel,
        string BankId,string SourceRef,int? Year,string Reviewer,string IndependentReviewer,
        string CaptureFile,string CaptureSha256,string ReviewStatus,string? SourceDate=null,Dictionary<string,bool>? Checks=null,string? EvidencePageUrl=null,FilteredPdfProof? Filtered=null,DirectPdfAliasProof? DirectPdf=null,HomogeneousPdfProof? Homogeneous=null,DirectPdfAliasV3Proof? DirectPdfV3=null,PdfAttributionProof? Attribution=null,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] CurrentSourceProof? CurrentSource=null,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] OriginalOccurrenceProof? OriginalOccurrence=null);
    internal sealed record Loaded(Manifest Manifest,string Digest,Dictionary<Guid,Evidence[]> Evidence);
    internal sealed record Current(Guid Id,int Revision,string Digest,string Exam);
    internal sealed record Bank(string BankId,string Title,string SourceRef,int? Year);
    internal sealed record EvidenceReceipt(string BankId,string RawLabel,string SourceRef,int? Year,string Type,string? ObservedSourceId,
        string ReviewSha256,string CaptureSha256,string? SourceDate,string? EvidencePageUrl,
        string? OriginalPdfSha256=null,int? OriginalOrdinal=null,string? FilteredPdfSha256=null,int? FilteredOrdinal=null,string? SourceObservationSha256=null,string? SourceExam=null,string? SourceSubject=null,string? HomogeneousMapSha256=null,string? SourceRawTopic=null,string? SourceObservedHeading=null,string? SourceBadgeEncoding=null,string[]? SourceObservedBadges=null,string? SourceHrefMode=null,DirectCaptureManifest? SourceCaptureManifest=null,PdfAttributionProof? Attribution=null,bool? PrivateContentReviewed=null,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] CurrentSourceProof? CurrentSource=null,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] bool? HistoricalImportOriginVerified=null,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] OriginalOccurrenceProof? OriginalOccurrence=null);
    internal sealed record Planned(Guid TaskId,int OldRevision,int NewRevision,string OldDigest,string NewDigest,
        Bank[] Preserved,Bank[] Added, bool RemovedUnknown,EvidenceReceipt[] Evidence);
    internal sealed record Result(string ManifestDigest,bool AlreadyCommitted,Planned[] Changes);
    private static void Need([DoesNotReturnIf(false)] bool condition,string code)
    {
        if(!condition)throw new PracticeImportRejected("PRACTICE_BANK_METADATA_"+code);
    }
    private static bool ValidText(string? s,int max)=>!string.IsNullOrWhiteSpace(s)&&s.Length<=max&&
        s==s.Trim()&&!s.Any(char.IsControl);
    private static bool ValidReviewChecks(Dictionary<string,bool>? checks)=>checks is {Count:6}&&
        new[]{"identity","statement","answer","solution","figures","bankBadge"}.All(k=>checks.TryGetValue(k,out bool ok)&&ok);
    private static bool ValidDate(string? date,int? year)=>date is null||DateOnly.TryParseExact(date,"yyyy-MM-dd",
        System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out var value)&&year==value.Year;
    private static bool ValidHash(string? s)=>s is {Length:64}&&s.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
    private static string Hash(byte[] bytes)=>Convert.ToHexStringLower(SHA256.HashData(bytes));
    private static bool ValidSource(string? s)=>ValidText(s,2000)&&System.Text.RegularExpressions.Regex.IsMatch(s!,
        @"\Ahttps://bank-zadach\.ru/task/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\?bank=[A-Za-z0-9._-]{1,120})?\z");
    private static bool ValidEvidencePage(string? url)=>url is null||ValidText(url,2000)&&System.Text.RegularExpressions.Regex.IsMatch(url,
        @"\Ahttps://bank-zadach\.ru/tasks/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\?bank=[A-Za-z0-9._-]{1,120})?\z");
    private static string SafeFile(string root,string relative)
    {
        Need(ValidText(relative,200)&&!Path.IsPathRooted(relative)&&!relative.Contains('\\')&&
            relative.Split('/').All(p=>p is not ("" or "." or "..")),"EVIDENCE_PATH");
        var path=root;
        foreach(var part in relative.Split('/'))
        {
            path=Path.Combine(path,part);
            FileSystemInfo info=File.Exists(path)?new FileInfo(path):new DirectoryInfo(path);
            Need(info.LinkTarget is null,"EVIDENCE_PATH");
        }
        Need(File.Exists(path),"EVIDENCE_MISSING");
        return path;
    }
    private static async Task<byte[]> Bytes(string path,int max,CancellationToken ct)
    {
        await using var fs=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read);
        Need(fs.Length is >0&&fs.Length<=max,"EVIDENCE_SIZE");
        var bytes=new byte[checked((int)fs.Length)];
        await fs.ReadExactlyAsync(bytes,ct);
        Need(fs.ReadByte()==-1,"EVIDENCE_SIZE");
        return bytes;
    }
    internal static async Task<Loaded> LoadAsync(string path,CancellationToken ct)
    {
        var root=Path.GetDirectoryName(Path.GetFullPath(path))!;
        Need(new FileInfo(path).LinkTarget is null,"EVIDENCE_PATH");
        var bytes=await Bytes(path,4*1024*1024,ct);
        var m=JsonSerializer.Deserialize<Manifest>(bytes,Json);
        Need(m is {SchemaVersion:1}&&m.WorkspaceId!=Guid.Empty&&ValidText(m.SnapshotId,120)&&
            m.Entries is {Length:>=1 and <=500},"MANIFEST");
        var manifest=m!;
        var evidence=new Dictionary<Guid,Evidence[]>();var verifiedPdfs=new Dictionary<string,(string Sha,int Length)>(StringComparer.Ordinal);
        var attributionCorpora=new Dictionary<string,VerifiedAttributionCorpus>(StringComparer.Ordinal);
        var currentTextCorpora=new Dictionary<string,CurrentTextVerifiedCorpus>(StringComparer.Ordinal);
        var currentBulkCorpora=new Dictionary<string,PracticeReviewedCurrentBulkSource.Corpus>(StringComparer.Ordinal);
        var originalCorpora=new Dictionary<string,PracticeReviewedOriginalOccurrence.Corpus>(StringComparer.Ordinal);
        var attributionCaptures=new Dictionary<string,byte[]>(StringComparer.Ordinal);
        foreach(var row in manifest.Entries)
        {
            Need(row is not null&&row.TaskId!=Guid.Empty&&ValidText(row.Provider,100)&&
                ValidText(row.SourceId,300)&&row.ExpectedRevision>0&&row.ExpectedRevision<int.MaxValue&&
                ValidHash(row.ExpectedDigest)&&row.TaskId==PracticeImport.StableId(manifest.WorkspaceId,row.Provider,"task",row.SourceId)&&
                row.Memberships is {Length:>=1 and <=16}&&!evidence.ContainsKey(row.TaskId),"IDENTITY");
            var list=new List<Evidence>();
            foreach(var bank in row.Memberships)
            {
                Need(bank is not null&&ValidText(bank.BankId,120)&&bank.BankId!=Unknown&&
                    ValidText(bank.RawLabel,256)&&ValidHash(bank.EvidenceSha256),"UNVERIFIED");
                var reviewBytes=await Bytes(SafeFile(root,bank.EvidenceFile),64*1024,ct);
                Need(Hash(reviewBytes)==bank.EvidenceSha256,"EVIDENCE_DIGEST");
                var review=JsonSerializer.Deserialize<Evidence>(reviewBytes,Json);
                Need(review is not null&&
                    review.WorkspaceId==manifest.WorkspaceId&&review.TaskId==row.TaskId&&review.Provider==row.Provider&&
                    review.SourceId==row.SourceId&&review.ExpectedRevision==row.ExpectedRevision&&
                    review.ExpectedDigest==row.ExpectedDigest&&review.BankId==bank.BankId&&review.RawLabel==bank.RawLabel&&
                    (IsOriginalOccurrence(review)?review.ReviewStatus=="reviewed-original-pdf-occurrence-metadata-only":IsCurrentSource(review)?review.ReviewStatus=="current-source-membership-only-reviewed":IsAttribution(review)?review.ReviewStatus=="source-attribution-only-reviewed":review.ReviewStatus=="independently-verified")&&ReviewIdentity(review,row)&&ValidEvidencePage(review.EvidencePageUrl)&&
                    ValidText(review.Reviewer,120)&&ValidText(review.IndependentReviewer,120)&&
                    !string.Equals(review.Reviewer,review.IndependentReviewer,StringComparison.OrdinalIgnoreCase)&&
                    ValidHash(review.CaptureSha256)&&(review.Year is null or >=1900 and <=2200)&&ValidDate(review.SourceDate,review.Year),"EVIDENCE_IDENTITY");
                byte[] capture;
                if((IsAttribution(review)||IsCurrentTextSource(review)||IsCurrentBulkSource(review)||IsOriginalOccurrence(review)||IsCurrentSlugSource(review))&&attributionCaptures.TryGetValue(review!.CaptureSha256,out var cached))capture=cached;
                else {capture=await Bytes(SafeFile(root,review!.CaptureFile),8*1024*1024,ct);if(IsAttribution(review)||IsCurrentTextSource(review)||IsCurrentBulkSource(review)||IsOriginalOccurrence(review)||IsCurrentSlugSource(review)){Need(attributionCaptures.Count<32,"ATTRIBUTION_CORPUS");attributionCaptures.Add(review.CaptureSha256,capture);}}
                Need(Hash(capture)==review.CaptureSha256&&review.CaptureSha256!=bank.EvidenceSha256,"CAPTURE_DIGEST");
                if(IsOriginalOccurrence(review))await ValidateOriginalOccurrenceAsync(root,row,review,capture,originalCorpora,ct);
                else if(IsCurrentBulkSource(review))await ValidateCurrentBulkAsync(root,row,review,capture,currentBulkCorpora,ct);
                else if(IsCurrentSlugSource(review))await ValidateCurrentSlugAsync(root,row,review,capture,verifiedPdfs,ct);
                else if(IsCurrentTextSource(review))await ValidateCurrentTextAsync(root,row,review,capture,verifiedPdfs,currentTextCorpora,ct);
                else if(IsCurrentSource(review))await ValidateCurrentSourceAsync(root,row,review,capture,ct);
                else if(IsAttribution(review))await ValidateAttributionAsync(root,row,review,capture,verifiedPdfs,attributionCorpora,ct);
                else if(IsFiltered(review))await ValidateFilteredAsync(root,row,review,capture,verifiedPdfs,ct);
                else if(IsDirectPdfV2(review))await ValidateDirectPdfV2Async(root,row,review,capture,verifiedPdfs,ct);
                else if(IsDirectPdfV3(review))await ValidateDirectPdfV3Async(root,row,review,capture,verifiedPdfs,ct);
                else if(IsHomogeneous(review))await ValidateHomogeneousAsync(root,row,review,capture,verifiedPdfs,ct);
                Need(list.All(x=>x.BankId!=review.BankId||x.SourceRef!=review.SourceRef||x.Year!=review.Year),"DUPLICATE_BANK");
                list.Add(review);
            }
            // Never mix different alleged original source identities in a single task repair.
            Need(list.All(IsFiltered)||list.All(IsHomogeneous)&&list.Count==1||list.All(x=>!IsFiltered(x)&&!IsHomogeneous(x))&&list.Select(x=>x.ObservedSourceId).Distinct(StringComparer.Ordinal).Count()==1,"AMBIGUOUS_ALIAS");
            if(list.Any(IsDirectPdfV3))RequireDirectV3Memberships(list);
            if(list.Any(IsAttribution))Need(list.Count==1&&list.All(IsAttribution),"MIXED_PROOF_TYPES");
            if(list.Any(IsCurrentSource))Need(list.Count==1&&list.All(IsCurrentSource),"MIXED_PROOF_TYPES");
            if(list.Any(IsOriginalOccurrence))Need(list.Count==1&&list.All(IsOriginalOccurrence),"MIXED_PROOF_TYPES");
            evidence.Add(row.TaskId,list.ToArray());
        }
        Need(manifest.Entries.Select(x=>(x.Provider,x.SourceId)).Distinct().Count()==manifest.Entries.Length,"DUPLICATE_TASK");
        var homogeneous=evidence.Values.Where(x=>IsHomogeneous(x[0])).SelectMany(x=>x).ToArray();
        Need(homogeneous.Length==0||homogeneous.Length==manifest.Entries.Length&&homogeneous.Select(x=>(x.Homogeneous!.OriginalPdfSha256,x.Homogeneous.MapSha256,x.CaptureSha256,x.BankId,x.RawLabel)).Distinct().Count()==1,"MIXED_PROOF_TYPES");
        var direct=evidence.Values.Where(x=>!IsFiltered(x[0])&&!IsHomogeneous(x[0])).ToArray();var filtered=evidence.Values.Where(x=>IsFiltered(x[0])).SelectMany(x=>x).ToArray();
        Need(direct.Length==0||filtered.Length==0,"MIXED_PROOF_TYPES");
        var directProofs=direct.SelectMany(x=>x).ToArray();
        if(directProofs.Any(IsOriginalOccurrence))RequireOriginalOccurrenceBatch(directProofs,manifest.Entries.Length,originalCorpora);
        var currentSources=directProofs.Where(IsCurrentSource).ToArray();
        if(currentSources.Any(IsCurrentBulkSource))RequireCurrentBulkBatch(directProofs,manifest.Entries.Length,currentBulkCorpora);
        else Need(currentSources.Length==0||currentSources.Length==manifest.Entries.Length&&currentSources.Length==directProofs.Length&&(currentSources.All(IsCurrentSlugSource)||currentSources.All(IsCurrentTextSource)||currentSources.All(x=>!IsCurrentTextSource(x)&&!IsCurrentSlugSource(x))&&currentSources.Length<=19),"CURRENT_SOURCE_BATCH");
        RequireCurrentSlugBatch(directProofs,manifest.Entries.Length);
        RequireCurrentTextBatch(directProofs,manifest.Entries.Length);
        var attribution=directProofs.Where(IsAttribution).ToArray();
        RequireOgePreservedSolutionBatch(directProofs,manifest.Entries.Length);
        RequireMixedInlineBatch(directProofs,manifest.Entries.Length);
        RequireNumberedTextBatch(directProofs,manifest.Entries.Length);
        RequireProfileNativeBatch(directProofs,manifest.Entries.Length);
        RequireFormulaProseBatch(directProofs,manifest.Entries.Length);
        RequireCompactNonfigureBatch(directProofs,manifest.Entries.Length);
        RequireConstructTextBatch(directProofs,manifest.Entries.Length);
        RequireComparisonFreshBatch(directProofs,manifest.Entries.Length);
        RequireOfferFreshBatch(directProofs,manifest.Entries.Length);
        RequireReviewedDescriptorBatch(directProofs,manifest.Entries.Length);
        RequireDescriptorV2Batch(directProofs,manifest.Entries.Length);
        Need(attribution.Length==0||attribution.Length==manifest.Entries.Length&&attribution.Length==directProofs.Length&&attribution.Length<=100,"ATTRIBUTION_BATCH");
        Need(attribution.Select(x=>(x.Attribution!.SourcePdfSha256,x.Attribution!.SourcePdfOrdinal)).Distinct().Count()==attribution.Length,"ATTRIBUTION_DUPLICATE");
        Need(directProofs.All(IsDirectPdfV3)||directProofs.All(IsDirectPdfV2)||directProofs.All(x=>!IsDirectPdfV2(x)&&!IsDirectPdfV3(x)),"MIXED_PROOF_TYPES");
        Need(directProofs.All(IsMixedDirect)||directProofs.All(x=>!IsMixedDirect(x)),"MIXED_PROOF_TYPES");
        var identityDirect=direct.Where(x=>!HomogeneousAttribution(x[0])).ToArray();
        Need(identityDirect.Select(x=>x[0].ObservedSourceId).Distinct(StringComparer.Ordinal).Count()==identityDirect.Length,"AMBIGUOUS_ALIAS");
        var slugProofs=direct.Select(x=>x[0]).Where(x=>IsDirectV3Slug(x)||IsOgeSlugNative(x)||IsProfileNativeSlug(x)||DescriptorV2Slug(x)||IsCurrentSource(x)||IsOriginalOccurrence(x)).ToArray();
        Need(slugProofs.Select(x=>x.SourceRef).Distinct(StringComparer.Ordinal).Count()==slugProofs.Length,"AMBIGUOUS_SLUG");
        Need(filtered.Select(x=>OccurrenceKey(x.Filtered!)).Distinct(StringComparer.Ordinal).Count()==filtered.Length,"AMBIGUOUS_FILTERED_OCCURRENCE");
        return new(manifest,Hash(bytes),evidence);
    }
    internal static async Task<Result> ExecuteAsync(PlatformDbContext db,Loaded input,bool apply,CancellationToken ct,Func<CancellationToken,Task<bool>>? authorize=null)
    {
        var m=input.Manifest;var w=m.WorkspaceId;
        await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);
        if(!apply)await db.Database.ExecuteSqlRawAsync("SET TRANSACTION READ ONLY",ct);
        await db.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'",ct);
        var key=$"tas-practice:catalog:{w:D}"; // same lock as PracticeImport.ApplyAsync
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
        if(authorize is not null)Need(apply&&await authorize(ct),"OWNER_REVOKED");
        Need(await db.Workspaces.AsNoTracking().AnyAsync(x=>x.Id==w&&x.IsActive,ct),"WORKSPACE");
        var receipt=await db.Database.SqlQuery<string>($"""
            SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts"
            WHERE workspace_id={w} AND provider={ReceiptProvider} AND snapshot_id={m.SnapshotId}
            """).SingleOrDefaultAsync(ct);
        if(receipt is not null)
        {
            Need(receipt==input.Digest,"SNAPSHOT_CONFLICT");
            return new(input.Digest,true,[]);
        }
        var attributionScopes=input.Evidence.Values.SelectMany(x=>x).Where(IsAttribution).GroupBy(x=>x.Attribution!.SourcePdfSha256,StringComparer.Ordinal).ToArray();
        foreach(var group in attributionScopes)
        {
            var hashes=group.Select(AttributionCorpusDigest).Distinct(StringComparer.Ordinal).ToArray();
            Need(hashes.Length==1,"ATTRIBUTION_CORPUS_CONFLICT");
            var priorCorpus=await db.Database.SqlQuery<string>($"""
                SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={AttributionCorpusReceiptProvider} AND snapshot_id={group.Key}
                """).SingleOrDefaultAsync(ct);
            if(DescriptorV2Continuation(group.First()))await RequireDescriptorV2ContinuationAsync(db,w,group.First(),priorCorpus,ct);
            else if(IsDescriptorContinuation(group.First()))await RequireDescriptorContinuationReceiptAsync(db,w,group.First(),priorCorpus,ct);
            else Need(priorCorpus is null||priorCorpus==hashes[0],"ATTRIBUTION_CORPUS_CONFLICT");
        }
        await RequireUniqueCurrentStructuresAsync(db,w,input.Evidence.Values.SelectMany(x=>x),ct);
        await RequireReviewedTextUniqueAsync(db,w,input.Evidence.Values.SelectMany(x=>x),ct);
        await RequireReviewedNativeUniqueAsync(db,w,input.Evidence.Values.SelectMany(x=>x),ct);
        var hasCurrentSource=input.Evidence.Values.SelectMany(x=>x).Any(IsCurrentSource);
        var currentTextSource=input.Evidence.Values.SelectMany(x=>x).FirstOrDefault(IsCurrentTextSource);
        var currentSlugSources=input.Evidence.Values.SelectMany(x=>x).Where(IsCurrentSlugSource).ToArray();
        var bulkSource=input.Evidence.Values.SelectMany(x=>x).Where(IsCurrentBulkSource).ToArray();
        var originalSource=input.Evidence.Values.SelectMany(x=>x).Where(IsOriginalOccurrence).ToArray();
        if(originalSource.Length>0)
        {
            Need(input.Evidence.Values.SelectMany(x=>x).All(IsOriginalOccurrence),"ORIGINAL_OCCURRENCE_BATCH");
            await RequireOriginalOccurrenceReceiptAsync(db,w,originalSource,ct);
            await RequireOriginalOccurrenceUniqueAsync(db,w,originalSource,ct);
        }
        if(bulkSource.Length>0)
        {
            Need(input.Evidence.Values.SelectMany(x=>x).All(IsCurrentBulkSource),"CURRENT_BULK_BATCH");
            await RequireCurrentBulkReceiptAsync(db,w,bulkSource,ct);
            await RequireCurrentBulkUniqueAsync(db,w,bulkSource,ct);
        }
        else if(currentSlugSources.Length>0)
        {
            Need(input.Evidence.Values.SelectMany(x=>x).All(IsCurrentSlugSource),"CURRENT_SLUG_FULL_SELECTION");
            RequireCurrentSlugBatch(currentSlugSources,m.Entries.Length);
            await RequireCurrentSlugReceiptAsync(db,w,currentSlugSources,ct);
            await RequireCurrentSlugUniqueAsync(db,w,currentSlugSources,ct);
        }
        else if(currentTextSource is not null)
        {
            Need(input.Evidence.Values.SelectMany(x=>x).All(IsCurrentTextSource),"CURRENT_TEXT_BATCH");
            await RequireCurrentTextReceiptAsync(db,w,currentTextSource,ct);
            await RequireCurrentTextUniqueAsync(db,w,input.Evidence.Values.SelectMany(x=>x),ct);
        }
        else if(hasCurrentSource)
        {
            var priorSource=await db.Database.SqlQuery<string>($"""
                SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={CurrentSourceReceiptProvider} AND snapshot_id={CurrentSourceCaptureSha}
                """).SingleOrDefaultAsync(ct);
            Need(priorSource is null||priorSource==CurrentSourceObservationSha,"CURRENT_SOURCE_CORPUS_CONFLICT");
            await RequireCurrentSourceUniqueAsync(db,w,input.Evidence.Values.SelectMany(x=>x),ct);
        }
        var changes=new List<Planned>();
        var canonicalIdentityChecks=new Dictionary<(string Provider,string BankId,string Label),bool>();
        foreach(var row in m.Entries.OrderBy(x=>x.TaskId))
        {
            var id=row.TaskId;var rev=row.ExpectedRevision;
            var prior=await db.Database.SqlQuery<Current>($"""
                SELECT t.id AS "Id",r.revision AS "Revision",r.content_digest AS "Digest",r.exam AS "Exam"
                FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
                ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
                WHERE t.workspace_id={w} AND t.id={id} AND t.provider={row.Provider} AND t.source_id={row.SourceId}
                """).SingleOrDefaultAsync(ct);
            Need(prior is not null&&prior.Revision==rev&&prior.Digest==row.ExpectedDigest,"STALE");
            Need(prior.Exam is "ЕГЭ" or "ОГЭ"||prior.Exam.StartsWith("ЕГЭ (",StringComparison.Ordinal)||
                prior.Exam.StartsWith("ОГЭ (",StringComparison.Ordinal),"EXAM_SCOPE");
            var filteredProof=IsFiltered(input.Evidence[id][0]);
            // Do not mix proof modes on a repaired task: direct UUIDs and filtered occurrences are different identities.
            var homogeneousProof=IsHomogeneous(input.Evidence[id][0]);
            string[] opposites=homogeneousProof?[EvidenceReceiptProvider,FilteredEvidenceReceiptProvider]:filteredProof?[EvidenceReceiptProvider,HomogeneousEvidenceReceiptProvider]:[FilteredEvidenceReceiptProvider,HomogeneousEvidenceReceiptProvider];
            Need(!await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" p WHERE p.workspace_id={w} AND p.provider=ANY({opposites})
                  AND split_part(p.snapshot_id,':',1)={id.ToString("D")}) AS "Value"
                """).SingleAsync(ct),"MIXED_PROOF_TYPES");
            if(homogeneousProof)
            {
                var p=input.Evidence[id][0].Homogeneous!;
                await RequireCurrentPdfContentAsync(db,w,id,rev,p.OriginalPageUrl,p.CurrentStoredContent,"HOMOGENEOUS_CURRENT_CONTENT_MISMATCH",ct);
                // Every later chunk must use the same reviewed complete map for the same export.
                Need(!await db.Database.SqlQuery<bool>($"""
                    SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE r.workspace_id={w}
                       AND r.provider={HomogeneousEvidenceReceiptProvider} AND split_part(r.snapshot_id,':',4)={p.OriginalPdfSha256}
                       AND split_part(r.snapshot_id,':',6)='map' AND r.manifest_digest<>{p.MapSha256}) AS "Value"
                    """).SingleAsync(ct),"HOMOGENEOUS_MAP_CONFLICT");
            }
            else if(filteredProof)
            {
                foreach(var proof in input.Evidence[id])await RequireCurrentFilteredContentAsync(db,w,id,rev,proof,ct);
            }
            else {
            var attributionProof=IsAttribution(input.Evidence[id][0]);
            var currentSourceProof=IsCurrentSource(input.Evidence[id][0]);
            var originalProof=IsOriginalOccurrence(input.Evidence[id][0]);
            if(originalProof)
            {
                Need(!await db.Database.SqlQuery<bool>($"""
                  SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" p WHERE p.workspace_id={w} AND p.provider={EvidenceReceiptProvider}
                    AND split_part(p.snapshot_id,':',1)={id.ToString("D")}) AS "Value"
                  """).SingleAsync(ct),"ORIGINAL_OCCURRENCE_PRIOR_PROOF");
                await RequireOriginalOccurrenceMembershipAsync(db,w,id,rev,input.Evidence[id][0],ct);
            }
            if(currentSourceProof)
            {
                Need(!await db.Database.SqlQuery<bool>($"""
                  SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" p WHERE p.workspace_id={w} AND p.provider={EvidenceReceiptProvider}
                    AND split_part(p.snapshot_id,':',1)={id.ToString("D")}) AS "Value"
                  """).SingleAsync(ct),"CURRENT_SOURCE_PRIOR_PROOF");
                if(IsCurrentBulkSource(input.Evidence[id][0]))await RequireCurrentBulkMembershipAsync(db,w,id,rev,input.Evidence[id][0],ct);
                else if(IsCurrentSlugSource(input.Evidence[id][0]))await RequireCurrentSlugMembershipAsync(db,w,id,rev,input.Evidence[id][0],ct);
                else if(IsCurrentTextSource(input.Evidence[id][0]))await RequireCurrentTextMembershipAsync(db,w,id,rev,input.Evidence[id][0],ct);
                else await RequireCurrentSourceMembershipAsync(db,w,id,rev,input.Evidence[id][0],ct);
            }
            if(attributionProof)
            {
                Need(!await db.Database.SqlQuery<bool>($"""
                  SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" p WHERE p.workspace_id={w} AND p.provider={EvidenceReceiptProvider}
                    AND split_part(p.snapshot_id,':',1)={id.ToString("D")}) AS "Value"
                  """).SingleAsync(ct),"ATTRIBUTION_PRIOR_PROOF");
                var attribution=input.Evidence[id][0].Attribution!;
                if(HomogeneousAttribution(input.Evidence[id][0]))
                    Need(!await db.Database.SqlQuery<bool>($"""
                      SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE r.workspace_id={w}
                        AND r.provider={HomogeneousEvidenceReceiptProvider} AND split_part(r.snapshot_id,':',4)={attribution.HistoricalPdfSha256}
                        AND split_part(r.snapshot_id,':',6)='map' AND r.manifest_digest<>{attribution.WitnessSha256}) AS "Value"
                      """).SingleAsync(ct),"ATTRIBUTION_HOMOGENEOUS_MAP_CONFLICT");
                if(IsOgePreservedSolution(input.Evidence[id][0]))await RequireCurrentOgePreservedSolutionAsync(db,w,id,rev,input.Evidence[id][0],ct);
                else await RequireCurrentAttributionAsync(db,w,id,rev,input.Evidence[id][0],ct);
            }
            var directV3=IsDirectPdfV3(input.Evidence[id][0]);
            if(!directV3)
            {
                // Older direct proof modes cannot discard the stronger reviewed
                // selected heading and complete observed badge set of v3.
                Need(!await db.Database.SqlQuery<bool>($"""
                    SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" p
                      WHERE p.workspace_id={w} AND p.provider={EvidenceReceiptProvider}
                        AND split_part(p.snapshot_id,':',1)={id.ToString("D")}
                        AND split_part(p.snapshot_id,':',5)='v3-source-scope') AS "Value"
                    """).SingleAsync(ct),"DIRECT_PDF_V3_DOWNGRADE");
            }
            if(directV3&&!IsMixedDirect(input.Evidence[id][0]))
                Need(!await db.Database.SqlQuery<bool>($"""
                    SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" p
                      WHERE p.workspace_id={w} AND p.provider={EvidenceReceiptProvider}
                        AND split_part(p.snapshot_id,':',1)={id.ToString("D")}
                        AND split_part(p.snapshot_id,':',5)='v3-mixed-source-row') AS "Value"
                    """).SingleAsync(ct),"DIRECT_MIXED_DOWNGRADE");
            if(directV3)
            {
                var p=input.Evidence[id][0].DirectPdfV3!.Original;
                await RequireCurrentPdfContentAsync(db,w,id,rev,p.OriginalPageUrl,p.CurrentStoredContent,"DIRECT_PDF_V3_CURRENT_CONTENT_MISMATCH",ct);
            }
            else if(IsDirectPdfV2(input.Evidence[id][0]))
            {
                foreach(var proof in input.Evidence[id])
                {
                    var p=proof.DirectPdf!;
                    await RequireCurrentPdfContentAsync(db,w,id,rev,p.OriginalPageUrl,p.CurrentStoredContent,"DIRECT_PDF_CURRENT_CONTENT_MISMATCH",ct);
                }
            }
            else if(!attributionProof&&!currentSourceProof&&!originalProof)
            {
                // A direct v1 receipt cannot downgrade a task that was already restored
                // with exact private-content verification in v2.
                Need(!await db.Database.SqlQuery<bool>($"""
                    SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" p
                      WHERE p.workspace_id={w} AND p.provider={EvidenceReceiptProvider}
                        AND split_part(p.snapshot_id,':',1)={id.ToString("D")}
                        AND split_part(p.snapshot_id,':',5) IN ('original-pdf','attribution-v1','current-source-proof-v1','original-occurrence-proof-v1')) AS "Value"
                    """).SingleAsync(ct),"DIRECT_PDF_DOWNGRADE");
            }
            var observedId=input.Evidence[id][0].ObservedSourceId;
            // Another exact original source ID, or a separately repaired occurrence of
            // that original card, is an ambiguous existing alias. Never create duplicates
            // or merge/delete the older task automatically. Same target can add verified tags.
            var aliasExists=await db.Database.SqlQuery<bool>($"""
                SELECT (EXISTS(SELECT 1 FROM platform."PracticeTasks" t
                  WHERE t.workspace_id={w} AND t.id<>{id} AND t.source_id={observedId})
                  OR EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r
                    WHERE r.workspace_id={w} AND r.provider={EvidenceReceiptProvider}
                    AND ((split_part(r.snapshot_id,':',1)<>{id.ToString("D")} AND split_part(r.snapshot_id,':',4)={observedId})
                      OR (split_part(r.snapshot_id,':',1)={id.ToString("D")} AND split_part(r.snapshot_id,':',4)<>{observedId})))) AS "Value"
                """).SingleAsync(ct);
            Need(HomogeneousAttribution(input.Evidence[id][0])||!aliasExists,"AMBIGUOUS_ALIAS");
            if(IsDirectV3Slug(input.Evidence[id][0])||IsOgeSlugNative(input.Evidence[id][0])||IsProfileNativeSlug(input.Evidence[id][0])||DescriptorV2Slug(input.Evidence[id][0])||currentSourceProof||originalProof)
            {
                var href=input.Evidence[id][0].SourceRef;
                var slug=href["https://bank-zadach.ru/task/".Length..];
                // Check immutable historical revisions as well as current
                // memberships, under the exact same workspace catalog lock.
                // A verified literal href cannot identify two archived tasks.
                Need(!await db.Database.SqlQuery<bool>($"""
                    SELECT (EXISTS(SELECT 1 FROM platform."PracticeTasks" t
                        WHERE t.workspace_id={w} AND t.id<>{id} AND (t.source_id={href} OR t.source_id={slug}))
                      OR EXISTS(SELECT 1 FROM platform."PracticeTaskRevisions" r
                        WHERE r.workspace_id={w} AND r.task_id<>{id} AND r.source_url={href})
                      OR EXISTS(SELECT 1 FROM platform."PracticeTaskBanks" b
                        WHERE b.workspace_id={w} AND b.task_id<>{id} AND b.source_ref={href})) AS "Value"
                    """).SingleAsync(ct),"AMBIGUOUS_SLUG");
            }
            }
            var current=await db.Database.SqlQuery<Bank>($"""
                SELECT b.bank_id AS "BankId",b.title AS "Title",m.source_ref AS "SourceRef",m.year AS "Year"
                FROM platform."PracticeTaskBanks" m JOIN platform."PracticeBanks" b USING(workspace_id,bank_id)
                WHERE m.workspace_id={w} AND m.task_id={id} AND m.revision={rev}
                """).ToArrayAsync(ct);
            Need(current.Length>0,"BANKS_MISSING");
            var unknown=current.Any(x=>x.BankId==Unknown);
            Need(!unknown||current.Length==1,"MIXED_UNKNOWN_BANK");
            if(IsMetadataSourceOnly(input.Evidence[id][0]))Need(unknown&&current.Length==1,"ATTRIBUTION_KNOWN_BANK");
            var preserved=current.Where(x=>x.BankId!=Unknown).OrderBy(x=>x.BankId,StringComparer.Ordinal)
                .ThenBy(x=>x.SourceRef,StringComparer.Ordinal).ThenBy(x=>x.Year).ToArray();
            var added=new List<Bank>();
            foreach(var evidence in input.Evidence[id])
            {
                // Existing canonical bank only. Unknown labels, title conflicts, inferred variant
                // source and aliases without an independently reviewed capture are quarantined.
                var title=await db.Database.SqlQuery<string>($"""
                    SELECT title AS "Value" FROM platform."PracticeBanks" WHERE workspace_id={w} AND bank_id={evidence.BankId}
                    """).SingleOrDefaultAsync(ct);
                Need(title is not null&&title==evidence.RawLabel&&!title.Contains("(из варианта)",StringComparison.Ordinal)&&
                    !title.Contains("не установлен",StringComparison.OrdinalIgnoreCase)&&
                    title is not ("Другие источники" or "Все банки" or "Неизвестно" or "Неизвестный банк"),"BANK_LABEL_CONFLICT");
                if(PracticeMathEgeRegistration.IsReservedIdentity(evidence.BankId,evidence.RawLabel))
                    Need(await PracticeMathEgeRegistration.IsReviewedCurrentScopeAsync(db,w,id,rev,ct),"MATHEGE_SCOPE");
                if(IsMetadataSourceOnly(evidence)||PracticeMathEgeRegistration.IsReservedIdentity(evidence.BankId,evidence.RawLabel))
                {
                    var identity=(row.Provider,evidence.BankId,evidence.RawLabel);
                    if(!canonicalIdentityChecks.TryGetValue(identity,out var canonical))
                    {
                        canonical=await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,row.Provider,evidence.BankId,evidence.RawLabel,ct);
                        canonicalIdentityChecks.Add(identity,canonical);
                    }
                    Need(canonical,"BANK_LABEL_CONFLICT");
                }
                var bank=new Bank(evidence.BankId,title,evidence.SourceRef,evidence.Year);
                if(!preserved.Contains(bank))added.Add(bank);
            }
            // Domain-separated digest chains the full original revision digest and evidence,
            // without reserializing private content or claiming to reconstruct original PDFs.
            var digest=PracticeEndpoints.Digest(JsonSerializer.Serialize(new{kind=ReceiptProvider,
                originalDigest=row.ExpectedDigest,taskId=id,oldRevision=rev,manifestDigest=input.Digest,
                preserved,added},Json));
            Need(unknown||added.Count>0,"NO_CHANGE");
            var evidenceReceipts=input.Evidence[id].Zip(row.Memberships,(e,bank)=>new EvidenceReceipt(
                e.BankId,e.RawLabel,e.SourceRef,e.Year,e.Type,e.ObservedSourceId,bank.EvidenceSha256,e.CaptureSha256,e.SourceDate,e.EvidencePageUrl,
                e.Filtered?.OriginalPdfSha256??e.DirectPdf?.OriginalPdfSha256??e.Homogeneous?.OriginalPdfSha256??e.DirectPdfV3?.Original.OriginalPdfSha256??e.OriginalOccurrence?.SourcePdfSha256,
                e.Filtered?.OriginalOrdinal??e.DirectPdf?.OriginalOrdinal??e.Homogeneous?.OriginalOrdinal??e.DirectPdfV3?.Original.OriginalOrdinal??e.OriginalOccurrence?.PdfOrdinal,
                e.Filtered?.FilteredPdfSha256,e.Filtered?.FilteredOrdinal,e.Filtered?.SourceObservationSha256??e.Homogeneous?.ReceiptSha256,
                e.Filtered?.SourceExam??e.DirectPdf?.SourceExam??e.Homogeneous?.SourceExam??e.DirectPdfV3?.Original.SourceExam,
                e.Filtered?.SourceSubject??e.DirectPdf?.SourceSubject??e.Homogeneous?.SourceSubject??e.DirectPdfV3?.Original.SourceSubject,e.Homogeneous?.MapSha256,
                e.DirectPdfV3?.RawTopic,e.DirectPdfV3?.ObservedSourceHeading,e.DirectPdfV3?.BadgeEncoding,e.DirectPdfV3?.ObservedBadgeTokens,e.DirectPdfV3?.SourceHrefMode,e.DirectPdfV3?.CaptureManifest,e.Attribution,IsMetadataSourceOnly(e)?false:null,e.CurrentSource,IsOriginalOccurrence(e)||IsCurrentSource(e)?false:null,e.OriginalOccurrence)).ToArray();
            changes.Add(new(id,rev,checked(rev+1),row.ExpectedDigest,digest,preserved,added.ToArray(),unknown,evidenceReceipts));
        }
        if(!apply)return new(input.Digest,false,changes.ToArray());
        // All preconditions above checked before the first write. Copy exact persisted columns,
        // never reconstruct content, never update variant/skill/homework pins or S3 objects.
        foreach(var c in changes)
        {
            var id=c.TaskId;var old=c.OldRevision;var next=c.NewRevision;
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,
                    family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest)
                SELECT workspace_id,task_id,{next},source_url,exam,subject,number,topic,subtopic,
                    family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,{c.NewDigest}
                FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={id} AND revision={old}
                AND content_digest={c.OldDigest}
                """,ct)==1,"STALE");
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
                SELECT workspace_id,task_id,{next},answer,solutions FROM platform."PracticeTaskAnswers"
                WHERE workspace_id={w} AND task_id={id} AND revision={old}
                """,ct)==1,"ANSWER_MISSING");
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic)
                SELECT workspace_id,task_id,{next},exam,subject,number,topic,subtopic
                FROM platform."PracticeTaskClassifications" WHERE workspace_id={w} AND task_id={id} AND revision={old}
                """,ct)>0,"CLASSIFICATIONS_MISSING");
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id)
                SELECT workspace_id,task_id,{next},asset_id FROM platform."PracticeTaskAssets"
                WHERE workspace_id={w} AND task_id={id} AND revision={old}
                """,ct);
            if(c.Evidence[0].Attribution?.PreservedSolutionAssets is {} preservedAssets)await RequirePreservedOgeCloneAsync(db,w,id,old,next,preservedAssets.AssetCount,ct);
            foreach(var bank in c.Preserved.Concat(c.Added))
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year)
                    VALUES({w},{id},{next},{bank.BankId},{bank.SourceRef},{bank.Year})
                    """,ct);
            // Anchor each original review and raw capture digest durably to the clone.
            // Raw bank label/source URL/year are already immutable in the copied membership.
            for(var i=0;i<c.Evidence.Length;i++)
            {
                var e=c.Evidence[i];
                var filtered=e.Type==FilteredType;
                var homogeneous=e.Type==HomogeneousType;
                var homogeneousAttribution=e.Type==AttributionType&&e.Attribution?.CorpusMode==AttributionHomogeneous;
                var provider=homogeneous||homogeneousAttribution?HomogeneousEvidenceReceiptProvider:filtered?FilteredEvidenceReceiptProvider:EvidenceReceiptProvider;
                var prefix=homogeneousAttribution?$"{id:D}:{next}:{i+1}:{e.Attribution!.HistoricalPdfSha256}:{e.Attribution.HistoricalOrdinal}":homogeneous?$"{id:D}:{next}:{i+1}:{e.OriginalPdfSha256}:{e.OriginalOrdinal}":filtered?$"{id:D}:{next}:{i+1}:{e.FilteredPdfSha256}:{e.FilteredOrdinal}":$"{id:D}:{next}:{i+1}:{e.ObservedSourceId}";
                var receipts=new List<(string,string)>{("review",e.ReviewSha256),("capture",e.CaptureSha256)};
                if(filtered){receipts.Add(("original-pdf",e.OriginalPdfSha256!));receipts.Add(("filtered-pdf",e.FilteredPdfSha256!));receipts.Add(("source-observation",e.SourceObservationSha256!));}
                else if(e.Type==AttributionType&&e.Attribution is {} attribution){receipts.Add(("attribution-v1",Hash(JsonSerializer.SerializeToUtf8Bytes(attribution,Json))));receipts.Add(("attribution-source-pdf",attribution.SourcePdfSha256));receipts.Add(("attribution-witness",attribution.WitnessSha256));if(homogeneousAttribution)receipts.Add(("map",attribution.WitnessSha256));if(attribution.PreservedSolutionAssets is {} preserved){receipts.Add(("private-solution-assets-preserved-v2",Hash(JsonSerializer.SerializeToUtf8Bytes(preserved,Json))));receipts.Add(("private-solution-shape",preserved.ShapeSha256));}if(attribution.MixedInlineSelection is {} mixedInline)receipts.Add(("mixed-inline-selected-review",mixedInline.SelectionSha256));if(attribution.NumberedTextSelection is {} numberedText)receipts.Add(("numbered-text-selected-review",numberedText.SelectionSha256));if(attribution.ProfileNativeSelection is not null)receipts.Add(("profile-native-public-review",attribution.WitnessSha256));if(attribution.FormulaProseSelection is {} formula)receipts.Add(("formula-prose-selected-review",formula.SelectionSha256));if(attribution.ReviewedDescriptorSelection is {} descriptor)receipts.Add(("reviewed-descriptor-selected-review",descriptor.SelectionSha256));if(attribution.CompactNonfigureSelection is {} compact){receipts.Add(("compact-nonfigure-subset-selected-review",compact.SelectionSha256));receipts.Add(("compact-nonfigure-original-map",compact.CompactMapSha256));receipts.Add(("compact-nonfigure-decoded-map",compact.DecodedMapSha256));}if(attribution.ConstructTextSelection is {} construct)receipts.Add(("construct-text-selected-review",construct.SelectionSha256));if(attribution.ComparisonFreshSelection is {} comparison){receipts.Add(("comparison-fresh-selected-review",comparison.SelectionSha256));receipts.Add(("comparison-original-uuid-map",comparison.OriginalMapSha256));receipts.Add(("comparison-fresh-normalized-rows",comparison.FreshRowsSha256));receipts.Add(("comparison-fresh-normalized-compact",comparison.FreshCompactSha256));receipts.Add(("comparison-fresh-literal-badges",comparison.FreshBadgeSha256));}if(attribution.OfferFreshSelection is {} offer){receipts.Add(("offer-original-compact-map",offer.OriginalMapSha256));receipts.Add(("offer-original-decoded-map",offer.OriginalMapDecodedSha256));receipts.Add(("offer-original-svg-path-map",offer.SvgPathMapSha256));receipts.Add(("offer-original-svg-path-decoded",offer.SvgPathMapDecodedSha256));receipts.Add(("offer-fresh-source-review",offer.FreshSourceReviewSha256!));receipts.Add(("offer-original-svg-capture",offer.SvgCaptureSha256));}}
                else if(e.Type==OriginalOccurrenceType&&e.OriginalOccurrence is {} original){receipts.Add(("original-occurrence-proof-v1",Hash(JsonSerializer.SerializeToUtf8Bytes(original,Json))));receipts.Add(("original-occurrence-pdf",original.SourcePdfSha256));receipts.Add(("original-occurrence-source-receipt",original.ReceiptSha256));receipts.Add(("original-occurrence-review",original.ReviewSha256));receipts.Add(("original-occurrence-selection",original.SelectionSha256));}
                else if(e.Type==CurrentSourceType&&e.CurrentSource is {} currentSource){receipts.Add(("current-source-proof-v1",Hash(JsonSerializer.SerializeToUtf8Bytes(currentSource,Json))));receipts.Add(("current-source-observation",currentSource.ObservationSha256));receipts.Add(("current-source-witness",currentSource.WitnessSha256));if(currentSource.TextDescriptor?.SourcePdfSha256 is {} reexport)receipts.Add(("current-source-reexport-pdf",reexport));if(currentSource.BulkDescriptor is {} bulk){receipts.Add(("current-bulk-proof-v1",Hash(JsonSerializer.SerializeToUtf8Bytes(bulk,Json))));receipts.Add(("current-bulk-source-pdf",bulk.SourcePdfSha256));}if(currentSource.SlugDescriptor is {} slugDescriptor){receipts.Add(("current-source-slug-proof-v1",Hash(JsonSerializer.SerializeToUtf8Bytes(slugDescriptor,Json))));if(slugDescriptor.SourcePdfSha256 is {} pdf)receipts.Add(("current-source-slug-original-pdf",pdf));}}
                else if(e.Type==DirectPdfV2Type){receipts.Add(("original-pdf",e.OriginalPdfSha256!));}
                else if(e.Type==DirectPdfV3Type)
                {
                    receipts.Add(("original-pdf",e.OriginalPdfSha256!));
                    // Literal headings and the complete observed badge sequence
                    // are in plan/receipt evidence and its raw capture; retain a
                    // domain-separated digest in the immutable receipt namespace.
                    receipts.Add(("v3-source-scope",Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=DirectPdfV3Type,
                        e.SourceRawTopic,e.SourceObservedHeading,e.SourceBadgeEncoding,e.SourceObservedBadges},Json))));
                    // Keep the existing v3-source-scope digest unchanged for
                    // every legacy UUID proof. Distinct slug evidence binds
                    // both observed fields and the exact hashed raw card.
                    if(e.SourceCaptureManifest is {} mixed)
                    {
                        receipts.Add(("v3-mixed-source-receipt",mixed.ReceiptSha256));
                        receipts.Add(("v3-mixed-source-row",Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=MixedDirectSchema,
                            mixed.ReceiptSha256,mixed.ObservedRowSha256,mixed.ObservedCardOrdinal,e.CaptureSha256,e.ObservedSourceId,e.SourceRef,e.RawLabel},Json))));
                    }
                    if(e.SourceHrefMode==DirectV3SlugMode)
                        receipts.Add(("v3-source-href",Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=DirectV3SlugMode,
                            e.SourceRef,e.ObservedSourceId,e.CaptureSha256},Json))));
                }
                else if(homogeneous){receipts.Add(("original-pdf",e.OriginalPdfSha256!));receipts.Add(("map",e.HomogeneousMapSha256!));receipts.Add(("source-observation",e.SourceObservationSha256!));}
                foreach(var (suffix,sha) in receipts)
                {
                    var proofId=prefix+":"+suffix;
                    await db.Database.ExecuteSqlInterpolatedAsync($"""
                        INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at)
                        VALUES({w},{provider},{proofId},{sha},{DateTimeOffset.UtcNow})
                        """,ct);
                }
            }
            Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."PracticeTasks" SET latest_revision={next}
                WHERE workspace_id={w} AND id={id} AND latest_revision={old}
                """,ct)==1,"STALE");
        }
        foreach(var group in attributionScopes)
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at)
                VALUES({w},{(DescriptorV2Continuation(group.First())?DescriptorV2ReceiptProvider:IsDescriptorContinuation(group.First())?DescriptorContinuationReceiptProvider:AttributionCorpusReceiptProvider)},{group.Key},{AttributionCorpusDigest(group.First())},{DateTimeOffset.UtcNow})
                ON CONFLICT DO NOTHING
                """,ct);
        if(originalSource.Length>0)await InsertOriginalOccurrenceReceiptAsync(db,w,originalSource,ct);
        if(bulkSource.Length>0)await InsertCurrentBulkReceiptAsync(db,w,bulkSource,ct);
        else if(currentSlugSources.Length>0)await InsertCurrentSlugReceiptAsync(db,w,currentSlugSources,ct);
        else if(currentTextSource is not null)await InsertCurrentTextReceiptAsync(db,w,currentTextSource,ct);
        else if(hasCurrentSource)await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at)
                VALUES({w},{CurrentSourceReceiptProvider},{CurrentSourceCaptureSha},{CurrentSourceObservationSha},{DateTimeOffset.UtcNow})
                ON CONFLICT DO NOTHING
                """,ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at)
            VALUES({w},{ReceiptProvider},{m.SnapshotId},{input.Digest},{DateTimeOffset.UtcNow})
            """,ct);
        await tx.CommitAsync(ct);
        return new(input.Digest,false,changes.ToArray());
    }
    internal static async Task RunOperatorAsync(string[] args)
    {
        var apply=args[0]==ApplyCommand;
        Need(apply?args.Length==4:args[0]==PlanCommand&&args.Length==3,"COMMAND");
        using var timeout=new CancellationTokenSource(TimeSpan.FromMinutes(15));var ct=timeout.Token;
        var loaded=await LoadAsync(args[1],ct);
        Need(Guid.TryParseExact(args[2],"D",out var workspace)&&workspace==loaded.Manifest.WorkspaceId,"WORKSPACE");
        if(apply)Need(args[3]==loaded.Digest,"PLAN_DIGEST");
        var builder=WebApplication.CreateBuilder([]);
        Need(builder.Environment.IsProduction()&&builder.Configuration["BoardPrototype:HostedOrigin"]=="https://arthur200014-testing-hosting-8c4e.twc1.net"&&
            string.IsNullOrEmpty(builder.Configuration["StagingPilotGate:Origin"])&&
            Guid.TryParseExact(builder.Configuration["Sa09MaterialProducer:WorkspaceId"],"D",out var configured)&&configured==workspace,
            "PRIMARY_BINDING");
        var connection=StartupConfiguration.GetConnectionString(builder.Configuration);
        builder.Services.AddDbContext<PlatformDbContext>((_,options)=>options.UseNpgsql(connection,
            postgres=>postgres.MigrationsHistoryTable("__EFMigrationsHistory","public")));
        await using var app=builder.Build();await using var scope=app.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Need((await db.Database.GetAppliedMigrationsAsync(ct)).Contains("20261227030000_PracticeOrderedTableAnswers"),"MIGRATION");
        var result=await ExecuteAsync(db,loaded,apply,ct);
        Console.WriteLine(JsonSerializer.Serialize(result,Json));
    }
}
