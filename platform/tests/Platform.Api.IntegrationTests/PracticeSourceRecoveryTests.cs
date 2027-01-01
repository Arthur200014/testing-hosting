using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeSourceRecoveryTests
{
    static string H(char c)=>new(c,64);
    static string Hash(byte tag,byte[] a,byte[]? b=null)=>Convert.ToHexStringLower(SHA256.HashData(new[]{tag}.Concat(a).Concat(b??[]).ToArray()));
    static PracticePlacementSourceProof Reference(string? literal,string reviewed)=>new(null,null,null,null,literal,null,reviewed,null,null,null,H('a'));
    [Fact]
    public void RecoveredNumericKeysMatchAllAndOnlyPrintedValues()
    {
        var proof=Reference("0,004; −0,004","0,004");
        Assert.True(PracticeSourceRecovery.RecoveredNumericMatch(proof,"{\"accepted\":[\"0.004\",\"-0,004\"]}"));
        Assert.False(PracticeSourceRecovery.RecoveredNumericMatch(proof,"{\"accepted\":[\"0.004\"]}"));
        Assert.False(PracticeSourceRecovery.RecoveredNumericMatch(proof,"{\"accepted\":[\"0.004\",\"-0.004\",\"1\"]}"));
        Assert.False(PracticeSourceRecovery.RecoveredNumericMatch(proof with{ReviewedReferenceAnswer="1"},"{\"accepted\":[\"0.004\",\"-0.004\"]}"));
        Assert.False(PracticeSourceRecovery.RecoveredNumericMatch(Reference("1; 1","1"),"{\"accepted\":[\"1\"]}"));
        Assert.True(PracticeSourceRecovery.RecoveredNumericMatch(Reference(null,"40 000"),"{\"accepted\":[\"40000\"]}"));
        Assert.False(PracticeSourceRecovery.RecoveredNumericMatch(Reference(null,"1"),"{\"accepted\":[\"1\",\"2\"]}"));
    }
    [Fact]
    public void ExactRegistryRejectsArbitraryRecoveryPayloadAndNormalModeRejectsRecoveryMetadata()
    {
        var a=new PracticePlacementManifest(1,PracticeCurriculumPlacement.Provider,"unregistered",H('a'),H('b'),H('c'),[],[],[],[new(H('a'),"{}",H('b'))]);
        var x=new PracticePlacementArchive(H('d'),H('e'),a,[]);
        Assert.False(PracticeSourceRecovery.Approved(x));
        Assert.Throws<PracticeImportRejected>(()=>PracticeSourceRecovery.ValidateManifest(x));
        var p=Input(1,Reference(null,"1") with{RecoveryDescriptorSha256=H('a')});
        Assert.Throws<PracticeImportRejected>(()=>PracticeSourceRecovery.ValidateManifest(x with{Manifest=a with{Placements=[p],RecoverySources=null}}));
    }
    private static PracticePlacementInput Input(int number,PracticePlacementSourceProof source)=>new("source",H('a'),H('b'),"bank",1,null,1,"ЕГЭ (профильный уровень, 2027)","Математика",number,"topic","",null,new(null,"provider","source",1,null,null,null,null),[new("text","condition",null,null,null,null)],"exact",source);
    [Fact]
    public void RecoveredPartialKeyProvesOnlySpecificPrintedOrOccludedCells()
    {
        string Page(int n)=>JsonSerializer.Serialize(new{physicalPdfPage=n,hasNativeText=false,imageXref=n+10,imageRawStreamSha256=H('b'),imageDecodedSamplesSha256=H('c'),pageBoxPt=new[]{0,0,100,100},imagePdfBboxPt=new[]{0,0,100,100}});
        var pages=new[]{Page(1),Page(2)};var leafHashes=pages.Select(p=>Hash(0x40,Encoding.UTF8.GetBytes(p))).ToArray();var pageRoot=Hash(0x41,Convert.FromHexString(leafHashes[0]),Convert.FromHexString(leafHashes[1]));
        var key=JsonSerializer.Serialize(new{schema="tas-user-source-key-variant-v1",sourcePdfSha256=H('a'),variant=1,status="partially-occluded-in-provided-scan",row=new{variantNumber=1,physicalPdfPage=2,answerCells=new object[]{
            new{printedTaskNumber=1,sourcePhysicalPdfPage=2,status="absent-or-occluded-in-provided-scan",printedAnswerTranscription=(string?)null,conservativeCellCropPdfPoints=(double[]?)null},
            new{printedTaskNumber=12,sourcePhysicalPdfPage=2,status="legible-visually-transcribed",printedAnswerTranscription="36",cellLocator="v1:p2:n12",conservativeCellCropPdfPoints=new[]{10d,10,20,20}}
        }}});var keyRoot=Hash(0x44,Encoding.UTF8.GetBytes(key));
        var descriptor=new PracticeSourcePdfDescriptor(PracticeSourcePdfDescriptor.Version,H('a'),100,2,"author-collection","image-scan","title","2027","publisher",null,"ЕГЭ (профильный уровень, 2027)","Математика","scan-page-image-v1",2,H('d'),pageRoot,H('e'),"reader","independent",false,1,H('f'),keyRoot);
        PracticeUserPdfScanCrop Crop(int n)=>new(new(pages[n-1],n-1,[leafHashes[2-n]]),n,n+10,H('b'),H('c'),[10,10,20,20],1,H('d'),H('e'),[10,10]);
        var keyProof=new PracticeUserPdfLeaf(key,0,[]);
        var noKey=Reference(null,"1") with{StatementScan=Crop(1),ScanKeyVariant=keyProof,RecoveryDescriptorSha256=H('a')};
        var printed=Reference("36","36") with{StatementScan=Crop(1),ScanKeyVariant=keyProof,AnswerScan=Crop(2),PrintedKeyOrdinal="v1:p2:n12",RecoveryDescriptorSha256=H('a')};
        Assert.True(PracticeUserPdfProof.ValidPlacementSource(descriptor,Input(1,noKey),true,true));
        Assert.True(PracticeUserPdfProof.ValidPlacementSource(descriptor,Input(12,printed),true,true));
        Assert.False(PracticeUserPdfProof.ValidPlacementSource(descriptor,Input(12,noKey),true,true));
        Assert.False(PracticeUserPdfProof.ValidPlacementSource(descriptor,Input(2,noKey),true,true));
        Assert.False(PracticeUserPdfProof.ValidPlacementSource(descriptor,Input(1,noKey),true)); // ordinary source gate unchanged
        Assert.False(PracticeUserPdfProof.ValidPlacementSource(descriptor,Input(1,noKey),false,true)); // recovery requires reviewed path
        Assert.False(PracticeUserPdfProof.ValidPlacementSource(descriptor,Input(12,printed with{PrintedKeyOrdinal="wrong"}),true,true));
        Assert.False(PracticeUserPdfProof.ValidPlacementSource(descriptor with{SourceKeyIndexRootSha256=H('f')},Input(12,printed),true,true));
    }
}
