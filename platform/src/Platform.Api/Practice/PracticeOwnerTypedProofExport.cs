using System.Data;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Owner-initiated, explicit current-revision PDF proof retrieval, not a bulk
// answer export. Never reads a learner table, source URL, file or storage key.
internal static class PracticeOwnerTypedProofExport
{
    internal const int MaxTasks=25,MaxRequestBytes=8192,MaxRowBytes=48*1024,MaxOutputBytes=2*1024*1024;
    internal const int MaxImageCount=50,MaxRawImageBytes=6*1024*1024,MaxImageOutputBytes=10*1024*1024;
    internal const string Version="tas-owner-current-typed-proof-v1";
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    internal sealed record Requested(Guid TaskId,int ExpectedRevision,string ExpectedDigest);
    internal sealed record ExportRow(Guid TaskId,string Provider,string SourceId,int Revision,string ContentDigest,
        string SourceUrl,PracticeBankMetadataBackfill.StoredContent CurrentStoredContent);
    internal sealed record ExportResult(string Version,Guid WorkspaceId,int Count,ExportRow[] Rows);
    internal sealed record StatementImage(string AssetId,string Sha256,string MediaType,int SizeBytes,byte[] Bytes);
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);

    internal static Requested[] ParseRequest(JsonElement root)
    {
        if(root.ValueKind!=JsonValueKind.Object||root.EnumerateObject().Count()!=1||!root.TryGetProperty("tasks",out var rows)||
            rows.ValueKind!=JsonValueKind.Array||rows.GetArrayLength() is <1 or >MaxTasks)
            throw new FormatException("PRACTICE_TYPED_PROOF_REQUEST");
        var list=new List<Requested>();var unique=new HashSet<Guid>();
        foreach(var row in rows.EnumerateArray())
        {
            if(row.ValueKind!=JsonValueKind.Object||row.EnumerateObject().Count()!=3||
               !row.TryGetProperty("taskId",out var id)||id.ValueKind!=JsonValueKind.String||
               !Guid.TryParseExact(id.GetString(),"D",out var task)||task==Guid.Empty||id.GetString()!=task.ToString("D")||
               !row.TryGetProperty("expectedRevision",out var rev)||rev.ValueKind!=JsonValueKind.Number||
               !rev.TryGetInt32(out var revision)||revision<=0||revision>=int.MaxValue||
               !row.TryGetProperty("expectedDigest",out var digest)||digest.ValueKind!=JsonValueKind.String||
               !PracticeAssetRef.ValidDigest(digest.GetString())||!unique.Add(task))
                throw new FormatException("PRACTICE_TYPED_PROOF_REQUEST");
            list.Add(new(task,revision,digest.GetString()!));
        }
        return list.ToArray();
    }

    internal static async Task<IResult> Export(HttpContext http,ClaimsPrincipal principal,PlatformDbContext db,[Microsoft.AspNetCore.Mvc.FromServices] IPracticeAssetStore store,
        IConfiguration config,IWebHostEnvironment environment,IAuthorizationService authorization,CancellationToken aborted)
    {
        var selection=http.Request.Query.Count==1&&http.Request.Query.Keys.Single()=="statements"&&http.Request.Query.TryGetValue("statements",out var mode)&&mode.Count==1?mode[0]:null;
        var images=selection=="with-images";var statements=selection=="true"||images;
        if(!PracticeOwnerBankMetadataEndpoints.Actor(principal,out var workspace,out _)||
           !PracticeOwnerBankMetadataEndpoints.ExactOrigin(http.Request,statements)||
           !PracticeOwnerImportEndpoints.PrimaryBinding(config,environment,workspace))return Results.Forbid();
        if(http.Request.ContentLength is >MaxRequestBytes)return Error(413,"PRACTICE_TYPED_PROOF_LIMIT");
        if(!string.Equals(http.Request.ContentType,"application/json",StringComparison.OrdinalIgnoreCase))
            return Error(400,"PRACTICE_TYPED_PROOF_REQUEST");
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(aborted);lifetime.CancelAfter(TimeSpan.FromSeconds(images?90:45));
        var ct=lifetime.Token;
        try
        {
            // Same active owner policy recheck used by the existing audit route.
            if(!(await authorization.AuthorizeAsync(principal,null,"workspace-owner")).Succeeded)return Results.Forbid();
            using var request=new MemoryStream();
            await PracticeOwnerImportEndpoints.CopyBounded(http.Request.Body,request,MaxRequestBytes,ct);
            using var document=JsonDocument.Parse(request.ToArray());
            var selected=ParseRequest(document.RootElement);
            byte[] result;
            await db.Database.OpenConnectionAsync(ct);
            try{result=await ReadSnapshotAsync((NpgsqlConnection)db.Database.GetDbConnection(),workspace,selected,ct,statements,images,store);}
            finally{await db.Database.CloseConnectionAsync();}
            if(!(await authorization.AuthorizeAsync(principal,null,"workspace-owner")).Succeeded)return Results.Forbid();
            ct.ThrowIfCancellationRequested();
            // The common group sets no-store, same-origin CORP, and nosniff.
            // Fixed attachment name + explicit owner click; no partial response.
            return Results.File(result,"application/json",images?"tas-current-statements-images.json":statements?"tas-current-statements.json":"tas-current-typed-proof.json");
        }
        catch(PracticeImportRejected e) when(e.Message=="PRACTICE_ARCHIVE_SIZE"){return Error(413,"PRACTICE_TYPED_PROOF_LIMIT");}
        catch(PracticeImportRejected){return Error(409,"PRACTICE_TYPED_PROOF_UNAVAILABLE");}
        catch(PracticeBankAuditRejected e)
        {
            // Never disclose partial rows or task-specific missing/foreign reasons.
            return e.Message switch {
                "PRACTICE_TYPED_PROOF_WORKSPACE"=>Results.Forbid(),
                "PRACTICE_TYPED_PROOF_LIMIT"=>Error(413,e.Message),
                "PRACTICE_TYPED_PROOF_STORAGE"=>Error(503,e.Message),
                _=>Error(409,"PRACTICE_TYPED_PROOF_UNAVAILABLE")};
        }
        catch(BadHttpRequestException e) when(e.StatusCode==413){return Error(413,"PRACTICE_TYPED_PROOF_LIMIT");}
        catch(FormatException){return Error(400,"PRACTICE_TYPED_PROOF_REQUEST");}
        catch(JsonException){return Error(400,"PRACTICE_TYPED_PROOF_REQUEST");}
        catch(OperationCanceledException) when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_TYPED_PROOF_UNAVAILABLE");}
        catch(Exception) when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_TYPED_PROOF_UNAVAILABLE");}
    }

    internal static async Task<byte[]> ReadSnapshotAsync(NpgsqlConnection connection,Guid workspace,Requested[] requested,CancellationToken ct,bool statements=false,bool images=false,IPracticeAssetStore? store=null)
    {
        void Need(bool condition,string code){if(!condition)throw new PracticeBankAuditRejected(code);}
        Need(workspace!=Guid.Empty&&connection.State==ConnectionState.Open&&(!images||statements&&store is not null),"PRACTICE_TYPED_PROOF_WORKSPACE");
        Need(requested is {Length:>=1 and <=MaxTasks}&&requested.All(r=>r is not null&&r.TaskId!=Guid.Empty&&
            r.ExpectedRevision>0&&r.ExpectedRevision<int.MaxValue&&PracticeAssetRef.ValidDigest(r.ExpectedDigest))&&
            requested.Select(r=>r.TaskId).Distinct().Count()==requested.Length,"PRACTICE_TYPED_PROOF_REQUEST");
        await using var tx=await connection.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        // Explicit read-only and bounded transaction even for future callers.
        await using(var readOnly=new NpgsqlCommand("SET TRANSACTION READ ONLY",connection,tx))
            await readOnly.ExecuteNonQueryAsync(ct);
        await using(var verify=new NpgsqlCommand("SHOW transaction_read_only",connection,tx))
            Need((string?)await verify.ExecuteScalarAsync(ct)=="on","PRACTICE_TYPED_PROOF_READONLY");
        await using(var limits=new NpgsqlCommand("SET LOCAL statement_timeout = '30s'; SET LOCAL lock_timeout = '5s'",connection,tx))
            await limits.ExecuteNonQueryAsync(ct);
        await using(var verify=new NpgsqlCommand("SELECT EXISTS(SELECT FROM platform.\"Workspaces\" WHERE \"Id\"=@workspace AND \"IsActive\")",connection,tx))
        {
            verify.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);
            Need((bool?)await verify.ExecuteScalarAsync(ct)==true,"PRACTICE_TYPED_PROOF_WORKSPACE");
        }
        var rows=new List<ExportRow>();var statementRows=new List<JsonElement>();var imageRefs=new Dictionary<string,PracticeAssetRef>(StringComparer.Ordinal);long size=0;long imageBytes=0;
        foreach(var request in requested)
        {
            ct.ThrowIfCancellationRequested();
            await using var cmd=new NpgsqlCommand(statements?StatementSql:SelectSql,connection,tx){CommandTimeout=30};
            cmd.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);
            cmd.Parameters.AddWithValue("task",NpgsqlDbType.Uuid,request.TaskId);
            cmd.Parameters.AddWithValue("revision",NpgsqlDbType.Integer,request.ExpectedRevision);
            cmd.Parameters.AddWithValue("digest",NpgsqlDbType.Text,request.ExpectedDigest);
            cmd.Parameters.AddWithValue("limit",NpgsqlDbType.Integer,MaxRowBytes);
            await using var reader=await cmd.ExecuteReaderAsync(CommandBehavior.SequentialAccess,ct);
            Need(await reader.ReadAsync(ct),"PRACTICE_TYPED_PROOF_UNAVAILABLE");
            Need(!reader.IsDBNull(0),"PRACTICE_TYPED_PROOF_LIMIT");
            var payload=reader.GetString(0);size+=System.Text.Encoding.UTF8.GetByteCount(payload);
            Need(size<=MaxOutputBytes,"PRACTICE_TYPED_PROOF_LIMIT");
            Need(!await reader.ReadAsync(ct),"PRACTICE_TYPED_PROOF_UNAVAILABLE");await reader.DisposeAsync();
            // Validate native shape, reference safety and exact request binding.
            using var doc=JsonDocument.Parse(payload);
            PracticeBankAudit.CheckReferences(doc.RootElement);
            if(statements){var s=doc.RootElement;Need(s.GetProperty("taskId").GetGuid()==request.TaskId&&s.GetProperty("revision").GetInt32()==request.ExpectedRevision&&s.GetProperty("contentDigest").GetString()==request.ExpectedDigest&&s.GetProperty("statement").ValueKind==JsonValueKind.Array,"PRACTICE_TYPED_PROOF_UNAVAILABLE");statementRows.Add(s.Clone());if(images){
                var expected=s.GetProperty("statement").EnumerateArray().Where(b=>b.GetProperty("type").GetString()=="image").Select(b=>b.GetProperty("assetId").GetString()!).ToHashSet(StringComparer.Ordinal);
                Need(expected.All(PracticeAssetRef.ValidDigest)&&expected.Count<=MaxImageCount,"PRACTICE_TYPED_PROOF_LIMIT");
                if(expected.Count>0){await using var assets=new NpgsqlCommand(StatementImageSql,connection,tx){CommandTimeout=30};assets.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);assets.Parameters.AddWithValue("task",NpgsqlDbType.Uuid,request.TaskId);assets.Parameters.AddWithValue("revision",NpgsqlDbType.Integer,request.ExpectedRevision);assets.Parameters.AddWithValue("digest",NpgsqlDbType.Text,request.ExpectedDigest);var found=new HashSet<string>(StringComparer.Ordinal);
                    await using var refs=await assets.ExecuteReaderAsync(ct);while(await refs.ReadAsync(ct)){var r=new PracticeAssetRef(workspace,refs.GetString(0),refs.GetString(1),refs.GetString(2),refs.GetInt32(3));Need(r.IsValid&&r.MediaType is ("image/png" or "image/jpeg")&&expected.Contains(r.Id)&&found.Add(r.Id),"PRACTICE_TYPED_PROOF_UNAVAILABLE");if(imageRefs.TryGetValue(r.Id,out var prior))Need(prior==r,"PRACTICE_TYPED_PROOF_UNAVAILABLE");else{imageRefs.Add(r.Id,r);imageBytes+=r.SizeBytes;Need(imageRefs.Count<=MaxImageCount&&imageBytes<=MaxRawImageBytes,"PRACTICE_TYPED_PROOF_LIMIT");}}
                    Need(found.SetEquals(expected),"PRACTICE_TYPED_PROOF_UNAVAILABLE");
                }
            }continue;}
            var row=JsonSerializer.Deserialize<ExportRow>(payload,Json);
            if(row is null||row.TaskId!=request.TaskId||row.Revision!=request.ExpectedRevision||
                row.ContentDigest!=request.ExpectedDigest||row.Provider!="bank-zadach-pdf"||
                row.CurrentStoredContent is null)
                throw new PracticeBankAuditRejected("PRACTICE_TYPED_PROOF_UNAVAILABLE");
            PracticeBankMetadataBackfill.ValidateOwnerExportContent(row.SourceId,row.SourceUrl,row.CurrentStoredContent);
            rows.Add(row);
        }
        await tx.RollbackAsync(ct);
        byte[] bytes;if(images){var visible=new List<StatementImage>();foreach(var r in imageRefs.Values.OrderBy(r=>r.Id,StringComparer.Ordinal)){ct.ThrowIfCancellationRequested();var data=await store!.ReadVerifiedAsync(r,ct);Need(data is not null&&r.Matches(data),"PRACTICE_TYPED_PROOF_STORAGE");visible.Add(new(r.Id,r.Sha256,r.MediaType,r.SizeBytes,data!));}
            bytes=JsonSerializer.SerializeToUtf8Bytes(new{version="tas-owner-current-statements-images-v1",workspaceId=workspace,count=statementRows.Count,rows=statementRows,images=visible},Json);}
        else bytes=statements?JsonSerializer.SerializeToUtf8Bytes(new{version="tas-owner-current-statements-v1",workspaceId=workspace,count=statementRows.Count,rows=statementRows},Json):JsonSerializer.SerializeToUtf8Bytes(new ExportResult(Version,workspace,rows.Count,rows.ToArray()),Json);
        Need(bytes.Length<=(images?MaxImageOutputBytes:MaxOutputBytes),"PRACTICE_TYPED_PROOF_LIMIT");
        return bytes;
    }

    // Exact pinned active catalog tasks only; the same authored conditions available
    // through ordinary task details. No answer, solution, source URL or user data.
    internal const string StatementSql="""
        SELECT CASE WHEN octet_length(data)>@limit THEN NULL ELSE data END FROM (
          SELECT jsonb_build_object('taskId',t.id,'provider',t.provider,'sourceId',t.source_id,
            'revision',r.revision,'contentDigest',r.content_digest,'exam',r.exam,'subject',r.subject,'number',r.number,
            'statement',r.statement,'assetIds',to_jsonb(ARRAY(SELECT DISTINCT b->>'assetId' FROM jsonb_array_elements(r.statement) b WHERE b->>'type' IN ('image','attachment') AND b->>'assetId' IS NOT NULL ORDER BY 1)))::text AS data
          FROM platform."PracticeTasks" t
          JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
          WHERE t.workspace_id=@workspace AND t.id=@task AND r.revision=@revision AND r.content_digest=@digest
            AND r.subject='Математика' AND r.exam IN ('ОГЭ','ЕГЭ (профильный уровень)','ЕГЭ (профильный уровень, 2027)','ЕГЭ (базовый уровень)')
            AND EXISTS(SELECT FROM platform."PracticeCatalogTasks" active WHERE active.workspace_id=t.workspace_id AND active.id=t.id)
            AND NOT EXISTS(SELECT FROM platform."PracticeTaskAssets" x LEFT JOIN platform."PracticeAssets" p
                ON (p.workspace_id,p.id)=(x.workspace_id,x.asset_id) WHERE
                (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision) AND (p.id IS NULL OR p.sha256 IS DISTINCT FROM p.id))
        ) bounded;
        """;
    // Exact current visible image relation only. A solution-only, attachment,
    // foreign, suppressed or stale asset is never selected by this export.
    internal const string StatementImageSql="""
        SELECT p.id,p.sha256,p.media_type,p.size_bytes
        FROM platform."PracticeCatalogTasks" t
        JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
        JOIN platform."PracticeTaskAssets" l ON (l.workspace_id,l.task_id,l.revision)=(r.workspace_id,r.task_id,r.revision)
        JOIN platform."PracticeAssets" p ON (p.workspace_id,p.id)=(l.workspace_id,l.asset_id)
        WHERE t.workspace_id=@workspace AND t.id=@task AND r.revision=@revision AND r.content_digest=@digest
          AND r.subject='Математика' AND r.exam IN ('ОГЭ','ЕГЭ (профильный уровень)','ЕГЭ (профильный уровень, 2027)','ЕГЭ (базовый уровень)')
          AND p.media_type IN ('image/png','image/jpeg') AND p.id=p.sha256
          AND EXISTS(SELECT 1 FROM jsonb_array_elements(r.statement) b WHERE b->>'type'='image' AND b->>'assetId'=p.id)
        ORDER BY p.id;
        """;
    internal const string SelectSql="""
        SELECT CASE WHEN octet_length(data)>@limit THEN NULL ELSE data END FROM (
          SELECT jsonb_build_object('taskId',t.id,'provider',t.provider,'sourceId',t.source_id,
            'revision',r.revision,'contentDigest',r.content_digest,'sourceUrl',r.source_url,
            'currentStoredContent',jsonb_build_object(
              'exam',r.exam,'subject',r.subject,'number',r.number,'topic',r.topic,'subtopic',r.subtopic,
              'familyId',r.family_id,'difficulty',r.difficulty,'stimulusId',r.stimulus_id,'stimulusPosition',r.stimulus_position,
              'statement',r.statement,'answer',a.answer,'solutions',a.solutions,
              'classifications',COALESCE((SELECT jsonb_agg(jsonb_build_object('exam',x.exam,'subject',x.subject,'number',x.number,
                   'topic',x.topic,'subtopic',x.subtopic) ORDER BY x.exam,x.subject,x.number,x.topic,x.subtopic)
                  FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision)),'[]'::jsonb),
              'assetIds',to_jsonb(ARRAY(SELECT x.asset_id FROM platform."PracticeTaskAssets" x
                  WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision) ORDER BY x.asset_id))))::text AS data
          FROM platform."PracticeTasks" t
          JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
          JOIN platform."PracticeTaskAnswers" a ON (a.workspace_id,a.task_id,a.revision)=(r.workspace_id,r.task_id,r.revision)
          WHERE t.workspace_id=@workspace AND t.id=@task AND t.provider='bank-zadach-pdf' AND r.revision=@revision AND r.content_digest=@digest
            AND r.answer_kind=a.answer->>'kind' AND r.choices IS NOT DISTINCT FROM NULLIF(a.answer->'choices','null'::jsonb)
            AND r.answer_spec IS NOT DISTINCT FROM NULLIF(a.answer->'spec','null'::jsonb)
            AND EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision)
                AND m.bank_id='bank-not-verified')
            AND NOT EXISTS(SELECT FROM platform."PracticeTaskAssets" x LEFT JOIN platform."PracticeAssets" p
                ON (p.workspace_id,p.id)=(x.workspace_id,x.asset_id) WHERE
                (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision) AND (p.id IS NULL OR p.sha256 IS DISTINCT FROM p.id))
        ) bounded;
        """;
}

internal static partial class PracticeBankMetadataBackfill
{
    internal static void ValidateOwnerExportContent(string sourceId,string sourceUrl,StoredContent c)
    {
        Need(sourceId is not null&&System.Text.RegularExpressions.Regex.IsMatch(sourceId,@"\Apdf:[0-9a-f]{64}:[1-9][0-9]{0,8}\z")&&
            ValidEvidencePage(sourceUrl)&&Uri.TryCreate(sourceUrl,UriKind.Absolute,out var page)&&page.Query.Length==0&&
            AllowedTaxonomy(c.Exam,c.Subject),"OWNER_EXPORT_SCOPE");
        ValidateStoredContentShape(c,"OWNER_EXPORT_CONTENT_SHAPE");
    }
}
