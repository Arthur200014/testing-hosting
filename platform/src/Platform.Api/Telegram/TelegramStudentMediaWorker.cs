using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.Telegram;

internal sealed record TelegramStudentFile(string FileId,string FileName,string Mime,int SizeBytes)
{
    private static JsonElement Prop(JsonElement e,string key)=>e.ValueKind==JsonValueKind.Object&&e.TryGetProperty(key,out var v)?v:default;
    private static string? Str(JsonElement e,string key)=>Prop(e,key) is {ValueKind:JsonValueKind.String} s?s.GetString():null;
    private static int Size(JsonElement e)=>Prop(e,"file_size") is {ValueKind:JsonValueKind.Number} v&&v.TryGetInt32(out var n)?n:0;
    internal static bool ValidId(string? id)=>id is {Length:>0 and <=256}&&id.All(c=>char.IsAsciiLetterOrDigit(c)||c is '-' or '_');
    internal static TelegramStudentFile? Read(JsonElement message)
    {
        if(Prop(message,"document") is {ValueKind:JsonValueKind.Object} document)
        {
            var id=Str(document,"file_id");var name=Str(document,"file_name");var mime=Str(document,"mime_type");var size=Size(document);
            if(!ValidId(id)||!HomeworkAttachmentBinary.ValidName(name)||size is <1 or >HomeworkAttachmentBinary.MaxBytes)return null;
            var expected=Path.GetExtension(name!).ToLowerInvariant() switch {".jpg" or ".jpeg"=>"image/jpeg",".png"=>"image/png",".pdf"=>"application/pdf",_=>null};
            return expected is not null&&(mime is null or "application/octet-stream"||mime==expected)?new(id!,name!,expected,size):null;
        }
        if(Prop(message,"photo") is {ValueKind:JsonValueKind.Array} photos)
        {
            var item=photos.EnumerateArray().Where(x=>ValidId(Str(x,"file_id"))&&Size(x) is >0 and <=HomeworkAttachmentBinary.MaxBytes).OrderByDescending(Size).FirstOrDefault();
            if(item.ValueKind==JsonValueKind.Object)return new(Str(item,"file_id")!,"photo.jpg","image/jpeg",Size(item));
        }
        return null;
    }
}

