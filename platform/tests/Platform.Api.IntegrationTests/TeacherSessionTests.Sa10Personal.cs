using System.Net;
using System.Security.Claims;
using TestingHosting.Platform.Studio.Knowledge;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Studio.Mechanics;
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
                StudioMazeTests.MazeBlock(answer), StudioDetectiveNativeTests.Block(1), StudioSafeQuestNativeTests.Block(), StudioProofBridgeNativeTests.Block(), StudioPaperFactoryNativeTests.Block(), StudioMathSortNativeTests.Block()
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

        var detectivePath = StudentPath(a1) + "/games/error-detective/detective-a/progress";
        var genericMaze = StudentPath(a1) + "/games/maze/maze-a/progress";
        Assert.Equal(restored.GetRawText(), (await student.GetFromJsonAsync<JsonElement>(genericMaze)).GetRawText());
        Assert.Equal(HttpStatusCode.NotFound, (await student.GetAsync(StudentPath(a1) + "/games/maze/detective-a/progress")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await student.GetAsync(StudentPath(a1) + "/games/unknown/detective-a/progress")).StatusCode);
        var detectivePublic = firstRead.GetProperty("document").GetProperty("pages")[0].GetProperty("blocks")[4];
        Assert.Equal(new[] { "title", "caseCount" }, detectivePublic.GetProperty("config").EnumerateObject().Select(p => p.Name));
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(detectivePath)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await teacher.GetAsync(detectivePath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await classmate.GetAsync(detectivePath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await foreignStudent.GetAsync(detectivePath)).StatusCode);
        var dBlank = await student.GetFromJsonAsync<JsonElement>(detectivePath);
        Assert.Empty(dBlank.GetProperty("commands").EnumerateArray());
        Assert.Equal("find", dBlank.GetProperty("state").GetProperty("phase").GetString());
        Assert.Empty(dBlank.GetProperty("state").GetProperty("tokens").EnumerateArray());
        var dFind = new StudioDetectiveCommand(Guid.NewGuid(), "case-a", "find", "l3");
        var dClassify = new StudioDetectiveCommand(Guid.NewGuid(), "case-a", "classify", "c3");
        var dRepair = new StudioDetectiveCommand(Guid.NewGuid(), "case-a", "repair", TokenIds: ["t3", "t6", "t1"]);
        var dContinue = new StudioDetectiveCommand(Guid.NewGuid(), "case-a", "continue");
        Assert.Equal(HttpStatusCode.NotFound, (await classmate.PostAsJsonAsync(detectivePath, new { commands = new[] { dFind } })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await student.PostAsJsonAsync(detectivePath, new { commands = new[] { dRepair } })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await student.PostAsJsonAsync(detectivePath, new { commands = new[] { dFind, dClassify } })).StatusCode);
        async Task<JsonElement> DetectiveMove(params StudioDetectiveCommand[] commands)
        {
            using var response = await student.PostAsJsonAsync(detectivePath, new { commands });
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        var found = await DetectiveMove(dFind);
        Assert.Equal("classify", found.GetProperty("phase").GetString());
        Assert.Equal(found.GetRawText(), (await DetectiveMove(dFind)).GetRawText());
        Assert.Equal("repair", (await DetectiveMove(dFind, dClassify)).GetProperty("phase").GetString());
        var review = await DetectiveMove(dFind, dClassify, dRepair);
        Assert.Equal("review", review.GetProperty("phase").GetString());
        Assert.DoesNotContain("acceptedRepairs", review.GetRawText());
        Assert.Equal(HttpStatusCode.Conflict, (await student.PostAsJsonAsync(detectivePath,
            new { commands = new[] { dFind, dClassify, dRepair with { TokenIds = ["t1", "t6", "t3"] } } })).StatusCode);
        Assert.True((await DetectiveMove(dFind, dClassify, dRepair, dContinue)).GetProperty("completed").GetBoolean());
        var detectiveRestored = await student.GetFromJsonAsync<JsonElement>(detectivePath);
        Assert.Equal(4, detectiveRestored.GetProperty("commands").GetArrayLength());
        Assert.True(detectiveRestored.GetProperty("state").GetProperty("completed").GetBoolean());
        Assert.DoesNotContain("rubric", detectiveRestored.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.Equal(JsonValueKind.Null,(await student.GetFromJsonAsync<JsonElement>(StudentPath(a1))).GetProperty("attempt").ValueKind);
        var safePath = StudentPath(a1) + "/games/safe-quest/safe-a/progress";
        var safePublic=firstRead.GetProperty("document").GetProperty("pages")[0].GetProperty("blocks")[5];
        Assert.DoesNotContain("prompt",safePublic.GetRawText());Assert.DoesNotContain("fragment",safePublic.GetRawText());
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(safePath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.GetAsync(safePath)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await teacher.GetAsync(safePath)).StatusCode);
        var safeBlank=await student.GetFromJsonAsync<JsonElement>(safePath);
        Assert.Empty(safeBlank.GetProperty("commands").EnumerateArray());
        var sEq=StudioSafeQuestNativeTests.Answer("eq","primary","4");var sWrong=StudioSafeQuestNativeTests.Answer("sign","primary","6");
        var sFrac=StudioSafeQuestNativeTests.Answer("frac","primary","1");var sRemedy=StudioSafeQuestNativeTests.Answer("sign","remedial","-2");
        var sSign=StudioSafeQuestNativeTests.Answer("sign","primary","-6");var sOpen=new SafeQuestCommand(Guid.NewGuid(),"open",Answer:"827");
        Assert.Equal(HttpStatusCode.NotFound,(await foreignStudent.PostAsJsonAsync(safePath,new {commands=new[]{sEq}})).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsJsonAsync(safePath,new {commands=new[]{sOpen}})).StatusCode);
        async Task<JsonElement> SafeMove(params SafeQuestCommand[] commands)
        {
            using var response=await student.PostAsJsonAsync(safePath,new {commands});Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore==true);return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        var firstSafe=await SafeMove(sEq);Assert.Equal("7",firstSafe.GetProperty("pockets")[2].GetProperty("fragment").GetString());
        Assert.Equal(firstSafe.GetRawText(),(await SafeMove(sEq)).GetRawText());
        Assert.Equal("remedial",(await SafeMove(sEq,sWrong)).GetProperty("pockets")[1].GetProperty("phase").GetString());
        Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsJsonAsync(safePath,new {commands=new[]{sEq,sWrong,sSign}})).StatusCode);
        Assert.Equal("8",(await SafeMove(sEq,sWrong,sFrac)).GetProperty("pockets")[0].GetProperty("fragment").GetString());
        Assert.Equal("primary",(await SafeMove(sEq,sWrong,sFrac,sRemedy)).GetProperty("pockets")[1].GetProperty("phase").GetString());
        Assert.True((await SafeMove(sEq,sWrong,sFrac,sRemedy,sSign)).GetProperty("ready").GetBoolean());
        var safeHistory=new[]{sEq,sWrong,sFrac,sRemedy,sSign,sOpen};
        Assert.True((await SafeMove(safeHistory)).GetProperty("opened").GetBoolean());
        var safeRestored=await student.GetFromJsonAsync<JsonElement>(safePath);Assert.Equal(6,safeRestored.GetProperty("commands").GetArrayLength());
        Assert.DoesNotContain("correctNumber",safeRestored.GetRawText());Assert.DoesNotContain("rubric",safeRestored.GetRawText());
        Assert.Equal(JsonValueKind.Null,(await student.GetFromJsonAsync<JsonElement>(StudentPath(a1))).GetProperty("attempt").ValueKind);

        var bridgePath = StudentPath(a1) + "/games/proof-bridge/bridge-a/progress";
        var bridgePublic=firstRead.GetProperty("document").GetProperty("pages")[0].GetProperty("blocks")[6].GetProperty("config");
        Assert.Equal(new[] {"title","claimCount","goalCount"}, bridgePublic.EnumerateObject().Select(p=>p.Name));
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(bridgePath)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await teacher.GetAsync(bridgePath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.GetAsync(bridgePath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreignStudent.GetAsync(bridgePath)).StatusCode);
        var bridgeBlank=await student.GetFromJsonAsync<JsonElement>(bridgePath);
        Assert.Empty(bridgeBlank.GetProperty("commands").EnumerateArray());
        Assert.Empty(bridgeBlank.GetProperty("state").GetProperty("steps").EnumerateArray());
        Assert.DoesNotContain("rules",bridgeBlank.GetRawText());Assert.DoesNotContain("explanation",bridgeBlank.GetRawText());
        var bridgeRules=StudioProofBridgeNativeTests.Fixture().Rules.ToDictionary(r=>r.Id);
        var bridgeEarly=new StudioProofBridgeCommand(Guid.NewGuid(),"finish");
        var earlyUnproven=StudioProofBridgeNativeTests.Prove(bridgeRules["d04"]);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.PostAsJsonAsync(bridgePath,new {commands=new[]{bridgeEarly}})).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(bridgePath,new {commands=new[]{bridgeEarly,earlyUnproven}})).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsJsonAsync(bridgePath,new {commands=new[]{earlyUnproven with {ClaimId="forged"}}})).StatusCode);
        async Task<JsonElement> BridgeMove(params StudioProofBridgeCommand[] commands)
        {
            using var response=await student.PostAsJsonAsync(bridgePath,new {commands});Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore==true);return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        var tooEarly=await BridgeMove(bridgeEarly);
        Assert.Equal("wrong",tooEarly.GetProperty("lastOutcome").GetString());
        Assert.Equal(tooEarly.GetRawText(),(await BridgeMove(bridgeEarly)).GetRawText());
        var missing=await BridgeMove(bridgeEarly,earlyUnproven);
        Assert.Contains("Сначала обоснуй",missing.GetProperty("feedback").GetString());
        Assert.Empty(missing.GetProperty("steps").EnumerateArray());
        var bridgeHistory=new List<StudioProofBridgeCommand>{bridgeEarly,earlyUnproven};
        // Alternate topological order plus the circumcircle route, not the
        // direct inverse-median route in this real pinned exercise.
        foreach (var ruleId in new[]{"d02","d03","d01","d05","d06","d07"})
        {
            bridgeHistory.Add(StudioProofBridgeNativeTests.Prove(bridgeRules[ruleId]));
            Assert.Equal("correct",(await BridgeMove(bridgeHistory.ToArray())).GetProperty("lastOutcome").GetString());
        }
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(bridgePath,new {commands=bridgeHistory.Take(2).ToArray()})).StatusCode);
        bridgeHistory.Add(new(Guid.NewGuid(),"finish"));
        Assert.True((await BridgeMove(bridgeHistory.ToArray())).GetProperty("completed").GetBoolean());
        var bridgeRestored=await student.GetFromJsonAsync<JsonElement>(bridgePath);
        Assert.Equal(bridgeHistory.Count,bridgeRestored.GetProperty("commands").GetArrayLength());
        Assert.True(bridgeRestored.GetProperty("state").GetProperty("completed").GetBoolean());
        Assert.Equal(6,bridgeRestored.GetProperty("state").GetProperty("steps").GetArrayLength());
        Assert.DoesNotContain("rules",bridgeRestored.GetRawText());Assert.DoesNotContain("rubric",bridgeRestored.GetRawText());
        Assert.Equal(JsonValueKind.Null,(await student.GetFromJsonAsync<JsonElement>(StudentPath(a1))).GetProperty("attempt").ValueKind);

        var factoryPath=StudentPath(a1)+"/games/paper-factory/factory-a/progress";
        var factoryPublic=firstRead.GetProperty("document").GetProperty("pages")[0].GetProperty("blocks")[7];
        Assert.DoesNotContain("rubric",factoryPublic.GetRawText());Assert.DoesNotContain("openingA3",factoryPublic.GetRawText());
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(factoryPath)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await teacher.GetAsync(factoryPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.GetAsync(factoryPath)).StatusCode);
        var factoryBlank=await student.GetFromJsonAsync<JsonElement>(factoryPath);Assert.Empty(factoryBlank.GetProperty("commands").EnumerateArray());
        var fWrong=StudioPaperFactoryNativeTests.Answer("cut","11");var fRemedy=StudioPaperFactoryNativeTests.Answer("cut","6","remedial");
        var fCut=StudioPaperFactoryNativeTests.Answer("cut","10");var fPack=StudioPaperFactoryNativeTests.Answer("pack","4");
        var fSource=StudioPaperFactoryNativeTests.Answer("source","4");var fShip=StudioPaperFactoryNativeTests.Answer("ship","120");var fClose=StudioPaperFactoryNativeTests.Answer("close","64");
        Assert.Equal(HttpStatusCode.NotFound,(await foreignStudent.PostAsJsonAsync(factoryPath,new {commands=new[]{fWrong}})).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsJsonAsync(factoryPath,new {commands=new[]{fShip}})).StatusCode);
        async Task<JsonElement> FactoryMove(params PaperFactoryCommand[] commands)
        {
            using var response=await student.PostAsJsonAsync(factoryPath,new {commands});Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore==true);return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        var factoryWrong=await FactoryMove(fWrong);Assert.Equal("remedial",factoryWrong.GetProperty("phase").GetString());Assert.Equal(18,factoryWrong.GetProperty("resources").GetProperty("a3").GetInt32());
        Assert.Equal(factoryWrong.GetRawText(),(await FactoryMove(fWrong)).GetRawText());
        Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsJsonAsync(factoryPath,new {commands=new[]{fWrong,fCut}})).StatusCode);
        Assert.Equal("primary",(await FactoryMove(fWrong,fRemedy)).GetProperty("phase").GetString());
        Assert.Equal(8,(await FactoryMove(fWrong,fRemedy,fCut)).GetProperty("resources").GetProperty("a3").GetInt32());
        Assert.Equal(260,(await FactoryMove(fWrong,fRemedy,fCut,fPack)).GetProperty("resources").GetProperty("cashRubles").GetInt32());
        Assert.Equal(244,(await FactoryMove(fWrong,fRemedy,fCut,fPack,fSource)).GetProperty("resources").GetProperty("cashRubles").GetInt32());
        Assert.Equal(364,(await FactoryMove(fWrong,fRemedy,fCut,fPack,fSource,fShip)).GetProperty("resources").GetProperty("cashRubles").GetInt32());
        var factoryHistory=new[]{fWrong,fRemedy,fCut,fPack,fSource,fShip,fClose};
        Assert.True((await FactoryMove(factoryHistory)).GetProperty("completed").GetBoolean());
        var factoryRestored=await student.GetFromJsonAsync<JsonElement>(factoryPath);Assert.Equal(7,factoryRestored.GetProperty("commands").GetArrayLength());
        Assert.DoesNotContain("authoredGroupId",factoryRestored.GetRawText());Assert.DoesNotContain("rubric",factoryRestored.GetRawText());
        Assert.Equal(JsonValueKind.Null,(await student.GetFromJsonAsync<JsonElement>(StudentPath(a1))).GetProperty("attempt").ValueKind);

        var sortPath=StudentPath(a1)+"/games/math-sort/sort-a/progress";
        var sortPublic=firstRead.GetProperty("document").GetProperty("pages")[0].GetProperty("blocks")[8];
        Assert.False(sortPublic.TryGetProperty("rubric",out _));
        Assert.Equal(new[]{"title","mode","cardCount","bucketCount"},sortPublic.GetProperty("config").EnumerateObject().Select(p=>p.Name));
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(sortPath)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await teacher.GetAsync(sortPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.GetAsync(sortPath)).StatusCode);
        var sortBlank=await student.GetFromJsonAsync<JsonElement>(sortPath);Assert.Empty(sortBlank.GetProperty("commands").EnumerateArray());
        Assert.DoesNotContain("acceptedPlacements",sortBlank.GetRawText());Assert.DoesNotContain("correctChoiceId",sortBlank.GetRawText());
        var sortRules=StudioMathSortNativeTests.Fixture().Rules;var sortFirst=sortRules[0];var sortSecond=sortRules[1];
        var sortWrong=StudioMathSortNativeTests.Place(sortFirst.CardId,"nested");var sortCorrect=StudioMathSortNativeTests.Correct(sortFirst.CardId,sortFirst.Correction.CorrectChoiceId);
        var sortNext=StudioMathSortNativeTests.Place(sortSecond.CardId,sortSecond.AcceptedPlacements[0]);
        Assert.Equal(HttpStatusCode.NotFound,(await foreignStudent.PostAsJsonAsync(sortPath,new {commands=new[]{sortWrong}})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await classmate.PostAsJsonAsync(sortPath,new {commands=new[]{sortWrong}})).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await student.PostAsJsonAsync(sortPath,new {commands=new[]{sortCorrect}})).StatusCode);
        async Task<JsonElement> SortMove(params StudioMathSortCommand[] commands)
        {
            using var response=await student.PostAsJsonAsync(sortPath,new {commands});Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore==true);return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        var sortWrongState=await SortMove(sortWrong);Assert.Equal("remedial",sortWrongState.GetProperty("cards")[0].GetProperty("phase").GetString());
        Assert.DoesNotContain("correctChoiceId",sortWrongState.GetRawText());Assert.Equal(sortWrongState.GetRawText(),(await SortMove(sortWrong)).GetRawText());
        var sortParallel=await SortMove(sortWrong,sortNext);Assert.Equal("remedial",sortParallel.GetProperty("cards")[0].GetProperty("phase").GetString());Assert.Equal("placed",sortParallel.GetProperty("cards")[1].GetProperty("phase").GetString());
        var sortRepair=await SortMove(sortWrong,sortNext,sortCorrect);Assert.Equal("unplaced",sortRepair.GetProperty("cards")[0].GetProperty("phase").GetString());
        var sortHistory=new List<StudioMathSortCommand>{sortWrong,sortNext,sortCorrect,StudioMathSortNativeTests.Place(sortFirst.CardId,"product","nested")};
        Assert.Equal("placed",(await SortMove(sortHistory.ToArray())).GetProperty("cards")[0].GetProperty("phase").GetString());
        foreach(var rule in sortRules.Skip(2)){sortHistory.Add(StudioMathSortNativeTests.Place(rule.CardId,rule.AcceptedPlacements[0]));Assert.Equal("correct",(await SortMove(sortHistory.ToArray())).GetProperty("lastOutcome").GetString());}
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(sortPath,new {commands=sortHistory.Take(2).ToArray()})).StatusCode);
        sortHistory.Add(new(Guid.NewGuid(),"finish"));Assert.True((await SortMove(sortHistory.ToArray())).GetProperty("completed").GetBoolean());
        var sortRestored=await student.GetFromJsonAsync<JsonElement>(sortPath);Assert.Equal(sortHistory.Count,sortRestored.GetProperty("commands").GetArrayLength());Assert.True(sortRestored.GetProperty("state").GetProperty("completed").GetBoolean());
        Assert.DoesNotContain("acceptedPlacements",sortRestored.GetRawText());Assert.DoesNotContain("rubric",sortRestored.GetRawText());Assert.Equal(JsonValueKind.Null,(await student.GetFromJsonAsync<JsonElement>(StudentPath(a1))).GetProperty("attempt").ValueKind);

        // Read actual committed game rows via the same authorized assignment
        // gate. They yield local first-response cues, never BKT observations or
        // recommendations in the absence of an independent reviewed receipt.
        await using (var evidenceScope=factory.Services.CreateAsyncScope())
        {
            var db=evidenceScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            // The six HTTP-persisted histories are real nonempty migration data.
            // Execute the exact Down inside a disposable fixture transaction;
            // refusal must preserve every command, revision and EF ledger row.
            await RequireActualStudioFixtureDatabase(db,default);
            async Task<string[]> GameRows()=>await db.Database.SqlQuery<string>($"""
                SELECT to_jsonb(g)::text AS "Value" FROM platform."StudioFormativeGames" g
                WHERE workspace_id={north.WorkspaceId} AND assignment_id={a1} ORDER BY block_id
                """).ToArrayAsync();
            var gameRowsBefore=await GameRows();Assert.Equal(6,gameRowsBefore.Length);
            async Task<string[]> LedgerRows()=>await db.Database.SqlQueryRaw<string>("""
                SELECT to_jsonb(h)::text AS "Value" FROM public."__EFMigrationsHistory" h ORDER BY "MigrationId"
                """).ToArrayAsync();
            var gameLedgerBefore=await LedgerRows();
            Assert.Contains("20261231010000_StudioFormativeGames",await db.Database.GetAppliedMigrationsAsync());
            await AssertStudioDownRefusesNonempty(db,new TestingHosting.Platform.Persistence.Migrations.StudioFormativeGames(),
                "Cannot remove saved formative game progress",default);
            Assert.Equal(gameRowsBefore,await GameRows());
            Assert.Equal(gameLedgerBefore,await LedgerRows());
            async Task<ClaimsPrincipal> Principal(Guid workspace,Guid member)
            {
                var actor=await db.WorkspaceStudentMemberships.SingleAsync(m=>m.WorkspaceId==workspace&&m.Id==member);
                return new(new ClaimsIdentity(new[]{new Claim("role","student"),new Claim("workspace_id",workspace.ToString()),
                    new Claim("membership_id",member.ToString()),new Claim("sub",actor.StudentId.ToString())},"integration-probe"));
            }
            var owned=await Principal(north.WorkspaceId,one);
            var mazeCues=await StudioFormativeHistoryEvidence.ReadOwnAsync(db,owned,a1,"maze-a",default);
            Assert.Equal(new[]{move.operationId,endMove.operationId},mazeCues.Select(c=>c.OperationId));
            var detectiveCue=Assert.Single(await StudioFormativeHistoryEvidence.ReadOwnAsync(db,owned,a1,"detective-a",default));
            Assert.Equal(dFind.OperationId,detectiveCue.OperationId);
            var safeCues=await StudioFormativeHistoryEvidence.ReadOwnAsync(db,owned,a1,"safe-a",default);
            Assert.Equal(new[]{sEq.OperationId,sWrong.OperationId,sFrac.OperationId},safeCues.Select(c=>c.OperationId));
            Assert.Equal(new[]{true,false,true},safeCues.Select(c=>c.Correct));
            var factoryCues=await StudioFormativeHistoryEvidence.ReadOwnAsync(db,owned,a1,"factory-a",default);
            Assert.Equal(new[]{fWrong.OperationId,fPack.OperationId,fSource.OperationId,fShip.OperationId,fClose.OperationId},factoryCues.Select(c=>c.OperationId));
            Assert.False(factoryCues[0].Correct);Assert.False(factoryCues[0].RecordedHint);Assert.All(factoryCues.Skip(1),c=>{Assert.True(c.Correct);Assert.True(c.RecordedHint);});
            var bridgeCues=await StudioFormativeHistoryEvidence.ReadOwnAsync(db,owned,a1,"bridge-a",default);
            Assert.NotEmpty(bridgeCues);Assert.Equal(earlyUnproven.OperationId,bridgeCues[0].OperationId);Assert.False(bridgeCues[0].Correct);
            Assert.All(bridgeCues,c=>Assert.True(c.RecordedHint));Assert.Equal(bridgeCues.Count,bridgeCues.Select(c=>c.ChallengeId).Distinct().Count());
            Assert.All(mazeCues.Concat(safeCues).Append(detectiveCue).Concat(factoryCues).Concat(bridgeCues),cue=>Assert.Null(StudioFormativeHistoryEvidence.Promote(cue,null,null)));
            Assert.Empty(await StudioFormativeHistoryEvidence.ReadOwnAsync(db,owned,a1,"sort-a",default));
            Assert.Empty(await StudioFormativeHistoryEvidence.ReadOwnAsync(db,await Principal(north.WorkspaceId,two),a1,"maze-a",default));
            Assert.Empty(await StudioFormativeHistoryEvidence.ReadOwnAsync(db,await Principal(south.WorkspaceId,foreign),a1,"maze-a",default));
            Assert.Empty(await StudioFormativeHistoryEvidence.ReadOwnAsync(db,new ClaimsPrincipal(),a1,"maze-a",default));
        }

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
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(detectivePath,new { commands = new[] { dFind, dClassify, dRepair, dContinue } })).StatusCode);
        Assert.Equal(detectiveRestored.GetRawText(), (await student.GetFromJsonAsync<JsonElement>(detectivePath)).GetRawText());
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(safePath,new {commands=safeHistory})).StatusCode);
        Assert.Equal(safeRestored.GetRawText(),(await student.GetFromJsonAsync<JsonElement>(safePath)).GetRawText());
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(bridgePath,new {commands=bridgeHistory.ToArray()})).StatusCode);
        Assert.Equal(bridgeRestored.GetRawText(),(await student.GetFromJsonAsync<JsonElement>(bridgePath)).GetRawText());
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(factoryPath,new {commands=factoryHistory})).StatusCode);
        Assert.Equal(factoryRestored.GetRawText(),(await student.GetFromJsonAsync<JsonElement>(factoryPath)).GetRawText());
        Assert.Equal(HttpStatusCode.Conflict,(await student.PostAsJsonAsync(sortPath,new {commands=sortHistory.ToArray()})).StatusCode);
        Assert.Equal(sortRestored.GetRawText(),(await student.GetFromJsonAsync<JsonElement>(sortPath)).GetRawText());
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
        var newDetective = await student.GetFromJsonAsync<JsonElement>(StudentPath(a2)+"/games/error-detective/detective-a/progress");
        Assert.Empty(newDetective.GetProperty("commands").EnumerateArray());
        Assert.Equal("find",newDetective.GetProperty("state").GetProperty("phase").GetString());
        var safeV2=await student.GetFromJsonAsync<JsonElement>(StudentPath(a2)+"/games/safe-quest/safe-a/progress");
        Assert.Empty(safeV2.GetProperty("commands").EnumerateArray());
        var bridgeV2=await student.GetFromJsonAsync<JsonElement>(StudentPath(a2)+"/games/proof-bridge/bridge-a/progress");
        Assert.Empty(bridgeV2.GetProperty("commands").EnumerateArray());
        Assert.Empty(bridgeV2.GetProperty("state").GetProperty("steps").EnumerateArray());
        var factoryV2=await student.GetFromJsonAsync<JsonElement>(StudentPath(a2)+"/games/paper-factory/factory-a/progress");
        Assert.Empty(factoryV2.GetProperty("commands").EnumerateArray());
        var sortV2=await student.GetFromJsonAsync<JsonElement>(StudentPath(a2)+"/games/math-sort/sort-a/progress");
        Assert.Empty(sortV2.GetProperty("commands").EnumerateArray());
        var secondScore = await (await student.PostAsJsonAsync(StudentPath(a2) + "/attempt",
            final with { operationId = Guid.NewGuid(), expectedRevision = 0 })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0, secondScore.GetProperty("points").GetInt32());
        Assert.NotEqual(graded.GetProperty("id").GetGuid(), secondScore.GetProperty("id").GetGuid());
        Assert.Equal(graded.GetRawText(), (await teacher.GetFromJsonAsync<JsonElement>(TeacherPath(a1)))
            .GetProperty("attempt").GetRawText());
        // Teacher-only formative projection is opt-in. The ordinary historical
        // official attempt continues to read identically with the feature off.
        Assert.Equal(JsonValueKind.Null,(await teacher.GetFromJsonAsync<JsonElement>(TeacherPath(a1))).GetProperty("nativeGames").ValueKind);
        using var summaryHost=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["Studio:GameSummaryEnabled"]="true"})));
        using var summaryTeacher=summaryHost.CreateClient();
        using var summaryForeign=summaryHost.CreateClient();
        using var summaryStudent=summaryHost.CreateClient();
        using var summaryAnonymous=summaryHost.CreateClient();
        summaryTeacher.DefaultRequestHeaders.Authorization=teacher.DefaultRequestHeaders.Authorization;
        summaryForeign.DefaultRequestHeaders.Authorization=foreignTeacher.DefaultRequestHeaders.Authorization;
        summaryStudent.DefaultRequestHeaders.Authorization=student.DefaultRequestHeaders.Authorization;
        var gameSummaryResponse=await summaryTeacher.GetAsync(TeacherPath(a1));
        Assert.Equal(HttpStatusCode.OK,gameSummaryResponse.StatusCode);
        Assert.True(gameSummaryResponse.Headers.CacheControl!.NoStore);
        var gameSummary=await gameSummaryResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(graded.GetRawText(),gameSummary.GetProperty("attempt").GetRawText());
        var native=gameSummary.GetProperty("nativeGames").EnumerateArray().ToArray();
        foreach(var type in new[]{"maze","error-detective","safe-quest","proof-bridge","paper-factory","math-sort"})
        {
            var game=Assert.Single(native,g=>g.GetProperty("type").GetString()==type);
            Assert.Equal("complete",game.GetProperty("status").GetString());
            Assert.True(game.GetProperty("commands").GetInt32()>0);
            Assert.NotEqual(JsonValueKind.Null,game.GetProperty("firstActivityAt").ValueKind);
        }
        foreach(var secret in new[]{"rubric","operationId","correctAnswer","correctNumber","tokenIds","answer","score"})
            Assert.DoesNotContain(secret,gameSummary.GetProperty("nativeGames").GetRawText(),StringComparison.OrdinalIgnoreCase);
        var newSummary=(await summaryTeacher.GetFromJsonAsync<JsonElement>(TeacherPath(a2))).GetProperty("nativeGames");
        Assert.All(newSummary.EnumerateArray(),g=>{Assert.Equal("not-started",g.GetProperty("status").GetString());Assert.Equal(0,g.GetProperty("commands").GetInt32());});
        Assert.Equal(HttpStatusCode.NotFound,(await summaryForeign.GetAsync(TeacherPath(a1))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await summaryAnonymous.GetAsync(TeacherPath(a1))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await summaryStudent.GetAsync(TeacherPath(a1))).StatusCode);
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
        var revokedBridgePath = StudentPath(unsubmitted) + "/games/proof-bridge/bridge-a/progress";
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(revokedBridgePath,new {commands=new[]{bridgeEarly}})).StatusCode);
        var revokedDetectivePath = StudentPath(unsubmitted) + "/games/error-detective/detective-a/progress";
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(revokedDetectivePath,new { commands = new[] { dFind } })).StatusCode);
        var revokedSafePath=StudentPath(unsubmitted)+"/games/safe-quest/safe-a/progress";
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(revokedSafePath,new {commands=new[]{sEq}})).StatusCode);
        var revokedSortPath=StudentPath(unsubmitted)+"/games/math-sort/sort-a/progress";
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(revokedSortPath,new {commands=new[]{sortWrong}})).StatusCode);
        var revokedFactoryPath=StudentPath(unsubmitted)+"/games/paper-factory/factory-a/progress";
        Assert.Equal(HttpStatusCode.OK,(await student.PostAsJsonAsync(revokedFactoryPath,new {commands=new[]{fWrong}})).StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var enrollment = await db.TeacherGroupEnrollments.SingleAsync(e => e.GroupClassId == group && e.MembershipId == one);
            enrollment.IsApproved = false;
            await db.SaveChangesAsync();
            Assert.Equal(0, await db.TestAttempts.CountAsync());
            Assert.Equal(0, await db.HomeworkSubmissions.CountAsync());
        }
        var revokedSummary=await summaryTeacher.GetFromJsonAsync<JsonElement>(TeacherPath(unsubmitted));
        Assert.Equal(JsonValueKind.Null,revokedSummary.GetProperty("nativeGames").ValueKind);
        Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(revokedMazePath,command)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.GetAsync(revokedMazePath+"/progress")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.GetAsync(revokedBridgePath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(revokedBridgePath,new {commands=new[]{bridgeEarly}})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.GetAsync(revokedSortPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(revokedSortPath,new {commands=new[]{sortWrong}})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.GetAsync(revokedFactoryPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(revokedFactoryPath,new {commands=new[]{fWrong}})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.GetAsync(revokedSafePath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(revokedSafePath,new {commands=new[]{sEq}})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.GetAsync(revokedDetectivePath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(revokedDetectivePath,new { commands = new[] { dFind } })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await student.PostAsJsonAsync(revokedMazePath+"/progress",command)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await student.GetAsync(StudentPath(a1))).StatusCode);
        Assert.Empty((await student.GetFromJsonAsync<JsonElement>(own)).GetProperty("items").EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound, (await student.PostAsJsonAsync(attemptPath, final)).StatusCode);
    }
}
