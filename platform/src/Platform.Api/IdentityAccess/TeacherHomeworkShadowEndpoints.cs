using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Same isolated route gate as the educational shadow API. No live consumer.
internal static class TeacherHomeworkShadowEndpoints
{
    public sealed record NativeRow(Guid Id,Guid MembershipId,Guid? IndividualClassId,Guid? GroupClassId,
        Guid? LessonId,string Title,string Prompt,DateTimeOffset DeadlineAt,string? Answer,
        DateTimeOffset? SubmittedAt,int? ScorePercent,string? TeacherFeedback);
    public sealed record ImportedRow(Guid Id,Guid MembershipId,string Name,string? LegacyLessonId,
        DateTimeOffset DeadlineAt,string Status,int? ScorePercent);
    public sealed record SubmissionRow(Guid Id,Guid AssignmentId,Guid MembershipId,int ScorePercent,
        DateTimeOffset CompletedAt,bool IsLate);

    internal static void Map(RouteGroupBuilder routes)
    {
        routes.MapGet("/native-homework",NativeList);
        routes.MapGet("/native-homework/{id:guid}",NativeDetail);
        routes.MapPost("/native-homework/grade",Grade);
        routes.MapGet("/imported-homework",ImportedList);
        routes.MapGet("/imported-homework/{id:guid}",ImportedDetail);
        routes.MapGet("/homework-submissions",SubmissionList);
        routes.MapGet("/homework-submissions/{id:guid}",SubmissionDetail);
    }

    private const int PageSize=100;
    private static IQueryable<NativeRow> NativeRows(IQueryable<NativeHomeworkAssignment> query,PlatformDbContext db) =>
        query.Select(a=>new NativeRow(a.Id,a.MembershipId,a.IndividualClassId,a.GroupClassId,a.LessonId,
            db.NativeHomeworkTasks.Where(t=>t.WorkspaceId==a.WorkspaceId && t.Id==a.TaskId && t.ProgramId==a.ProgramId)
                .Select(t=>t.Title).First(),
            db.NativeHomeworkTasks.Where(t=>t.WorkspaceId==a.WorkspaceId && t.Id==a.TaskId && t.ProgramId==a.ProgramId)
                .Select(t=>t.Prompt).First(),
            a.DeadlineAt,a.Answer,a.SubmittedAt,a.ScorePercent,a.TeacherFeedback));
    private static IQueryable<ImportedRow> ImportedRows(IQueryable<HomeworkAssignment> query) =>
        query.Select(a=>new ImportedRow(a.Id,a.MembershipId,a.Name,a.LegacyLessonId,a.DeadlineAt,a.Status,a.ScorePercent));
    private static IQueryable<SubmissionRow> SubmissionRows(IQueryable<HomeworkSubmission> query) =>
        query.Select(s=>new SubmissionRow(s.Id,s.AssignmentId,s.MembershipId,s.ScorePercent,s.CompletedAt,s.IsLate));

    private static async Task<IResult> NativeList(ClaimsPrincipal p,PlatformDbContext db,int? page,CancellationToken ct)
    {
        if(page is <0 or >10000)return Results.BadRequest();
        return Results.Ok(await NativeRows(new TeacherEducationalScope(p,db).NativeHomework()
            .OrderByDescending(a=>a.AssignedAt).ThenBy(a=>a.Id).Skip((page??0)*PageSize).Take(PageSize),db).ToArrayAsync(ct));
    }
    private static async Task<IResult> ImportedList(ClaimsPrincipal p,PlatformDbContext db,int? page,CancellationToken ct)
    {
        if(page is <0 or >10000)return Results.BadRequest();
        return Results.Ok(await ImportedRows(new TeacherEducationalScope(p,db).ImportedHomework()
            .OrderByDescending(a=>a.AssignedAt).ThenBy(a=>a.Id).Skip((page??0)*PageSize).Take(PageSize)).ToArrayAsync(ct));
    }
    private static async Task<IResult> SubmissionList(ClaimsPrincipal p,PlatformDbContext db,int? page,CancellationToken ct)
    {
        if(page is <0 or >10000)return Results.BadRequest();
        return Results.Ok(await SubmissionRows(new TeacherEducationalScope(p,db).ImportedSubmissions()
            .OrderByDescending(s=>s.CompletedAt).ThenBy(s=>s.Id).Skip((page??0)*PageSize).Take(PageSize)).ToArrayAsync(ct));
    }
    private static async Task<IResult> NativeDetail(Guid id,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct) =>
        await NativeRows(new TeacherEducationalScope(p,db).NativeHomework().Where(a=>a.Id==id),db).SingleOrDefaultAsync(ct)
            is {} row ? Results.Ok(row):Results.NotFound();
    private static async Task<IResult> ImportedDetail(Guid id,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct) =>
        await ImportedRows(new TeacherEducationalScope(p,db).ImportedHomework().Where(a=>a.Id==id)).SingleOrDefaultAsync(ct)
            is {} row ? Results.Ok(row):Results.NotFound();
    private static async Task<IResult> SubmissionDetail(Guid id,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct) =>
        await SubmissionRows(new TeacherEducationalScope(p,db).ImportedSubmissions().Where(a=>a.Id==id)).SingleOrDefaultAsync(ct)
            is {} row ? Results.Ok(row):Results.NotFound();
    private static async Task<IResult> Grade(GradeNativeAnswerRequest request,ClaimsPrincipal p,
        NativeHomeworkService homework,IAuthorizationService authorization,CancellationToken ct)
    {
        var (status,value)=await homework.GradeAssignedAsync(p,request,authorization,ct);
        return value is null ? Results.StatusCode(status):Results.Json(value,statusCode:status);
    }
}
