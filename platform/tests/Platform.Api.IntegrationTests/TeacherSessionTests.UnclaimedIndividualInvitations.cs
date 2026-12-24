using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.StudentSessions;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private static async Task<TeacherClassView> EmptyIndividual(HttpClient teacher, string title)
    {
        // This is the ordinary create-class endpoint. Do not send a guessed pupil,
        // fake account, membership ID or sentinel Guid.Empty.
        var request = new { requestId = Guid.NewGuid(), title, durationMinutes = 60,
            priceAmount = 1200, priceCurrency = "RUB", priceBasis = "lesson" };
        using var created = await teacher.PostAsJsonAsync("/api/v1/teacher/classes", request);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var item = (await created.Content.ReadFromJsonAsync<TeacherClassView>())!;
        Assert.Equal("individual", item.Kind);
        Assert.Null(item.StudentMembershipId);
        using var replay = await teacher.PostAsJsonAsync("/api/v1/teacher/classes", request);
        Assert.Equal(HttpStatusCode.OK, replay.StatusCode);
        Assert.Equal(item.Id, (await replay.Content.ReadFromJsonAsync<TeacherClassView>())!.Id);
        return item;
    }

    private static async Task<ClassInviteIssueResponse> EmptyIndividualLink(HttpClient teacher,
        Guid classId, Guid programId, int revision = 1)
    {
        using var issued = await teacher.PostAsJsonAsync("/api/v1/teacher/classes/" + classId + "/invitation",
            new { expectedRevision = revision, quickLink = true, programId });
        Assert.Equal(HttpStatusCode.OK, issued.StatusCode);
        Assert.True(issued.Headers.CacheControl!.NoStore);
        return (await issued.Content.ReadFromJsonAsync<ClassInviteIssueResponse>())!;
    }

    [Fact]
    public async Task UnclaimedIndividualRegistrationCreatesExactlyOnePupilAndBindsTheClass()
    {
        await ResetAsync(factory);
        using var teacher = factory.CreateClient();
        var (workspace, program) = await QuickTeacher(teacher);
        using var foreignTeacher = factory.CreateClient();
        var (_, foreignProgram) = await QuickTeacher(foreignTeacher, "unclaimed-foreign");
        var item = await EmptyIndividual(teacher, "Private individual class");
        var path = "/api/v1/teacher/classes/" + item.Id + "/invitation";
        var listed = await teacher.GetFromJsonAsync<TeacherClassView[]>("/api/v1/teacher/classes");
        Assert.Equal(item.Id, Assert.Single(listed!).Id);
        Assert.Empty((await foreignTeacher.GetFromJsonAsync<TeacherClassView[]>("/api/v1/teacher/classes"))!);
        Assert.Empty((await teacher.GetFromJsonAsync<TeacherStudentView[]>("/api/v1/teacher/students"))!);

        using var deniedIssue = await foreignTeacher.PostAsJsonAsync(path,
            new { expectedRevision = 1, quickLink = true, programId = foreignProgram });
        Assert.Equal(HttpStatusCode.NotFound, deniedIssue.StatusCode);
        using var invalidProgram = await teacher.PostAsJsonAsync(path,
            new { expectedRevision = 1, quickLink = true, programId = foreignProgram });
        Assert.Equal(HttpStatusCode.Conflict, invalidProgram.StatusCode);
        // An invalid issue neither rotates an existing link nor increments revision.
        var link = await EmptyIndividualLink(teacher, item.Id, program);
        Assert.Equal(2, link.Revision);

        using var a = factory.CreateClient();
        using var b = factory.CreateClient();
        using var preview = await a.PostAsJsonAsync(Quick + "preview", new { code = link.Code });
        Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
        Assert.True(preview.Headers.CacheControl!.NoStore);
        var previewText = await preview.Content.ReadAsStringAsync();
        Assert.DoesNotContain(item.Title, previewText);
        Assert.DoesNotContain(item.Id.ToString(), previewText);
        Assert.DoesNotContain(workspace.ToString(), previewText);
        Assert.DoesNotContain(program.ToString(), previewText);
        Assert.DoesNotContain(link.Code, previewText);
        var previewBody = JsonSerializer.Deserialize<JsonElement>(previewText);
        Assert.Equal("individual", previewBody.GetProperty("kind").GetString());
        Assert.True(previewBody.GetProperty("canRegister").GetBoolean());
        Assert.False(previewBody.GetProperty("personal").GetBoolean());
        using var invalidName = await a.PostAsJsonAsync(Quick + "register",
            new StudentSignupRequest(link.Code, " ", "new-name", Password));
        Assert.Equal(HttpStatusCode.BadRequest, invalidName.StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Empty(await db.Students.ToListAsync());
            Assert.Empty(await db.WorkspaceStudentMemberships.ToListAsync());
            var unclaimed = await db.TeacherClasses.SingleAsync();
            Assert.Null(unclaimed.StudentMembershipId);
            Assert.Null(unclaimed.StudentId);
            Assert.Equal("pending", unclaimed.InvitationStatus);
            Assert.Equal(0, await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudentLogins"
                """).SingleAsync());
        }

        var requests = new[]
        {
            new StudentSignupRequest(link.Code, "First self-entered name", "first-login", Password, true),
            new StudentSignupRequest(link.Code, "Second self-entered name", "second-login", Password, true)
        };
        var responses = await Task.WhenAll(a.PostAsJsonAsync(Quick + "register", requests[0]),
            b.PostAsJsonAsync(Quick + "register", requests[1]));
        try
        {
            var winner = Assert.Single(responses, r => r.StatusCode == HttpStatusCode.OK);
            var winnerIndex = Array.IndexOf(responses, winner);
            Assert.Single(responses, r => r.StatusCode is HttpStatusCode.Conflict or HttpStatusCode.NotFound);
            var body = await winner.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal("accepted", body.GetProperty("status").GetString());
            Assert.Equal("individual", body.GetProperty("kind").GetString());
            Assert.Equal(item.Id, body.GetProperty("classId").GetGuid());
            var session = body.GetProperty("session").Deserialize<StudentSessionResponse>(JsonSerializerOptions.Web)!;
            Assert.Equal(requests[winnerIndex].DisplayName, session.Student.DisplayName);
            Assert.Equal(workspace, session.Student.WorkspaceId);
            Assert.Equal("SYNTHETIC", session.Student.ProgramId);
            var pupils = (await teacher.GetFromJsonAsync<TeacherStudentView[]>("/api/v1/teacher/students"))!;
            Assert.Single(pupils);
            Assert.Equal(session.Student.Id, pupils[0].StudentId);
            Assert.Equal(program, pupils[0].ProgramId);
            Assert.Equal(requests[winnerIndex].DisplayName, pupils[0].StudentName);
            var classes = (await teacher.GetFromJsonAsync<TeacherClassView[]>("/api/v1/teacher/classes"))!;
            Assert.Equal(pupils[0].MembershipId, Assert.Single(classes).StudentMembershipId);
            Assert.Equal(pupils[0].StudentName, classes[0].StudentName);
            Assert.Equal(item.Title, classes[0].Title);
            Assert.Equal(60, classes[0].DurationMinutes);
            Assert.Equal(1200m, classes[0].PriceAmount);
            Assert.Equal("accepted", classes[0].InvitationStatus);
            Assert.Equal(HttpStatusCode.NotFound, (await a.PostAsJsonAsync(Quick + "preview", new { code = link.Code })).StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, (await a.PostAsJsonAsync(LoginPath,
                new StudentLoginRequest(requests[1 - winnerIndex].Login, Password))).StatusCode);
            using var login = await b.PostAsJsonAsync(LoginPath,
                new StudentLoginRequest(requests[winnerIndex].Login, Password));
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            Assert.Equal(session.Student.Id, (await login.Content.ReadFromJsonAsync<StudentSessionResponse>())!.Student.Id);
            await using var verify = factory.Services.CreateAsyncScope();
            var db = verify.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(session.Student.Id, Assert.Single(await db.Students.ToListAsync()).Id);
            var member = Assert.Single(await db.WorkspaceStudentMemberships.ToListAsync());
            Assert.Equal(program, member.ProgramId);
            var bound = Assert.Single(await db.TeacherClasses.ToListAsync());
            Assert.Equal(item.Id, bound.Id);
            Assert.Equal(member.Id, bound.StudentMembershipId);
            Assert.Equal(member.StudentId, bound.StudentId);
            Assert.Equal("accepted", bound.InvitationStatus);
            Assert.Null(bound.InvitationCodeHash);
            Assert.Equal(1, await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudentLogins"
                """).SingleAsync());
            Assert.Empty(await db.TeacherGroupEnrollments.ToListAsync());
        }
        finally { foreach (var response in responses) response.Dispose(); }
    }

    private static async Task<StudentSessionResponse> ExistingAccountViaGroup(HttpClient teacher,
        HttpClient pupil, Guid programId, string login)
    {
        using var created = await teacher.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(), "Synthetic group"));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var group = (await created.Content.ReadFromJsonAsync<TeacherGroupClassView>())!;
        using var issued = await teacher.PostAsJsonAsync("/api/v1/teacher/groups/" + group.Id + "/invitation",
            new { expectedRevision = 1, quickLink = true, programId });
        Assert.Equal(HttpStatusCode.OK, issued.StatusCode);
        var code = (await issued.Content.ReadFromJsonAsync<ClassInviteIssueResponse>())!.Code;
        using var registration = await pupil.PostAsJsonAsync(Quick + "register",
            new StudentSignupRequest(code, login, login, Password));
        Assert.Equal(HttpStatusCode.OK, registration.StatusCode);
        var response = await registration.Content.ReadFromJsonAsync<JsonElement>();
        var session = response.GetProperty("session").Deserialize<StudentSessionResponse>(JsonSerializerOptions.Web)!;
        pupil.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    [Fact]
    public async Task UnclaimedIndividualAcceptCannotBindAForeignWorkspaceOrWrongProgram()
    {
        await ResetAsync(factory);
        using var teacher = factory.CreateClient();
        var (workspace, program) = await QuickTeacher(teacher);
        using var foreignTeacher = factory.CreateClient();
        var (_, foreignProgram) = await QuickTeacher(foreignTeacher, "foreign-quick");
        var otherProgram = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.Programs.Add(new LearningProgram { Id = otherProgram, WorkspaceId = workspace, Code = "OTHER", DisplayName = "Other subject" });
            await db.SaveChangesAsync();
        }
        using var wrong = factory.CreateClient();
        using var foreign = factory.CreateClient();
        using var correct = factory.CreateClient();
        await ExistingAccountViaGroup(teacher, wrong, otherProgram, "wrong-prog");
        await ExistingAccountViaGroup(foreignTeacher, foreign, foreignProgram, "foreign-pupil");
        var expected = await ExistingAccountViaGroup(teacher, correct, program, "correct-pupil");
        var item = await EmptyIndividual(teacher, "Private pre-registration class");
        var invitation = await EmptyIndividualLink(teacher, item.Id, program);
        foreach (var unrelated in new[] { foreign, wrong })
        {
            using var refusal = await unrelated.PostAsJsonAsync(Quick + "accept", new { code = invitation.Code });
            Assert.Equal(HttpStatusCode.Conflict, refusal.StatusCode);
        }
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var unclaimed = await db.TeacherClasses.SingleAsync();
            Assert.Null(unclaimed.StudentId);
            Assert.Null(unclaimed.StudentMembershipId);
            Assert.Equal("pending", unclaimed.InvitationStatus);
            Assert.Equal(invitation.Revision, unclaimed.Revision);
        }

        using var accepted = await correct.PostAsJsonAsync(Quick + "accept", new { code = invitation.Code });
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        Assert.Equal("accepted", (await accepted.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await foreign.PostAsJsonAsync(Quick + "preview", new { code = invitation.Code })).StatusCode);
        await using var verify = factory.Services.CreateAsyncScope();
        var result = verify.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(3, await result.Students.CountAsync());
        Assert.Equal(3, await result.WorkspaceStudentMemberships.CountAsync());
        var member = await result.WorkspaceStudentMemberships.SingleAsync(x => x.StudentId == expected.Student.Id);
        var bound = await result.TeacherClasses.SingleAsync();
        Assert.Equal(item.Id, bound.Id);
        Assert.Equal(member.Id, bound.StudentMembershipId);
        Assert.Equal(member.StudentId, bound.StudentId);
        Assert.Equal(program, member.ProgramId);
        Assert.Equal("accepted", bound.InvitationStatus);
        Assert.Equal(3, await result.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."StudentLogins"
            """).SingleAsync());
    }
}
