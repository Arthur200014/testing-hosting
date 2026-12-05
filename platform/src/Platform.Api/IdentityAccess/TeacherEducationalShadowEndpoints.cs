using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IdentityAccess;

// Isolated, read-only shadow API; mapped only by the existing environment+flag
// gate. Deliberately minimal projections, never raw entities or financial data.
// This does not enforce restricted mode on existing endpoints.
internal static class TeacherEducationalShadowEndpoints
{
    public sealed record PupilRow(Guid Id,string Name,string Program);
    public sealed record RuleRow(Guid Id,Guid? IndividualClassId,Guid? GroupClassId,
        int DaysMask,int StartMinute,int DurationMinutes,string TimeZoneId,bool IsActive);
    public sealed record LessonRow(Guid Id,Guid? IndividualClassId,Guid? GroupClassId,
        DateTimeOffset LessonAt,int ParticipantCount);

    internal static void Map(WebApplication app)
    {
        var routes=app.MapGroup("/api/v1/teacher/access-shadow").RequireAuthorization("teacher")
            .WithMetadata(RestrictedAccessPilot.Covered);
        routes.AddEndpointFilter((ctx,next)=>{
            ctx.HttpContext.Response.Headers.CacheControl="no-store";
            return next(ctx);
        });
        routes.MapGet("/pupils",Pupils);
        routes.MapGet("/pupils/{id:guid}",Pupil);
        routes.MapGet("/rules",Rules);
        routes.MapGet("/rules/{id:guid}",Rule);
        routes.MapGet("/lessons",Lessons);
        routes.MapGet("/lessons/{id:guid}",Lesson);
        TeacherHomeworkShadowEndpoints.Map(routes);
    }

    private static IQueryable<PupilRow> PupilRows(IQueryable<WorkspaceStudentMembership> query) =>
        query.Select(x=>new PupilRow(x.Id,x.Student.DisplayName,x.Program.Code));
    private static IQueryable<RuleRow> RuleRows(IQueryable<TeacherScheduleRule> query) =>
        query.Select(x=>new RuleRow(x.Id,x.IndividualClassId,x.GroupClassId,
            x.DaysMask,x.StartMinute,x.DurationMinutes,x.TimeZoneId,x.IsActive));
    private static IQueryable<LessonRow> LessonRows(IQueryable<Lesson> query) =>
        query.Select(x=>new LessonRow(x.Id,x.IndividualClassId,x.GroupClassId,
            x.LessonAt,x.Participants.Count));

    // Bounded deterministic pages; direct detail uses exactly the same scope.
    private const int PageSize=100;
    private static async Task<IResult> Pupils(ClaimsPrincipal p,PlatformDbContext db,int? page,CancellationToken ct)
    {
        if(page is <0 or >10000)return Results.BadRequest();
        return Results.Ok(await PupilRows(new TeacherEducationalScope(p,db).Pupils().OrderBy(x=>x.Student.DisplayName).ThenBy(x=>x.Id)
            .Skip((page??0)*PageSize).Take(PageSize)).ToArrayAsync(ct));
    }
    private static async Task<IResult> Rules(ClaimsPrincipal p,PlatformDbContext db,int? page,CancellationToken ct)
    {
        if(page is <0 or >10000)return Results.BadRequest();
        return Results.Ok(await RuleRows(new TeacherEducationalScope(p,db).Rules().OrderBy(x=>x.Id)
            .Skip((page??0)*PageSize).Take(PageSize)).ToArrayAsync(ct));
    }
    private static async Task<IResult> Lessons(ClaimsPrincipal p,PlatformDbContext db,int? page,CancellationToken ct)
    {
        if(page is <0 or >10000)return Results.BadRequest();
        return Results.Ok(await LessonRows(new TeacherEducationalScope(p,db).Lessons().OrderByDescending(x=>x.LessonAt).ThenBy(x=>x.Id)
            .Skip((page??0)*PageSize).Take(PageSize)).ToArrayAsync(ct));
    }
    private static async Task<IResult> Pupil(Guid id,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct) =>
        await PupilRows(new TeacherEducationalScope(p,db).Pupils().Where(x=>x.Id==id)).SingleOrDefaultAsync(ct) is {} row ? Results.Ok(row):Results.NotFound();
    private static async Task<IResult> Rule(Guid id,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct) =>
        await RuleRows(new TeacherEducationalScope(p,db).Rules().Where(x=>x.Id==id)).SingleOrDefaultAsync(ct) is {} row ? Results.Ok(row):Results.NotFound();
    private static async Task<IResult> Lesson(Guid id,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct) =>
        await LessonRows(new TeacherEducationalScope(p,db).Lessons().Where(x=>x.Id==id)).SingleOrDefaultAsync(ct) is {} row ? Results.Ok(row):Results.NotFound();
}
