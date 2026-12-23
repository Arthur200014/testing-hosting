using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Npgsql;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task StudentUpcomingLessonsReturnsOnlyOwnAuthorizedFutureParticipantsAndNoPrivateFields()
    {
        await ResetAsync(factory);
        var north = await SeedAsync(factory, "upcoming-north", "upcoming-north@example.invalid", "owner");
        var south = await SeedAsync(factory, "upcoming-south", "upcoming-south@example.invalid", "owner");
        var first = await SeedStudentAsync(factory, north.WorkspaceId, "Upcoming first", true);
        var second = await SeedStudentAsync(factory, north.WorkspaceId, "Upcoming peer sensitive", true);
        var foreign = await SeedStudentAsync(factory, south.WorkspaceId, "Upcoming foreign sensitive", true);
        var otherProgram = await SeedProgramAsync(factory, north.WorkspaceId);
        var now = DateTimeOffset.FromUnixTimeMilliseconds(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        var start = now.AddDays(1);
        var end = start.AddDays(5);
        var allowed = new List<Guid>();
        var groupId = Guid.Empty;
        var ownClassId = Guid.Empty;
        var alternateMember = Guid.Empty;

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var own = await db.WorkspaceStudentMemberships.SingleAsync(m => m.Id == first);
            var peer = await db.WorkspaceStudentMemberships.SingleAsync(m => m.Id == second);
            var remote = await db.WorkspaceStudentMemberships.SingleAsync(m => m.Id == foreign);
            SetCode(scope.ServiceProvider, own, "upcoming-north", "UPCOMING-FIRST-2026");
            SetCode(scope.ServiceProvider, peer, "upcoming-north", "UPCOMING-PEER-2026");
            SetCode(scope.ServiceProvider, remote, "upcoming-south", "UPCOMING-FOREIGN-2026");
            var alternate = new WorkspaceStudentMembership
            {
                Id = Guid.NewGuid(), WorkspaceId = own.WorkspaceId,
                Student = new Student { Id = Guid.NewGuid(), DisplayName = "Upcoming alternative program" },
                ProgramId = otherProgram, CodeHash = System.Security.Cryptography.SHA256.HashData(Guid.NewGuid().ToByteArray()),
                IsActive = true
            };
            alternate.StudentId = alternate.Student.Id;
            alternateMember = alternate.Id;
            db.WorkspaceStudentMemberships.Add(alternate);
            TeacherClass Individual(WorkspaceStudentMembership member, string title, bool archived = false)
            {
                var row = new TeacherClass
                {
                    Id = Guid.NewGuid(), WorkspaceId = member.WorkspaceId, RequestId = Guid.NewGuid(),
                    StudentMembershipId = member.Id, StudentId = member.StudentId, Title = title,
                    Description = "PRIVATE CLASS NOTES", PriceAmount = 9999, PriceCurrency = "RUB",
                    PriceBasis = "lesson", IsArchived = archived
                };
                db.TeacherClasses.Add(row);
                return row;
            }
            TeacherGroupClass Group(string title, bool approved, bool archived = false, bool enrolled = true)
            {
                var row = new TeacherGroupClass
                {
                    Id = Guid.NewGuid(), WorkspaceId = own.WorkspaceId, RequestId = Guid.NewGuid(),
                    Title = title, Description = "PRIVATE GROUP NOTES", IsArchived = archived
                };
                db.TeacherGroupClasses.Add(row);
                if (enrolled)
                    db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment
                    {
                        Id = Guid.NewGuid(), WorkspaceId = own.WorkspaceId, GroupClassId = row.Id,
                        MembershipId = own.Id, StudentId = own.StudentId, IsApproved = approved
                    });
                return row;
            }
            Lesson LessonAt(WorkspaceStudentMembership member, DateTimeOffset at, Guid? individual, Guid? group,
                string state = "Unknown", bool completed = false, int duration = 45)
            {
                var lesson = new Lesson
                {
                    Id = Guid.NewGuid(), WorkspaceId = member.WorkspaceId, LegacyLessonId = Guid.NewGuid().ToString(),
                    Title = "PRIVATE LESSON TITLE", Description = "PRIVATE LESSON DESCRIPTION", LessonAt = at,
                    CreatedAt = now, IndividualClassId = individual, GroupClassId = group,
                    CompletedAt = completed ? now : null
                };
                db.Lessons.Add(lesson);
                db.LessonParticipants.Add(Participant(lesson, member, state, duration));
                return lesson;
            }
            LessonParticipant Participant(Lesson lesson, WorkspaceStudentMembership member, string state, int duration) => new()
            {
                Id = Guid.NewGuid(), WorkspaceId = member.WorkspaceId, LessonId = lesson.Id,
                MembershipId = member.Id, StudentId = member.StudentId, ProgramId = member.ProgramId,
                DurationMinutes = duration, AttendanceStatus = state, CreatedAt = now,
                TaskNumbers = "PRIVATE TASKS", TopicComment = "PRIVATE TOPIC COMMENT", Feedback = "PRIVATE FEEDBACK"
            };
            var ownClass = Individual(own, "Authorized individual");
            ownClassId = ownClass.Id;
            var peerClass = Individual(peer, "PRIVATE OTHER CLASS");
            var remoteClass = Individual(remote, "PRIVATE FOREIGN CLASS");
            var alternateClass = Individual(alternate, "PRIVATE OTHER PROGRAM CLASS");
            var archivedClass = Individual(own, "PRIVATE ARCHIVED CLASS", true);
            var group = Group("Authorized group", true);
            groupId = group.Id;
            db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment
            {
                Id = Guid.NewGuid(), WorkspaceId = own.WorkspaceId, GroupClassId = group.Id,
                MembershipId = peer.Id, StudentId = peer.StudentId, IsApproved = true
            });
            var pendingGroup = Group("PRIVATE UNAPPROVED GROUP", false);
            var archivedGroup = Group("PRIVATE ARCHIVED GROUP", true, archived: true);
            var removedGroup = Group("PRIVATE REMOVED GROUP", false, enrolled: false);

            // Lower boundary inclusive; future own group's duration must not use a peer's.
            allowed.Add(LessonAt(own, start, ownClass.Id, null).Id);
            var shared = LessonAt(own, start.AddHours(1), null, group.Id, duration: 50);
            allowed.Add(shared.Id);
            db.LessonParticipants.Add(Participant(shared, peer, "Unknown", 120));
            LessonAt(peer, start.AddHours(2), peerClass.Id, null);
            LessonAt(remote, start.AddHours(3), remoteClass.Id, null);
            LessonAt(alternate, start.AddHours(4), alternateClass.Id, null);
            LessonAt(own, start.AddHours(5), peerClass.Id, null); // wrong class even with own participant
            LessonAt(peer, start.AddHours(6), ownClass.Id, null); // own class cannot imply own participation
            LessonAt(own, start.AddHours(7), archivedClass.Id, null);
            LessonAt(own, start.AddHours(8), null, pendingGroup.Id);
            LessonAt(own, start.AddHours(9), null, archivedGroup.Id);
            LessonAt(own, start.AddHours(10), null, removedGroup.Id);
            LessonAt(own, start.AddHours(11), null, null); // unlinked imported history
            LessonAt(own, start.AddHours(12), ownClass.Id, null, "Canceled");
            LessonAt(own, start.AddHours(13), ownClass.Id, null, "Cancelled");
            LessonAt(own, start.AddHours(14), ownClass.Id, null, "Rescheduled");
            LessonAt(own, start.AddHours(15), ownClass.Id, null, "Absent");
            LessonAt(own, start.AddHours(16), ownClass.Id, null, completed: true);
            LessonAt(own, now.AddMinutes(-60), ownClass.Id, null); // past incomplete
            LessonAt(own, start.AddMinutes(-1), ownClass.Id, null);
            LessonAt(own, end, ownClass.Id, null); // upper boundary exclusive
            await db.SaveChangesAsync();
        }

        using var client = factory.CreateClient();
        var path = UpcomingRange(start, end);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(path)).StatusCode);
        var ownerLogin = (await (await LoginAsync(client, "upcoming-north", "upcoming-north@example.invalid", Password))
            .Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", ownerLogin.AccessToken);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(path)).StatusCode);
        var direct = await UpcomingStudentToken(client, "upcoming-north", "UPCOMING-FIRST-2026", persistent: false);
        Use(direct);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(path)).StatusCode);
        var ownToken = await UpcomingStudentToken(client, "upcoming-north", "UPCOMING-FIRST-2026");
        Use(ownToken);
        var response = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var cacheControl = response.Headers.CacheControl;
        Assert.True(cacheControl is { NoStore: true, Private: true });
        var text = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("PRIVATE", text);
        Assert.DoesNotContain("Upcoming peer sensitive", text);
        Assert.DoesNotContain("price", text, StringComparison.OrdinalIgnoreCase);
        var json = JsonDocument.Parse(text).RootElement;
        var rows = json.GetProperty("items").EnumerateArray().ToArray();
        Assert.Equal(allowed, rows.Select(x => x.GetProperty("lessonId").GetGuid()).ToList());
        Assert.Equal(new[] { "classId", "classKind", "classTitle", "durationMinutes", "lessonAt", "lessonId" },
            rows[1].EnumerateObject().Select(x => x.Name).Order().ToArray());
        Assert.Equal(50, rows[1].GetProperty("durationMinutes").GetInt32());
        Assert.Equal(groupId, rows[1].GetProperty("classId").GetGuid());
        Assert.False(json.GetProperty("hasMore").GetBoolean());
        Assert.Equal(100, json.GetProperty("limit").GetInt32());

        // Width, explicit offset, ambiguous or identity override parameters fail closed.
        foreach (var invalid in new[]
        {
            "/api/v1/student/lessons?from=2026-01-01",
            "/api/v1/student/lessons?from=2026-01-01T10:00:00&to=2026-01-02T10:00:00",
            UpcomingRange(start, start), UpcomingRange(start, start.AddDays(32)),
            path + "&from=" + Uri.EscapeDataString(start.ToString("O")),
            path + "&membershipId=" + second,
            path + "&workspaceId=" + south.WorkspaceId
        })
            Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync(invalid)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/student/lessons")).StatusCode);

        Use(await UpcomingStudentToken(client, "upcoming-south", "UPCOMING-FOREIGN-2026"));
        var remoteResult = await client.GetFromJsonAsync<JsonElement>(path);
        Assert.DoesNotContain(remoteResult.GetProperty("items").EnumerateArray(), r => allowed.Contains(r.GetProperty("lessonId").GetGuid()));
        Use(await UpcomingStudentToken(client, "upcoming-north", "UPCOMING-PEER-2026"));
        var peerResult = await client.GetFromJsonAsync<JsonElement>(path);
        var peerShared = Assert.Single(peerResult.GetProperty("items").EnumerateArray(), r => r.GetProperty("lessonId").GetGuid() == allowed[1]);
        Assert.Equal(120, peerShared.GetProperty("durationMinutes").GetInt32());
        Assert.DoesNotContain(peerResult.GetProperty("items").EnumerateArray(), r => r.GetProperty("lessonId").GetGuid() == allowed[0]);

        // Class scope must be current, independent of the still-valid browser session.
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            (await db.TeacherClasses.SingleAsync(c => c.Id == ownClassId)).IsArchived = true;
            (await db.TeacherGroupEnrollments.SingleAsync(e => e.GroupClassId == groupId && e.MembershipId == first)).IsApproved = false;
            await db.SaveChangesAsync();
        }
        Use(ownToken);
        Assert.Empty((await client.GetFromJsonAsync<JsonElement>(path)).GetProperty("items").EnumerateArray());

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var membership = await db.WorkspaceStudentMemberships.SingleAsync(m => m.Id == first);
            membership.IsActive = false;
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(path)).StatusCode);
        void Use(string token) => client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        Assert.NotEqual(first, alternateMember);
    }

    [Fact]
    public async Task StudentUpcomingLessonsIsBoundedStableAndRevokesWithCredentialOrBrowserSession()
    {
        await ResetAsync(factory);
        var owner = await SeedAsync(factory, "upcoming-cap", "upcoming-cap@example.invalid", "owner");
        var memberId = await SeedStudentAsync(factory, owner.WorkspaceId, "Upcoming cap", true);
        var start = DateTimeOffset.UtcNow.AddDays(1);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member = await db.WorkspaceStudentMemberships.SingleAsync(m => m.Id == memberId);
            SetCode(scope.ServiceProvider, member, "upcoming-cap", "UPCOMING-CAP-2026");
            var cls = new TeacherClass
            {
                Id = Guid.NewGuid(), WorkspaceId = member.WorkspaceId, RequestId = Guid.NewGuid(),
                StudentMembershipId = member.Id, StudentId = member.StudentId, Title = "Cap class"
            };
            db.TeacherClasses.Add(cls);
            for (var index = 0; index < 103; index++)
            {
                var lesson = new Lesson
                {
                    Id = Guid.NewGuid(), WorkspaceId = member.WorkspaceId, LegacyLessonId = Guid.NewGuid().ToString(),
                    IndividualClassId = cls.Id, LessonAt = start.AddMinutes(index / 2), CreatedAt = DateTimeOffset.UtcNow
                };
                db.Lessons.Add(lesson);
                db.LessonParticipants.Add(new LessonParticipant
                {
                    Id = Guid.NewGuid(), WorkspaceId = member.WorkspaceId, LessonId = lesson.Id,
                    MembershipId = member.Id, StudentId = member.StudentId, ProgramId = member.ProgramId,
                    AttendanceStatus = "Unknown", DurationMinutes = 60, CreatedAt = DateTimeOffset.UtcNow
                });
            }
            await db.SaveChangesAsync();
        }
        using var client = factory.CreateClient();
        var originalToken = await UpcomingStudentToken(client, "upcoming-cap", "UPCOMING-CAP-2026");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", originalToken);
        var path = UpcomingRange(start.AddMinutes(-1), start.AddDays(1));
        var one = (await client.GetFromJsonAsync<JsonElement>(path));
        var two = (await client.GetFromJsonAsync<JsonElement>(path));
        Assert.True(one.GetProperty("hasMore").GetBoolean());
        var first = one.GetProperty("items").EnumerateArray().ToArray();
        Assert.Equal(100, first.Length);
        Assert.Equal(first.Select(x => x.GetProperty("lessonId").GetGuid()), two.GetProperty("items").EnumerateArray().Select(x => x.GetProperty("lessonId").GetGuid()));
        Assert.Equal(first.Select(x => x.GetProperty("lessonAt").GetDateTimeOffset()).Order(),
            first.Select(x => x.GetProperty("lessonAt").GetDateTimeOffset()));

        // Verify no mutation by read and deny revoked session even though credential is unchanged.
        var sessionId = Guid.Parse(new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(originalToken).Id);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(103, await db.Lessons.CountAsync(l => l.WorkspaceId == owner.WorkspaceId));
            Assert.Equal(103, await db.LessonParticipants.CountAsync(p => p.MembershipId == memberId));
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."StudentBrowserSessions" SET "RevokedAt"=now() WHERE "Id"={sessionId}
                """);
        }
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(path)).StatusCode);

        var freshToken = await UpcomingStudentToken(client, "upcoming-cap", "UPCOMING-CAP-2026");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", freshToken);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync(path)).StatusCode);
        // A still-bound token must fail if the program, student or workspace is disabled.
        foreach (var target in new[] { "program", "student", "workspace" })
        {
            await SetActive(target, false);
            Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(path)).StatusCode);
            await SetActive(target, true);
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync(path)).StatusCode);
        }
        async Task SetActive(string target, bool value)
        {
            await using var scope = factory.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var membership = await db.WorkspaceStudentMemberships.Include(x => x.Program)
                .Include(x => x.Student).Include(x => x.Workspace).SingleAsync(m => m.Id == memberId);
            if (target == "program") membership.Program.IsActive = value;
            else if (target == "student") membership.Student.IsActive = value;
            else membership.Workspace.IsActive = value;
            await db.SaveChangesAsync();
        }
        // Deterministically revoke an otherwise valid browser session after the
        // actual schedule SQL has executed, before the HTTP response is formed.
        var freshSessionId = Guid.Parse(new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(freshToken).Id);
        var midRead = new UpcomingRevocationProbe(freshSessionId);
        using (var interceptedHost = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<PlatformDbContext>((_, options) => options.AddInterceptors(midRead)))))
        using (var intercepted = interceptedHost.CreateClient())
        {
            intercepted.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", freshToken);
            Assert.Equal(HttpStatusCode.Forbidden, (await intercepted.GetAsync(path)).StatusCode);
            Assert.Equal(1, midRead.Revoked);
        }
        freshToken = await UpcomingStudentToken(client, "upcoming-cap", "UPCOMING-CAP-2026");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", freshToken);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member = await db.WorkspaceStudentMemberships.SingleAsync(m => m.Id == memberId);
            SetCode(scope.ServiceProvider, member, "upcoming-cap", "UPCOMING-CHANGED-2026");
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(path)).StatusCode);
    }

    private sealed class UpcomingRevocationProbe(Guid sessionId) : DbCommandInterceptor
    {
        private int revoked;
        internal int Revoked => Volatile.Read(ref revoked);

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(DbCommand command,
            CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("student-upcoming-lessons", StringComparison.Ordinal) &&
                Interlocked.CompareExchange(ref revoked, 1, 0) == 0)
            {
                // Same test-only database configured by ApiFactory; separate
                // connection avoids issuing a mutation on the open EF reader.
                var connectionString = Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
                    ?? throw new InvalidOperationException("Synthetic test database required.");
                await using var connection = new NpgsqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var update = new NpgsqlCommand(
                    "UPDATE platform.\"StudentBrowserSessions\" SET \"RevokedAt\"=now() WHERE \"Id\"=@id", connection);
                update.Parameters.AddWithValue("id", sessionId);
                Assert.Equal(1, await update.ExecuteNonQueryAsync(cancellationToken));
            }
            return result;
        }
    }

    private static void SetCode(IServiceProvider services, WorkspaceStudentMembership member, string workspace, string code)
    {
        var hasher = services.GetRequiredService<IStudentCodeHasher>();
        Assert.True(hasher.TryNormalizeWorkspace(workspace, out var slug));
        Assert.True(hasher.TryNormalizeCode(code, out var normalized));
        member.CodeHash = hasher.Hash(slug, normalized);
    }

    private static string UpcomingRange(DateTimeOffset from, DateTimeOffset to) =>
        "/api/v1/student/lessons?from=" + Uri.EscapeDataString(from.ToString("O")) +
        "&to=" + Uri.EscapeDataString(to.ToString("O"));

    private static async Task<string> UpcomingStudentToken(HttpClient client, string workspace, string code, bool persistent = true)
    {
        client.DefaultRequestHeaders.Authorization = null;
        using var response = await client.PostAsJsonAsync("/api/v1/student-sessions", new { workspace, code, persistent });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
    }
}
