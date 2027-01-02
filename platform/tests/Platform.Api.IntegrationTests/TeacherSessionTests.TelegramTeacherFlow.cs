using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Telegram;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task TelegramTeacherDialogAndQuickInviteReuseRealWorkspaceAndTransaction()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Explicit disposable DB required.");
        await ResetAsync(factory);
        using var owner=factory.CreateClient();
        using var other=factory.CreateClient();
        var (workspace,program)=await QuickTeacher(owner,"telegram-teacher-test");
        var (_,foreignProgram)=await QuickTeacher(other,"telegram-teacher-other");
        var token=owner.DefaultRequestHeaders.Authorization!.Parameter!;
        var foreignToken=other.DefaultRequestHeaders.Authorization!.Parameter!;
        var principal=new ClaimsPrincipal(new ClaimsIdentity(new JwtSecurityTokenHandler().ReadJwtToken(token).Claims,"Telegram"));
        var foreign=new ClaimsPrincipal(new ClaimsIdentity(new JwtSecurityTokenHandler().ReadJwtToken(foreignToken).Claims,"Telegram"));
        var membership=Guid.Parse(principal.FindFirstValue("membership_id")!);
        var actor=Guid.Parse(principal.FindFirstValue("sub")!);
        var session=Guid.Parse(principal.FindFirstValue("jti")!);
        using var created=await owner.PostAsJsonAsync("/api/v1/teacher/groups",new TeacherCreateGroupRequest(Guid.NewGuid(),"Telegram QA group"));
        Assert.Equal(HttpStatusCode.Created,created.StatusCode);
        var group=(await created.Content.ReadFromJsonAsync<TeacherGroupClassView>())!;
        string code;
        const long syntheticId=827000300123;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var flows=scope.ServiceProvider.GetRequiredService<TelegramTeacherFlow>();
            var invite=scope.ServiceProvider.GetRequiredService<StudentInvitations>();
            await using var tx=await db.Database.BeginTransactionAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TelegramAccountLinks"
                    (telegram_user_id,oidc_subject,role,account_id,membership_id,workspace_id,teacher_membership_id,created_at,bot_session_id,bot_workspace_role)
                VALUES ({syntheticId},{"synthetic-teacher-test"} ,'teacher',{actor},{membership},{workspace},{membership},clock_timestamp(),{session},'owner')
                """);
            var state=TelegramTeacherDialog.Start("invite-select",group.Id,"group",group.Revision.ToString());
            await flows.PutAsync(syntheticId,principal,state,CancellationToken.None);
            Assert.Equal(state,await flows.ReadAsync(syntheticId,principal,CancellationToken.None));
            Assert.Null(await flows.ReadAsync(syntheticId,foreign,CancellationToken.None));
            var wrongSession=new ClaimsPrincipal(new ClaimsIdentity(principal.Claims.Where(c=>c.Type!="jti").Append(new Claim("jti",Guid.NewGuid().ToString())),"Telegram"));
            Assert.Null(await flows.ReadAsync(syntheticId,wrongSession,CancellationToken.None));
            var denied=await invite.IssueFromTelegramAsync(foreign,group.Id,true,new(group.Revision,true,foreignProgram),CancellationToken.None);
            Assert.Equal(404,Assert.IsAssignableFrom<IStatusCodeHttpResult>(denied).StatusCode);
            // The group writer rotates first; program rejection must undo that
            // write even though the outer bot inbox transaction is retained.
            var bad=await invite.IssueFromTelegramAsync(principal,group.Id,true,new(group.Revision,true,foreignProgram),CancellationToken.None);
            Assert.Equal(409,Assert.IsAssignableFrom<IStatusCodeHttpResult>(bad).StatusCode);
            var unrotated=await db.TeacherGroupClasses.AsNoTracking().SingleAsync(g=>g.Id==group.Id);
            Assert.Equal(group.Revision,unrotated.Revision);
            Assert.Null(unrotated.InvitationCodeHash);
            var good=await invite.IssueFromTelegramAsync(principal,group.Id,true,new(group.Revision,true,program),CancellationToken.None);
            Assert.Equal(200,Assert.IsAssignableFrom<IStatusCodeHttpResult>(good).StatusCode);
            var issued=Assert.IsType<ClassInviteIssueResponse>(Assert.IsAssignableFrom<IValueHttpResult>(good).Value);
            code=issued.Code;
            var latest=await db.TeacherGroupClasses.AsNoTracking().SingleAsync(g=>g.Id==group.Id);
            Assert.Equal(group.Revision+1,latest.Revision);
            Assert.Equal(32,latest.InvitationCodeHash!.Length);
            // An old/stale button cannot rotate a second time.
            var stale=await invite.IssueFromTelegramAsync(principal,group.Id,true,new(group.Revision,true,program),CancellationToken.None);
            Assert.Equal(409,Assert.IsAssignableFrom<IStatusCodeHttpResult>(stale).StatusCode);
            // Expiration removes the stored state, and account unlink cascades any new one.
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TelegramTeacherDialogs" SET expires_at=clock_timestamp()-interval '1 minute'
                WHERE telegram_user_id={syntheticId}
                """);
            Assert.Null(await flows.ReadAsync(syntheticId,principal,CancellationToken.None));
            await flows.PutAsync(syntheticId,principal,state,CancellationToken.None);
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."TelegramAccountLinks" WHERE telegram_user_id={syntheticId}""");
            Assert.Null(await flows.ReadAsync(syntheticId,principal,CancellationToken.None));
            await tx.CommitAsync();
        }
        // The shared invite generated through the bot service is accepted by
        // the normal public website preview, not a second bot-only code.
        using var pupil=factory.CreateClient();
        using var preview=await pupil.PostAsJsonAsync("/api/v1/student-invitations/preview",new{code});
        Assert.Equal(HttpStatusCode.OK,preview.StatusCode);
    }
}
