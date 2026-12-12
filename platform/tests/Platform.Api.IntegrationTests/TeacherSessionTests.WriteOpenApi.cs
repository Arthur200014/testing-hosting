using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private static void AssertWritePropertyType(Type type,JsonElement schema,JsonElement definitions)
    {
        if(schema.TryGetProperty("$ref",out var reference))
        {
            var name=reference.GetString()!.Split('/').Last();
            var target=definitions.GetProperty(name);
            if(target.TryGetProperty("x-tas-clr-type",out var clr))Assert.Equal(type.FullName,clr.GetString());
            else Assert.Equal(type.Name,name);
            return;
        }
        if(type.IsArray || type.IsGenericType && (type.GetGenericTypeDefinition()==typeof(List<>)||type.GetGenericTypeDefinition()==typeof(IReadOnlyList<>)))
        {
            Assert.Equal("array",schema.GetProperty("type").GetString());
            AssertWritePropertyType(type.IsArray?type.GetElementType()!:type.GetGenericArguments()[0],schema.GetProperty("items"),definitions);
            return;
        }
        AssertContractType(type,schema);
    }

    [Fact]
    public async Task TeacherWriteOpenApiMatchesRealRoutesDtoShapesAndHttpResponses()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"write-contract","write-contract@example.invalid","owner");
        var seed=await SeedStudentAsync(factory,north.WorkspaceId,"Synthetic seed",true);
        using var read=ReadTeacherContract();
        using var write=JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory,"Contracts","teacher-write.openapi.json")));
        var writeDefinitions=write.RootElement.GetProperty("components").GetProperty("schemas");
        var combined=read.RootElement.GetProperty("components").GetProperty("schemas").EnumerateObject()
            .Concat(writeDefinitions.EnumerateObject()).ToDictionary(p=>p.Name,p=>p.Value);
        using var all=JsonDocument.Parse(JsonSerializer.Serialize(combined));
        var definitions=all.RootElement;
        var nullability=new NullabilityInfoContext();
        foreach(var entry in writeDefinitions.EnumerateObject())
        {
            if(!entry.Value.TryGetProperty("x-tas-clr-type",out var declared))continue;
            var type=typeof(TeacherLoginResponse).Assembly.GetType(declared.GetString()!,throwOnError:true)!;
            var props=entry.Value.GetProperty("properties");
            var properties=type.GetProperties();
            Assert.Equal(properties.Select(p=>JsonNamingPolicy.CamelCase.ConvertName(p.Name)).Order(),props.EnumerateObject().Select(p=>p.Name).Order());
            foreach(var prop in properties)
            {
                var field=props.GetProperty(JsonNamingPolicy.CamelCase.ConvertName(prop.Name));
                var nullable=nullability.Create(prop).ReadState==NullabilityState.Nullable||Nullable.GetUnderlyingType(prop.PropertyType)!=null;
                Assert.Equal(nullable,field.TryGetProperty("anyOf",out var alternatives));
                if(nullable){Assert.Equal("null",alternatives[1].GetProperty("type").GetString());field=alternatives[0];}
                AssertWritePropertyType(Nullable.GetUnderlyingType(prop.PropertyType)??prop.PropertyType,field,definitions);
            }
        }
        var operations=write.RootElement.GetProperty("paths").EnumerateObject()
            .SelectMany(p=>p.Value.EnumerateObject().Select(m=>(Path:p.Name,Method:m.Name.ToUpperInvariant(),Operation:m.Value)))
            .ToDictionary(x=>x.Operation.GetProperty("operationId").GetString()!);
        var endpoints=factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>().ToArray();
        foreach(var (id,contract) in operations)
        {
            var endpoint=Assert.Single(endpoints,e=>("/"+e.RoutePattern.RawText!.Trim('/')).Replace(":guid","")==contract.Path &&
                e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains(contract.Method)==true);
            var policy=contract.Operation.TryGetProperty("x-tas-authorization-policy",out var declared)?declared.GetString():"teacher";
            Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy==policy);
        }
        using var client=factory.CreateClient();
        using var login=await LoginAsync(client,"write-contract","write-contract@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        const string api="/api/v1/teacher/";
        var exercised=new HashSet<string>();
        async Task<JsonElement> Call(string operation,object? body=null,params (string Name,string Value)[] parameters)
        {
            var contract=operations[operation];var path=contract.Path;
            foreach(var parameter in parameters)path=path.Replace("{"+parameter.Name+"}",Uri.EscapeDataString(parameter.Value));
            Assert.DoesNotContain("{",path);
            using var request=new HttpRequestMessage(new HttpMethod(contract.Method),path);
            if(body is not null)request.Content=JsonContent.Create(body);
            using var response=await client.SendAsync(request);
            var status=((int)response.StatusCode).ToString(System.Globalization.CultureInfo.InvariantCulture);
            Assert.True(response.IsSuccessStatusCode && contract.Operation.GetProperty("responses").TryGetProperty(status,out _),operation+" returned "+status);
            exercised.Add(operation);
            if(response.StatusCode==HttpStatusCode.NoContent){Assert.Empty(await response.Content.ReadAsByteArrayAsync());return default;}
            using var payload=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var schema=contract.Operation.GetProperty("responses").GetProperty(status).GetProperty("content").GetProperty("application/json").GetProperty("schema");
            AssertContractValue(payload.RootElement,schema,definitions);
            return payload.RootElement.Clone();
        }
        static Guid Id(JsonElement x,string name="id")=>x.GetProperty(name).GetGuid();
        static int Revision(JsonElement x)=>x.GetProperty("revision").GetInt32();
        var program=Id((await client.GetFromJsonAsync<JsonElement[]>(api+"programs"))![0]);
        var student=await Call("createStudent",new{requestId=Guid.NewGuid(),programId=program,studentName="Synthetic contract pupil"});
        var pupil=Id(student,"membershipId");
        var pupilPath=("membershipId",pupil.ToString());
        var edited=await Call("editStudent",new{studentName="Edited contract pupil",profile=new{grade="11"},expectedStudentName="Synthetic contract pupil",expectedProfile=student.GetProperty("profile")},pupilPath);
        Assert.Equal("Edited contract pupil",edited.GetProperty("studentName").GetString());
        var cls=await Call("createClass",new{requestId=Guid.NewGuid(),studentMembershipId=pupil,title="Contract class"});
        var classId=Id(cls);var classPath=("classId",classId.ToString());
        cls=await Call("updateClass",new{expectedRevision=Revision(cls),title="Edited class"},classPath);
        var classInvite=await Call("issueClassInvitation",new{expectedRevision=Revision(cls)},classPath);
        var revokedClass=await Call("revokeClassInvitation",new{expectedRevision=Revision(classInvite)},classPath);
        cls=await Call("archiveClass",new{expectedRevision=Revision(revokedClass)},classPath);
        cls=await Call("restoreClass",new{expectedRevision=Revision(cls)},classPath);
        var group=await Call("createGroup",new{requestId=Guid.NewGuid(),title="Contract group",memberIds=new[]{pupil}});
        var groupId=Id(group);var groupPath=("groupId",groupId.ToString());
        group=await Call("updateGroup",new{expectedRevision=Revision(group),title="Edited group",memberIds=new[]{pupil}},groupPath);
        var groupInvite=await Call("issueGroupInvitation",new{expectedRevision=Revision(group)},groupPath);
        var revokedGroup=await Call("revokeGroupInvitation",new{expectedRevision=Revision(groupInvite)},groupPath);
        group=await Call("approveGroupMember",new{expectedRevision=Revision(revokedGroup)},groupPath,pupilPath);
        group=await Call("archiveGroup",new{expectedRevision=Revision(group)},groupPath);
        group=await Call("restoreGroup",new{expectedRevision=Revision(group)},groupPath);
        var rule=await Call("createScheduleRule",new{requestId=Guid.NewGuid(),classId,classKind="individual",daysMask=127,startMinute=600,durationMinutes=60,timeZoneId="Europe/Moscow"});
        var rulePath=("ruleId",Id(rule).ToString());
        rule=await Call("updateScheduleRule",new{expectedRevision=Revision(rule),daysMask=127,startMinute=620,durationMinutes=60,timeZoneId="Europe/Moscow",isActive=true},rulePath);
        var day=DateOnly.FromDateTime(DateTime.UtcNow.AddDays(5));
        var period=new{classId,classKind="individual",from=day,to=day};
        var candidates=await Call("previewPeriod",period);
        Assert.Single(candidates.EnumerateArray());
        var plan=await Call("planPeriod",new{requestId=Guid.NewGuid(),period,expectedCandidates=candidates});
        Assert.Single(plan.GetProperty("createdLessonIds").EnumerateArray());
        await Call("disableScheduleRule",new{expectedRevision=Revision(rule)},rulePath);
        var lessonAt=DateTimeOffset.UtcNow.AddHours(-2);
        var participants=new[]{new{membershipId=pupil,durationMinutes=60,attendanceStatus="Present"}};
        var lesson=await Call("createLesson",new{requestId=Guid.NewGuid(),lessonAt,participants,individualClassId=classId,title="Contract lesson"});
        var lessonId=Id(lesson,"lessonId");var lessonPath=("lessonId",lessonId.ToString());
        var current=(await client.GetFromJsonAsync<JsonElement[]>(api+"lessons"))!.Single(x=>Id(x)==lessonId);
        current=await Call("correctLesson",new{expectedRevision=current.GetProperty("revision").GetString(),lessonAt=lessonAt.AddMinutes(-1),participants,complete=true},lessonPath);
        await Call("updateLessonParticipantFeedback",new{expectedRevision=current.GetProperty("revision").GetString(),reaction="positive",feedback="Synthetic feedback"},lessonPath,pupilPath);
        var task=await Call("createNativeTask",new{requestId=Guid.NewGuid(),programId=program,title="Contract task",prompt="Calculate 2+2."});
        var taskId=Id(task);
        var assigned=await Call("assignNativeTask",new{requestId=Guid.NewGuid(),taskId,membershipIds=new[]{pupil},deadlineHours=24});
        var assignmentId=Assert.Single(assigned.EnumerateArray()).GetGuid();
        await Call("assignNativeTaskInContext",new{requestId=Guid.NewGuid(),taskId,membershipIds=new[]{pupil},deadlineHours=48,individualClassId=classId,lessonId});
        await Call("assignNativeTaskToGroup",new{requestId=Guid.NewGuid(),taskId,membershipIds=new[]{pupil},deadlineHours=72,groupClassId=groupId});
        using var learner=factory.CreateClient();
        using var learnerLogin=await learner.PostAsJsonAsync("/api/v1/student-sessions",new{workspace="write-contract",code=student.GetProperty("inviteCode").GetString()});
        learnerLogin.EnsureSuccessStatusCode();
        learner.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await learnerLogin.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessToken").GetString());
        using var submission=await learner.PostAsJsonAsync("/api/v1/homework/native/submissions",new{submissionId=Guid.NewGuid(),assignmentId,answer="4"});
        submission.EnsureSuccessStatusCode();
        var grade=await Call("gradeNativeAnswer",new{requestId=Guid.NewGuid(),assignmentId,scorePercent=0,feedback="Synthetic grade"});
        Assert.Equal(0,grade.GetProperty("scorePercent").GetInt32());
        var catalog=await Call("createHomeworkCatalogItem",new{requestId=Guid.NewGuid(),programId=program,taskNumber=6,name="Contract homework",url="https://homework.example.invalid/worksheet"});
        await Call("assignImportedHomework",new{requestId=Guid.NewGuid(),catalogItemId=Id(catalog),assignedAt=DateTimeOffset.UtcNow,deadlineHours=24,membershipIds=new[]{pupil}});
        var combinedTask=await Call("createNativeTask",new{requestId=Guid.NewGuid(),programId=program,title="Combined task",prompt="Calculate 3+3."});
        var combinedLesson=await Call("createLessonWithHomework",new{lesson=new{requestId=Guid.NewGuid(),lessonAt=lessonAt.AddHours(-1),participants,individualClassId=classId},nativeTaskId=Id(combinedTask),deadlineHours=24});
        Assert.Single(combinedLesson.GetProperty("nativeAssignmentIds").EnumerateArray());
        var classMaterial=await Call("attachClassMaterial",new{requestId=Guid.NewGuid(),classId,classKind="individual",title="Contract worksheet",url="https://materials.example.invalid/worksheet"});
        var materialId=Id(classMaterial,"materialId");var materialPath=("id",materialId.ToString());
        var lessonMaterial=await Call("attachLessonMaterial",new{requestId=Guid.NewGuid(),lessonId,materialId});
        var folder=await Call("createLibraryFolder",new{requestId=Guid.NewGuid(),title="Contract folder"});
        var folderId=Id(folder);
        folder=await Call("renameLibraryFolder",new{requestId=Guid.NewGuid(),expectedRevision=Revision(folder),title="Edited folder"},("id",folderId.ToString()));
        var material=(await client.GetFromJsonAsync<JsonElement[]>(api+"materials"))!.Single(x=>Id(x)==materialId);
        var receipt=await Call("moveMaterial",new{requestId=Guid.NewGuid(),expectedRevision=Revision(material),folderId},materialPath);
        receipt=await Call("renameMaterial",new{requestId=Guid.NewGuid(),expectedRevision=Revision(receipt),title="Edited material"},materialPath);
        var topic=await Call("createClassTopic",new{requestId=Guid.NewGuid(),classId,classKind="individual",title="Contract topic"});
        var topicId=Id(topic);
        var secondTopic=await Call("createClassTopic",new{requestId=Guid.NewGuid(),classId,classKind="individual",title="Second topic"});
        await Call("moveClassTopic",new{topicId=Id(secondTopic),direction="up",expectedOrder=new[]{topicId,Id(secondTopic)}});
        await Call("completeClassTopic",new{topicId,completed=true,expectedRevision=topic.GetProperty("completionRevision").GetInt32()});
        var topicMaterial=await Call("attachTopicMaterial",new{requestId=Guid.NewGuid(),topicId,materialId});
        await Call("attachTopicTask",new{requestId=Guid.NewGuid(),topicId,taskId});
        await Call("setLessonTopics",new{lessonId,expectedRevision=0,topicIds=new[]{topicId}});
        foreach(var (kind,linkId) in new (string,Guid)[]{("class",Id(classMaterial)),("lesson",Id(lessonMaterial)),("topic",Id(topicMaterial))})
            receipt=await Call("unlinkMaterial",new{requestId=Guid.NewGuid(),linkKind=kind,linkId},materialPath);
        await Call("deleteMaterial",new{requestId=Guid.NewGuid(),expectedRevision=Revision(receipt)},materialPath);
        var recording=await Call("createRecording",new{requestId=Guid.NewGuid(),lessonId,title="Contract recording",sourceUrl="https://recording.example.invalid/lesson"});
        await Call("editRecording",new{requestId=Guid.NewGuid(),lessonId,title="Edited recording",sourceUrl="https://recording.example.invalid/lesson",expectedRevision=Revision(recording)},("id",Id(recording).ToString()));
        var invoice=await Call("createTuitionInvoice",new{requestId=Guid.NewGuid(),membershipId=pupil,description="Synthetic invoice",amount=1234.56m,dueOn="2026-01-02"});
        var payment=await Call("recordTuitionPayment",new{requestId=Guid.NewGuid(),amount=12.34m,receivedOn="2026-01-01"},("id",Id(invoice).ToString()));
        Assert.Equal(12.34m,payment.GetProperty("amount").GetDecimal());
        var cancel=await Call("createTuitionInvoice",new{requestId=Guid.NewGuid(),membershipId=pupil,description="Cancel synthetic invoice",amount=1m});
        await Call("cancelTuitionInvoice",null,("id",Id(cancel).ToString()));
        var price=(await client.GetFromJsonAsync<JsonElement[]>(api+"finance/class-prices"))!.Single(x=>Id(x)==classId);
        await Call("updateClassPrice",new{expectedRevision=Revision(price),priceAmount=1234.56m,priceCurrency="RUB",priceBasis="lesson"},("kind","individual"),("id",classId.ToString()));
        await Call("writeSubscription",new{packageSize=8,lessonPrice=1234.56m,baseLessonCount=0},pupilPath);
        var editor=await client.GetFromJsonAsync<JsonElement>(api+"students/"+pupil+"/feedback");
        await Call("savePupilFeedback",new{requestId=Guid.NewGuid(),expectedRevision=0,generatedAt=editor.GetProperty("current").GetProperty("generatedAt").GetDateTimeOffset(),title="Synthetic report",body="Synthetic body"},pupilPath);
        await Call("updateProfile",new{displayName="Contract teacher"});
        await Call("saveReminders",new{lessonReminders=true,overdueInvoiceReminders=false});
        await Call("savePaymentDetails",new{recipient="Synthetic recipient",bank="Synthetic bank",url="https://payments.example.invalid/"});
        await Call("clearPaymentDetails");
        var invite=await Call("inviteWorkspaceTeacher",new{email="write-invite@example.invalid"});
        await Call("revokeWorkspaceInvitation",null,("id",Id(invite).ToString()));
        var colleague=await SeedAsync(factory,"write-colleague","write-colleague@example.invalid","teacher");
        var colleagueMembership=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=colleagueMembership,WorkspaceId=north.WorkspaceId,TeacherUserId=colleague.TeacherId,Role="teacher",IsActive=true});
            await db.SaveChangesAsync();
        }
        await Call("revokeWorkspaceMember",null,("id",colleagueMembership.ToString()));
        await Call("archiveStudent",null,("membershipId",seed.ToString()));
        await Call("logoutTeacher");
        client.DefaultRequestHeaders.Authorization=null;
        using var fresh=await LoginAsync(client,"write-contract","write-contract@example.invalid",Password);
        fresh.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await fresh.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        await Call("changeTeacherPassword",new{currentPassword=Password,newPassword="Synthetic-New-Password-2026!"});
        Assert.Equal(operations.Keys.Order(),exercised.Order());
    }
}
