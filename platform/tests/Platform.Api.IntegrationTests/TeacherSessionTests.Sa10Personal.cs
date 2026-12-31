using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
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
    public async Task Sa10StudioPersonalAssignmentPinsVersionAndFencesPrivateAttempts()
    {
        RequireHttpWriteTestDatabase();
        await ResetAsync(factory);
        const string northSlug = "sa10-personal-north";
        const string southSlug = "sa10-personal-south";
        const string northMail = northSlug + "@example.invalid";
        const string southMail = southSlug + "@example.invalid";
        var north = await SeedAsync(factory, northSlug, northMail, "owner");
        var south = await SeedAsync(factory, southSlug, southMail, "owner");
        var one = await SeedStudentAsync(factory, north.WorkspaceId, "Studio first", true);
        var two = await SeedStudentAsync(factory, north.WorkspaceId, "Studio classmate", true);
        var foreign = await SeedStudentAsync(factory, south.WorkspaceId, "Studio elsewhere", true);
        var group = Guid.NewGuid();
        var otherGroup = Guid.NewGuid();
        var lesson = Guid.NewGuid();
        var otherLesson = Guid.NewGuid();
        const string codeOne = "STUDIO-PERSONAL-ONE";
        const string codeTwo = "STUDIO-PERSONAL-TWO";
        const string codeForeign = "STUDIO-PERSONAL-FOREIGN";
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            db.TeacherGroupClasses.AddRange(
                new TeacherGroupClass { Id = group, WorkspaceId = north.WorkspaceId, RequestId = Guid.NewGuid(), Title = "Studio approved group" },
                new TeacherGroupClass { Id = otherGroup, WorkspaceId = north.WorkspaceId, RequestId = Guid.NewGuid(), Title = "Studio different group" });
            foreach (var (memberId, code, workspace) in new[] { (one, codeOne, northSlug), (two, codeTwo, northSlug), (foreign, codeForeign, southSlug) })
            {
                var member = await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == memberId);
                Assert.True(hasher.TryNormalizeWorkspace(workspace, out var slug));
                Assert.True(hasher.TryNormalizeCode(code, out var normalized));
                member.CodeHash = hasher.Hash(slug, normalized);
                if (workspace == northSlug)
                    db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment
                    {
                        Id = Guid.NewGuid(), WorkspaceId = north.WorkspaceId, GroupClassId = group,
                        MembershipId = member.Id, StudentId = member.StudentId
                    });
                if (memberId == one)
                    db.LessonParticipants.Add(new LessonParticipant
                    {
                        Id = Guid.NewGuid(), WorkspaceId = north.WorkspaceId, LessonId = lesson, MembershipId = member.Id,
                        StudentId = member.StudentId, ProgramId = member.ProgramId, DurationMinutes = 60,
                        AttendanceStatus = "scheduled", CreatedAt = DateTimeOffset.UtcNow
                    });
            }
            db.Lessons.AddRange(
                new Lesson { Id = lesson, WorkspaceId = north.WorkspaceId, GroupClassId = group,
                    LegacyLessonId = "studio-test-lesson", LessonAt = DateTimeOffset.UtcNow.AddDays(1), CreatedAt = DateTimeOffset.UtcNow },
                new Lesson { Id = otherLesson, WorkspaceId = north.WorkspaceId, GroupClassId = otherGroup,
                    LegacyLessonId = "studio-wrong-class", LessonAt = DateTimeOffset.UtcNow.AddDays(1), CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync();
        }

        using var teacher = factory.CreateClient();
        using var foreignTeacher = factory.CreateClient();
        using var student = factory.CreateClient();
        using var classmate = factory.CreateClient();
        using var foreignStudent = factory.CreateClient();
        async Task SignTeacher(HttpClient c, string workspace, string email)
        {
            using var response = await LoginAsync(c, workspace, email, Password);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        async Task SignStudent(HttpClient c, string workspace, string code)
        {
            using var response = await c.PostAsJsonAsync("/api/v1/student-sessions", new { workspace, code, persistent = true });
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken);
        }
        await SignTeacher(teacher, northSlug, northMail);
        await SignTeacher(foreignTeacher, southSlug, southMail);
        await SignStudent(student, northSlug, codeOne);
        await SignStudent(classmate, northSlug, codeTwo);
        await SignStudent(foreignStudent, southSlug, codeForeign);

        const string lessons = "/api/v1/teacher/studio/lessons/";
        const string assignments = "/api/v1/teacher/studio/assignments";
        const string own = "/api/v1/student/studio/assignments";
        var material = Guid.NewGuid();
        var materialPath = lessons + material.ToString("D");
        static object Document(string title, double answer) => new
        {
            schemaVersion = 1, title, pages = new[] { new { id = "page-one", blocks = new object[]
            {
                new { id = "explain", type = "theory", version = 1, config = new { text = "Значение x < 5 допускается." } },
                new { id = "q", type = "numeric-question", version = 1, config = new { prompt = "Вычислите число." },
                    rubric = new { correctAnswer = answer, tolerance = 0.1 } },
                new { id = "g", type = "graph", version = 1, config = new { label = "График", points = new[] { new { x = -1, y = 1 }, new { x = 1, y = 1 } },
                    parameter = new { label = "a", min = -1, max = 1, step = 0.5, initial = 0 } } },
                StudioMazeTests.MazeBlock(answer)
            } } }
        };
        async Task Publish(int version, string title, double answer)
        {
            using var saved = await teacher.PutAsJsonAsync(materialPath + "/draft",
                new { expectedRevision = version - 1, document = Document(title, answer) });
            Assert.Equal(version == 1 ? HttpStatusCode.Created : HttpStatusCode.OK, saved.StatusCode);
            using var published = await teacher.PostAsJsonAsync(materialPath + "/publish", new { expectedRevision = version });
            Assert.Equal(HttpStatusCode.OK, published.StatusCode);
            Assert.Equal(version, (await published.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("version").GetInt32());
        }
        await Publish(1, "Studio pinned v1", -2);
        var a1 = Guid.NewGuid();
        string TeacherPath(Guid id) => assignments + "/" + id.ToString("D");
        string StudentPath(Guid id) => own + "/" + id.ToString("D");
        var assignment = new { studioLessonId = material, version = 1, classKind = "group", classId = group,
            recipientMembershipId = one, lessonId = lesson };
        Assert.Equal(HttpStatusCode.NotFound, (await teacher.PutAsJsonAsync(TeacherPath(a1),
            assignment with { lessonId = otherLesson })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await teacher.PutAsJsonAsync(TeacherPath(a1),
            assignment with { recipientMembershipId = two })).StatusCode); // same class, not in this lesson roster
        Assert.Equal(HttpStatusCode.NotFound, (await teacher.PutAsJsonAsync(TeacherPath(a1),
            assignment with { version = 2 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await foreignTeacher.PutAsJsonAsync(TeacherPath(a1), assignment)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await teacher.PutAsJsonAsync(TeacherPath(a1), assignment)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await teacher.PutAsJsonAsync(TeacherPath(a1), assignment)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await foreignTeacher.GetAsync(TeacherPath(a1))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await student.GetAsync(materialPath + "/versions/1")).StatusCode);
        foreach (var outsider in new[] { classmate, foreignStudent })
        {
            Assert.Equal(HttpStatusCode.NotFound, (await outsider.GetAsync(StudentPath(a1))).StatusCode);
            Assert.Empty((await outsider.GetFromJsonAsync<JsonElement>(own)).GetProperty("items").EnumerateArray());
        }
        var classHistory = assignments + "?classKind=group&classId=" + group;
        var assignedHistory = Assert.Single((await teacher.GetFromJsonAsync<JsonElement>(classHistory)).GetProperty("items").EnumerateArray());
        Assert.Equal("assigned", assignedHistory.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, assignedHistory.GetProperty("points").ValueKind);
        Assert.Equal("Studio pinned v1", assignedHistory.GetProperty("title").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await foreignTeacher.GetAsync(classHistory)).StatusCode);
        Assert.Empty((await teacher.GetFromJsonAsync<JsonElement>(classHistory + "&studioLessonId=" + Guid.NewGuid()))
            .GetProperty("items").EnumerateArray());
        Assert.Equal(HttpStatusCode.BadRequest, (await teacher.GetAsync(classHistory + "&studioLessonId=" + Guid.Empty)).StatusCode);
        Assert.Single((await student.GetFromJsonAsync<JsonElement>(own)).GetProperty("items").EnumerateArray());
        var firstRead = await student.GetFromJsonAsync<JsonElement>(StudentPath(a1));
        var publicDocument = firstRead.GetProperty("document").GetRawText();
        Assert.DoesNotContain("rubric", publicDocument, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("correctAnswer", publicDocument, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("tolerance", publicDocument, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(0.5, firstRead.GetProperty("document").GetProperty("pages")[0].GetProperty("blocks")[2]
            .GetProperty("config").GetProperty("parameter").GetProperty("step").GetDouble());
        Assert.DoesNotContain("correctChoice", publicDocument, StringComparison.OrdinalIgnoreCase);
        var mazePath = StudentPath(a1) + "/maze/maze-a";
        var move = new { operationId = Guid.NewGuid(), nodeId = "q1", kind = "answer", answer = "-2" };
        var command = new { commands = new[] { move } };
        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PostAsJsonAsync(mazePath,command)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await teacher.PostAsJsonAsync(mazePath, command)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await classmate.PostAsJsonAsync(mazePath, command)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await foreignStudent.PostAsJsonAsync(mazePath, command)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await student.PostAsJsonAsync(StudentPath(a1)+"/maze/q", command)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await student.PostAsJsonAsync(mazePath,
            new { commands = new[] { new { move.operationId,move.nodeId,move.kind,move.answer,correct=true } } })).StatusCode);
        using var checkedMove = await student.PostAsJsonAsync(mazePath, command);
        Assert.Equal(HttpStatusCode.OK, checkedMove.StatusCode);
        Assert.True(checkedMove.Headers.CacheControl?.NoStore == true);
        var mazeState = await checkedMove.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("q2", mazeState.GetProperty("nodeId").GetString());
        Assert.Equal("correct", mazeState.GetProperty("lastResult").GetString());
        Assert.Equal(1,mazeState.GetProperty("steps").GetInt32());
        Assert.DoesNotContain("rubric",mazeState.GetRawText(),StringComparison.OrdinalIgnoreCase);
        var repeated = await (await student.PostAsJsonAsync(mazePath,new { commands = new[] { move, move } })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(mazeState.GetRawText(),repeated.GetRawText());
        var atLimit = await (await student.PostAsJsonAsync(mazePath,new { commands = Enumerable.Repeat(move,80).ToArray() })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(mazeState.GetRawText(),atLimit.GetRawText());
        Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsJsonAsync(mazePath,new { commands = Enumerable.Repeat(move,81).ToArray() })).StatusCode);
        using (var duplicateProperty = new StringContent("{\"commands\":[],\"commands\":[]}", Encoding.UTF8, "application/json"))
            Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsync(mazePath,duplicateProperty)).StatusCode);

        Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsJsonAsync(mazePath,
            new { commands = new[] { move, move with {answer="7"} } })).StatusCode);
        Assert.Equal(JsonValueKind.Null,(await student.GetFromJsonAsync<JsonElement>(StudentPath(a1))).GetProperty("attempt").ValueKind);
        var progressPath = mazePath + "/progress";
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(progressPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.GetAsync(progressPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreignStudent.PostAsJsonAsync(progressPath,command)).StatusCode);
        var blank = await student.GetFromJsonAsync<JsonElement>(progressPath);
        Assert.Empty(blank.GetProperty("commands").EnumerateArray());
        Assert.Equal("q1",blank.GetProperty("state").GetProperty("nodeId").GetString());
        var endMove = new { operationId=Guid.NewGuid(), nodeId="q2", kind="answer", answer="b" };
        var finishedHistory = new { commands = new[] {move,endMove} };
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(progressPath,finishedHistory)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(progressPath,command)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(progressPath,command)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(progressPath,new {commands=new[]{move with {answer="7"}}})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(progressPath,finishedHistory)).StatusCode);
        var restored = await student.GetFromJsonAsync<JsonElement>(progressPath);
        Assert.Equal(2,restored.GetProperty("commands").GetArrayLength());
        Assert.True(restored.GetProperty("state").GetProperty("completed").GetBoolean());
        Assert.DoesNotContain("rubric",restored.GetRawText(),StringComparison.OrdinalIgnoreCase);
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(progressPath,command)).StatusCode);
        Assert.Equal(JsonValueKind.Null,(await student.GetFromJsonAsync<JsonElement>(StudentPath(a1))).GetProperty("attempt").ValueKind);

        var attemptPath = StudentPath(a1) + "/attempt";
        var draft = new { operationId = Guid.NewGuid(), expectedRevision = 0, answers = new[] { new { blockId = "q", value = -1.9 } }, submit = false };
        Assert.Equal(HttpStatusCode.NotFound, (await classmate.PostAsJsonAsync(attemptPath, draft)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await student.PostAsJsonAsync(attemptPath, new
            { draft.operationId, draft.expectedRevision, draft.answers, draft.submit, points = 999 })).StatusCode);
        using (var underflow = new StringContent(
            $$"""{"operationId":"{{Guid.NewGuid():D}}","expectedRevision":0,"answers":[{"blockId":"q","value":1e-500}],"submit":false}""",
            Encoding.UTF8, "application/json"))
            Assert.Equal(HttpStatusCode.BadRequest, (await student.PostAsync(attemptPath, underflow)).StatusCode);

        var savedDraft = (await (await student.PostAsJsonAsync(attemptPath, draft)).Content.ReadFromJsonAsync<JsonElement>());
        Assert.Equal(1, savedDraft.GetProperty("revision").GetInt32());
        Assert.Equal("draft", savedDraft.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, savedDraft.GetProperty("points").ValueKind);
        var duplicateDraft = await (await student.PostAsJsonAsync(attemptPath, draft)).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(savedDraft.GetRawText(), duplicateDraft.GetRawText());
        Assert.Equal(HttpStatusCode.Conflict, (await student.PostAsJsonAsync(attemptPath,
            draft with { operationId = Guid.NewGuid() })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await student.PostAsJsonAsync(attemptPath,
            draft with { expectedRevision = 1, operationId = Guid.NewGuid(), answers = [new { blockId = "g", value = 0d }] })).StatusCode);

        await Publish(2, "Studio pinned v2", 7);
        // The game continues to check against the student's sealed v1, not v2.
        Assert.Equal(mazeState.GetRawText(),(await (await student.PostAsJsonAsync(mazePath,command)).Content.ReadFromJsonAsync<JsonElement>()).GetRawText());
        Assert.Equal(HttpStatusCode.Conflict, (await teacher.PutAsJsonAsync(TeacherPath(a1), assignment with { version = 2 })).StatusCode);
        var reopened = await student.GetFromJsonAsync<JsonElement>(StudentPath(a1));
        Assert.Equal(publicDocument, reopened.GetProperty("document").GetRawText());
        Assert.Equal("Studio pinned v1", reopened.GetProperty("title").GetString());
        Assert.Equal(savedDraft.GetProperty("id").GetGuid(), reopened.GetProperty("attempt").GetProperty("id").GetGuid());
        var final = draft with { operationId = Guid.NewGuid(), expectedRevision = 1, submit = true };
        Assert.Equal(HttpStatusCode.BadRequest, (await student.PostAsJsonAsync(attemptPath, final with { answers = [] })).StatusCode);
        var rival = final with { operationId = Guid.NewGuid() };
        var finishes = await Task.WhenAll(student.PostAsJsonAsync(attemptPath, final),
            student.PostAsJsonAsync(attemptPath, rival));
        Assert.Single(finishes, x => x.StatusCode == HttpStatusCode.OK);
        Assert.Single(finishes, x => x.StatusCode == HttpStatusCode.Conflict);
        if (finishes[0].StatusCode != HttpStatusCode.OK) final = rival;
        var graded = await finishes.Single(x => x.StatusCode == HttpStatusCode.OK).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("submitted", graded.GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(mazePath,command)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(progressPath,finishedHistory)).StatusCode);
        var afterSubmission = await student.GetFromJsonAsync<JsonElement>(progressPath);
        Assert.Equal(restored.GetRawText(),afterSubmission.GetRawText());
        Assert.Equal(2, graded.GetProperty("revision").GetInt32());
        Assert.Equal(1, graded.GetProperty("points").GetInt32()); // old -2 with tolerance; latest v2 answer 7 would be wrong
        Assert.Equal(1, graded.GetProperty("maxPoints").GetInt32());
        Assert.Equal(graded.GetProperty("id").GetGuid(), savedDraft.GetProperty("id").GetGuid());
        Assert.Equal(graded.GetRawText(), (await (await student.PostAsJsonAsync(attemptPath, final)).Content.ReadFromJsonAsync<JsonElement>()).GetRawText());
        Assert.Equal(HttpStatusCode.Conflict, (await student.PostAsJsonAsync(attemptPath,
            final with { answers = [new { blockId = "q", value = 7d }] })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await student.PostAsJsonAsync(attemptPath,
            final with { operationId = Guid.NewGuid(), expectedRevision = 2 })).StatusCode);

        var a2 = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created, (await teacher.PutAsJsonAsync(TeacherPath(a2), assignment with { version = 2 })).StatusCode);
        var v2Progress = await student.GetFromJsonAsync<JsonElement>(StudentPath(a2)+"/maze/maze-a/progress");
        Assert.Empty(v2Progress.GetProperty("commands").EnumerateArray());
        Assert.Equal("q1",v2Progress.GetProperty("state").GetProperty("nodeId").GetString());
        var secondScore = await (await student.PostAsJsonAsync(StudentPath(a2) + "/attempt",
            final with { operationId = Guid.NewGuid(), expectedRevision = 0 })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0, secondScore.GetProperty("points").GetInt32());
        Assert.NotEqual(graded.GetProperty("id").GetGuid(), secondScore.GetProperty("id").GetGuid());
        Assert.Equal(graded.GetRawText(), (await teacher.GetFromJsonAsync<JsonElement>(TeacherPath(a1)))
            .GetProperty("attempt").GetRawText());
        var finalizedHistory = (await teacher.GetFromJsonAsync<JsonElement>(classHistory + "&studioLessonId=" + material))
            .GetProperty("items").EnumerateArray().ToArray();
        Assert.Equal(2, finalizedHistory.Length);
        var historyV1 = Assert.Single(finalizedHistory, r => r.GetProperty("id").GetGuid() == a1);
        Assert.Equal(1, historyV1.GetProperty("version").GetInt32());
        Assert.Equal("Studio pinned v1", historyV1.GetProperty("title").GetString());
        Assert.Equal("submitted", historyV1.GetProperty("status").GetString());
        Assert.Equal(1, historyV1.GetProperty("points").GetInt32());
        Assert.Equal(1, historyV1.GetProperty("maxPoints").GetInt32());
        Assert.Equal(0, Assert.Single(finalizedHistory, r => r.GetProperty("id").GetGuid() == a2).GetProperty("points").GetInt32());
        Assert.DoesNotContain("answers", historyV1.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("rubric", historyV1.GetRawText(), StringComparison.OrdinalIgnoreCase);

        // A still-unsubmitted assignment must become unavailable after roster revocation.
        var unsubmitted = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created,(await teacher.PutAsJsonAsync(TeacherPath(unsubmitted),assignment)).StatusCode);
        var revokedMazePath = StudentPath(unsubmitted) + "/maze/maze-a";
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(revokedMazePath,command)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(revokedMazePath+"/progress",command)).StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var enrollment = await db.TeacherGroupEnrollments.SingleAsync(e => e.GroupClassId == group && e.MembershipId == one);
            enrollment.IsApproved = false;
            await db.SaveChangesAsync();
            Assert.Equal(0, await db.TestAttempts.CountAsync());
            Assert.Equal(0, await db.HomeworkSubmissions.CountAsync());
        }
        Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(revokedMazePath,command)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.GetAsync(revokedMazePath+"/progress")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(revokedMazePath+"/progress",command)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await student.GetAsync(StudentPath(a1))).StatusCode);
        Assert.Empty((await student.GetFromJsonAsync<JsonElement>(own)).GetProperty("items").EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound, (await student.PostAsJsonAsync(attemptPath, final)).StatusCode);
    }
}
