using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Studio;

internal static partial class StudioCompositionEndpoints
{
    private const int SaveCompositionBodyLimit = StudioLessonDefinition.MaximumInputBytes + 1024;
    private static void MapProvenance(RouteGroupBuilder routes)
    {
        routes.MapPut("/{lessonId:guid}/draft", SaveComposition)
            .WithMetadata(new RequestSizeLimitAttribute(SaveCompositionBodyLimit)).RequireRateLimiting("sa10-studio-writes");
        routes.MapGet("/{lessonId:guid}/draft/{revision:int:min(1)}", DraftProvenance);
        routes.MapGet("/{lessonId:guid}/versions/{version:int:min(1)}", VersionProvenance);
    }

    internal sealed record SaveCompositionRequest(int ExpectedRevision, JsonElement Definition,
        string ExpectedDocumentSha256, StudioCompositionPlan Plan);
    internal static SaveCompositionRequest? ParseSaveComposition(byte[] bytes)
    {
        try
        {
            using var payload=JsonDocument.Parse(bytes,new JsonDocumentOptions { MaxDepth=14 });
            var root=payload.RootElement;
            if (!StudioLessonDefinition.Shape(root,"expectedRevision","definition","expectedDocumentSha256","reviewed") ||
                !StudioLessonDefinition.Integer(root.GetProperty("expectedRevision"),0,int.MaxValue,out var expected) ||
                !StudioLessonDefinition.Digest(root.GetProperty("expectedDocumentSha256")) ||
                root.GetProperty("reviewed").ValueKind != JsonValueKind.True) return null;
            var definition=root.GetProperty("definition");
            if (!StudioLessonDefinition.TryRead(Encoding.UTF8.GetBytes(definition.GetRawText()),out var plan,out _)) return null;
            return new(expected,definition.Clone(),root.GetProperty("expectedDocumentSha256").GetString()!,plan!);
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or ArgumentException) { return null; }
    }

    private static IResult AbsentReceipt() => Error(404,"composition_provenance_unavailable");
    private static IResult RevisionConflict(int revision) => Results.Conflict(new { code="revision_conflict", currentRevision=revision });

