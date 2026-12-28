using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Practice;
using Microsoft.AspNetCore.Hosting;
using System.Security.Cryptography;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaCatalogFiltersRevealConstructorOwnerIsolationAndOfficialLedger()
    {
        if (!PracticeQaLoopbackFactAttribute.IsAllowed()) throw new InvalidOperationException("Explicit disposable database required.");
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        if (connection.Host != "127.0.0.1" || connection.Port != 15432 || connection.Database != "platform_tests" || connection.Username != "platform_tests")
            throw new InvalidOperationException("QA runs on the explicit disposable practice database only.");
        using var lifetime = new CancellationTokenSource(TimeSpan.FromSeconds(170));
        var ct=lifetime.Token;
        await ResetAsync(factory);
        var north = await SeedAsync(factory,"qa-practice-north","qa-practice-north@example.invalid","owner");
        var south = await SeedAsync(factory,"qa-practice-south","qa-practice-south@example.invalid","owner");
        var studentOne=await SeedStudentAsync(factory,north.WorkspaceId,"Practice QA learner one",true);
        var studentTwo=await SeedStudentAsync(factory,north.WorkspaceId,"Practice QA learner two",true);
        const string slug="qa-practice-north", code1="PRACTICE-QA-ONE", code2="PRACTICE-QA-TWO";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalWorkspace));
            foreach(var pair in new[]{(studentOne,code1),(studentTwo,code2)}){
                Assert.True(hasher.TryNormalizeCode(pair.Item2,out var normalized));
                (await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pair.Item1,ct)).CodeHash=hasher.Hash(normalWorkspace,normalized);
            }
            await db.SaveChangesAsync(ct);
        }
        var a=Guid.Parse("11111111-0000-4000-8000-000000000001");
        var b=Guid.Parse("11111111-0000-4000-8000-000000000002");
        var c=Guid.Parse("11111111-0000-4000-8000-000000000003");
        var d=Guid.Parse("11111111-0000-4000-8000-000000000004");
        var firstTopic=Guid.Parse("11111111-0000-4000-8000-000000000005");
        var secondTopic=Guid.Parse("11111111-0000-4000-8000-000000000006");
        var ruExact=Guid.Parse("11111111-0000-4000-8000-000000000007");
        var ruChoice=Guid.Parse("11111111-0000-4000-8000-000000000008");
        var ruEssay=Guid.Parse("11111111-0000-4000-8000-000000000009");
        var ruBoundary=Guid.Parse("11111111-0000-4000-8000-000000000010");
        var ogeA=Enumerable.Range(1,5).Select(_=>Guid.NewGuid()).ToArray();
        var ogeCombined=Enumerable.Range(1,5).Select(_=>Guid.NewGuid()).ToArray();
        var ogeB=Enumerable.Range(1,5).Select(_=>Guid.NewGuid()).ToArray();
        var ogeForeign=Enumerable.Range(1,5).Select(_=>Guid.NewGuid()).ToArray();
        var ogeMalformed=Enumerable.Range(1,6).Select(_=>Guid.NewGuid()).ToArray();
        var ogeMixedProviders=Enumerable.Range(1,5).Select(_=>Guid.NewGuid()).ToArray();
        var infoA=Enumerable.Range(19,3).Select(_=>Guid.NewGuid()).ToArray();
        var infoB=Enumerable.Range(19,3).Select(_=>Guid.NewGuid()).ToArray();
        var infoIncomplete=Enumerable.Range(19,2).Select(_=>Guid.NewGuid()).ToArray();
        var infoMalformed=Enumerable.Range(19,4).Select(_=>Guid.NewGuid()).ToArray();
        var infoMixedProviders=Enumerable.Range(19,3).Select(_=>Guid.NewGuid()).ToArray();
        var infoForeign=Enumerable.Range(19,3).Select(_=>Guid.NewGuid()).ToArray();
        var infoOrdinary=Guid.NewGuid();
        var foreign=Guid.Parse("11111111-0000-4000-8000-000000000099");
        var curated=Guid.Parse("22222222-0000-4000-8000-000000000001");
        var skill=Guid.Parse("33333333-0000-4000-8000-000000000001");
        var profilePin=Guid.NewGuid();var profileOther=Guid.NewGuid();var yashSix=Guid.NewGuid();var yashTwenty=Guid.NewGuid();
        var basePin=Guid.NewGuid();
        const string profileExam="ЕГЭ (профильный уровень)",yashExam="ЕГЭ (профильный уровень, сборник Ященко 2027)",baseExam="ЕГЭ (базовый уровень)",math="Математика";
        var v=Guid.Parse("22222222-0000-4000-8000-000000000002");
        const string secret="82419", sampleAnswer="7", subject="Профильная математика QA", exam="ЕГЭ";
        var image=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDb8AAAAASUVORK5CYII=");
        var digest=Convert.ToHexStringLower(SHA256.HashData(image));
        var attachment=System.Text.Encoding.UTF8.GetBytes("14\n-2\n18\n");
        var attachmentDigest=Convert.ToHexStringLower(SHA256.HashData(attachment));
        var fixtureStore=new PracticeQaAssetFixture(north.WorkspaceId,new Dictionary<string,byte[]>{{digest,image},{attachmentDigest,attachment}});
        await using(var conn=new NpgsqlConnection(connection.ConnectionString))
        {
            await conn.OpenAsync(ct);
            await using var tx=await conn.BeginTransactionAsync(ct);
            async Task Sql(string sql, params (string Name,object Value)[] args){await using var cmd=new NpgsqlCommand(sql,conn,tx);foreach(var arg in args)cmd.Parameters.AddWithValue(arg.Name,arg.Value);await cmd.ExecuteNonQueryAsync(ct);}
            foreach(var workspace in new[]{north.WorkspaceId,south.WorkspaceId})foreach(var bank in new[]{("fixture-fipi","ФИПИ"),("fixture-real","ЕГЭ прошлых лет"),("fixture-variant-alias","ЕГЭ прошлых лет (из варианта)"),("fixture-empty","QA registry only"),("fixture-stale","QA previous revision")})
                await Sql("""INSERT INTO platform."PracticeBanks" (workspace_id,bank_id,title) VALUES(@w,@b,@title)""",("w",workspace),("b",bank.Item1),("title",bank.Item2));
            async Task AddTask(Guid workspace,Guid id,string src,string ex,string subj,int number,string topic,string subtopic,string difficulty,string text,string answer,string[] bankIds,string kind="exact",int latest=1){
                await Sql("""INSERT INTO platform."PracticeTasks" (workspace_id,id,provider,source_id,latest_revision) VALUES(@w,@id,'qa',@src,@latest)""",("w",workspace),("id",id),("src",src),("latest",latest));
                for(var rev=1;rev<=latest;rev++){
                    var claim=rev==1?text:text+" (revision "+rev+")";
                    var statement=JsonSerializer.Serialize(new[]{new{type="text",text=claim}});
                    var answerJson=kind=="manual"?"{\"kind\":\"manual\"}":JsonSerializer.Serialize(new{kind,accepted=new[]{rev==1?answer:sampleAnswer}});
                    var solutions=JsonSerializer.Serialize(new[]{new{title="QA solution",blocks=new[]{new{type="text",text="QA solution "+src}}}});
                    await Sql("""INSERT INTO platform."PracticeTaskRevisions" (workspace_id,task_id,revision,exam,subject,number,topic,subtopic,difficulty,statement,answer_kind,content_digest) VALUES(@w,@id,@rev,@ex,@subj,@num,@topic,@subtopic,@diff,CAST(@stmt AS jsonb),@kind,@hash)""",("w",workspace),("id",id),("rev",rev),("ex",ex),("subj",subj),("num",number),("topic",topic),("subtopic",subtopic),("diff",difficulty),("stmt",statement),("kind",kind),("hash",new string((char)('0'+rev),64)));
                    await Sql("""INSERT INTO platform."PracticeTaskAnswers" (workspace_id,task_id,revision,answer,solutions) VALUES(@w,@id,@r,CAST(@ans AS jsonb),CAST(@sol AS jsonb))""",("w",workspace),("id",id),("r",rev),("ans",answerJson),("sol",solutions));
                    foreach(var bank in bankIds){await Sql("""INSERT INTO platform."PracticeTaskBanks" (workspace_id,task_id,revision,bank_id,source_ref,year) VALUES(@w,@id,@r,@bank,'QA sample 1',2026),(@w,@id,@r,@bank,'QA sample 2',2025)""",("w",workspace),("id",id),("r",rev),("bank",bank));}
                }
            }
            await AddTask(north.WorkspaceId,a,"QA-A",exam,subject,15,"Неравенства","Логарифмы","Базовый","QA Course A",secret,["fixture-fipi","fixture-real"],latest:2);
            await AddTask(north.WorkspaceId,b,"QA-B",exam,subject,15,"Неравенства","Логарифмы","Средний","QA Course B","8",["fixture-real"]);
            await Sql("""INSERT INTO platform."PracticeTaskBanks" (workspace_id,task_id,revision,bank_id,source_ref,year) VALUES(@w,@id,2,'fixture-variant-alias','QA alias 1',2026),(@w,@id,2,'fixture-variant-alias','QA alias 2',2025),(@w,@id,1,'fixture-stale','QA stale revision',2025)""",("w",north.WorkspaceId),("id",a));
            await AddTask(north.WorkspaceId,c,"QA-C",exam,subject,15,"Неравенства","Показательные","Сложный","QA Course C","3",["fixture-fipi"]);
            await AddTask(north.WorkspaceId,d,"QA-D","ОГЭ","Математика QA",8,"Числа","Вычисления","Базовый","QA manual","",["fixture-fipi"],kind:"manual");
            await AddTask(north.WorkspaceId,profilePin,"QA-profile-source",profileExam,math,6,"Уравнения","Линейные","Базовый","QA profile source","4",["fixture-fipi"],latest:2);
            await AddTask(north.WorkspaceId,profileOther,"QA-profile-other",profileExam,math,6,"Уравнения","Рациональные","Средний","QA profile other","0.5",["fixture-real"]);
            await AddTask(north.WorkspaceId,yashSix,"QA-yash-six",yashExam,math,6,"Математическое ожидание","Случайные величины","Базовый","QA Yashchenko six","3",["fixture-real"]);
            await AddTask(north.WorkspaceId,yashTwenty,"QA-yash-twenty",yashExam,math,20,"Числа и их свойства","Делимость","Базовый","QA Yashchenko twenty","",["fixture-real"],kind:"manual");
            await AddTask(north.WorkspaceId,basePin,"QA-base-six",baseExam,math,6,"Вычисления","Числа","Базовый","QA base track","−0,5",["fixture-fipi"]);
            // Same immutable task may have a reviewed additional classification;
            // the numberless source union must return it only once.
            await Sql("""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) VALUES(@w,@id,2,@exam,@subject,7,'Уравнения','Линейные')""",("w",north.WorkspaceId),("id",profilePin),("exam",yashExam),("subject",math));
            await AddTask(north.WorkspaceId,firstTopic,"QA-first-topic",exam,subject,16,"А · Первая тема","","Базовый","QA first topic","AbC",["fixture-fipi"]);
            await AddTask(north.WorkspaceId,secondTopic,"QA-second-topic",exam,subject,16,"Б · Вторая тема","","Базовый","QA second topic","2",["fixture-real"]);
            await AddTask(north.WorkspaceId,ruExact,"QA-ru-exact","ЕГЭ","Русский язык",7,"QA орфография","","Базовый","QA Russian exact","ЁЛКА ЙОД",["fixture-real"]);
            await AddTask(north.WorkspaceId,ruChoice,"QA-ru-choice","ЕГЭ","Русский язык",8,"QA выбор","","Базовый","QA Russian choice","A",["fixture-real"],kind:"choice");
            await AddTask(north.WorkspaceId,ruEssay,"QA-ru-essay","ЕГЭ","Русский язык",27,"QA сочинение","","Базовый","QA Russian essay","",["fixture-real"],kind:"manual");
            await AddTask(north.WorkspaceId,ruBoundary,"QA-ru-boundary","ЕГЭ","Русский язык",9,"QA граница","","Базовый","QA Russian short limit",new string('Я',1000),["fixture-real"]);
            async Task AddPractical(Guid workspace,Guid id,string group,int position,string difficulty,string[] banks,string suffix="",string provider="qa"){
                await AddTask(workspace,id,"QA-oge-"+group+"-"+position+suffix,"ОГЭ","Математика",position,"Практические задачи","QA общий сюжет",difficulty,"QA practical "+group+" position "+position,"1",banks);
                await Sql("""UPDATE platform."PracticeTaskRevisions" SET stimulus_id=@stimulus,stimulus_position=@position WHERE workspace_id=@w AND task_id=@id AND revision=1""",("w",workspace),("id",id),("stimulus",group),("position",position));
                if(provider!="qa")await Sql("""UPDATE platform."PracticeTasks" SET provider=@provider WHERE workspace_id=@w AND id=@id""",("w",workspace),("id",id),("provider",provider));
            }
            for(var i=1;i<=5;i++){
                await AddPractical(north.WorkspaceId,ogeA[i-1],"qa-oge-a",i,"Базовый",i<=2?["fixture-fipi","fixture-real"]:["fixture-fipi"]);
                await AddPractical(north.WorkspaceId,ogeB[i-1],"qa-oge-b",i,i==5?"Сложный":"Средний",i>=3?["fixture-fipi","fixture-real"]:["fixture-fipi"]);
                await AddPractical(north.WorkspaceId,ogeCombined[i-1],"qa-oge-combined",i,"QA Combined",i%2==0?["fixture-real"]:["fixture-fipi"]);
                await AddPractical(south.WorkspaceId,ogeForeign[i-1],"qa-oge-foreign",i,"Базовый",["fixture-real"]);
                await AddPractical(north.WorkspaceId,ogeMalformed[i-1],"qa-oge-malformed",i,"Сложный",["fixture-real"]);
                await AddPractical(north.WorkspaceId,ogeMixedProviders[i-1],"qa-oge-shared",i,"Средний",["fixture-real"],provider:i<=2?"qa":"qa-alternate");
            }
            await AddPractical(north.WorkspaceId,ogeMalformed[5],"qa-oge-malformed",1,"Сложный",["fixture-real"],"-duplicate");
            async Task AddInfo(Guid workspace,Guid id,string group,int number,int position,string difficulty,string[] banks,string suffix="",string provider="qa",int latest=1)
            {
                await AddTask(workspace,id,"QA-info-"+group+"-"+number+suffix,"ЕГЭ","Информатика",number,
                    group=="qa-info-a"?"QA игра A":"QA игра B","QA общий сюжет",difficulty,"QA info "+group+" position "+position,"1",banks,latest:latest);
                await Sql("""UPDATE platform."PracticeTaskRevisions" SET stimulus_id=@stimulus,stimulus_position=@position WHERE workspace_id=@w AND task_id=@id""",
                    ("w",workspace),("id",id),("stimulus",group),("position",position));
                if(provider!="qa")await Sql("""UPDATE platform."PracticeTasks" SET provider=@provider WHERE workspace_id=@w AND id=@id""",
                    ("w",workspace),("id",id),("provider",provider));
            }
            for(var i=0;i<3;i++)
            {
                await AddInfo(north.WorkspaceId,infoA[i],"qa-info-a",i+19,i+19,"Базовый",["fixture-fipi"],latest:i==0?2:1);
                await AddInfo(north.WorkspaceId,infoB[i],"qa-info-b",i+19,i+19,"Средний",["fixture-real"]);
                await AddInfo(north.WorkspaceId,infoMalformed[i],"qa-info-malformed",i+19,i+19,"Базовый",["fixture-real"]);
                await AddInfo(north.WorkspaceId,infoMixedProviders[i],"qa-info-cross-provider",i+19,i+19,"Базовый",["fixture-real"],provider:i<2?"qa":"qa-other");
                await AddInfo(south.WorkspaceId,infoForeign[i],"qa-info-foreign",i+19,i+19,"Базовый",["fixture-real"]);
                if(i<2)await AddInfo(north.WorkspaceId,infoIncomplete[i],"qa-info-incomplete",i+19,i+19,"Базовый",["fixture-real"]);
            }
            await AddInfo(north.WorkspaceId,infoMalformed[3],"qa-info-malformed",19,19,"Базовый",["fixture-real"],"-duplicate");
            await AddTask(north.WorkspaceId,infoOrdinary,"QA-info-ordinary","ЕГЭ","Информатика",22,"QA ordinary","","Базовый","QA ordinary","1",["fixture-fipi","fixture-real"]);
            await Sql("""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) VALUES(@w,@id,2,'ЕГЭ','Информатика',18,'QA alias','QA overlapping'),(@w,@id,2,'ЕГЭ','Информатика',19,'QA alias group','QA shared')""",("w",north.WorkspaceId),("id",infoA[0]));
            await AddTask(south.WorkspaceId,a,"QA-A",exam,subject,15,"Неравенства","Логарифмы","Базовый","FOREIGN-SHARED-ID","555",["fixture-fipi"]);
            await AddTask(south.WorkspaceId,foreign,"QA-foreign",exam,subject,15,"Неравенства","Логарифмы","Базовый","FOREIGN-ONLY","666",["fixture-fipi"]);
            await Sql("""INSERT INTO platform."PracticeVariants" (workspace_id,id,provider,source_id,title,exam,subject,bank_id,year,difficulty,minutes,request_digest,created_at,collection_id,collection_title) VALUES(@w,@id,'qa','fixture-variant','QA Curated variant',@exam,@subject,'fixture-real',2026,'Средний',235,@hash,now(),'fixture-collection','QA Collection')""",("w",north.WorkspaceId),("id",curated),("exam",exam),("subject",subject),("hash",new string('a',64)));
            await Sql("""INSERT INTO platform."PracticeVariantTasks" (workspace_id,variant_id,position,task_id,revision) VALUES(@w,@id,1,@b,1),(@w,@id,2,@a,1)""",("w",north.WorkspaceId),("id",curated),("b",b),("a",a));
            await Sql("""INSERT INTO platform."PracticeSkills" (workspace_id,id,provider,source_id,title,exam,subject,category,theory,content_digest) VALUES(@w,@id,'qa','fixture-skill','QA Logarithm skill',@exam,@subject,'Алгебра','[{"type":"text","text":"QA Theory"}]'::jsonb,@hash)""",("w",north.WorkspaceId),("id",skill),("exam",exam),("subject",subject),("hash",new string('b',64)));
            await Sql("""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) VALUES(@w,@id,2,@exam,@subject,15,'Неравенства','Логарифмы'),(@w,@id,2,@exam,@subject,13,'Уравнения','Общий навык')""",("w",north.WorkspaceId),("id",a),("exam",exam),("subject",subject));
            await Sql("""INSERT INTO platform."PracticeAssets"(workspace_id,id,sha256,media_type,size_bytes) VALUES(@w,@hash,@hash,'image/png',@size)""",("w",north.WorkspaceId),("hash",digest),("size",image.Length));
            await Sql("""INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id) VALUES(@w,@id,1,@hash)""",("w",north.WorkspaceId),("id",b),("hash",digest));
            await Sql("""INSERT INTO platform."PracticeSkillAssets"(workspace_id,skill_id,asset_id) VALUES(@w,@id,@hash)""",("w",north.WorkspaceId),("id",skill),("hash",digest));
            await Sql("""INSERT INTO platform."PracticeAssets"(workspace_id,id,sha256,media_type,size_bytes) VALUES(@w,@hash,@hash,'text/plain',@size)""",("w",north.WorkspaceId),("hash",attachmentDigest),("size",attachment.Length));
            await Sql("""INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id) VALUES(@w,@id,1,@hash)""",("w",north.WorkspaceId),("id",a),("hash",attachmentDigest));
            await Sql("""UPDATE platform."PracticeTaskRevisions" SET statement=statement || CAST(@block AS jsonb) WHERE workspace_id=@w AND task_id=@id AND revision=1""",("w",north.WorkspaceId),("id",a),("block",JsonSerializer.Serialize(new[]{new{type="attachment",assetId=attachmentDigest,alt="17.txt"}})));
            await Sql("""INSERT INTO platform."PracticeSkillTasks" (workspace_id,skill_id,position,task_id,revision) VALUES(@w,@id,1,@a,1),(@w,@id,2,@b,1)""",("w",north.WorkspaceId),("id",skill),("a",a),("b",b));
            await tx.CommitAsync(ct);
        }
        const string tbase="/api/v1/teacher/practice", sbase="/api/v1/student/practice";
        using var host=factory.WithWebHostBuilder(builder=>builder.ConfigureServices(services=>services.AddSingleton<IPracticeAssetStore>(fixtureStore)));
        using var teacher=host.CreateClient(); using var foreignTeacher=host.CreateClient(); using var learner=host.CreateClient(); using var learnerOther=host.CreateClient(); using var anonymous=host.CreateClient();
        async Task Teach(HttpClient client,string slug,string email){using var reply=await LoginAsync(client,slug,email,Password);reply.EnsureSuccessStatusCode();var session=Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct));client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);}
        async Task Learn(HttpClient client,string code){using var reply=await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code},ct);reply.EnsureSuccessStatusCode();var session=Assert.IsType<StudentSessionResponse>(await reply.Content.ReadFromJsonAsync<StudentSessionResponse>(ct));client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);}
        await Teach(teacher,slug,"qa-practice-north@example.invalid");await Teach(foreignTeacher,"qa-practice-south","qa-practice-south@example.invalid");await Learn(learner,code1);await Learn(learnerOther,code2);
        async Task<JsonElement> Get(HttpClient client,string path){using var r=await client.GetAsync(path,ct);if(!r.IsSuccessStatusCode)throw new Xunit.Sdk.XunitException($"GET {path} returned {r.StatusCode}: {await r.Content.ReadAsStringAsync(ct)}");return await r.Content.ReadFromJsonAsync<JsonElement>(ct);}
        async Task<HttpStatusCode> Status(HttpClient client,string path){using var r=await client.GetAsync(path,ct);return r.StatusCode;}
        void NoSecrets(JsonElement json){var raw=json.GetRawText();Assert.DoesNotContain(secret,raw,StringComparison.Ordinal);Assert.DoesNotContain("\"accepted\"",raw,StringComparison.OrdinalIgnoreCase);Assert.DoesNotContain("\"solutions\"",raw,StringComparison.OrdinalIgnoreCase);Assert.DoesNotContain("FOREIGN",raw,StringComparison.Ordinal);}
        Guid[] TaskIds(JsonElement page)=>page.GetProperty("items").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).ToArray();
        string query="?exam="+Uri.EscapeDataString(exam)+"&subject="+Uri.EscapeDataString(subject)+"&number=15";
        Assert.Equal(HttpStatusCode.Unauthorized,await Status(anonymous,tbase+"/catalog"));
        Assert.Equal(HttpStatusCode.Unauthorized,await Status(anonymous,tbase+"/bank-availability"+query));
        Assert.Equal(HttpStatusCode.Unauthorized,await Status(anonymous,sbase+"/tasks/"+a+"/solution"));
        Assert.Contains(await Status(learner,tbase+"/catalog"),new[]{HttpStatusCode.Unauthorized,HttpStatusCode.Forbidden});
        Assert.Contains(await Status(teacher,sbase+"/catalog"),new[]{HttpStatusCode.Unauthorized,HttpStatusCode.Forbidden});
        foreach(var (client,path) in new[]{(teacher,tbase),(learner,sbase)}){
            var catalog=await Get(client,path+"/catalog");NoSecrets(catalog);Assert.Equal(8,catalog.GetProperty("tracks").GetArrayLength());Assert.Equal(5,catalog.GetProperty("banks").GetArrayLength());
            Assert.Equal(2,catalog.GetProperty("topics").EnumerateArray().Single(t=>t.GetProperty("number").GetInt32()==15&&t.GetProperty("subtopic").GetString()=="Логарифмы").GetProperty("count").GetInt32());
            Assert.Equal(1,catalog.GetProperty("topics").EnumerateArray().Single(t=>t.GetProperty("number").GetInt32()==13).GetProperty("count").GetInt32());
            var list=await Get(client,path+"/tasks"+query);NoSecrets(list);Assert.Equal(3,list.GetProperty("total").GetInt32());Assert.Equal(3,TaskIds(list).Distinct().Count());Assert.Contains(a,TaskIds(list));Assert.Contains(b,TaskIds(list));Assert.Contains(c,TaskIds(list));
            var real=await Get(client,path+"/tasks"+query+"&bankId=fixture-real");Assert.Equal(2,real.GetProperty("total").GetInt32());Assert.Equal(2,TaskIds(real).Distinct().Count());
            var availability=await Get(client,path+"/bank-availability"+query+"&bankIds=fixture-real&bankIds=fixture-variant-alias");
            NoSecrets(availability);Assert.Equal(3,availability.GetProperty("total").GetInt32());Assert.Equal(2,availability.GetProperty("selectedTotal").GetInt32());
            var bankRows=availability.GetProperty("banks").EnumerateArray().ToArray();Assert.Equal(3,bankRows.Length);
            Assert.Equal(2,bankRows.Single(x=>x.GetProperty("id").GetString()=="fixture-real").GetProperty("count").GetInt32());
            Assert.Equal(1,bankRows.Single(x=>x.GetProperty("id").GetString()=="fixture-variant-alias").GetProperty("count").GetInt32());
            Assert.DoesNotContain(bankRows,x=>x.GetProperty("id").GetString() is "fixture-empty" or "fixture-stale");
            var past=availability.GetProperty("groups").EnumerateArray().Single(x=>x.GetProperty("id").GetString()=="ege-past");
            Assert.Equal(2,past.GetProperty("count").GetInt32());Assert.Equal(2,past.GetProperty("bankIds").GetArrayLength());
            var scoped=await Get(client,path+"/bank-availability"+query+"&subtopic="+Uri.EscapeDataString("Показательные")+"&bankIds=fixture-real");
            Assert.Equal(1,scoped.GetProperty("total").GetInt32());Assert.Equal(0,scoped.GetProperty("selectedTotal").GetInt32());
            Assert.Equal("fixture-fipi",Assert.Single(scoped.GetProperty("banks").EnumerateArray()).GetProperty("id").GetString());
            var alias=await Get(client,path+"/bank-availability"+query.Replace("number=15","number=13"));
            Assert.Equal(1,alias.GetProperty("total").GetInt32());Assert.Equal(3,alias.GetProperty("banks").GetArrayLength());
            var empty=await Get(client,path+"/bank-availability"+query+"&search=nonexistent-qabank");
            Assert.Equal(0,empty.GetProperty("total").GetInt32());Assert.Empty(empty.GetProperty("groups").EnumerateArray());
            Assert.Equal(HttpStatusCode.BadRequest,await Status(client,path+"/bank-availability?exam=EGE"));
            const string both="bankIds=fixture-fipi&bankIds=fixture-real";
            string TrackQuery(string rawExam)=>"?exam="+Uri.EscapeDataString(rawExam)+"&subject="+Uri.EscapeDataString(math);
            var profileQuery=TrackQuery(profileExam);var yashQuery=TrackQuery(yashExam);
            const string together="&includeRelatedProfile=true";
            var profileOnly=await Get(client,path+"/tasks"+profileQuery+"&number=6");
            Assert.Equal(new[]{profilePin,profileOther}.Order().ToArray(),TaskIds(profileOnly).Order().ToArray());
            var yashOnly=await Get(client,path+"/tasks"+yashQuery+"&number=6");
            Assert.Equal(yashSix,Assert.Single(TaskIds(yashOnly)));Assert.Equal(yashExam,Assert.Single(yashOnly.GetProperty("items").EnumerateArray()).GetProperty("exam").GetString());
            var manualUnion=await Get(client,path+"/tasks"+profileQuery+together);NoSecrets(manualUnion);
            Assert.Equal(4,manualUnion.GetProperty("total").GetInt32());
            Assert.Equal(new[]{profilePin,profileOther,yashSix,yashTwenty}.Order().ToArray(),TaskIds(manualUnion).Order().ToArray());
            var selectedSources=await Get(client,path+"/tasks"+profileQuery+together+"&bankIds=fixture-fipi");
            Assert.Equal(new[]{profilePin,yashSix,yashTwenty}.Order().ToArray(),TaskIds(selectedSources).Order().ToArray());
            var manualFacet=await Get(client,path+"/bank-availability"+profileQuery+together+"&bankIds=fixture-fipi");
            Assert.Equal(4,manualFacet.GetProperty("total").GetInt32());Assert.Equal(3,manualFacet.GetProperty("selectedTotal").GetInt32());
            Assert.Equal(3,manualFacet.GetProperty("relatedSource").GetProperty("count").GetInt32());
            Assert.Equal(yashExam,manualFacet.GetProperty("relatedSource").GetProperty("exam").GetString());
            Assert.Equal(1,manualFacet.GetProperty("banks").EnumerateArray().Single(x=>x.GetProperty("id").GetString()=="fixture-real").GetProperty("count").GetInt32());
            var stillPinned=await Get(client,path+"/tasks/"+profilePin+"?revision=1");
            Assert.Equal(1,stillPinned.GetProperty("revision").GetInt32());Assert.Equal(profileExam,stillPinned.GetProperty("exam").GetString());
            var pages=new List<Guid>();for(int pageIndex=0;pageIndex<4;pageIndex++)
                pages.Add(Assert.Single(TaskIds(await Get(client,path+"/tasks"+profileQuery+together+"&limit=1&offset="+pageIndex))));
            Assert.Equal(4,pages.Distinct().Count());
            var beyondUnion=await Get(client,path+"/tasks"+profileQuery+together+"&limit=1&offset=8");
            Assert.Equal(4,beyondUnion.GetProperty("total").GetInt32());Assert.Empty(TaskIds(beyondUnion));
            foreach(var readRoute in new[]{"/tasks","/bank-availability"}){
                Assert.Equal(HttpStatusCode.BadRequest,await Status(client,path+readRoute+profileQuery+together+"&number=6"));
                Assert.Equal(HttpStatusCode.BadRequest,await Status(client,path+readRoute+profileQuery+together+"&topic=QA"));
                Assert.Equal(HttpStatusCode.BadRequest,await Status(client,path+readRoute+TrackQuery(baseExam)+together));
                Assert.Equal(HttpStatusCode.BadRequest,await Status(client,path+readRoute+yashQuery+together));
            }
            var combined=await Get(client,path+"/tasks"+query+"&"+both+"&bankIds=fixture-fipi");
            Assert.Equal(3,combined.GetProperty("total").GetInt32());Assert.Equal(3,TaskIds(combined).Distinct().Count());
            Assert.Equal(new[]{a,b,c}.Order().ToArray(),TaskIds(combined).Order().ToArray());NoSecrets(combined);
            Assert.Equal(3,(await Get(client,path+"/tasks"+query+"&bankId=fixture-real&bankIds=%20fixture-fipi%20")).GetProperty("total").GetInt32());
            Assert.Equal(2,(await Get(client,path+"/tasks"+query+"&bankIds=fixture-real&bankIds=unknown")).GetProperty("total").GetInt32());
            Assert.Equal(0,(await Get(client,path+"/tasks"+query+"&bankIds=unknown")).GetProperty("total").GetInt32());
            var beyond=await Get(client,path+"/tasks"+query+"&"+both+"&offset=100&limit=1");
            Assert.Equal(3,beyond.GetProperty("total").GetInt32());Assert.Empty(TaskIds(beyond));
            var selected=await Get(client,path+"/tasks"+query+"&"+both+"&difficulty="+Uri.EscapeDataString("Средний")+"&search=QA%20Course%20B");
            Assert.Equal(b,Assert.Single(TaskIds(selected)));
            var bankCatalog=await Get(client,path+"/catalog?bankIds=fixture-real");
            Assert.Equal(8,bankCatalog.GetProperty("tracks").GetArrayLength());Assert.Equal(5,bankCatalog.GetProperty("banks").GetArrayLength());
            var logTopic=bankCatalog.GetProperty("topics").EnumerateArray().Single(t=>t.GetProperty("number").GetInt32()==15&&t.GetProperty("subtopic").GetString()=="Логарифмы");
            Assert.Equal(2,logTopic.GetProperty("count").GetInt32());
            Assert.DoesNotContain(bankCatalog.GetProperty("topics").EnumerateArray(),t=>t.GetProperty("subtopic").GetString()=="Показательные");
            var unionCatalog=await Get(client,path+"/catalog?"+both+"&bankIds=fixture-real");
            Assert.Equal(catalog.GetProperty("topics").GetRawText(),unionCatalog.GetProperty("topics").GetRawText());
            Assert.Empty((await Get(client,path+"/catalog?bankIds=unknown")).GetProperty("topics").EnumerateArray());
            Assert.Equal(curated,Assert.Single(TaskIds(await Get(client,path+"/variants?"+both+"&collectionId=fixture-collection"))));
            Assert.Empty(TaskIds(await Get(client,path+"/variants?bankIds=fixture-fipi&collectionId=fixture-collection")));
            foreach(var bad in new[]{"bankIds=","bankIds=%20","bankIds=fixture-real&bankIds=%0A","bankIds="+new string('x',121),string.Join("&",Enumerable.Repeat("bankIds=fixture-real",51))})
            {
                Assert.Equal(HttpStatusCode.BadRequest,await Status(client,path+"/tasks?"+bad));
                Assert.Equal(HttpStatusCode.BadRequest,await Status(client,path+"/catalog?"+bad));
                Assert.Equal(HttpStatusCode.BadRequest,await Status(client,path+"/variants?"+bad));
            }
            var filtered=await Get(client,path+"/tasks"+query+"&bankId=fixture-real&subtopic="+Uri.EscapeDataString("Логарифмы")+"&difficulty="+Uri.EscapeDataString("Средний"));Assert.Equal(b,Assert.Single(TaskIds(filtered)));
            var p1=await Get(client,path+"/tasks"+query+"&limit=1&offset=0");var p2=await Get(client,path+"/tasks"+query+"&limit=1&offset=1");Assert.NotEqual(Assert.Single(TaskIds(p1)),Assert.Single(TaskIds(p2)));Assert.Equal(3,p1.GetProperty("total").GetInt32());
            var classification=await Get(client,path+"/tasks?exam="+Uri.EscapeDataString(exam)+"&subject="+Uri.EscapeDataString(subject)+"&number=13");Assert.Equal(a,Assert.Single(TaskIds(classification)));
            using(var bytes=await client.GetAsync(path+"/tasks/"+b+"/assets/"+digest+"?revision=1",ct)){bytes.EnsureSuccessStatusCode();Assert.Equal("image/png",bytes.Content.Headers.ContentType?.MediaType);Assert.Equal(image,await bytes.Content.ReadAsByteArrayAsync(ct));}
            Assert.Equal(HttpStatusCode.NotFound,await Status(client,path+"/tasks/"+a+"/assets/"+digest));
            using(var response=await client.GetAsync(path+"/tasks/"+a+"/assets/"+attachmentDigest+"?revision=1",ct))
            {
                response.EnsureSuccessStatusCode();Assert.Equal("text/plain",response.Content.Headers.ContentType?.MediaType);
                Assert.Equal("attachment",response.Content.Headers.ContentDisposition?.DispositionType);
                Assert.Contains("practice-data.txt",response.Content.Headers.ContentDisposition?.ToString()??"");
                Assert.Equal("nosniff",response.Headers.GetValues("X-Content-Type-Options").Single());
                Assert.Equal(attachment,await response.Content.ReadAsByteArrayAsync(ct));
            }
            Assert.Equal(HttpStatusCode.NotFound,await Status(client,path+"/tasks/"+a+"/assets/"+attachmentDigest));
            Assert.Equal(HttpStatusCode.NotFound,await Status(client,path+"/tasks/"+a+"/assets/"+attachmentDigest+"?revision=2"));
            Assert.Equal(HttpStatusCode.NotFound,await Status(client,path+"/tasks/"+b+"/assets/"+attachmentDigest));
            using(var bytes=await client.GetAsync(path+"/skills/"+skill+"/assets/"+digest,ct)){bytes.EnsureSuccessStatusCode();Assert.Equal(image,await bytes.Content.ReadAsByteArrayAsync(ct));}
            var details=await Get(client,path+"/tasks/"+a);NoSecrets(details);Assert.Equal(2,details.GetProperty("revision").GetInt32());Assert.Equal(1,(await Get(client,path+"/tasks/"+a+"?revision=1")).GetProperty("revision").GetInt32());
            var oldSolution=await Get(client,path+"/tasks/"+a+"/solution?revision=1");Assert.Contains(secret,oldSolution.GetRawText(),StringComparison.Ordinal);Assert.DoesNotContain(secret,(await Get(client,path+"/tasks/"+a+"/solution?revision=2")).GetRawText(),StringComparison.Ordinal);
            Assert.Equal(HttpStatusCode.NotFound,await Status(client,path+"/tasks/"+foreign));
            Assert.Equal("fixture-collection",catalog.GetProperty("variantCollections").EnumerateArray().Single().GetProperty("collectionId").GetString());Assert.Equal(1,(await Get(client,path+"/variants?collectionId=fixture-collection")).GetProperty("total").GetInt32());Assert.Equal(0,(await Get(client,path+"/variants?collectionId=other-collection")).GetProperty("total").GetInt32());var variant=await Get(client,path+"/variants/"+curated);NoSecrets(variant);var pins=variant.GetProperty("tasks").EnumerateArray().ToArray();Assert.Equal(2,pins.Length);Assert.Equal(b,pins[0].GetProperty("id").GetGuid());Assert.Equal(a,pins[1].GetProperty("id").GetGuid());Assert.Equal(1,pins[1].GetProperty("revision").GetInt32());
            var skills=await Get(client,path+"/skills/"+skill);NoSecrets(skills);Assert.Equal(2,skills.GetProperty("tasks").GetArrayLength());Assert.Contains("QA Theory",skills.GetRawText());
        }
        var beforeReads=fixtureStore.Reads;
        Assert.Equal(HttpStatusCode.Unauthorized,await Status(anonymous,tbase+"/tasks/"+a+"/assets/"+attachmentDigest+"?revision=1"));
        Assert.Contains(await Status(learner,tbase+"/tasks/"+a+"/assets/"+attachmentDigest+"?revision=1"),new[]{HttpStatusCode.Unauthorized,HttpStatusCode.Forbidden});
        Assert.Equal(HttpStatusCode.NotFound,await Status(foreignTeacher,tbase+"/tasks/"+a+"/assets/"+attachmentDigest+"?revision=1"));
        Assert.Equal(HttpStatusCode.NotFound,await Status(foreignTeacher,tbase+"/tasks/"+b+"/assets/"+digest));Assert.Equal(beforeReads,fixtureStore.Reads);
        fixtureStore.Corrupt=true;Assert.Equal(HttpStatusCode.ServiceUnavailable,await Status(learner,sbase+"/tasks/"+b+"/assets/"+digest));fixtureStore.Corrupt=false;
        Assert.Equal(HttpStatusCode.NotFound,await Status(foreignTeacher,tbase+"/variants/"+curated));Assert.Equal(HttpStatusCode.NotFound,await Status(foreignTeacher,tbase+"/skills/"+skill));Assert.Contains("FOREIGN-SHARED-ID",(await Get(foreignTeacher,tbase+"/tasks/"+a)).GetRawText());
        foreach(var (id,revision,answer,expected) in new[]{(a,1,secret,(bool?)true),(a,2,secret,(bool?)false),(d,1,"free text",(bool?)null)}){
            using var response=await learner.PostAsJsonAsync(sbase+"/tasks/"+id+"/check",new{revision,answer},ct);response.EnsureSuccessStatusCode();var result=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
            var correct=result.GetProperty("correct");if(expected.HasValue)Assert.Equal(expected.Value,correct.GetBoolean());else Assert.Equal(JsonValueKind.Null,correct.ValueKind);
            Assert.DoesNotContain(secret,result.GetRawText(),StringComparison.Ordinal);
        }
        // Exact ЕГЭ Russian answers ignore letter case only (NFC, no ё/е folding,
        // no internal-space removal). Other subjects and choice answers remain sensitive.
        foreach(var (client,path) in new[]{(teacher,tbase),(learner,sbase)}){
            foreach(var (id,answer,correct) in new[]{
                (ruExact,"ёлка йод",true),(ruExact,"  ёлка йод  ",true),(ruExact,"е\u0308лка и\u0306од",true),
                (ruExact,"елка йод",false),(ruExact,"ёлкайод",false),(ruExact,"ёлка  йод",false),
                (ruExact,"ёлки йод",false),(ruExact,"ёлка йод.",false),
                (firstTopic,"AbC",true),(firstTopic,"abc",false),(ruChoice,"A",true),(ruChoice,"a",false),
                (ruBoundary,new string('я',1000),true),
                // Decimal punctuation alone is equivalent for exact scalar answers.
                (basePin,"−0,5",true),(basePin," -0.5 ",true),(basePin,"-0,50",false),
                (basePin,"-0,5,0",false),(basePin,"-0.5.0",false),(basePin,"-0, 5",false),
                (basePin,"-0.5,0",false),(basePin,"-5e-1",false),(basePin,"-1/2",false),
                (profileOther,"0,5",true),(profileOther,"0.5",true),(profileOther,"0,50",false),
                (profileOther,"+0,5",false),(profileOther,"0,5 м",false),(profileOther,".5",false)}){
                using var checkedReply=await client.PostAsJsonAsync(path+"/tasks/"+id+"/check",new{revision=1,answer},ct);
                checkedReply.EnsureSuccessStatusCode();var checkedJson=await checkedReply.Content.ReadFromJsonAsync<JsonElement>(ct);
                Assert.Equal(correct,checkedJson.GetProperty("correct").GetBoolean());
            }
            // The default JSON serializer may escape all Cyrillic code units. The new
            // check-only body limit admits this real 8000-character multiline essay.
            var essay=new string('я',7998)+"\n\t";
            using(var response=await client.PostAsJsonAsync(path+"/tasks/"+ruEssay+"/check",new{revision=1,answer=essay},ct)){
                response.EnsureSuccessStatusCode();var result=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
                Assert.Equal("manual",result.GetProperty("kind").GetString());Assert.Equal(JsonValueKind.Null,result.GetProperty("correct").ValueKind);
            }
            foreach(var (id,answer) in new[]{(ruEssay,essay+"я"),(ruEssay,"а\0б"),(ruBoundary,new string('я',1001)),(ruExact,"ёлка\nйод")}){
                using var response=await client.PostAsJsonAsync(path+"/tasks/"+id+"/check",new{revision=1,answer},ct);
                Assert.Equal(HttpStatusCode.BadRequest,response.StatusCode);
            }
        }
        var request=new{id=v,title="QA My practice",exam,subject,selections=new[]{new{number=15,topic="Неравенства",subtopic="Логарифмы",count=2}},bankId="fixture-real",minutes=45};
        using(var response=await learner.PostAsJsonAsync(sbase+"/variants",request,ct)) {response.EnsureSuccessStatusCode();var result=await response.Content.ReadFromJsonAsync<JsonElement>(ct);NoSecrets(result);Assert.Equal(v,result.GetProperty("id").GetGuid());Assert.Equal(2,result.GetProperty("tasks").GetArrayLength());Assert.Equal(2,result.GetProperty("tasks").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).Distinct().Count());}
        using(var response=await learner.PostAsJsonAsync(sbase+"/variants",request,ct))response.EnsureSuccessStatusCode();
        using(var response=await learner.PostAsJsonAsync(sbase+"/variants",new{id=v,title="QA Changed title",exam,subject,selections=request.selections,bankId=request.bankId,minutes=45},ct))Assert.Equal(HttpStatusCode.Conflict,response.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,await Status(learnerOther,sbase+"/variants/"+v));Assert.Equal(HttpStatusCode.NotFound,await Status(teacher,tbase+"/variants/"+v));
        var mine=await Get(learner,sbase+"/variants");Assert.Contains(v.ToString(),mine.GetRawText(),StringComparison.OrdinalIgnoreCase);Assert.DoesNotContain(v.ToString(),(await Get(learnerOther,sbase+"/variants")).GetRawText(),StringComparison.OrdinalIgnoreCase);
        using(var response=await learner.PostAsJsonAsync(sbase+"/variants",new{id=Guid.NewGuid(),title="QA Impossible",exam,subject,selections=new[]{new{number=15,topic="Неравенства",subtopic="Логарифмы",count=300}},bankId="fixture-real"},ct))Assert.Contains(response.StatusCode,new[]{HttpStatusCode.BadRequest,HttpStatusCode.Conflict,HttpStatusCode.UnprocessableEntity});
        // Combined banks supply three distinct tasks from a union; duplicate
        // memberships and filter order cannot duplicate pins or break retry.
        foreach(var (client,path) in new[]{(teacher,tbase),(learner,sbase)})
        {
            var combinedId=Guid.NewGuid();
            var selections=new[]{new{number=15,count=3}};
            var combined=new{id=combinedId,title="QA combined variant",exam,subject,selections,bankIds=new[]{"fixture-real","fixture-fipi","fixture-real"}};
            Guid[] combinedPins;
            using(var reply=await client.PostAsJsonAsync(path+"/variants",combined,ct))
            {
                Assert.Equal(HttpStatusCode.Created,reply.StatusCode);
                var value=await reply.Content.ReadFromJsonAsync<JsonElement>(ct);NoSecrets(value);
                Assert.Equal(JsonValueKind.Null,value.GetProperty("bankId").ValueKind);
                combinedPins=value.GetProperty("tasks").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).ToArray();
                Assert.Equal(new[]{a,b,c}.Order().ToArray(),combinedPins.Order().ToArray());
            }
            using(var reply=await client.PostAsJsonAsync(path+"/variants",new{id=combinedId,title=combined.title,exam,subject,selections,bankIds=new[]{" fixture-fipi ","fixture-real"}},ct))
            {
                Assert.Equal(HttpStatusCode.OK,reply.StatusCode);
                var value=await reply.Content.ReadFromJsonAsync<JsonElement>(ct);
                Assert.Equal(combinedPins,value.GetProperty("tasks").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).ToArray());
            }
            var detail=await Get(client,path+"/variants/"+combinedId);
            Assert.Equal(combinedPins,detail.GetProperty("tasks").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).ToArray());
            Assert.Equal(combinedId,Assert.Single(TaskIds(await Get(client,path+"/variants?bankIds=fixture-fipi&bankIds=fixture-real&search=QA%20combined%20variant"))));
            Assert.Empty(TaskIds(await Get(client,path+"/variants?bankIds=unknown&search=QA%20combined%20variant")));
            var emptyVariantPage=await Get(client,path+"/variants?bankIds=fixture-fipi&bankIds=fixture-real&search=QA%20combined%20variant&offset=2");
            Assert.Equal(1,emptyVariantPage.GetProperty("total").GetInt32());Assert.Empty(TaskIds(emptyVariantPage));
            foreach(var invalid in new string?[][]{[null],[""],["bad\nvalue"],Enumerable.Repeat<string?>("fixture-real",51).ToArray()})
            {
                using var bad=await client.PostAsJsonAsync(path+"/variants",new{id=Guid.NewGuid(),title="QA bad banks",exam,subject,selections,bankIds=invalid},ct);
                Assert.Equal(HttpStatusCode.BadRequest,bad.StatusCode);
            }
            using(var impossible=await client.PostAsJsonAsync(path+"/variants",new{id=Guid.NewGuid(),title="QA no bank",exam,subject,selections,bankIds=new[]{"unknown"}},ct))
                Assert.Equal(HttpStatusCode.Conflict,impossible.StatusCode);
        }
        Assert.Empty(TaskIds(await Get(learnerOther,sbase+"/variants?bankIds=fixture-fipi&bankIds=fixture-real&search=QA%20combined%20variant")));
        Assert.Equal(2,(await Get(foreignTeacher,tbase+"/tasks"+query+"&bankIds=fixture-fipi&bankIds=fixture-real")).GetProperty("total").GetInt32());
        // Overlapping broad and specific selections must find a feasible matching rather than depend on random order.
        var overlapId=Guid.NewGuid();var overlap=new{id=overlapId,title="QA Overlap",exam,subject,selections=new[]{new{number=15,topic="Неравенства",subtopic=(string?)null,count=1},new{number=13,topic="Уравнения",subtopic=(string?)"Общий навык",count=1}},bankId="fixture-real"};
        using(var response=await learner.PostAsJsonAsync(sbase+"/variants",overlap,ct)){response.EnsureSuccessStatusCode();var detail=await response.Content.ReadFromJsonAsync<JsonElement>(ct);var pins=detail.GetProperty("tasks").EnumerateArray().ToArray();Assert.Equal(b,pins[0].GetProperty("id").GetGuid());Assert.Equal(a,pins[1].GetProperty("id").GetGuid());}
        // Number-only presets must consider all topics, and the bank/difficulty filters must
        // reject an unavailable number atomically (rather than saving a shorter variant).
        foreach(var (client,path) in new[]{(teacher,tbase),(learner,sbase)}){
            var broadId=Guid.NewGuid();
            using(var response=await client.PostAsJsonAsync(path+"/variants",new{id=broadId,title="QA number-only",exam,subject,selections=new[]{new{number=16,count=1}},bankId="fixture-real",difficulty="Базовый"},ct)){
                response.EnsureSuccessStatusCode();var detail=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
                Assert.Equal(secondTopic,Assert.Single(detail.GetProperty("tasks").EnumerateArray()).GetProperty("id").GetGuid());
            }
            var missingId=Guid.NewGuid();
            using(var response=await client.PostAsJsonAsync(path+"/variants",new{id=missingId,title="QA incomplete",exam,subject,selections=new[]{new{number=16,count=1},new{number=17,count=1}},bankId="fixture-real"},ct)){
                Assert.Equal(HttpStatusCode.Conflict,response.StatusCode);var reason=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
                Assert.Equal("insufficient_tasks",reason.GetProperty("code").GetString());Assert.Equal(17,reason.GetProperty("number").GetInt32());Assert.Equal(0,reason.GetProperty("available").GetInt32());
            }
            Assert.Equal(HttpStatusCode.NotFound,await Status(client,path+"/variants/"+missingId));
        }
        // The OGE number-only practical preset must never mix contexts, even
        // when individual numbers exist across disjoint banks or a malformed group.
        var practical=Enumerable.Range(1,5).Select(number=>new{number,count=1}).ToArray();
        foreach(var (client,path) in new[]{(teacher,tbase),(learner,sbase)}){
            Guid[] Pins(JsonElement result)=>result.GetProperty("tasks").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).ToArray();
            var coherentId=Guid.NewGuid();
            var input=new{id=coherentId,title="QA ОГЭ practical",exam="ОГЭ",subject="Математика",selections=practical};
            Guid[] pins;
            using(var response=await client.PostAsJsonAsync(path+"/variants",input,ct)){
                response.EnsureSuccessStatusCode();pins=Pins(await response.Content.ReadFromJsonAsync<JsonElement>(ct));
                Assert.True(pins.SequenceEqual(ogeA)||pins.SequenceEqual(ogeB)||pins.SequenceEqual(ogeCombined));
            }
            using(var response=await client.PostAsJsonAsync(path+"/variants",input,ct)){
                response.EnsureSuccessStatusCode();Assert.Equal(pins,Pins(await response.Content.ReadFromJsonAsync<JsonElement>(ct)));
            }
            using(var response=await client.PostAsJsonAsync(path+"/variants",new{id=Guid.NewGuid(),title="QA ОГЭ bank and difficulty",exam="ОГЭ",subject="Математика",selections=practical,bankId="fixture-fipi",difficulty="Базовый"},ct)){
                response.EnsureSuccessStatusCode();Assert.Equal(ogeA,Pins(await response.Content.ReadFromJsonAsync<JsonElement>(ct)));
            }
            var unavailableId=Guid.NewGuid();
            using(var response=await client.PostAsJsonAsync(path+"/variants",new{id=unavailableId,title="QA ОГЭ mixed bank",exam="ОГЭ",subject="Математика",selections=practical,bankId="fixture-real"},ct)){
                Assert.Equal(HttpStatusCode.Conflict,response.StatusCode);
                Assert.Equal("insufficient_stimulus_group",(await response.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("code").GetString());
            }
            Assert.Equal(HttpStatusCode.NotFound,await Status(client,path+"/variants/"+unavailableId));
            using(var response=await client.PostAsJsonAsync(path+"/variants",new{id=Guid.NewGuid(),title="QA isolated practical task",exam="ОГЭ",subject="Математика",selections=new[]{new{number=1,count=1}},bankId="fixture-real",difficulty="Базовый"},ct)){
                response.EnsureSuccessStatusCode();Assert.Equal(ogeA[0],Assert.Single(Pins(await response.Content.ReadFromJsonAsync<JsonElement>(ct))));
            }
        }
        // All five pins of one exact provider/stimulus are required; banks
        // may be complementary, but no unrelated family can fill missing members.
        const string family="/tasks?provider=qa&stimulusId=qa-oge-combined";
        Assert.Equal(HttpStatusCode.Conflict,await Status(teacher,tbase+family+"&bankId=fixture-fipi"));
        Assert.Equal(HttpStatusCode.Conflict,await Status(teacher,tbase+family+"&bankIds=fixture-real"));
        Assert.Equal(HttpStatusCode.Forbidden,await Status(learner,sbase+family+"&bankIds=fixture-real&bankIds=fixture-fipi"));
        Assert.Equal(ogeCombined,TaskIds(await Get(teacher,tbase+family+"&bankIds=fixture-real&bankIds=fixture-fipi")));
        Assert.Equal(HttpStatusCode.Conflict,await Status(foreignTeacher,tbase+family+"&bankIds=fixture-real&bankIds=fixture-fipi"));
        foreach(var (client,path) in new[]{(teacher,tbase),(learner,sbase)})
        {
            using var reply=await client.PostAsJsonAsync(path+"/variants",new{id=Guid.NewGuid(),title="QA union OGE",exam="ОГЭ",subject="Математика",selections=practical,difficulty="QA Combined",bankIds=new[]{"fixture-real","fixture-fipi"}},ct);
            Assert.Equal(HttpStatusCode.Created,reply.StatusCode);
            var value=await reply.Content.ReadFromJsonAsync<JsonElement>(ct);
            Assert.Equal(ogeCombined,value.GetProperty("tasks").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).ToArray());
            using var unavailable=await client.PostAsJsonAsync(path+"/variants",new{id=Guid.NewGuid(),title="QA partial bank OGE",exam="ОГЭ",subject="Математика",selections=practical,difficulty="QA Combined",bankIds=new[]{"fixture-real"}},ct);
            Assert.Equal(HttpStatusCode.Conflict,unavailable.StatusCode);
        }
        // A registered stimulus works for both full and partial selections. A single
        // number remains ordinary practice, but 2+ distinct numbers never mix families.
        foreach(var (client,path) in new[]{(teacher,tbase),(learner,sbase)})
        {
            Guid[] Pins(JsonElement result)=>result.GetProperty("tasks").EnumerateArray().Select(x=>x.GetProperty("id").GetGuid()).ToArray();
            async Task<JsonElement> Create(object input){using var response=await client.PostAsJsonAsync(path+"/variants",input,ct);
                if(!response.IsSuccessStatusCode)throw new Xunit.Sdk.XunitException($"POST failed {response.StatusCode}: {await response.Content.ReadAsStringAsync(ct)}");
                return await response.Content.ReadFromJsonAsync<JsonElement>(ct);}
            async Task Conflict(object input,Guid id,string reason,int[] numbers)
            {
                using var response=await client.PostAsJsonAsync(path+"/variants",input,ct);
                Assert.Equal(HttpStatusCode.Conflict,response.StatusCode);
                var result=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
                Assert.Equal("insufficient_stimulus_group",result.GetProperty("code").GetString());
                Assert.Equal(reason,result.GetProperty("reason").GetString());
                Assert.Equal(numbers,result.GetProperty("numbers").EnumerateArray().Select(x=>x.GetInt32()).ToArray());
                Assert.Equal(HttpStatusCode.NotFound,await Status(client,path+"/variants/"+id));
            }
            var fullId=Guid.NewGuid();
            var full=new{id=fullId,title="QA coherent INFO full",exam="ЕГЭ",subject="Информатика",selections=new[]{new{number=19,count=1},new{number=20,count=1},new{number=21,count=1}},bankId="fixture-fipi",difficulty="Базовый"};
            var detail=await Create(full);
            Assert.Equal(infoA,Pins(detail));
            Assert.Equal(2,detail.GetProperty("tasks")[0].GetProperty("revision").GetInt32());
            Assert.Equal(infoA,Pins(await Create(full)));
            Assert.Equal(infoA,Pins(await Get(client,path+"/variants/"+fullId)));
            var partial=await Create(new{id=Guid.NewGuid(),title="QA partial INFO",exam="ЕГЭ",subject="Информатика",
                selections=new[]{new{number=21,count=1},new{number=19,count=1}},bankId="fixture-real",difficulty="Средний"});
            Assert.Equal(new[]{infoB[2],infoB[0]},Pins(partial));
            var mixed=await Create(new{id=Guid.NewGuid(),title="QA INFO mixed",exam="ЕГЭ",subject="Информатика",
                selections=new[]{new{number=22,count=1},new{number=20,count=1},new{number=19,count=1}},bankId="fixture-fipi"});
            Assert.Equal(new[]{infoOrdinary,infoA[1],infoA[0]},Pins(mixed));
            var filtered=await Create(new{id=Guid.NewGuid(),title="QA INFO group aliases",exam="ЕГЭ",subject="Информатика",
                selections=new[]{new{number=19,count=1,topic="QA alias group",subtopic="QA shared"},new{number=20,count=1,topic="QA игра A",subtopic="QA общий сюжет"}}});
            Assert.Equal(new[]{infoA[0],infoA[1]},Pins(filtered));
            var conflictId=Guid.NewGuid();
            await Conflict(new{id=conflictId,title="QA INFO incompatible bank",exam="ЕГЭ",subject="Информатика",selections=full.selections,bankId="fixture-real",difficulty="Базовый"},conflictId,"no_compatible_family",[19,20,21]);
            conflictId=Guid.NewGuid();
            await Conflict(new{id=conflictId,title="QA INFO partial incomplete",exam="ЕГЭ",subject="Информатика",
                selections=new[]{new{number=19,count=1},new{number=20,count=1}},bankId="fixture-real",difficulty="Базовый"},conflictId,"no_compatible_family",[19,20,21]);
            conflictId=Guid.NewGuid();
            await Conflict(new{id=conflictId,title="QA INFO incompatible topic",exam="ЕГЭ",subject="Информатика",
                selections=new[]{new{number=19,count=1,topic="QA игра A"},new{number=20,count=1,topic="QA игра B"}}},conflictId,"no_compatible_family",[19,20,21]);
            conflictId=Guid.NewGuid();
            await Conflict(new{id=conflictId,title="QA INFO duplicate",exam="ЕГЭ",subject="Информатика",
                selections=new[]{new{number=19,count=1},new{number=19,count=1},new{number=20,count=1}}},conflictId,"ambiguous_selections",[19,20,21]);
            conflictId=Guid.NewGuid();
            await Conflict(new{id=conflictId,title="QA INFO count ambiguous",exam="ЕГЭ",subject="Информатика",
                selections=new[]{new{number=19,count=2},new{number=20,count=1}}},conflictId,"ambiguous_selections",[19,20,21]);
            var alone=await Create(new{id=Guid.NewGuid(),title="QA INFO isolated number",exam="ЕГЭ",subject="Информатика",
                selections=new[]{new{number=19,count=2}},bankId="fixture-real",difficulty="Базовый"});
            Assert.Equal(2,Pins(alone).Distinct().Count());Assert.All(Pins(alone),id=>Assert.Contains(id,infoIncomplete.Concat(infoMalformed).Concat(infoMixedProviders)));
            var overlapping=await Create(new{id=Guid.NewGuid(),title="QA INFO overlapping alias",exam="ЕГЭ",subject="Информатика",
                selections=new[]{new{number=18,count=1,topic=(string?)"QA alias",subtopic=(string?)"QA overlapping"},new{number=19,count=1,topic=(string?)null,subtopic=(string?)null},new{number=20,count=1,topic=(string?)null,subtopic=(string?)null}}});
            Assert.Equal(new[]{infoA[0],infoB[0],infoB[1]},Pins(overlapping));
            var ogePartial=await Create(new{id=Guid.NewGuid(),title="QA OGE coherent partial",exam="ОГЭ",subject="Математика",
                selections=new[]{new{number=4,count=1},new{number=2,count=1}},bankId="fixture-fipi",difficulty="Базовый"});
            Assert.Equal(new[]{ogeA[3],ogeA[1]},Pins(ogePartial));
        }
        await using(var scope=factory.Services.CreateAsyncScope()) {var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();Assert.Equal(0,await db.TestAttempts.CountAsync(ct));Assert.Equal(0,await db.NativeHomeworkAssignments.CountAsync(ct));Assert.Equal(0,await db.HomeworkAssignments.CountAsync(ct));Assert.Equal(0,await db.HomeworkSubmissions.CountAsync(ct));Assert.Equal(0,await db.HistoricalTestResults.CountAsync(ct));Assert.Equal(0,await db.HistoricalMockResults.CountAsync(ct));Assert.Equal(0,await db.HistoricalMockTaskResults.CountAsync(ct));}
    }
    private sealed class PracticeQaAssetFixture(Guid workspace,Dictionary<string,byte[]> assets):IPracticeAssetStore
    {
        public int Reads {get;private set;}
        public bool Corrupt {get;set;}
        public bool WritesTo(Guid workspaceId)=>false;
        public Task<PracticeAssetWrite> PutVerifiedAsync(PracticeAssetRef reference,byte[] bytes,CancellationToken ct)=>throw new Xunit.Sdk.XunitException("Read-only QA asset fixture should not be written");
        public Task<byte[]?> ReadVerifiedAsync(PracticeAssetRef reference,CancellationToken ct){Reads++;Assert.Equal(workspace,reference.WorkspaceId);Assert.True(assets.ContainsKey(reference.Id));Assert.Equal($"primary/v1/{workspace:N}/practice/{reference.Id}",reference.ObjectKey);var data=assets[reference.Id];return Task.FromResult<byte[]?>(Corrupt?new byte[data.Length]:data);}
    }
}
