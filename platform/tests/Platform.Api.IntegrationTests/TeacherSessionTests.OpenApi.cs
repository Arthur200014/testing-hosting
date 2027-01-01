using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Subscriptions;
using TestingHosting.Platform.TestAttempts;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private static JsonDocument ReadTeacherContract() => JsonDocument.Parse(
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Contracts", "teacher-read.openapi.json")));

    private static void AssertContractValue(JsonElement value, JsonElement schema, JsonElement definitions)
    {
        if (schema.TryGetProperty("$ref", out var reference))
        {
            AssertContractValue(value, definitions.GetProperty(reference.GetString()!.Split('/').Last()), definitions);
            return;
        }
        if (schema.TryGetProperty("anyOf", out var alternatives))
        {
            var choices = alternatives.EnumerateArray().ToArray();
            Assert.Equal(2, choices.Length);
            if (value.ValueKind == JsonValueKind.Null) Assert.Equal("null", choices[1].GetProperty("type").GetString());
            else AssertContractValue(value, choices[0], definitions);
            return;
        }
        if(schema.TryGetProperty("const",out var constant)) Assert.Equal(constant.GetString(),value.GetString());
        if(schema.TryGetProperty("enum",out var allowed))
            Assert.Contains(value.GetRawText(), allowed.EnumerateArray().Select(x=>x.GetRawText()));
        switch (schema.GetProperty("type").GetString())
        {
            case "null": Assert.Equal(JsonValueKind.Null,value.ValueKind); break;
            case "object":
                Assert.Equal(JsonValueKind.Object, value.ValueKind);
                var props = schema.GetProperty("properties");
                Assert.Equal(props.EnumerateObject().Select(x => x.Name).Order(),
                    value.EnumerateObject().Select(x => x.Name).Order());
                foreach (var prop in props.EnumerateObject()) AssertContractValue(value.GetProperty(prop.Name), prop.Value, definitions);
                break;
            case "array":
                Assert.Equal(JsonValueKind.Array, value.ValueKind);
                foreach (var row in value.EnumerateArray()) AssertContractValue(row, schema.GetProperty("items"), definitions);
                break;
            case "string":
                Assert.Equal(JsonValueKind.String, value.ValueKind);
                if (schema.TryGetProperty("format", out var format))
                {
                    if (format.GetString() == "uuid") Assert.True(value.TryGetGuid(out _));
                    if (format.GetString() == "date-time") Assert.True(value.TryGetDateTimeOffset(out _));
                    if (format.GetString() == "date") Assert.True(DateOnly.TryParseExact(value.GetString(), "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out _));
                }
                break;
            case "integer":
                if(schema.TryGetProperty("format",out var integerFormat) && integerFormat.GetString()=="int64") Assert.True(value.TryGetInt64(out _));
                else Assert.True(value.TryGetInt32(out _));
                break;
            case "number": Assert.Equal(JsonValueKind.Number, value.ValueKind); break;
            case "boolean": Assert.True(value.ValueKind is JsonValueKind.True or JsonValueKind.False); break;
            default: throw new InvalidOperationException("Unsupported schema");
        }
    }

    private static JsonElement ReadOperationSchema(JsonElement paths,string route,string? operation=null)
    {
        var get=paths.GetProperty(route).GetProperty("get");
        if(get.TryGetProperty("x-tas-client-operations",out var variants))
            return (operation is null?variants[0]:variants.EnumerateArray().Single(v=>v.GetProperty("operationId").GetString()==operation)).GetProperty("schema");
        return get.GetProperty("responses").GetProperty("200").GetProperty("content").GetProperty("application/json").GetProperty("schema");
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses()
    {
        await ResetAsync(factory);
        var north = await SeedAsync(factory,"contract-north","contract-north@example.invalid","owner");
        var south = await SeedAsync(factory,"contract-south","contract-south@example.invalid","owner");
        var pupil = await SeedStudentAsync(factory,north.WorkspaceId,"Contract pupil",true);
        var foreign = await SeedStudentAsync(factory,south.WorkspaceId,"Foreign pupil",true);
        await SeedHistoryAsync(factory,north.WorkspaceId,new[]{pupil});
        await SeedHomeworkAsync(factory,north.WorkspaceId,pupil);
        await SeedResultsAsync(factory,north.WorkspaceId,pupil);
        using var doc = ReadTeacherContract();
        var paths = doc.RootElement.GetProperty("paths");
        var definitions = doc.RootElement.GetProperty("components").GetProperty("schemas");
        Type[] dtos = [typeof(ProgramLookup),typeof(TeacherStudentView),typeof(TeacherClassView),
            typeof(TeacherGroupClassView),typeof(TeacherGroupMemberView),typeof(TeacherLessonView),typeof(ClassAnnouncementView),
            typeof(TeacherLessonParticipantView),typeof(TeacherScheduleRuleView),typeof(TeacherSubscriptionView),
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.IdentityAccess.TeacherProfileEndpoints+ProfileRow", throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.IdentityAccess.TeacherWorkspaceSettingsEndpoints+Settings", throwOnError:true)!,
            typeof(NativeTaskView),typeof(NativeAssignmentView),typeof(StudentHomeworkPage),typeof(StructuredHomeworkPin),typeof(StructuredHomeworkPolicy),
            typeof(TeacherHomeworkCatalogView),typeof(TeacherHomeworkAssignmentView),typeof(TeacherHomeworkSubmissionView),
            typeof(TeacherTestResultView),typeof(TeacherLiveTestAttemptView),typeof(TeacherMockResultView),typeof(TeacherMockTaskView),typeof(TeacherMockSessionView),
            typeof(TeacherLibraryFolder),typeof(TeacherMaterialView),typeof(TeacherClassMaterialView),typeof(TeacherLessonMaterialView),typeof(TeacherClassTopicView),typeof(TeacherTopicMaterialView),typeof(TeacherTopicTaskView),typeof(TeacherLessonTopicSet),typeof(TeacherRecordingView),
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Billing.ClassPriceEndpoints+PriceRow",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Billing.TuitionLedgerEndpoints+Invoice",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Billing.TuitionLedgerEndpoints+Payment",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.InteractiveLessons.InteractiveJournal+PracticeRow",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.InteractiveLessons.InteractiveJournal+PracticeFeed",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Students.DashboardStudentName",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Billing.TuitionLedgerEndpoints+DashboardDebt",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Billing.TuitionLedgerEndpoints+DashboardDebts",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.IdentityAccess.WorkspaceAccessEndpoints+MemberRow",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.IdentityAccess.WorkspaceAccessEndpoints+InvitationRow",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Classes.MaterialPageResult",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Classes.MaterialFolderTotal",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Classes.MaterialCatalogResult",throwOnError:true)!,
            typeof(TeacherLoginResponse).Assembly.GetType("TestingHosting.Platform.Classes.MixedLibraryResult",throwOnError:true)!,
            typeof(FeedbackNativeWork),typeof(FeedbackReportData),typeof(FeedbackInput),typeof(FeedbackDraftView),typeof(FeedbackEditorView)];
        // Anonymous wire projections have no named CLR DTO; the nonempty HTTP fixtures below verify every field instead.
        string[] projectionSchemas=["WorkspaceAccessView","RecordingSourceView","HistoryImportedAttempt","HistoryImportedDetails","HistoryImportedRow","HistoryImportedPage","HistoryTestsDetails","HistoryTestsRow","HistoryTestsPage","HistoryLiveTestsDetails","HistoryLiveTestsRow","HistoryLiveTestsPage","HistoryMocksDetails","HistoryMocksRow","HistoryMocksPage","HistoryMockTasksDetails","HistoryMockTasksRow","HistoryMockTasksPage","HistoryMockSessionsDetails","HistoryMockSessionsRow","HistoryMockSessionsPage"];
        Type[] lessonMutationDtos = [typeof(TeacherLessonParticipantRequest), typeof(TeacherLessonWriteRequest),
            typeof(TeacherLessonWriteResponse), typeof(TeacherLessonCorrectionRequest), typeof(TeacherLessonFeedbackRequest)];
        Type[] homeworkMutationDtos = [typeof(CreateNativeTaskRequest),typeof(AssignNativeTaskRequest),
            typeof(SubmitNativeAnswerRequest),typeof(GradeNativeAnswerRequest)];
        string[] homeworkReceiptSchemas = ["NativeSubmissionReceipt","NativeGradeReceipt"];
        Type[] cabinetEditDtos = [typeof(TeacherStudentProfile),typeof(TeacherEditStudentRequest),
            typeof(TeacherUpdateClassRequest),typeof(TeacherUpdateGroupRequest)];
        Type[] scheduleMutationDtos = [typeof(TeacherScheduleRuleCreateRequest),typeof(TeacherScheduleRuleUpdateRequest),
            typeof(TeacherClassRevisionRequest),typeof(TeacherPeriodCandidate),typeof(TeacherPeriodPreviewRequest),
            typeof(TeacherPeriodPlanRequest),typeof(TeacherPeriodPlanResponse),typeof(TeacherScheduleApplyRequest),
            typeof(TeacherScheduleApplyChange),typeof(TeacherScheduleApplyResponse)];
        Type[] curriculumMutationDtos = [typeof(TeacherClassTopicCreateRequest),typeof(TeacherTopicMoveRequest),
            typeof(TeacherTopicCompletionRequest),typeof(TeacherLessonTopicRequest)];
        Type[] libraryMutationDtos = [typeof(CreateLibraryFolderRequest),typeof(RenameLibraryFolderRequest),
            typeof(MoveMaterialRequest),typeof(TeacherLessonMaterialWriteRequest),typeof(TeacherTopicMaterialRequest),typeof(TeacherTopicTaskRequest)];
        string[] libraryProjections = ["LibraryFolderReceipt","MaterialMoveReceipt","AttachExistingClassMaterialRequest"];
        Assert.Equal(dtos.Concat(lessonMutationDtos).Concat(homeworkMutationDtos).Concat(cabinetEditDtos)
            .Concat(scheduleMutationDtos).Concat(curriculumMutationDtos).Concat(libraryMutationDtos).Append(typeof(SaveFeedbackRequest))
            .Append(typeof(TestingHosting.Platform.Billing.TuitionLedgerEndpoints.CreateInvoice)).Select(x=>x.Name)
            .Concat(projectionSchemas).Concat(homeworkReceiptSchemas).Concat(libraryProjections).Order(),
            definitions.EnumerateObject().Select(x=>x.Name).Order());
        var nullability = new NullabilityInfoContext();
        foreach(var dto in dtos)
        {
            var schema=definitions.GetProperty(dto.Name);
            var props=schema.GetProperty("properties");
            var properties=dto.GetProperties();
            Assert.Equal(properties.Select(x=>JsonNamingPolicy.CamelCase.ConvertName(x.Name)).Order(),props.EnumerateObject().Select(x=>x.Name).Order());
            // The new nullable recurrence bounds are additive, optional on the
            // wire for compatibility with older readers/fixtures. Current HTTP
            // responses are still checked against every declared property.
            var required=props.EnumerateObject().Select(x=>x.Name);
            if(dto==typeof(TeacherScheduleRuleView))required=required.Where(x=>x is not ("startsOn" or "endsOn"));
            if(dto==typeof(NativeTaskView))required=required.Where(x=>x is not ("structured" or "items" or "policy" or "supersedesTaskId" or "isCurrent" or "canEdit"));
            if(dto==typeof(NativeAssignmentView))required=required.Where(x=>x!="structured");
            if(dto==typeof(StructuredHomeworkPin))required=required.Where(x=>x is not ("maxPoints" or "placementId"));
            if(dto==typeof(StructuredHomeworkPolicy))required=required.Where(x=>x!="timerMinutes");
            Assert.Equal(required.Order(),schema.GetProperty("required").EnumerateArray().Select(x=>x.GetString()!).Order());
            foreach(var prop in properties)
            {
                var field=props.GetProperty(JsonNamingPolicy.CamelCase.ConvertName(prop.Name));
                var nullable=nullability.Create(prop).ReadState==NullabilityState.Nullable || Nullable.GetUnderlyingType(prop.PropertyType)!=null;
                Assert.Equal(nullable,field.TryGetProperty("anyOf",out var alternatives));
                if(nullable){Assert.Equal("null",alternatives[1].GetProperty("type").GetString());field=alternatives[0];}
                AssertContractType(Nullable.GetUnderlyingType(prop.PropertyType)??prop.PropertyType,field);
            }
        }
        // Legacy structure pins still omit the optional placement identity; a non-null
        // placement pin remains a documented UUID rather than silently losing its context.
        var fixturePin=new StructuredHomeworkPin(Guid.NewGuid(),1);
        var pinOptions=new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var legacyPin=JsonSerializer.SerializeToElement(fixturePin,pinOptions);
        Assert.False(legacyPin.TryGetProperty("placementId",out _));
        var fixturePlacement=Guid.NewGuid();
        var placedPin=JsonSerializer.SerializeToElement(fixturePin with { PlacementId=fixturePlacement },pinOptions);
        Assert.Equal(fixturePlacement,placedPin.GetProperty("placementId").GetGuid());
        AssertContractValue(placedPin,definitions.GetProperty(nameof(StructuredHomeworkPin)),definitions);
        using var client=factory.CreateClient();
        var endpoints=factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>().ToArray();
        foreach(var path in paths.EnumerateObject().Where(p=>p.Name.StartsWith("/api/v1/teacher/",StringComparison.Ordinal) && p.Value.TryGetProperty("get",out _)))
        {
            var endpoint=Assert.Single(endpoints,e=>
                ("/"+e.RoutePattern.RawText!.Trim('/')).Replace(":guid","")==path.Name &&
                e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains("GET")==true);
            var policy=path.Value.GetProperty("get").TryGetProperty("x-tas-authorization-policy",out var declaredPolicy)?declaredPolicy.GetString():"teacher";
            Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy==policy);
            using var unauthorized=await client.GetAsync(path.Name.Replace("{kind}","individual").Replace("{membershipId}",pupil.ToString()).Replace("{classId}",pupil.ToString()).Replace("{groupId}",pupil.ToString()).Replace("{lessonId}",pupil.ToString()).Replace("{id}",pupil.ToString()));
            Assert.Equal(HttpStatusCode.Unauthorized,unauthorized.StatusCode);
        }
        using var login=await LoginAsync(client,"contract-north","contract-north@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        const string api="/api/v1/teacher/";
        using var created=await client.PostAsJsonAsync(api+"classes",new{requestId=Guid.NewGuid(),studentMembershipId=pupil,title="Contract class"});
        created.EnsureSuccessStatusCode();
        var cls=(await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using var group=await client.PostAsJsonAsync(api+"groups",new{requestId=Guid.NewGuid(),title="Contract group",memberIds=new[]{pupil}});
        group.EnsureSuccessStatusCode();
        var groupId=(await group.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using var rule=await client.PostAsJsonAsync(api+"schedule-rules",new{requestId=Guid.NewGuid(),classId=cls,classKind="individual",daysMask=1,startMinute=600,durationMinutes=60,timeZoneId="Europe/Moscow"});
        rule.EnsureSuccessStatusCode();
        // Nonempty rows, created through the existing API in this disposable fixture.
        using var programs=await client.GetAsync(api+"programs");
        programs.EnsureSuccessStatusCode();
        var program=(await programs.Content.ReadFromJsonAsync<JsonElement>())[0].GetProperty("id").GetGuid();
        using var task=await client.PostAsJsonAsync(api+"homework/native/tasks",new{requestId=Guid.NewGuid(),programId=program,title="Contract task",prompt="Calculate 2+2."});
        task.EnsureSuccessStatusCode();
        var taskId=(await task.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using var assignment=await client.PostAsJsonAsync(api+"homework/native/assignments",new{requestId=Guid.NewGuid(),taskId,membershipIds=new[]{pupil},deadlineHours=24});
        assignment.EnsureSuccessStatusCode();
        var assignmentId=(await assignment.Content.ReadFromJsonAsync<Guid[]>())!.Single();
        string[] libraryRoutes = [api+"library-folders",api+"materials",api+"class-materials",api+"lesson-materials",api+"class-topics",api+"topic-materials",api+"topic-tasks",api+"lesson-topics",api+"recordings"];
        string[] financeRoutes=[api+"finance/class-prices",api+"tuition-invoices",api+"tuition-invoices/{id}/payments"];
        const string announcementTemplate=api+"class-announcements/{kind}/{classId}";
        string[] extendedRoutes=[api+"workspace-access",api+"recordings/{id}/source",api+"students/{membershipId}/feedback",api+"students/{membershipId}/history",announcementTemplate];
        foreach(var path in paths.EnumerateObject().Where(p=>p.Name.StartsWith("/api/v1/teacher/",StringComparison.Ordinal) && p.Value.TryGetProperty("get",out _) && !p.Name.EndsWith("/homework") && !libraryRoutes.Contains(p.Name) && !financeRoutes.Contains(p.Name) && !extendedRoutes.Contains(p.Name)))
        {
            using var response=await client.GetAsync(path.Name.Replace("{membershipId}",pupil.ToString()));
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            using var body=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            if(body.RootElement.ValueKind==JsonValueKind.Array)Assert.Single(body.RootElement.EnumerateArray());
            var schema=ReadOperationSchema(paths,path.Name);
            AssertContractValue(body.RootElement,schema,definitions);
            if(path.Name.EndsWith("/practice-results"))
            {
                Assert.False(body.RootElement.GetProperty("enabled").GetBoolean());
                Assert.False(body.RootElement.GetProperty("truncated").GetBoolean());
                Assert.Empty(body.RootElement.GetProperty("rows").EnumerateArray());
            }
            if(path.Name.EndsWith("/homework/native/tasks"))
                Assert.Equal(taskId,body.RootElement[0].GetProperty("id").GetGuid());
            if(path.Name.EndsWith("/homework/native/assignments"))
            {
                var row=body.RootElement[0];
                Assert.Equal(assignmentId,row.GetProperty("id").GetGuid());
                Assert.Equal(pupil,row.GetProperty("membershipId").GetGuid());
                Assert.Equal(taskId,row.GetProperty("taskId").GetGuid());
                Assert.Equal(JsonValueKind.Null,row.GetProperty("scorePercent").ValueKind);
                Assert.Equal(JsonValueKind.Null,row.GetProperty("submittedAt").ValueKind);
            }
        }
        // Imported homework rows use the existing independent catalog/assignment/submission DTOs.
        var catalogRoute=api+"homework/catalog";
        using var catalogResponse=await client.GetAsync(catalogRoute);
        catalogResponse.EnsureSuccessStatusCode();
        var catalogRows=(await catalogResponse.Content.ReadFromJsonAsync<List<TeacherHomeworkCatalogView>>())!;
        var importedCatalog=Assert.Single(catalogRows);
        Assert.Equal("synthetic-hw",importedCatalog.HomeworkId);
        Assert.Equal(6,importedCatalog.TaskNumber);
        Assert.True(importedCatalog.IsActive);
        var importedRoute=api+"homework/assignments";
        using var importedResponse=await client.GetAsync(importedRoute+"?membershipId="+pupil);
        importedResponse.EnsureSuccessStatusCode();
        var imported=Assert.Single((await importedResponse.Content.ReadFromJsonAsync<List<TeacherHomeworkAssignmentView>>())!);
        Assert.Equal(pupil,imported.MembershipId);
        Assert.Equal(importedCatalog.HomeworkId,imported.HomeworkId);
        Assert.Null(imported.ScorePercent);
        Assert.Null(imported.SubmittedAt);
        Assert.Null(imported.LegacyLessonId);
        var submissionRoute=api+"homework/submissions";
        using var submissionResponse=await client.GetAsync(submissionRoute+"?membershipId="+pupil);
        submissionResponse.EnsureSuccessStatusCode();
        var submission=Assert.Single((await submissionResponse.Content.ReadFromJsonAsync<List<TeacherHomeworkSubmissionView>>())!);
        Assert.Equal(imported.Id,submission.AssignmentId);
        Assert.Equal(pupil,submission.MembershipId);
        Assert.Equal(80,submission.ScorePercent);
        Assert.Equal(60,submission.DurationSeconds);
        Assert.False(submission.IsLate);
        // Verify the ordinary optional membership filter against a second synthetic identifier.
        foreach(var route in new[]{importedRoute,submissionRoute})
        {
            using var empty=await client.GetAsync(route+"?membershipId="+foreign);
            empty.EnsureSuccessStatusCode();
            using var body=JsonDocument.Parse(await empty.Content.ReadAsStringAsync());
            Assert.Empty(body.RootElement.EnumerateArray());
        }
        // Existing results lists: same fixture, optional membership filter and dates.
        foreach(var route in new[]{"tests/history","tests/attempts","mocks/results","mocks/tasks","mocks/sessions"})
        {
            using var response=await client.GetAsync(api+route+"?membershipId="+pupil);
            response.EnsureSuccessStatusCode();
            using var body=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var schema=paths.GetProperty(api+route).GetProperty("get").GetProperty("responses").GetProperty("200").GetProperty("content").GetProperty("application/json").GetProperty("schema");
            AssertContractValue(body.RootElement,schema,definitions);
            var row=Assert.Single(body.RootElement.EnumerateArray());
            Assert.Equal(pupil,row.GetProperty("membershipId").GetGuid());
            if(route=="tests/history") { Assert.Equal("2026-11-01",row.GetProperty("testDate").GetString()); Assert.Equal(75,row.GetProperty("scorePercent").GetInt32()); }
            if(route=="tests/attempts") Assert.Equal(80,row.GetProperty("percent").GetInt32());
            if(route=="mocks/results") { Assert.Equal("2026-11-01",row.GetProperty("mockDate").GetString()); Assert.Equal(6,row.GetProperty("primaryScore").GetInt32()); }
            if(route=="mocks/tasks") { Assert.True(row.GetProperty("answered").GetBoolean()); Assert.False(row.GetProperty("isCorrect").GetBoolean()); }
            if(route=="mocks/sessions") Assert.Equal("submitted",row.GetProperty("status").GetString());
        }
        // Context-specific list contracts, using existing lesson and assignment operations.
        using var lessonResponse=await client.PostAsJsonAsync(api+"lessons",new TeacherLessonWriteRequest(Guid.NewGuid(),DateTimeOffset.UtcNow,
            [new TeacherLessonParticipantRequest(pupil,60,null,null,"Unknown")],IndividualClassId:cls));
        lessonResponse.EnsureSuccessStatusCode();
        var lessonId=(await lessonResponse.Content.ReadFromJsonAsync<TeacherLessonWriteResponse>())!.LessonId;
        using var classAssignment=await client.PostAsJsonAsync(api+"homework/native/context-assignments",
            new AssignNativeTaskRequest(Guid.NewGuid(),taskId,[pupil],48,IndividualClassId:cls,LessonId:lessonId));
        classAssignment.EnsureSuccessStatusCode();
        var classAssignmentId=(await classAssignment.Content.ReadFromJsonAsync<Guid[]>())!.Single();
        var batchId=Guid.NewGuid();
        using var groupAssignment=await client.PostAsJsonAsync(api+"homework/native/context-assignments",
            new AssignNativeTaskRequest(batchId,taskId,[pupil],72,GroupClassId:groupId));
        groupAssignment.EnsureSuccessStatusCode();
        var groupAssignmentId=(await groupAssignment.Content.ReadFromJsonAsync<Guid[]>())!.Single();
        foreach(var (template,contextId,expectedIds) in new (string,Guid,Guid[])[]{
            ("/api/v1/teacher/classes/{classId}/homework",cls,[assignmentId,classAssignmentId]),
            ("/api/v1/teacher/groups/{groupId}/homework",groupId,[groupAssignmentId]),
            ("/api/v1/teacher/lessons/{lessonId}/homework",lessonId,[classAssignmentId])})
        {
            var parameter=paths.GetProperty(template).GetProperty("get").GetProperty("parameters")[0].GetProperty("name").GetString();
            var route=template.Replace("{"+parameter+"}",contextId.ToString());
            using var response=await client.GetAsync(route);
            response.EnsureSuccessStatusCode();
            using var body=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var schema=ReadOperationSchema(paths,template);
            AssertContractValue(body.RootElement,schema,definitions);
            Assert.Equal(expectedIds.Order(),body.RootElement.EnumerateArray().Select(row=>row.GetProperty("id").GetGuid()).Order());
            foreach(var row in body.RootElement.EnumerateArray())
            {
                Assert.Equal(pupil,row.GetProperty("membershipId").GetGuid());
                Assert.Equal(taskId,row.GetProperty("taskId").GetGuid());
                if(row.GetProperty("id").GetGuid()==classAssignmentId)
                {
                    Assert.Equal(cls,row.GetProperty("individualClassId").GetGuid());
                    Assert.Equal(lessonId,row.GetProperty("lessonId").GetGuid());
                }
                if(row.GetProperty("id").GetGuid()==groupAssignmentId)
                {
                    Assert.Equal(groupId,row.GetProperty("groupClassId").GetGuid());
                    Assert.Equal(batchId,row.GetProperty("assignmentBatchId").GetGuid());
                }
            }
        }
        // Existing zero-based paging and optional filters, with actual nonempty rows.
        const string pageTemplate="/api/v1/teacher/students/{membershipId}/homework";
        var pageRoute=pageTemplate.Replace("{membershipId}",pupil.ToString());
        var pageSchema=paths.GetProperty(pageTemplate).GetProperty("get").GetProperty("responses").GetProperty("200").GetProperty("content").GetProperty("application/json").GetProperty("schema");
        async Task<JsonElement> ReadPage(string query)
        {
            using var response=await client.GetAsync(pageRoute+query);
            response.EnsureSuccessStatusCode();
            using var body=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            AssertContractValue(body.RootElement,pageSchema,definitions);
            Assert.Equal(0,body.RootElement.GetProperty("page").GetInt32());
            Assert.Equal(20,body.RootElement.GetProperty("pageSize").GetInt32());
            return body.RootElement.Clone();
        }
        var homeworkPage=await ReadPage("");
        Assert.Equal(3,homeworkPage.GetProperty("total").GetInt32());
        Assert.Equal(new[]{assignmentId,classAssignmentId,groupAssignmentId}.Order(),
            homeworkPage.GetProperty("items").EnumerateArray().Select(row=>row.GetProperty("id").GetGuid()).Order());
        var groupPage=await ReadPage("?page=999&results=false&classId="+groupId+"&classKind=group");
        Assert.Equal(1,groupPage.GetProperty("total").GetInt32());
        var groupRow=Assert.Single(groupPage.GetProperty("items").EnumerateArray());
        Assert.Equal(groupAssignmentId,groupRow.GetProperty("id").GetGuid());
        var month=groupRow.GetProperty("assignedAt").GetDateTimeOffset().ToOffset(TimeSpan.FromHours(3))
            .ToString("yyyy-MM",System.Globalization.CultureInfo.InvariantCulture);
        var monthPage=await ReadPage("?month="+month+"&classId="+groupId+"&classKind=group");
        Assert.Equal(1,monthPage.GetProperty("total").GetInt32());
        var classPage=await ReadPage("?classId="+cls+"&classKind=individual");
        Assert.Equal(classAssignmentId,Assert.Single(classPage.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        var resultsPage=await ReadPage("?results=true");
        Assert.Equal(0,resultsPage.GetProperty("total").GetInt32());
        Assert.Empty(resultsPage.GetProperty("items").EnumerateArray());
        // Existing library and curriculum reads, after their synthetic lesson exists.
        using var folderResponse=await client.PostAsJsonAsync(api+"library-folders",new CreateLibraryFolderRequest(Guid.NewGuid(),"Contract folder"));
        folderResponse.EnsureSuccessStatusCode();
        var folderId=(await folderResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var fileBytes=System.Text.Encoding.UTF8.GetBytes("Contract worksheet");
        using var upload=await client.PostAsync(api+"files/"+Guid.NewGuid()+"?fileName=worksheet.txt&title=Contract",new ByteArrayContent(fileBytes));
        upload.EnsureSuccessStatusCode();
        var material=(await upload.Content.ReadFromJsonAsync<TeacherMaterialView>())!;
        using var move=await client.PostAsJsonAsync(api+"materials/"+material.Id+"/move",new MoveMaterialRequest(Guid.NewGuid(),material.Revision,folderId));
        move.EnsureSuccessStatusCode();
        using var classLink=await client.PostAsJsonAsync(api+"class-materials",new TeacherClassMaterialWriteRequest(Guid.NewGuid(),cls,"individual",material.Id));
        classLink.EnsureSuccessStatusCode();
        using var lessonLink=await client.PostAsJsonAsync(api+"lesson-materials",new TeacherLessonMaterialWriteRequest(Guid.NewGuid(),lessonId,material.Id));
        lessonLink.EnsureSuccessStatusCode();
        using var topicResponse=await client.PostAsJsonAsync(api+"class-topics",new TeacherClassTopicCreateRequest(Guid.NewGuid(),cls,"individual","Contract topic"));
        topicResponse.EnsureSuccessStatusCode();
        var topic=(await topicResponse.Content.ReadFromJsonAsync<TeacherClassTopicView>())!;
        using var topicMaterial=await client.PostAsJsonAsync(api+"topic-materials",new TeacherTopicMaterialRequest(Guid.NewGuid(),topic.Id,material.Id));
        topicMaterial.EnsureSuccessStatusCode();
        using var topicTask=await client.PostAsJsonAsync(api+"topic-tasks",new TeacherTopicTaskRequest(Guid.NewGuid(),topic.Id,taskId));
        topicTask.EnsureSuccessStatusCode();
        using var lessonTopics=await client.PostAsJsonAsync(api+"lesson-topics",new TeacherLessonTopicRequest(lessonId,0,[topic.Id]));
        lessonTopics.EnsureSuccessStatusCode();
        using var recording=await client.PostAsJsonAsync(api+"recordings",new RecordingWriteRequest(Guid.NewGuid(),lessonId,"Contract recording","https://recording.example.invalid/lesson"));
        recording.EnsureSuccessStatusCode();
        foreach(var route in libraryRoutes)
        {
            using var response=await client.GetAsync(route);
            response.EnsureSuccessStatusCode();
            using var body=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var schema=ReadOperationSchema(paths,route);
            AssertContractValue(body.RootElement,schema,definitions);
            var row=Assert.Single(body.RootElement.EnumerateArray());
            if(route.EndsWith("/library-folders")) Assert.Equal(folderId,row.GetProperty("id").GetGuid());
            if(route.EndsWith("/materials"))
            {
                Assert.Equal(material.Id,row.GetProperty("id").GetGuid());
                Assert.Equal(folderId,row.GetProperty("folderId").GetGuid());
            }
            if(route.EndsWith("/materials") || route.EndsWith("-materials"))
            {
                Assert.Equal(material.FileId,row.GetProperty("fileId").GetGuid());
                Assert.Equal((long)fileBytes.Length,row.GetProperty("sizeBytes").GetInt64());
            }
            if(route.EndsWith("/lesson-topics")) Assert.Equal(topic.Id,Assert.Single(row.GetProperty("topicIds").EnumerateArray()).GetGuid());
            if(route.EndsWith("/topic-tasks")) Assert.Equal(taskId,row.GetProperty("taskId").GetGuid());
            if(route.EndsWith("/recordings")) { Assert.Equal(lessonId,row.GetProperty("lessonId").GetGuid()); Assert.True(row.GetProperty("isAvailable").GetBoolean()); }
        }
        // Finance reads: disposable invoices/payments and existing class prices, no provider.
        async Task<JsonElement> ReadFinance(string template,string route)
        {
            using var response=await client.GetAsync(route);
            response.EnsureSuccessStatusCode();
            using var body=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var schema=ReadOperationSchema(paths,template);
            AssertContractValue(body.RootElement,schema,definitions);
            return body.RootElement.Clone();
        }
        var prices=await ReadFinance(financeRoutes[0],financeRoutes[0]);
        Assert.Equal(2,prices.GetArrayLength());
        var individualPrice=prices.EnumerateArray().Single(x=>x.GetProperty("id").GetGuid()==cls);
        using var setPrice=await client.PatchAsJsonAsync(financeRoutes[0]+"/individual/"+cls,new{
            expectedRevision=individualPrice.GetProperty("revision").GetInt32(),priceAmount=1234.56m,priceCurrency="RUB",priceBasis="lesson"});
        setPrice.EnsureSuccessStatusCode();
        prices=await ReadFinance(financeRoutes[0],financeRoutes[0]);
        Assert.Equal(1234.56m,prices.EnumerateArray().Single(x=>x.GetProperty("id").GetGuid()==cls).GetProperty("priceAmount").GetDecimal());
        Assert.Equal(JsonValueKind.Null,prices.EnumerateArray().Single(x=>x.GetProperty("id").GetGuid()==groupId).GetProperty("priceAmount").ValueKind);
        using var invoiceResponse=await client.PostAsJsonAsync(financeRoutes[1],new{requestId=Guid.NewGuid(),membershipId=pupil,description="Synthetic contract invoice",amount=1234.56m,dueOn="2026-01-02"});
        invoiceResponse.EnsureSuccessStatusCode();
        var invoiceId=(await invoiceResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var paymentRoute=financeRoutes[2].Replace("{id}",invoiceId.ToString());
        Assert.Empty((await ReadFinance(financeRoutes[2],paymentRoute)).EnumerateArray());
        using var paymentResponse=await client.PostAsJsonAsync(paymentRoute,new{requestId=Guid.NewGuid(),amount=12.34m,receivedOn="2026-01-01"});
        paymentResponse.EnsureSuccessStatusCode();
        var invoices=await ReadFinance(financeRoutes[1],financeRoutes[1]);
        var invoice=Assert.Single(invoices.EnumerateArray());
        Assert.Equal(invoiceId,invoice.GetProperty("id").GetGuid());
        Assert.Equal(pupil,invoice.GetProperty("membershipId").GetGuid());
        Assert.Equal(1234.56m,invoice.GetProperty("amount").GetDecimal());
        Assert.Equal(12.34m,invoice.GetProperty("paid").GetDecimal());
        Assert.Equal("2026-01-02",invoice.GetProperty("dueOn").GetString());
        Assert.Equal(JsonValueKind.Null,invoice.GetProperty("cancelledAt").ValueKind);
        var paidRow=Assert.Single((await ReadFinance(financeRoutes[2],paymentRoute)).EnumerateArray());
        Assert.Equal(12.34m,paidRow.GetProperty("amount").GetDecimal());
        Assert.Equal("2026-01-01",paidRow.GetProperty("receivedOn").GetString());
        Assert.Equal(JsonValueKind.Null,paidRow.GetProperty("note").ValueKind);
        // Exact query variants share routes, not response types. Verify both shapes using the existing disposable fixture.
        async Task<JsonElement> ReadVariant(string template,string route,string? operation=null)
        {
            using var response=await client.GetAsync(route);
            response.EnsureSuccessStatusCode();
            using var body=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            AssertContractValue(body.RootElement,ReadOperationSchema(paths,template,operation),definitions);
            return body.RootElement.Clone();
        }
        var compact=await ReadVariant(api+"students",api+"students?summary=dashboard","listDashboardStudents");
        Assert.Equal(pupil,Assert.Single(compact.EnumerateArray()).GetProperty("membershipId").GetGuid());
        var debt=await ReadVariant(financeRoutes[1],financeRoutes[1]+"?summary=dashboard&day=2026-01-03","getDashboardDebts");
        Assert.Equal(1L,debt.GetProperty("total").GetInt64());
        Assert.Equal(1222.22m,Assert.Single(debt.GetProperty("items").EnumerateArray()).GetProperty("amount").GetDecimal());
        var rangeFrom=Uri.EscapeDataString(DateTimeOffset.UtcNow.AddDays(-1).ToString("O"));
        var rangeTo=Uri.EscapeDataString(DateTimeOffset.UtcNow.AddDays(1).ToString("O"));
        var bounded=await ReadVariant(api+"lessons",api+"lessons?from="+rangeFrom+"&to="+rangeTo,"listLessonsInRange");
        Assert.Contains(bounded.EnumerateArray(),r=>r.GetProperty("id").GetGuid()==lessonId);
        Assert.Equal(HttpStatusCode.BadRequest,(await client.GetAsync(api+"lessons?from="+rangeFrom)).StatusCode);
        var materialPage=await ReadVariant(api+"materials",api+"materials?pageSize=1","getMaterialPage");
        Assert.Equal(material.Id,Assert.Single(materialPage.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null,materialPage.GetProperty("nextCursor").ValueKind);
        var materialCatalog=await ReadVariant(api+"materials",api+"materials?pageSize=8&catalog=true&folder="+folderId+"&kind=file","getMaterialCatalog");
        Assert.Equal(material.Id,Assert.Single(materialCatalog.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Equal(folderId,Assert.Single(materialCatalog.GetProperty("totals").EnumerateArray()).GetProperty("folderId").GetGuid());
        var mixed=await ReadVariant(api+"materials",api+"materials?pageSize=1&catalog=true&mixed=true&folder=&kind=all","getMixedLibrary");
        Assert.Equal(1,mixed.GetProperty("mixedVersion").GetInt32());
        var cursor=mixed.GetProperty("nextCursor").GetString();
        Assert.False(string.IsNullOrEmpty(cursor));
        var mixedNext=await ReadVariant(api+"materials",api+"materials?pageSize=1&catalog=true&mixed=true&folder=&kind=all&cursor="+Uri.EscapeDataString(cursor!),"getMixedLibrary");
        Assert.Equal(new[]{"material:"+material.Id,"task:"+taskId}.Order(),
            mixed.GetProperty("order").EnumerateArray().Concat(mixedNext.GetProperty("order").EnumerateArray()).Select(x=>x.GetString()!).Order());
        Assert.Equal(JsonValueKind.Null,mixedNext.GetProperty("nextCursor").ValueKind);
        var announcementSchema=ReadOperationSchema(paths,announcementTemplate);
        Assert.Equal(50,announcementSchema.GetProperty("maxItems").GetInt32());
        foreach(var (kind,classId) in new (string,Guid)[]{("individual",cls),("group",groupId)})
        {
            var route=announcementTemplate.Replace("{kind}",kind).Replace("{classId}",classId.ToString());
            var empty=await ReadVariant(announcementTemplate,route);
            Assert.Empty(empty.EnumerateArray());
            // Seed only the disposable integration fixture through the existing API.
            var announcement=new PublishClassAnnouncement(Guid.NewGuid(),"Расписание "+kind,"Занятие в 17:00");
            using var seed=await client.PostAsJsonAsync(route,announcement);
            Assert.Equal(HttpStatusCode.Created,seed.StatusCode);
            using var response=await client.GetAsync(route);
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore == true);
            using var data=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            AssertContractValue(data.RootElement,announcementSchema,definitions);
            var row=Assert.Single(data.RootElement.EnumerateArray());
            Assert.Equal(announcement.RequestId,row.GetProperty("id").GetGuid());
            Assert.Equal(announcement.Title,row.GetProperty("title").GetString());
            Assert.Equal(announcement.Body,row.GetProperty("body").GetString());
        }
        var individualAnnouncementRoute=announcementTemplate.Replace("{kind}","individual").Replace("{classId}",cls.ToString());
        using(var differentWorkspace=factory.CreateClient())
        {
            using var otherLogin=await LoginAsync(differentWorkspace,"contract-south","contract-south@example.invalid",Password);
            otherLogin.EnsureSuccessStatusCode();
            differentWorkspace.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await otherLogin.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
            using var denied=await differentWorkspace.GetAsync(individualAnnouncementRoute);
            Assert.Equal(HttpStatusCode.NotFound,denied.StatusCode);
        }
        using(var wrongKind=await client.GetAsync(announcementTemplate.Replace("{kind}","group").Replace("{classId}",cls.ToString())))
            Assert.Equal(HttpStatusCode.NotFound,wrongKind.StatusCode);
        var recordingId=(await recording.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var recordingSource=await ReadVariant(extendedRoutes[1],api+"recordings/"+recordingId+"/source");
        Assert.Equal("https://recording.example.invalid/lesson",recordingSource.GetProperty("url").GetString());
        var feedbackRoute=api+"students/"+pupil+"/feedback";
        var feedback=await ReadVariant(extendedRoutes[2],feedbackRoute);
        Assert.Equal(JsonValueKind.Null,feedback.GetProperty("draft").ValueKind);
        var currentFeedback=feedback.GetProperty("current");
        Assert.Equal(pupil,currentFeedback.GetProperty("membershipId").GetGuid());
        Assert.NotEmpty(currentFeedback.GetProperty("data").GetProperty("lessons").EnumerateArray());
        var postFeedback=paths.GetProperty(extendedRoutes[2]).GetProperty("post");
        var feedbackEndpoint=Assert.Single(endpoints,e=>
            ("/"+e.RoutePattern.RawText!.Trim('/')).Replace(":guid","")==extendedRoutes[2] &&
            e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains("POST")==true);
        Assert.Contains(feedbackEndpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy=="teacher");
        var feedbackMember=Assert.Single(postFeedback.GetProperty("parameters").EnumerateArray());
        Assert.Equal("membershipId",feedbackMember.GetProperty("name").GetString());
        Assert.Equal("path",feedbackMember.GetProperty("in").GetString());
        Assert.True(feedbackMember.GetProperty("required").GetBoolean());
        AssertContractType(typeof(Guid),feedbackMember.GetProperty("schema"));
        var feedbackRequest=postFeedback.GetProperty("requestBody");
        Assert.True(feedbackRequest.GetProperty("required").GetBoolean());
        static JsonElement JsonSchema(JsonElement wrapper)=>wrapper.GetProperty("content").GetProperty("application/json").GetProperty("schema");
        var write=new SaveFeedbackRequest(Guid.NewGuid(),0,currentFeedback.GetProperty("generatedAt").GetDateTimeOffset(),"Synthetic report","Synthetic report body");
        AssertContractValue(JsonSerializer.SerializeToElement(write,new JsonSerializerOptions(JsonSerializerDefaults.Web)),JsonSchema(feedbackRequest),definitions);
        var responseContracts=postFeedback.GetProperty("responses");
        using(var unauthenticated=factory.CreateClient())
        using(var rejected=await unauthenticated.PostAsJsonAsync(feedbackRoute,write))
            Assert.Equal(HttpStatusCode.Unauthorized,rejected.StatusCode);
        foreach(var status in new[]{HttpStatusCode.Created,HttpStatusCode.OK})
        {
            using var saveFeedback=await client.PostAsJsonAsync(feedbackRoute,write);
            Assert.Equal(status,saveFeedback.StatusCode);
            var draft=await saveFeedback.Content.ReadFromJsonAsync<JsonElement>();
            AssertContractValue(draft,JsonSchema(responseContracts.GetProperty(((int)status).ToString())),definitions);
            Assert.Equal(1,draft.GetProperty("revision").GetInt32());
            Assert.Equal(write.Body,draft.GetProperty("body").GetString());
            Assert.Equal(write.GeneratedAt,draft.GetProperty("snapshot").GetProperty("generatedAt").GetDateTimeOffset());
        }
        var savedFeedback=await ReadVariant(extendedRoutes[2],feedbackRoute);
        Assert.Equal(1,savedFeedback.GetProperty("draft").GetProperty("revision").GetInt32());
        Assert.Equal("Synthetic report",savedFeedback.GetProperty("draft").GetProperty("title").GetString());
        foreach(var (source,suffix) in new (string,string)[]{("imported","Imported"),("tests","Tests"),("liveTests","LiveTests"),("mocks","Mocks"),("mockTasks","MockTasks"),("mockSessions","MockSessions")})
        {
            var historyRoute=api+"students/"+pupil+"/history?source="+source;
            var historyPage=await ReadVariant(extendedRoutes[3],historyRoute,"getPupilHistory"+suffix);
            var historyRow=Assert.Single(historyPage.GetProperty("items").EnumerateArray());
            Assert.Equal(pupil,historyRow.GetProperty("membershipId").GetGuid());
            Assert.Equal(source,historyRow.GetProperty("source").GetString());
            if(source=="imported")Assert.Single(historyRow.GetProperty("attempts").EnumerateArray());
            else Assert.Equal(JsonValueKind.Null,historyRow.GetProperty("attempts").ValueKind);
            var emptyHistory=await ReadVariant(extendedRoutes[3],historyRoute+"&month=2040-01","getPupilHistory"+suffix);
            Assert.Empty(emptyHistory.GetProperty("items").EnumerateArray());
        }
        var accessRoute=extendedRoutes[0];
        var workspace=await ReadVariant(accessRoute,accessRoute);
        Assert.Equal(north.MembershipId,Assert.Single(workspace.GetProperty("members").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Empty(workspace.GetProperty("invitations").EnumerateArray());
        using var invitation=await client.PostAsJsonAsync(accessRoute+"/invitations",new{email="contract-invite@example.invalid"});
        invitation.EnsureSuccessStatusCode();
        workspace=await ReadVariant(accessRoute,accessRoute);
        Assert.Equal("contract-invite@example.invalid",Assert.Single(workspace.GetProperty("invitations").EnumerateArray()).GetProperty("email").GetString());
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"students/"+foreign+"/feedback")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"students/"+foreign+"/history?source=tests")).StatusCode);
        // Same contract has an owner-only policy; a synthetic teacher may not read it.
        await SeedAsync(factory,"contract-teacher","contract-teacher@example.invalid","teacher");
        using var nonOwner=factory.CreateClient();
        using var nonOwnerLogin=await LoginAsync(nonOwner,"contract-teacher","contract-teacher@example.invalid",Password);
        nonOwnerLogin.EnsureSuccessStatusCode();
        nonOwner.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await nonOwnerLogin.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        Assert.Equal(HttpStatusCode.Forbidden,(await nonOwner.GetAsync(accessRoute)).StatusCode);
        // Exercise populated nullable fields as well as the new-account defaults above.
        using var displayName=await client.PatchAsJsonAsync(api+"profile",new{displayName="Contract teacher"});
        displayName.EnsureSuccessStatusCode();
        using var reminders=await client.PatchAsJsonAsync(api+"profile/settings/reminders",new{lessonReminders=true,overdueInvoiceReminders=false});
        reminders.EnsureSuccessStatusCode();
        using var payment=await client.PatchAsJsonAsync(api+"profile/settings/payment-details",new{recipient="Synthetic recipient",bank="Synthetic bank",url="https://payment.example.invalid/"});
        payment.EnsureSuccessStatusCode();
        foreach(var route in new[]{"/api/v1/teacher/profile","/api/v1/teacher/profile/settings"})
        {
            using var response=await client.GetAsync(route);
            response.EnsureSuccessStatusCode();
            using var body=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var schema=ReadOperationSchema(paths,route);
            AssertContractValue(body.RootElement,schema,definitions);
            if(route.EndsWith("/settings"))
            {
                Assert.True(body.RootElement.GetProperty("lessonReminders").GetBoolean());
                Assert.Equal("Synthetic recipient",body.RootElement.GetProperty("paymentRecipient").GetString());
                Assert.Equal("https://payment.example.invalid/",body.RootElement.GetProperty("paymentUrl").GetString());
            }
            else Assert.Equal("Contract teacher",body.RootElement.GetProperty("displayName").GetString());
        }
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"students/"+foreign)).StatusCode);
        using var logout=await client.PostAsync("/api/v1/teacher-sessions/logout",null);
        logout.EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(api+"programs")).StatusCode);
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses_ProfilePatch()
    {
        const string route = "/api/v1/teacher/profile";
        const string email = "contract-profile@example.invalid";
        const string workspace = "contract-profile";
        await ResetAsync(factory);
        var teacher = await SeedAsync(factory, workspace, email, "owner");
        using var doc = ReadTeacherContract();
        var paths = doc.RootElement.GetProperty("paths");
        var definitions = doc.RootElement.GetProperty("components").GetProperty("schemas");
        var operation = paths.GetProperty(route).GetProperty("patch");
        Assert.Equal("updateProfile", operation.GetProperty("operationId").GetString());
        var request = operation.GetProperty("requestBody");
        Assert.True(request.GetProperty("required").GetBoolean());
        var inputSchema = request.GetProperty("content").GetProperty("application/json").GetProperty("schema");
        Assert.Equal("displayName", Assert.Single(inputSchema.GetProperty("required").EnumerateArray()).GetString());
        var responses = operation.GetProperty("responses");
        var outputSchema = responses.GetProperty("200").GetProperty("content").GetProperty("application/json").GetProperty("schema");
        var endpoint = Assert.Single(factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
            e => "/" + e.RoutePattern.RawText!.Trim('/') == route &&
                 e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains("PATCH") == true);
        Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(), a => a.Policy == "teacher");

        using var client = factory.CreateClient();
        using var anonymous = await client.PatchAsJsonAsync(route, new { displayName = "Anonymous" });
        Assert.True(responses.TryGetProperty("401", out _));
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        using var login = await LoginAsync(client, workspace, email, Password);
        login.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
            (await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);

        void CheckProfile(JsonElement row, JsonElement schema, string? name)
        {
            AssertContractValue(row, schema, definitions);
            Assert.Equal(email, row.GetProperty("email").GetString());
            Assert.Equal(workspace, row.GetProperty("workspace").GetString());
            Assert.Equal("owner", row.GetProperty("role").GetString());
            Assert.Equal(name, row.GetProperty("displayName").GetString());
        }

        var getSchema = ReadOperationSchema(paths, route);
        CheckProfile(await client.GetFromJsonAsync<JsonElement>(route), getSchema, null);
        const string finalName = "Имя преподавателя";
        foreach (var raw in new[] { "  " + new string('Я', 120) + "  ", "  " + finalName + "  ", "  " + finalName + "  " })
        {
            var input = new { displayName = raw };
            AssertContractValue(JsonSerializer.SerializeToElement(input), inputSchema, definitions);
            using var saved = await client.PatchAsJsonAsync(route, input);
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            Assert.True(saved.Headers.CacheControl?.NoStore == true);
            CheckProfile(await saved.Content.ReadFromJsonAsync<JsonElement>(), outputSchema, raw.Trim());
            CheckProfile(await client.GetFromJsonAsync<JsonElement>(route), getSchema, raw.Trim());
        }

        Assert.True(responses.TryGetProperty("400", out _));
        foreach (var invalid in new object[] { new { }, new { displayName = (string?)null }, new { displayName = " " },
                     new { displayName = "a\nb" }, new { displayName = new string('Я', 121) } })
        {
            using var rejected = await client.PatchAsJsonAsync(route, invalid);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        CheckProfile(await client.GetFromJsonAsync<JsonElement>(route), getSchema, finalName);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var rows = await db.Database.SqlQuery<string>($"""
            SELECT "DisplayName" AS "Value" FROM platform."TeacherProfiles" WHERE "TeacherUserId"={teacher.TeacherId}
            """).ToArrayAsync();
        Assert.Equal(finalName, Assert.Single(rows));
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses_LessonWrites()
    {
        await ResetAsync(factory);
        var north = await SeedAsync(factory,"lessons-contract-north","lesson-contract-north@example.invalid","owner");
        var south = await SeedAsync(factory,"lessons-contract-south","lesson-contract-south@example.invalid","owner");
        var pupil = await SeedStudentAsync(factory,north.WorkspaceId,"Lesson pupil",true);
        var other = await SeedStudentAsync(factory,south.WorkspaceId,"Other pupil",true);
        using var doc = ReadTeacherContract();
        var definitions = doc.RootElement.GetProperty("components").GetProperty("schemas");
        var paths = doc.RootElement.GetProperty("paths");
        const string lessons = "/api/v1/teacher/lessons";
        const string correction = lessons + "/{lessonId}/correct";
        const string feedback = lessons + "/{lessonId}/participants/{membershipId}/result";
        var routes = new[] { lessons, correction, feedback };
        string Resolve(string route, Guid id, Guid member) => route.Replace("{lessonId}",id.ToString())
            .Replace("{membershipId}",member.ToString());
        JsonElement Post(string route) => paths.GetProperty(route).GetProperty("post");
        static JsonElement JsonSchema(JsonElement wrapper) => wrapper.GetProperty("content")
            .GetProperty("application/json").GetProperty("schema");
        using var client = factory.CreateClient();
        foreach (var route in routes)
        {
            var endpoint = Assert.Single(factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
                e => ("/"+e.RoutePattern.RawText!.Trim('/')).Replace(":guid","")==route &&
                    e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains("POST") == true);
            Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(), a => a.Policy == "teacher");
            Assert.True(Post(route).GetProperty("requestBody").GetProperty("required").GetBoolean());
            var contractParameters = Post(route).TryGetProperty("parameters",out var parameters)
                ? parameters.EnumerateArray().ToArray() : [];
            Assert.Equal(endpoint.RoutePattern.Parameters.Select(x=>x.Name),
                contractParameters.Select(p=>p.GetProperty("name").GetString()!));
            foreach(var p in contractParameters)
            {
                Assert.True(p.GetProperty("required").GetBoolean());
                Assert.Equal("path", p.GetProperty("in").GetString());
                AssertContractType(typeof(Guid),p.GetProperty("schema"));
            }
            using var unauthorized = await client.PostAsJsonAsync(Resolve(route,Guid.NewGuid(),pupil),new { });
            AssertStatus(route,HttpStatusCode.Unauthorized,unauthorized);
        }
        using var login=await LoginAsync(client,"lessons-contract-north","lesson-contract-north@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
            (await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        using var cls=await client.PostAsJsonAsync("/api/v1/teacher/classes",new { requestId=Guid.NewGuid(),studentMembershipId=pupil,title="Class for lesson" });
        cls.EnsureSuccessStatusCode();
        var classId=(await cls.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var date=new DateTimeOffset(2027,1,5,11,45,0,TimeSpan.FromHours(3));
        var participant=new TeacherLessonParticipantRequest(pupil,60,null,null,"Unknown");
        var create=new TeacherLessonWriteRequest(Guid.NewGuid(),date,[participant],IndividualClassId:classId,Title:"Synthetic calendar lesson");
        Guid lessonId;
        using (var saved=await Send(lessons,create,HttpStatusCode.Created))
        {
            var body=await AssertResponse(lessons,saved);
            lessonId=body.GetProperty("lessonId").GetGuid();
            Assert.Equal($"{lessons}/{lessonId}",saved.Headers.Location?.OriginalString);
            Assert.Equal(1,body.GetProperty("participantCount").GetInt32());
        }
        using (var replay=await Send(lessons,create,HttpStatusCode.OK))
            Assert.Equal(lessonId,(await AssertResponse(lessons,replay)).GetProperty("lessonId").GetGuid());
        using (await Send(lessons,create with { Title="different and conflicting" },HttpStatusCode.Conflict)) { }
        using (await Send(lessons,create with { RequestId=Guid.NewGuid(), Participants=[participant with { MembershipId=other }] },HttpStatusCode.NotFound)) { }
        using (await Send(lessons,create with { RequestId=Guid.NewGuid(), Participants=[] },HttpStatusCode.BadRequest)) { }

        var source=await Load();
        Assert.Equal(date,source.LessonAt);
        Assert.Equal(classId,source.IndividualClassId);
        Assert.Null(source.CompletedAt);
        var movedAt=date.AddMinutes(45);
        var moved=new TeacherLessonCorrectionRequest(source.Revision,movedAt,[participant with { AttendanceStatus="Present" }],Complete:true);
        string revision;
        using (var saved=await Send(correction,moved,HttpStatusCode.OK,lessonId))
        {
            var value=await AssertResponse(correction,saved);
            revision=value.GetProperty("revision").GetString()!;
            Assert.NotEqual(source.Revision,revision);
            Assert.Equal(movedAt,value.GetProperty("lessonAt").GetDateTimeOffset());
            Assert.Equal("Present",value.GetProperty("participants")[0].GetProperty("attendanceStatus").GetString());
            Assert.NotEqual(JsonValueKind.Null,value.GetProperty("completedAt").ValueKind);
        }
        using (var replay=await Send(correction,moved,HttpStatusCode.OK,lessonId))
            Assert.Equal(revision,(await AssertResponse(correction,replay)).GetProperty("revision").GetString());
        using (await Send(correction,moved with { LessonAt=movedAt.AddDays(1) },HttpStatusCode.Conflict,lessonId)) { }
        using (await Send(correction,moved with { Participants=[participant with { MembershipId=other }] },HttpStatusCode.BadRequest,lessonId)) { }
        using (await Send(correction,moved,HttpStatusCode.NotFound,Guid.NewGuid())) { }

        var comment = new TeacherLessonFeedbackRequest(revision,"positive","  Good progress  ");
        string reviewed;
        using (var saved=await Send(feedback,comment,HttpStatusCode.OK,lessonId,pupil))
        {
            var value=await AssertResponse(feedback,saved);
            reviewed=value.GetProperty("revision").GetString()!;
            Assert.NotEqual(revision,reviewed);
            Assert.Equal("Good progress",value.GetProperty("participants")[0].GetProperty("feedback").GetString());
        }
        using (var replay=await Send(feedback,comment,HttpStatusCode.OK,lessonId,pupil))
            Assert.Equal(reviewed,(await AssertResponse(feedback,replay)).GetProperty("revision").GetString());
        using (await Send(feedback,comment with { Feedback="Stale" },HttpStatusCode.Conflict,lessonId,pupil)) { }
        using (await Send(feedback,comment,HttpStatusCode.NotFound,lessonId,other)) { }

        var final=await Load();
        Assert.Equal(movedAt,final.LessonAt);
        Assert.Equal(reviewed,final.Revision);
        Assert.Equal(classId,final.IndividualClassId);
        var attendance=Assert.Single(final.Participants);
        Assert.Equal(pupil,attendance.MembershipId);
        Assert.Equal("Present",attendance.AttendanceStatus);
        Assert.Equal("positive",attendance.Reaction);
        Assert.Equal("Good progress",attendance.Feedback);
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(1,await db.Lessons.CountAsync(x=>x.WorkspaceId==north.WorkspaceId));
        Assert.Equal(1,await db.LessonParticipants.CountAsync(x=>x.LessonId==lessonId && x.WorkspaceId==north.WorkspaceId));

        void AssertStatus(string route,HttpStatusCode expected,HttpResponseMessage response)
        {
            Assert.True(Post(route).GetProperty("responses").TryGetProperty(((int)expected).ToString(),out _));
            Assert.Equal(expected,response.StatusCode);
        }
        async Task<HttpResponseMessage> Send<T>(string route,T body,HttpStatusCode status, Guid id = default, Guid member = default)
        {
            AssertContractValue(JsonSerializer.SerializeToElement(body,new JsonSerializerOptions(JsonSerializerDefaults.Web)),
                JsonSchema(Post(route).GetProperty("requestBody")),definitions);
            var response=await client.PostAsJsonAsync(Resolve(route,id,member),body);
            AssertStatus(route,status,response);
            return response;
        }
        async Task<JsonElement> AssertResponse(string route,HttpResponseMessage http)
        {
            var value=await http.Content.ReadFromJsonAsync<JsonElement>();
            AssertContractValue(value,JsonSchema(Post(route).GetProperty("responses").GetProperty(((int)http.StatusCode).ToString())),definitions);
            return value;
        }
        async Task<TeacherLessonView> Load() => Assert.Single((await client.GetFromJsonAsync<List<TeacherLessonView>>(lessons))!);
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses_NativeHomeworkWrites()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"contract-native","contract-native@example.invalid","owner");
        var program=await SeedProgramAsync(factory,owner.WorkspaceId);
        using var teacher=factory.CreateClient();
        using var student=factory.CreateClient();
        using var anonymous=factory.CreateClient();
        using var doc=ReadTeacherContract();
        var paths=doc.RootElement.GetProperty("paths");
        var definitions=doc.RootElement.GetProperty("components").GetProperty("schemas");
        const string prefix="/api/v1/teacher/homework/native/";
        const string taskPath=prefix+"tasks", assign=prefix+"assignments", context=prefix+"context-assignments", groupAssign=prefix+"group-assignments", grade=prefix+"grades";
        const string submit="/api/v1/homework/native/submissions", studentList="/api/v1/homework/native/assignments";
        JsonElement Post(string path)=>paths.GetProperty(path).GetProperty("post");
        static JsonElement JsonSchema(JsonElement wrapper)=>wrapper.GetProperty("content").GetProperty("application/json").GetProperty("schema");
        void Status(JsonElement endpoint,HttpStatusCode expected,HttpResponseMessage response)
        {
            Assert.True(endpoint.GetProperty("responses").TryGetProperty(((int)expected).ToString(),out _));
            Assert.Equal(expected,response.StatusCode);
        }
        async Task<JsonElement> Send<T>(HttpClient actor,string path,T request,HttpStatusCode expected)
        {
            var spec=Post(path);
            AssertContractValue(JsonSerializer.SerializeToElement(request,new JsonSerializerOptions(JsonSerializerDefaults.Web)),
                JsonSchema(spec.GetProperty("requestBody")),definitions);
            using var response=await actor.PostAsJsonAsync(path,request);
            Status(spec,expected,response);
            if(!response.IsSuccessStatusCode)return default;
            var value=await response.Content.ReadFromJsonAsync<JsonElement>();
            AssertContractValue(value,JsonSchema(spec.GetProperty("responses").GetProperty(((int)expected).ToString())),definitions);
            return value;
        }
        void VerifyEndpoint(string path,string method,string actor)
        {
            var endpoint=Assert.Single(factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
                e=>"/"+e.RoutePattern.RawText!.Trim('/')==path && e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains(method)==true);
            Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy==actor);
        }
        foreach(var path in new[]{taskPath,assign,context,groupAssign,grade,submit})
        {
            VerifyEndpoint(path,"POST",path==submit?"student":"teacher");
            using var denied=await anonymous.PostAsJsonAsync(path,new { });
            Status(Post(path),HttpStatusCode.Unauthorized,denied);
        }
        VerifyEndpoint(studentList,"GET","student");
        var get=paths.GetProperty(studentList).GetProperty("get");
        foreach(var op in new[]{get,Post(submit)})Assert.True(op.GetProperty("security")[0].TryGetProperty("studentBearer",out _));
        using var noStudent=await anonymous.GetAsync(studentList);
        Status(get,HttpStatusCode.Unauthorized,noStudent);
        using var login=await LoginAsync(teacher,"contract-native","contract-native@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        teacher.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        using var pupilSignup=await teacher.PostAsJsonAsync("/api/v1/teacher/students",new TeacherCreateStudentRequest(Guid.NewGuid(),program,"Synthetic homework pupil"));
        pupilSignup.EnsureSuccessStatusCode();
        var pupil=(await pupilSignup.Content.ReadFromJsonAsync<TeacherCreateStudentResponse>())!;
        using var studentLogin=await student.PostAsJsonAsync("/api/v1/student-sessions",new { workspace="contract-native",code=pupil.InviteCode });
        studentLogin.EnsureSuccessStatusCode();
        student.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await studentLogin.Content.ReadFromJsonAsync<TestingHosting.Platform.StudentSessions.StudentSessionResponse>())!.AccessToken);
        using var wrongRole=await teacher.GetAsync(studentList);
        Status(get,HttpStatusCode.Forbidden,wrongRole);

        var task=new CreateNativeTaskRequest(Guid.NewGuid(),program,"Contract homework","Explain your result");
        var made=await Send(teacher,taskPath,task,HttpStatusCode.Created);
        var taskId=made.GetProperty("id").GetGuid();
        Assert.Equal(taskId,(await Send(teacher,taskPath,task,HttpStatusCode.OK)).GetProperty("id").GetGuid());
        await Send(teacher,taskPath,task with { Prompt="different" },HttpStatusCode.Conflict);
        await Send(student,taskPath,task,HttpStatusCode.Forbidden);
        var direct=new AssignNativeTaskRequest(Guid.NewGuid(),taskId,[pupil.MembershipId],24);
        var directId=(await Send(teacher,assign,direct,HttpStatusCode.Created))[0].GetGuid();
        Assert.Equal(directId,(await Send(teacher,assign,direct,HttpStatusCode.OK))[0].GetGuid());
        await Send(teacher,context,direct,HttpStatusCode.BadRequest);
        using var grp=await teacher.PostAsJsonAsync("/api/v1/teacher/groups",new { requestId=Guid.NewGuid(),title="Homework group",memberIds=new[]{pupil.MembershipId} });
        grp.EnsureSuccessStatusCode();
        var groupId=(await grp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var linked=direct with { RequestId=Guid.NewGuid(),GroupClassId=groupId,DeadlineHours=48 };
        var groupIdA=(await Send(teacher,groupAssign,linked,HttpStatusCode.Created))[0].GetGuid();
        Assert.Equal(groupIdA,(await Send(teacher,groupAssign,linked,HttpStatusCode.OK))[0].GetGuid());
        var groupIdB=(await Send(teacher,context,linked with { RequestId=Guid.NewGuid(),DeadlineHours=72 },HttpStatusCode.Created))[0].GetGuid();
        Assert.NotEqual(groupIdA,groupIdB);

        var gradeInput=new GradeNativeAnswerRequest(Guid.NewGuid(),directId,85,"Good explanation");
        await Send(teacher,grade,gradeInput,HttpStatusCode.Conflict);
        var answer=new SubmitNativeAnswerRequest(Guid.NewGuid(),directId,"  Four  ");
        await Send(teacher,submit,answer,HttpStatusCode.Forbidden);
        var answerReceipt=await Send(student,submit,answer,HttpStatusCode.Created);
        Assert.Equal(directId,answerReceipt.GetProperty("id").GetGuid());
        // The create response carries .NET ticks; an identical replay reads PG's microsecond precision.
        static long StoredMicros(JsonElement row,string key) => row.GetProperty(key).GetDateTimeOffset().UtcTicks / 10;
        Assert.Equal(StoredMicros(answerReceipt,"submittedAt"),
            StoredMicros(await Send(student,submit,answer,HttpStatusCode.OK),"submittedAt"));
        await Send(student,submit,answer with { Answer="Other" },HttpStatusCode.Conflict);
        var saved=await Send(teacher,grade,gradeInput,HttpStatusCode.Created);
        Assert.Equal(85,saved.GetProperty("scorePercent").GetInt32());
        Assert.Equal(StoredMicros(saved,"gradedAt"),StoredMicros(await Send(teacher,grade,gradeInput,HttpStatusCode.OK),"gradedAt"));
        await Send(teacher,grade,gradeInput with { ScorePercent=80 },HttpStatusCode.Conflict);

        using var list=await student.GetAsync(studentList);
        Status(get,HttpStatusCode.OK,list);
        var rows=await list.Content.ReadFromJsonAsync<JsonElement>();
        AssertContractValue(rows,JsonSchema(get.GetProperty("responses").GetProperty("200")),definitions);
        Assert.Equal(3,rows.GetArrayLength());
        var final=rows.EnumerateArray().Single(x=>x.GetProperty("id").GetGuid()==directId);
        Assert.Equal("Four",final.GetProperty("answer").GetString());
        Assert.Equal(85,final.GetProperty("scorePercent").GetInt32());
        Assert.Equal("Good explanation",final.GetProperty("teacherFeedback").GetString());
        Assert.All(rows.EnumerateArray().Where(x=>x.GetProperty("id").GetGuid()!=directId),x=>Assert.Equal(groupId,x.GetProperty("groupClassId").GetGuid()));
        using var journal=await teacher.GetAsync($"/api/v1/teacher/students/{pupil.MembershipId}/homework?results=true");
        journal.EnsureSuccessStatusCode();
        var gradedRow=Assert.Single((await journal.Content.ReadFromJsonAsync<StudentHomeworkPage>())!.Items);
        Assert.Equal(85,gradedRow.ScorePercent);
        Assert.Equal(directId,gradedRow.Id);
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(1,await db.NativeHomeworkTasks.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));
        Assert.Equal(3,await db.NativeHomeworkAssignments.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));
        Assert.Equal(1,await db.NativeHomeworkAssignments.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId && x.SubmittedAt!=null && x.GradedAt!=null));
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses_CabinetEdits()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"contract-edit","contract-edit@example.invalid","owner");
        await SeedAsync(factory,"contract-other","contract-other@example.invalid","owner");
        var program=await SeedProgramAsync(factory,owner.WorkspaceId);
        using var teacher=factory.CreateClient();
        using var other=factory.CreateClient();
        using var doc=ReadTeacherContract();
        var paths=doc.RootElement.GetProperty("paths");
        var definitions=doc.RootElement.GetProperty("components").GetProperty("schemas");
        const string prefix="/api/v1/teacher/";
        const string pupilPath=prefix+"students/{membershipId}/edit", singlePath=prefix+"classes/{classId}", groupPath=prefix+"groups/{groupId}";
        var routes=new[]{(pupilPath,HttpMethod.Post,"membershipId"),(singlePath,HttpMethod.Patch,"classId"),(groupPath,HttpMethod.Patch,"groupId")};
        static string Bind(string route, Guid id) => route[..route.IndexOf('{')]+id+route[(route.IndexOf('}')+1)..];
        JsonElement Operation(string route,HttpMethod method)=>paths.GetProperty(route).GetProperty(method.Method.ToLowerInvariant());
        static JsonElement JsonSchema(JsonElement wrapper)=>wrapper.GetProperty("content").GetProperty("application/json").GetProperty("schema");
        foreach(var (route,method,param) in routes)
        {
            var endpoint=Assert.Single(factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
                e=>("/"+e.RoutePattern.RawText!.Trim('/')).Replace(":guid","")==route &&
                    e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains(method.Method)==true);
            Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy=="teacher");
            var declaration=Assert.Single(Operation(route,method).GetProperty("parameters").EnumerateArray());
            Assert.Equal(param,declaration.GetProperty("name").GetString());
            Assert.True(declaration.GetProperty("required").GetBoolean());
            AssertContractType(typeof(Guid),declaration.GetProperty("schema"));
            using var invalid=new HttpRequestMessage(method,Bind(route,Guid.NewGuid())){Content=JsonContent.Create(new { })};
            using var denied=await teacher.SendAsync(invalid);
            Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);
        }
        await Authorize(teacher,"contract-edit");
        await Authorize(other,"contract-other");
        using var madeStudent=await teacher.PostAsJsonAsync(prefix+"students",new TeacherCreateStudentRequest(Guid.NewGuid(),program,"Synthetic student",new(Grade:"9",Notes:"Original")));
        madeStudent.EnsureSuccessStatusCode();
        var pupil=(await madeStudent.Content.ReadFromJsonAsync<TeacherCreateStudentResponse>())!;
        using var madeSingle=await teacher.PostAsJsonAsync(prefix+"classes",new TeacherCreateClassRequest(Guid.NewGuid(),pupil.MembershipId,"Individual before",DurationMinutes:60,PriceAmount:0,PriceCurrency:"RUB",PriceBasis:"lesson",CoverStyle:"lavender"));
        madeSingle.EnsureSuccessStatusCode();
        var single=(await madeSingle.Content.ReadFromJsonAsync<TeacherClassView>())!;
        using var madeGroup=await teacher.PostAsJsonAsync(prefix+"groups",new TeacherCreateGroupRequest(Guid.NewGuid(),"Group before",[pupil.MembershipId],Capacity:3,AutoApproveInvites:false,DurationMinutes:60));
        madeGroup.EnsureSuccessStatusCode();
        var group=(await madeGroup.Content.ReadFromJsonAsync<TeacherGroupClassView>())!;
        var studentEdit=new TeacherEditStudentRequest("  Synthetic renamed  ",new(Grade:"10",Notes:"  Keep the original program  "),pupil.StudentName,pupil.Profile);
        var pupilBody=await Send(teacher,pupilPath,HttpMethod.Post,pupil.MembershipId,studentEdit,HttpStatusCode.OK);
        Assert.Equal("Synthetic renamed",pupilBody.GetProperty("studentName").GetString());
        Assert.Equal("Keep the original program",pupilBody.GetProperty("notes").GetString());
        Assert.Equal(pupil.StudentId,pupilBody.GetProperty("studentId").GetGuid());
        Assert.Equal(program,pupilBody.GetProperty("programId").GetGuid());
        Assert.Equal(pupil.MembershipId,(await Send(teacher,pupilPath,HttpMethod.Post,pupil.MembershipId,studentEdit,HttpStatusCode.OK)).GetProperty("membershipId").GetGuid());
        await Send(teacher,pupilPath,HttpMethod.Post,pupil.MembershipId,studentEdit with { StudentName="Conflicting edit" },HttpStatusCode.Conflict);
        await Send(other,pupilPath,HttpMethod.Post,pupil.MembershipId,studentEdit,HttpStatusCode.NotFound);

        var classEdit=new TeacherUpdateClassRequest(single.Revision,"Individual after","Description",75,0,"RUB","lesson",single.AllowLessonChat,single.AllowPrivateMessages);
        var singleBody=await Send(teacher,singlePath,HttpMethod.Patch,single.Id,classEdit,HttpStatusCode.OK);
        Assert.Equal(single.Revision+1,singleBody.GetProperty("revision").GetInt32());
        Assert.Equal(pupil.MembershipId,singleBody.GetProperty("studentMembershipId").GetGuid());
        Assert.Equal("lavender",singleBody.GetProperty("coverStyle").GetString());
        Assert.Equal(0m,singleBody.GetProperty("priceAmount").GetDecimal());
        await Send(teacher,singlePath,HttpMethod.Patch,single.Id,classEdit,HttpStatusCode.Conflict);
        var classAfter=classEdit with { ExpectedRevision=single.Revision+1 };
        Assert.Equal(single.Revision+1,(await Send(teacher,singlePath,HttpMethod.Patch,single.Id,classAfter,HttpStatusCode.OK)).GetProperty("revision").GetInt32());
        await Send(teacher,singlePath,HttpMethod.Patch,single.Id,classAfter with { Title=" " },HttpStatusCode.BadRequest);
        await Send(other,singlePath,HttpMethod.Patch,single.Id,classAfter,HttpStatusCode.NotFound);

        var groupEdit=new TeacherUpdateGroupRequest(group.Revision,"Group after",Description:"Ordinary edit",Capacity:group.Capacity,AutoApproveInvites:group.AutoApproveInvites,
            DurationMinutes:90,PriceAmount:1350.25m,PriceCurrency:"RUB",PriceBasis:"lesson",AllowLessonChat:group.AllowLessonChat,AllowPrivateMessages:group.AllowPrivateMessages);
        var groupBody=await Send(teacher,groupPath,HttpMethod.Patch,group.Id,groupEdit,HttpStatusCode.OK);
        Assert.Equal(group.Revision+1,groupBody.GetProperty("revision").GetInt32());
        Assert.Equal(pupil.MembershipId,Assert.Single(groupBody.GetProperty("members").EnumerateArray()).GetProperty("membershipId").GetGuid());
        Assert.False(groupBody.GetProperty("autoApproveInvites").GetBoolean());
        Assert.Equal(1350.25m,groupBody.GetProperty("priceAmount").GetDecimal());
        await Send(teacher,groupPath,HttpMethod.Patch,group.Id,groupEdit,HttpStatusCode.Conflict);
        var groupAfter=groupEdit with { ExpectedRevision=group.Revision+1 };
        Assert.Equal(group.Revision+1,(await Send(teacher,groupPath,HttpMethod.Patch,group.Id,groupAfter,HttpStatusCode.OK)).GetProperty("revision").GetInt32());
        await Send(other,groupPath,HttpMethod.Patch,group.Id,groupAfter,HttpStatusCode.NotFound);

        var read=await teacher.GetFromJsonAsync<TeacherStudentView>(prefix+"students/"+pupil.MembershipId);
        Assert.Equal("Synthetic renamed",read!.StudentName);
        Assert.Equal("10",read.Grade);
        var readSingle=Assert.Single((await teacher.GetFromJsonAsync<List<TeacherClassView>>(prefix+"classes"))!);
        Assert.Equal("Individual after",readSingle.Title);
        Assert.Equal(75,readSingle.DurationMinutes);
        var readGroup=Assert.Single((await teacher.GetFromJsonAsync<List<TeacherGroupClassView>>(prefix+"groups"))!);
        Assert.Equal("Group after",readGroup.Title);
        Assert.Equal(pupil.MembershipId,Assert.Single(readGroup.Members).MembershipId);
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(1,await db.WorkspaceStudentMemberships.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));
        Assert.Equal(1,await db.TeacherClasses.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId && x.Revision==single.Revision+1));
        Assert.Equal(1,await db.TeacherGroupClasses.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId && x.Revision==group.Revision+1));

        async Task Authorize(HttpClient client,string slug)
        {
            using var response=await LoginAsync(client,slug,slug+"@example.invalid",Password);
            response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        async Task<JsonElement> Send<T>(HttpClient actor,string path,HttpMethod method, Guid id,T fields,HttpStatusCode status)
        {
            var spec=Operation(path,method);
            AssertContractValue(JsonSerializer.SerializeToElement(fields,new JsonSerializerOptions(JsonSerializerDefaults.Web)),
                JsonSchema(spec.GetProperty("requestBody")),definitions);
            using var msg=new HttpRequestMessage(method,Bind(path,id)){Content=JsonContent.Create(fields)};
            using var response=await actor.SendAsync(msg);
            var declared=spec.GetProperty("responses").GetProperty(((int)status).ToString());
            Assert.Equal(status,response.StatusCode);
            if(!response.IsSuccessStatusCode)return default;
            var result=await response.Content.ReadFromJsonAsync<JsonElement>();
            AssertContractValue(result,JsonSchema(declared),definitions);
            return result;
        }
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses_ScheduleWrites()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"contract-schedule","contract-schedule@example.invalid","owner");
        await SeedAsync(factory,"contract-schedule-other","contract-schedule-other@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Schedule pupil",true);
        using var teacher=factory.CreateClient();
        using var other=factory.CreateClient();
        using var doc=ReadTeacherContract();
        var paths=doc.RootElement.GetProperty("paths");
        var definitions=doc.RootElement.GetProperty("components").GetProperty("schemas");
        const string schedule="/api/v1/teacher/schedule-rules";
        const string patch=schedule+"/{ruleId}",disable=patch+"/disable",preview=schedule+"/period-preview",plan=schedule+"/period-plan";
        const string lessons="/api/v1/teacher/lessons";
        var routes=new[]{(schedule,HttpMethod.Post),(patch,HttpMethod.Patch),(disable,HttpMethod.Post),(preview,HttpMethod.Post),(plan,HttpMethod.Post)};
        static string Bind(string route,Guid id) => route.Replace("{ruleId}",id.ToString());
        static JsonElement JsonSchema(JsonElement wrapper)=>wrapper.GetProperty("content").GetProperty("application/json").GetProperty("schema");
        JsonElement Operation(string route,HttpMethod method)=>paths.GetProperty(route).GetProperty(method.Method.ToLowerInvariant());
        foreach(var (route,method) in routes)
        {
            var endpoint=Assert.Single(factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
                e=>("/"+e.RoutePattern.RawText!.Trim('/')).Replace(":guid","")==route &&
                    e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains(method.Method)==true);
            Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy=="teacher");
            var operation=Operation(route,method);
            Assert.True(operation.GetProperty("requestBody").GetProperty("required").GetBoolean());
            if(route.Contains("{ruleId}",StringComparison.Ordinal))
            {
                var parameter=Assert.Single(operation.GetProperty("parameters").EnumerateArray());
                Assert.Equal("ruleId",parameter.GetProperty("name").GetString());
                Assert.True(parameter.GetProperty("required").GetBoolean());
                AssertContractType(typeof(Guid),parameter.GetProperty("schema"));
            }
            using var invalid=new HttpRequestMessage(method,Bind(route,Guid.NewGuid())){Content=JsonContent.Create(new { })};
            using var denied=await teacher.SendAsync(invalid);
            Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);
        }
        await Authorize(teacher,"contract-schedule");
        await Authorize(other,"contract-schedule-other");
        using var cls=await teacher.PostAsJsonAsync("/api/v1/teacher/classes",new { requestId=Guid.NewGuid(),studentMembershipId=pupil,title="Recurring lesson class" });
        cls.EnsureSuccessStatusCode();
        var classId=(await cls.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var ruleInput=new TeacherScheduleRuleCreateRequest(Guid.NewGuid(),classId,"individual",1,1080,60,"Europe/Moscow");
        var first=await Send(teacher,schedule,HttpMethod.Post,ruleInput,HttpStatusCode.Created);
        var ruleId=first.GetProperty("id").GetGuid();
        Assert.Equal(1,first.GetProperty("revision").GetInt32());
        Assert.Equal(ruleId,(await Send(teacher,schedule,HttpMethod.Post,ruleInput,HttpStatusCode.OK)).GetProperty("id").GetGuid());
        await Send(teacher,schedule,HttpMethod.Post,ruleInput with { RequestId=Guid.NewGuid(),StartMinute=1095 },HttpStatusCode.Conflict);
        await Send(other,schedule,HttpMethod.Post,ruleInput,HttpStatusCode.NotFound);
        Assert.Empty((await teacher.GetFromJsonAsync<List<TeacherLessonView>>(lessons))!);
        var monday=new DateOnly(2027,1,4);
        var window=new TeacherPeriodPreviewRequest(classId,"individual",monday,monday);
        var old=(await Send(teacher,preview,HttpMethod.Post,window,HttpStatusCode.OK)).Deserialize<List<TeacherPeriodCandidate>>(new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
        Assert.Empty(Assert.Single(old).ExistingLessonIds);
        await Send(other,preview,HttpMethod.Post,window,HttpStatusCode.NotFound);
        var ruleEdit=new TeacherScheduleRuleUpdateRequest(1,1,1140,75,"Europe/Moscow",true);
        var edited=await Send(teacher,patch,HttpMethod.Patch,ruleEdit,HttpStatusCode.OK,ruleId);
        Assert.Equal(2,edited.GetProperty("revision").GetInt32());
        await Send(teacher,patch,HttpMethod.Patch,ruleEdit,HttpStatusCode.Conflict,ruleId);
        await Send(other,patch,HttpMethod.Patch,ruleEdit,HttpStatusCode.NotFound,ruleId);
        await Send(teacher,plan,HttpMethod.Post,new TeacherPeriodPlanRequest(Guid.NewGuid(),window,old),HttpStatusCode.Conflict);
        var fresh=(await Send(teacher,preview,HttpMethod.Post,window,HttpStatusCode.OK)).Deserialize<List<TeacherPeriodCandidate>>(new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
        var newSlot=Assert.Single(fresh);
        Assert.Equal(ruleId,newSlot.RuleId);
        Assert.Equal(new DateTimeOffset(2027,1,4,16,0,0,TimeSpan.Zero),newSlot.LessonAt);
        Assert.Equal(75,newSlot.DurationMinutes);
        Assert.Empty((await teacher.GetFromJsonAsync<List<TeacherLessonView>>(lessons))!);
        var batch=new TeacherPeriodPlanRequest(Guid.NewGuid(),window,fresh);
        var saved=await Send(teacher,plan,HttpMethod.Post,batch,HttpStatusCode.OK);
        var lessonId=Assert.Single(saved.GetProperty("createdLessonIds").EnumerateArray()).GetGuid();
        Assert.Equal(0,saved.GetProperty("skippedCount").GetInt32());
        Assert.Equal(lessonId,Assert.Single((await Send(teacher,plan,HttpMethod.Post,batch,HttpStatusCode.OK))
            .GetProperty("createdLessonIds").EnumerateArray()).GetGuid());
        await Send(teacher,plan,HttpMethod.Post,batch with { RequestId=Guid.NewGuid() },HttpStatusCode.Conflict);
        var booked=(await Send(teacher,preview,HttpMethod.Post,window,HttpStatusCode.OK)).Deserialize<List<TeacherPeriodCandidate>>(new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
        Assert.Equal(lessonId,Assert.Single(Assert.Single(booked).ExistingLessonIds));
        var skipped=await Send(teacher,plan,HttpMethod.Post,new TeacherPeriodPlanRequest(Guid.NewGuid(),window,booked),HttpStatusCode.OK);
        Assert.Empty(skipped.GetProperty("createdLessonIds").EnumerateArray());
        Assert.Equal(1,skipped.GetProperty("skippedCount").GetInt32());
        await Send(teacher,disable,HttpMethod.Post,new TeacherClassRevisionRequest(1),HttpStatusCode.Conflict,ruleId);
        var disabled=await Send(teacher,disable,HttpMethod.Post,new TeacherClassRevisionRequest(2),HttpStatusCode.OK,ruleId);
        Assert.False(disabled.GetProperty("isActive").GetBoolean());
        Assert.Equal(3,disabled.GetProperty("revision").GetInt32());
        var lesson=Assert.Single((await teacher.GetFromJsonAsync<List<TeacherLessonView>>(lessons))!);
        Assert.Equal(lessonId,lesson.Id);
        Assert.Equal(pupil,Assert.Single(lesson.Participants).MembershipId);
        Assert.Equal("Unknown",Assert.Single(lesson.Participants).AttendanceStatus);
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(1,await db.TeacherScheduleRules.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));
        Assert.Equal(1,await db.Lessons.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));
        Assert.Equal(2,await db.Set<TeacherPeriodPlan>().CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));

        async Task Authorize(HttpClient client,string slug)
        {
            using var response=await LoginAsync(client,slug,slug+"@example.invalid",Password);
            response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        async Task<JsonElement> Send<T>(HttpClient actor,string route,HttpMethod method,T fields,HttpStatusCode status,Guid id=default)
        {
            var spec=Operation(route,method);
            AssertContractValue(JsonSerializer.SerializeToElement(fields,new JsonSerializerOptions(JsonSerializerDefaults.Web)),
                JsonSchema(spec.GetProperty("requestBody")),definitions);
            using var msg=new HttpRequestMessage(method,Bind(route,id)){Content=JsonContent.Create(fields)};
            using var response=await actor.SendAsync(msg);
            var declared=spec.GetProperty("responses").GetProperty(((int)status).ToString());
            Assert.Equal(status,response.StatusCode);
            if(!response.IsSuccessStatusCode)return default;
            var result=await response.Content.ReadFromJsonAsync<JsonElement>();
            AssertContractValue(result,JsonSchema(declared),definitions);
            return result;
        }
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses_CurriculumWrites()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"contract-topics","contract-topics@example.invalid","owner");
        await SeedAsync(factory,"contract-topics-other","contract-topics-other@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Curriculum pupil",true);
        using var teacher=factory.CreateClient();
        using var other=factory.CreateClient();
        using var doc=ReadTeacherContract();
        var paths=doc.RootElement.GetProperty("paths");
        var definitions=doc.RootElement.GetProperty("components").GetProperty("schemas");
        const string prefix="/api/v1/teacher/";
        const string topicPath=prefix+"class-topics",move=topicPath+"/move",complete=topicPath+"/completion",links=prefix+"lesson-topics",lessons=prefix+"lessons";
        static JsonElement JsonSchema(JsonElement wrapper)=>wrapper.GetProperty("content").GetProperty("application/json").GetProperty("schema");
        JsonElement Post(string route)=>paths.GetProperty(route).GetProperty("post");
        foreach(var route in new[]{topicPath,move,complete,links})
        {
            var endpoint=Assert.Single(factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
                e=>"/"+e.RoutePattern.RawText!.Trim('/')==route && e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains("POST")==true);
            Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy=="teacher");
            Assert.True(Post(route).GetProperty("requestBody").GetProperty("required").GetBoolean());
            using var denied=await teacher.PostAsJsonAsync(route,new { });
            Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);
        }
        await Authorize(teacher,"contract-topics");
        await Authorize(other,"contract-topics-other");
        using var cls=await teacher.PostAsJsonAsync(prefix+"classes",new { requestId=Guid.NewGuid(),studentMembershipId=pupil,title="Topic class" });
        cls.EnsureSuccessStatusCode();
        var classId=(await cls.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using var original=await teacher.PostAsJsonAsync(lessons,new TeacherLessonWriteRequest(Guid.NewGuid(),new DateTimeOffset(2027,1,1,10,0,0,TimeSpan.Zero),[new(pupil,60,null,null,"Present")],IndividualClassId:classId));
        original.EnsureSuccessStatusCode();
        var lessonId=(await original.Content.ReadFromJsonAsync<TeacherLessonWriteResponse>())!.LessonId;
        var start=(await teacher.GetFromJsonAsync<List<TeacherLessonView>>(lessons))!;
        var firstInput=new TeacherClassTopicCreateRequest(Guid.NewGuid(),classId,"individual","First display topic","Explain one example");
        var first=await Send(teacher,topicPath,firstInput,HttpStatusCode.Created);
        var firstId=first.GetProperty("id").GetGuid();
        Assert.Equal(classId,first.GetProperty("individualClassId").GetGuid());
        Assert.Equal(firstId,(await Send(teacher,topicPath,firstInput,HttpStatusCode.OK)).GetProperty("id").GetGuid());
        await Send(teacher,topicPath,firstInput with { Title="Conflicting reused request ID" },HttpStatusCode.Conflict);
        await Send(other,topicPath,firstInput,HttpStatusCode.NotFound);
        var secondId=(await Send(teacher,topicPath,firstInput with { RequestId=Guid.NewGuid(),Title="Second display topic" },HttpStatusCode.Created)).GetProperty("id").GetGuid();
        var movement=new TeacherTopicMoveRequest(secondId,"up",[firstId,secondId]);
        var moved=await Send(teacher,move,movement,HttpStatusCode.OK);
        Assert.Equal(secondId,moved.GetProperty("id").GetGuid());
        Assert.Equal(first.GetProperty("sortOrder").GetInt32(),moved.GetProperty("sortOrder").GetInt32());
        await Send(teacher,move,movement,HttpStatusCode.Conflict);
        await Send(other,move,movement,HttpStatusCode.NotFound);
        var progress=new TeacherTopicCompletionRequest(secondId,true,0);
        var completed=await Send(teacher,complete,progress,HttpStatusCode.OK);
        var stamp=completed.GetProperty("completedAt").GetDateTimeOffset();
        Assert.Equal(1,completed.GetProperty("completionRevision").GetInt32());
        Assert.Equal(stamp,(await Send(teacher,complete,progress,HttpStatusCode.OK)).GetProperty("completedAt").GetDateTimeOffset());
        await Send(teacher,complete,progress with { Completed=false },HttpStatusCode.Conflict);
        var topicSet=Assert.Single((await teacher.GetFromJsonAsync<List<TeacherLessonTopicSet>>(links))!);
        Assert.Equal(0,topicSet.Revision);
        var link=new TeacherLessonTopicRequest(lessonId,topicSet.Revision,[secondId]);
        var linked=await Send(teacher,links,link,HttpStatusCode.OK);
        Assert.Equal(1,linked.GetProperty("revision").GetInt32());
        Assert.Equal(secondId,Assert.Single(linked.GetProperty("topicIds").EnumerateArray()).GetGuid());
        Assert.Equal(1,(await Send(teacher,links,link,HttpStatusCode.OK)).GetProperty("revision").GetInt32());
        await Send(teacher,links,link with { TopicIds=[firstId] },HttpStatusCode.Conflict);
        await Send(other,links,link,HttpStatusCode.NotFound);
        var ordered=(await teacher.GetFromJsonAsync<List<TeacherClassTopicView>>(topicPath))!;
        Assert.Equal(new[]{secondId,firstId},ordered.Select(x=>x.Id));
        Assert.Equal(stamp,ordered[0].CompletedAt);
        var end=Assert.Single((await teacher.GetFromJsonAsync<List<TeacherLessonView>>(lessons))!);
        Assert.Equal(Assert.Single(start).Revision,end.Revision);
        Assert.Equal(Assert.Single(start).LessonAt,end.LessonAt);
        Assert.Equal("Present",Assert.Single(end.Participants).AttendanceStatus);
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(2,await db.TeacherClassTopics.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));
        Assert.Equal(1,await db.TeacherLessonTopicLinks.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId && x.LessonId==lessonId && x.TopicId==secondId));

        async Task Authorize(HttpClient client,string slug)
        {
            using var response=await LoginAsync(client,slug,slug+"@example.invalid",Password);
            response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        async Task<JsonElement> Send<T>(HttpClient actor,string route,T fields,HttpStatusCode status)
        {
            var spec=Post(route);
            AssertContractValue(JsonSerializer.SerializeToElement(fields,new JsonSerializerOptions(JsonSerializerDefaults.Web)),
                JsonSchema(spec.GetProperty("requestBody")),definitions);
            using var response=await actor.PostAsJsonAsync(route,fields);
            var declared=spec.GetProperty("responses").GetProperty(((int)status).ToString());
            Assert.Equal(status,response.StatusCode);
            if(!response.IsSuccessStatusCode)return default;
            var result=await response.Content.ReadFromJsonAsync<JsonElement>();
            AssertContractValue(result,JsonSchema(declared),definitions);
            return result;
        }
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses_CreateTuitionInvoice()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"contract-invoice","contract-invoice@example.invalid","owner");
        var other=await SeedAsync(factory,"contract-invoice-other","contract-invoice-other@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Invoice pupil",true);
        var foreign=await SeedStudentAsync(factory,other.WorkspaceId,"Other invoice pupil",true);
        const string route="/api/v1/teacher/tuition-invoices";
        var endpoint=Assert.Single(factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
            e=>("/"+e.RoutePattern.RawText!.Trim('/'))==route && e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains("POST")==true);
        Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy=="teacher");
        using var doc=ReadTeacherContract();
        var definitions=doc.RootElement.GetProperty("components").GetProperty("schemas");
        var post=doc.RootElement.GetProperty("paths").GetProperty(route).GetProperty("post");
        static JsonElement JsonSchema(JsonElement wrapper)=>wrapper.GetProperty("content").GetProperty("application/json").GetProperty("schema");
        using var client=factory.CreateClient();
        var input=new TestingHosting.Platform.Billing.TuitionLedgerEndpoints.CreateInvoice(
            Guid.NewGuid(),pupil,"  Fixture fee  ",1250.75m,new DateOnly(2028,2,29));
        using var unauthorized=await client.PostAsJsonAsync(route,input);
        Assert.Equal(HttpStatusCode.Unauthorized,unauthorized.StatusCode);
        Assert.True(post.GetProperty("requestBody").GetProperty("required").GetBoolean());
        var json=JsonSerializer.SerializeToElement(input,new JsonSerializerOptions(JsonSerializerDefaults.Web));
        AssertContractValue(json,JsonSchema(post.GetProperty("requestBody")),definitions);
        using var login=await LoginAsync(client,"contract-invoice","contract-invoice@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);

        var created=await Send(input,HttpStatusCode.Created);
        var replay=await Send(input with { Description="Fixture fee" },HttpStatusCode.OK);
        Assert.Equal(created.GetProperty("id").GetGuid(),replay.GetProperty("id").GetGuid());
        Assert.Equal(pupil,created.GetProperty("membershipId").GetGuid());
        Assert.Equal("Fixture fee",created.GetProperty("description").GetString());
        Assert.Equal(1250.75m,created.GetProperty("amount").GetDecimal());
        Assert.Equal(0m,created.GetProperty("paid").GetDecimal());
        Assert.Equal("2028-02-29",created.GetProperty("dueOn").GetString());
        Assert.Equal(JsonValueKind.Null,created.GetProperty("cancelledAt").ValueKind);
        await Send(input with { Amount=1250.76m },HttpStatusCode.Conflict);
        await Send(input with { RequestId=Guid.NewGuid(), Amount=12.345m },HttpStatusCode.BadRequest);
        await Send(input with { RequestId=Guid.NewGuid(), MembershipId=foreign },HttpStatusCode.NotFound);
        var nullable=await Send(input with { RequestId=Guid.NewGuid(), DueOn=null },HttpStatusCode.Created);
        Assert.Equal(JsonValueKind.Null,nullable.GetProperty("dueOn").ValueKind);
        var list=(await client.GetFromJsonAsync<JsonElement[]>(route))!;
        Assert.Equal(2,list.Length);
        Assert.All(list,row=>Assert.Equal(0m,row.GetProperty("paid").GetDecimal()));

        async Task<JsonElement> Send(TestingHosting.Platform.Billing.TuitionLedgerEndpoints.CreateInvoice fields,HttpStatusCode status)
        {
            using var response=await client.PostAsJsonAsync(route,fields);
            Assert.Equal(status,response.StatusCode);
            var declared=post.GetProperty("responses").GetProperty(((int)status).ToString());
            if(!response.IsSuccessStatusCode)return default;
            var payload=await response.Content.ReadFromJsonAsync<JsonElement>();
            AssertContractValue(payload,JsonSchema(declared),definitions);
            return payload;
        }
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses_LibraryMetadataWrites()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"contract-library","contract-library@example.invalid","owner");
        await SeedAsync(factory,"contract-library-other","contract-library-other@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Library pupil",true);
        var materialId=Guid.NewGuid();
        const string materialUrl="https://example.invalid/fixture";
        await using(var seed=factory.Services.CreateAsyncScope())
        {
            var database=seed.ServiceProvider.GetRequiredService<PlatformDbContext>();
            // Start with an existing link. This fixture does not test import, uploading, or downloading.
            database.TeacherMaterials.Add(new(){Id=materialId,WorkspaceId=owner.WorkspaceId,Title="Existing material",Url=materialUrl,CreatedAt=DateTimeOffset.UtcNow});
            await database.SaveChangesAsync();
        }
        using var teacher=factory.CreateClient();
        using var other=factory.CreateClient();
        using var doc=ReadTeacherContract();
        var paths=doc.RootElement.GetProperty("paths");
        var definitions=doc.RootElement.GetProperty("components").GetProperty("schemas");
        const string prefix="/api/v1/teacher/";
        const string folders=prefix+"library-folders",rename=folders+"/{id}/rename",move=prefix+"materials/{id}/move";
        const string classLink=prefix+"class-materials",lessonLink=prefix+"lesson-materials",topicLink=prefix+"topic-materials";
        static JsonElement JsonSchema(JsonElement wrapper)=>wrapper.GetProperty("content").GetProperty("application/json").GetProperty("schema");
        JsonElement Post(string route)=>paths.GetProperty(route).GetProperty("post");
        foreach(var route in new[]{folders,rename,move,classLink,lessonLink,topicLink})
        {
            var endpoint=Assert.Single(factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
                e=>("/"+e.RoutePattern.RawText!.Trim('/')).Replace(":guid","")==route && e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains("POST")==true);
            Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy=="teacher");
            Assert.True(Post(route).GetProperty("requestBody").GetProperty("required").GetBoolean());
            if(route.Contains("{id}",StringComparison.Ordinal))
            {
                var parameter=Assert.Single(Post(route).GetProperty("parameters").EnumerateArray());
                Assert.Equal("id",parameter.GetProperty("name").GetString());
                Assert.True(parameter.GetProperty("required").GetBoolean());
                AssertContractType(typeof(Guid),parameter.GetProperty("schema"));
            }
            using var denied=await teacher.PostAsJsonAsync(route.Replace("{id}",Guid.NewGuid().ToString()),new { });
            Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);
        }
        await Authorize(teacher,"contract-library");
        await Authorize(other,"contract-library-other");
        using var cls=await teacher.PostAsJsonAsync(prefix+"classes",new { requestId=Guid.NewGuid(),studentMembershipId=pupil,title="Material class" });
        cls.EnsureSuccessStatusCode();
        var classId=(await cls.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using var scheduled=await teacher.PostAsJsonAsync(prefix+"lessons",new TeacherLessonWriteRequest(Guid.NewGuid(),DateTimeOffset.UtcNow,[new(pupil,60,null,null,"Unknown")],IndividualClassId:classId));
        scheduled.EnsureSuccessStatusCode();
        var lessonId=(await scheduled.Content.ReadFromJsonAsync<TeacherLessonWriteResponse>())!.LessonId;
        using var topic=await teacher.PostAsJsonAsync(prefix+"class-topics",new TeacherClassTopicCreateRequest(Guid.NewGuid(),classId,"individual","Material topic"));
        topic.EnsureSuccessStatusCode();
        var topicId=(await topic.Content.ReadFromJsonAsync<TeacherClassTopicView>())!.Id;

        var create=new CreateLibraryFolderRequest(Guid.NewGuid(),"  New folder  ");
        var made=await Send(teacher,folders,create,HttpStatusCode.OK);
        var folderId=made.GetProperty("id").GetGuid();
        Assert.Equal(1,made.GetProperty("revision").GetInt32());
        Assert.Equal(folderId,(await Send(teacher,folders,create,HttpStatusCode.OK)).GetProperty("id").GetGuid());
        await Send(teacher,folders,create with { Title="Different" },HttpStatusCode.Conflict);
        var name=new RenameLibraryFolderRequest(Guid.NewGuid(),1,"Renamed folder");
        var renamed=await Send(teacher,rename,name,HttpStatusCode.OK,folderId);
        Assert.Equal(2,renamed.GetProperty("revision").GetInt32());
        Assert.Equal(2,(await Send(teacher,rename,name,HttpStatusCode.OK,folderId)).GetProperty("revision").GetInt32());
        await Send(teacher,rename,name with { RequestId=Guid.NewGuid() },HttpStatusCode.Conflict,folderId);
        await Send(other,rename,name,HttpStatusCode.NotFound,folderId);
        var placement=new MoveMaterialRequest(Guid.NewGuid(),1,folderId);
        var placed=await Send(teacher,move,placement,HttpStatusCode.OK,materialId);
        Assert.Equal(materialId,placed.GetProperty("materialId").GetGuid());
        Assert.Equal(2,placed.GetProperty("revision").GetInt32());
        Assert.Equal(2,(await Send(teacher,move,placement,HttpStatusCode.OK,materialId)).GetProperty("revision").GetInt32());
        await Send(teacher,move,placement with { RequestId=Guid.NewGuid() },HttpStatusCode.Conflict,materialId);
        await Send(other,move,placement,HttpStatusCode.NotFound,materialId);
        var current=Assert.Single((await teacher.GetFromJsonAsync<List<TeacherMaterialView>>(prefix+"materials"))!);
        Assert.Equal(folderId,current.FolderId);
        Assert.Equal(materialUrl,current.Url);
        var attachClass=new { requestId=Guid.NewGuid(),classId,classKind="individual",materialId };
        var attachLesson=new TeacherLessonMaterialWriteRequest(Guid.NewGuid(),lessonId,materialId);
        var attachTopic=new TeacherTopicMaterialRequest(Guid.NewGuid(),topicId,materialId);
        await Link(classLink,attachClass);
        await Link(lessonLink,attachLesson);
        await Link(topicLink,attachTopic);
        await Send(teacher,classLink,new { requestId=Guid.NewGuid(),classId,classKind="individual",materialId },HttpStatusCode.Conflict);
        await Send(teacher,lessonLink,attachLesson with { RequestId=Guid.NewGuid() },HttpStatusCode.Conflict);
        await Send(teacher,topicLink,attachTopic with { RequestId=Guid.NewGuid() },HttpStatusCode.Conflict);
        var noFolder=new MoveMaterialRequest(Guid.NewGuid(),2,null);
        Assert.Equal(3,(await Send(teacher,move,noFolder,HttpStatusCode.OK,materialId)).GetProperty("revision").GetInt32());
        Assert.Null(Assert.Single((await teacher.GetFromJsonAsync<List<TeacherMaterialView>>(prefix+"materials"))!).FolderId);
        Assert.Equal("Renamed folder",Assert.Single((await teacher.GetFromJsonAsync<List<TeacherLibraryFolder>>(folders))!).Title);
        Assert.Equal(materialId,Assert.Single((await teacher.GetFromJsonAsync<List<TeacherClassMaterialView>>(classLink))!).MaterialId);
        Assert.Equal(materialId,Assert.Single((await teacher.GetFromJsonAsync<List<TeacherLessonMaterialView>>(lessonLink))!).MaterialId);
        Assert.Equal(materialId,Assert.Single((await teacher.GetFromJsonAsync<List<TeacherTopicMaterialView>>(topicLink))!).MaterialId);
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(1,await db.TeacherLibraryFolders.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));
        Assert.Equal(1,await db.TeacherMaterials.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));
        Assert.Equal(1,await db.TeacherClassMaterialLinks.CountAsync(x=>x.MaterialId==materialId));
        Assert.Equal(1,await db.TeacherLessonMaterialLinks.CountAsync(x=>x.MaterialId==materialId));
        Assert.Equal(1,await db.TeacherTopicMaterialLinks.CountAsync(x=>x.MaterialId==materialId));

        async Task Authorize(HttpClient client,string slug)
        {
            using var response=await LoginAsync(client,slug,slug+"@example.invalid",Password);
            response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        async Task Link<T>(string route,T fields)
        {
            var created=await Send(teacher,route,fields,HttpStatusCode.Created);
            Assert.Equal(materialId,created.GetProperty("materialId").GetGuid());
            var replay=await Send(teacher,route,fields,HttpStatusCode.OK);
            Assert.Equal(created.GetProperty("id").GetGuid(),replay.GetProperty("id").GetGuid());
            await Send(other,route,fields,HttpStatusCode.NotFound);
        }
        async Task<JsonElement> Send<T>(HttpClient actor,string route,T fields,HttpStatusCode status,Guid id=default)
        {
            var spec=Post(route);
            AssertContractValue(JsonSerializer.SerializeToElement(fields,new JsonSerializerOptions(JsonSerializerDefaults.Web)),
                JsonSchema(spec.GetProperty("requestBody")),definitions);
            using var response=await actor.PostAsJsonAsync(route.Replace("{id}",id.ToString()),fields);
            var declared=spec.GetProperty("responses").GetProperty(((int)status).ToString());
            Assert.Equal(status,response.StatusCode);
            if(!response.IsSuccessStatusCode)return default;
            var result=await response.Content.ReadFromJsonAsync<JsonElement>();
            AssertContractValue(result,JsonSchema(declared),definitions);
            return result;
        }
    }

    [Fact]
    public async Task TeacherReadOpenApiMatchesRealRoutesDtoShapesAndHttpResponses_TopicHomeworkTemplateLink()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"contract-template","contract-template@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Topic template pupil",true);
        var programId=await SeedProgramAsync(factory,owner.WorkspaceId);
        var template=new NativeHomeworkTask{Id=Guid.NewGuid(),RequestId=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,
            ProgramId=programId,Title="Existing template",Prompt="Existing task text",CreatedAt=DateTimeOffset.UtcNow};
        await using(var seed=factory.Services.CreateAsyncScope())
        {
            var database=seed.ServiceProvider.GetRequiredService<PlatformDbContext>();
            // The template already exists before the link. No creation/assignment request or file is used.
            database.NativeHomeworkTasks.Add(template);
            await database.SaveChangesAsync();
        }
        using var teacher=factory.CreateClient();
        using var doc=ReadTeacherContract();
        var definitions=doc.RootElement.GetProperty("components").GetProperty("schemas");
        const string prefix="/api/v1/teacher/",route=prefix+"topic-tasks";
        var post=doc.RootElement.GetProperty("paths").GetProperty(route).GetProperty("post");
        var endpoint=Assert.Single(factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
            e=>("/"+e.RoutePattern.RawText!.Trim('/'))==route && e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains("POST")==true);
        Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy=="teacher");
        Assert.True(post.GetProperty("requestBody").GetProperty("required").GetBoolean());
        using(var unauthenticated=await teacher.PostAsJsonAsync(route,new TeacherTopicTaskRequest(Guid.NewGuid(),Guid.NewGuid(),template.Id)))
            Assert.Equal(HttpStatusCode.Unauthorized,unauthenticated.StatusCode);
        using var login=await LoginAsync(teacher,"contract-template","contract-template@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        teacher.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        using var cls=await teacher.PostAsJsonAsync(prefix+"classes",new TeacherCreateClassRequest(Guid.NewGuid(),pupil,"Topic template class"));
        cls.EnsureSuccessStatusCode();
        var classId=(await cls.Content.ReadFromJsonAsync<TeacherClassView>())!.Id;
        using var topic=await teacher.PostAsJsonAsync(prefix+"class-topics",new TeacherClassTopicCreateRequest(Guid.NewGuid(),classId,"individual","Topic"));
        topic.EnsureSuccessStatusCode();
        var topicId=(await topic.Content.ReadFromJsonAsync<TeacherClassTopicView>())!.Id;
        var write=new TeacherTopicTaskRequest(Guid.NewGuid(),topicId,template.Id);
        AssertContractValue(JsonSerializer.SerializeToElement(write,new JsonSerializerOptions(JsonSerializerDefaults.Web)),
            JsonSchema(post.GetProperty("requestBody")),definitions);
        var created=await Save(write,HttpStatusCode.Created);
        var replay=await Save(write,HttpStatusCode.OK);
        Assert.Equal(created,replay);
        Assert.Equal(topicId,created!.TopicId);
        Assert.Equal(template.Id,created.TaskId);
        Assert.Equal(template.ProgramId,created.ProgramId);
        Assert.Equal(template.Title,created.Title);
        Assert.Equal(template.Prompt,created.Prompt);
        await Save(write with {RequestId=Guid.NewGuid()},HttpStatusCode.Conflict);
        Assert.Equal(created,Assert.Single((await teacher.GetFromJsonAsync<List<TeacherTopicTaskView>>(route))!));
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        Assert.Equal(1,await db.TeacherTopicTaskLinks.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));
        Assert.Equal(template.Id,await db.NativeHomeworkTasks.Where(x=>x.WorkspaceId==owner.WorkspaceId).Select(x=>x.Id).SingleAsync());
        Assert.Equal(0,await db.NativeHomeworkAssignments.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId));

        static JsonElement JsonSchema(JsonElement wrapper)=>wrapper.GetProperty("content").GetProperty("application/json").GetProperty("schema");
        async Task<TeacherTopicTaskView?> Save(TeacherTopicTaskRequest request,HttpStatusCode status)
        {
            using var response=await teacher.PostAsJsonAsync(route,request);
            Assert.Equal(status,response.StatusCode);
            var contract=post.GetProperty("responses").GetProperty(((int)status).ToString());
            if(!response.IsSuccessStatusCode)return null;
            var value=await response.Content.ReadFromJsonAsync<JsonElement>();
            AssertContractValue(value,JsonSchema(contract),definitions);
            return value.Deserialize<TeacherTopicTaskView>(new JsonSerializerOptions(JsonSerializerDefaults.Web));
        }
    }

    private static void AssertContractType(Type type,JsonElement schema)
    {
        if(type.IsArray)
        {
            Assert.Equal("array",schema.GetProperty("type").GetString());
            AssertContractType(type.GetElementType()!,schema.GetProperty("items"));return;
        }
        if(type.IsGenericType && (type.GetGenericTypeDefinition()==typeof(List<>) || type.GetGenericTypeDefinition()==typeof(IReadOnlyList<>)))
        {
            Assert.Equal("array",schema.GetProperty("type").GetString());
            AssertContractType(type.GetGenericArguments()[0],schema.GetProperty("items"));return;
        }
        if(type==typeof(Guid)||type==typeof(DateTimeOffset)||type==typeof(DateTime)||type==typeof(DateOnly)||type==typeof(string))
        {
            Assert.Equal("string",schema.GetProperty("type").GetString());
            if(type!=typeof(string))Assert.Equal(type==typeof(Guid)?"uuid":type==typeof(DateOnly)?"date":"date-time",schema.GetProperty("format").GetString());
        }
        else if(type==typeof(int))Assert.Equal("integer",schema.GetProperty("type").GetString());
        else if(type==typeof(long)) { Assert.Equal("integer",schema.GetProperty("type").GetString()); Assert.Equal("int64",schema.GetProperty("format").GetString()); }
        else if(type==typeof(decimal))Assert.Equal("number",schema.GetProperty("type").GetString());
        else if(type==typeof(bool))Assert.Equal("boolean",schema.GetProperty("type").GetString());
        else Assert.Equal("#/components/schemas/"+type.Name,schema.GetProperty("$ref").GetString());
    }
}