// A durable media command is captured in the inbox transaction. No provider
// I/O occurs with our inbox/session locks held. A leased worker subsequently
// obtains the genuine active bound principal, downloads only the exact Telegram
// file, stages through the existing verified S3 intake and submits the native
// assignment. Deterministic attachment/submission IDs make a crash retry safe.
internal sealed class TelegramStudentMediaWorker(IServiceScopeFactory scopes,TelegramOptions options,TimeProvider clock) : BackgroundService
{
    private const int MaxAttempts=5;
    private sealed record Job(long UpdateId,long UserId,Guid Workspace,Guid Member,Guid Student,Guid Session,
        Guid Assignment,string FileId,string FileName,string Mime,int Bytes,int Attempts,Guid Lease);
    internal static void Register(IServiceCollection services)=>services.AddHostedService<TelegramStudentMediaWorker>();
    internal static Task<int> Queue(PlatformDbContext db,TelegramUpdate u,StudentCabinetReadIdentity identity,Guid session,Guid assignment,
        TelegramStudentFile file,TimeProvider clock,CancellationToken ct)=>db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO platform."TelegramStudentMedia"(update_id,telegram_user_id,workspace_id,membership_id,student_id,session_id,assignment_id,file_id,file_name,mime,size_bytes,expires_at)
        VALUES({u.UpdateId},{u.UserId},{identity.WorkspaceId},{identity.MembershipId},{identity.StudentId},{session},{assignment},{file.FileId},{file.FileName},{file.Mime},{file.SizeBytes},{clock.GetUtcNow().AddHours(1)})
        ON CONFLICT DO NOTHING
        """,ct);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if(!options.IsOperational)return;
        // Deliberately not IHttpClientFactory: avoid request-URL logging of the
        // Bot API token. Never follow redirects or accept caller-supplied hosts.
        using var client=new HttpClient(new SocketsHttpHandler{AllowAutoRedirect=false,ConnectTimeout=TimeSpan.FromSeconds(10),UseCookies=false}){Timeout=TimeSpan.FromSeconds(30)};
        while(!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var job=await Claim(stoppingToken);
                if(job is null){await Task.Delay(TimeSpan.FromSeconds(2),stoppingToken);continue;}
                using var timeout=CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);timeout.CancelAfter(TimeSpan.FromSeconds(90));
                var outcome="retry";
                try{outcome=await Run(job,client,timeout.Token);}catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){throw;}catch(Exception){/* no private data or token-bearing exception reaches logs */}
                await Complete(job,outcome,stoppingToken);
            }
            catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){break;}
            catch(Exception){await Task.Delay(TimeSpan.FromSeconds(5),stoppingToken);}
        }
    }
    private async Task<Job?> Claim(CancellationToken ct)
    {
        await using var scope=scopes.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        // Erase file identifiers from exhausted/expired jobs; never retain an
        // indefinitely reusable external attachment reference.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."TelegramStudentMedia" SET state='failed',file_id=NULL,file_name=NULL,mime=NULL,size_bytes=NULL,lease_id=NULL,lease_until=NULL
            WHERE (state='queued' OR state='working' AND lease_until<={clock.GetUtcNow()}) AND (expires_at<={clock.GetUtcNow()} OR attempts>={MaxAttempts})
            """,ct);
        var lease=Guid.NewGuid();var rows=await db.Database.SqlQuery<Job>($"""
            WITH picked AS (SELECT update_id FROM platform."TelegramStudentMedia" WHERE (state='queued' OR state='working' AND lease_until<={clock.GetUtcNow()})
                AND available_at<={clock.GetUtcNow()} AND expires_at>{clock.GetUtcNow()} AND attempts<{MaxAttempts}
                ORDER BY available_at,update_id LIMIT 1 FOR UPDATE SKIP LOCKED)
            UPDATE platform."TelegramStudentMedia" m SET state='working',lease_id={lease},lease_until={clock.GetUtcNow().AddMinutes(3)},attempts=attempts+1
            FROM picked WHERE m.update_id=picked.update_id
            RETURNING m.update_id AS "UpdateId",m.telegram_user_id AS "UserId",m.workspace_id AS "Workspace",m.membership_id AS "Member",m.student_id AS "Student",m.session_id AS "Session",
              m.assignment_id AS "Assignment",m.file_id AS "FileId",m.file_name AS "FileName",m.mime AS "Mime",m.size_bytes AS "Bytes",m.attempts AS "Attempts",m.lease_id AS "Lease"
            """).ToArrayAsync(ct);
        await tx.CommitAsync(ct);return rows.SingleOrDefault();
    }

    private async Task<string> Run(Job j,HttpClient client,CancellationToken ct)
    {
        await using var scope=scopes.CreateAsyncScope();var sp=scope.ServiceProvider;var db=sp.GetRequiredService<PlatformDbContext>();
        ClaimsPrincipal? principal;
        await using(var tx=await db.Database.BeginTransactionAsync(ct))
        {
            principal=await sp.GetRequiredService<TelegramAccountLinks>().ResolvePrincipalAsync(j.UserId,ct);
            if(principal is null||!StudentCabinetReadIdentity.TryCreate(principal,out var identity)||identity.WorkspaceId!=j.Workspace||identity.MembershipId!=j.Member||identity.StudentId!=j.Student||
                !Guid.TryParse(principal.FindFirstValue("jti"),out var sid)||sid!=j.Session||!(await sp.GetRequiredService<IAuthorizationService>().AuthorizeAsync(principal,"student")).Succeeded)return "failed";
            await tx.CommitAsync(ct);
        }
        var service=sp.GetRequiredService<NativeHomeworkService>();
        var id=TelegramStudentHandler.OperationId(j.Member,j.UpdateId,"attachment");var submission=TelegramStudentHandler.OperationId(j.Member,j.UpdateId,"media-submission");
        var request=new SubmitNativeAnswerRequest(submission,j.Assignment,null,[id]);
        var row=(await service.StudentAssignmentsAsync(principal!,ct))?.SingleOrDefault(x=>x.Id==j.Assignment);
        if(row is null||row.Structured)return "failed";
        if(row.SubmittedAt is not null)return (await service.SubmitAsync(principal!,request,ct)).Status==200?"ok":"failed";
        var store=sp.GetService<IHomeworkAttachmentStore>();
        if(store?.WritesTo(j.Workspace)!=true)return "retry";
        if(!await NativeHomeworkAttachmentEndpoints.CanStage(j.Assignment,principal!,db,clock,ct))return "failed";
        var bytes=await Download(client,options.BotToken!,j.FileId,j.Bytes,ct);
        if(bytes is null||HomeworkAttachmentBinary.ContentType(j.FileName,j.Mime,bytes)!=j.Mime)return "failed";
        var staged=await NativeHomeworkAttachmentEndpoints.StageBytes(j.Assignment,id,principal!,db,clock,store,j.FileName,j.Mime,bytes,ct);
        if(staged is not IStatusCodeHttpResult status||status.StatusCode is not int code)return "retry";
        if(code is not (200 or 201))return code>=500?"retry":"failed";
        var saved=await service.SubmitAsync(principal!,request,ct);
        return saved.Status is 200 or 201?"ok":saved.Status>=500?"retry":"failed";
    }

    internal static bool SafePath(string? path)=>path is {Length:>0 and <=256}&&!path.StartsWith('/')&&
        path.Split('/').All(p=>p.Length>0&&p is not ("." or "..")&&p.All(c=>char.IsAsciiLetterOrDigit(c)||c is '-' or '_' or '.'));
    private static async Task<byte[]?> Bounded(HttpContent content,int max,CancellationToken ct)
    {
        if(content.Headers.ContentLength>max)return null;
        await using var input=await content.ReadAsStreamAsync(ct);using var output=new MemoryStream();var buffer=new byte[32768];
        while(true){var n=await input.ReadAsync(buffer,ct);if(n==0)break;if(output.Length+n>max)return null;await output.WriteAsync(buffer.AsMemory(0,n),ct);}return output.ToArray();
    }
    internal static async Task<byte[]?> Download(HttpClient client,string token,string fileId,int expected,CancellationToken ct)
    {
        if(!TelegramStudentFile.ValidId(fileId)||expected is <1 or >HomeworkAttachmentBinary.MaxBytes)return null;
        using var req=new HttpRequestMessage(HttpMethod.Post,$"https://api.telegram.org/bot{token}/getFile"){Content=JsonContent.Create(new{file_id=fileId})};
        using var response=await client.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,ct);
        if(response.StatusCode is HttpStatusCode.TooManyRequests|| (int)response.StatusCode>=500)throw new IOException("Telegram file service temporarily unavailable.");
        if(!response.IsSuccessStatusCode)return null;
        var json=await Bounded(response.Content,16*1024,ct);if(json is null)return null;
        using var parsed=JsonDocument.Parse(json);var root=parsed.RootElement;
        if(!root.TryGetProperty("ok",out var ok)||ok.ValueKind!=JsonValueKind.True||!root.TryGetProperty("result",out var result)||
            !result.TryGetProperty("file_id",out var returned)||returned.GetString()!=fileId||!result.TryGetProperty("file_size",out var fileSize)||!fileSize.TryGetInt32(out var n)||n!=expected||
            !result.TryGetProperty("file_path",out var filePath)||filePath.ValueKind!=JsonValueKind.String||!SafePath(filePath.GetString()))return null;
        using var file=await client.GetAsync($"https://api.telegram.org/file/bot{token}/"+filePath.GetString(),HttpCompletionOption.ResponseHeadersRead,ct);
        if(file.StatusCode is HttpStatusCode.TooManyRequests||(int)file.StatusCode>=500)throw new IOException("Telegram file service temporarily unavailable.");
        if(!file.IsSuccessStatusCode)return null;
        var bytes=await Bounded(file.Content,expected,ct);return bytes?.Length==expected?bytes:null;
    }

    private async Task Complete(Job j,string outcome,CancellationToken ct)
    {
        await using var scope=scopes.CreateAsyncScope();var sp=scope.ServiceProvider;var db=sp.GetRequiredService<PlatformDbContext>();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(outcome=="retry"&&j.Attempts<MaxAttempts)
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TelegramStudentMedia" SET state='queued',lease_id=NULL,lease_until=NULL,available_at={clock.GetUtcNow().AddSeconds(10*j.Attempts)}
                WHERE update_id={j.UpdateId} AND state='working' AND lease_id={j.Lease}
                """,ct);await tx.CommitAsync(ct);return;
        }
        var state=outcome=="ok"?"finished":"failed";
        if(await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TelegramStudentMedia" SET state={state},file_id=NULL,file_name=NULL,mime=NULL,size_bytes=NULL,lease_id=NULL,lease_until=NULL
                WHERE update_id={j.UpdateId} AND state='working' AND lease_id={j.Lease}
                """,ct)==1)
        {
            if(outcome=="ok")await sp.GetRequiredService<TelegramCabinetRevisionWriter>().ChangedAsync(j.Workspace,[j.Member],ct,assignment:j.Assignment);
            // Outbound policy rejects this key if the linked account/session was revoked.
            var text=outcome=="ok"?"Домашнее задание с файлом успешно сдано в TAS.":"Не удалось прикрепить или сдать файл. Проверьте домашнее задание в кабинете TAS; уже прикреплённый файл можно использовать там.";
            await sp.GetRequiredService<ITelegramOutbox>().EnqueueAsync(j.UserId,text,$"student:{j.Session:N}:{j.UpdateId}:media",
                new([new TelegramInlineButton("Домашние задания",Url:options.PublicBaseUrl+"/board-pilot/cabinet/student.html#assignments")]),ct);
        }
        await tx.CommitAsync(ct);
        sp.GetRequiredService<TelegramCabinetRevisionWriter>().Committed();
    }
}
