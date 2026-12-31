using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioCompositionPreviewWithUploadedTextAndPinnedBankTaskThroughTeacherHttp()
    {
        var cs = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ?? throw new InvalidOperationException("Disposable Studio test database is required."));
        if ((cs.Host is not ("localhost" or "127.0.0.1" or "::1") && !(cs.Host == "test-db" && cs.Database == "platform_tests")) ||
            cs.Database?.Contains("test", StringComparison.OrdinalIgnoreCase) != true)
            throw new InvalidOperationException("Studio composition test must use isolated database.");
        using var lifetime = new CancellationTokenSource(TimeSpan.FromMinutes(2)); var ct = lifetime.Token;
        await using (var scope = factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag = Guid.NewGuid().ToString("N")[..10];
        var north = "studio-comp-" + tag; var south = "studio-comp-other-" + tag;
        var n = await SeedAsync(factory, north, north + "@example.invalid", "owner");
        var s = await SeedAsync(factory, south, south + "@example.invalid", "owner");
        var member = Guid.NewGuid(); var task = Guid.NewGuid();
        const string firstText = "Решите линейное неравенство.";
        const string secret = "82371";
        var statement = JsonSerializer.Serialize(new[]{ new { type="text", text=firstText } });
        var answer = JsonSerializer.Serialize(new { kind="exact", accepted=new[]{ secret } });
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership { Id=member, WorkspaceId=n.WorkspaceId, TeacherUserId=s.TeacherId, Role="teacher" });
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({n.WorkspaceId},'restricted',1,{n.MembershipId},now())
                """, ct);
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTasks" (workspace_id,id,provider,source_id,latest_revision)
                VALUES ({n.WorkspaceId},{task},'qa',{tag},2)
                """, ct);
            for (var rev=1; rev<=2; rev++)
            {
                var body = rev==1 ? statement : JsonSerializer.Serialize(new[]{new{type="text",text="Другая редакция"}});
                var digest = new string((char)('0'+rev),64);
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTaskRevisions" (workspace_id,task_id,revision,exam,subject,number,topic,subtopic,difficulty,statement,answer_kind,content_digest)
                    VALUES ({n.WorkspaceId},{task},{rev},'ОГЭ','Математика',13,'Неравенства','Линейные','basic',CAST({body} AS jsonb),'exact',{digest})
                    """, ct);
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTaskAnswers" (workspace_id,task_id,revision,answer,solutions)
                    VALUES ({n.WorkspaceId},{task},{rev},CAST({answer} AS jsonb),'[]'::jsonb)
                    """, ct);
            }
            await transaction.CommitAsync(ct);
        }
        using var owner=factory.CreateClient(); using var foreign=factory.CreateClient(); using var scoped=factory.CreateClient();
        using var anon=factory.CreateClient(); using var student=factory.CreateClient();
        async Task SignIn(HttpClient client, string slug, string email)
        {
            using var response = await LoginAsync(client, slug, email, Password);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var session = Assert.IsType<TeacherLoginResponse>(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct));
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        }
        await SignIn(owner,north,north+"@example.invalid"); await SignIn(foreign,south,south+"@example.invalid");
        await SignIn(scoped,north,south+"@example.invalid");
        student.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
            ForgeToken(Guid.NewGuid(),Guid.NewGuid(),n.WorkspaceId,Guid.NewGuid(),"student"));
        const string preview="/api/v1/teacher/studio/compositions/preview";
        const string sourcePath="/api/v1/teacher/studio/compositions/source-preview";
        const string lessonList="/api/v1/teacher/studio/lessons";
        var before=(await owner.GetFromJsonAsync<JsonElement>(lessonList,ct)).GetArrayLength();
        const string sourceText="Учебная теория. При делении на отрицательное число знак неравенства изменяется.";
        using var upload=await owner.PostAsync($"/api/v1/teacher/files/{Guid.NewGuid():D}?fileName=sample.txt&title=Sample", new ByteArrayContent(Encoding.UTF8.GetBytes(sourceText)),ct);
        Assert.Equal(HttpStatusCode.Created,upload.StatusCode);
        var material=(await upload.Content.ReadFromJsonAsync<TeacherMaterialView>(ct))!;
        var sourceRequest=new {materialId=material.Id,revision=material.Revision,query="неравенства"};
        using var indexed=await owner.PostAsJsonAsync(sourcePath,sourceRequest,ct);
        Assert.Equal(HttpStatusCode.OK,indexed.StatusCode); Assert.True(indexed.Headers.CacheControl?.NoStore == true);
        var source=await indexed.Content.ReadFromJsonAsync<JsonElement>(ct);
        var digestValue=source.GetProperty("fileSha256").GetString(); var chunk=source.GetProperty("chunks")[0];
        Assert.Equal(sourceText,chunk.GetProperty("text").GetString());
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.PostAsJsonAsync(sourcePath,sourceRequest,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await scoped.PostAsJsonAsync(sourcePath,sourceRequest,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await anon.PostAsJsonAsync(sourcePath,sourceRequest,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await student.PostAsJsonAsync(sourcePath,sourceRequest,ct)).StatusCode);
        object Plan(string? sha, int revision=1) => new { schemaVersion=1,title="Учебный урок",minutes=15,steps=new object[]
        {
            new {id="intro",minutes=5,kind="private-source",materialId=material.Id,revision=material.Revision,fileSha256=sha,chunkIndex=chunk.GetProperty("index").GetInt32()},
            new {id="task",minutes=5,kind="practice-task",taskId=task,revision},
            new {id="template",minutes=5,kind="template",spec=new {schemaVersion=1,title="Треугольник",template="right-triangle",options=new{width=3,height=4}}}
        }};
        using var generated=await owner.PostAsJsonAsync(preview,Plan(digestValue),ct);
        Assert.Equal(HttpStatusCode.OK,generated.StatusCode); Assert.True(generated.Headers.CacheControl?.NoStore == true);
        var raw=await generated.Content.ReadAsStringAsync(ct); Assert.DoesNotContain(secret,raw); Assert.Contains("native-practice",raw);
        var candidate=JsonSerializer.Deserialize<JsonElement>(raw);
        var document=candidate.GetProperty("document");
        Assert.Equal(firstText,document.GetProperty("pages")[1].GetProperty("blocks")[0].GetProperty("config").GetProperty("text").GetString());
        Assert.Equal(1,candidate.GetProperty("sourcePins")[1].GetProperty("revision").GetInt32());
        using var duplicate=await owner.PostAsJsonAsync(preview,Plan(digestValue),ct);
        Assert.Equal(HttpStatusCode.OK,duplicate.StatusCode);
        Assert.Equal(candidate.GetProperty("documentSha256").GetString(),(await duplicate.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("documentSha256").GetString());
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PostAsJsonAsync(preview,Plan(new string('0',64)),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PostAsJsonAsync(preview,Plan(digestValue,revision:99),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.PostAsJsonAsync(preview,Plan(digestValue),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await scoped.PostAsJsonAsync(preview,Plan(digestValue),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await anon.PostAsJsonAsync(preview,Plan(digestValue),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await student.PostAsJsonAsync(preview,Plan(digestValue),ct)).StatusCode);
        Assert.Equal(before,(await owner.GetFromJsonAsync<JsonElement>(lessonList,ct)).GetArrayLength());
        // Explicit existing editor command remains necessary. The source pins
        // are teacher-only preview metadata, not learner fields.
        var lesson=Guid.NewGuid(); var draft=$"{lessonList}/{lesson:D}/draft";
        using var saved=await owner.PutAsJsonAsync(draft,new {expectedRevision=0,document},ct);
        Assert.Equal(HttpStatusCode.Created,saved.StatusCode);
        Assert.Equal(before+1,(await owner.GetFromJsonAsync<JsonElement>(lessonList,ct)).GetArrayLength());

        // The restricted teacher can ingest their own selected TXT, but never
        // the owner's file above. Changing revision/revoking author access
        // invalidates old plans and source previews, not just another tab.
        using var ownUpload = await scoped.PostAsync($"/api/v1/teacher/files/{Guid.NewGuid():D}?fileName=own.txt&title=Own", new ByteArrayContent(Encoding.UTF8.GetBytes("Своя методика преподавателя.")), ct);
        Assert.Equal(HttpStatusCode.Created, ownUpload.StatusCode);
        var ownMaterial = (await ownUpload.Content.ReadFromJsonAsync<TeacherMaterialView>(ct))!;
        object OwnSource(int revision) => new { materialId=ownMaterial.Id, revision, query="методика" };
        using var ownPreview = await scoped.PostAsJsonAsync(sourcePath, OwnSource(ownMaterial.Revision), ct);
        Assert.Equal(HttpStatusCode.OK, ownPreview.StatusCode);
        var ownSource = await ownPreview.Content.ReadFromJsonAsync<JsonElement>(ct);
        var ownSha = ownSource.GetProperty("fileSha256").GetString();
        object OwnPlan(int revision) => new {schemaVersion=1,title="Собственный урок",minutes=5,steps=new[] {
            new {id="own",minutes=5,kind="private-source",materialId=ownMaterial.Id,revision,fileSha256=ownSha,chunkIndex=0} }};
        Assert.Equal(HttpStatusCode.OK,(await scoped.PostAsJsonAsync(preview,OwnPlan(ownMaterial.Revision),ct)).StatusCode);
        using var renamed=await scoped.PostAsJsonAsync($"/api/v1/teacher/materials/{ownMaterial.Id:D}/rename",
            new RenameMaterialRequest(Guid.NewGuid(),ownMaterial.Revision,"Renamed"),ct);
        Assert.Equal(HttpStatusCode.OK,renamed.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await scoped.PostAsJsonAsync(sourcePath,OwnSource(ownMaterial.Revision),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await scoped.PostAsJsonAsync(preview,OwnPlan(ownMaterial.Revision),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await scoped.PostAsJsonAsync(sourcePath,OwnSource(ownMaterial.Revision+1),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await scoped.PostAsJsonAsync(preview,OwnPlan(ownMaterial.Revision+1),ct)).StatusCode);
        await using(var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1, await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherMaterialOwners" SET revoked_at=greatest(now(),created_at), revoked_by={n.MembershipId}
                WHERE workspace_id={n.WorkspaceId} AND teacher_membership_id={member} AND material_id={ownMaterial.Id} AND revoked_at IS NULL
                """, ct));
        }
        Assert.Equal(HttpStatusCode.NotFound,(await scoped.PostAsJsonAsync(sourcePath,OwnSource(ownMaterial.Revision+1),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await scoped.PostAsJsonAsync(preview,OwnPlan(ownMaterial.Revision+1),ct)).StatusCode);
    }
}
