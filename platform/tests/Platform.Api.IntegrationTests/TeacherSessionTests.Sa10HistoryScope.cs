using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioPersonalHistoryRequiresCurrentClassGrantEvenForLessonAuthor()
    {
        RequireHttpWriteTestDatabase();
        await ResetAsync(factory);
        var owner = await SeedAsync(factory, "studio-history-owner", "studio-history-owner@example.invalid", "owner");
        var other = await SeedAsync(factory, "studio-history-other", "studio-history-other@example.invalid", "owner");
        var learner = await SeedStudentAsync(factory, owner.WorkspaceId, "Studio history learner", true);
        var teacherMember = Guid.NewGuid();
        var classId = Guid.NewGuid();
        var grant = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member = await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == learner);
            db.WorkspaceMemberships.Add(new WorkspaceMembership
            {
                Id = teacherMember, WorkspaceId = owner.WorkspaceId, TeacherUserId = other.TeacherId, Role = "teacher"
            });
            db.TeacherClasses.Add(new TeacherClass
            {
                Id = classId, WorkspaceId = owner.WorkspaceId, RequestId = Guid.NewGuid(),
                StudentMembershipId = learner, StudentId = member.StudentId, Title = "Studio history class"
            });
            await db.SaveChangesAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherClassAssignments" (workspace_id,id,teacher_membership_id,individual_class_id,created_by,created_at)
                VALUES ({owner.WorkspaceId},{grant},{teacherMember},{classId},{owner.MembershipId},now())
                """);
        }

        using var teacher = factory.CreateClient();
        using var ownerClient = factory.CreateClient();
        using var foreignClient = factory.CreateClient();
        async Task Login(HttpClient client, string slug, string email)
        {
            using var response = await LoginAsync(client, slug, email, Password);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        await Login(teacher, "studio-history-owner", "studio-history-other@example.invalid");
        await Login(ownerClient, "studio-history-owner", "studio-history-owner@example.invalid");
        await Login(foreignClient, "studio-history-other", "studio-history-other@example.invalid");
        var lesson = Guid.NewGuid();
        const string lessons = "/api/v1/teacher/studio/lessons/";
        var lessonUrl = lessons + lesson;
        var document = new { schemaVersion = 1, title = "Published history", pages = new[]
        {
            new { id = "page", blocks = new[]
            {
                new { id = "t", type = "theory", version = 1, config = new { text = "History" } }
            } }
        } };
        Assert.Equal(HttpStatusCode.Created, (await teacher.PutAsJsonAsync(lessonUrl + "/draft",
            new { expectedRevision = 0, document })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await teacher.PostAsJsonAsync(lessonUrl + "/publish", new { expectedRevision = 1 })).StatusCode);
        var assignment = Guid.NewGuid();
        const string assignmentRoot = "/api/v1/teacher/studio/assignments";
        var detail = assignmentRoot + "/" + assignment;
        Assert.Equal(HttpStatusCode.Created, (await teacher.PutAsJsonAsync(detail, new
        {
            studioLessonId = lesson, version = 1, classKind = "individual", classId, recipientMembershipId = learner
        })).StatusCode);
        var scopeUrl = assignmentRoot + "?classKind=individual&classId=" + classId + "&studioLessonId=" + lesson;
        using (var list = await teacher.GetAsync(scopeUrl))
        {
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            Assert.True(list.Headers.CacheControl?.NoStore == true);
            var row = Assert.Single((await list.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("items").EnumerateArray());
            Assert.Equal(assignment, row.GetProperty("id").GetGuid());
            Assert.Equal("assigned", row.GetProperty("status").GetString());
            Assert.Equal(JsonValueKind.Null, row.GetProperty("maxPoints").ValueKind);
        }
        Assert.Equal(HttpStatusCode.OK, (await ownerClient.GetAsync(scopeUrl)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await foreignClient.GetAsync(scopeUrl)).StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherClassAssignments"
                SET revoked_at=now(),revoked_by={owner.MembershipId},revoked_reason='owner'
                WHERE workspace_id={owner.WorkspaceId} AND id={grant}
                """);
        }
        // They are still the document author, but no longer entitled to
        // read this class's assignment history or its detailed pupil answers.
        Assert.Equal(HttpStatusCode.OK, (await teacher.GetAsync(lessonUrl + "/versions/1")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await teacher.GetAsync(scopeUrl)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await teacher.GetAsync(detail)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ownerClient.GetAsync(scopeUrl)).StatusCode);
    }
}
