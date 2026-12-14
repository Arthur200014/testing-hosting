using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.StudentSessions;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private const string Quick = "/api/v1/student-invitations/";
    private const string LoginPath = "/api/v1/student-sessions/login";

    private async Task<(Guid Workspace, Guid Program)> QuickTeacher(HttpClient teacher, string slug = "quick-test")
    {
        var email = slug + "@example.invalid";
        var owner = await SeedAsync(factory, slug, email, "owner");
        var program = await SeedProgramAsync(factory, owner.WorkspaceId);
        using var login = await LoginAsync(teacher, slug, email, Password);
        teacher.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
            (await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        return (owner.WorkspaceId, program);
    }

    private static async Task<(TeacherCreateStudentResponse Pupil, string IssuePath)> QuickIndividual(
        HttpClient teacher, Guid program)
    {
        using var student = await teacher.PostAsJsonAsync("/api/v1/teacher/students",
            new TeacherCreateStudentRequest(Guid.NewGuid(), program, "Synthetic pupil"));
        var pupil = (await student.Content.ReadFromJsonAsync<TeacherCreateStudentResponse>())!;
        using var item = await teacher.PostAsJsonAsync("/api/v1/teacher/classes",
            new TeacherCreateClassRequest(Guid.NewGuid(), pupil.MembershipId, "Private name"));
        var detail = (await item.Content.ReadFromJsonAsync<TeacherClassView>())!;
        return (pupil, $"/api/v1/teacher/classes/{detail.Id}/invitation");
    }

    private static async Task<string> QuickIssue(HttpClient teacher, string path, int expectedRevision = 1, bool quickLink = true)
    {
        using var issued = await teacher.PostAsJsonAsync(path, new { expectedRevision, quickLink });
        Assert.Equal(HttpStatusCode.OK, issued.StatusCode);
        Assert.True(issued.Headers.CacheControl!.NoStore);
        return (await issued.Content.ReadFromJsonAsync<ClassInviteIssueResponse>())!.Code;
    }

    private static async Task<string> QuickGroup(HttpClient teacher, bool approve, int capacity)
    {
        using var created = await teacher.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(), "Math", Capacity: capacity, AutoApproveInvites: approve));
        var group = (await created.Content.ReadFromJsonAsync<TeacherGroupClassView>())!;
        return await QuickIssue(teacher, $"/api/v1/teacher/groups/{group.Id}/invitation");
    }

    [Fact]
    public async Task QuickIndividualPreservesPrelinkedAccountAndRetiresCodeAfterRegistration()
    {
        await ResetAsync(factory);
        using var teacher = factory.CreateClient();
        var (workspace, program) = await QuickTeacher(teacher);
        var (pupil, path) = await QuickIndividual(teacher, program);
        using var client = factory.CreateClient();
        using var prior = factory.CreateClient();
        using var before = await prior.PostAsJsonAsync("/api/v1/student-sessions",
            new { workspace="quick-test", code=pupil.InviteCode, persistent=true });
        Assert.Equal(HttpStatusCode.OK, before.StatusCode);
        var old = await QuickIssue(teacher, path, quickLink: false);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync(Quick+"preview", new { code = old })).StatusCode);
        var code = await QuickIssue(teacher, path, 2);
        for (var i = 0; i < 2; i++)
        {
            using var preview = await client.PostAsJsonAsync(Quick+"preview", new { code });
            Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
            Assert.True(preview.Headers.CacheControl!.NoStore);
            var contents = await preview.Content.ReadAsStringAsync();
            Assert.DoesNotContain("Private name", contents);
            Assert.DoesNotContain(pupil.StudentName, contents);
            Assert.DoesNotContain(workspace.ToString(), contents);
            Assert.DoesNotContain(pupil.StudentId.ToString(), contents);
            Assert.DoesNotContain(code, contents);
            Assert.True(JsonSerializer.Deserialize<JsonElement>(contents).GetProperty("canRegister").GetBoolean());
        }
        var registration = new StudentSignupRequest(code, "Do not replace", "Math.42", Password, true);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync(Quick+"register",
            registration with { Password = "short" })).StatusCode);
        using var response = await client.PostAsJsonAsync(Quick+"register", registration);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var result = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("accepted", result.GetProperty("status").GetString());
        var session = result.GetProperty("session").Deserialize<StudentSessionResponse>(JsonSerializerOptions.Web)!;
        Assert.Equal(pupil.StudentId, session.Student.Id);
        Assert.Equal("Synthetic pupil", session.Student.DisplayName);
        Assert.Equal(workspace, session.Student.WorkspaceId);
        Assert.Contains("httponly", response.Headers.GetValues("Set-Cookie").Single(), StringComparison.OrdinalIgnoreCase);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/student-sessions/current")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync(Quick+"register", registration)).StatusCode);

        var next = await QuickIssue(teacher, path, 4);
        Assert.Equal(HttpStatusCode.Conflict,
            (await client.PostAsJsonAsync(Quick+"register", registration with { Code = next, Login = "second" })).StatusCode);
        var credentials = new StudentLoginRequest("math.42", Password, true);
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await client.PostAsJsonAsync(LoginPath, credentials with { Password = "wrong.password" })).StatusCode);
        using var login = await client.PostAsJsonAsync(LoginPath, credentials);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var signedIn = (await login.Content.ReadFromJsonAsync<StudentSessionResponse>())!;
        Assert.Equal(session.Student.Id, signedIn.Student.Id);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", signedIn.AccessToken);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync(Quick+"accept", new { code = next })).StatusCode);
        using var legacy = await client.PostAsJsonAsync("/api/v1/student-sessions", new { workspace="quick-test", code=pupil.InviteCode });
        Assert.Equal(HttpStatusCode.Unauthorized, legacy.StatusCode);
        using var active = await prior.GetAsync("/api/v1/student-sessions/current");
        Assert.Equal(HttpStatusCode.OK, active.StatusCode);
        Assert.Equal(pupil.StudentId, (await active.Content.ReadFromJsonAsync<StudentSessionResponse>())!.Student.Id);
    }

    [Fact]
    public async Task QuickIndividualRejectsWrongPupilExpiredRotatedAndRevokedLinks()
    {
        await ResetAsync(factory);
        using var teacher = factory.CreateClient();
        var (_, program) = await QuickTeacher(teacher);
        var (_, path) = await QuickIndividual(teacher, program);
        var (other, _) = await QuickIndividual(teacher, program);
        using var client = factory.CreateClient();
        var old = await QuickIssue(teacher, path);
        var code = await QuickIssue(teacher, path, 2);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync(Quick+"preview", new { code = old })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync(Quick+"accept", new { code })).StatusCode);
        using var login = await client.PostAsJsonAsync("/api/v1/student-sessions", new { workspace="quick-test", code=other.InviteCode });
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
            (await login.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync(Quick+"accept", new { code })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await teacher.PostAsJsonAsync(path+"/revoke", new { expectedRevision=3 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync(Quick+"preview", new { code })).StatusCode);
        var expired = await QuickIssue(teacher, path, 4);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var item = await db.TeacherClasses.SingleAsync(x => x.InvitationStatus == "pending");
        item.InvitationExpiresAt = DateTimeOffset.UtcNow.AddMinutes(-1);
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync(Quick+"register",
            new StudentSignupRequest(expired, null, "math.42", Password))).StatusCode);
    }

    [Fact]
    public async Task QuickRegistrationEnforcesGroupCapacityApprovalTenantAndNoPartialEnrollment()
    {
        await ResetAsync(factory);
        using var teacher = factory.CreateClient();
        var (workspace, _) = await QuickTeacher(teacher);
        using var otherTeacher = factory.CreateClient();
        await QuickTeacher(otherTeacher, "quick-other");
        var code = await QuickGroup(teacher, false, 1);
        using var client = factory.CreateClient();

        var registration = new StudentSignupRequest(code, "Synthetic pupil", "math-42", Password, true);
        using var result = await client.PostAsJsonAsync(Quick+"register", registration);
        Assert.Equal(HttpStatusCode.OK, result.StatusCode);
        var enrolled = await result.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("pending", enrolled.GetProperty("status").GetString());
        var session = enrolled.GetProperty("session").Deserialize<StudentSessionResponse>(JsonSerializerOptions.Web)!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        using var again = await client.PostAsJsonAsync(Quick+"accept", new { code });
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.Equal("pending", (await again.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("status").GetString());
        using var full = await client.PostAsJsonAsync(Quick+"register", registration with { Login = "extra" });
        Assert.Equal(HttpStatusCode.Conflict, full.StatusCode);
        Assert.Equal("group_full", (await full.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("reason").GetString());

        var second = await QuickGroup(teacher, true, 3);
        using var taken = await client.PostAsJsonAsync(Quick+"register", registration with { Code = second, Login = "MATH-42" });
        Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
        Assert.Equal("login_taken", (await taken.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("reason").GetString());
        using var joined = await client.PostAsJsonAsync(Quick+"accept", new { code = second });
        Assert.Equal(HttpStatusCode.OK, joined.StatusCode);
        Assert.Equal("approved", (await joined.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("status").GetString());
        var foreign = await QuickGroup(otherTeacher, true, 3);
        using var mismatch = await client.PostAsJsonAsync(Quick+"accept", new { code = foreign });
        Assert.Equal(HttpStatusCode.Conflict, mismatch.StatusCode);
        Assert.Equal("wrong_account", (await mismatch.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("reason").GetString());

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Single(await db.WorkspaceStudentMemberships.ToListAsync());
        Assert.Single(await db.Students.ToListAsync());
        var memberships = await db.TeacherGroupEnrollments.ToListAsync();
        Assert.Equal(2, memberships.Count);
        Assert.All(memberships, e => Assert.Equal(workspace, e.WorkspaceId));
        Assert.Single(memberships, e => e.IsApproved);
        Assert.Single(memberships, e => !e.IsApproved);
    }

    [Fact]
    public async Task QuickOneTimeLinkOnlyCreatesOneLoginInARace()
    {
        await ResetAsync(factory);
        using var teacher = factory.CreateClient();
        var (_, program) = await QuickTeacher(teacher);
        var (_, path) = await QuickIndividual(teacher, program);
        var code = await QuickIssue(teacher, path);
        using var a = factory.CreateClient();
        using var b = factory.CreateClient();
        var results = await Task.WhenAll(
            a.PostAsJsonAsync(Quick+"register", new StudentSignupRequest(code, null, "math-1", Password)),
            b.PostAsJsonAsync(Quick+"register", new StudentSignupRequest(code, null, "math-2", Password)));
        Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
        Assert.Single(results, r => r.StatusCode is HttpStatusCode.Conflict or HttpStatusCode.NotFound);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(1, await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."StudentLogins"
            """).SingleAsync());
        Assert.Equal("accepted", (await db.TeacherClasses.SingleAsync()).InvitationStatus);
    }

    [Fact]
    public async Task QuickGroupBindsProgramsAtIssueWithoutChangingRevisionOnInvalidChoice()
    {
        await ResetAsync(factory);
        using var teacher = factory.CreateClient();
        var (workspace, program) = await QuickTeacher(teacher);
        using var foreignTeacher = factory.CreateClient();
        var (_, foreign) = await QuickTeacher(foreignTeacher, "other-quick");
        await SeedStudentAsync(factory, workspace, "Second program", true);
        using var created = await teacher.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(), "Math"));
        var group = (await created.Content.ReadFromJsonAsync<TeacherGroupClassView>())!;
        var path = $"/api/v1/teacher/groups/{group.Id}/invitation";
        foreach (var programId in new Guid?[] { null, foreign })
        {
            using var refused = await teacher.PostAsJsonAsync(path, new { expectedRevision=1, quickLink=true, programId });
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
            Assert.Equal("program_required", (await refused.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("reason").GetString());
        }
        using var issue = await teacher.PostAsJsonAsync(path, new { expectedRevision=1, quickLink=true, programId=program });
        Assert.Equal(HttpStatusCode.OK, issue.StatusCode);
        var link = (await issue.Content.ReadFromJsonAsync<ClassInviteIssueResponse>())!;
        Assert.Equal(2, link.Revision);
        using var pupil = factory.CreateClient();
        using var joined = await pupil.PostAsJsonAsync(Quick+"register",
            new StudentSignupRequest(link.Code, "New pupil", "math-3", Password));
        Assert.Equal(HttpStatusCode.OK, joined.StatusCode);
        var result = await joined.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("approved", result.GetProperty("status").GetString());
        var session = result.GetProperty("session").Deserialize<StudentSessionResponse>(JsonSerializerOptions.Web)!;
        Assert.Equal("SYNTHETIC", session.Student.ProgramId);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var user = await db.WorkspaceStudentMemberships.SingleAsync(x => x.StudentId == session.Student.Id);
        Assert.Equal(program, user.ProgramId);
        user.IsActive = false;
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await pupil.PostAsJsonAsync(LoginPath, new StudentLoginRequest("math-3", Password))).StatusCode);
        pupil.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await pupil.PostAsJsonAsync(Quick+"accept", new { code=link.Code })).StatusCode);
    }

    [Fact]
    public async Task QuickPreviewIsNotAPasswordAttemptAndRevokedTeacherCannotLeaveAnActiveGrant()
    {
        await ResetAsync(factory);
        using var teacher = factory.CreateClient();
        var (workspace, program) = await QuickTeacher(teacher);
        var (_, path) = await QuickIndividual(teacher, program);
        var code = await QuickIssue(teacher, path);
        using var isolated = new ApiFactory(rateLimit: 1);
        using var pupil = isolated.CreateClient();
        for (var i = 0; i < 6; i++)
            Assert.Equal(HttpStatusCode.OK, (await pupil.PostAsJsonAsync(Quick+"preview", new { code })).StatusCode);
        var login = new StudentLoginRequest("workbook", Password);
        Assert.Equal(HttpStatusCode.Unauthorized, (await pupil.PostAsJsonAsync(LoginPath, login)).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await pupil.PostAsJsonAsync(LoginPath, login)).StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var owner = await db.WorkspaceMemberships.SingleAsync(x => x.WorkspaceId == workspace);
        owner.IsActive = false;
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await pupil.PostAsJsonAsync(Quick+"preview", new { code })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await pupil.PostAsJsonAsync(Quick+"register", new StudentSignupRequest(code, null, login.Login, login.Password))).StatusCode);
    }

    [Fact]
    public async Task QuickPersonalGroupLinkTargetsOneEnrollmentWithoutRotatingSharedLinkOrDuplicatingThePupil()
    {
        await ResetAsync(factory);
        using var teacher = factory.CreateClient();
        var (workspace, _) = await QuickTeacher(teacher);
        var member = await SeedStudentAsync(factory, workspace, "Existing pupil", true);
        var other = await SeedStudentAsync(factory, workspace, "Not enrolled", true);
        await SeedHistoryAsync(factory, workspace, [member]);
        using var created = await teacher.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(), "Group containing private name", [member], Capacity: 1));
        var group = (await created.Content.ReadFromJsonAsync<TeacherGroupClassView>())!;
        var path = $"/api/v1/teacher/groups/{group.Id}/invitation";
        var general = await QuickIssue(teacher, path);
        var request = new TeacherInvitationRequest(2, QuickLink: true, MembershipId: member);
        using var invalid = await teacher.PostAsJsonAsync(path, request with { MembershipId = other });
        Assert.Equal(HttpStatusCode.NotFound, invalid.StatusCode);
        async Task<string> Personal()
        {
            using var issue = await teacher.PostAsJsonAsync(path, request);
            Assert.Equal(HttpStatusCode.OK, issue.StatusCode);
            var grant = (await issue.Content.ReadFromJsonAsync<ClassInviteIssueResponse>())!;
            Assert.Equal(2, grant.Revision);
            return grant.Code;
        }

        using var client = factory.CreateClient();
        var first = await Personal();
        var second = await Personal();
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync(Quick+"preview", new { code=first })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await teacher.PostAsJsonAsync(path+"/revoke", request)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync(Quick+"preview", new { code=second })).StatusCode);
        var code = await Personal();
        using var preview = await client.PostAsJsonAsync(Quick+"preview", new { code });
        var card = await preview.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(card.GetProperty("personal").GetBoolean());
        Assert.False(card.GetProperty("full").GetBoolean());
        Assert.True(card.GetProperty("canRegister").GetBoolean());
        Assert.Equal("Групповой класс", card.GetProperty("title").GetString());
        var registration = new StudentSignupRequest(code, null, "math-legacy", Password);
        using var done = await client.PostAsJsonAsync(Quick+"register", registration);
        Assert.Equal(HttpStatusCode.OK, done.StatusCode);
        var result = await done.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("approved", result.GetProperty("status").GetString());
        Assert.Equal(group.Id, result.GetProperty("classId").GetGuid());
        var session = result.GetProperty("session").Deserialize<StudentSessionResponse>(JsonSerializerOptions.Web)!;
        Assert.Equal("Existing pupil", session.Student.DisplayName);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync(Quick+"preview", new { code })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync(Quick+"preview", new { code=general })).StatusCode);
        var again = await Personal();
        Assert.Equal(HttpStatusCode.Conflict,
            (await client.PostAsJsonAsync(Quick+"register", registration with { Code = again, Login = "alternate" })).StatusCode);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync(Quick+"accept", new { code=again })).StatusCode);

        var archived = await Personal();
        var baseRoute = $"/api/v1/teacher/groups/{group.Id}";
        Assert.Equal(HttpStatusCode.OK, (await teacher.PostAsJsonAsync(baseRoute+"/archive", new { expectedRevision=2 })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await teacher.PostAsJsonAsync(baseRoute+"/restore", new { expectedRevision=3 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync(Quick+"preview", new { code=archived })).StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(2, await db.Students.CountAsync());
        var enrollment = await db.TeacherGroupEnrollments.SingleAsync();
        Assert.Equal(member, enrollment.MembershipId);
        Assert.Equal(session.Student.Id, enrollment.StudentId);
        Assert.True(await db.LessonParticipants.AnyAsync(x => x.MembershipId == member));
    }

    [Fact]
    public async Task QuickMigrationPreservesEarlierMembershipCredentialsAndHistory()
    {
        await ResetAsync(factory);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var migrator = db.Database.GetService<Microsoft.EntityFrameworkCore.Migrations.IMigrator>();
        await migrator.MigrateAsync("20261205220000_WorkspaceAccessActivationReceipts");
        Guid member;
        byte[] before;
        try
        {
            var owner = await SeedAsync(factory, "old-pupils", "old-pupils@example.invalid", "owner");
            member = await SeedStudentAsync(factory, owner.WorkspaceId, "Before upgrade", true);
            await SeedHistoryAsync(factory, owner.WorkspaceId, [member]);
            before = await db.WorkspaceStudentMemberships.AsNoTracking().Where(m => m.Id == member)
                .Select(m => m.CodeHash).SingleAsync();
        }
        finally { await migrator.MigrateAsync(); }
        var after = await db.WorkspaceStudentMemberships.AsNoTracking().SingleAsync(m => m.Id == member);
        Assert.Equal(before, after.CodeHash);
        Assert.True(await db.LessonParticipants.AnyAsync(x => x.MembershipId == member));
        Assert.True(await db.SubscriptionSnapshots.AnyAsync(x => x.MembershipId == member));
        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
    }
}
