using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Compiled independent public-only reviewed archive descriptors. The source
    // PDF and hydrated card cardinalities really differ; retain all rows, pin
    // both counts, and admit only the exact independently reviewed selections.
    // The server does not reproject PDF glyph geometry or review private content.
    private const string AttributionProfileMathEge="exact-reviewed-profile-mathege-native-v1";
    private const string ProfileNativeSchema="tas-mathege-reviewed-profile-public-corpus-v1";
    private const string ProfileEvidenceSha="84012c0bdf8f9dad4ca965ce43babede7f1bff9038ef2b3d7b57f555fc14e31f";
    internal sealed record ProfileNativeSelectionProof(string ReadingCandidateDigest);
    private sealed record ProfileNativeScope(string Pdf,string Raw,string Witness,string Review,string Route,string Topic,string Subtopic,int Number,
        string Start,string End,int PdfCount,int RawCount,int Selected,int LiteralCount,int RawBytes,int WitnessBytes);
    private static readonly ProfileNativeScope[] ProfileNativeScopes=[
        new("d84729fca69f4beef7acc5937fec0a2a76c2fdcde76bbbf197328aed4e8fc676","6a994bdc0ad81f15ce3e77b30a77bfd2bf21641d09a19ca420207cd311f333bf","f2955338c93d0aae17c8c708c64ed168b10236f350e4f20277c2acaa907368a7","54e8a8e652105e7e925f11fb95d528d5ee1eb704a0c4035e22af84e0978a3624","https://bank-zadach.ru/tasks/6e18b7b9-7298-4416-a905-6a414f1b238f","Вычисления и преобразования","Степени и корни",7,"2026-12-29T01:05:57.064Z","2026-12-29T01:06:02.589Z",104,107,3,65,131827,55296),
        new("1fcc43f6f0bf38868191689df9f4756223ca2b0f93162a6effea827167c47999","a4e682ee458d868fff1c3dab6adccc084bd2395a50926757def536d2cbcf9b44","db4f0225636b29e3cf11a9cda7dc4fba8382c13ca14be17561234ea395e518f0","d98b3f1d30cc9f7bf30068d4f01f0644905cc7e75f8bfcf689f6117e61dfa673","https://bank-zadach.ru/tasks/4193db0b-64a5-4291-90c2-395661c3b8d7","Вычисления и преобразования","Логарифмы",7,"2026-12-29T01:26:06.523Z","2026-12-29T01:26:08.007Z",45,47,1,21,59156,18937),
        new("eac387d05e9dd425ac0f19cbc4ced9aa6d520d65f44c54fb7aa6c60ed5bf1140","2f656c08d3d3514743502514f026eab47db6a85e17822e9abbb1a33b64978ac8","ee7de2eaca6f2098b059781d365c82a6021e1647774a83e3fc6c6d81a3226345","bb6198b98a1f33777b0e86482fffaf3a382c50affaaac537f047d785e88697b6","https://bank-zadach.ru/tasks/c77fad85-bc01-4366-85c3-ebc7aac389c9","Текстовые задачи","Движение по прямой",10,"2026-12-29T01:55:21.347Z","2026-12-29T01:55:29.540Z",42,43,16,16,77013,123276)];
    internal sealed record ProfileNativeSelected(Guid TaskId,string HistoricalSourceId,int HistoricalOrdinal,string SourceUuid,string SourceUrl,int SourceObservedOrdinal,
        string SourceRawLineSha256,string RawBankBadge,JsonElement SourceNativeBlocks,string StatementExactDigest,int CurrentRevision,string CurrentContentDigest,string SourcePublicReviewProofSha256);
    private sealed record ProfileNativeCard(string Id,string Href,int Ordinal,string RawSha,string Badge,string Condition,bool Excluded,string? Rendered);
    private sealed record ProfileNativeVerifiedCorpus(Dictionary<Guid,ProfileNativeSelected> Selected);
    private static readonly Dictionary<string,string> ProfileMathPdfKeys=new(StringComparer.Ordinal)
    {
        [@"64^{\log_8\sqrt3}"]="найдитезначениевыражения64log8√3",
        [@"\sqrt{65^2-56^2}"]="найдитезначениевыражения√652-562",
        [@"\sqrt[3]{49}\cdot\sqrt[6]{49}"]="найдитезначениевыражения3√49*6√49",
        [@"5^{3\sqrt7-1}\cdot5^{1-\sqrt7}:5^{2\sqrt7-1}"]="найдитезначениевыражения53√7-1*51-√7:52√7-1"
    };
    private static int[] ProfileSelectedOrdinals(ProfileNativeScope scope)=>scope.Number==10?Enumerable.Range(25,16).ToArray():scope.Subtopic=="Логарифмы"?[34]:[35,94,95];
    private static ProfileNativeScope? FindProfileNativeScope(string pdf)=>ProfileNativeScopes.SingleOrDefault(x=>x.Pdf==pdf);
    private static bool IsProfileNative(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionProfileMathEge;
    private static bool IsProfileNativeSlug(Evidence e)=>IsProfileNative(e)&&e.Attribution!.Number==10;
    private static bool ProfileNativeIdentity(Evidence e,Entry row)=>e.BankId==PracticeMathEgeRegistration.BankId&&e.RawLabel==PracticeMathEgeRegistration.Label&&
        (IsProfileNativeSlug(e)?DirectV3SlugIdentity(e,row):DirectPdfIdentity(e,row));
    internal static bool ProfileNativeScopeIsReviewed(PdfAttributionProof p,Evidence e)
    {
        var scope=FindProfileNativeScope(p.SourcePdfSha256);
        return scope is not null&&p.CorpusMode==AttributionProfileMathEge&&p.ProfileNativeSelection is {} m&&ValidHash(m.ReadingCandidateDigest)&&
            p.HistoricalPdfSha256==scope.Pdf&&p.HistoricalOrdinal==p.SourcePdfOrdinal&&p.SourceCount==scope.PdfCount&&ProfileSelectedOrdinals(scope).Contains(p.HistoricalOrdinal)&&
            PracticeMathEgeRegistration.ReviewedScope(p.Exam,p.Subject)&&p.Number==scope.Number&&p.Topic==scope.Topic&&p.Subtopic==scope.Subtopic&&
            p.ThematicUrl==scope.Route&&p.CapturedUtc==scope.Start&&p.WitnessSha256==scope.Witness&&e.CaptureSha256==scope.Raw&&
            p.ObservationFile is null&&p.ObservationSha256 is null&&p.CompatibleCorpusMode is null&&p.StatementStructureDigest is null&&
            p.NativeSelection is null&&p.PreservedSolutionAssets is null&&p.MixedInlineSelection is null&&p.NumberedTextSelection is null&&p.FormulaProseSelection is null&&
            e.RawLabel==PracticeMathEgeRegistration.Label&&e.BankId==PracticeMathEgeRegistration.BankId;
    }
    internal static void RequireProfileNativeBatch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsProfileNative).ToArray();if(selected.Length==0)return;
        var scope=FindProfileNativeScope(selected[0].Attribution!.SourcePdfSha256);
        Need(scope is not null&&all.Length==entries&&selected.Length==entries&&entries==scope.Selected&&
            selected.All(x=>x.Attribution!.SourcePdfSha256==scope.Pdf&&ProfileNativeScopeIsReviewed(x.Attribution!,x))&&
            selected.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(ProfileSelectedOrdinals(scope)),"ATTRIBUTION_PROFILE_NATIVE_FULL_SELECTION");
    }
    private static string? ProfileText(JsonElement r,string name)=>r.ValueKind==JsonValueKind.Object&&r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
    private static int ProfileInt(JsonElement r,string name)=>r.ValueKind==JsonValueKind.Object&&r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out var n)?n:-1;
    private static bool ProfileNull(JsonElement r,string name)=>r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Null;
    private static bool ProfileFalse(JsonElement r,string name)=>r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.False;
    private static bool ProfileBlockText(JsonElement r)=>ExactHomogeneousFields(r,["type","text"])&&ProfileText(r,"type")=="text"&&ValidText(ProfileText(r,"text"),8192);
    internal static bool ValidProfileNativeBlocks(JsonElement blocks)
    {
        if(blocks.ValueKind!=JsonValueKind.Array||!UniqueKeys(blocks))return false;
        if(blocks.GetArrayLength()==1)return ProfileBlockText(blocks[0])&&RenderProfileMotion(ProfileText(blocks[0],"text"))==ProfileText(blocks[0],"text");
        return blocks.GetArrayLength()==2&&ProfileBlockText(blocks[0])&&ProfileText(blocks[0],"text")=="Найдите значение выражения."&&
            ExactHomogeneousFields(blocks[1],["type","latex","display"])&&ProfileText(blocks[1],"type")=="math"&&
            ProfileText(blocks[1],"latex") is {} latex&&ProfileMathPdfKeys.ContainsKey(latex)&&blocks[1].GetProperty("display").ValueKind==JsonValueKind.True;
    }
    // Only observed, boundary-safe literal wrappers. No algebra, unit changes
    // or generic punctuation/whitespace repair.
    internal static string? RenderProfileMotion(string? raw)
    {
        if(!ValidText(raw,8192)||raw!.Contains("$$",StringComparison.Ordinal))return null;
        var rendered=Regex.Replace(raw!,@"(?<![\p{L}\p{N}\p{M}_])\$([ABC][,.]?|[0-9]+(?:\{,\}[0-9]+)?)\$(?![\p{L}\p{N}\p{M}_])",m=>m.Groups[1].Value.Replace("{,}",",",StringComparison.Ordinal));
        return rendered.Contains('$')||rendered.Contains('\\')||!rendered.IsNormalized(NormalizationForm.FormC)||AttributionText(rendered,false)!=rendered?null:rendered;
    }
    internal static string ProfileMotionPdfText(string original)
    {
        // Only the independently reviewed actual PDF line-layout variants.
        // This is applied against the pinned full public corpus, not user text.
        var text=AttributionText(original,false);
        text=Regex.Replace(text,@"(?<![\p{L}\p{N}])B ,","B,");
        text=Regex.Replace(text,@"(?<![0-9])240 -километровый","240-километровый");
        return Regex.Replace(text,@"(?<![0-9])([145]) , 5(?![0-9])","$1,5");
    }
    private static VerifiedAttributionCorpus ValidateProfileNativeCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] witnessBytes,CancellationToken ct)
    {
        Need(ProfileNativeScopeIsReviewed(p,e),"ATTRIBUTION_PROFILE_NATIVE_REVIEWED");var scope=FindProfileNativeScope(p.SourcePdfSha256)!;
        Need(raw.Length==scope.RawBytes&&Hash(raw)==scope.Raw&&witnessBytes.Length==scope.WitnessBytes&&Hash(witnessBytes)==scope.Witness,"ATTRIBUTION_PROFILE_NATIVE_REVIEWED");
        using var wd=JsonDocument.Parse(witnessBytes);var w=wd.RootElement;bool motion=scope.Number==10;
        Need(UniqueKeys(w)&&ExactHomogeneousFields(w,["schema","sourcePdfSha256","sourceRawSha256","sourcePdfCount","sourceRawCount","sourceReviewArtifactSha256","sourceEvidenceSha256","thematicUrl","observationStartUtc","observedUtc","pdfRows","selected","selectedCount","unselectedPdfOrdinals","privateContentReviewed","applyReady"])&&
            ProfileText(w,"schema")==ProfileNativeSchema&&ProfileText(w,"sourcePdfSha256")==scope.Pdf&&ProfileText(w,"sourceRawSha256")==scope.Raw&&
            ProfileInt(w,"sourcePdfCount")==scope.PdfCount&&ProfileInt(w,"sourceRawCount")==scope.RawCount&&ProfileText(w,"sourceReviewArtifactSha256")==scope.Review&&
            ProfileText(w,"sourceEvidenceSha256")==ProfileEvidenceSha&&ProfileText(w,"thematicUrl")==scope.Route&&ProfileText(w,"observationStartUtc")==scope.Start&&ProfileText(w,"observedUtc")==scope.End&&
            ProfileInt(w,"selectedCount")==scope.Selected&&ProfileFalse(w,"privateContentReviewed")&&ProfileFalse(w,"applyReady"),"ATTRIBUTION_PROFILE_NATIVE_WITNESS");
        var pdfRows=w.GetProperty("pdfRows");var selectedRows=w.GetProperty("selected");var heldRows=w.GetProperty("unselectedPdfOrdinals");
        Need(pdfRows.ValueKind==JsonValueKind.Array&&pdfRows.GetArrayLength()==scope.PdfCount&&selectedRows.ValueKind==JsonValueKind.Array&&selectedRows.GetArrayLength()==scope.Selected&&
            heldRows.ValueKind==JsonValueKind.Array&&heldRows.GetArrayLength()==scope.PdfCount-scope.Selected,"ATTRIBUTION_PROFILE_NATIVE_WITNESS");
        string[] fields=["taskId","historicalSourceId","historicalOrdinal","sourceUuid","sourceUrl","sourceObservedOrdinal","sourceRawLineSha256","rawBankBadge","sourceNativeBlocks","statementExactDigest","currentRevision","currentContentDigest","sourcePublicReviewProofSha256"];
        Need(selectedRows.EnumerateArray().All(x=>ExactHomogeneousFields(x,fields)),"ATTRIBUTION_PROFILE_NATIVE_WITNESS");
        var selected=JsonSerializer.Deserialize<ProfileNativeSelected[]>(selectedRows,Json);
        Need(selected is not null&&selected.Length==scope.Selected&&selected.All(x=>x is not null&&x.HistoricalOrdinal>=1&&x.HistoricalOrdinal<=scope.PdfCount&&x.TaskId!=Guid.Empty&&
            x.HistoricalSourceId=="pdf:"+scope.Pdf+":"+x.HistoricalOrdinal.ToString(CultureInfo.InvariantCulture)&&x.RawBankBadge==PracticeMathEgeRegistration.Label&&
            ValidHash(x.SourceRawLineSha256)&&ValidHash(x.StatementExactDigest)&&x.CurrentRevision>0&&ValidHash(x.CurrentContentDigest)&&ValidHash(x.SourcePublicReviewProofSha256)&&ValidProfileNativeBlocks(x.SourceNativeBlocks)&&
            x.SourceNativeBlocks.GetArrayLength()==(motion?1:2))&&selected.Select(x=>x.TaskId).Distinct().Count()==scope.Selected&&selected.Select(x=>x.HistoricalOrdinal).Order().SequenceEqual(ProfileSelectedOrdinals(scope))&&selected.Select(x=>x.SourceUuid).Distinct(StringComparer.Ordinal).Count()==scope.Selected&&
            selected.Select(x=>x.StatementExactDigest).Distinct(StringComparer.Ordinal).Count()==scope.Selected,"ATTRIBUTION_PROFILE_NATIVE_SELECTION");
        var ordinals=selected.Select(x=>x.HistoricalOrdinal).ToHashSet();
        Need(heldRows.EnumerateArray().All(x=>x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out _))&&heldRows.EnumerateArray().Select(x=>x.GetInt32()).SequenceEqual(Enumerable.Range(1,scope.PdfCount).Where(x=>!ordinals.Contains(x))),"ATTRIBUTION_PROFILE_NATIVE_HOLDS");
        var pdfKeys=new Dictionary<int,string>();int n=0;
        foreach(var r in pdfRows.EnumerateArray())
        {
            ct.ThrowIfCancellationRequested();n++;bool chosen=ordinals.Contains(n);
            string[] rowFields=motion?(chosen?["ordinal","page","conditionText","conditionSpans"]:["ordinal","page","conditionText"]):
                (chosen?["ordinal","page","condition","conditionKey","conditionGlyphs","conditionHorizontalRules"]:["ordinal","page","condition","conditionKey"]);
            Need(ExactHomogeneousFields(r,rowFields)&&ProfileInt(r,"ordinal")==n&&ProfileInt(r,"page")>0,"ATTRIBUTION_PROFILE_NATIVE_WITNESS");
            var key=ProfileText(r,motion?"conditionText":"conditionKey");Need(key is {Length:>0 and <=20000},"ATTRIBUTION_PROFILE_NATIVE_WITNESS");
            if(chosen)
            {
                var geometry=r.GetProperty(motion?"conditionSpans":"conditionGlyphs");
                Need(geometry.ValueKind==JsonValueKind.Array&&geometry.GetArrayLength()>0&&
                    (motion||r.GetProperty("conditionHorizontalRules").ValueKind==JsonValueKind.Array),"ATTRIBUTION_PROFILE_NATIVE_GEOMETRY");
            }
            pdfKeys.Add(n,motion?ProfileMotionPdfText(key):key);
        }
        var pdfCounts=pdfKeys.Values.GroupBy(x=>x,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);
        string rawText;try{rawText=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_PROFILE_NATIVE_CAPTURE");}
        var lines=rawText.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];
        Need(lines.Length==scope.RawCount&&lines.All(x=>x.Length is >0 and <=65536)&&!rawText.Contains('\r')&&!rawText.StartsWith('\ufeff'),"ATTRIBUTION_PROFILE_NATIVE_CAPTURE");
        string[] baseKeys=["track","exam","subject","number","topic","subtopic","sourceUrl","sourceUuid","thematicUrl","observedOrdinal","rawBankBadge","rawBankBadgeStatus","sourceConditionLatex","sourceFigureAlt","figureBytesVerified","selectedBank","expectedPdfSha256","reexportPdfSha256","observedUtc","observationStartUtc","evidenceStatus","holdDueToExcludedScope"];
        string[] rawFields=motion?[..baseKeys,"rawBankBadgeTokens"]:scope.Subtopic=="Логарифмы"?[..baseKeys,"observedSourceHeading"]:baseKeys;
        var cards=new Dictionary<string,ProfileNativeCard>(StringComparer.Ordinal);var hrefs=new HashSet<string>(StringComparer.Ordinal);var sourceCounts=new Dictionary<string,int>(StringComparer.Ordinal);int literal=0,excluded=0;int ordinal=0;
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var r=cd.RootElement;
            Need(UniqueKeys(r)&&ExactHomogeneousFields(r,rawFields),"ATTRIBUTION_PROFILE_NATIVE_CAPTURE");
            var uid=ProfileText(r,"sourceUuid");var href=ProfileText(r,"sourceUrl");var badge=ProfileText(r,"rawBankBadge");var condition=ProfileText(r,"sourceConditionLatex");var hold=r.GetProperty("holdDueToExcludedScope");
            Need(Guid.TryParseExact(uid,"D",out var id)&&id!=Guid.Empty&&uid==id.ToString("D")&&href is not null&&(motion?OgeNativeSlug(href):href=="https://bank-zadach.ru/task/"+uid)&&hrefs.Add(href)&&
                badge is {Length:>0 and <=256}&&condition is {Length:>0 and <=20000}&&hold.ValueKind is JsonValueKind.True or JsonValueKind.False&&
                ProfileText(r,"track")=="ege_math_profile"&&ProfileText(r,"exam")==p.Exam&&ProfileText(r,"subject")==p.Subject&&ProfileInt(r,"number")==scope.Number&&
                ProfileText(r,"topic")==scope.Topic&&ProfileText(r,"subtopic")==scope.Subtopic&&ProfileText(r,"thematicUrl")==scope.Route&&ProfileInt(r,"observedOrdinal")==ordinal&&
                ProfileText(r,"expectedPdfSha256")==scope.Pdf&&ProfileText(r,"reexportPdfSha256")==scope.Pdf&&ProfileText(r,"observedUtc")==scope.End&&ProfileText(r,"observationStartUtc")==scope.Start&&
                ProfileNull(r,"sourceFigureAlt")&&ProfileNull(r,"figureBytesVerified")&&ProfileNull(r,"selectedBank")&&
                ProfileText(r,"rawBankBadgeStatus")==(motion?"observed from distinct sibling spans in same fully hydrated card; pipe is capture delimiter":"observed from fully hydrated card")&&
                ProfileText(r,"evidenceStatus")==(motion?"exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; actual href preserved; never ordinal":"exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; never ordinal"),"ATTRIBUTION_PROFILE_NATIVE_CAPTURE");
            bool isExcluded=hold.ValueKind==JsonValueKind.True;Need(isExcluded==(badge=="МЦКО"),"ATTRIBUTION_PROFILE_NATIVE_EXCLUSION");if(isExcluded)excluded++;
            if(motion)
            {
                var tokens=r.GetProperty("rawBankBadgeTokens");
                Need(tokens.ValueKind==JsonValueKind.Array&&tokens.GetArrayLength()>0&&tokens.EnumerateArray().All(x=>x.ValueKind==JsonValueKind.String)&&string.Join("|",tokens.EnumerateArray().Select(x=>x.GetString()))==badge,"ATTRIBUTION_PROFILE_NATIVE_BADGES");
                if(badge==PracticeMathEgeRegistration.Label)Need(tokens.GetArrayLength()==1,"ATTRIBUTION_PROFILE_NATIVE_BADGES");
            }
            else if(scope.Subtopic=="Логарифмы")Need(ProfileText(r,"observedSourceHeading")==scope.Subtopic,"ATTRIBUTION_PROFILE_NATIVE_CAPTURE");
            if(badge==PracticeMathEgeRegistration.Label)literal++;
            var rendered=motion?RenderProfileMotion(condition):condition;
            if(rendered is not null)sourceCounts[rendered]=sourceCounts.GetValueOrDefault(rendered)+1;
            Need(cards.TryAdd(uid!,new(uid!,href!,ordinal,Hash(Encoding.UTF8.GetBytes(line)),badge!,condition!,isExcluded,rendered)),"ATTRIBUTION_PROFILE_NATIVE_DUPLICATE");
        }
        Need(cards.Count==scope.RawCount&&literal==scope.LiteralCount&&excluded==1,"ATTRIBUTION_PROFILE_NATIVE_CAPTURE");
        foreach(var s in selected)
        {
            Need(cards.TryGetValue(s.SourceUuid,out var card)&&!card.Excluded&&card.Badge==PracticeMathEgeRegistration.Label&&card.Href==s.SourceUrl&&
                card.Ordinal==s.SourceObservedOrdinal&&card.RawSha==s.SourceRawLineSha256&&card.Rendered is not null&&sourceCounts.GetValueOrDefault(card.Rendered)==1,"ATTRIBUTION_PROFILE_NATIVE_SELECTED");
            string? expectedKey;
            if(motion)expectedKey=ProfileText(s.SourceNativeBlocks[0],"text");
            else
            {
                var latex=ProfileText(s.SourceNativeBlocks[1],"latex")!;
                Need(card.Condition=="Найдите значение выражения $"+latex+"$.","ATTRIBUTION_PROFILE_NATIVE_MATH");
                expectedKey=ProfileMathPdfKeys.GetValueOrDefault(latex);
            }
            Need(expectedKey is not null&&pdfKeys[s.HistoricalOrdinal]==expectedKey&&pdfCounts.GetValueOrDefault(expectedKey)==1&&
                (!motion||card.Rendered==expectedKey)&&PracticeAliasFingerprintV1.Statement(s.SourceNativeBlocks).StatementExactDigest==s.StatementExactDigest,"ATTRIBUTION_PROFILE_NATIVE_STATEMENT");
        }
        return new(new AttributionWitness(ProfileNativeSchema,scope.Pdf,scope.PdfCount,[]),new Dictionary<string,int>(StringComparer.Ordinal),new Dictionary<string,(string Text,string Badge,string Url)>(StringComparer.Ordinal),ProfileNative:new(selected.ToDictionary(x=>x.TaskId)));
    }
    internal static bool ProfileNativeSelectionMatches(Entry row,Evidence e,ProfileNativeSelected s)
        =>e.Attribution is {} p&&p.ProfileNativeSelection is {} m&&row.TaskId==s.TaskId&&row.SourceId==s.HistoricalSourceId&&row.ExpectedRevision==s.CurrentRevision&&row.ExpectedDigest==s.CurrentContentDigest&&
            p.HistoricalOrdinal==s.HistoricalOrdinal&&e.ObservedSourceId==s.SourceUuid&&e.SourceRef==s.SourceUrl&&e.RawLabel==s.RawBankBadge&&
            p.StatementExactDigest==s.StatementExactDigest&&m.ReadingCandidateDigest==PracticeAliasFingerprintV1.Statement(s.SourceNativeBlocks).ReadingCandidateDigest;
    private static void ValidateProfileNativeSelected(Entry row,Evidence e,ProfileNativeVerifiedCorpus corpus)
        =>Need(corpus.Selected.TryGetValue(row.TaskId,out var s)&&ProfileNativeSelectionMatches(row,e,s),"ATTRIBUTION_PROFILE_NATIVE_SELECTED");
}
