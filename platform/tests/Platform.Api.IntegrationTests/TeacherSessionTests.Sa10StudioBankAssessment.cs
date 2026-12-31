using System.Net;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private sealed class BankAssessmentAssetFixture(params byte[][] payloads):IPracticeAssetStore
    {
        internal int Reads;
        public bool WritesTo(Guid workspace)=>false;
        public Task<PracticeAssetWrite> PutVerifiedAsync(PracticeAssetRef reference,byte[] bytes,CancellationToken ct)=>Task.FromResult(PracticeAssetWrite.Unavailable);
        public Task<byte[]?> ReadVerifiedAsync(PracticeAssetRef reference,CancellationToken ct)
        {Interlocked.Increment(ref Reads);return Task.FromResult<byte[]?>(payloads.FirstOrDefault(reference.Matches));}
    }

    [Fact]
    public async Task Sa10StudioBankAssessmentAtomicallyProtectsAllStudyShortcutsAndScoresExactPinnedTask()
    {
        RequireHttpWriteTestDatabase();using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(5));var ct=lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];var north="studio-bank-"+tag;var south="studio-bank-other-"+tag;
        var n=await SeedAsync(factory,north,north+"@example.invalid","owner");await SeedAsync(factory,south,south+"@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,n.WorkspaceId,"Bank first "+tag,true);var peer=await SeedStudentAsync(factory,n.WorkspaceId,"Bank peer "+tag,true);
        var group=Guid.NewGuid();var codes=new[]{(pupil,"BANK-A-"+tag),(peer,"BANK-B-"+tag)};
        var task=Guid.NewGuid();var unrelated=Guid.NewGuid();var skill=Guid.NewGuid();var image=new byte[]{137,80,78,71,13,10,26,10,1,2,3,7};
        var asset=Convert.ToHexStringLower(SHA256.HashData(image));
        var statementImage=new byte[]{137,80,78,71,13,10,26,10,4,5,6};var solutionImage=new byte[]{137,80,78,71,13,10,26,10,8,9,10};
        var statementAsset=Convert.ToHexStringLower(SHA256.HashData(statementImage));var solutionAsset=Convert.ToHexStringLower(SHA256.HashData(solutionImage));
        var storage=new BankAssessmentAssetFixture(image,statementImage,solutionImage);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(north,out var slug));
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=n.WorkspaceId,RequestId=Guid.NewGuid(),Title="Synthetic bank assessment"});
            foreach(var (member,code) in codes)
            {
                var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==member,ct);Assert.True(hasher.TryNormalizeCode(code,out var normalized));
                m.CodeHash=hasher.Hash(slug,normalized);db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=n.WorkspaceId,GroupClassId=group,MembershipId=member,StudentId=m.StudentId});
            }
            await db.SaveChangesAsync(ct);await using var tx=await db.Database.BeginTransactionAsync(ct);
            foreach(var (id,latest) in new[]{(task,2),(unrelated,1)})
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                  INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) VALUES({n.WorkspaceId},{id},'qa',{id.ToString("N")},{latest})
                  """,ct);
                for(var revision=1;revision<=latest;revision++)
                {
                    var statement=JsonSerializer.Serialize(new[]{new{type="text",text=revision==1?"Решите учебный пример.":"Другая редакция."}});
                    var answer=JsonSerializer.Serialize(new{kind="exact",accepted=new[]{id==task?"0.5":"7"}});
                    var solutions=JsonSerializer.Serialize(new[]{new{title="Private solution",blocks=new[]{new{type="image",assetId=asset,alt="Разбор"}}}});
                    await db.Database.ExecuteSqlInterpolatedAsync($"""
                      INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic,difficulty,statement,answer_kind,content_digest)
                      VALUES({n.WorkspaceId},{id},{revision},'ОГЭ','Математика',13,'Неравенства','Линейные','basic',CAST({statement} AS jsonb),'exact',{new string((char)('0'+revision),64)})
                      """,ct);
                    await db.Database.ExecuteSqlInterpolatedAsync($"""
                      INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
                      VALUES({n.WorkspaceId},{id},{revision},CAST({answer} AS jsonb),CAST({solutions} AS jsonb))
                      """,ct);
                }
            }
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeAssets"(workspace_id,id,sha256,media_type,size_bytes)
                VALUES({n.WorkspaceId},{asset},{asset},'image/png',{image.Length})
                """,ct);
            foreach(var (id,revision) in new[]{(task,1),(task,2),(unrelated,1)})
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                  INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id) VALUES({n.WorkspaceId},{id},{revision},{asset})
                  """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
              INSERT INTO platform."PracticeSkills"(workspace_id,id,provider,source_id,title,exam,subject,category,theory,content_digest)
              VALUES({n.WorkspaceId},{skill},'qa',{skill.ToString("N")},'Fixture','ОГЭ','Математика','QA','[]'::jsonb,{new string('b',64)})
              """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
              INSERT INTO platform."PracticeSkillTasks"(workspace_id,skill_id,position,task_id,revision)
              VALUES({n.WorkspaceId},{skill},1,{task},1),({n.WorkspaceId},{skill},2,{unrelated},1)
              """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
              INSERT INTO platform."PracticeSkillAssets"(workspace_id,skill_id,asset_id) VALUES({n.WorkspaceId},{skill},{asset})
              """,ct);await tx.CommitAsync(ct);
        }
        using var host=factory.WithWebHostBuilder(builder=>builder.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(new Dictionary<string,string?>{{"Studio:BankAssessmentEnabled","true"},{"Studio:ReviewedKnowledgeEnabled","true"}}))
            .ConfigureServices(services=>services.AddSingleton<IPracticeAssetStore>(storage)));
        using var teacher=host.CreateClient();using var outside=host.CreateClient();using var learner=host.CreateClient();using var learnerPeer=host.CreateClient();
        async Task Teach(HttpClient client,string slug){using var reply=await LoginAsync(client,slug,slug+"@example.invalid",Password);reply.EnsureSuccessStatusCode();client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);}
        async Task Learn(HttpClient client,string code)
        {
            // Structured history and progress intentionally require a real
            // revocable browser session; the legacy direct token is excluded.
            using var reply=await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=north,code,persistent=true},ct);
            reply.EnsureSuccessStatusCode();
            var token=Assert.IsType<StudentSessionResponse>(await reply.Content.ReadFromJsonAsync<StudentSessionResponse>(ct)).AccessToken;
            var parsed=new JwtSecurityTokenHandler().ReadJwtToken(token);
            var principal=new ClaimsPrincipal(new ClaimsIdentity(parsed.Claims,"Bearer"));
            Assert.True(StudentCabinetReadIdentity.TryCreate(principal,out var identity));
            Assert.Equal(n.WorkspaceId,identity.WorkspaceId);
            Assert.Equal(codes.Single(x=>x.Item2==code).Item1,identity.MembershipId);
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        }
        await Teach(teacher,north);await Teach(outside,south);await Learn(learner,codes[0].Item2);await Learn(learnerPeer,codes[1].Item2);
        const string comp="/api/v1/teacher/studio/compositions";const string lessons="/api/v1/teacher/studio/lessons";const string teacherAssignments="/api/v1/teacher/studio/assignments";const string studentAssignments="/api/v1/student/studio/assignments";
        const string practice="/api/v1/student/practice";const string teacherPractice="/api/v1/teacher/practice";
        async Task<HttpStatusCode> Status(HttpClient c,string path){using var r=await c.GetAsync(path,ct);return r.StatusCode;}
        async Task<JsonElement> Require(Task<HttpResponseMessage> request,HttpStatusCode status){using var r=await request;var raw=await r.Content.ReadAsStringAsync(ct);Assert.True(r.StatusCode==status,$"Expected {status}, actual {r.StatusCode}: {raw}");return JsonSerializer.Deserialize<JsonElement>(raw);}
        var plan=new{schemaVersion=1,title="Учебный банк",minutes=1,steps=new[]{new{id="bank",minutes=1,kind="practice-task",taskId=task,revision=1}}};
        var preview=await Require(teacher.PostAsJsonAsync(comp+"/preview",plan,ct),HttpStatusCode.OK);var lesson=Guid.NewGuid();
        await Require(teacher.PutAsJsonAsync($"{comp}/{lesson:D}/draft",new{expectedRevision=0,definition=plan,expectedDocumentSha256=preview.GetProperty("documentSha256").GetString(),reviewed=true},ct),HttpStatusCode.Created);
        await Require(teacher.PostAsJsonAsync($"{lessons}/{lesson:D}/publish",new{expectedRevision=1},ct),HttpStatusCode.OK);
        var assignment=Guid.NewGuid();var otherAssignment=Guid.NewGuid();
        object Assign(Guid member)=>new{studioLessonId=lesson,version=1,classKind="group",classId=group,recipientMembershipId=member};
        await Require(teacher.PutAsJsonAsync($"{teacherAssignments}/{assignment:D}",Assign(pupil),ct),HttpStatusCode.Created);
        await Require(teacher.PutAsJsonAsync($"{teacherAssignments}/{otherAssignment:D}",Assign(peer),ct),HttpStatusCode.Created);
        // Historical native homework results are another answer oracle. Make
        // synthetic completed assignments using both template and individual
        // variant pins, including an unrelated variant whose template contains
        // the protected task. The peer must retain its own previous results.
        var historyLesson=Guid.NewGuid();
        var historyRelated=Guid.NewGuid();var historyVariant=Guid.NewGuid();var historyUnrelated=Guid.NewGuid();var historyPeer=Guid.NewGuid();
        const string historyFeedback="Synthetic private grading feedback";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var now=DateTimeOffset.UtcNow;
            var historicalLesson=new Lesson{Id=historyLesson,WorkspaceId=n.WorkspaceId,GroupClassId=group,
                LegacyLessonId="studio-bank-history-"+tag,LessonAt=now.AddDays(-1),CreatedAt=now.AddDays(-2),CompletedAt=now.AddDays(-1)};
            var pupilRows=await db.WorkspaceStudentMemberships.Where(m=>m.Id==pupil||m.Id==peer).ToListAsync(ct);
            foreach(var m in pupilRows)historicalLesson.Participants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=n.WorkspaceId,
                LessonId=historyLesson,MembershipId=m.Id,StudentId=m.StudentId,ProgramId=m.ProgramId,DurationMinutes=60,AttendanceStatus="Unknown",CreatedAt=now});
            db.Lessons.Add(historicalLesson);await db.SaveChangesAsync(ct);
            foreach(var (id,member,actual,revision,template,templateRevision,variant) in new[]{
                (historyRelated,pupil,task,2,task,2,false),
                (historyVariant,pupil,task,1,unrelated,1,true),
                (historyUnrelated,pupil,unrelated,1,task,1,true),
                (historyPeer,peer,task,1,task,1,false)})
            {
                var m=pupilRows.Single(x=>x.Id==member);var nativeId=Guid.NewGuid();var submissionId=Guid.NewGuid();
                var templateSpec=new StructuredHomeworkSpec([new(template,templateRevision)],new(Reveal:"afterSubmission"));
                var actualSpec=new StructuredHomeworkSpec([new(actual,revision)],new(Reveal:"afterSubmission"));
                db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=nativeId,WorkspaceId=n.WorkspaceId,ProgramId=m.ProgramId,
                    RequestId=Guid.NewGuid(),Title="Historical assessment fixture",Prompt="Synthetic previously completed work",CreatedAt=now.AddDays(-2),
                    StructuredSpec=JsonSerializer.Serialize(templateSpec,StructuredHomeworkSpec.Wire)});
                var native=new NativeHomeworkAssignment{Id=id,WorkspaceId=n.WorkspaceId,ProgramId=m.ProgramId,TaskId=nativeId,
                    MembershipId=member,StudentId=m.StudentId,GroupClassId=group,LessonId=historyLesson,RequestId=Guid.NewGuid(),
                    AssignedAt=now.AddDays(-2),DeadlineAt=now.AddDays(-1),Answer="Synthetic historical answer",SubmissionId=submissionId,
                    SubmittedAt=now.AddHours(-2),ScorePercent=100,GradeRequestId=Guid.NewGuid(),GradedAt=now.AddHours(-1),
                    TeacherFeedback=historyFeedback,StructuredVariant=variant?JsonSerializer.Serialize(actualSpec,StructuredHomeworkSpec.Wire):null};
                var state=new StructuredHomeworkState{Id=id,Version=2,StartedAt=now.AddHours(-3),SubmittedAt=native.SubmittedAt,SubmissionId=submissionId,
                    Drafts=new(){[actual]=new("old own answer",null,null)},Results=new(){[actual]=new(true,"exact",historyFeedback,Points:1)}};
                Assert.True(state.Save(native));
                db.NativeHomeworkAssignments.Add(native);await db.SaveChangesAsync(ct);
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                  INSERT INTO platform."NativeHomeworkTaskPracticePins"(workspace_id,native_task_id,program_id,position,practice_task_id,revision)
                  VALUES({n.WorkspaceId},{nativeId},{m.ProgramId},1,{template},{templateRevision})
                  """,ct);
                if(variant)await db.Database.ExecuteSqlInterpolatedAsync($"""
                  INSERT INTO platform."NativeHomeworkAssignmentPracticePins"(workspace_id,assignment_id,position,practice_task_id,revision)
                  VALUES({n.WorkspaceId},{id},1,{actual},{revision})
                  """,ct);
            }
        }
        const string nativeList="/api/v1/homework/native/assignments";
        async Task<JsonElement> NativeListRow(HttpClient client,Guid id)
        {
            using var response=await client.GetAsync(nativeList,ct);Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore==true);
            return (await response.Content.ReadFromJsonAsync<JsonElement>(ct)).EnumerateArray().Single(x=>x.GetProperty("id").GetGuid()==id);
        }
        async Task AssertNativeHistoricalDetail(HttpClient client,Guid id,bool hidden)
        {
            using var response=await client.GetAsync($"{nativeList}/{id:D}/work",ct);Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore==true);
            var native=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
            Assert.Equal(hidden, native.GetProperty("scorePercent").ValueKind==JsonValueKind.Null);
            var result=native.GetProperty("items")[0].GetProperty("result");
            Assert.Equal(hidden,result.ValueKind==JsonValueKind.Null);
            if(!hidden)Assert.Equal(historyFeedback,result.GetProperty("feedback").GetString());
        }
        async Task<Guid[]> NativeProgress(HttpClient client)
        {
            var day=DateOnly.FromDateTime(DateTime.UtcNow);
            var progress=await Require(client.GetAsync($"/api/v1/student/progress?from={day.AddDays(-3):yyyy-MM-dd}&to={day.AddDays(2):yyyy-MM-dd}",ct),HttpStatusCode.OK);
            return progress.GetProperty("homework").GetProperty("items").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).ToArray();
        }
        async Task<bool> NativeLessonGrade(HttpClient client,Guid assignmentId)
        {
            // Call the exact service used by the private lesson workspace
            // endpoint, with claims from the actual successful student login.
            var token=new JwtSecurityTokenHandler().ReadJwtToken(client.DefaultRequestHeaders.Authorization!.Parameter!);
            var principal=new ClaimsPrincipal(new ClaimsIdentity(token.Claims,"Bearer"));
            Assert.True(StudentCabinetReadIdentity.TryCreate(principal,out _));
            await using var scope=host.Services.CreateAsyncScope();
            var service=scope.ServiceProvider.GetRequiredService<NativeHomeworkService>();
            return Assert.IsType<List<StudentLessonAssignmentView>>(await service.StudentLessonAssignmentsAsync(principal,historyLesson,ct))
                .Single(x=>x.Id==assignmentId).Graded;
        }
        async Task AssertNativeHistory(HttpClient client,Guid id,bool hidden)
        {
            var row=await NativeListRow(client,id);
            Assert.Equal(hidden,row.GetProperty("scorePercent").ValueKind==JsonValueKind.Null);
            Assert.Equal(hidden,row.GetProperty("teacherFeedback").ValueKind==JsonValueKind.Null);
            Assert.Equal(hidden,row.GetProperty("gradedAt").ValueKind==JsonValueKind.Null);
            if(!hidden)Assert.Equal(historyFeedback,row.GetProperty("teacherFeedback").GetString());
            await AssertNativeHistoricalDetail(client,id,hidden);
            Assert.Equal(!hidden,(await NativeProgress(client)).Contains(id));
            Assert.Equal(!hidden,await NativeLessonGrade(client,id));
        }
        await AssertNativeHistory(learner,historyRelated,false);
        string Solution(int revision)=>$"{practice}/tasks/{task:D}/solution?revision={revision}";
        string Asset(Guid x,int revision)=>$"{practice}/tasks/{x:D}/assets/{asset}?revision={revision}";
        string SkillAsset()=>$"{practice}/skills/{skill:D}/assets/{asset}";
        Assert.Equal(HttpStatusCode.OK,await Status(learner,Solution(1))); // prior open study is not a proctored exam
        var teacherPath=$"{teacherAssignments}/{assignment:D}/bank-assessment";var learnerPath=$"{studentAssignments}/{assignment:D}/bank-assessment";
        var knowledge=$"{teacherAssignments}/{assignment:D}/knowledge-review";
        object Activate(int revision,bool reviewed=true)=>new{reviewed,pins=new[]{new{taskId=task,revision}}};
        using var closedTeacher=factory.CreateClient();using var closedStudent=factory.CreateClient();using var anonymous=host.CreateClient();
        closedTeacher.DefaultRequestHeaders.Authorization=teacher.DefaultRequestHeaders.Authorization;
        closedStudent.DefaultRequestHeaders.Authorization=learner.DefaultRequestHeaders.Authorization;
        using(var off=await closedTeacher.GetAsync(teacherPath,ct))
        {
            Assert.Equal(HttpStatusCode.NotFound,off.StatusCode);Assert.True(off.Headers.CacheControl?.NoStore==true);
            Assert.Equal("bank_assessment_unavailable",(await off.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("code").GetString());
        }
        Assert.Equal(HttpStatusCode.NotFound,(await closedTeacher.PutAsJsonAsync(teacherPath,Activate(1),ct)).StatusCode);
        using(var off=await closedStudent.GetAsync(learnerPath,ct))
        {
            Assert.Equal(HttpStatusCode.NotFound,off.StatusCode);Assert.True(off.Headers.CacheControl?.NoStore==true);
            Assert.Equal("bank_assessment_unavailable",(await off.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("code").GetString());
        }
        Assert.Equal(HttpStatusCode.NotFound,(await closedStudent.PostAsJsonAsync(learnerPath+"/submit",new{operationId=Guid.NewGuid(),answers=Array.Empty<object>()},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,await Status(anonymous,teacherPath));Assert.Equal(HttpStatusCode.Unauthorized,await Status(anonymous,learnerPath));
        Assert.Equal(HttpStatusCode.Forbidden,await Status(learner,teacherPath));
        using(var absent=await teacher.GetAsync(teacherPath,ct))
        {
            Assert.Equal(HttpStatusCode.NotFound,absent.StatusCode);Assert.True(absent.Headers.CacheControl?.NoStore==true);
            Assert.Equal("bank_assessment_not_activated",(await absent.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("code").GetString());
        }
        using(var absent=await learner.GetAsync(learnerPath,ct))
        {
            Assert.Equal(HttpStatusCode.NotFound,absent.StatusCode);Assert.True(absent.Headers.CacheControl?.NoStore==true);
            Assert.Equal("bank_assessment_not_activated",(await absent.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("code").GetString());
        }
        Assert.Equal(HttpStatusCode.BadRequest,(await teacher.PutAsJsonAsync(teacherPath,Activate(1,false),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync(teacherPath,Activate(2),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await outside.PutAsJsonAsync(teacherPath,Activate(1),ct)).StatusCode);
        var created=await Require(teacher.PutAsJsonAsync(teacherPath,Activate(1),ct),HttpStatusCode.OK);
        Assert.Equal(task,created.GetProperty("items")[0].GetProperty("taskId").GetGuid());
        var waitingReview=await Require(teacher.GetAsync(knowledge,ct),HttpStatusCode.OK);Assert.Equal("awaiting_submission",waitingReview.GetProperty("status").GetString());Assert.Empty(waitingReview.GetProperty("items").EnumerateArray());
        await AssertNativeHistory(learner,historyRelated,true);
        await AssertNativeHistory(learner,historyVariant,true);
        await AssertNativeHistory(learner,historyUnrelated,false); // actual variant pin, not template
        await AssertNativeHistory(learnerPeer,historyPeer,false); // distinct membership
        var teacherHistory=await Require(teacher.GetAsync($"/api/v1/teacher/homework/native/assignments/{historyRelated:D}/work",ct),HttpStatusCode.OK);
        Assert.Equal(100,teacherHistory.GetProperty("scorePercent").GetInt32());
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(teacherPath,Activate(1),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,learnerPath));
        using var activeRead=await learner.GetAsync(learnerPath,ct);Assert.Equal(HttpStatusCode.OK,activeRead.StatusCode);Assert.True(activeRead.Headers.CacheControl?.NoStore==true);
        var view=(await activeRead.Content.ReadFromJsonAsync<JsonElement>(ct));var item=view.GetProperty("items")[0];var itemId=item.GetProperty("itemId").GetGuid();
        Assert.Equal("assigned",view.GetProperty("status").GetString());Assert.Equal(JsonValueKind.Null,item.GetProperty("result").ValueKind);
        Assert.DoesNotContain(task.ToString("D"),view.GetRawText());Assert.DoesNotContain("accepted",view.GetRawText());Assert.DoesNotContain("Private solution",view.GetRawText());
        foreach(var revision in new[]{1,2})
        {
            Assert.Equal(HttpStatusCode.NotFound,await Status(learner,Solution(revision)));
            Assert.Equal(HttpStatusCode.NotFound,(await learner.PostAsJsonAsync($"{practice}/tasks/{task:D}/check",new{revision,answer="0,5"},ct)).StatusCode);
        }
        var reads=storage.Reads;Assert.Equal(HttpStatusCode.NotFound,await Status(learner,Asset(task,1)));Assert.Equal(HttpStatusCode.NotFound,await Status(learner,Asset(task,2)));
        Assert.Equal(HttpStatusCode.NotFound,await Status(learner,Asset(unrelated,1)));Assert.Equal(HttpStatusCode.NotFound,await Status(learner,SkillAsset()));Assert.Equal(reads,storage.Reads);
        Assert.Equal(HttpStatusCode.OK,await Status(learnerPeer,Solution(1)));Assert.Equal(HttpStatusCode.OK,await Status(learnerPeer,SkillAsset()));
        Assert.Equal(HttpStatusCode.OK,await Status(teacher,$"{teacherPractice}/tasks/{task:D}/solution?revision=1"));
        Assert.Equal(HttpStatusCode.OK,await Status(learner,$"{practice}/tasks/{unrelated:D}/solution?revision=1"));
        var op=Guid.NewGuid();object Submit(Guid operation,Guid itemKey,string answer)=>new{operationId=operation,answers=new[]{new{itemId=itemKey,answer}}};
        Assert.Equal(HttpStatusCode.NotFound,(await learnerPeer.PostAsJsonAsync(learnerPath+"/submit",Submit(op,itemId,"0,5"),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await learner.PostAsJsonAsync(learnerPath+"/submit",Submit(op,Guid.NewGuid(),"0,5"),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await learner.PostAsJsonAsync(learnerPath+"/submit",new{operationId=op,answers=new[]{new{itemId,answer="0,5",correct=true}}},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,await Status(learner,Solution(1))); // invalid requests never release
        // Two concurrent identical final submits are one immutable submission.
        var firstSubmit=Require(learner.PostAsJsonAsync(learnerPath+"/submit",Submit(op,itemId,"0,5"),ct),HttpStatusCode.OK);
        var retrySubmit=Require(learner.PostAsJsonAsync(learnerPath+"/submit",Submit(op,itemId,"0,5"),ct),HttpStatusCode.OK);
        var completed=await Task.WhenAll(firstSubmit,retrySubmit);var submitted=completed[0];
        Assert.Equal(completed[0].GetProperty("submittedAt").GetString()![..19],completed[1].GetProperty("submittedAt").GetString()![..19]);
        Assert.Equal("submitted",submitted.GetProperty("status").GetString());Assert.True(submitted.GetProperty("items")[0].GetProperty("result").GetProperty("correct").GetBoolean());
        Assert.DoesNotContain(task.ToString("D"),submitted.GetRawText());Assert.Equal(HttpStatusCode.OK,await Status(learner,Solution(1)));
        await AssertNativeHistory(learner,historyRelated,false);
        await AssertNativeHistory(learner,historyVariant,false);
        Assert.Equal(HttpStatusCode.OK,await Status(learner,Asset(task,1)));Assert.Equal(HttpStatusCode.OK,await Status(learner,SkillAsset()));
        // Teacher-reviewed knowledge remains a separate, explicit attestation
        // of a completed native exact response; no student/foreign access and
        // no inferred independence before a committed receipt.
        Assert.Equal(HttpStatusCode.NotFound,await Status(closedTeacher,knowledge));
        Assert.Equal(HttpStatusCode.NotFound,await Status(outside,knowledge));
        Assert.Equal(HttpStatusCode.Forbidden,await Status(learner,knowledge));
        Assert.Equal(HttpStatusCode.Unauthorized,await Status(anonymous,knowledge));
        var emptyKnowledge=await Require(teacher.GetAsync(knowledge+"/next",ct),HttpStatusCode.OK);
        Assert.Equal("no_reviewed_evidence",emptyKnowledge.GetProperty("status").GetString());Assert.Equal(0,emptyKnowledge.GetProperty("reviewedEvidence").GetInt32());
        var reviewList=await Require(teacher.GetAsync(knowledge,ct),HttpStatusCode.OK);
        var reviewItem=reviewList.GetProperty("items")[0];Assert.Equal("awaiting_review",reviewItem.GetProperty("status").GetString());
        Assert.Equal(skill,reviewItem.GetProperty("skills")[0].GetProperty("id").GetGuid());
        var reviewId=Guid.NewGuid();var reviewPin=new{operationId=reviewId,skillId=skill,skillDigest=new string('b',64),skillPosition=1,confirmedUnaided=true};
        var reviewPath=knowledge+"/"+itemId.ToString("D");
        Assert.Equal(HttpStatusCode.BadRequest,(await teacher.PutAsJsonAsync(reviewPath,reviewPin with{confirmedUnaided=false},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await teacher.PutAsJsonAsync(reviewPath,new{reviewPin.operationId,reviewPin.skillId,reviewPin.skillDigest,reviewPin.skillPosition,reviewPin.confirmedUnaided,correct=false},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync(reviewPath,reviewPin with{skillDigest=new string('e',64)},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync(reviewPath,reviewPin with{skillPosition=2},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await outside.PutAsJsonAsync(reviewPath,reviewPin,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await learner.PutAsJsonAsync(reviewPath,reviewPin,ct)).StatusCode);
        var reviewResponses=await Task.WhenAll(Require(teacher.PutAsJsonAsync(reviewPath,reviewPin,ct),HttpStatusCode.OK),
            Require(teacher.PutAsJsonAsync(reviewPath,reviewPin,ct),HttpStatusCode.OK));
        Assert.All(reviewResponses,r=>{Assert.Equal(1,r.GetProperty("committedSequence").GetInt64());Assert.True(r.GetProperty("confirmedUnaided").GetBoolean());Assert.True(r.GetProperty("correct").GetBoolean());Assert.Equal(reviewId,r.GetProperty("reviewOperationId").GetGuid());});
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync(reviewPath,reviewPin with{operationId=Guid.NewGuid()},ct)).StatusCode);
        var next=await Require(teacher.GetAsync(knowledge+"/next",ct),HttpStatusCode.OK);
        Assert.Equal("recommended",next.GetProperty("status").GetString());Assert.Equal("fixed_untrained_prototype",next.GetProperty("calibration").GetString());
        Assert.Equal(1,next.GetProperty("reviewedEvidence").GetInt32());Assert.Equal(1,next.GetProperty("mastery")[0].GetProperty("independentAttempts").GetInt32());
        Assert.Equal(49m/85m,next.GetProperty("mastery")[0].GetProperty("probability").GetDecimal(),25);
        Assert.Equal(unrelated,next.GetProperty("recommendation").GetProperty("taskId").GetGuid());Assert.Equal(1,next.GetProperty("recommendation").GetProperty("taskRevision").GetInt32());
        Assert.DoesNotContain("Private solution",next.GetRawText());Assert.DoesNotContain("rubric",next.GetRawText(),StringComparison.OrdinalIgnoreCase);
        // A later catalog digest revision cannot silently reinterpret reviewed mastery.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeSkills" SET content_digest={new string('e',64)} WHERE workspace_id={n.WorkspaceId} AND id={skill}""",ct));
        }
        var stale=await Require(teacher.GetAsync(knowledge+"/next",ct),HttpStatusCode.OK);
        Assert.Equal("no_reviewed_evidence",stale.GetProperty("status").GetString());Assert.Equal(1,stale.GetProperty("excludedStaleEvidence").GetInt32());
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(reviewPath,reviewPin,ct)).StatusCode); // immutable idempotent receipt survives later catalog change
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeSkills" SET content_digest={new string('b',64)} WHERE workspace_id={n.WorkspaceId} AND id={skill}""",ct);
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioReviewedKnowledgeEvidence" WHERE workspace_id={n.WorkspaceId} AND assignment_id={assignment}""").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<long>($"""SELECT last_sequence AS "Value" FROM platform."StudioKnowledgeLearnerHeads" WHERE workspace_id={n.WorkspaceId} AND recipient_membership_id={pupil}""").SingleAsync(ct));
        }
        // A second completed distinct revision gets the next committed
        // sequence and uses the actual incorrect native result; a repeated
        // exact task cannot manufacture another evidence event.
        var lesson2=Guid.NewGuid();var plan2=new{schemaVersion=1,title="Учебный банк 2",minutes=1,steps=new[]{new{id="bank2",minutes=1,kind="practice-task",taskId=unrelated,revision=1}}};
        var preview2=await Require(teacher.PostAsJsonAsync(comp+"/preview",plan2,ct),HttpStatusCode.OK);
        await Require(teacher.PutAsJsonAsync($"{comp}/{lesson2:D}/draft",new{expectedRevision=0,definition=plan2,expectedDocumentSha256=preview2.GetProperty("documentSha256").GetString(),reviewed=true},ct),HttpStatusCode.Created);
        await Require(teacher.PostAsJsonAsync($"{lessons}/{lesson2:D}/publish",new{expectedRevision=1},ct),HttpStatusCode.OK);
        async Task<(Guid Assignment,Guid Item)> CompleteOther(Guid lessonPin,Guid taskPin,string answer,Guid? classPin=null)
        {
            var other=Guid.NewGuid();await Require(teacher.PutAsJsonAsync($"{teacherAssignments}/{other:D}",new{studioLessonId=lessonPin,version=1,classKind="group",classId=classPin??group,recipientMembershipId=pupil},ct),HttpStatusCode.Created);
            var activated=await Require(teacher.PutAsJsonAsync($"{teacherAssignments}/{other:D}/bank-assessment",new{reviewed=true,pins=new[]{new{taskId=taskPin,revision=1}}},ct),HttpStatusCode.OK);
            var otherItem=activated.GetProperty("items")[0].GetProperty("itemId").GetGuid();
            await Require(learner.PostAsJsonAsync($"{studentAssignments}/{other:D}/bank-assessment/submit",Submit(Guid.NewGuid(),otherItem,answer),ct),HttpStatusCode.OK);
            return (other,otherItem);
        }
        var second=await CompleteOther(lesson2,unrelated,"8");var secondPath=$"{teacherAssignments}/{second.Assignment:D}/knowledge-review/{second.Item:D}";
        var secondReceipt=await Require(teacher.PutAsJsonAsync(secondPath,reviewPin with{operationId=Guid.NewGuid(),skillPosition=2},ct),HttpStatusCode.OK);
        Assert.Equal(2,secondReceipt.GetProperty("committedSequence").GetInt64());Assert.False(secondReceipt.GetProperty("correct").GetBoolean());
        var twice=await Require(teacher.GetAsync(knowledge+"/next",ct),HttpStatusCode.OK);
        Assert.Equal(2,twice.GetProperty("reviewedEvidence").GetInt32());Assert.Equal(2,twice.GetProperty("mastery")[0].GetProperty("independentAttempts").GetInt32());
        Assert.Equal("no_eligible_existing_task",twice.GetProperty("status").GetString());
        // A separate authorized class for the same learner cannot read or
        // infer this class's receipt/mastery history via another assignment.
        var unrelatedClass=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(m=>m.Id==pupil,ct);
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=unrelatedClass,WorkspaceId=n.WorkspaceId,RequestId=Guid.NewGuid(),Title="Separate reviewed class"});
            db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=n.WorkspaceId,GroupClassId=unrelatedClass,MembershipId=pupil,StudentId=member.StudentId});
            await db.SaveChangesAsync(ct);
        }
        var repeatedTask=await CompleteOther(lesson,task,"0,5",unrelatedClass);
        var isolated=await Require(teacher.GetAsync($"{teacherAssignments}/{repeatedTask.Assignment:D}/knowledge-review/next",ct),HttpStatusCode.OK);
        Assert.Equal("no_reviewed_evidence",isolated.GetProperty("status").GetString());Assert.Equal(0,isolated.GetProperty("reviewedEvidence").GetInt32());
        Assert.Empty(isolated.GetProperty("mastery").EnumerateArray());Assert.Equal(JsonValueKind.Null,isolated.GetProperty("recommendation").ValueKind);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync($"{teacherAssignments}/{repeatedTask.Assignment:D}/knowledge-review/{repeatedTask.Item:D}",reviewPin with{operationId=Guid.NewGuid()},ct)).StatusCode);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioReviewedKnowledgeEvidence" WHERE workspace_id={n.WorkspaceId} AND recipient_membership_id={pupil}""").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<long>($"""SELECT last_sequence AS "Value" FROM platform."StudioKnowledgeLearnerHeads" WHERE workspace_id={n.WorkspaceId} AND recipient_membership_id={pupil}""").SingleAsync(ct));
        }
        var openCheck=await Require(learner.PostAsJsonAsync($"{practice}/tasks/{task:D}/check",new{revision=1,answer="0,5"},ct),HttpStatusCode.OK);Assert.True(openCheck.GetProperty("correct").GetBoolean());
        Assert.Equal(HttpStatusCode.OK,(await learner.PostAsJsonAsync(learnerPath+"/submit",Submit(op,itemId,"0,5"),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await learner.PostAsJsonAsync(learnerPath+"/submit",Submit(op,itemId,"wrong"),ct)).StatusCode);
        // An omitted answer and an explicit null are the same normalized
        // final submission, not an exception or an invented correctness.
        var blankAssignment=Guid.NewGuid();
        await Require(teacher.PutAsJsonAsync($"{teacherAssignments}/{blankAssignment:D}",Assign(pupil),ct),HttpStatusCode.Created);
        var blankTeacherPath=$"{teacherAssignments}/{blankAssignment:D}/bank-assessment";
        var blankLearnerPath=$"{studentAssignments}/{blankAssignment:D}/bank-assessment";
        var blankActive=await Require(teacher.PutAsJsonAsync(blankTeacherPath,Activate(1),ct),HttpStatusCode.OK);
        var blankItem=blankActive.GetProperty("items")[0].GetProperty("itemId").GetGuid();var blankOp=Guid.NewGuid();
        var blank=await Require(learner.PostAsJsonAsync(blankLearnerPath+"/submit",new{operationId=blankOp,answers=Array.Empty<object>()},ct),HttpStatusCode.OK);
        var blankResult=blank.GetProperty("items")[0].GetProperty("result");
        Assert.Equal(JsonValueKind.Null,blankResult.GetProperty("correct").ValueKind);
        Assert.Equal(JsonValueKind.Null,blankResult.GetProperty("text").ValueKind);
        var explicitNull=await Require(learner.PostAsJsonAsync(blankLearnerPath+"/submit",
            new{operationId=blankOp,answers=new[]{new{itemId=blankItem,answer=(string?)null}}},ct),HttpStatusCode.OK);
        Assert.Equal(JsonValueKind.Null,explicitNull.GetProperty("items")[0].GetProperty("result").GetProperty("correct").ValueKind);
        Assert.Equal(HttpStatusCode.Conflict,(await learner.PostAsJsonAsync(blankLearnerPath+"/submit",Submit(blankOp,blankItem,""),ct)).StatusCode);
        await using(var blankScope=factory.Services.CreateAsyncScope())
        {
            var blankDb=blankScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await blankDb.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudioBankAssessmentAnswers"
                WHERE workspace_id={n.WorkspaceId} AND assignment_id={blankAssignment} AND answer IS NULL AND correct IS NULL
                """).SingleAsync(ct));
            Assert.Equal(0,await blankDb.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudioAttempts" WHERE workspace_id={n.WorkspaceId} AND assignment_id={blankAssignment}
                """).SingleAsync(ct));
        }
        // Preserve the existing native homework statement route, but fence
        // known solution-only hashes and alternate task revisions until its
        // own policy permits disclosure. All rows here are synthetic fixtures.
        var nativeBank=Guid.NewGuid();var nativeTask=Guid.NewGuid();var nativeAssignment=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==peer,ct);
            var now=DateTimeOffset.UtcNow;
            db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=nativeTask,WorkspaceId=n.WorkspaceId,ProgramId=m.ProgramId,
                RequestId=Guid.NewGuid(),Title="Native asset fence",Prompt="Fixture",CreatedAt=now,
                StructuredSpec=JsonSerializer.Serialize(new StructuredHomeworkSpec([new(nativeBank,1)],new(Reveal:"afterSubmission")),StructuredHomeworkSpec.Wire)});
            db.NativeHomeworkAssignments.Add(new NativeHomeworkAssignment{Id=nativeAssignment,WorkspaceId=n.WorkspaceId,ProgramId=m.ProgramId,
                TaskId=nativeTask,MembershipId=peer,StudentId=m.StudentId,GroupClassId=group,RequestId=Guid.NewGuid(),AssignedAt=now,DeadlineAt=now.AddDays(1)});
            await db.SaveChangesAsync(ct);await using var tx=await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
              INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) VALUES({n.WorkspaceId},{nativeBank},'qa',{nativeBank.ToString("N")},2)
              """,ct);
            foreach(var (hash,data) in new[]{(statementAsset,statementImage),(solutionAsset,solutionImage)})
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeAssets"(workspace_id,id,sha256,media_type,size_bytes)
                    VALUES({n.WorkspaceId},{hash},{hash},'image/png',{data.Length})
                    """,ct);
            var statement=JsonSerializer.Serialize(new[]{new{type="image",assetId=statementAsset,alt="Условие"}});
            var solution=JsonSerializer.Serialize(new[]{new{title="Разбор",blocks=new[]{new{type="image",assetId=solutionAsset,alt="Решение"}}}});
            for(var revision=1;revision<=2;revision++)
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                  INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic,difficulty,statement,answer_kind,content_digest)
                  VALUES({n.WorkspaceId},{nativeBank},{revision},'ОГЭ','Математика',13,'QA','','basic',CAST({statement} AS jsonb),'exact',{new string('c',64)})
                  """,ct);
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                  INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
                  VALUES({n.WorkspaceId},{nativeBank},{revision},CAST({JsonSerializer.Serialize(new{kind="exact",accepted=new[]{"1"}})} AS jsonb),CAST({solution} AS jsonb))
                  """,ct);
                foreach(var hash in new[]{statementAsset,solutionAsset})await db.Database.ExecuteSqlInterpolatedAsync($"""
                  INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id) VALUES({n.WorkspaceId},{nativeBank},{revision},{hash})
                  """,ct);
            }
            await db.Database.ExecuteSqlInterpolatedAsync($"""
              INSERT INTO platform."NativeHomeworkTaskPracticePins"(workspace_id,native_task_id,program_id,position,practice_task_id,revision)
              VALUES({n.WorkspaceId},{nativeTask},{m.ProgramId},1,{nativeBank},1)
              """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeSkillAssets"(workspace_id,skill_id,asset_id) VALUES({n.WorkspaceId},{skill},{solutionAsset})""",ct);
            await tx.CommitAsync(ct);
        }
        string NativeAsset(string hash,int revision)=>$"{practice}/tasks/{nativeBank:D}/assets/{hash}?revision={revision}";
        Assert.Equal(HttpStatusCode.OK,await Status(learnerPeer,NativeAsset(statementAsset,1)));
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,NativeAsset(statementAsset,2)));
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,NativeAsset(solutionAsset,1)));
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,NativeAsset(solutionAsset,2)));
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,$"{practice}/skills/{skill:D}/assets/{solutionAsset}"));
        Assert.Equal(HttpStatusCode.OK,await Status(learner,NativeAsset(solutionAsset,1)));
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var a=await db.NativeHomeworkAssignments.SingleAsync(x=>x.Id==nativeAssignment,ct);
            a.SubmissionId=Guid.NewGuid();a.SubmittedAt=DateTimeOffset.UtcNow;a.Answer="Synthetic native submission";await db.SaveChangesAsync(ct);
        }
        Assert.Equal(HttpStatusCode.OK,await Status(learnerPeer,NativeAsset(solutionAsset,1)));
        Assert.Equal(HttpStatusCode.OK,await Status(learnerPeer,$"{practice}/skills/{skill:D}/assets/{solutionAsset}"));
        // Pending withdrawal is terminal/auditable. A separate cleanup-only
        // host may withdraw exact known assignments with the main lane off.
        object Withdraw(Guid operation,string reason="assignment_withdrawn")=>new{operationId=operation,reason};
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PostAsJsonAsync(teacherPath+"/cancel",Withdraw(Guid.NewGuid()),ct)).StatusCode);
        var peerPath=$"{teacherAssignments}/{otherAssignment:D}/bank-assessment";
        var peerLearnerPath=$"{studentAssignments}/{otherAssignment:D}/bank-assessment";
        var peerActive=await Require(teacher.PutAsJsonAsync(peerPath,Activate(1),ct),HttpStatusCode.OK);
        Assert.True(peerActive.GetProperty("canCancel").GetBoolean());
        var peerItem=peerActive.GetProperty("items")[0].GetProperty("itemId").GetGuid();
        var otherPlan=new{schemaVersion=1,title="Unrelated reviewed bank",minutes=1,steps=new[]{new{id="bank",minutes=1,kind="practice-task",taskId=unrelated,revision=1}}};
        var otherPreview=await Require(teacher.PostAsJsonAsync(comp+"/preview",otherPlan,ct),HttpStatusCode.OK);
        var otherLesson=Guid.NewGuid();var separate=Guid.NewGuid();
        await Require(teacher.PutAsJsonAsync($"{comp}/{otherLesson:D}/draft",new{expectedRevision=0,definition=otherPlan,
            expectedDocumentSha256=otherPreview.GetProperty("documentSha256").GetString(),reviewed=true},ct),HttpStatusCode.Created);
        await Require(teacher.PostAsJsonAsync($"{lessons}/{otherLesson:D}/publish",new{expectedRevision=1},ct),HttpStatusCode.OK);
        await Require(teacher.PutAsJsonAsync($"{teacherAssignments}/{separate:D}",new{studioLessonId=otherLesson,version=1,classKind="group",classId=group,recipientMembershipId=peer},ct),HttpStatusCode.Created);
        var separatePath=$"{teacherAssignments}/{separate:D}/bank-assessment";
        await Require(teacher.PutAsJsonAsync(separatePath,new{reviewed=true,pins=new[]{new{taskId=unrelated,revision=1}}},ct),HttpStatusCode.OK);
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,Solution(1)));
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,$"{practice}/tasks/{unrelated:D}/solution?revision=1"));
        using var cleanupHost=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{{"Studio:BankAssessmentEnabled","false"},{"Studio:BankAssessmentCancellationEnabled","true"}})));
        using var cleanupTeacher=cleanupHost.CreateClient();
        using var cleanupStudent=cleanupHost.CreateClient();
        cleanupTeacher.DefaultRequestHeaders.Authorization=teacher.DefaultRequestHeaders.Authorization;
        cleanupStudent.DefaultRequestHeaders.Authorization=learnerPeer.DefaultRequestHeaders.Authorization;
        var withdrawOp=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.NotFound,(await closedTeacher.PostAsJsonAsync(peerPath+"/cancel",Withdraw(withdrawOp),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,await Status(cleanupTeacher,peerPath));
        Assert.Equal(HttpStatusCode.NotFound,(await cleanupTeacher.PutAsJsonAsync(peerPath,Activate(1),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,await Status(cleanupStudent,peerLearnerPath));
        Assert.Equal(HttpStatusCode.NotFound,(await cleanupStudent.PostAsJsonAsync(peerLearnerPath+"/submit",Submit(Guid.NewGuid(),peerItem,"0.5"),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await outside.PostAsJsonAsync(peerPath+"/cancel",Withdraw(withdrawOp),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await learnerPeer.PostAsJsonAsync(peerPath+"/cancel",Withdraw(withdrawOp),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await teacher.PostAsJsonAsync(peerPath+"/cancel",Withdraw(Guid.Empty),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await teacher.PostAsJsonAsync(peerPath+"/cancel",Withdraw(withdrawOp,"arbitrary text"),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,Solution(1))); // failed/malformed requests never release
        using var cancelledResponse=await cleanupTeacher.PostAsJsonAsync(peerPath+"/cancel",Withdraw(withdrawOp),ct);
        Assert.Equal(HttpStatusCode.OK,cancelledResponse.StatusCode);Assert.True(cancelledResponse.Headers.CacheControl?.NoStore==true);
        var cancelled=await cancelledResponse.Content.ReadFromJsonAsync<JsonElement>(ct);
        Assert.Equal("cancelled",cancelled.GetProperty("status").GetString());Assert.False(cancelled.GetProperty("canCancel").GetBoolean());
        Assert.Equal(withdrawOp,cancelled.GetProperty("operationId").GetGuid());Assert.Equal(n.MembershipId,cancelled.GetProperty("cancelledByMembershipId").GetGuid());
        Assert.Equal("assignment_withdrawn",cancelled.GetProperty("reason").GetString());Assert.Equal(JsonValueKind.Null,cancelled.GetProperty("submittedAt").ValueKind);
        Assert.Empty(cancelled.GetProperty("items").EnumerateArray());Assert.DoesNotContain(task.ToString("D"),cancelled.GetRawText());
        var retryCancel=await Require(cleanupTeacher.PostAsJsonAsync(peerPath+"/cancel",Withdraw(withdrawOp),ct),HttpStatusCode.OK);
        Assert.Equal(cancelled.GetRawText(),retryCancel.GetRawText());
        Assert.Equal(HttpStatusCode.Conflict,(await cleanupTeacher.PostAsJsonAsync(peerPath+"/cancel",Withdraw(withdrawOp,"duplicate"),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await cleanupTeacher.PostAsJsonAsync(peerPath+"/cancel",Withdraw(Guid.NewGuid()),ct)).StatusCode);
        Assert.Equal(cancelled.GetRawText(),(await Require(teacher.GetAsync(peerPath,ct),HttpStatusCode.OK)).GetRawText());
        var pupilCancelled=await Require(learnerPeer.GetAsync(peerLearnerPath,ct),HttpStatusCode.OK);
        Assert.Equal("cancelled",pupilCancelled.GetProperty("status").GetString());Assert.Empty(pupilCancelled.GetProperty("items").EnumerateArray());
        Assert.False(pupilCancelled.TryGetProperty("reason",out _));Assert.False(pupilCancelled.TryGetProperty("operationId",out _));
        Assert.False(pupilCancelled.TryGetProperty("cancelledByMembershipId",out _));Assert.False(pupilCancelled.TryGetProperty("canCancel",out _));
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync(peerPath,Activate(1),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await learnerPeer.PostAsJsonAsync(peerLearnerPath+"/submit",Submit(Guid.NewGuid(),peerItem,"0.5"),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,await Status(learnerPeer,Solution(1)));
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,$"{practice}/tasks/{unrelated:D}/solution?revision=1"));
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,Asset(task,1))); // same hash still protected by unrelated assignment
        await AssertNativeHistory(learnerPeer,historyPeer,false);
        // Same pending assignment, simultaneous final submission vs withdrawal:
        // the membership+assignment lock permits exactly one terminal state.
        var raceAssignment=Guid.NewGuid();var raceTeacherPath=$"{teacherAssignments}/{raceAssignment:D}/bank-assessment";
        var raceLearnerPath=$"{studentAssignments}/{raceAssignment:D}/bank-assessment";
        await Require(teacher.PutAsJsonAsync($"{teacherAssignments}/{raceAssignment:D}",Assign(peer),ct),HttpStatusCode.Created);
        var raceActive=await Require(teacher.PutAsJsonAsync(raceTeacherPath,Activate(1),ct),HttpStatusCode.OK);
        var raceItem=raceActive.GetProperty("items")[0].GetProperty("itemId").GetGuid();
        var cancelRace=teacher.PostAsJsonAsync(raceTeacherPath+"/cancel",Withdraw(Guid.NewGuid()),ct);
        var submitRace=learnerPeer.PostAsJsonAsync(raceLearnerPath+"/submit",Submit(Guid.NewGuid(),raceItem,"0.5"),ct);
        using var racedCancel=await cancelRace;using var racedSubmit=await submitRace;
        Assert.Contains(racedCancel.StatusCode,new[]{HttpStatusCode.OK,HttpStatusCode.Conflict});
        Assert.Contains(racedSubmit.StatusCode,new[]{HttpStatusCode.OK,HttpStatusCode.Conflict});
        Assert.NotEqual(racedCancel.StatusCode,racedSubmit.StatusCode);
        var terminal=await Require(learnerPeer.GetAsync(raceLearnerPath,ct),HttpStatusCode.OK);
        Assert.Equal(racedCancel.StatusCode==HttpStatusCode.OK?"cancelled":"submitted",terminal.GetProperty("status").GetString());
        // Owner cleanup also addresses a stranded learner when the class is
        // archived / roster approval removed. No access to its bank rubric.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var g=await db.TeacherGroupClasses.SingleAsync(x=>x.Id==group,ct);g.IsArchived=true;
            var enrolled=await db.TeacherGroupEnrollments.SingleAsync(x=>x.GroupClassId==group&&x.MembershipId==peer,ct);enrolled.IsApproved=false;
            await db.SaveChangesAsync(ct);
        }
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,$"{studentAssignments}/{separate:D}/bank-assessment"));
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerPeer,$"{practice}/tasks/{unrelated:D}/solution?revision=1"));
        var archivedCancel=await Require(cleanupTeacher.PostAsJsonAsync(separatePath+"/cancel",Withdraw(Guid.NewGuid(),"class_changed"),ct),HttpStatusCode.OK);
        Assert.Equal("cancelled",archivedCancel.GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.OK,await Status(learnerPeer,$"{practice}/tasks/{unrelated:D}/solution?revision=1"));
        Assert.Equal(HttpStatusCode.OK,await Status(learnerPeer,Asset(task,1)));
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioAttempts" WHERE workspace_id={n.WorkspaceId} AND assignment_id={assignment}""").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioBankAssessmentAnswers" WHERE workspace_id={n.WorkspaceId} AND assignment_id={assignment}""").SingleAsync(ct));
            await AssertStudioDownRefusesNonempty(db,new TestingHosting.Platform.Persistence.Migrations.StudioReviewedKnowledge(),
                "Cannot remove reviewed knowledge evidence",ct);
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioReviewedKnowledgeEvidence" WHERE workspace_id={n.WorkspaceId} AND assignment_id={assignment}""").SingleAsync(ct));
            var cancelledIds=new[]{otherAssignment,separate};
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""
              SELECT count(*)::int AS "Value" FROM platform."StudioBankAssessmentAnswers"
              WHERE workspace_id={n.WorkspaceId} AND assignment_id=ANY({cancelledIds})
              """).SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""
              SELECT count(*)::int AS "Value" FROM platform."StudioBankAssessments"
              WHERE workspace_id={n.WorkspaceId} AND assignment_id=ANY({cancelledIds}) AND cancelled_at IS NOT NULL AND submitted_at IS NULL
                AND cancelled_by_membership_id={n.MembershipId} AND cancellation_operation_id IS NOT NULL
              """).SingleAsync(ct));
            Assert.Equal(racedCancel.StatusCode==HttpStatusCode.OK?0:1,await db.Database.SqlQuery<int>($"""
              SELECT count(*)::int AS "Value" FROM platform."StudioBankAssessmentAnswers" WHERE workspace_id={n.WorkspaceId} AND assignment_id={raceAssignment}
              """).SingleAsync(ct));
            await AssertStudioDownRefusesNonempty(db,new TestingHosting.Platform.Persistence.Migrations.StudioBankAssessmentCancellation(),
                "Cannot remove saved Studio bank assessment cancellation history",ct);
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioReviewedKnowledgeEvidence" WHERE workspace_id={n.WorkspaceId} AND assignment_id=ANY({cancelledIds})""").SingleAsync(ct));
            await AssertStudioDownRefusesNonempty(db,new TestingHosting.Platform.Persistence.Migrations.StudioBankAssessment(),
                "Cannot remove saved Studio bank assessments",ct);
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioBankAssessmentAnswers" WHERE workspace_id={n.WorkspaceId} AND assignment_id={assignment}""").SingleAsync(ct));
        }
    }
}
