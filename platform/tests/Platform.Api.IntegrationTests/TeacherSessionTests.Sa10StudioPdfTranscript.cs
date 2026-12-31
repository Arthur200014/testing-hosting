using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioPdfTeacherTranscriptPinsExactNativeOriginalAndUnverifiedTeacherAssertion()
    {
        RequireHttpWriteTestDatabase();using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];var north="studio-pdf-transcript-"+tag;var south="studio-pdf-other-"+tag;
        var n=await SeedAsync(factory,north,north+"@example.invalid","owner");var s=await SeedAsync(factory,south,south+"@example.invalid","owner");
        var scopedMember=Guid.NewGuid();await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=scopedMember,WorkspaceId=n.WorkspaceId,TeacherUserId=s.TeacherId,Role="teacher"});
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({n.WorkspaceId},'restricted',1,{n.MembershipId},now())
                """,ct);
        }
        using var owner=factory.CreateClient();using var foreign=factory.CreateClient();using var scoped=factory.CreateClient();using var student=factory.CreateClient();using var anon=factory.CreateClient();
        async Task SignIn(HttpClient c,string slug,string email)
        {
            using var response=await LoginAsync(c,slug,email,Password);response.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        await SignIn(owner,north,north+"@example.invalid");await SignIn(foreign,south,south+"@example.invalid");await SignIn(scoped,north,south+"@example.invalid");
        student.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",ForgeToken(Guid.NewGuid(),Guid.NewGuid(),n.WorkspaceId,Guid.NewGuid(),"student"));
        async Task<HttpResponseMessage> Upload(string name,byte[] content)=>await owner.PostAsync($"/api/v1/teacher/files/{Guid.NewGuid():D}?fileName={name}&title=Source",new ByteArrayContent(content),ct);
        var bytes=Sa10StudioPdfTranscriptTests.OriginalPdf();using var sent=await Upload("source.pdf",bytes);Assert.Equal(HttpStatusCode.Created,sent.StatusCode);
        var material=(await sent.Content.ReadFromJsonAsync<TeacherMaterialView>(ct))!;var sha=Convert.ToHexStringLower(SHA256.HashData(bytes));
        const string prefix="/api/v1/teacher/studio/compositions";const string sourcePath=prefix+"/source-preview";const string lessonPath="/api/v1/teacher/studio/lessons";
        object Metadata(TeacherMaterialView m)=>new{materialId=m.Id,revision=m.Revision,mode=StudioLessonDefinition.PdfTranscriptKind};
        using var normalLookup=await owner.PostAsJsonAsync(sourcePath,new{materialId=material.Id,revision=material.Revision,query="original"},ct);
        Assert.Equal(HttpStatusCode.UnprocessableEntity,normalLookup.StatusCode);
        using var metadataResponse=await owner.PostAsJsonAsync(sourcePath,Metadata(material),ct);Assert.Equal(HttpStatusCode.OK,metadataResponse.StatusCode);
        var meta=await metadataResponse.Content.ReadFromJsonAsync<JsonElement>(ct);Assert.Equal(sha,meta.GetProperty("fileSha256").GetString());
        Assert.Equal("application/pdf",meta.GetProperty("contentType").GetString());Assert.Equal(bytes.LongLength,meta.GetProperty("sizeBytes").GetInt64());
        Assert.Equal(StudioLessonDefinition.PdfTranscriptStatus,meta.GetProperty("reviewStatus").GetString());Assert.True(meta.GetProperty("requiresTeacherReview").GetBoolean());
        Assert.False(meta.TryGetProperty("chunks",out _));Assert.False(meta.TryGetProperty("text",out _));Assert.False(meta.TryGetProperty("pageCount",out _));
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.PostAsJsonAsync(sourcePath,Metadata(material),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await scoped.PostAsJsonAsync(sourcePath,Metadata(material),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await student.PostAsJsonAsync(sourcePath,Metadata(material),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await anon.PostAsJsonAsync(sourcePath,Metadata(material),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await owner.PostAsJsonAsync(sourcePath,new{materialId=material.Id,revision=material.Revision,mode=StudioLessonDefinition.PdfTranscriptKind,query="not allowed"},ct)).StatusCode);
        using var txt=await Upload("source.txt",Encoding.UTF8.GetBytes("Текст"));Assert.Equal(HttpStatusCode.Created,txt.StatusCode);
        var txtMaterial=(await txt.Content.ReadFromJsonAsync<TeacherMaterialView>(ct))!;
        Assert.Equal(HttpStatusCode.UnprocessableEntity,(await owner.PostAsJsonAsync(sourcePath,Metadata(txtMaterial),ct)).StatusCode);
        var text=Sa10StudioPdfTranscriptTests.SubmittedText;var textSha=StudioLessonDefinition.Hash(text);
        object Plan(string sourceDigest,string transcriptDigest,int revision)=>new{schemaVersion=1,title="Teacher PDF lesson",minutes=1,steps=new[]{
            new{id="intro",minutes=1,kind=StudioLessonDefinition.PdfTranscriptKind,materialId=material.Id,revision,fileSha256=sourceDigest,text,transcriptSha256=transcriptDigest,declaredPages=2}}};
        var plan=Plan(sha,textSha,material.Revision);
        Assert.Equal(HttpStatusCode.BadRequest,(await owner.PostAsJsonAsync(prefix+"/preview",Plan(sha,new string('0',64),material.Revision),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PostAsJsonAsync(prefix+"/preview",Plan(new string('0',64),textSha,material.Revision),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.PostAsJsonAsync(prefix+"/preview",plan,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await scoped.PostAsJsonAsync(prefix+"/preview",plan,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await student.PostAsJsonAsync(prefix+"/preview",plan,ct)).StatusCode);
        using var preview=await owner.PostAsJsonAsync(prefix+"/preview",plan,ct);Assert.Equal(HttpStatusCode.OK,preview.StatusCode);
        var candidate=await preview.Content.ReadFromJsonAsync<JsonElement>(ct);var pin=candidate.GetProperty("sourcePins")[0];
        Assert.Equal(text,candidate.GetProperty("document").GetProperty("pages")[0].GetProperty("blocks")[0].GetProperty("config").GetProperty("text").GetString());
        Assert.DoesNotContain("PDF ORIGINAL FIXTURE",candidate.GetRawText());Assert.Equal(sha,pin.GetProperty("sha256").GetString());
        Assert.Equal(textSha,pin.GetProperty("transcriptSha256").GetString());Assert.Equal(2,pin.GetProperty("declaredPages").GetInt32());
        Assert.Equal(StudioLessonDefinition.PdfTranscriptStatus,pin.GetProperty("reviewStatus").GetString());Assert.Equal(JsonValueKind.Null,pin.GetProperty("extractionVersion").ValueKind);
        var id=Guid.NewGuid();var draft=$"{prefix}/{id:D}/draft";var documentSha=candidate.GetProperty("documentSha256").GetString();
        object Save(bool reviewed)=>new{expectedRevision=0,definition=plan,expectedDocumentSha256=documentSha,reviewed};
        Assert.Equal(HttpStatusCode.BadRequest,(await owner.PutAsJsonAsync(draft,Save(false),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.GetAsync(draft+"/1",ct)).StatusCode);
        // Alter native stored bytes while preserving the original metadata/hash/size.
        // The authorized compile must reject them, not trust metadata alone.
        var tampered=(byte[])bytes.Clone();tampered[^3]=(byte)(tampered[^3]=='X'?'Y':'X');
        async Task ReplaceBytes(byte[] content)
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.TeacherFileContents.Where(x=>x.WorkspaceId==n.WorkspaceId&&x.FileId==material.FileId!.Value)
                .ExecuteUpdateAsync(x=>x.SetProperty(c=>c.Bytes,content),ct));
        }
        await ReplaceBytes(tampered);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PostAsJsonAsync(prefix+"/preview",plan,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PutAsJsonAsync(draft,Save(true),ct)).StatusCode);
        await ReplaceBytes(bytes);
        Assert.Equal(HttpStatusCode.Created,(await owner.PutAsJsonAsync(draft,Save(true),ct)).StatusCode);
        var receiptUrl=draft+"/1";var receipt=await owner.GetFromJsonAsync<JsonElement>(receiptUrl,ct);var savedPin=receipt.GetProperty("sourcePins")[0];
        Assert.Equal(textSha,savedPin.GetProperty("transcriptSha256").GetString());Assert.Equal(StudioLessonDefinition.PdfTranscriptStatus,savedPin.GetProperty("reviewStatus").GetString());
        Assert.Equal(HttpStatusCode.Forbidden,(await student.GetAsync(receiptUrl,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.GetAsync(receiptUrl,ct)).StatusCode);
        using var published=await owner.PostAsJsonAsync($"{lessonPath}/{id:D}/publish",new{expectedRevision=1},ct);Assert.Equal(HttpStatusCode.OK,published.StatusCode);
        var publishedRaw=await published.Content.ReadAsStringAsync(ct);Assert.DoesNotContain("sourcePins",publishedRaw);Assert.DoesNotContain(textSha,publishedRaw);Assert.DoesNotContain(sha,publishedRaw);
        var pending=Guid.NewGuid();Assert.Equal(HttpStatusCode.Created,(await owner.PutAsJsonAsync($"{prefix}/{pending:D}/draft",Save(true),ct)).StatusCode);
        using var renamed=await owner.PostAsJsonAsync($"/api/v1/teacher/materials/{material.Id:D}/rename",new RenameMaterialRequest(Guid.NewGuid(),material.Revision,"Renamed PDF"),ct);
        Assert.Equal(HttpStatusCode.OK,renamed.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PostAsJsonAsync(sourcePath,Metadata(material),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await owner.PostAsJsonAsync($"{lessonPath}/{pending:D}/publish",new{expectedRevision=1},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await owner.GetAsync($"{prefix}/{id:D}/versions/1",ct)).StatusCode);
    }
}