    private static async Task<IResult> SaveComposition(Guid lessonId,HttpRequest http,ClaimsPrincipal p,PlatformDbContext db,
        TeacherFileService files,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor || PracticeActor.From(p) is not { } practice ||
            practice.Role!="teacher" || actor.Workspace!=practice.Workspace || actor.Membership!=practice.Membership) return Results.Forbid();
        if (lessonId == Guid.Empty) return Error(400,"invalid_request");
        var body=await ReadBody(http,SaveCompositionBodyLimit,ct);
        if (body.Error is { } e) return e;
        if (ParseSaveComposition(body.Bytes!) is not { } request) return Error(400,"invalid_request");
        if(await StudioSchemaReadiness.Provenance(db,ct)!=StudioSchemaReadiness.State.Ready)
            return Error(503,"composition_schema_unavailable");
        // Resolve authorized files outside a database transaction: the native S3
        // reader may open an identity recheck transaction. Then fence all source
        // metadata and writes in the actual native lesson transaction.
        var result=await CompileAuthorized(request.Plan,p,actor,practice,db,files,authorization,ct,allowHistoricalReplay:true);
        if (result.Result is not { } compiled) return CompileFailure(result.Issue!);
        if (compiled.DocumentSha256 != request.ExpectedDocumentSha256) return Error(409,"composition_changed");
        var definition=StudioDocument.CanonicalJson(request.Definition);
        var document=StudioDocument.CanonicalJson(compiled.Document);
        var title=compiled.Document.GetProperty("title").GetString()!;
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockReadsAsync(db,ct);
        if (!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock)) return Results.Forbid();
        if (request.ExpectedRevision==0) await StudioLessonStore.LockWorkspaceCreate(db,actor,ct);
        // The new sourced save is creator-only even for workspace owners:
        // never implicitly share the owner's selected private source with the
        // creator of another lesson. Existing native owner editing is unchanged.
        var ownLesson=actor with { Owner=false };
        var stored=await StudioLessonStore.Read(db,ownLesson,lessonId,true,ct);
        if (compiled.SourcePins.Any(x=>x.Kind is "private-source" or StudioLessonDefinition.PdfTranscriptKind)) await TeacherMaterialManagement.LockAsync(db,actor.Workspace,ct);
        if (!await RecheckPins(compiled.SourcePins,p,actor,db,ct)) return Error(404,"source_unavailable");
        var now=clock.GetUtcNow();
        Task<bool> Selectable()=>PracticeCatalogSuppression.IsSelectable(db,actor.Workspace,compiled.SourcePins.Where(x=>x.Kind=="practice-task").Select(x=>x.SourceId),ct,fenceWrite:true);
        if (stored is null)
        {
            if (request.ExpectedRevision!=0) return Results.NotFound();
            if(!await Selectable())return Error(404,"source_unavailable");
            if (await StudioLessonStore.Count(db,actor,ct)>=StudioLessonStore.LessonLimit) return Error(409,"lesson_limit");
            if (await StudioLessonStore.Insert(db,actor,lessonId,title,document,now,ct)!=1) return Results.NotFound();
            if (await StudioCompositionProvenanceStore.Insert(db,actor,lessonId,1,definition,compiled,now,ct)!=1)
                throw new InvalidOperationException("Composition provenance was not written.");
            await tx.CommitAsync(ct);
            return Results.Created($"/api/v1/teacher/studio/lessons/{lessonId:D}",
                new StudioLessonDetail(lessonId,title,1,null,now,compiled.Document));
        }
        if ((stored.DraftRevision==request.ExpectedRevision || stored.DraftRevision==(long)request.ExpectedRevision+1) &&
            await StudioLessonStore.IsSame(db,ownLesson,lessonId,document,ct))
        {
            // No retroactive receipt on an identical manual/old published draft,
            // nor overwriting a receipt with another definition producing same pixels.
            var old=await StudioCompositionProvenanceStore.Read(db,actor,lessonId,stored.DraftRevision,ct);
            return old is not null && old.Matches(compiled) ? Results.Ok(stored.ToDetail()) : Error(409,"composition_receipt_conflict");
        }
        if (stored.DraftRevision!=request.ExpectedRevision || stored.DraftRevision==int.MaxValue) return RevisionConflict(stored.DraftRevision);
        if(!await Selectable())return Error(404,"source_unavailable");
        if (await StudioCompositionProvenanceStore.Count(db,actor,lessonId,ct)>=StudioCompositionProvenanceStore.ReceiptLimit)
            return Error(409,"composition_receipt_limit");
        if (await StudioLessonStore.Update(db,ownLesson,lessonId,request.ExpectedRevision,title,document,now,ct)!=1)
            return RevisionConflict(stored.DraftRevision);
        var revision=request.ExpectedRevision+1;
        if (await StudioCompositionProvenanceStore.Insert(db,actor,lessonId,revision,definition,compiled,now,ct)!=1)
            throw new InvalidOperationException("Composition provenance was not written.");
        await tx.CommitAsync(ct);
        return Results.Ok(new StudioLessonDetail(lessonId,title,revision,stored.LatestVersion,now,compiled.Document));
    }

    private static async Task<IResult> DraftProvenance(Guid lessonId,int revision,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        var draft=await StudioLessonStore.Read(db,actor,lessonId,false,ct);
        if (draft is null || revision>draft.DraftRevision) return AbsentReceipt();
        if(await StudioSchemaReadiness.Provenance(db,ct)!=StudioSchemaReadiness.State.Ready)
            return Error(503,"composition_schema_unavailable");
        var row=await StudioCompositionProvenanceStore.Read(db,actor,lessonId,revision,ct);
        if (row is null || (draft.DraftRevision==revision && !row.MatchesDocument(draft.Json))) return AbsentReceipt();
        return Results.Ok(row.Response(null));
    }

    private static async Task<IResult> VersionProvenance(Guid lessonId,int version,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        var published=await StudioLessonStore.ReadVersion(db,actor,lessonId,version,ct);
        if (published is null) return AbsentReceipt();
        if(await StudioSchemaReadiness.Provenance(db,ct)!=StudioSchemaReadiness.State.Ready)
            return Error(503,"composition_schema_unavailable");
        var row=await StudioCompositionProvenanceStore.Read(db,actor,lessonId,published.SourceDraftRevision,ct);
        return row is not null && row.MatchesDocument(published.Json) ? Results.Ok(row.Response(version)) : AbsentReceipt();
    }
}
