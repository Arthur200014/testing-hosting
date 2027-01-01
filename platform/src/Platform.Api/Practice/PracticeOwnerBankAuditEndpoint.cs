using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// A specific bounded export for the existing primary-site owner only. No caller
// SQL, tenant selector, file-system path, source fetch, mutation, or S3 access.
internal static partial class PracticeOwnerImportEndpoints
{
    private static bool QualityRequest(HttpRequest request)=>request.Query.Count==1&&request.Query.Keys.Single()=="quality"&&request.Query.TryGetValue("quality",out var value)&&value.Count==1&&value[0]=="true";
    private static bool SourceRecoveryRequest(HttpRequest request)=>request.Query.Count==1&&request.Query.Keys.Single()=="sourceRecovery"&&request.Query.TryGetValue("sourceRecovery",out var value)&&value.Count==1&&value[0]=="true";
    private static bool AuditRequest(HttpRequest request,bool fingerprints)=>
        (request.Query.Count==0||!fingerprints&&(QualityRequest(request)||SourceRecoveryRequest(request)))&&
        (!request.Headers.TryGetValue("Origin",out var origin)||origin.Count==1&&origin[0]==PrimarySite)&&
        (!request.Headers.TryGetValue("Sec-Fetch-Site",out var site)||site.Count==1&&site[0]=="same-origin");
    private static Task<IResult> Audit(HttpContext http,ClaimsPrincipal principal,PlatformDbContext db,
        IConfiguration config,IWebHostEnvironment environment,IAuthorizationService authorization,CancellationToken aborted)
        =>ExportBankAudit(http,principal,db,config,environment,authorization,aborted,false);
    private static Task<IResult> Fingerprints(HttpContext http,ClaimsPrincipal principal,PlatformDbContext db,
        IConfiguration config,IWebHostEnvironment environment,IAuthorizationService authorization,CancellationToken aborted)
        =>ExportBankAudit(http,principal,db,config,environment,authorization,aborted,true);
    private static async Task<IResult> ExportBankAudit(HttpContext http,ClaimsPrincipal principal,PlatformDbContext db,
        IConfiguration config,IWebHostEnvironment environment,IAuthorizationService authorization,CancellationToken aborted,bool fingerprints)
    {
        if(!Actor(principal,out var workspace,out _)||!AuditRequest(http.Request,fingerprints)||!PrimaryBinding(config,environment,workspace))return Results.Forbid();
        var quality=!fingerprints&&QualityRequest(http.Request);var sourceRecovery=!fingerprints&&SourceRecoveryRequest(http.Request);
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(aborted);lifetime.CancelAfter(TimeSpan.FromSeconds(90));
        var ct=lifetime.Token;var buffer=new MemoryStream();var handedOff=false;
        try
        {
            // workspace-owner policy already uses ActiveTeacherSessionRequirement. Recheck
            // it before and after the snapshot; unlike a write guard it needs no row locks.
            if(!(await authorization.AuthorizeAsync(principal,null,"workspace-owner")).Succeeded)return Results.Forbid();
            await db.Database.OpenConnectionAsync(ct);
            try
            {
                await using var writer=new StreamWriter(buffer,new UTF8Encoding(false,true),4096,leaveOpen:true){NewLine="\n"};
                if(fingerprints)await PracticeBankFingerprintAudit.AuditAsync((NpgsqlConnection)db.Database.GetDbConnection(),workspace,writer,ct);
                else if(quality)await PracticeBankQualityAudit.AuditAsync((NpgsqlConnection)db.Database.GetDbConnection(),workspace,writer,ct);
                else await PracticeBankAudit.AuditAsync((NpgsqlConnection)db.Database.GetDbConnection(),workspace,"",writer,ct,sourceRecovery);
                await writer.FlushAsync(ct);
            }
            finally { await db.Database.CloseConnectionAsync(); }
            ct.ThrowIfCancellationRequested();
            if(!(await authorization.AuthorizeAsync(principal,null,"workspace-owner")).Succeeded)return Results.Forbid();
            ct.ThrowIfCancellationRequested();
            buffer.Position=0;handedOff=true;
            return Results.Stream(buffer,"application/x-ndjson; charset=utf-8",fingerprints?"tas-bank-alias-fingerprints.jsonl":quality?"tas-bank-quality-audit.jsonl":sourceRecovery?"tas-source-recovery-audit.jsonl":"tas-bank-provenance-audit.jsonl");
        }
        catch(PracticeBankAuditRejected error){return error.Message switch{
            "PRACTICE_AUDIT_WORKSPACE_REJECTED"=>Results.Forbid(),
            "PRACTICE_AUDIT_OUTPUT_LIMIT"=>Error(413,error.Message),
            _=>Error(409,error.Message)};}
        catch(OperationCanceledException) when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_AUDIT_UNAVAILABLE");}
        catch(Exception) when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_AUDIT_UNAVAILABLE");}
        finally { if(!handedOff)await buffer.DisposeAsync(); }
    }
}

