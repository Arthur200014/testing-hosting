using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Billing;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Pull-based in-app inbox: due occurrences are derived from authoritative,
// currently authorized sources every time the visible teacher cabinet polls.
// Persist only recipient read acknowledgments. No scheduler sending duplicate
// notifications, no cached confidential summaries, no external messages.
internal static class TeacherReminderEndpoints
{
    private sealed record Flags(bool LessonReminders,bool OverdueInvoiceReminders);
    internal sealed record LessonRow(Guid SourceId,string Title,DateTimeOffset ScheduledAt,string ClassKind,Guid ClassId);
    private sealed record Receipt(string Id,DateTimeOffset ReadAt);
    private sealed record Item(string Id,string Kind,Guid SourceId,string Title,DateTimeOffset? ScheduledAt,DateOnly? DueOn,
        DateTimeOffset? ReadAt,string? ClassKind,Guid? ClassId);
    public sealed record ReadRequest(string? Kind,Guid SourceId);
    private static Guid Workspace(ClaimsPrincipal p)=>Guid.Parse(p.FindFirstValue("workspace_id")!);
    private static Guid Membership(ClaimsPrincipal p)=>Guid.Parse(p.FindFirstValue("membership_id")!);

    internal static void Map(WebApplication app)
    {
        var routes=app.MapGroup("/api/v1/teacher/reminders").RequireAuthorization("teacher")
            .WithMetadata(RestrictedAccessPilot.Covered)
            .AddEndpointFilter((context,next)=>{
                context.HttpContext.Response.Headers.CacheControl="no-store";
                return next(context);
            });
        routes.MapGet("",List);
        routes.MapPut("/{id}/read",MarkRead).WithMetadata(new RequestSizeLimitAttribute(1024));
    }

    private static async Task<Flags> ReadFlags(PlatformDbContext db,Guid membership,CancellationToken ct)=>
        await db.Database.SqlQuery<Flags>($"""
            SELECT "LessonReminders", "OverdueInvoiceReminders" FROM platform."TeacherWorkspaceSettings"
            WHERE "MembershipId"={membership}
            """).SingleOrDefaultAsync(ct)??new(false,false);

    internal static Task<List<LessonRow>> Upcoming(PlatformDbContext db,ClaimsPrincipal p,DateTimeOffset now,
        int take,CancellationToken ct,Guid? sourceId=null, DateTimeOffset? through=null, bool onlyUnmarked=false)
    {
        var horizon=through??now.AddMinutes(TeacherReminderPolicy.LeadMinutes);
        var workspace=Workspace(p);
        var pupils=db.WorkspaceStudentMemberships.AsNoTracking().Where(m=>m.WorkspaceId==workspace&&
            m.IsActive&&m.Student.IsActive&&m.Program.IsActive);
        // Upcoming persisted lessons only. TeacherScheduleRule is recurring
        // availability, not an actual attendance/lesson event; don't invent a
        // scheduled lesson or duplicate an already materialized occurrence.
        // The authorized class join below is the same strict class-grant
        // source as TeacherEducationalScope, with exact active participant
        // checks (including owners) and the bounded current time window.
        var lessons=db.Lessons.AsNoTracking().Where(l=>l.WorkspaceId==workspace&&l.CompletedAt==null&&
            l.LessonAt>now&&l.LessonAt<=horizon&&l.Participants.Any()&&
            !l.Participants.Any(part=>!pupils.Any(m=>m.Id==part.MembershipId&&m.WorkspaceId==part.WorkspaceId&&
                m.StudentId==part.StudentId&&m.ProgramId==part.ProgramId)));
        if(sourceId.HasValue)lessons=lessons.Where(l=>l.Id==sourceId.Value);
        // External reminders use the same authoritative upcoming projection,
        // with the student cabinet's stricter unmarked-attendance requirement.
        if(onlyUnmarked)lessons=lessons.Where(l=>!l.Participants.Any(p=>p.AttendanceStatus!="Unknown"));
        var classes=ClassResourceAccess.AssignedVisible(p,"teacher",db);
        var individuals=from l in lessons join c in classes.Individual
            on new{l.WorkspaceId,ClassId=l.IndividualClassId} equals new{c.WorkspaceId,ClassId=(Guid?)c.Id}
            where l.GroupClassId==null&&!l.Participants.Any(part=>part.StudentId!=c.StudentId||part.MembershipId!=c.StudentMembershipId)
            select new {SourceId=l.Id,c.Title,ScheduledAt=l.LessonAt,ClassKind="individual",ClassId=c.Id};
        var groups=from l in lessons join c in classes.Groups
            on new{l.WorkspaceId,ClassId=l.GroupClassId} equals new{c.WorkspaceId,ClassId=(Guid?)c.Id}
            where l.IndividualClassId==null&&!l.Participants.Any(part=>!c.Members.Any(m=>m.WorkspaceId==part.WorkspaceId&&
                m.MembershipId==part.MembershipId&&m.StudentId==part.StudentId&&m.IsApproved))
            select new {SourceId=l.Id,c.Title,ScheduledAt=l.LessonAt,ClassKind="group",ClassId=c.Id};
        return individuals.Concat(groups).OrderBy(l=>l.ScheduledAt).ThenBy(l=>l.SourceId).Take(take)
            .Select(x=>new LessonRow(x.SourceId,x.Title,x.ScheduledAt,x.ClassKind,x.ClassId)).ToListAsync(ct);
    }

    private static IQueryable<TuitionLedgerEndpoints.Invoice> Overdue(PlatformDbContext db,Guid workspace,DateTimeOffset now)
    {
        // Paid total and overdue predicate match the existing tuition ledger.
        // Finance permission is independent of assigned class permission and
        // checked before this query, including in otherwise legacy workspaces.
        var day=TeacherReminderPolicy.MoscowDay(now);
        return TuitionLedgerEndpoints.Invoices(db,workspace).Where(i=>i.CancelledAt==null&&i.DueOn<day&&i.Amount>i.Paid);
    }

