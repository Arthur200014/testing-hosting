using System.Security.Cryptography;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Homework;
using Xunit;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeSourcePdfTests
{
    private static PracticeSourcePdfDescriptor Fixture()=>new(PracticeSourcePdfDescriptor.Version,new string('a',64),13_517_869,72,"author-collection","image-scan","Сборник Ященко 2027, фрагмент","2027","Экзамен","И.В. Ященко",PracticeMathBlueprint.Profile2027Exam,PracticeMathBlueprint.Subject,"scan-page-image-v1",72,new string('b',64),new string('c',64),new string('d',64),"fixture-author","fixture-review",false,50,new string('e',64),new string('f',64));
    [Fact] public void PrivateOriginalDescriptorAndSeparatePurposeAreStrict()
    {
        var d=Fixture();Assert.True(d.IsValid);Assert.Equal("user-pdf-sha256:"+d.PdfSha256,d.BankId);Assert.False((d with{OfficialFipiPerCardIdentityVerified=true}).IsValid);Assert.False((d with{PdfBytes=PracticeSourcePdfRef.MaxBytes+1L}).IsValid);Assert.False((d with{Exam=PracticeMathBlueprint.ProfileExam}).IsValid);Assert.False((d with{SourceIndexEntryCount=71}).IsValid);Assert.False((d with{IndependentReviewer=d.Reviewer}).IsValid);Assert.False((d with{SourceIndexRootSha256=d.PdfSha256}).IsValid);
        var w=Guid.NewGuid();var member=Guid.NewGuid();var s=new PracticeImportPlanSigner();var now=DateTimeOffset.UtcNow;var src=s.Create(w,member,d.PdfSha256,d.SourceIndexSha256,now,sourceRegistration:true);Assert.True(s.Verify(src,w,member,d.PdfSha256,now,out var found,sourceRegistration:true));Assert.Equal(d.SourceIndexSha256,found);Assert.False(s.Verify(src,w,member,d.PdfSha256,now,out _));Assert.False(s.Verify(src,w,member,d.PdfSha256,now,out _,authorReview:true));Assert.False(s.Verify(src,w,Guid.NewGuid(),d.PdfSha256,now,out _,sourceRegistration:true));Assert.False(s.Verify(src,w,member,new string('e',64),now,out _,sourceRegistration:true));
        var r=new PracticeSourcePdfRef(w,d.PdfSha256,d.PdfBytes);Assert.True(r.IsValid);Assert.StartsWith($"primary/v1/{w:N}/practice/source-pdf/",r.ObjectKey);Assert.False((r with{Sha256="../../file"}).IsValid);Assert.False((r with{WorkspaceId=Guid.Empty}).IsValid);
    }
    [Fact] public async Task OriginalStreamingLimitIsSeparateFromOrdinaryFiveMiBVerifier()
    {
        // Bounded inert fixture bytes; the verifier never executes PDF syntax.
        var bytes=new byte[6*1024*1024];"%PDF-1.6"u8.CopyTo(bytes);"%%EOF\n"u8.CopyTo(bytes.AsSpan(bytes.Length-6));var sha=Convert.ToHexStringLower(SHA256.HashData(bytes));using var s=new MemoryStream(bytes);
        Assert.True(await PracticeOwnerImportEndpoints.SourcePdfMagic(s,CancellationToken.None));s.Position=0;Assert.Equal(TeacherFileCopyVerification.InvalidSourceMetadata,await TeacherFileCopyVerifier.VerifyBytesAsync(bytes.Length,sha,s,null,CancellationToken.None));s.Position=0;Assert.Equal(TeacherFileCopyVerification.Verified,await TeacherFileCopyVerifier.VerifySourcePdfBytesAsync(bytes.Length,sha,s,CancellationToken.None));s.Position=0;Assert.Equal(TeacherFileCopyVerification.Sha256Mismatch,await TeacherFileCopyVerifier.VerifySourcePdfBytesAsync(bytes.Length,new string('a',64),s,CancellationToken.None));s.Position=0;Assert.Equal(TeacherFileCopyVerification.SizeMismatch,await TeacherFileCopyVerifier.VerifySourcePdfBytesAsync(bytes.Length-1,sha,s,CancellationToken.None));Assert.False(await PracticeOwnerImportEndpoints.SourcePdfMagic(new MemoryStream("not a PDF%%EOF"u8.ToArray()),CancellationToken.None));
    }
    [Fact] public void New2027TrackDoesNotMixWithOldNumberedBlueprints()
    {
        var a=new StructuredHomeworkSelectionPin(Guid.NewGuid(),1,PracticeMathBlueprint.Profile2027Exam,PracticeMathBlueprint.Subject,"user-provided-pdf",20,null,null);var b=a with{Id=Guid.NewGuid(),Number=6};StructuredHomeworkSelection.Validate([a,b]);Assert.Throws<ArgumentException>(()=>StructuredHomeworkSelection.Validate([a,b with{Exam=PracticeMathBlueprint.ProfileExam}]));Assert.Throws<ArgumentException>(()=>StructuredHomeworkSelection.Validate([a,b with{Exam=PracticeMathBlueprint.ProfileCollectionExam}]));
        Assert.Equal(PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.CanonicalExam(PracticeMathBlueprint.ProfileCollectionExam,PracticeMathBlueprint.Subject));Assert.Equal(PracticeMathBlueprint.Profile2027Exam,PracticeMathBlueprint.CanonicalExam(PracticeMathBlueprint.Profile2027Exam,PracticeMathBlueprint.Subject));
    }
    [Fact] public async Task ActualOriginalOptionalLocalProof()
    {
        var path=Environment.GetEnvironmentVariable("TAS_SOURCE_PDF_LOCAL");var expected=Environment.GetEnvironmentVariable("TAS_SOURCE_PDF_SHA");if(string.IsNullOrEmpty(path)||string.IsNullOrEmpty(expected))return;
        await using var f=File.OpenRead(path);Assert.True(await PracticeOwnerImportEndpoints.SourcePdfMagic(f,CancellationToken.None));f.Position=0;Assert.Equal(TeacherFileCopyVerification.Verified,await TeacherFileCopyVerifier.VerifySourcePdfBytesAsync(f.Length,expected,f,CancellationToken.None));
    }

}
