using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.VideoConferencing;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa08SyntheticTeacherSeedTests
{
    private const string Origin = StagingCallStoreOperator.PilotOrigin;
    private const string TestDatabase = "platform_tests";
    private const string ExampleEmail = "sa08-pilot-0123456789abcdef0123456789abcdef@qa.invalid";
    private const string Password = "Only-synthetic-password-used-in-unit-tests!";

    [Fact]
    public void ReadAdmissionAcceptsOnlyMatchingStagingScopeWithVerifiedPrivateTransport()
    {
        const string prefix = Sa08SyntheticTeacherSeed.ConfigurationPrefix;
        const string connectionKey = "Database:ConnectionString";
        const string expectedDbKey = prefix + "ExpectedAppDatabase";
        var settings = new Dictionary<string, string?>
        {
            ["StagingPilotGate:Enabled"] = "true",
            ["StagingPilotGate:Origin"] = Origin,
            ["StagingPilotGate:AccessSecret"] = new string('A', 64),
            ["Cors:AllowedOrigins:0"] = Origin,
            [expectedDbKey] = TestDatabase,
            [prefix + "Email"] = ExampleEmail,
            [connectionKey] = "Host=10.1.2.3;Database=platform_tests;Username=fixture;Password=isolated-fixture-15379Only!;SSL Mode=VerifyFull"
        };

        (string Connection, string Database, string Email) Admission(string environment, string? key = null, string? value = null)
        {
            var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = environment });
            var values = new Dictionary<string, string?>(settings);
            if (key is not null) values[key] = value;
            if (key == "StagingPilotGate:Origin") values["Cors:AllowedOrigins:0"] = value;
            builder.Configuration.AddInMemoryCollection(values);
            return Sa08SyntheticTeacherSeed.ReadAdmission(builder.Environment, builder.Configuration);
        }

        var scope = Admission("Staging");
        Assert.Equal(TestDatabase, scope.Database);
        Assert.Equal(ExampleEmail, scope.Email);
        Assert.Throws<InvalidOperationException>(() => Admission("Production"));
        Assert.Throws<InvalidOperationException>(() => Admission("Staging", "StagingPilotGate:Origin",
            "https://other-stand-seed.twc1.net"));
        Assert.Throws<InvalidOperationException>(() => Admission("Staging", expectedDbKey, "wrong_database"));
        Assert.Throws<InvalidOperationException>(() => Admission("Staging", prefix + "Email", "real@example.com"));
        Assert.Throws<InvalidOperationException>(() => Admission("Staging", connectionKey,
            settings[connectionKey]!.Replace("VerifyFull", "Require", StringComparison.Ordinal)));
        Assert.Throws<InvalidOperationException>(() => Admission("Staging", connectionKey,
            settings[connectionKey]!.Replace("10.1.2.3", "203.0.113.1", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task IsolatedPostgresSeedSupportsOrdinaryOwnerInvitePupilAndExactLesson()
    {
        using var factory = new ApiFactory();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var fixtureDb = db.Database.GetDbConnection().Database;
        Assert.Contains(fixtureDb, new[] { TestDatabase, "tas_board_test" });
        await db.Database.MigrateAsync();
        var email = $"sa08-pilot-{Guid.NewGuid():N}@qa.invalid";
        await Assert.ThrowsAsync<InvalidOperationException>(() => Sa08SyntheticTeacherSeed.SeedAsync(
            db, "wrong_database", email, Password, default));
        Assert.False(await db.TeacherUsers.AnyAsync(x => x.Email == email));
        var workspaceId = await Sa08SyntheticTeacherSeed.SeedAsync(db, fixtureDb, email, Password, default);
        Assert.NotEqual(Guid.Empty, workspaceId);
        Assert.Single(await db.WorkspaceMemberships.Where(x => x.WorkspaceId == workspaceId).ToArrayAsync());
        Assert.Equal("GENERAL", Assert.Single(await db.Programs.Where(x => x.WorkspaceId == workspaceId).ToArrayAsync()).Code);

        using var client = factory.CreateClient();
        using var response = await client.PostAsJsonAsync("/api/v1/teacher-sessions", new { email, password = Password });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var login = (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
        Assert.Equal(workspaceId, login.WorkspaceId);
        Assert.Equal("owner", login.WorkspaceRole);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.AccessToken);
        using var groupResponse = await client.PostAsJsonAsync("/api/v1/teacher/groups",
            new { requestId = Guid.NewGuid(), title = "SA08 synthetic group", capacity = 4, autoApproveInvites = true });
        Assert.Equal(HttpStatusCode.Created, groupResponse.StatusCode);
        var group = (await groupResponse.Content.ReadFromJsonAsync<TeacherGroupClassView>())!;
        using var inviteResponse = await client.PostAsJsonAsync($"/api/v1/teacher/groups/{group.Id:D}/invitation",
            new { expectedRevision = group.Revision, quickLink = true });
        Assert.Equal(HttpStatusCode.OK, inviteResponse.StatusCode);
        var invite = await inviteResponse.Content.ReadFromJsonAsync<JsonElement>();
        var inviteCode = invite.GetProperty("code").GetString();
        Assert.NotEmpty(inviteCode!);

        using var pupilClient = factory.CreateClient();
        var pupilLogin = $"sa08-{Guid.NewGuid():N}"[..20];
        using var registration = await pupilClient.PostAsJsonAsync("/api/v1/student-invitations/register",
            new { code = inviteCode, displayName = "SA08 synthetic pupil", login = pupilLogin, password = Password });
        Assert.Equal(HttpStatusCode.OK, registration.StatusCode);
        Assert.Equal("approved", (await registration.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("status").GetString());
        using var pupilResponse = await pupilClient.PostAsJsonAsync("/api/v1/student-sessions/login",
            new { login = pupilLogin, password = Password });
        Assert.Equal(HttpStatusCode.OK, pupilResponse.StatusCode);
        var pupil = (await pupilResponse.Content.ReadFromJsonAsync<StudentSessionResponse>())!;
        Assert.Equal(workspaceId, pupil.Student.WorkspaceId);
        var membership = await db.WorkspaceStudentMemberships.SingleAsync(x =>
            x.WorkspaceId == workspaceId && x.StudentId == pupil.Student.Id);
        using var lessonResponse = await client.PostAsJsonAsync("/api/v1/teacher/lessons",
            new
            {
                requestId = Guid.NewGuid(), lessonAt = DateTimeOffset.UtcNow.AddHours(1), groupClassId = group.Id,
                title = "SA08 synthetic lesson",
                participants = new[] { new { membershipId = membership.Id, durationMinutes = 60, attendanceStatus = "Unknown" } }
            });
        Assert.Equal(HttpStatusCode.Created, lessonResponse.StatusCode);
        var lesson = (await lessonResponse.Content.ReadFromJsonAsync<TeacherLessonWriteResponse>())!;
        Assert.NotEqual(Guid.Empty, lesson.LessonId);
        Assert.Equal(1, lesson.ParticipantCount);
        Assert.Equal(membership.Id, (await db.Lessons.Include(x => x.Participants)
            .SingleAsync(x => x.Id == lesson.LessonId && x.WorkspaceId == workspaceId)).Participants.Single().MembershipId);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Sa08SyntheticTeacherSeed.SeedAsync(
            db, fixtureDb, email, Password, default));
        Assert.Equal(1, await db.TeacherUsers.CountAsync(x => x.Email == email));
    }
}