    private static Item View(ClaimsPrincipal p,LessonRow row)=>new(
        TeacherReminderPolicy.Id(Workspace(p),Membership(p),TeacherReminderPolicy.Lesson,row.SourceId,row.ScheduledAt,null,row.ClassId),
        TeacherReminderPolicy.Lesson,row.SourceId,row.Title,row.ScheduledAt,null,null,row.ClassKind,row.ClassId);
    private static Item View(ClaimsPrincipal p,TuitionLedgerEndpoints.Invoice row)=>new(
        TeacherReminderPolicy.Id(Workspace(p),Membership(p),TeacherReminderPolicy.OverdueInvoice,row.Id,null,row.DueOn),
        TeacherReminderPolicy.OverdueInvoice,row.Id,row.StudentName,null,row.DueOn,null,null,null);

    private static async Task<IResult> List(int? offset,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,
        IAuthorizationService authorization,CancellationToken ct)
    {
        var start=offset??0;
        if(start is <0 or >TeacherReminderPolicy.MaximumOffset)return Results.BadRequest();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        // Fence the short read against class/finance grant/revoke. Independent
        // polls can overlap. No lock is held across the response network write.
        await WorkspaceAccessEndpoints.LockReadsAsync(db,ct);
        if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock))return Results.Forbid();
        var now=clock.GetUtcNow();
        var flags=await ReadFlags(db,Membership(p),ct);
        var finance=await TeacherFinanceShadowEndpoints.Allowed(p,db,false,ct);
        var take=start+TeacherReminderPolicy.PageSize+1;
        var due=new List<Item>();
        if(flags.LessonReminders)
        {
            var rows=await Upcoming(db,p,now,take,ct);
            due.AddRange(rows.Select(row=>View(p,row)));
        }
        // Upcoming lessons first, then oldest still-outstanding invoices.
        // Each source query is independently bounded; only visible page's
        // receipt IDs are read, never an unbounded history of acknowledgments.
        if(flags.OverdueInvoiceReminders&&finance&&due.Count<take)
        {
            var rows=await Overdue(db,Workspace(p),now).OrderBy(i=>i.DueOn).ThenBy(i=>i.Id)
                .Take(take-due.Count).ToListAsync(ct);
            due.AddRange(rows.Select(row=>View(p,row)));
        }
        var page=due.Skip(start).Take(TeacherReminderPolicy.PageSize).ToArray();
        if(page.Length>0)
        {
            var ids=page.Select(item=>item.Id).ToArray();
            var receipts=await db.Database.SqlQuery<Receipt>($"""
                SELECT reminder_id AS "Id", read_at AS "ReadAt" FROM platform."TeacherReminderReads"
                WHERE workspace_id={Workspace(p)} AND membership_id={Membership(p)} AND reminder_id=ANY({ids})
                """).ToListAsync(ct);
            var byId=receipts.ToDictionary(r=>r.Id,r=>r.ReadAt,StringComparer.Ordinal);
            page=page.Select(item=>byId.TryGetValue(item.Id,out var read)?item with {ReadAt=read}:item).ToArray();
        }
        await tx.CommitAsync(ct);
        return Results.Ok(new{items=page,nextOffset=due.Count>start+TeacherReminderPolicy.PageSize&&
            start+TeacherReminderPolicy.PageSize<=TeacherReminderPolicy.MaximumOffset?(int?)(start+TeacherReminderPolicy.PageSize):null,
            flags.LessonReminders,flags.OverdueInvoiceReminders,financeAvailable=finance});
    }

    private static async Task<IResult> MarkRead(string id,ReadRequest request,ClaimsPrincipal p,PlatformDbContext db,
        TimeProvider clock,IAuthorizationService authorization,CancellationToken ct)
    {
        if(!TeacherReminderPolicy.ValidId(id)||request.SourceId==Guid.Empty||
            request.Kind is not (TeacherReminderPolicy.Lesson or TeacherReminderPolicy.OverdueInvoice))
            return Results.BadRequest();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock))return Results.Forbid();
        var now=clock.GetUtcNow();
        var flags=await ReadFlags(db,Membership(p),ct);
        Item? item=null;
        if(request.Kind==TeacherReminderPolicy.Lesson&&flags.LessonReminders)
        {
            var lesson=(await Upcoming(db,p,now,1,ct,request.SourceId)).SingleOrDefault();
            if(lesson is not null)item=View(p,lesson);
        }
        else if(request.Kind==TeacherReminderPolicy.OverdueInvoice&&flags.OverdueInvoiceReminders&&
            await TeacherFinanceShadowEndpoints.Allowed(p,db,false,ct))
        {
            var invoice=await Overdue(db,Workspace(p),now).SingleOrDefaultAsync(i=>i.Id==request.SourceId,ct);
            if(invoice is not null)item=View(p,invoice);
        }
        // Old occurrence, another recipient, revoked class/finance permission,
        // paid/cancelled or now-expired source all fail alike. A retry never
        // resurrects a hidden item or writes an acknowledgment for an outsider.
        if(item is null||item.Id!=id)return Results.NotFound();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TeacherReminderReads" (workspace_id,membership_id,reminder_id,kind,source_id,read_at)
            VALUES ({Workspace(p)},{Membership(p)},{id},{item.Kind},{item.SourceId},{now})
            ON CONFLICT (workspace_id,membership_id,reminder_id) DO NOTHING
            """,ct);
        await tx.CommitAsync(ct);
        return Results.NoContent();
    }
}
