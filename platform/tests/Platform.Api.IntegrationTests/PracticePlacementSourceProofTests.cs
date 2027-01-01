using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticePlacementSourceProofTests
{
    [Fact] public void SeparatePurposeAndNumericFormattingAreStrict()
    {
        var w=Guid.NewGuid();var m=Guid.NewGuid();var now=DateTimeOffset.UtcNow;var a=new string('a',64);var d=new string('d',64);var signer=new PracticeImportPlanSigner();var token=signer.Create(w,m,a,d,now,placementReview:true);Assert.True(signer.Verify(token,w,m,a,now,out var found,placementReview:true));Assert.Equal(d,found);Assert.False(signer.Verify(token,w,m,a,now,out _));Assert.False(signer.Verify(token,w,m,a,now,out _,authorReview:true));Assert.False(signer.Verify(token,w,m,a,now,out _,sourceRegistration:true));Assert.False(signer.Verify(token,w,Guid.NewGuid(),a,now,out _,placementReview:true));
        Assert.True(PracticeCurriculumPlacement.Numeric("40 000",out var v)&&v==40000);Assert.True(PracticeCurriculumPlacement.Numeric("–0,2",out v)&&v==-.2m);Assert.False(PracticeCurriculumPlacement.Numeric("1+1",out _));Assert.False(PracticeCurriculumPlacement.Numeric("1e2",out _));Assert.False(PracticeCurriculumPlacement.Numeric("1 1",out _));
    }
    [Fact] public async Task ActualReviewedPlacementSourcePackageOptionalLocalProof()
    {
        var path=Environment.GetEnvironmentVariable("TAS_PLACEMENT_LOCAL_PACKAGE");var descriptorPaths=Environment.GetEnvironmentVariable("TAS_PLACEMENT_SOURCE_DESCRIPTORS");if(string.IsNullOrEmpty(path)||string.IsNullOrEmpty(descriptorPaths))return;
        var x=await PracticeOwnerImportEndpoints.LoadPlacementZip(await File.ReadAllBytesAsync(path),CancellationToken.None);Assert.True(PracticeCurriculumPlacement.Reviewed(x));Assert.Equal(60,x.Manifest.Placements.Length);Assert.Equal(13,x.Manifest.Variants.Length);Assert.Equal(18,x.Manifest.Assets.Length);var json=new JsonSerializerOptions(JsonSerializerDefaults.Web);var d=new Dictionary<string,PracticeSourcePdfDescriptor>();foreach(var p in descriptorPaths.Split(Path.PathSeparator,StringSplitOptions.RemoveEmptyEntries)){var raw=await File.ReadAllBytesAsync(p);var desc=JsonSerializer.Deserialize<PracticeSourcePdfDescriptor>(raw,json);Assert.NotNull(desc);Assert.True(desc.IsValid);d.Add(PracticeCurriculumPlacement.Hash(raw),desc);}
        var errors=x.Manifest.Placements.Where(p=>!PracticeUserPdfProof.ValidPlacementSource(d[p.DescriptorSha256],p,true)).Select(p=>p.SourceId).ToArray();Assert.True(errors.Length==0,string.Join("\n",errors));foreach(var p in x.Manifest.Placements){var desc=d[p.DescriptorSha256];Assert.False(PracticeUserPdfProof.ValidPlacementSource(desc with{SourceIndexRootSha256=new string('d',64)},p,true));if(p.SourceProof.NativeExample is not null)Assert.False(PracticeUserPdfProof.ValidPlacementSource(desc,p,false));}
        Assert.False(PracticeCurriculumPlacement.Reviewed(x with{ManifestSha256=new string('d',64)}));Assert.Equal(260,x.Manifest.Variants.Sum(v=>v.Pins.Length));
    }
}
