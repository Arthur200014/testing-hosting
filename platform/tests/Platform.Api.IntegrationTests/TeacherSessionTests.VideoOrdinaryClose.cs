using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private static readonly Uri OrdinaryPilotOrigin = new("https://video-preview.tests.invalid");
    private static readonly Guid OrdinaryDeployment = Guid.Parse("65000000-0000-4000-8000-000000000011");

    private static Dictionary<string, string?> OrdinaryPilotSettings(Guid workspace) => new()
    {
        ["Cors:AllowedOrigins:0"] = OrdinaryPilotOrigin.GetLeftPart(UriPartial.Authority),
        ["VideoCallPreview:Enabled"] = "true",
        ["VideoCallPreview:StagingMediaVerified"] = "true",
        ["VideoCallPreview:PrivateCabinetVerified"] = "true",
        ["VideoCallPreview:CabinetOrigin"] = OrdinaryPilotOrigin.GetLeftPart(UriPartial.Authority),
        ["VideoCallPreview:WorkspaceAllowlist"] = workspace.ToString("D"),
        ["VideoCallPreview:LiveKitHost"] = "media.tests.invalid",
        ["VideoCallPreview:LiveKitApiKey"] = "synthetic-close-staging",
        ["VideoCallPreview:LiveKitApiSecret"] = new string('s', 32),
        ["VideoCallPreview:StoreConnectionString"] =
            "Host=db.tests.invalid;Database=synthetic;Username=synthetic;Password=synthetic;Ssl Mode=VerifyFull",
        ["VideoCallPreview:ObservedProviderDeploymentId"] = OrdinaryDeployment.ToString("D"),
        ["VideoCallPreview:OrdinaryCloseEnabled"] = "true"
    };

    [Fact]
    public void OrdinaryCloseRequiresAnExplicitPrivateStagingBindingAndDefaultsOff()
    {
        var settings = OrdinaryPilotSettings(Guid.NewGuid());
        VideoPreviewOptions? Read(Dictionary<string, string?> cfg, string environment = "Staging") =>
            VideoPreviewOptions.TryRead(new PreviewTestEnvironment { EnvironmentName = environment },
                new ConfigurationBuilder().AddInMemoryCollection(cfg).Build());
        Assert.Null(Read(settings, "Production"));
        Assert.Null(Read(new(settings) { ["VideoCallPreview:ObservedProviderDeploymentId"] = null }));
        Assert.Null(Read(new(settings) { ["VideoCallPreview:ObservedProviderDeploymentId"] = Guid.Empty.ToString("D") }));
        Assert.Null(Read(new(settings) { ["VideoCallPreview:PrivateCabinetVerified"] = "false" }));
        var toggledOff = Assert.IsType<VideoPreviewOptions>(Read(new(settings) { ["VideoCallPreview:OrdinaryCloseEnabled"] = null }));
        Assert.False(toggledOff.OrdinaryCloseEnabled);
        Assert.Equal(OrdinaryDeployment, toggledOff.ObservedProviderDeploymentId);
        Assert.Equal(OrdinaryPilotOrigin, toggledOff.ObservedCabinetOrigin);
        Assert.True(Assert.IsType<VideoPreviewOptions>(Read(settings)).OrdinaryCloseEnabled);
    }

    [Fact]
    public void ProductionCallsRequireSeparateOptInExactExistingCabinetAndDurableStore()
    {
        const string origin = "https://arthur200014-testing-hosting-8c4e.twc1.net";
        var workspace = Guid.NewGuid();
        var settings = OrdinaryPilotSettings(workspace);
        settings["Cors:AllowedOrigins:0"] = origin;
        settings["VideoCallPreview:CabinetOrigin"] = origin;
        settings["BoardPrototype:Enabled"] = "true";
        settings["BoardPrototype:HostedPilot"] = "true";
        settings["BoardPrototype:HostedOrigin"] = origin;
        VideoPreviewOptions? Read(Dictionary<string, string?> cfg) =>
            VideoPreviewOptions.TryRead(new PreviewTestEnvironment { EnvironmentName = "Production" },
                new ConfigurationBuilder().AddInMemoryCollection(cfg).Build());
        Assert.Null(Read(settings));
        settings["VideoCallPreview:ProductionEnabled"] = "true";
        settings["VideoCallPreview:StagingMediaVerified"] = null;
        settings["VideoCallPreview:PrivateCabinetVerified"] = null;
        var enabled = Assert.IsType<VideoPreviewOptions>(Read(settings));
        Assert.Contains(workspace, enabled.Workspaces);
        Assert.Equal(new Uri(origin), enabled.ObservedCabinetOrigin);
        Assert.Null(Read(new(settings) { ["VideoCallPreview:OrdinaryCloseEnabled"] = "false" }));
        Assert.Null(Read(new(settings) { ["VideoCallPreview:ObservedProviderDeploymentId"] = null }));
        Assert.Null(Read(new(settings) { ["VideoCallPreview:CabinetOrigin"] = OrdinaryPilotOrigin.AbsoluteUri }));
        Assert.Null(Read(new(settings) { ["BoardPrototype:HostedPilot"] = "false" }));
        Assert.Null(Read(new(settings) { ["VideoCallPreview:WorkspaceAllowlist"] = "" }));
        Assert.Null(Read(new(settings) { ["VideoCallPreview:ProductionTrustedProxyIpv4"] = "0.0.0.0" }));
        Assert.NotNull(Read(new(settings) { ["VideoCallPreview:ProductionTrustedProxyIpv4"] = "192.168.0.2" }));
    }

    [Sa08CallHttpFact]
    public async Task OrdinaryCloseUsesExactPrivateTeacherScopeAndDoesNotRetryAnUnconfirmedDelete()
    {
        var cfg = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        Assert.Equal("127.0.0.1", cfg.Host);
        Assert.StartsWith("tas_sa08_disposable", cfg.Database, StringComparison.Ordinal);
        Assert.Equal(cfg.ConnectionString, new NpgsqlConnectionStringBuilder(
            Environment.GetEnvironmentVariable("TAS_SA08_ISOLATED_POSTGRES")).ConnectionString);
        await ResetAsync(factory);

        using var seedOwner = factory.CreateClient();
        using var seedPupil = factory.CreateClient();
        using var seedOtherPupil = factory.CreateClient();
        using var seedForeign = factory.CreateClient();
        var (workspace, _) = await QuickTeacher(seedOwner, "ordinary-close-owner");
        await QuickTeacher(seedForeign, "ordinary-close-foreign");
        using var groupResponse = await seedOwner.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(), "Ordinary close synthetic", Capacity: 3, AutoApproveInvites: true));
        Assert.Equal(HttpStatusCode.Created, groupResponse.StatusCode);
        var group = (await groupResponse.Content.ReadFromJsonAsync<TeacherGroupClassView>())!;
        var invite = await QuickIssue(seedOwner, $"/api/v1/teacher/groups/{group.Id}/invitation");
        using var signup = await seedPupil.PostAsJsonAsync(Quick + "register",
            new StudentSignupRequest(invite, "Ordinary pupil", "ordinary-pupil", Password, true));
        Assert.Equal(HttpStatusCode.OK, signup.StatusCode);
        using var login = await seedPupil.PostAsJsonAsync(LoginPath, new StudentLoginRequest("ordinary-pupil", Password, true));
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var pupil = (await login.Content.ReadFromJsonAsync<StudentSessionResponse>())!;
        using var otherSignup = await seedOtherPupil.PostAsJsonAsync(Quick + "register",
            new StudentSignupRequest(invite, "Other pupil", "ordinary-other-pupil", Password, true));
        Assert.Equal(HttpStatusCode.OK, otherSignup.StatusCode);
        using var otherLogin = await seedOtherPupil.PostAsJsonAsync(LoginPath,
            new StudentLoginRequest("ordinary-other-pupil", Password, true));
        Assert.Equal(HttpStatusCode.OK, otherLogin.StatusCode);
        var otherPupil = (await otherLogin.Content.ReadFromJsonAsync<StudentSessionResponse>())!;
        var member = Guid.Parse(new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(pupil.AccessToken)
            .Claims.Single(c => c.Type == "membership_id").Value);
        await SeedHistoryAsync(factory, workspace, [member]);
        Guid lessonId;
        var anotherLesson = Guid.NewGuid();
        var disconnectLesson = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var lesson = await db.Lessons.SingleAsync(row => row.WorkspaceId == workspace);
            var sent = await db.LessonParticipants.SingleAsync(row => row.LessonId == lesson.Id);
            lessonId = lesson.Id;
            lesson.GroupClassId = group.Id;
            lesson.Title = "Synthetic live lesson";
            foreach (var (id, key) in new[] { (anotherLesson, "ordinary-close-second"), (disconnectLesson, "ordinary-close-third") })
            {
                var another = new TestingHosting.Platform.Lessons.Lesson
                {
                    Id = id, WorkspaceId = workspace, GroupClassId = group.Id, LegacyLessonId = key,
                    LessonAt = lesson.LessonAt.AddDays(1), CreatedAt = lesson.CreatedAt
                };
                another.Participants.Add(new TestingHosting.Platform.Lessons.LessonParticipant
                {
                    Id = Guid.NewGuid(), LessonId = id, WorkspaceId = workspace, MembershipId = member,
                    StudentId = sent.StudentId, ProgramId = sent.ProgramId, DurationMinutes = 60, AttendanceStatus = "Present",
                    CreatedAt = lesson.CreatedAt
                });
                db.Lessons.Add(another);
            }
            await db.SaveChangesAsync();
        }

        await using var source = NpgsqlDataSource.Create(cfg.ConnectionString);
        var transport = new OrdinaryCloseWire();
        using var provider = new PreviewLiveKitProvider(new VideoPreviewOptions
        {
            Workspaces = new HashSet<Guid> { workspace }, Host = "media.tests.invalid", ApiKey = "synthetic-close-staging",
            ApiSecret = new string('s', 32), StoreConnectionString = cfg.ConnectionString
        }, TimeProvider.System, transport, OrdinaryDeployment);
        var lane = new OrdinaryHttpLane(workspace, source, provider);
        using var staged = factory.WithWebHostBuilder(builder => builder.UseEnvironment("Staging")
            .ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(OrdinaryPilotSettings(workspace)))
            .ConfigureTestServices(services =>
            {
                services.RemoveAll<ILessonVideoPreviewLane>();
                services.AddSingleton<ILessonVideoPreviewLane>(lane);
            }));
        HttpClient StageClient() => staged.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = OrdinaryPilotOrigin });
        using var teacherClient = StageClient();
        using var pupilClient = StageClient();
        using var otherPupilClient = StageClient();
        using var anonymous = StageClient();
        using var foreign = StageClient();
        teacherClient.DefaultRequestHeaders.Authorization = seedOwner.DefaultRequestHeaders.Authorization;
        pupilClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pupil.AccessToken);
        otherPupilClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", otherPupil.AccessToken);
        foreign.DefaultRequestHeaders.Authorization = seedForeign.DefaultRequestHeaders.Authorization;
        string Call(Guid lesson, string role = "teacher") => $"/api/v1/{role}/lessons/{lesson:D}/video-call";
        async Task<JsonElement> ReadOnly(HttpClient client, string where)
        {
            using var result = await client.GetAsync(where);
            Assert.Equal(HttpStatusCode.OK, result.StatusCode);
            Assert.True(result.Headers.CacheControl?.NoStore);
            return await result.Content.ReadFromJsonAsync<JsonElement>();
        }

        Assert.Equal(HttpStatusCode.NotFound, (await seedOwner.PostAsJsonAsync(Call(lessonId) + "/end",
            new { sessionId = Guid.NewGuid(), expectedGeneration = 1 })).StatusCode);
        const string liveLessons = "/api/v1/student/live-lesson-calls";
        seedPupil.DefaultRequestHeaders.Authorization = pupilClient.DefaultRequestHeaders.Authorization;
        Assert.Equal(HttpStatusCode.NotFound, (await seedPupil.GetAsync(liveLessons)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(liveLessons)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await teacherClient.GetAsync(liveLessons)).StatusCode);
        Assert.Empty((await ReadOnly(pupilClient, liveLessons)).EnumerateArray());
        Assert.Equal(0, transport.Commands);
        var discovered = await ReadOnly(teacherClient, Call(lessonId));
        Assert.Equal("idle", discovered.GetProperty("state").GetString());
        Assert.False(discovered.GetProperty("canEnd").GetBoolean());
        using var start = await teacherClient.PostAsync(Call(lessonId), null);
        Assert.Equal(HttpStatusCode.OK, start.StatusCode);
        var sessionId = (await start.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var target = new { sessionId, expectedGeneration = 1 };
        Assert.Equal(1, transport.Creates);
        Assert.True((await ReadOnly(teacherClient, Call(lessonId))).GetProperty("canEnd").GetBoolean());
        var pupilPanel = await ReadOnly(pupilClient, Call(lessonId, "student"));
        Assert.True(pupilPanel.GetProperty("canJoin").GetBoolean());
        Assert.False(pupilPanel.GetProperty("canEnd").GetBoolean());
        var live = Assert.Single((await ReadOnly(pupilClient, liveLessons)).EnumerateArray());
        Assert.Equal(lessonId, live.GetProperty("lessonId").GetGuid());
        Assert.Equal("Synthetic live lesson", live.GetProperty("title").GetString());
        Assert.NotEqual(default, live.GetProperty("lessonAt").GetDateTimeOffset());
        Assert.Equal(3, live.EnumerateObject().Count()); // No call/session/room credential in the list.
        var providerChecks = transport.Commands;
        Assert.Empty((await ReadOnly(otherPupilClient, liveLessons)).EnumerateArray());
        Assert.Equal(providerChecks, transport.Commands);
        transport.UnavailableList = true;
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await pupilClient.GetAsync(liveLessons)).StatusCode);
        transport.UnavailableList = false;
        Assert.Equal(HttpStatusCode.Forbidden, (await pupilClient.PostAsJsonAsync(Call(lessonId) + "/end", target)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await foreign.PostAsJsonAsync(Call(lessonId) + "/end", target)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await teacherClient.PostAsJsonAsync(Call(anotherLesson) + "/end", target)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await teacherClient.PostAsJsonAsync(Call(lessonId) + "/end",
            new { sessionId, expectedGeneration = 2 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await teacherClient.PostAsJsonAsync(Call(lessonId) + "/end",
            new { sessionId, expectedGeneration = 1, provider = "not-trusted" })).StatusCode);
        using var wrongAuthority = staged.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://other.tests.invalid")
        });
        wrongAuthority.DefaultRequestHeaders.Authorization = seedOwner.DefaultRequestHeaders.Authorization;
        Assert.Equal(HttpStatusCode.NotFound, (await wrongAuthority.PostAsJsonAsync(Call(lessonId) + "/end", target)).StatusCode);
        wrongAuthority.DefaultRequestHeaders.Authorization = pupilClient.DefaultRequestHeaders.Authorization;
        Assert.Equal(HttpStatusCode.NotFound, (await wrongAuthority.GetAsync(liveLessons)).StatusCode);
        Assert.Equal(0, transport.Deletes);

        var completedAt = DateTimeOffset.UtcNow;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            (await db.Lessons.SingleAsync(row => row.Id == lessonId)).CompletedAt = completedAt;
            await db.SaveChangesAsync();
        }
        Assert.Empty((await ReadOnly(pupilClient, liveLessons)).EnumerateArray());
        var historical = await ReadOnly(teacherClient, Call(lessonId));
        Assert.True(historical.GetProperty("canEnd").GetBoolean());
        Assert.False(historical.GetProperty("canJoin").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await teacherClient.PostAsJsonAsync(Call(lessonId) + "/join", target)).StatusCode);
        using var ended = await teacherClient.PostAsJsonAsync(Call(lessonId) + "/end", target);
        Assert.Equal(HttpStatusCode.OK, ended.StatusCode);
        Assert.True(ended.Headers.CacheControl?.NoStore);
        Assert.Equal("ended", (await ended.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("state").GetString());
        Assert.Equal("ended", (await ReadOnly(teacherClient, Call(lessonId))).GetProperty("state").GetString());
        var pupilHistory = await ReadOnly(pupilClient, Call(lessonId, "student"));
        Assert.Equal("ended", pupilHistory.GetProperty("state").GetString());
        Assert.False(pupilHistory.GetProperty("canJoin").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await pupilClient.PostAsJsonAsync(Call(lessonId, "student") + "/join", target)).StatusCode);
        Assert.Equal(1, transport.Deletes);
        Assert.Equal(CallSessionState.Ended, (await lane.Store.FindAsync(workspace, sessionId, CancellationToken.None))!.State);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(completedAt.ToUnixTimeSeconds(),
                (await db.Lessons.SingleAsync(row => row.Id == lessonId)).CompletedAt!.Value.ToUnixTimeSeconds());
        }

        using var next = await teacherClient.PostAsync(Call(anotherLesson), null);
        Assert.Equal(HttpStatusCode.OK, next.StatusCode);
        var nextId = (await next.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var nextTarget = new { sessionId = nextId, expectedGeneration = 1 };
        Assert.Equal(anotherLesson, Assert.Single((await ReadOnly(pupilClient, liveLessons)).EnumerateArray()).GetProperty("lessonId").GetGuid());
        transport.UnknownDelete = true;
        using var pending = await teacherClient.PostAsJsonAsync(Call(anotherLesson) + "/end", nextTarget);
        Assert.Equal(HttpStatusCode.Accepted, pending.StatusCode);
        Assert.Equal("ending", (await pending.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("state").GetString());
        var calls = transport.Commands;
        var stillEnding = await ReadOnly(pupilClient, Call(anotherLesson, "student"));
        Assert.Equal("ending", stillEnding.GetProperty("state").GetString());
        Assert.False(stillEnding.GetProperty("canJoin").GetBoolean());
        Assert.Equal(HttpStatusCode.Conflict, (await pupilClient.PostAsJsonAsync(Call(anotherLesson, "student") + "/join", nextTarget)).StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, (await teacherClient.PostAsJsonAsync(Call(anotherLesson) + "/end", nextTarget)).StatusCode);
        Assert.Equal(calls, transport.Commands);
        Assert.Empty((await ReadOnly(pupilClient, liveLessons)).EnumerateArray());
        Assert.Equal(calls, transport.Commands);
        Assert.Equal(2, transport.Deletes);
        Assert.Equal(CallSessionState.Ending, (await lane.Store.FindAsync(workspace, nextId, CancellationToken.None))!.State);

        transport.UnknownDelete = false;
        using var separate = await teacherClient.PostAsync(Call(disconnectLesson), null);
        Assert.Equal(HttpStatusCode.OK, separate.StatusCode);
        var separateId = (await separate.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var separateTarget = new { sessionId = separateId, expectedGeneration = 1 };
        Assert.Equal(disconnectLesson, Assert.Single((await ReadOnly(pupilClient, liveLessons)).EnumerateArray()).GetProperty("lessonId").GetGuid());
        var separateRow = Assert.IsType<CallSession>(await lane.Store.FindAsync(workspace, separateId, CancellationToken.None));
        Assert.True(await lane.Store.TryRevokeParticipantAsync(separateRow, member, DateTimeOffset.UtcNow, CancellationToken.None));
        Assert.Empty((await ReadOnly(pupilClient, liveLessons)).EnumerateArray());
        var enteredDelete = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var returnReceipt = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        transport.BeforeDeleteReceipt = async token =>
        {
            enteredDelete.SetResult(true);
            await returnReceipt.Task.WaitAsync(token);
            Assert.False(token.IsCancellationRequested);
        };
        using var callerGone = new CancellationTokenSource();
        var aborted = teacherClient.PostAsJsonAsync(Call(disconnectLesson) + "/end", separateTarget, callerGone.Token);
        try
        {
            await enteredDelete.Task.WaitAsync(TimeSpan.FromSeconds(5));
            callerGone.Cancel();
            // TestServer delivers cancellation to RequestAborted immediately
            // but its client task can wait for the in-process server pipeline.
            returnReceipt.TrySetResult(true);
            await Assert.ThrowsAnyAsync<OperationCanceledException>(async () => { using var _ = await aborted; });
        }
        finally
        {
            returnReceipt.TrySetResult(true);
        }

        using var wait = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        CallSession? afterDisconnect = null;
        while (!wait.IsCancellationRequested)
        {
            afterDisconnect = await lane.Store.FindAsync(workspace, separateId, wait.Token);
            if (afterDisconnect?.State == CallSessionState.Ended) break;
            await Task.Delay(60, wait.Token);
        }
        Assert.Equal(CallSessionState.Ended, afterDisconnect?.State);
        Assert.Equal(3, transport.Deletes);
    }

    [Sa08CallHttpFact]
    public async Task VideoRejoinAfterProviderOutagePreservesExistingLessonHomeworkSubmission()
    {
        var cfg = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        Assert.Equal("127.0.0.1", cfg.Host);
        Assert.StartsWith("tas_sa08_disposable", cfg.Database, StringComparison.Ordinal);
        Assert.Equal(cfg.ConnectionString, new NpgsqlConnectionStringBuilder(
            Environment.GetEnvironmentVariable("TAS_SA08_ISOLATED_POSTGRES")).ConnectionString);
        await ResetAsync(factory);

        using var primary = factory.CreateClient();
        using var learner = factory.CreateClient();
        var (workspace, _) = await QuickTeacher(primary, "rejoin-homework-owner");
        using var groupReply = await primary.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(), "Synthetic lesson with homework", Capacity: 2, AutoApproveInvites: true));
        Assert.Equal(HttpStatusCode.Created, groupReply.StatusCode);
        var group = Assert.IsType<TeacherGroupClassView>(await groupReply.Content.ReadFromJsonAsync<TeacherGroupClassView>());
        var invite = await QuickIssue(primary, $"/api/v1/teacher/groups/{group.Id}/invitation");
        using var signup = await learner.PostAsJsonAsync(Quick + "register",
            new StudentSignupRequest(invite, "Synthetic SA08 learner", "rejoin-homework-pupil", Password, true));
        Assert.Equal(HttpStatusCode.OK, signup.StatusCode);
        using var login = await learner.PostAsJsonAsync(LoginPath, new StudentLoginRequest("rejoin-homework-pupil", Password, true));
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var pupil = Assert.IsType<StudentSessionResponse>(await login.Content.ReadFromJsonAsync<StudentSessionResponse>());
        learner.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pupil.AccessToken);
        var member = Guid.Parse(new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(pupil.AccessToken)
            .Claims.Single(c => c.Type == "membership_id").Value);
        await SeedHistoryAsync(factory, workspace, [member]);

        Guid lessonId, programId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var lesson = await db.Lessons.SingleAsync(row => row.WorkspaceId == workspace);
            lesson.GroupClassId = group.Id;
            lessonId = lesson.Id;
            programId = await db.WorkspaceStudentMemberships.Where(row => row.WorkspaceId == workspace && row.Id == member)
                .Select(row => row.ProgramId).SingleAsync();
            await db.SaveChangesAsync();
        }

        // Use the existing product assignment, submission and grade APIs.
        // NativeHomeworkAssignment is the established durable Lesson + Submission link;
        // the independent TestAttempt records have no LessonId.
        const string homework = "/api/v1/teacher/homework/native/";
        using var taskReply = await primary.PostAsJsonAsync(homework + "tasks",
            new CreateNativeTaskRequest(Guid.NewGuid(), programId, "Synthetic lesson homework", "Explain the answer."));
        Assert.Equal(HttpStatusCode.Created, taskReply.StatusCode);
        var task = Assert.IsType<NativeTaskView>(await taskReply.Content.ReadFromJsonAsync<NativeTaskView>());
        using var assigned = await primary.PostAsJsonAsync(homework + "context-assignments",
            new AssignNativeTaskRequest(Guid.NewGuid(), task.Id, [member], 24, GroupClassId: group.Id, LessonId: lessonId));
        Assert.Equal(HttpStatusCode.Created, assigned.StatusCode);
        var homeworkByLesson = $"/api/v1/teacher/lessons/{lessonId:D}/homework";
        var assignment = Assert.Single((await primary.GetFromJsonAsync<NativeAssignmentView[]>(homeworkByLesson))!);
        var submission = new SubmitNativeAnswerRequest(Guid.NewGuid(), assignment.Id, "Synthetic explanation");
        using var submitted = await learner.PostAsJsonAsync("/api/v1/homework/native/submissions", submission);
        Assert.Equal(HttpStatusCode.Created, submitted.StatusCode);
        var grade = new GradeNativeAnswerRequest(Guid.NewGuid(), assignment.Id, 85, "Synthetic feedback");
        using var graded = await primary.PostAsJsonAsync(homework + "grades", grade);
        Assert.Equal(HttpStatusCode.Created, graded.StatusCode);

        async Task<NativeHomeworkAssignment> ReadHomework()
        {
            await using var scope = factory.Services.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().NativeHomeworkAssignments.AsNoTracking()
                .SingleAsync(row => row.WorkspaceId == workspace && row.LessonId == lessonId && row.MembershipId == member);
        }
        var before = await ReadHomework();
        Assert.Equal(assignment.Id, before.Id);
        Assert.Equal(submission.SubmissionId, before.SubmissionId);
        Assert.Equal(grade.RequestId, before.GradeRequestId);
        Assert.Equal(85, before.ScorePercent);
        Assert.NotNull(before.SubmittedAt);
        Assert.NotNull(before.GradedAt);

        await using var source = NpgsqlDataSource.Create(cfg.ConnectionString);
        var transport = new OrdinaryCloseWire();
        using var provider = new PreviewLiveKitProvider(new VideoPreviewOptions
        {
            Workspaces = new HashSet<Guid> { workspace }, Host = "media.tests.invalid", ApiKey = "synthetic-homework-rejoin",
            ApiSecret = new string('s', 32), StoreConnectionString = cfg.ConnectionString
        }, TimeProvider.System, transport, OrdinaryDeployment);
        var lane = new OrdinaryHttpLane(workspace, source, provider);
        using var staged = factory.WithWebHostBuilder(builder => builder.UseEnvironment("Staging")
            .ConfigureAppConfiguration((_, cfgBuilder) => cfgBuilder.AddInMemoryCollection(OrdinaryPilotSettings(workspace)))
            .ConfigureTestServices(services =>
            {
                services.RemoveAll<ILessonVideoPreviewLane>();
                services.AddSingleton<ILessonVideoPreviewLane>(lane);
            }));
        using var teacher = staged.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = OrdinaryPilotOrigin });
        using var student = staged.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = OrdinaryPilotOrigin });
        teacher.DefaultRequestHeaders.Authorization = primary.DefaultRequestHeaders.Authorization;
        student.DefaultRequestHeaders.Authorization = learner.DefaultRequestHeaders.Authorization;
        using var started = await teacher.PostAsync($"/api/v1/teacher/lessons/{lessonId:D}/video-call", null);
        Assert.Equal(HttpStatusCode.OK, started.StatusCode);
        var room = await started.Content.ReadFromJsonAsync<JsonElement>();
        var target = new { sessionId = room.GetProperty("id").GetGuid(), expectedGeneration = room.GetProperty("generation").GetInt32() };
        Assert.Equal(1, target.expectedGeneration);
        var studentCall = $"/api/v1/student/lessons/{lessonId:D}/video-call";
        async Task<CallSession> SavedCall() =>
            Assert.IsType<CallSession>(await lane.Store.FindAsync(workspace, target.sessionId, CancellationToken.None));
        var originalCall = await SavedCall();

        using var joined = await student.PostAsJsonAsync(studentCall + "/join", target);
        Assert.Equal(HttpStatusCode.OK, joined.StatusCode);
        transport.UnavailableList = true;
        using var unavailable = await student.PostAsJsonAsync(studentCall + "/join", target);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, unavailable.StatusCode);
        transport.UnavailableList = false;
        var recovered = await student.GetFromJsonAsync<JsonElement>(studentCall);
        Assert.True(recovered.GetProperty("canJoin").GetBoolean());
        var recoveredSession = recovered.GetProperty("session");
        Assert.Equal(target.sessionId, recoveredSession.GetProperty("id").GetGuid());
        Assert.Equal(target.expectedGeneration, recoveredSession.GetProperty("generation").GetInt32());
        using var rejoined = await student.PostAsJsonAsync(studentCall + "/join", target);
        Assert.Equal(HttpStatusCode.OK, rejoined.StatusCode);

        var sameCall = await SavedCall();
        Assert.Equal(originalCall.Scope, sameCall.Scope);
        Assert.Equal(CallSessionState.Active, sameCall.State);
        Assert.Equal(originalCall.ProviderRoomId, sameCall.ProviderRoomId);
        Assert.Equal(1, transport.Creates);
        Assert.Equal(0, transport.Deletes);
        // Fresh durable row read; no reset, shadow record or second homework attempt.
        Assert.Equal(JsonSerializer.Serialize(before), JsonSerializer.Serialize(await ReadHomework()));
        var actual = Assert.Single((await primary.GetFromJsonAsync<NativeAssignmentView[]>(homeworkByLesson))!);
        Assert.Equal(assignment.Id, actual.Id);
        Assert.Equal(lessonId, actual.LessonId);
        Assert.Equal(submission.Answer, actual.Answer);
        Assert.Equal(85, actual.ScorePercent);
    }

    [Sa08CallHttpFact]
    public async Task PrivateLessonWorkspaceReadsOnlyThePupilsOwnExactMaterialsAndTasks()
    {
        var cfg = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        Assert.Equal("127.0.0.1", cfg.Host);
        Assert.StartsWith("tas_sa08_disposable", cfg.Database, StringComparison.Ordinal);
        Assert.Equal(cfg.ConnectionString, new NpgsqlConnectionStringBuilder(
            Environment.GetEnvironmentVariable("TAS_SA08_ISOLATED_POSTGRES")).ConnectionString);
        await ResetAsync(factory);

        using var owner = factory.CreateClient();
        using var pupil = factory.CreateClient();
        using var other = factory.CreateClient();
        var (workspace, _) = await QuickTeacher(owner, "workspace-panel-owner");
        using var groupReply = await owner.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(), "Synthetic panels class", Capacity: 3, AutoApproveInvites: true));
        Assert.Equal(HttpStatusCode.Created, groupReply.StatusCode);
        var group = Assert.IsType<TeacherGroupClassView>(await groupReply.Content.ReadFromJsonAsync<TeacherGroupClassView>());
        var invite = await QuickIssue(owner, $"/api/v1/teacher/groups/{group.Id:D}/invitation");
        async Task<Guid> Register(HttpClient client, string label)
        {
            using var signup = await client.PostAsJsonAsync(Quick + "register",
                new StudentSignupRequest(invite, label, label, Password, true));
            Assert.Equal(HttpStatusCode.OK, signup.StatusCode);
            using var login = await client.PostAsJsonAsync(LoginPath, new StudentLoginRequest(label, Password, true));
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            var session = Assert.IsType<StudentSessionResponse>(await login.Content.ReadFromJsonAsync<StudentSessionResponse>());
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
            return Guid.Parse(new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(session.AccessToken)
                .Claims.Single(c => c.Type == "membership_id").Value);
        }
        var member = await Register(pupil, "panel-pupil");
        var otherMember = await Register(other, "panel-other");
        var lessonId = Guid.NewGuid();
        var siblingId = Guid.NewGuid();
        var foreignId = Guid.NewGuid();
        Guid programId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var now = DateTimeOffset.UtcNow;
            foreach (var (lesson, participant) in new[] { (lessonId, member), (siblingId, member), (foreignId, otherMember) })
            {
                var membership = await db.WorkspaceStudentMemberships.SingleAsync(x =>
                    x.WorkspaceId == workspace && x.Id == participant);
                var row = new Lesson
                {
                    Id = lesson, WorkspaceId = workspace, GroupClassId = group.Id,
                    LegacyLessonId = "panel-" + lesson.ToString("N"), LessonAt = now, CreatedAt = now
                };
                row.Participants.Add(new LessonParticipant
                {
                    Id = Guid.NewGuid(), LessonId = lesson, WorkspaceId = workspace, MembershipId = participant,
                    StudentId = membership.StudentId, ProgramId = membership.ProgramId, DurationMinutes = 60,
                    AttendanceStatus = "Unknown", CreatedAt = now
                });
                db.Lessons.Add(row);
            }
            programId = await db.WorkspaceStudentMemberships.Where(x => x.WorkspaceId == workspace && x.Id == member)
                .Select(x => x.ProgramId).SingleAsync();
            await db.SaveChangesAsync();
        }

        const string homework = "/api/v1/teacher/homework/native/";
        using var taskReply = await owner.PostAsJsonAsync(homework + "tasks",
            new CreateNativeTaskRequest(Guid.NewGuid(), programId, "Synthetic exact lesson task", "Explain the answer."));
        Assert.Equal(HttpStatusCode.Created, taskReply.StatusCode);
        var task = Assert.IsType<NativeTaskView>(await taskReply.Content.ReadFromJsonAsync<NativeTaskView>());
        foreach (var (lesson, participant) in new[] { (lessonId, member), (siblingId, member), (foreignId, otherMember) })
        {
            using var assigned = await owner.PostAsJsonAsync(homework + "context-assignments",
                new AssignNativeTaskRequest(Guid.NewGuid(), task.Id, [participant], 24, GroupClassId: group.Id, LessonId: lesson));
            Assert.Equal(HttpStatusCode.Created, assigned.StatusCode);
        }
        var works = (await pupil.GetFromJsonAsync<NativeAssignmentView[]>("/api/v1/homework/native/assignments"))!;
        var ownAssignment = Assert.Single(works, x => x.LessonId == lessonId);
        var siblingAssignment = Assert.Single(works, x => x.LessonId == siblingId);
        using var submitted = await pupil.PostAsJsonAsync("/api/v1/homework/native/submissions",
            new SubmitNativeAnswerRequest(Guid.NewGuid(), siblingAssignment.Id, "Synthetic answer for the other lesson"));
        Assert.Equal(HttpStatusCode.Created, submitted.StatusCode);

        async Task<TeacherMaterialView> Upload(string name)
        {
            using var body = new ByteArrayContent("Synthetic worksheet"u8.ToArray());
            using var result = await owner.PostAsync($"/api/v1/teacher/files/{Guid.NewGuid():D}?fileName={name}.txt", body);
            Assert.Equal(HttpStatusCode.Created, result.StatusCode);
            return Assert.IsType<TeacherMaterialView>(await result.Content.ReadFromJsonAsync<TeacherMaterialView>());
        }
        var linkedFile = await Upload("lesson-worksheet");
        var siblingFile = await Upload("other-lesson-worksheet");
        var classFile = await Upload("class-worksheet");
        using var classLink = await owner.PostAsJsonAsync("/api/v1/teacher/class-materials",
            new TeacherClassMaterialWriteRequest(Guid.NewGuid(), group.Id, "group", MaterialId: classFile.Id));
        Assert.Equal(HttpStatusCode.Created, classLink.StatusCode);
        // A teacher can attach an external link; the student files policy does
        // not expose it, so it must not appear through the new panel either.
        using var external = await owner.PostAsJsonAsync("/api/v1/teacher/class-materials",
            new TeacherClassMaterialWriteRequest(Guid.NewGuid(), group.Id, "group",
                Title: "Teacher external example", Url: "https://materials.tests.invalid/not-a-download"));
        Assert.Equal(HttpStatusCode.Created, external.StatusCode);
        var externalId = Assert.IsType<TeacherClassMaterialView>(
            await external.Content.ReadFromJsonAsync<TeacherClassMaterialView>()).MaterialId;
        foreach (var (lesson, materialId) in new[] { (lessonId, linkedFile.Id), (siblingId, siblingFile.Id), (lessonId, externalId) })
        {
            using var attached = await owner.PostAsJsonAsync("/api/v1/teacher/lesson-materials",
                new TeacherLessonMaterialWriteRequest(Guid.NewGuid(), lesson, materialId));
            Assert.Equal(HttpStatusCode.Created, attached.StatusCode);
        }
        var ordinaryFiles = (await pupil.GetFromJsonAsync<TeacherMaterialView[]>("/api/v1/files"))!;
        Assert.Contains(ordinaryFiles, x => x.FileId == siblingFile.FileId);
        Assert.Contains(ordinaryFiles, x => x.FileId == classFile.FileId);
        Assert.DoesNotContain(ordinaryFiles, x => x.Id == externalId);

        // The application registers its lane before WebApplicationFactory overrides
        // are applied. Bind it explicitly to our isolated source; worksheet reads
        // must never call the synthetic transport or provision any media room.
        await using var source = NpgsqlDataSource.Create(cfg.ConnectionString);
        var transport = new OrdinaryCloseWire();
        using var provider = new PreviewLiveKitProvider(new VideoPreviewOptions
        {
            Workspaces = new HashSet<Guid> { workspace }, Host = "media.tests.invalid", ApiKey = "synthetic-panel-read",
            ApiSecret = new string('s', 32), StoreConnectionString = cfg.ConnectionString
        }, TimeProvider.System, transport, OrdinaryDeployment);
        var lane = new OrdinaryHttpLane(workspace, source, provider);
        using var staged = factory.WithWebHostBuilder(builder => builder.UseEnvironment("Staging")
            .ConfigureAppConfiguration((_, cb) => cb.AddInMemoryCollection(OrdinaryPilotSettings(workspace)))
            .ConfigureTestServices(services =>
            {
                services.RemoveAll<ILessonVideoPreviewLane>();
                services.AddSingleton<ILessonVideoPreviewLane>(lane);
            }));
        HttpClient Stage(AuthenticationHeaderValue? header)
        {
            var client = staged.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = OrdinaryPilotOrigin });
            client.DefaultRequestHeaders.Authorization = header;
            return client;
        }
        using var student = Stage(pupil.DefaultRequestHeaders.Authorization);
        using var nonparticipant = Stage(other.DefaultRequestHeaders.Authorization);
        using var teacher = Stage(owner.DefaultRequestHeaders.Authorization);
        using var anonymous = Stage(null);
        string Panel(Guid id) => $"/api/v1/student/lessons/{id:D}/workspace-content";
        Assert.Equal(HttpStatusCode.NotFound, (await pupil.GetAsync(Panel(lessonId))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await nonparticipant.GetAsync(Panel(lessonId))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await student.GetAsync(Panel(foreignId))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await teacher.GetAsync(Panel(lessonId))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(Panel(lessonId))).StatusCode);

        using var content = await student.GetAsync(Panel(lessonId));
        Assert.Equal(HttpStatusCode.OK, content.StatusCode);
        Assert.True(content.Headers.CacheControl?.NoStore);
        var payload = await content.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(lessonId, payload.GetProperty("lessonId").GetGuid());
        var material = Assert.Single(payload.GetProperty("materials").EnumerateArray());
        var fileId = material.GetProperty("fileId").GetGuid();
        Assert.Equal(linkedFile.FileId, fileId);
        Assert.False(material.TryGetProperty("url", out _));
        var assignment = Assert.Single(payload.GetProperty("assignments").EnumerateArray());
        Assert.Equal(ownAssignment.Id, assignment.GetProperty("id").GetGuid());
        Assert.False(assignment.GetProperty("submitted").GetBoolean());
        Assert.False(assignment.TryGetProperty("answer", out _));
        Assert.False(assignment.TryGetProperty("teacherFeedback", out _));
        Assert.False(assignment.TryGetProperty("membershipId", out _));
        using var download = await student.GetAsync($"/api/v1/files/{fileId:D}/content");
        Assert.Equal(HttpStatusCode.OK, download.StatusCode);
        Assert.Equal("Synthetic worksheet", await download.Content.ReadAsStringAsync());

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            (await db.TeacherFileAssets.SingleAsync(x => x.Id == fileId && x.WorkspaceId == workspace))
                .DeletedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
        }
        using var withoutDeleted = await student.GetAsync(Panel(lessonId));
        Assert.Equal(HttpStatusCode.OK, withoutDeleted.StatusCode);
        Assert.Empty((await withoutDeleted.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("materials").EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound, (await student.GetAsync($"/api/v1/files/{fileId:D}/content")).StatusCode);
        Assert.Equal(0, transport.Commands);
    }

    private sealed class OrdinaryHttpLane(Guid workspace, NpgsqlDataSource source, PreviewLiveKitProvider provider) : ILessonVideoPreviewLane
    {
        public bool Allows(Guid id) => id == workspace;
        public Uri ClientOrigin => provider.ClientOrigin;
        public Uri? ObservedCabinetOrigin => OrdinaryPilotOrigin;
        public bool OrdinaryCloseEnabled => true;
        public IObservedVideoRoomProvider? ObservedProvider => provider;
        public IPreviewCallStore Store { get; } = new PostgresCallSessionStore(source);
        public IVideoProvider Provider => provider;
        public IScopedVideoJoinProvider JoinProvider => provider;
        public Task<bool> IsStoreReadyAsync(CancellationToken ct) => PostgresCallSessionStore.IsPreviewReadyAsync(source, ct);
        public Task<bool> IsProviderReadyAsync(CancellationToken ct) => provider.IsReadyAsync(ct);
        public Task<bool> HasRoomAsync(string room, CancellationToken ct) => provider.HasRoomAsync(room, ct);
    }

    private sealed class OrdinaryCloseWire : HttpMessageHandler
    {
        private readonly Dictionary<string, string> _rooms = new();
        public int Creates, Deletes, Commands;
        public bool UnknownDelete, UnavailableList;
        public Func<CancellationToken, Task>? BeforeDeleteReceipt;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Assert.Equal("https://media.tests.invalid", request.RequestUri!.GetLeftPart(UriPartial.Authority));
            var body = await request.Content!.ReadFromJsonAsync<JsonElement>(ct);
            Commands++;
            object Room(string name, string metadata) => new { name, metadata, sid = "RM_synthetic" };
            switch (request.RequestUri.Segments[^1])
            {
                case "CreateRoom":
                    var name = body.GetProperty("name").GetString()!;
                    var marker = body.GetProperty("metadata").GetString()!;
                    Assert.StartsWith("tas-observed:", marker);
                    _rooms.Add(name, marker);
                    Creates++;
                    return Json(Room(name, marker));
                case "ListRooms":
                    if (UnavailableList) return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
                    var exact = Assert.Single(body.GetProperty("names").EnumerateArray()).GetString()!;
                    return _rooms.TryGetValue(exact, out var found) ? Json(new { rooms = new[] { Room(exact, found) } }) : Json(new { });
                case "DeleteRoom":
                    Deletes++;
                    var deleting = body.GetProperty("room").GetString()!;
                    Assert.True(_rooms.Remove(deleting));
                    if (BeforeDeleteReceipt is not null) await BeforeDeleteReceipt(ct);
                    // The room actually disappears, but the response is ambiguous.
                    // A duplicate application request must not close on observation alone.
                    return UnknownDelete ? new HttpResponseMessage(HttpStatusCode.ServiceUnavailable) : Json(new { });
                default:
                    throw new InvalidOperationException("Unexpected synthetic media request.");
            }
        }
        private static HttpResponseMessage Json(object body) => new(HttpStatusCode.OK) { Content = JsonContent.Create(body) };
    }
}
