using System.Security.Claims;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests.VideoConferencing;

// Deliberately test-assembly-only. Never registered by Program or production configuration.
internal sealed class CallHttpFixture(
    ICallSessionStore store,
    IVideoProvider provider,
    IScopedVideoJoinProvider joinProvider) : IStartupFilter
{
    internal const string Prefix = "/__test/sa08";

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Map(Prefix, branch =>
        {
            branch.Use(async (http, invoke) =>
            {
                http.Response.Headers.CacheControl = "no-store";
                await invoke();
            });
            branch.UseRouting();
            branch.UseAuthentication();
            branch.UseAuthorization();
            branch.UseEndpoints(endpoints =>
            {
                var teachers = endpoints.MapGroup("/teacher").RequireAuthorization("teacher");
                var students = endpoints.MapGroup("/student").RequireAuthorization("student");
                teachers.MapPost("/lessons/{lessonId:guid}/sessions",
                    (Guid lessonId, CreateBody body, HttpContext http, PlatformDbContext db, CancellationToken ct) =>
                        RunAsync(http, db, async (calls, actor) =>
                        {
                            var created = await calls.CreateAsync(actor, new(lessonId, body.IdempotencyKey), ct);
                            return Results.Ok(new { created.Id, created.Generation, created.Scope.LessonBoardRoomKey });
                        }));
                foreach (var group in new[] { teachers, students })
                {
                    group.MapPost("/sessions/{id:guid}/join",
                        (Guid id, GenerationBody body, HttpContext http, PlatformDbContext db, CancellationToken ct) =>
                            RunAsync(http, db, async (calls, actor) =>
                            {
                                var credential = await calls.JoinAsync(actor, new(id, body.ExpectedGeneration), ct);
                                return Results.Ok(new { credential.Token, credential.ExpiresAt });
                            }));
                }

                teachers.MapPost("/sessions/{id:guid}/participants/{memberId:guid}/revoke",
                    (Guid id, Guid memberId, GenerationBody body, HttpContext http, PlatformDbContext db, CancellationToken ct) =>
                        RunAsync(http, db, async (calls, actor) =>
                        {
                            await calls.RevokeParticipantAsync(actor, new(id, body.ExpectedGeneration, memberId), ct);
                            return Results.NoContent();
                        }));
                teachers.MapPost("/sessions/{id:guid}/end",
                    (Guid id, GenerationBody body, HttpContext http, PlatformDbContext db, CancellationToken ct) =>
                        RunAsync(http, db, async (calls, actor) =>
                        {
                            var ended = await calls.EndAsync(actor, new(id, body.ExpectedGeneration), ct);
                            return Results.Ok(new { ended.Id, ended.EndedAt, ended.Scope.LessonBoardRoomKey });
                        }));
            });
        });
        next(app);
    };

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    private sealed record CreateBody(string IdempotencyKey);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    private sealed record GenerationBody(int ExpectedGeneration);

    private async Task<IResult> RunAsync(
        HttpContext http, PlatformDbContext db, Func<CallSessionCoordinator, CallActor, Task<IResult>> apply)
    {
        var principal = http.User;
        var role = principal.FindFirstValue("role") switch
        {
            "teacher" => VideoParticipantRole.Teacher,
            "student" => VideoParticipantRole.Student,
            _ => (VideoParticipantRole?)null
        };
        if (principal.Identity?.IsAuthenticated != true || role is null ||
            !Guid.TryParse(principal.FindFirstValue("workspace_id"), out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("membership_id"), out var member) || member == Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("sub"), out var user) || user == Guid.Empty)
        {
            return Results.Unauthorized();
        }

        var actor = new CallActor(workspace, member, role.Value);
        var calls = new CallSessionCoordinator(provider, joinProvider, store, new FixtureAccessPolicy(db, principal, actor, user));
        try
        {
            return await apply(calls, actor);
        }
        catch (Exception e) when (e is CallAccessDeniedException or CallSessionNotFoundException)
        {
            return Results.NotFound();
        }
        catch (Exception e) when (e is CallSessionConflictException or CallGenerationMismatchException)
        {
            return Results.Conflict();
        }
        catch (ArgumentException)
        {
            return Results.BadRequest();
        }
        catch (Exception e) when (e is VideoProviderUnavailableException or VideoProviderCapabilityException or InvalidJoinCredentialException)
        {
            return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
    }

    private sealed class FixtureAccessPolicy(PlatformDbContext db, ClaimsPrincipal principal, CallActor authenticated, Guid user)
        : ICallAccessPolicy
    {
        public Task<CallLessonScope?> ResolveAuthorizedCreateScopeAsync(CallActor actor, Guid lessonId, CancellationToken ct) =>
            actor.Role == VideoParticipantRole.Teacher ? ResolveAsync(actor, lessonId, ct) : Task.FromResult<CallLessonScope?>(null);

        public async Task<bool> CanJoinAsync(CallActor actor, CallSession session, CancellationToken ct) =>
            session.Scope == await ResolveAsync(actor, session.LessonId, ct);

        public Task<bool> CanManageAsync(CallActor actor, CallSession session, CancellationToken ct) =>
            actor.Role == VideoParticipantRole.Teacher ? CanJoinAsync(actor, session, ct) : Task.FromResult(false);

        public async Task<bool> CanRevokeParticipantAsync(CallActor actor, CallSession session, Guid memberId, CancellationToken ct) =>
            await CanManageAsync(actor, session, ct) &&
            await db.LessonParticipants.AnyAsync(p => p.WorkspaceId == session.WorkspaceId && p.LessonId == session.LessonId &&
                p.MembershipId == memberId && p.Membership.IsActive && p.Membership.StudentId == p.StudentId, ct);

        private async Task<CallLessonScope?> ResolveAsync(CallActor actor, Guid lessonId, CancellationToken ct)
        {
            if (actor != authenticated)
            {
                return null;
            }

            var role = actor.Role == VideoParticipantRole.Teacher ? "teacher" : "student";
            var restricted = role == "teacher" && await db.IsRestrictedTeacherAsync(principal, ct);
            var lessons = restricted
                ? new TeacherEducationalScope(principal, db).Lessons()
                : db.Lessons.AsNoTracking().Where(l => l.WorkspaceId == actor.WorkspaceId);
            var lesson = await lessons.SingleOrDefaultAsync(l => l.Id == lessonId &&
                (role == "teacher" || l.Participants.Any(p =>
                    p.WorkspaceId == actor.WorkspaceId && p.MembershipId == actor.MemberId && p.StudentId == user)), ct);
            var scope = lesson is null ? null : CallLessonScope.FromLesson(lesson, actor.WorkspaceId);
            if (scope is null)
            {
                return null;
            }

            var kind = scope.ClassKind == CallClassKind.Individual ? "individual" : "group";
            var visible = restricted
                ? await ClassResourceAccess.CanAccessAssignedAsync(principal, role, kind, scope.ClassId, db, ct)
                : await ClassResourceAccess.CanAccessAsync(principal, role, kind, scope.ClassId, db, ct);
            return visible ? scope : null;
        }
    }
}
