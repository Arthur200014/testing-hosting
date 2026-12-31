using System.Text.Json;
namespace TestingHosting.Platform.Practice;
// Exact independent reviewed example-level written source, separate from the
// original index's position-level anchor. No automatic scoring or generic
// assertion that an arbitrary PDF supplies a requested answer.
internal static class PracticeUserPdfWrittenReview
{
    private sealed record Approved(string SourceId,string PdfSha,string ReviewSha,string ManifestSha,string ProofSha,string Anchor,string Answer,int Points,PracticeUserPdfNativeWrittenRegion[] Regions);
    private static readonly Approved[] Registry=[
new("user-pdf:2b12d43cd00b03dfc9755140d6c78276fab8a9c0a3dff2f7483d60dc68711c8c:position:17:example:2","2b12d43cd00b03dfc9755140d6c78276fab8a9c0a3dff2f7483d60dc68711c8c","3bd0c5e77d115353ae5d098af818cc9fd8eca5ff13723e624853e73355a92673","b09f2a341145ad417a28eedc6fe02c04a1abbdd1e526b1776da5fddb2191787d","849c0399baba6479194a9b88da21f150cccd9fad98e20798eecaf870665339b1","80a3febf6d5e30113aea4089bd32eae03e6480c08fb2762fd5d9a474264a9ddf","15",2,[new(13,26,[450,50,815,525],"9e64269b7a927f53b53174f02e12925f175d7ed0918c26fc6f0d666d45850d80","170a83d57cbfdfeba254ecd71ef8dafb751ff1e0a6ec45c194c80dd3ac98dbd6","6dd9d37b3c1ca83e07e6f1497dff7c1bb19ad9d493034895647d0dc8cf1294f3",[913,1188]),new(14,27,[45,42,390,214],"8899f840c1f6bbf4c39fd14bbbd2e8b4f35ae87ce609bdac181fb2dc5edb8d3a","5eaca595d089e1af98a68eb7b6c972bc0364f9e67cad920d2edeabacee74a491","eb88a334a560ff57af2d9dedd758e3e289f643aaceda1b08c4f7e52e9932297d",[863,430])])
];
    internal static bool Valid(PracticeSourcePdfDescriptor d,PracticeImportUserPdfEvidence p,PracticeImportTask t,JsonElement leaf)
    {
        if(p.AnswerMode!="manual-reviewed-native-written"||p.NativeWrittenReview is not {} w||t.Answer.Kind!="manual"||p.SolutionAttribution!="TAS-authored"||leaf.GetProperty("answerStatus").GetString()!="long-solution-and-criteria-in-later-pages; needs example-level independent pairing"||leaf.GetProperty("shortPrintedAnswer").ValueKind!=JsonValueKind.Null)return false;
        var a=Registry.SingleOrDefault(x=>x.SourceId==t.SourceId&&x.PdfSha==d.PdfSha256);var anchor=leaf.GetProperty("solutionNumberRegionWitness");
        if(a is null||w.ProofSha256!=a.ProofSha||w.SourceAnchorGlyphSha256!=a.Anchor||anchor.GetProperty("positionStartAnchor").GetProperty("glyphSha256").GetString()!=a.Anchor||w.MaximumPoints!=a.Points||p.PrintedKeyLiteral!=a.Answer||p.ReviewedReferenceAnswer!=a.Answer||w.Regions is null||w.Regions.Length!=a.Regions.Length)return false;
        var first=anchor.GetProperty("firstPrintedPage").GetInt32();var last=anchor.GetProperty("nextPositionBeginsPrintedPage").GetInt32();
        return w.Regions.Zip(a.Regions).All(x=>x.First.PhysicalPdfPage==x.Second.PhysicalPdfPage&&x.First.PhysicalPdfPage>=1&&x.First.PhysicalPdfPage<=d.PhysicalPages&&x.First.PrintedPage==x.Second.PrintedPage&&x.First.PrintedPage>=first&&x.First.PrintedPage<=last&&x.First.BboxPt.SequenceEqual(x.Second.BboxPt)&&x.First.SourceRawTextSha256==x.Second.SourceRawTextSha256&&x.First.SourceRenderedSamplesSha256==x.Second.SourceRenderedSamplesSha256&&x.First.SourceRenderedPngSha256==x.Second.SourceRenderedPngSha256&&x.First.PixelDimensions.SequenceEqual(x.Second.PixelDimensions));
    }
    internal static bool ValidReview(PracticeImportManifest m)=>m.Tasks.Where(t=>t.UserPdfEvidence?.NativeWrittenReview is not null).All(t=>Registry.Any(a=>a.SourceId==t.SourceId&&m.UserPdfSource?.IndependentReviewSha256==a.ReviewSha));
    internal static bool ValidManifest(PracticeImportManifest m,string manifest)=>m.Tasks.Where(t=>t.UserPdfEvidence?.NativeWrittenReview is not null).All(t=>Registry.Any(a=>a.SourceId==t.SourceId&&m.UserPdfSource?.IndependentReviewSha256==a.ReviewSha&&a.ManifestSha==manifest));
}
