using Microsoft.AspNetCore.RateLimiting;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Studio.Knowledge;
namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
 [Fact] public void PracticeDuplicateRequestAdmitsOnlyReviewedSourcePins(){var p=PracticeCatalogSuppression.Reviewed[0];var e=new PracticeCatalogSuppression.Entry(p.NewSource,2,p.OldDigest,1,p.NewDigest);var req=new PracticeCatalogSuppression.Request(PracticeCatalogSuppression.Schema,"archive",[e]);Assert.True(PracticeCatalogSuppression.Valid(req));Assert.False(PracticeCatalogSuppression.Valid(req with{Entries=[e,e]}));Assert.False(PracticeCatalogSuppression.Valid(req with{Entries=[e with{OfficialSourceId="fipi:000000"}]}));Assert.False(PracticeCatalogSuppression.Valid(req with{Action="delete"}));}
 [PracticeQaLoopbackFact]
 public async Task PracticeQaReviewedDuplicateSuppressRestorePreservesPinnedHistoryAndBankUnion(){
  if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable DB only");using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=timeout.Token;await ResetAsync(factory);var north=await SeedAsync(factory,"qa-dupe-north","qa-dupe-north@example.invalid","owner");var south=await SeedAsync(factory,"qa-dupe-south","qa-dupe-south@example.invalid","owner");var w=north.WorkspaceId;
  await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var proof=PracticeCatalogSuppression.Reviewed.Single(x=>x.NewSource=="fipi:78A6C2");var old=PracticeImport.StableId(w,"bank-zadach-pdf","task",proof.OldSource);var dup=PracticeImport.StableId(w,"fipi-official","task",proof.NewSource);var vid=Guid.NewGuid();var sid=Guid.NewGuid();
  await using(var tx=await db.Database.BeginTransactionAsync(ct)){
   await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES({w},'bank-zadach-past-ege','Past'),({w},'bank-zadach-fipi','FIPI')""",ct);
   var statement="[{\"type\":\"text\",\"text\":\"QA only\"}]";var answer="{\"kind\":\"manual\"}";var solution="[{\"blocks\":[{\"type\":\"text\",\"text\":\"QA only solution\"}]}]";
   foreach(var pair in new[]{(old,"bank-zadach-pdf",proof.OldSource,2,proof.OldDigest,"bank-zadach-past-ege"),(dup,"fipi-official",proof.NewSource,1,proof.NewDigest,"bank-zadach-fipi")}){
    await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) VALUES({w},{pair.Item1},{pair.Item2},{pair.Item3},{pair.Item4})""",ct);
    await db.Database.ExecuteSqlInterpolatedAsync($"""
     INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest)
     VALUES({w},{pair.Item1},{pair.Item4},'ЕГЭ (профильный уровень)','Математика',17,'QA','QA',CAST({statement} AS jsonb),'manual',{pair.Item5})
     """,ct);
    await db.Database.ExecuteSqlInterpolatedAsync($"""
     INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions) VALUES({w},{pair.Item1},{pair.Item4},CAST({answer} AS jsonb),CAST({solution} AS jsonb))
     """,ct);
    await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref) VALUES({w},{pair.Item1},{pair.Item4},{pair.Item6},{(pair.Item2=="fipi-official"?PracticeCatalogSuppression.FipiSource+" | ID "+proof.NewSource[5..]:pair.Item3)})""",ct);
    await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) VALUES({w},{pair.Item1},{pair.Item4},'ЕГЭ (профильный уровень)','Математика',17,'QA','QA')""",ct);
   }
   await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeVariants"(workspace_id,id,provider,source_id,title,exam,subject,request_digest,created_at) VALUES({w},{vid},'qa','pin','QA','ЕГЭ (профильный уровень)','Математика',{proof.NewDigest},now())""",ct);
   await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeVariantTasks"(workspace_id,variant_id,position,task_id,revision) VALUES({w},{vid},1,{dup},1)""",ct);
   await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeSkills"(workspace_id,id,provider,source_id,title,exam,subject,category,theory,content_digest) VALUES({w},{sid},'qa','pin','QA','ЕГЭ (профильный уровень)','Математика','QA','[]'::jsonb,{proof.NewDigest})""",ct);
   await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeSkillTasks"(workspace_id,skill_id,position,task_id,revision) VALUES({w},{sid},1,{dup},1)""",ct);await tx.CommitAsync(ct);
  }
  var program=new LearningProgram{Id=Guid.NewGuid(),WorkspaceId=w,Code="QA-DUPE",DisplayName="QA duplicate"};db.Programs.Add(program);await db.SaveChangesAsync(ct);
  var homework=new NativeHomeworkService(db,TimeProvider.System);var priorRequest=new CreateNativeTaskRequest(Guid.NewGuid(),program.Id,"QA retained homework",null,[new(dup,1)],new());
  Assert.Equal(201,(await homework.CreateAsync(w,priorRequest,ct)).Status);
  Assert.True(await PracticeCatalogSuppression.IsSelectable(db,w,[old,dup],ct));
  var match=new StudioReviewedKnowledgeStore.CurrentMatch(Guid.NewGuid(),"1",sid,"QA",proof.NewDigest,"ЕГЭ (профильный уровень)","Математика");
  // The adaptive query requires exact-answer candidate rows; this synthetic fixture's math is not public data.
  await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET answer_kind='exact' WHERE workspace_id={w} AND task_id={dup} AND revision=1""",ct);
  Assert.Equal(dup,Assert.Single(await StudioReviewedKnowledgeStore.Candidates(db,w,north.MembershipId,match,ct)).TaskId);
  var entry=new PracticeCatalogSuppression.Entry(proof.NewSource,2,proof.OldDigest,1,proof.NewDigest);var req=new PracticeCatalogSuppression.Request(PracticeCatalogSuppression.Schema,"archive",[entry]);
  Assert.Equal("PRACTICE_DUPLICATE_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeCatalogSuppression.Prepare(db,south.WorkspaceId,req,ct))).Message);
  Assert.Equal("PRACTICE_DUPLICATE_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeCatalogSuppression.Prepare(db,w,req with{Entries=[entry with{ExpectedCanonicalRevision=1}]},ct))).Message);
  var plan=await PracticeCatalogSuppression.Prepare(db,w,req,ct);var change=Assert.Single(plan);Assert.Equal("bank-zadach-fipi",Assert.Single(change.AddedBanks).BankId);Assert.Equal(1,change.DuplicatePins.Variants);Assert.Equal(1,change.DuplicatePins.Skills);Assert.Equal(3,change.NextCanonicalRevision);
  var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
  using var login=factory.CreateClient();async Task<string> Token(string slug,string email){using var reply=await LoginAsync(login,slug,email,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct)).AccessToken;}
  var token=await Token("qa-dupe-north","qa-dupe-north@example.invalid");var foreign=await Token("qa-dupe-south","qa-dupe-south@example.invalid");var builder=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});builder.WebHost.UseTestServer();builder.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=w.ToString("D")});
  builder.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));builder.Services.AddSingleton(TimeProvider.System);builder.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
  builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new(){ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
  builder.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));builder.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});builder.Services.AddSingleton<PracticeImportPlanSigner>();builder.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
  await using var app=builder.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerBankMetadataEndpoints.Map(app);await app.StartAsync(ct);using var client=app.GetTestClient();
  async Task<HttpResponseMessage> Post(string step,object body,string? auth,string? origin=null){using var message=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/bank-metadata/duplicate-suppression/"+step){Content=new ByteArrayContent(JsonSerializer.SerializeToUtf8Bytes(body,new JsonSerializerOptions(JsonSerializerDefaults.Web)))};message.Content.Headers.ContentType=new MediaTypeHeaderValue("application/json");message.Headers.Add("Origin",origin??PracticeOwnerImportEndpoints.PrimarySite);if(auth!=null)message.Headers.Authorization=new AuthenticationHeaderValue("Bearer",auth);return await client.SendAsync(message,ct);}
  using(var denied=await Post("plan",req,null))Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);
  using(var denied=await Post("plan",req,foreign))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
  using(var denied=await Post("plan",req,token,"https://example.invalid"))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
  async Task<string> Signed(PracticeCatalogSuppression.Request request){using var reply=await Post("plan",request,token);reply.EnsureSuccessStatusCode();using var pd=JsonDocument.Parse(await reply.Content.ReadAsByteArrayAsync(ct));return pd.RootElement.GetProperty("plan").GetString()!;}
  var signed=await Signed(req);Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeCatalogTasks" WHERE workspace_id={w}""").SingleAsync(ct));
  using(var denied=await Post("apply",new{request=req,plan="bad"},token))Assert.Equal(HttpStatusCode.Conflict,denied.StatusCode);
  using(var applied=await Post("apply",new{request=req,plan=signed},token))applied.EnsureSuccessStatusCode();
  using(var replay=await Post("apply",new{request=req,plan=signed},token)){replay.EnsureSuccessStatusCode();using var data=JsonDocument.Parse(await replay.Content.ReadAsByteArrayAsync(ct));Assert.True(data.RootElement.GetProperty("alreadyCommitted").GetBoolean());}

  Assert.Equal(old,await db.Database.SqlQuery<Guid>($"""SELECT id AS "Value" FROM platform."PracticeCatalogTasks" WHERE workspace_id={w}""").SingleAsync(ct));
  Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={w}""").SingleAsync(ct));
  Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND task_id={old} AND revision=3""").SingleAsync(ct));
  Assert.Equal(dup,await db.Database.SqlQuery<Guid>($"""SELECT task_id AS "Value" FROM platform."PracticeVariantTasks" WHERE workspace_id={w} AND variant_id={vid}""").SingleAsync(ct));Assert.Equal(dup,await db.Database.SqlQuery<Guid>($"""SELECT task_id AS "Value" FROM platform."PracticeSkillTasks" WHERE workspace_id={w} AND skill_id={sid}""").SingleAsync(ct));
  Assert.True(await db.Database.SqlQuery<bool>($"""SELECT a.solutions=b.solutions AND a.answer=b.answer AS "Value" FROM platform."PracticeTaskAnswers" a JOIN platform."PracticeTaskAnswers" b ON (a.workspace_id,a.task_id)=(b.workspace_id,b.task_id) WHERE a.workspace_id={w} AND a.task_id={old} AND a.revision=2 AND b.revision=3""").SingleAsync(ct));
  Assert.False(await PracticeCatalogSuppression.IsSelectable(db,w,[dup],ct));Assert.False(await PracticeCatalogSuppression.IsSelectable(db,w,[old,dup],ct));Assert.True(await PracticeCatalogSuppression.IsSelectable(db,w,[old],ct));
  Assert.Empty(await StudioReviewedKnowledgeStore.Candidates(db,w,north.MembershipId,match,ct));
  Assert.NotNull(await PracticeEndpoints.ReadTask(db,new PracticeActor(w,north.MembershipId,"teacher"),dup,1,ct));
  Assert.NotNull(await PracticeEndpoints.ReadAnswer(db,new PracticeActor(w,north.MembershipId,"teacher"),dup,1,ct));
  Assert.Equal(400,(await homework.CreateAsync(w,priorRequest with{RequestId=Guid.NewGuid(),Title="QA new blocked homework"},ct)).Status);
  Assert.Equal(200,(await homework.CreateAsync(w,priorRequest,ct)).Status);
  var restore=req with{Action="restore",Entries=[entry with{ExpectedCanonicalRevision=3,ExpectedCanonicalDigest=change.NextCanonicalDigest}]};var restoreSigned=await Signed(restore);using(var applied=await Post("apply",new{request=restore,plan=restoreSigned},token))applied.EnsureSuccessStatusCode();
  Assert.True(await PracticeCatalogSuppression.IsSelectable(db,w,[dup],ct));Assert.NotEmpty(await StudioReviewedKnowledgeStore.Candidates(db,w,north.MembershipId,match,ct));
  Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeCatalogTasks" WHERE workspace_id={w}""").SingleAsync(ct));Assert.Equal(3,await db.Database.SqlQuery<int>($"""SELECT latest_revision AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={w} AND id={old}""").SingleAsync(ct));
 }
}
