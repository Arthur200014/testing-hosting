using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Net.Http.Headers;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Homework;

internal static class NativeHomeworkAttachmentEndpoints
{
    private const int BodyLimit=HomeworkAttachmentBinary.MaxBytes+32768;
    private static IResult Error(int status,string code)=>Results.Json(new {code},statusCode:status);

    internal static void Map(WebApplication app)
    {
        var pupil=app.MapGroup("/api/v1/homework/native/assignments/{assignmentId:guid}/attachments")
            .RequireAuthorization("student").RequireCors("studio-browser").AddEndpointFilter(Private);
        pupil.MapGet("",StudentMetadata);
        pupil.MapPut("/{attachmentId:guid}",Upload).WithMetadata(new RequestSizeLimitAttribute(BodyLimit))
            .RequireRateLimiting("file-uploads").DisableAntiforgery();
        pupil.MapPost("/{attachmentId:guid}/remove",Remove);
        pupil.MapGet("/{attachmentId:guid}/content",StudentContent);
        var teacher=app.MapGroup("/api/v1/teacher/homework/native/assignments/{assignmentId:guid}/attachments")
            .RequireAuthorization("teacher").RequireCors("studio-browser")
            .WithMetadata(RestrictedAccessPilot.Covered).AddEndpointFilter(Private);
        teacher.MapGet("",TeacherMetadata);
        teacher.MapGet("/{attachmentId:guid}/content",TeacherContent);
    }

    private static async ValueTask<object?> Private(EndpointFilterInvocationContext context,EndpointFilterDelegate next)
    {
        var headers=context.HttpContext.Response.Headers;
        headers.CacheControl="no-store";
        headers["X-Content-Type-Options"]="nosniff";
        headers["Cross-Origin-Resource-Policy"]="same-origin";
        return await next(context);
    }

    private static IHomeworkAttachmentStore? Storage(HttpContext http)=>http.RequestServices.GetService<IHomeworkAttachmentStore>();
    private static object Envelope(NativeHomeworkAssignment assignment,NativeHomeworkAttachmentStore.Row? attachment,
        IHomeworkAttachmentStore? storage,bool teacher=false)=>new
    {
        assignmentId=assignment.Id,submissionId=assignment.SubmissionId,
        available=!teacher&&assignment.SubmissionId is null&&storage?.WritesTo(assignment.WorkspaceId)==true,
        maxBytes=HomeworkAttachmentBinary.MaxBytes,
        attachment=attachment?.View()
    };

    // Each short authorization transaction ends before provider I/O.
    private static async Task<(int Status,NativeHomeworkAssignment? Assignment,NativeHomeworkAttachmentStore.Row? Attachment)>
        StudentScope(ClaimsPrincipal p,Guid assignmentId,Guid? attachmentId,PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        if(!NativeHomeworkAttachmentStore.Identity(p,out var w,out _,out _))return (401,null,null);
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await NativeHomeworkRubricStore.LockNativeRequest(db,w,assignmentId,ct);
        var scope=await NativeHomeworkAttachmentStore.LockStudent(db,p,assignmentId,clock,ct);
        if(scope.Assignment is not {} a)return (scope.Status,null,null);
        var row=attachmentId.HasValue?await NativeHomeworkAttachmentStore.Read(db,w,assignmentId,attachmentId.Value,ct):
            await NativeHomeworkAttachmentStore.Active(db,w,assignmentId,ct);
        if(row is not null&&(!row.Belongs(a)||row.State=="removed"||
            (a.SubmissionId.HasValue?!row.SealedFor(a):row.State=="sealed")))row=null;
        await tx.CommitAsync(ct);
        return (200,a,row);
    }

