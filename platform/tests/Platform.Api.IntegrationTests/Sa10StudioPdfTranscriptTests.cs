using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Studio;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa10StudioPdfTranscriptTests
{
    internal const string SubmittedText="Преподаватель проверил и подтвердил этот фрагмент вручную.";
    internal static object Step(Guid id,string sha,string text=SubmittedText,string? textSha=null,int pages=2,string stepId="intro",int revision=1)=>new
    {
        id=stepId,minutes=1,kind=StudioLessonDefinition.PdfTranscriptKind,materialId=id,revision,fileSha256=sha,text,
        transcriptSha256=textSha??StudioLessonDefinition.Hash(text),declaredPages=pages
    };
    internal static byte[] Plan(params object[] steps)=>JsonSerializer.SerializeToUtf8Bytes(new{schemaVersion=1,title="Учебный PDF",minutes=steps.Length,steps});
    // Minimal ordinary one-page PDF with an actual text stream, xref and trailer.
    // Its visible text intentionally differs from the teacher's assertion;
    // server must never claim that the two were compared or equal.
    internal static byte[] OriginalPdf()
    {
        var stream="BT /F1 12 Tf 30 100 Td (PDF ORIGINAL FIXTURE) Tj ET\n";
        var objects=new[]{"<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",$"<< /Length {Encoding.ASCII.GetByteCount(stream)} >>\nstream\n{stream}endstream"};
        using var buffer=new MemoryStream();var offsets=new List<long>();void Write(string value)=>buffer.Write(Encoding.ASCII.GetBytes(value));
        Write("%PDF-1.4\n");for(var i=0;i<objects.Length;i++){offsets.Add(buffer.Position);Write($"{i+1} 0 obj\n{objects[i]}\nendobj\n");}
        var xref=buffer.Position;Write($"xref\n0 {objects.Length+1}\n0000000000 65535 f \n");foreach(var offset in offsets)Write($"{offset:0000000000} 00000 n \n");
        Write($"trailer\n<< /Size {objects.Length+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n");return buffer.ToArray();
    }

    [Fact]
    public void Strict_plan_checks_teacher_text_hash_pages_length_and_distinct_pdf_limit()
    {
        var id=Guid.NewGuid();var sha=new string('a',64);
        Assert.True(StudioLessonDefinition.TryRead(Plan(Step(id,sha)),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(Step(id,sha,textSha:new string('b',64))),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(Step(id,sha,pages:0)),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(Step(id,sha,pages:9)),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(Step(id,sha,text:new string('x',8001))),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(Step(id,sha,text:"<script>")),out _,out _));
        var fakeApproval=new {id="intro",minutes=1,kind=StudioLessonDefinition.PdfTranscriptKind,materialId=id,revision=1,fileSha256=sha,
            text=SubmittedText,transcriptSha256=StudioLessonDefinition.Hash(SubmittedText),declaredPages=2,reviewStatus="verified-automatic"};
        Assert.False(StudioLessonDefinition.TryRead(Plan(fakeApproval),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(Step(id,sha,stepId:"a"),Step(Guid.NewGuid(),sha,stepId:"b"),Step(Guid.NewGuid(),sha,stepId:"c")),out _,out _));
        Assert.True(StudioLessonDefinition.TryRead(Plan(Step(id,sha,stepId:"a"),Step(id,sha,stepId:"b"),Step(id,sha,stepId:"c")),out _,out _));
    }

    [Fact]
    public async Task Compile_locks_exact_submitted_text_and_unverified_status_without_student_metadata()
    {
        var id=Guid.NewGuid();var sha=new string('a',64);var textSha=StudioLessonDefinition.Hash(SubmittedText);
        Assert.True(StudioLessonDefinition.TryRead(Plan(Step(id,sha)),out var plan,out _));
        var pin=new StudioCompositionPin("intro",StudioLessonDefinition.PdfTranscriptKind,id,1,sha,ContentType:"application/pdf",
            TranscriptSha256:textSha,DeclaredPages:2,ReviewStatus:StudioLessonDefinition.PdfTranscriptStatus);
        var fragment=new StudioCompositionFragment(StudioLessonDefinition.Theory(SubmittedText),pin);
        var compiled=(await StudioLessonDefinition.CompileAsync(plan!,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment),default)).Result!;
        Assert.Equal(pin,Assert.Single(compiled.SourcePins));
        var altered=await StudioLessonDefinition.CompileAsync(plan!,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment with {Document=StudioLessonDefinition.Theory("Guessed PDF contents")}),default);
        Assert.Equal("invalid_fragment",altered.Issue);
        var fakeVerified=await StudioLessonDefinition.CompileAsync(plan!,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment with {Pin=pin with {ReviewStatus="verified"}}),default);
        Assert.Equal("source_unavailable",fakeVerified.Issue);
        var changedPage=await StudioLessonDefinition.CompileAsync(plan!,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment with {Pin=pin with {DeclaredPages=3}}),default);
        Assert.Equal("source_unavailable",changedPage.Issue);
        var pupil=StudioDeliveryDocument.StudentView(compiled.Document);var raw=pupil.GetRawText();
        Assert.Equal(SubmittedText,pupil.GetProperty("pages")[0].GetProperty("blocks")[0].GetProperty("config").GetProperty("text").GetString());
        Assert.DoesNotContain(id.ToString("D"),raw);Assert.DoesNotContain(sha,raw);Assert.DoesNotContain(textSha,raw);
        Assert.DoesNotContain("reviewStatus",raw);Assert.DoesNotContain("declaredPages",raw);
    }
}
