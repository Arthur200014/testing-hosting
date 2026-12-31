using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioSkillTheoryUsesCommittedWorkspaceBankSourceAndExactContentPin()
    {
        var cs = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ?? throw new InvalidOperationException("Disposable Studio test database is required."));
        if ((cs.Host is not ("localhost" or "127.0.0.1" or "::1") && !(cs.Host == "test-db" && cs.Database == "platform_tests")) ||
            cs.Database?.Contains("test",StringComparison.OrdinalIgnoreCase)!=true)
            throw new InvalidOperationException("Studio skill test must use isolated database.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2)); var ct=lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10]; var north="studio-skill-"+tag; var south="studio-skill-other-"+tag;
        var n=await SeedAsync(factory,north,north+"@example.invalid","owner"); var s=await SeedAsync(factory,south,south+"@example.invalid","owner");
        var id=PracticeImport.StableId(n.WorkspaceId,"tas-original","skill",tag);
        var unknown=PracticeImport.StableId(n.WorkspaceId,"unknown-provider","skill",tag);
        var teacherMembership=Guid.NewGuid(); var digest=new string('a',64);
        const string statement="""[{"type":"text","text":"При делении знак изменяется."},{"type":"math","latex":"x > 0"},{"type":"text","text":"Вторая карточка."}]""";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=teacherMembership,WorkspaceId=n.WorkspaceId,TeacherUserId=s.TeacherId,Role="teacher"});
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({n.WorkspaceId},'restricted',1,{n.MembershipId},now())
                """,ct);
            // Synthetic import receipt and exact bank records in isolated test DB.
            // No external URL fetch or production import is performed by this test.
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeImportReceipts" (workspace_id,provider,snapshot_id,manifest_digest,committed_at)
                VALUES ({n.WorkspaceId},'tas-original',{tag},{digest},now())
                """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeSkills" (workspace_id,id,provider,source_id,title,exam,subject,category,theory,content_digest)
                VALUES ({n.WorkspaceId},{id},'tas-original',{tag},'Неравенства','ОГЭ','Математика','Алгебра',CAST({statement} AS jsonb),{digest}),
                       ({n.WorkspaceId},{unknown},'unknown-provider',{tag},'Нет происхождения','ОГЭ','Математика','Алгебра',CAST({statement} AS jsonb),{digest})
                """,ct);
        }
        using var owner=factory.CreateClient(); using var foreign=factory.CreateClient(); using var teacher=factory.CreateClient();
        using var anon=factory.CreateClient(); using var pupil=factory.CreateClient();
        async Task SignIn(HttpClient c,string slug,string email)
        {
            using var response=await LoginAsync(c,slug,email,Password); Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        await SignIn(owner,north,north+"@example.invalid"); await SignIn(foreign,south,south+"@example.invalid"); await SignIn(teacher,north,south+"@example.invalid");
        pupil.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",ForgeToken(Guid.NewGuid(),Guid.NewGuid(),n.WorkspaceId,Guid.NewGuid(),"student"));
        const string sourcePath="/api/v1/teacher/studio/compositions/skill-source-preview";
        const string preview="/api/v1/teacher/studio/compositions/preview";
        var sourceRequest=new {skillId=id,query="делении"};
        using var sourceResponse=await owner.PostAsJsonAsync(sourcePath,sourceRequest,ct);
        Assert.Equal(HttpStatusCode.OK,sourceResponse.StatusCode); Assert.True(sourceResponse.Headers.CacheControl?.NoStore == true);
        var source=await sourceResponse.Content.ReadFromJsonAsync<JsonElement>(ct);
        Assert.True(source.GetProperty("requiresTeacherReview").GetBoolean());
        Assert.Equal("bank-imported",source.GetProperty("reviewStatus").GetString());
        Assert.Equal(1,source.GetProperty("unsupportedBlocks").GetInt32());
        var chunk=source.GetProperty("chunks")[0]; Assert.Equal(0,chunk.GetProperty("blockIndex").GetInt32());
        var blockHash=chunk.GetProperty("blockSha256").GetString(); Assert.Equal(digest,source.GetProperty("contentDigest").GetString());
        Assert.Equal(HttpStatusCode.OK,(await teacher.PostAsJsonAsync(sourcePath,sourceRequest,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.PostAsJsonAsync(sourcePath,sourceRequest,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PostAsJsonAsync(sourcePath,new{skillId=unknown,query="делении"},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await anon.PostAsJsonAsync(sourcePath,sourceRequest,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await pupil.PostAsJsonAsync(sourcePath,sourceRequest,ct)).StatusCode);
        object Plan(string contentDigest,string? blockSha256,int blockIndex=0) => new {schemaVersion=1,title="Учебный шаг",minutes=5,steps=new[] {
            new{id="theory",minutes=5,kind="skill-theory",skillId=id,contentDigest,blockIndex,blockSha256} }};
        using var generated=await teacher.PostAsJsonAsync(preview,Plan(digest,blockHash),ct);
        Assert.Equal(HttpStatusCode.OK,generated.StatusCode);
        var candidate=await generated.Content.ReadFromJsonAsync<JsonElement>(ct);
        var pin=candidate.GetProperty("sourcePins")[0];
        Assert.Equal(JsonValueKind.Null,pin.GetProperty("revision").ValueKind);
        Assert.Equal(digest,pin.GetProperty("sha256").GetString());
        Assert.Equal(blockHash,pin.GetProperty("blockSha256").GetString());
        Assert.Equal("При делении знак изменяется.",candidate.GetProperty("document").GetProperty("pages")[0].GetProperty("blocks")[0].GetProperty("config").GetProperty("text").GetString());
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PostAsJsonAsync(preview,Plan(new string('b',64),blockHash),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PostAsJsonAsync(preview,Plan(digest,new string('b',64)),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PostAsJsonAsync(preview,Plan(digest,blockHash,1),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.PostAsJsonAsync(preview,Plan(digest,blockHash),ct)).StatusCode);
    }
}
