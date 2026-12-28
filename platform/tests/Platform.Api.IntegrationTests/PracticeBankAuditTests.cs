using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Hosting.Internal;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeBankAuditTests
{
    [Fact]
    public void CommandAndPrimaryBindingFailClosedAndNoCredentialReferences()
    {
        var workspace=Guid.NewGuid();var command=PracticeBankAudit.Command;
        Assert.Equal((workspace,""),PracticeBankAudit.ParseArgs([command,workspace.ToString("D")]));
        Assert.Equal((workspace,"ОГЭ"),PracticeBankAudit.ParseArgs([command,workspace.ToString("D"),"ОГЭ"]));
        foreach(var args in new[]{Array.Empty<string>(),new[]{command},new[]{command,"not-a-uuid"},new[]{command,Guid.Empty.ToString("D")},new[]{command,workspace.ToString("D"),"МЦКО"},new[]{command,workspace.ToString("D"),""},new[]{command,workspace.ToString("D"),"ОГЭ","extra"},new[]{workspace.ToString("D"),command}})
            Assert.Throws<PracticeBankAuditRejected>(()=>PracticeBankAudit.ParseArgs(args));
        var cfg=new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{
            ["BoardPrototype:HostedOrigin"]="https://arthur200014-testing-hosting-8c4e.twc1.net",["Sa09MaterialProducer:WorkspaceId"]=workspace.ToString("D")}).Build();
        var env=new HostingEnvironment{EnvironmentName=Environments.Production};
        Assert.True(PracticeBankAudit.PrimaryBinding(env,cfg,workspace));
        Assert.False(PracticeBankAudit.PrimaryBinding(env,cfg,Guid.NewGuid()));
        cfg["StagingPilotGate:Origin"]="https://example.invalid";Assert.False(PracticeBankAudit.PrimaryBinding(env,cfg,workspace));
        cfg["StagingPilotGate:Origin"]=null;env.EnvironmentName=Environments.Development;Assert.False(PracticeBankAudit.PrimaryBinding(env,cfg,workspace));
        using var safe=JsonDocument.Parse("""{"banks":[{"sourceRef":"https://example.invalid/tasks/fixture?bank=fipi"}]}""");PracticeBankAudit.CheckReferences(safe.RootElement);
        foreach(var url in new[]{"https://example.invalid/tasks/fixture?token=redacted","https://user:pass@example.invalid/tasks/fixture","https://example.invalid/tasks/fixture?%74oken=redacted","https://example.invalid/tasks/fixture?X-Amz-Signature=redacted"})
        {
            using var unsafeJson=JsonDocument.Parse(JsonSerializer.Serialize(new{banks=new[]{new{sourceRef=url}}}));
            Assert.Throws<PracticeBankAuditRejected>(()=>PracticeBankAudit.CheckReferences(unsafeJson.RootElement));
        }
    }
}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaBankAuditReadOnlyExactHistoryAndLinkedFamilies()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Explicit disposable database required.");
        var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        if(cs.Host!="127.0.0.1"||cs.Port!=15432||cs.Database!="platform_tests"||cs.Username!="platform_tests")throw new InvalidOperationException("Explicit disposable practice database required.");
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(120));var ct=timeout.Token;
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-bank-audit-north","qa-bank-audit-north@example.invalid","owner");
        var south=await SeedAsync(factory,"qa-bank-audit-south","qa-bank-audit-south@example.invalid","owner");
        await using var db=new NpgsqlConnection(cs.ConnectionString);await db.OpenAsync(ct);
        await using(var tx=await db.BeginTransactionAsync(ct))
        {
            await using var seed=new NpgsqlCommand("""
                CREATE TEMP TABLE qa_bank_fixture(w uuid,id uuid,source text,exam text,subject text,number int,stimulus text,position int,rev int) ON COMMIT DROP;
                INSERT INTO qa_bank_fixture VALUES
                  (@north,gen_random_uuid(),'lost','ОГЭ','Математика',6,NULL,NULL,2),
                  (@north,gen_random_uuid(),'unknown','ОГЭ','Математика',7,NULL,NULL,1),
                  (@north,gen_random_uuid(),'changed','ОГЭ','Математика',8,NULL,NULL,2),
                  (@north,gen_random_uuid(),'known','ОГЭ','Математика',9,NULL,NULL,1),
                  (@north,gen_random_uuid(),'ungroupable','ОГЭ','Математика',2,NULL,NULL,1),
                  (@north,gen_random_uuid(),'mcko','МЦКО','Математика',6,NULL,NULL,1),
                  (@north,gen_random_uuid(),'other-subject','ОГЭ','Физика',6,NULL,NULL,1),
                  (@north,gen_random_uuid(),'alias','ЕГЭ (профильный уровень, сборник Ященко 2027)','Математика',6,NULL,NULL,1),
                  (@south,gen_random_uuid(),'foreign','ОГЭ','Математика',1,'complete',1,1);
                INSERT INTO qa_bank_fixture SELECT @north,gen_random_uuid(),'complete-'||n,'ОГЭ','Математика',n,'complete',n,2 FROM generate_series(1,5)n;
                INSERT INTO qa_bank_fixture SELECT @north,gen_random_uuid(),'broken-'||n,'ОГЭ','Математика',n,'broken',n,1 FROM generate_series(1,4)n;
                INSERT INTO qa_bank_fixture SELECT @north,gen_random_uuid(),'overfull-'||n,'ОГЭ','Математика',n,'overfull',n,1 FROM generate_series(1,6)n;
                INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title)
                  SELECT w,bank_id,title FROM (SELECT DISTINCT w FROM qa_bank_fixture) s CROSS JOIN (VALUES('bank-not-verified','Банк не установлен (PDF)'),('fipi','ФИПИ')) b(bank_id,title);
                INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) SELECT w,id,'synthetic',source,rev FROM qa_bank_fixture;
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest,stimulus_id,stimulus_position)
                  SELECT w,id,n,'https://example.invalid/tasks/fixture',exam,subject,number,'topic','subtopic',
                    jsonb_build_array(jsonb_build_object('type','text','text',CASE WHEN source='changed' AND n=2 THEN 'PRIVATE_CHANGED_STATEMENT' ELSE 'PRIVATE_STATEMENT' END)),
                    'exact',repeat('a',64),stimulus,position FROM qa_bank_fixture CROSS JOIN LATERAL generate_series(1,rev)n;
                INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic)
                  SELECT w,id,1,'ЕГЭ (профильный уровень)','Математика',6,'topic','subtopic' FROM qa_bank_fixture WHERE source='alias';
                INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
                  SELECT w,id,n,'{"kind":"exact","accepted":["PRIVATE_ANSWER"]}'::jsonb,'[{"blocks":[{"type":"text","text":"PRIVATE_SOLUTION"}]}]'::jsonb FROM qa_bank_fixture CROSS JOIN LATERAL generate_series(1,rev)n;
                INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year)
                  SELECT w,id,n,CASE WHEN ((source='lost' OR source='changed') AND n=1) OR source='known' OR (stimulus='complete' AND number<5 AND w=@north) THEN 'fipi' ELSE 'bank-not-verified' END,'https://example.invalid/tasks/fixture?bank=fipi',NULL FROM qa_bank_fixture CROSS JOIN LATERAL generate_series(1,rev)n;
                INSERT INTO platform."PracticeVariants"(workspace_id,id,provider,source_id,title,exam,subject,bank_id,request_digest,created_at)
                  VALUES(@north,@variant,'synthetic','variant1','fixture','ОГЭ','Математика','fipi',repeat('a',64),now());
                INSERT INTO platform."PracticeVariantTasks"(workspace_id,variant_id,position,task_id,revision)
                  SELECT w,@variant,CASE WHEN source='lost' THEN 1 ELSE 2 END,id,CASE WHEN source='lost' THEN 2 ELSE 1 END FROM qa_bank_fixture WHERE source IN ('lost','changed');
                """,db,tx);
            seed.Parameters.AddWithValue("north",NpgsqlDbType.Uuid,north.WorkspaceId);seed.Parameters.AddWithValue("south",NpgsqlDbType.Uuid,south.WorkspaceId);seed.Parameters.AddWithValue("variant",NpgsqlDbType.Uuid,Guid.NewGuid());
            await seed.ExecuteNonQueryAsync(ct);await tx.CommitAsync(ct);
        }
        async Task<string> Snapshot()
        {
            await using var cmd=new NpgsqlCommand("""
                SELECT jsonb_build_object('tasks',(SELECT count(*) FROM platform."PracticeTasks"),'revisions',(SELECT count(*) FROM platform."PracticeTaskRevisions"),
                  'banks',(SELECT count(*) FROM platform."PracticeTaskBanks"),'answers',(SELECT count(*) FROM platform."PracticeTaskAnswers"),'pins',(SELECT count(*) FROM platform."PracticeVariantTasks"))::text
                """,db);
            return (string)(await cmd.ExecuteScalarAsync(ct))!;
        }
        var before=await Snapshot();var output=new StringWriter();await PracticeBankAudit.AuditAsync(db,north.WorkspaceId,"",output,ct);
        var text=output.ToString();Assert.DoesNotContain("PRIVATE_",text);Assert.DoesNotContain("foreign",text);Assert.DoesNotContain("mcko",text);Assert.DoesNotContain("other-subject",text);
        var rows=text.Split('\n',StringSplitOptions.RemoveEmptyEntries).Select(s=>JsonDocument.Parse(s).RootElement.Clone()).ToArray();
        var p=rows.Single(x=>x.GetProperty("kind").GetString()=="summary"&&x.GetProperty("audit").GetString()=="bankProvenance");
        Assert.Equal(21,p.GetProperty("allTasks").GetInt32());Assert.Equal(16,p.GetProperty("unknownTasks").GetInt32());Assert.Equal(2,p.GetProperty("priorKnownBank").GetInt32());Assert.Equal(1,p.GetProperty("priorKnownBankSameContent").GetInt32());Assert.Equal(2,p.GetProperty("officialVariantEvidence").GetInt32());Assert.Equal(1,p.GetProperty("officialVariantExactCurrentRevision").GetInt32());
        var g=rows.Single(x=>x.GetProperty("kind").GetString()=="summary"&&x.GetProperty("audit").GetString()=="ogeGroupIntegrity");
        Assert.Equal(3,g.GetProperty("groups").GetInt32());Assert.Equal(1,g.GetProperty("completeGroups").GetInt32());Assert.Equal(2,g.GetProperty("brokenGroups").GetInt32());Assert.Equal(1,g.GetProperty("ungroupableTasks").GetInt32());
        var groups=rows.Where(x=>x.GetProperty("kind").GetString()=="linkedGroup").ToDictionary(x=>x.GetProperty("stimulusId").GetString()!);
        Assert.True(groups["complete"].GetProperty("complete").GetBoolean());Assert.Equal(5,groups["complete"].GetProperty("memberCount").GetInt32());Assert.All(groups["complete"].GetProperty("positions").EnumerateArray(),x=>Assert.Equal(2,x.GetProperty("revision").GetInt32()));
        Assert.False(groups["broken"].GetProperty("complete").GetBoolean());Assert.Equal(4,groups["broken"].GetProperty("memberCount").GetInt32());Assert.False(groups["overfull"].GetProperty("complete").GetBoolean());Assert.Equal(6,groups["overfull"].GetProperty("memberCount").GetInt32());
        Assert.Equal("complete",rows[^1].GetProperty("kind").GetString());Assert.Equal(rows.Length-1,rows[^1].GetProperty("rows").GetInt32());Assert.Equal(before,await Snapshot());
        // Exact primary alias scope: the OGE integrity selection remains global to OGE math.
        var profile=new StringWriter();await PracticeBankAudit.AuditAsync(db,north.WorkspaceId,PracticeMathBlueprint.ProfileExam,profile,ct);var profileRows=profile.ToString().Split('\n',StringSplitOptions.RemoveEmptyEntries).Select(s=>JsonDocument.Parse(s).RootElement.Clone()).ToArray();
        Assert.Equal(1,profileRows[0].GetProperty("allTasks").GetInt32());Assert.Equal(1,profileRows[0].GetProperty("unknownTasks").GetInt32());Assert.Equal("alias",profileRows[1].GetProperty("sourceId").GetString());
        var reject=new StringWriter();await Assert.ThrowsAsync<PracticeBankAuditRejected>(()=>PracticeBankAudit.AuditAsync(db,Guid.NewGuid(),"",reject,ct));Assert.Equal("",reject.ToString());
    }
}