    private static async Task<(int Status,NativeHomeworkAssignment? Assignment,NativeHomeworkAttachmentStore.Row? Attachment)>
        TeacherScope(ClaimsPrincipal p,Guid assignmentId,Guid? attachmentId,PlatformDbContext db,
            IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        var w=TeacherOperationalMutations.Workspace(p);
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await NativeHomeworkRubricStore.BeginTeacherWrite(db,p,authorization,clock,ct))return (403,null,null);
        await NativeHomeworkRubricStore.LockNativeRequest(db,w,assignmentId,ct);
        var a=await NativeHomeworkRubricStore.LockScoped(db,p,assignmentId,clock,ct);
        if(a is null)return (404,null,null);
        NativeHomeworkAttachmentStore.Row? row=null;
        if(a.SubmissionAttachmentId is Guid sealedId&&(!attachmentId.HasValue||attachmentId.Value==sealedId))
        {
            var stored=await NativeHomeworkAttachmentStore.Read(db,w,assignmentId,sealedId,ct);
            if(stored?.SealedFor(a)==true)row=stored;
        }
        await tx.CommitAsync(ct);
        return (200,a,row);
    }

    private static async Task<IResult> StudentMetadata(Guid assignmentId,HttpContext http,ClaimsPrincipal p,PlatformDbContext db,
        TimeProvider clock,CancellationToken ct)
    {
        var scope=await StudentScope(p,assignmentId,null,db,clock,ct);
        return scope.Assignment is {} a?Results.Ok(Envelope(a,scope.Attachment,Storage(http))):Error(scope.Status,"not_found");
    }

    private static async Task<IResult> TeacherMetadata(Guid assignmentId,ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        var scope=await TeacherScope(p,assignmentId,null,db,authorization,clock,ct);
        return scope.Assignment is {} a?Results.Ok(Envelope(a,scope.Attachment,null,true)):Error(scope.Status,"not_found");
    }

    private sealed record Intake(string FileName,string ContentType,byte[] Bytes);
    private static async Task<(Intake? Intake,int Status)> ReadFile(HttpRequest request,CancellationToken ct)
    {
        if(request.ContentLength>BodyLimit)return (null,413);
        if(!MediaTypeHeaderValue.TryParse(request.ContentType,out var media)||
            !string.Equals(media.MediaType.Value,"multipart/form-data",StringComparison.OrdinalIgnoreCase))
            return (null,415);
        var boundary=HeaderUtilities.RemoveQuotes(media.Boundary).Value;
        if(string.IsNullOrEmpty(boundary)||boundary.Length>128)return (null,400);
        try
        {
            var reader=new MultipartReader(boundary,request.Body)
            {
                HeadersCountLimit=8,HeadersLengthLimit=8192,BodyLengthLimit=HomeworkAttachmentBinary.MaxBytes+1L
            };
            var section=await reader.ReadNextSectionAsync(ct);
            if(section is null||!ContentDispositionHeaderValue.TryParse(section.ContentDisposition,out var content)||
                content.DispositionType.Value!="form-data"||HeaderUtilities.RemoveQuotes(content.Name).Value!="file")
                return (null,400);
            var fileName=HeaderUtilities.RemoveQuotes(content.FileNameStar.HasValue?content.FileNameStar:content.FileName).Value;
            if(!HomeworkAttachmentBinary.ValidName(fileName))return (null,400);
            using var bytes=new MemoryStream();
            var buffer=new byte[32768];
            while(true)
            {
                int n=await section.Body.ReadAsync(buffer,ct);
                if(n==0)break;
                if(bytes.Length+n>HomeworkAttachmentBinary.MaxBytes)return (null,413);
                await bytes.WriteAsync(buffer.AsMemory(0,n),ct);
            }
            if(await reader.ReadNextSectionAsync(ct) is not null)return (null,400);
            var data=bytes.ToArray();
            var type=HomeworkAttachmentBinary.ContentType(fileName,section.ContentType,data);
            return type is null?(null,400):(new(fileName!,type,data),200);
        }
        catch(BadHttpRequestException e) when(e.StatusCode==413){return (null,413);}
        catch(InvalidDataException){return (null,400);}
        catch(IOException) when(!ct.IsCancellationRequested){return (null,400);}
    }

    private static async Task<IResult> Upload(Guid assignmentId,Guid attachmentId,HttpContext http,ClaimsPrincipal p,
        PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        if(assignmentId==Guid.Empty||attachmentId==Guid.Empty)return Error(400,"invalid_attachment");
        // Deny unrelated pupil before accepting or inspecting file bytes.
        var initial=await StudentScope(p,assignmentId,null,db,clock,ct);
        if(initial.Assignment is not {} first)return Error(initial.Status,"not_found");
        if(first.SubmissionId.HasValue)return Error(409,"attachment_submission_sealed");
        var parsed=await ReadFile(http.Request,ct);
        if(parsed.Intake is not {} intake)return Error(parsed.Status,parsed.Status==413?"attachment_too_large":"attachment_invalid_file");
        return await Stage(assignmentId,attachmentId,p,db,clock,Storage(http),first,intake,ct);
    }

    // Non-HTTP transport uses exactly the same binary admission, scope,
    // quota reservation, verified S3 stage and authorization recheck as HTTP.
    // Caller has already obtained bytes through a bounded private download.
    internal static async Task<bool> CanStage(Guid assignmentId,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        var scope=await StudentScope(p,assignmentId,null,db,clock,ct);
        return scope.Assignment is {SubmissionId:null};
    }

    internal static async Task<IResult> StageBytes(Guid assignmentId,Guid attachmentId,ClaimsPrincipal p,
        PlatformDbContext db,TimeProvider clock,IHomeworkAttachmentStore? storage,string fileName,string? declaredMime,
        byte[] bytes,CancellationToken ct)
    {
        if(assignmentId==Guid.Empty||attachmentId==Guid.Empty)return Error(400,"invalid_attachment");
        var initial=await StudentScope(p,assignmentId,null,db,clock,ct);
        if(initial.Assignment is not {} first)return Error(initial.Status,"not_found");
        if(first.SubmissionId.HasValue)return Error(409,"attachment_submission_sealed");
        var type=HomeworkAttachmentBinary.ContentType(fileName,declaredMime,bytes);
        if(type is null)return Error(bytes.Length>HomeworkAttachmentBinary.MaxBytes?413:400,"attachment_invalid_file");
        return await Stage(assignmentId,attachmentId,p,db,clock,storage,first,new(fileName,type,bytes),ct);
    }

    private static async Task<IResult> Stage(Guid assignmentId,Guid attachmentId,ClaimsPrincipal p,PlatformDbContext db,
        TimeProvider clock,IHomeworkAttachmentStore? storage,NativeHomeworkAssignment first,Intake intake,CancellationToken ct)
    {
        var w=first.WorkspaceId;
        var reference=new HomeworkAttachmentObject(w,assignmentId,attachmentId,intake.FileName,intake.ContentType,
            intake.Bytes.Length,HomeworkAttachmentBinary.Digest(intake.Bytes));
        // Durable reservation precedes S3. All accounted reservations remain
        // charged even when transport or confirmation is uncertain.
        await using(var tx=await db.Database.BeginTransactionAsync(ct))
        {
            await NativeHomeworkRubricStore.LockNativeRequest(db,w,assignmentId,ct);
            var scope=await NativeHomeworkAttachmentStore.LockStudent(db,p,assignmentId,clock,ct);
            if(scope.Assignment is not {} a)return Error(scope.Status,"not_found");
            if(a.SubmissionId.HasValue)return Error(409,"attachment_submission_sealed");
            await NativeHomeworkAttachmentStore.LockQuota(db,w,ct);
            var prior=await NativeHomeworkAttachmentStore.Read(db,w,assignmentId,attachmentId,ct);
            if(prior is not null)
            {
                if(!prior.Belongs(a)||prior.Object()!=reference||prior.State is "removed" or "sealed")
                    return Error(409,"attachment_conflict");
                if(prior.State=="staged")
                {
                    await tx.CommitAsync(ct);
                    return Results.Ok(Envelope(a,prior,storage));
                }
            }
            else
            {
                if(await NativeHomeworkAttachmentStore.Active(db,w,assignmentId,ct) is not null||
                    await NativeHomeworkAttachmentStore.OtherAssignmentHasId(db,w,assignmentId,attachmentId,ct))
                    return Error(409,"attachment_conflict");
                if(storage?.WritesTo(w)!=true)return Error(503,"attachment_storage_unavailable");
                if(!await NativeHomeworkAttachmentStore.WithinQuota(db,w,assignmentId,reference.SizeBytes,ct))
                    return Error(409,"attachment_quota");
                if(await NativeHomeworkAttachmentStore.Reserve(db,a,reference,clock.GetUtcNow(),ct)!=1)
                    throw new InvalidOperationException("Homework attachment reservation missing.");
            }
            if(storage?.WritesTo(w)!=true)return Error(503,"attachment_storage_unavailable");
            await tx.CommitAsync(ct);
        }
        var result=await storage!.PutVerifiedAsync(reference,intake.Bytes,ct);
        if(result!=HomeworkAttachmentWrite.Verified)
            return Error(result==HomeworkAttachmentWrite.Conflict?409:503,
                result==HomeworkAttachmentWrite.Conflict?"attachment_conflict":"attachment_storage_unavailable");
        // Never hold permission/quota/database locks across S3 and never
        // claim success if the owning student's grant changed during upload.
        await using(var tx=await db.Database.BeginTransactionAsync(ct))
        {
            await NativeHomeworkRubricStore.LockNativeRequest(db,w,assignmentId,ct);
            var scope=await NativeHomeworkAttachmentStore.LockStudent(db,p,assignmentId,clock,ct);
            if(scope.Assignment is not {} a)return Error(scope.Status,"not_found");
            if(a.SubmissionId.HasValue)return Error(409,"attachment_submission_sealed");
            var row=await NativeHomeworkAttachmentStore.Read(db,w,assignmentId,attachmentId,ct);
            if(row is null||!row.Belongs(a)||row.Object()!=reference||row.State is "removed" or "sealed")
                return Error(409,"attachment_conflict");
            if(row.State=="staged")
            {
                await tx.CommitAsync(ct);
                return Results.Ok(Envelope(a,row,storage));
            }
            if(await NativeHomeworkAttachmentStore.MarkStaged(db,row,clock.GetUtcNow(),ct)!=1)
                throw new InvalidOperationException("Homework attachment could not confirm one reserved file.");
            row=row with{State="staged"};
            await tx.CommitAsync(ct);
            return Results.Json(Envelope(a,row,storage),statusCode:201);
        }
    }

    private static async Task<IResult> Remove(Guid assignmentId,Guid attachmentId,HttpContext http,ClaimsPrincipal p,
        PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        if(!NativeHomeworkAttachmentStore.Identity(p,out var w,out _,out _))return Results.Unauthorized();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await NativeHomeworkRubricStore.LockNativeRequest(db,w,assignmentId,ct);
        var scope=await NativeHomeworkAttachmentStore.LockStudent(db,p,assignmentId,clock,ct);
        if(scope.Assignment is not {} a)return Error(scope.Status,"not_found");
        if(a.SubmissionId.HasValue)return Error(409,"attachment_submission_sealed");
        var row=await NativeHomeworkAttachmentStore.Read(db,w,assignmentId,attachmentId,ct);
        if(row is null||!row.Belongs(a))return Error(404,"not_found");
        if(row.State=="sealed")return Error(409,"attachment_submission_sealed");
        if(row.State!="removed"&&await NativeHomeworkAttachmentStore.Remove(db,row,clock.GetUtcNow(),ct)!=1)
            throw new InvalidOperationException("Homework attachment tombstone missing.");
        var active=await NativeHomeworkAttachmentStore.Active(db,w,assignmentId,ct);
        await tx.CommitAsync(ct);
        return Results.Ok(Envelope(a,active,Storage(http)));
    }

    private static async Task<IResult> StudentContent(Guid assignmentId,Guid attachmentId,HttpContext http,ClaimsPrincipal p,
        PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        var initial=await StudentScope(p,assignmentId,attachmentId,db,clock,ct);
        if(initial.Assignment is null)return Error(initial.Status,"not_found");
        if(initial.Attachment is not {State:"staged" or "sealed"} row)return Error(404,"not_found");
        return await ReadProtected(http,row,async()=>{
            var current=await StudentScope(p,assignmentId,attachmentId,db,clock,ct);
            return (current.Status,current.Attachment);
        },ct);
    }

    private static async Task<IResult> TeacherContent(Guid assignmentId,Guid attachmentId,HttpContext http,ClaimsPrincipal p,
        PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        var initial=await TeacherScope(p,assignmentId,attachmentId,db,authorization,clock,ct);
        if(initial.Assignment is null)return Error(initial.Status,"not_found");
        if(initial.Attachment is not {State:"sealed"} row)return Error(404,"not_found");
        return await ReadProtected(http,row,async()=>{
            var current=await TeacherScope(p,assignmentId,attachmentId,db,authorization,clock,ct);
            return (current.Status,current.Attachment);
        },ct);
    }

    private static async Task<IResult> ReadProtected(HttpContext http,NativeHomeworkAttachmentStore.Row row,
        Func<Task<(int Status,NativeHomeworkAttachmentStore.Row? Row)>> recheck,CancellationToken ct)
    {
        var storage=Storage(http);
        if(storage is null)return Error(503,"attachment_storage_unavailable");
        var bytes=await storage.ReadVerifiedAsync(row.Object(),ct);
        var current=await recheck();
        if(current.Row is null||current.Row.State is not ("staged" or "sealed")||
            current.Row.Object()!=row.Object())return Error(current.Status==200?404:current.Status,"not_found");
        if(bytes is null||!HomeworkAttachmentBinary.Matches(row.Object(),bytes))
            return Error(503,"attachment_storage_unavailable");
        // Never render untrusted PDF in app origin; attachment disposition and
        // a sandboxed response. Trusted cabinet may make a temporary Blob.
        http.Response.Headers["Content-Security-Policy"]="default-src 'none'; sandbox";
        return Results.File(bytes,row.ContentType,row.FileName,enableRangeProcessing:false);
    }
}
