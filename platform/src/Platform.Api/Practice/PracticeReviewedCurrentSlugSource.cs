using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    private const string SlugMode="canonical-href-slug-v1",SlugCorpusProvider="tas-bank-reviewed-current-slug-corpus-v1",SlugAliasProvider="tas-bank-current-source-slug-identity-v1";
    private const string SlugFreshFingerprint="04f1cc3a6bc661e00e0c284a7adeb1ff9880476da6486adf1e5ba324c9160471",SlugFreshAudit="4dfa1b557a5bd76e4a6515e944d36f23b8ec1b74b7e1e53e0a70918dea51a426";
    internal sealed record CurrentSlugDescriptorProof(string Mode,string Scope,string ArchivedPdfIdentifierSha256,string? SourcePdfFile,string? SourcePdfSha256,
        [property:JsonRequired] bool SourceUuidVerified,[property:JsonRequired] bool SourcePdfWitnessPresent);
    private sealed record SlugScope(string Name,string Route,int Number,string Topic,string Subtopic,string Bank,string Label,string Archived,string Raw,int RawBytes,string Observation,int ObservationBytes,string Witness,int WitnessBytes,string? Pdf,int SourceCount,int SelectedCount,string Start,string? End,string? Review,string? Selection);
    private static readonly SlugScope[] SlugScopes=[
        new("pct","https://bank-zadach.ru/tasks/65dbff2e-6e5f-43c9-9c81-7756eb7ed35b",10,"Текстовые задачи","Проценты","bank-zadach-mathege","MathЕГЭ","1f20659e623aff313e59eab9bbe0e75d107765fd0108a106f650a319559ce458","415d0cd924f113ad44d766f07da2f62a7fe8a5f0667fc9514b737064062873f5",5601,"8211efcf2205319d3303a53d736020e664270e00020241257539b487b2d96395",6502,"35c4ea6e79ac4905afbb5d0dbfbb8d0ff86faf0eb45a525fd90bc5bce5415fb5",25732,null,8,8,"2026-12-30T17:57:02.112Z",null,"fb5dbc640360452547e4f14925309550fbde498298023b365e82b552d4f01dcd","55292f536bc86024234a14faebce0a4ebda906f4f744d27f6b6ab2dfa6d65bb9"),
        new("prob","https://bank-zadach.ru/tasks/72c748b9-0504-4913-b093-8af4ffb2cddb",5,"Вероятности сложных событий","Комбинаторная вероятность","bank-zadach-fipi","ФИПИ","870de6d3f7b01e4f6afd8bd000d9b8bd4a175ba765551df21abcc90216efee02","16de72fada0aea32b9613f61e130775c0d3ae7da59a2b4ead73fef4f4ae7e834",14350,"362b896b86ff969b97765700edb72abd0ec628e1891778252576be37a12cc868",16703,"8dfdcf19b361b7664d7450e9449e6069babb29598226a2a37c0930c39a8c1efa",11492,null,19,2,"2026-12-30T17:57:23.314Z",null,"a8652979ab026b0498427a559a9a8dc352289a445ad1801af30a395a9a2dd876","3c14de2c85cebfb81f42359a97f131ff56e3f466d028bb87d3c35edc2458732d"),
        new("water","https://bank-zadach.ru/tasks/f521fbd1-3717-4ccc-ae6d-4ee9aa29c816",10,"Текстовые задачи","Движение по воде","bank-zadach-mathege","MathЕГЭ","41498977670367d9526b1bf87dd5df3376dff994e7e54f88b3384b7a4346079c","71cdba5c4aa9dc6eaaa15cc15e5535bbbabfd3358a3b303448ede78ef1a2a850",45106,"48655a0f80dd31a36ab65364a12c013aaefc4b63cf87d8b5916433ec9f24461b",979,"9d2ed9270b9639826b8266f0b5285c631a93ec0a89fea524b8bed973e89a52a2",6368,"41498977670367d9526b1bf87dd5df3376dff994e7e54f88b3384b7a4346079c",27,2,"2026-12-29T02:32:09.605Z","2026-12-29T02:32:18.477Z",null,null),
        new("work","https://bank-zadach.ru/tasks/1e0fe42a-a266-417c-99de-c4ef1e8a23b7",10,"Текстовые задачи","Работа","bank-zadach-mathege","MathЕГЭ","99a5646f155538dbef62844740f15fcce38b0fa812388ee515f065fa8ed213cf","a16715bb53fa9a9600b459cf619a6d184e9459f64dc6d07c60c79867b6bdaa14",53537,"d4970c08c8530abaa19353c00c86e5e6d098e1014dc06bf6e3026b7937e8a992",1039,"8f2e94135817be355c71350ff10c2b406ca4dea6718a383a4a803270878fa694",32800,"99a5646f155538dbef62844740f15fcce38b0fa812388ee515f065fa8ed213cf",37,12,"2026-12-29T02:22:10.137Z","2026-12-29T02:22:20.733Z",null,null)];
    private sealed record SlugCard(string Href,string? Stem,string Label,string Ordinal,string Raw,string LineSha);
    private sealed record SlugSelection(Guid Id,string SourceId,int Revision,string Digest,string Slug,string Href,string Exact,string Reading);
    private static bool IsCurrentSlugSource(Evidence e)=>IsCurrentSource(e)&&e.CurrentSource?.SlugDescriptor is not null;
    private static SlugScope? FindSlug(Evidence e)=>SlugScopes.SingleOrDefault(x=>x.Name==e.CurrentSource?.SlugDescriptor?.Scope);
    internal static bool ValidLiteralSlug(string? s)=>s is {Length:>=3 and <=160}&&!Guid.TryParse(s,out _)&&Regex.IsMatch(s,@"\A[a-z0-9]+(?:-[a-z0-9]+)+\z",RegexOptions.CultureInvariant);
    internal static bool CurrentSlugIdentity(Evidence e,Entry row)
    {
        var scope=FindSlug(e);var p=e.CurrentSource;var q=p?.SlugDescriptor;
        return IsCurrentSlugSource(e)&&scope is not null&&p is not null&&q is not null&&q.Mode==SlugMode&&p.TextDescriptor is null&&p.BulkDescriptor is null&&!BulkNeverRoutes.Contains(scope.Route,StringComparer.Ordinal)&&!BulkNeverHistoricalPrefixes.Any(x=>row.SourceId.StartsWith(x,StringComparison.Ordinal))&&e.Attribution is null&&e.DirectPdfV3 is null&&e.DirectPdf is null&&e.Filtered is null&&e.Homogeneous is null&&e.TaskId==row.TaskId&&e.Provider==row.Provider&&e.Provider=="bank-zadach-pdf"&&e.SourceId==row.SourceId&&e.ExpectedRevision==row.ExpectedRevision&&e.ExpectedDigest==row.ExpectedDigest&&
            ValidLiteralSlug(e.ObservedSourceId)&&e.SourceRef=="https://bank-zadach.ru/task/"+e.ObservedSourceId&&e.BankId==scope.Bank&&e.RawLabel==scope.Label&&e.MatchKind=="exact-reviewed-current-statement"&&e.ReviewStatus=="current-source-membership-only-reviewed"&&e.Reviewer=="TAS source observation agent"&&e.IndependentReviewer=="TAS independent public text reviewer"&&e.EvidencePageUrl==scope.Route&&
            ValidSlugHistoricalId(row.SourceId,scope)&&q.ArchivedPdfIdentifierSha256==scope.Archived&&!q.SourceUuidVerified&&q.SourcePdfWitnessPresent==(scope.Pdf is not null)&&q.SourcePdfSha256==scope.Pdf&&q.SourcePdfFile==(scope.Pdf is null?null:"pdfs/"+scope.Pdf+".pdf")&&e.Year is null&&e.SourceDate is null&&e.CaptureSha256==scope.Raw&&e.CaptureFile=="captures/"+scope.Raw+(scope.Pdf is null?".json":".jsonl")&&p.WitnessSha256==scope.Witness&&p.WitnessFile=="captures/"+scope.Witness+".json"&&p.ObservationSha256==scope.Observation&&p.ObservationFile=="captures/"+scope.Observation+(scope.Pdf is null?".jsonl":".json")&&
            !p.HistoricalImportOriginVerified&&!p.PrivateContentReviewed&&ValidHash(p.StatementExactDigest)&&ValidHash(p.ReadingDigest)&&e.Checks is {Count:6}&&new[]{"identity","statement","figures","bankBadge","sourceCorpus","currentScope"}.All(k=>e.Checks.TryGetValue(k,out var v)&&v);
    }
    private static bool ValidSlugHistoricalId(string s,SlugScope scope)=>s.StartsWith("pdf:"+scope.Archived+":",StringComparison.Ordinal)&&int.TryParse(s[(scope.Archived.Length+5)..],NumberStyles.None,CultureInfo.InvariantCulture,out var n)&&n is >=1 and <=10000&&s=="pdf:"+scope.Archived+":"+n.ToString(CultureInfo.InvariantCulture);
    internal static void RequireCurrentSlugBatch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsCurrentSlugSource).ToArray();if(selected.Length==0)return;var s=FindSlug(selected[0]);Need(s is not null&&entries==s.SelectedCount&&selected.Length==entries&&all.Length==entries&&selected.All(e=>FindSlug(e)==s),"CURRENT_SLUG_FULL_SELECTION");
    }
    // Only the independently reviewed single-text inline number/percent/time/Latin-letter renderer.
    internal static string? RenderCurrentSlug(string raw)
    {
        if(!ValidText(raw,8192)||raw.Contains("$$",StringComparison.Ordinal))return null;
        var s=Regex.Replace(raw,@"\$([0-9]+(?:(?:\{,\}|\{:\}|:)[0-9]+)?(?:\\%)?\.?|[AB])\$",m=>m.Groups[1].Value.Replace("{,}",",",StringComparison.Ordinal).Replace("{:}",":",StringComparison.Ordinal).Replace("\\%","%",StringComparison.Ordinal));
        return !s.Contains('$')&&!s.Contains('\\')&&s.IsNormalized(NormalizationForm.FormC)&&ValidText(s,8192)&&AttributionText(s,false)==s?s:null;
    }
    private static string SlugText(JsonElement x,string name)=>x.GetProperty(name).GetString()!;
    private static bool SlugFalse(JsonElement x,string name)=>x.GetProperty(name).ValueKind==JsonValueKind.False;
    private static bool SlugTrue(JsonElement x,string name)=>x.GetProperty(name).ValueKind==JsonValueKind.True;
    // The pinned FINAL independent water/work reviews affirm the literal canonical registry.
    // Earlier provisional review had false; it is not the compiled witness. Live canonical
    // registry and all historical/private/UUID fences are unchanged.
    internal static bool FinalSlugRegistryFlag(JsonElement x)=>x.ValueKind==JsonValueKind.Object&&UniqueKeys(x)&&x.TryGetProperty("rawBankCanonicalVerified",out var v)&&v.ValueKind==JsonValueKind.True;
    private static int SlugInt(JsonElement x,string name)=>x.GetProperty(name).GetInt32();
    private static string[] SlugLines(byte[] bytes,int count)
    {
        string text;try{text=new UTF8Encoding(false,true).GetString(bytes);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_CURRENT_SLUG_CAPTURE");}
        var lines=text.Split('\n');if(lines[^1]=="")lines=lines[..^1];Need(lines.Length==count&&!text.Contains('\r')&&!text.StartsWith('\ufeff')&&lines.All(x=>x.Length is >0 and <=65536),"CURRENT_SLUG_CAPTURE");return lines;
    }
    private static bool SlugScopeFields(JsonElement x,SlugScope scope)=>SlugText(x,"exam")==PracticeMathBlueprint.ProfileExam&&SlugText(x,"subject")==PracticeMathBlueprint.Subject&&SlugInt(x,"number")==scope.Number&&SlugText(x,"topic")==scope.Topic&&SlugText(x,"subtopic")==scope.Subtopic;
    private static Dictionary<string,SlugCard> ParseSlugCards(SlugScope s,byte[] raw,byte[] obs,CancellationToken ct)
    {
        var cards=new Dictionary<string,SlugCard>(StringComparer.Ordinal);int ordinal=0;
        if(s.Pdf is null)
        {
            using var rd=JsonDocument.Parse(raw);var r=rd.RootElement;Need(UniqueKeys(r)&&ExactHomogeneousFields(r,["capturedUtc","rows","schema","url"])&&SlugText(r,"schema")=="source-observed-v1"&&SlugText(r,"capturedUtc")==s.Start&&SlugText(r,"url")==s.Route&&r.GetProperty("rows").GetArrayLength()==s.SourceCount,"CURRENT_SLUG_CAPTURE");var lines=SlugLines(obs,s.SourceCount);
            foreach(var x in r.GetProperty("rows").EnumerateArray())
            {
                ct.ThrowIfCancellationRequested();var ord="Задача "+(++ordinal).ToString(CultureInfo.InvariantCulture);var line=lines[ordinal-1];using var od=JsonDocument.Parse(line);var o=od.RootElement;
                Need(ExactHomogeneousFields(x,["condition","href","images","labels","ordinal"])&&UniqueKeys(o)&&ExactHomogeneousFields(o,["condition","href","images","labels","ordinal","sourceCapturedUtc","sourceGroupUrl"])&&SlugText(x,"ordinal")==ord&&SlugText(o,"sourceCapturedUtc")==s.Start&&SlugText(o,"sourceGroupUrl")==s.Route&&x.EnumerateObject().All(z=>JsonElement.DeepEquals(z.Value,o.GetProperty(z.Name))),"CURRENT_SLUG_CAPTURE");
                var href=SlugText(x,"href");var condition=x.GetProperty("condition");var labels=x.GetProperty("labels");Need(href.StartsWith("/task/",StringComparison.Ordinal)&&condition.ValueKind==JsonValueKind.Array&&labels.ValueKind==JsonValueKind.Array,"CURRENT_SLUG_CAPTURE");
                var rawText=condition.GetArrayLength()==1?condition[0].GetString()!:"";var label=labels.GetArrayLength()==1?labels[0].GetString()!:"";
                var stem=SlugInt(x,"images")==0&&rawText.Length>0?RenderCurrentSlug(rawText):null;Need(cards.TryAdd(href[6..],new("https://bank-zadach.ru"+href,stem,label,ord,rawText,Hash(Encoding.UTF8.GetBytes(line)))),"CURRENT_SLUG_DUPLICATE");
            }
        }
        else
        {
            using var od=JsonDocument.Parse(obs);var o=od.RootElement;Need(UniqueKeys(o)&&SlugText(o,"source")==s.Route&&SlugInt(o,"sourceCardsObserved")==s.SourceCount&&SlugInt(o,"distinctSourceIds")==s.SourceCount&&SlugText(o,"selectedFilter")=="Все банки"&&SlugInt(o,"conditionFigures")==0&&SlugText(o,"observedAt")==s.Start&&SlugText(o,"downloadedAt")==s.End&&SlugText(o,"pdfSha256")==s.Pdf&&SlugText(o,"manifestSha256")==s.Raw&&SlugTrue(o,"pdfHashMatchesHistorical"),"CURRENT_SLUG_CAPTURE");
            foreach(var line in SlugLines(raw,s.SourceCount))
            {
                ct.ThrowIfCancellationRequested();using var rd=JsonDocument.Parse(line);var x=rd.RootElement;Need(UniqueKeys(x)&&SlugInt(x,"observedOrdinal")==++ordinal&&SlugScopeFields(x,s)&&SlugText(x,"thematicUrl")==s.Route&&SlugText(x,"selectedFilter")=="Все банки"&&SlugInt(x,"sourceFigureCount")==0&&SlugText(x,"observedAt")==s.Start&&SlugText(x,"exportedAt")==s.End&&SlugText(x,"reexportPdfSha256")==s.Pdf,"CURRENT_SLUG_CAPTURE");
                var id=SlugText(x,"sourceIdentity");var href=SlugText(x,"sourceUrl");var rawText=SlugText(x,"sourceConditionLatex");var label=SlugText(x,"rawBankBadge");Need(href=="https://bank-zadach.ru/task/"+id&&((x.TryGetProperty("sourceSlug",out var slug)&&slug.GetString()==id&&ValidLiteralSlug(id)&&!x.TryGetProperty("sourceUuid",out _))||(x.TryGetProperty("sourceUuid",out var uid)&&uid.GetString()==id&&Guid.TryParseExact(id,"D",out _)&&!x.TryGetProperty("sourceSlug",out _)))&&cards.TryAdd(id,new(href,RenderCurrentSlug(rawText),label,ordinal.ToString(CultureInfo.InvariantCulture),rawText,Hash(Encoding.UTF8.GetBytes(line)))),"CURRENT_SLUG_CAPTURE");
            }
        }
        Need(cards.Count==s.SourceCount,"CURRENT_SLUG_CAPTURE");return cards;
    }
    private static Dictionary<Guid,SlugSelection> ParseSlugSelection(SlugScope s,byte[] witness,Dictionary<string,SlugCard> cards,CancellationToken ct)
    {
        using var wire=JsonDocument.Parse(witness);var root=wire.RootElement;Need(UniqueKeys(root),"CURRENT_SLUG_WITNESS");
        using var review=s.Pdf is null?JsonDocument.Parse(SlugText(root,"reviewUtf8")):null;
        using var selected=s.Pdf is null?JsonDocument.Parse(SlugText(root,"selectionUtf8")):null;
        var r=review?.RootElement??root;
        if(s.Pdf is null)
        {
            Need(ExactHomogeneousFields(root,["schema","reviewSha256","selectionSha256","reviewUtf8","selectionUtf8"])&&SlugText(root,"schema")=="tas-profile-current-slug-review-wire-v1"&&SlugText(root,"reviewSha256")==s.Review&&SlugText(root,"selectionSha256")==s.Selection&&Hash(Encoding.UTF8.GetBytes(SlugText(root,"reviewUtf8")))==s.Review&&Hash(Encoding.UTF8.GetBytes(SlugText(root,"selectionUtf8")))==s.Selection&&UniqueKeys(r)&&UniqueKeys(selected!.RootElement),"CURRENT_SLUG_WITNESS");
            Need(SlugText(r,"schema")=="tas-profile-current-source-slug-review-witness-v1"&&SlugFalse(r,"applyReady")&&SlugFalse(r,"historicalImportOriginVerified")&&SlugFalse(r,"privateContentReviewed")&&SlugFalse(r,"sourceUuidVerified")&&SlugFalse(r,"sourcePdfWitnessPresent")&&SlugInt(r,"sourceCardCount")==s.SourceCount&&SlugInt(r,"selectedCount")==s.SelectedCount&&SlugText(r,"sourceCapturedUtc")==s.Start&&SlugText(r,"sourceRawCaptureSha256")==s.Raw&&SlugText(r,"sourceObservationJsonlSha256")==s.Observation&&SlugScopeFields(r.GetProperty("scope"),s)&&SlugText(r.GetProperty("scope"),"sourceGroupUrl")==s.Route&&r.GetProperty("held").GetArrayLength()==s.SourceCount-s.SelectedCount,"CURRENT_SLUG_WITNESS");
            var z=selected.RootElement;Need(SlugText(z,"schema")=="tas-current-source-slug-cas-review-selection-v1"&&SlugFalse(z,"applyReady")&&SlugText(z,"witnessSha256")==s.Review&&SlugText(z,"currentPublicFingerprintHash")==SlugFreshFingerprint&&SlugText(z,"currentSourceAuditHash")==SlugFreshAudit&&z.GetProperty("rows").GetArrayLength()==s.SelectedCount,"CURRENT_SLUG_WITNESS");
        }
        else Need(SlugText(r,"status")=="REVIEW_ONLY_NOT_ADMITTED"&&SlugText(r,"scope")==s.Name&&SlugInt(r,"count")==s.SelectedCount&&SlugText(r,"freshFingerprintSha256")==SlugFreshFingerprint&&SlugText(r,"freshAuditSha256")==SlugFreshAudit&&SlugText(r,"registryExactTitle")==s.Label&&SlugInt(r,"registryRows")==1&&SlugText(r,"canonicalBankId")==s.Bank&&SlugInt(r,"writes")==0&&SlugFalse(r,"newVsPrior6678Verified"),"CURRENT_SLUG_WITNESS");
        var rows=r.GetProperty(s.Pdf is null?"rows":"candidates");Need(rows.ValueKind==JsonValueKind.Array&&rows.GetArrayLength()==s.SelectedCount,"CURRENT_SLUG_WITNESS");
        var map=new Dictionary<Guid,SlugSelection>();var slugs=new HashSet<string>(StringComparer.Ordinal);var historical=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);
        var rawStems=cards.Values.Where(x=>x.Stem is not null).GroupBy(x=>x.Stem!,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);
        foreach(var x in rows.EnumerateArray())
        {
            ct.ThrowIfCancellationRequested();var slug=SlugText(x,"sourceSlug");Need(cards.TryGetValue(slug,out var card),"CURRENT_SLUG_WITNESS");Need(ValidLiteralSlug(slug)&&slugs.Add(slug)&&card.Label==s.Label&&card.Stem is not null,"CURRENT_SLUG_WITNESS");
            var href=SlugText(x,s.Pdf is null?"sourceUrl":"sourceHref");var id=x.GetProperty("taskId").GetGuid();var old=SlugText(x,"historicalSourceId");var rev=SlugInt(x,"expectedRevision");var digest=SlugText(x,"expectedContentDigest");var exact=SlugText(x,"statementExactDigest");var reading=SlugText(x,"readingCandidateDigest");
            Need(href==card.Href&&SlugText(x,"sourceGroupUrl")==s.Route&&id!=Guid.Empty&&ValidSlugHistoricalId(old,s)&&historical.Add(old)&&rev>0&&ValidHash(digest)&&ValidHash(exact)&&ValidHash(reading)&&exacts.Add(exact)&&readings.Add(reading)&&SlugFalse(x,"applyReady")&&rawStems.GetValueOrDefault(card.Stem)==1,"CURRENT_SLUG_WITNESS");
            JsonElement blocks;
            if(s.Pdf is null)
            {
                Need(SlugText(x,"canonicalBankId")==s.Bank&&SlugText(x,"literalBankBadge")==s.Label&&SlugText(x,"sourceCapturedUtc")==s.Start&&SlugText(x,"sourceRawCaptureSha256")==s.Raw&&SlugText(x,"rawObservationLineSha256")==card.LineSha&&SlugText(x,"sourceObservedOrdinal")==card.Ordinal&&SlugTrue(x,"sourceSlugOnly")&&SlugFalse(x,"sourceUuidVerified")&&SlugFalse(x,"historicalPdfIdentityVerified")&&SlugFalse(x,"sourcePdfWitnessPresent")&&SlugFalse(x,"currentPrivateEqualityVerified")&&SlugTrue(x,"currentPublicStatementVerified")&&SlugTrue(x,"unknownOnlyMembership")&&SlugInt(x,"globalExactMatches")==1&&SlugInt(x,"globalReadingMatches")==1&&SlugText(x,"currentPublicFingerprintHash")==SlugFreshFingerprint&&SlugText(x,"currentSourceAuditHash")==SlugFreshAudit&&SlugScopeFields(x,s),"CURRENT_SLUG_WITNESS");
                blocks=x.GetProperty("currentExactStatementBlocks");var matches=selected!.RootElement.GetProperty("rows").EnumerateArray().Where(a=>a.GetProperty("taskId").GetGuid()==id).ToArray();Need(matches.Length==1,"CURRENT_SLUG_WITNESS");var y=matches[0];Need(SlugText(y,"canonicalBankId")==s.Bank&&SlugText(y,"expectedContentDigest")==digest&&SlugInt(y,"expectedRevision")==rev&&SlugText(y,"readingCandidateDigest")==reading&&SlugText(y,"statementExactDigest")==exact&&SlugText(y,"sourceSlug")==slug&&SlugText(y,"sourceUrl")==href&&SlugInt(y,"globalExactMatches")==1&&SlugInt(y,"globalReadingMatches")==1&&SlugTrue(y,"unknownOnlyMembership"),"CURRENT_SLUG_WITNESS");
            }
            else
            {
                Need(SlugText(x,"group")==s.Name&&SlugText(x,"rawBankLabel")==s.Label&&SlugText(x,"rawLineSha256")==card.LineSha&&SlugText(x,"rawManifestSha256")==s.Raw&&SlugText(x,"originalPdfSha256")==s.Pdf&&SlugText(x,"sourceReceiptSha256")==s.Observation&&SlugText(x,"sourceConditionLatex")==card.Raw&&SlugText(x,"sourceObservedUtc")==s.Start&&SlugText(x,"sourceExportedUtc")==s.End&&SlugInt(x,"originalOrdinal")>0&&old=="pdf:"+s.Archived+":"+SlugInt(x,"originalOrdinal").ToString(CultureInfo.InvariantCulture)&&SlugInt(x,"originalPage")>0&&SlugTrue(x,"independentPopplerTextEquality")&&FinalSlugRegistryFlag(x)&&x.GetProperty("reasons").GetArrayLength()==0,"CURRENT_SLUG_WITNESS");
                blocks=JsonSerializer.SerializeToElement(new[]{x.GetProperty("currentExactStatementBlock")},Json);
            }
            Need(ValidSlugBlocks(blocks)&&SlugText(blocks[0],"text")==card.Stem,"CURRENT_SLUG_WITNESS");var fp=PracticeAliasFingerprintV1.Statement(blocks);Need(fp.StatementExactDigest==exact&&fp.ReadingCandidateDigest==reading&&map.TryAdd(id,new(id,old,rev,digest,slug,href,exact,reading)),"CURRENT_SLUG_WITNESS");
        }
        Need(map.Count==s.SelectedCount,"CURRENT_SLUG_FULL_SELECTION");return map;
    }
    private static bool ValidSlugBlocks(JsonElement b)=>b.ValueKind==JsonValueKind.Array&&b.GetArrayLength()==1&&UniqueKeys(b)&&DescriptorTextBlock(b[0]);
    private static async Task ValidateCurrentSlugAsync(string root,Entry row,Evidence e,byte[] raw,Dictionary<string,(string Sha,int Length)> verifiedPdfs,CancellationToken ct)
    {
        Need(CurrentSlugIdentity(e,row),"CURRENT_SLUG_IDENTITY");var s=FindSlug(e)!;var p=e.CurrentSource!;var witness=await Bytes(SafeFile(root,p.WitnessFile),128*1024,ct);var obs=await Bytes(SafeFile(root,p.ObservationFile),128*1024,ct);
        Need(raw.Length==s.RawBytes&&Hash(raw)==s.Raw&&witness.Length==s.WitnessBytes&&Hash(witness)==s.Witness&&obs.Length==s.ObservationBytes&&Hash(obs)==s.Observation,"CURRENT_SLUG_REVIEWED_CORPUS");
        if(s.Pdf is not null)await VerifyProofPdfAsync(root,p.SlugDescriptor!.SourcePdfFile!,s.Pdf,verifiedPdfs,"CURRENT_SLUG_PDF_DIGEST",ct);
        var cards=ParseSlugCards(s,raw,obs,ct);var map=ParseSlugSelection(s,witness,cards,ct);
        Need(map.TryGetValue(row.TaskId,out var x)&&x.SourceId==row.SourceId&&x.Revision==row.ExpectedRevision&&x.Digest==row.ExpectedDigest&&x.Slug==e.ObservedSourceId&&x.Href==e.SourceRef&&x.Exact==p.StatementExactDigest&&x.Reading==p.ReadingDigest,"CURRENT_SLUG_ASSOCIATION");
    }
    private static string CurrentSlugCorpusDigest(SlugScope s)=>Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=SlugCorpusProvider,s.Name,s.Raw,s.Observation,s.Witness,s.Pdf,s.Review,s.Selection,s.Route,s.SelectedCount,historicalImportOriginVerified=false,privateContentReviewed=false,sourceUuidVerified=false},Json));
    private static string CurrentSlugAliasDigest(Evidence e)=>Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=SlugAliasProvider,e.TaskId,e.Provider,e.SourceId,e.ObservedSourceId,e.SourceRef},Json));
    private static async Task RequireCurrentSlugReceiptAsync(PlatformDbContext db,Guid w,Evidence[] items,CancellationToken ct)
    {
        var s=FindSlug(items[0]);Need(s is not null&&items.All(x=>FindSlug(x)==s),"CURRENT_SLUG_FULL_SELECTION");var previous=await db.Database.SqlQuery<string>($"""
            SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={SlugCorpusProvider} AND snapshot_id={s.Raw}
            """).SingleOrDefaultAsync(ct);Need(previous is null||previous==CurrentSlugCorpusDigest(s),"CURRENT_SLUG_CORPUS_CONFLICT");
        foreach(var e in items)
        {
            var relative="/task/"+e.ObservedSourceId;var slugAlias="slug:"+e.ObservedSourceId;var slugField=":"+slugAlias+":";var hrefField=":"+e.SourceRef+":";var oldField=":"+e.SourceId+":";var archivedOrdinal=e.SourceId[(s.Archived.Length+5)..];var alias=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={SlugAliasProvider} AND snapshot_id={e.ObservedSourceId}""").SingleOrDefaultAsync(ct);
            Need(alias is null||alias==CurrentSlugAliasDigest(e),"CURRENT_SLUG_ALIAS_CONFLICT");
            Need(!await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE workspace_id={w} AND provider IN ('tas-bank-current-source-bulk-identity-v1','tas-bank-original-occurrence-alias-v1',{SlugAliasProvider}) AND snapshot_id IN ({e.ObservedSourceId},{relative},{slugAlias},{e.SourceRef},{e.SourceId}) AND (provider<>{SlugAliasProvider} OR snapshot_id<>{e.ObservedSourceId} OR manifest_digest<>{CurrentSlugAliasDigest(e)})) AS "Value"
                """).SingleAsync(ct),"CURRENT_SLUG_ALIAS_CONFLICT");
            Need(!await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE workspace_id={w} AND provider IN ({EvidenceReceiptProvider},{FilteredEvidenceReceiptProvider},{HomogeneousEvidenceReceiptProvider}) AND split_part(snapshot_id,':',1)<>{e.TaskId.ToString("D")} AND (split_part(snapshot_id,':',4) IN ({e.ObservedSourceId},{relative},{slugAlias},{e.SourceId}) OR strpos(snapshot_id,{slugField})>0 OR strpos(snapshot_id,{hrefField})>0 OR strpos(snapshot_id,{oldField})>0 OR (provider={HomogeneousEvidenceReceiptProvider} AND split_part(snapshot_id,':',4)={s.Archived} AND split_part(snapshot_id,':',5)={archivedOrdinal}))) AS "Value"
                """).SingleAsync(ct),"CURRENT_SLUG_ALIAS_CONFLICT");
        }
    }
    private static async Task InsertCurrentSlugReceiptAsync(PlatformDbContext db,Guid w,Evidence[] items,CancellationToken ct)
    {
        var s=FindSlug(items[0])!;
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{SlugCorpusProvider},{s.Raw},{CurrentSlugCorpusDigest(s)},{DateTimeOffset.UtcNow}) ON CONFLICT DO NOTHING""",ct);
        foreach(var e in items)await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{SlugAliasProvider},{e.ObservedSourceId},{CurrentSlugAliasDigest(e)},{DateTimeOffset.UtcNow}) ON CONFLICT DO NOTHING""",ct);
    }
    private static async Task RequireCurrentSlugMembershipAsync(PlatformDbContext db,Guid w,Guid id,int rev,Evidence evidence,CancellationToken ct)
    {
        var scope=FindSlug(evidence);Need(scope is not null,"CURRENT_SLUG_REVIEWED_CORPUS");
        var p=evidence.CurrentSource!;var href=evidence.SourceRef;var observed=evidence.ObservedSourceId;var relative="/task/"+observed;var slugAlias="slug:"+observed;var oldSource=evidence.SourceId;
        // Exact current statement fingerprint, never expose private fields.
        var content=await db.Database.SqlQuery<string>($"""
            SELECT r.statement::text AS "Value" FROM platform."PracticeTaskRevisions" r
             JOIN platform."PracticeTaskAnswers" a USING(workspace_id,task_id,revision)
             WHERE r.workspace_id={w} AND r.task_id={id} AND r.revision={rev}
              AND r.source_url={scope.Route} AND r.exam={PracticeMathBlueprint.ProfileExam} AND r.subject={PracticeMathBlueprint.Subject} AND r.number={scope.Number} AND r.topic={scope.Topic} AND r.subtopic={scope.Subtopic}
              AND r.stimulus_id IS NULL AND r.stimulus_position IS NULL AND r.family_id IS NULL
              AND r.answer_kind='exact' AND r.choices IS NULL AND r.answer_spec IS NULL AND a.answer->>'kind'='exact'
              AND jsonb_typeof(a.answer->'accepted')='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END)>0
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END) v WHERE jsonb_typeof(v)<>'string')
              AND NOT EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(a.answer)='object' THEN a.answer ELSE jsonb_build_object() END) k WHERE k NOT IN ('kind','accepted','choices','spec','acceptedTables'))
              AND NULLIF(a.answer->'choices','null'::jsonb) IS NULL AND NULLIF(a.answer->'spec','null'::jsonb) IS NULL
              AND NULLIF(a.answer->'acceptedTables','null'::jsonb) IS NULL
              AND jsonb_typeof(a.solutions)='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.solutions)='array' THEN a.solutions ELSE '[]'::jsonb END)>0
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.solutions)='array' THEN a.solutions ELSE '[]'::jsonb END) s WHERE jsonb_typeof(s)<>'object'
                OR jsonb_typeof(s->'blocks') IS DISTINCT FROM 'array' OR jsonb_array_length(CASE WHEN jsonb_typeof(s->'blocks')='array' THEN s->'blocks' ELSE '[]'::jsonb END)=0
                OR NULLIF(s->'title','null'::jsonb) IS NOT NULL AND jsonb_typeof(s->'title')<>'string'
                OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(s)='object' THEN s ELSE jsonb_build_object() END) k WHERE k NOT IN ('title','blocks'))
                OR EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s->'blocks')='array' THEN s->'blocks' ELSE '[]'::jsonb END) b WHERE
                   jsonb_typeof(b)<>'object' OR coalesce(b->>'type','') NOT IN ('text','math')
                   OR NULLIF(b->'assetId','null'::jsonb) IS NOT NULL OR NULLIF(b->'alt','null'::jsonb) IS NOT NULL
                   OR (b->>'type'='text' AND jsonb_typeof(b->'text') IS DISTINCT FROM 'string')
                   OR (b->>'type'='math' AND jsonb_typeof(b->'latex') IS DISTINCT FROM 'string')
                   OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(b)='object' THEN b ELSE jsonb_build_object() END) k WHERE k NOT IN ('type','text','latex','assetId','display','alt'))))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))
              AND (SELECT count(*) FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))=1
              AND EXISTS(SELECT FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision)
                 AND (x.exam,x.subject,x.number,x.topic,x.subtopic)=(r.exam,r.subject,r.number,r.topic,r.subtopic))
              AND (NOT EXISTS(SELECT FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" s
                 ON (t.workspace_id,t.id,t.latest_revision)=(s.workspace_id,s.task_id,s.revision)
                 WHERE t.workspace_id={w} AND t.id<>{id} AND s.statement=r.statement))
              AND NOT EXISTS(SELECT FROM platform."PracticeTasks" t WHERE t.workspace_id={w} AND t.id<>{id} AND t.source_id IN ({href},{observed},{relative},{slugAlias},{oldSource}))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskRevisions" s WHERE s.workspace_id={w} AND s.task_id<>{id} AND s.source_url IN ({href},{relative},{observed},{slugAlias},{oldSource}))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE b.workspace_id={w} AND b.task_id<>{id} AND b.source_ref IN ({href},{relative},{observed},{slugAlias},{oldSource}))
            """).SingleOrDefaultAsync(ct);
        Need(content is not null,"CURRENT_SLUG_CURRENT_SCOPE");
        using var doc=JsonDocument.Parse(content);var statement=doc.RootElement;
        var fp=PracticeAliasFingerprintV1.Statement(statement);
        Need(ValidSlugBlocks(statement)&&fp.StatementExactDigest==p.StatementExactDigest&&fp.ReadingCandidateDigest==p.ReadingDigest,"CURRENT_SLUG_CURRENT_STATEMENT");
    }

    private sealed record CurrentSlugPublicRow(Guid TaskId,string Statement);
    internal static async Task RequireCurrentSlugUniqueAsync(PlatformDbContext db,Guid w,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        var selected=evidence.Where(IsCurrentSlugSource).ToArray();if(selected.Length==0)return;var sc=FindSlug(selected[0]);Need(sc is not null&&selected.All(x=>FindSlug(x)==sc),"CURRENT_SLUG_FULL_SELECTION");
        var exact=new Dictionary<string,Guid>(StringComparer.Ordinal);var reading=new Dictionary<string,Guid>(StringComparer.Ordinal);foreach(var x in selected)Need(exact.TryAdd(x.CurrentSource!.StatementExactDigest,x.TaskId)&&reading.TryAdd(x.CurrentSource!.ReadingDigest,x.TaskId),"CURRENT_SLUG_AMBIGUOUS_CURRENT");
        var rows=db.Database.SqlQuery<CurrentSlugPublicRow>($"""
            SELECT t.id AS "TaskId", CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE 'null' END AS "Statement"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
             ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE t.workspace_id={w} AND jsonb_typeof(r.statement)='array'
             AND jsonb_array_length(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END)>0
             AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END) b WHERE b->>'type' IS DISTINCT FROM 'text')
            LIMIT 25001
            """).AsAsyncEnumerable();
        var valid=new HashSet<Guid>();int n=0;long bytes=0;
        await foreach(var row in rows.WithCancellation(ct))
        {
            bytes+=Encoding.UTF8.GetByteCount(row.Statement);Need(++n<=25000&&bytes<=64L*1024*1024&&row.Statement!="null","CURRENT_SLUG_UNIQUE_SCOPE");PracticeAliasFingerprintV1.StatementResult fp;try{using var doc=JsonDocument.Parse(row.Statement);fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);}catch(FormatException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_CURRENT_SLUG_UNIQUE_SCOPE");}
            var x=exact.TryGetValue(fp.StatementExactDigest,out var exactId);var y=reading.TryGetValue(fp.ReadingCandidateDigest,out var readingId);Need((!x||exactId==row.TaskId)&&(!y||readingId==row.TaskId),"CURRENT_SLUG_AMBIGUOUS_CURRENT");if(x&&y)valid.Add(row.TaskId);
        }
        Need(valid.Count==selected.Length,"CURRENT_SLUG_CURRENT_STATEMENT");
    }
}
