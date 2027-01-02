using System.Globalization;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Billing;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Subscriptions;

namespace TestingHosting.Platform.Telegram;

internal sealed record TelegramNotice(string Kind, Guid SourceId, long Occurrence, string Text, string? TeacherView=null, string? TeacherLesson=null)
{
    internal string Key(TelegramNotificationRecipient r) => FormattableString.Invariant(
        $"{TelegramNotificationPreferences.Prefix}{r.TelegramUserId}:{r.LinkCreatedAt.UtcTicks}:{r.WorkspaceId:N}:{r.MembershipId:N}:{Kind}:{SourceId:N}:{Occurrence}");
    internal static bool TryParse(string key,out long user,out long generation,out Guid workspace,out Guid member,
        out string kind,out Guid source,out long occurrence)
    {
        user=generation=occurrence=0;workspace=member=source=Guid.Empty;kind="";
        if(!key.StartsWith(TelegramNotificationPreferences.Prefix,StringComparison.Ordinal))return false;
        var parts=key[TelegramNotificationPreferences.Prefix.Length..].Split(':');
        if(parts.Length!=7||!long.TryParse(parts[0],NumberStyles.None,CultureInfo.InvariantCulture,out user)||user<=0||
            !long.TryParse(parts[1],NumberStyles.None,CultureInfo.InvariantCulture,out generation)||generation<=0||
            !Guid.TryParseExact(parts[2],"N",out workspace)||workspace==Guid.Empty||
            !Guid.TryParseExact(parts[3],"N",out member)||member==Guid.Empty||
            !Guid.TryParseExact(parts[5],"N",out source)||source==Guid.Empty||
            !long.TryParse(parts[6],NumberStyles.None,CultureInfo.InvariantCulture,out occurrence)||occurrence<=0)return false;
        kind=parts[4];return kind is "lesson" or "lesson-canceled" or "lesson-rescheduled" or "native-new" or "native-due" or "native-submitted" or "native-graded" or
            "legacy-new" or "legacy-due" or "legacy-submitted" or "invoice" or "subscription" or "summary";
    }
}

/// <summary>Reconcile from persisted TAS authoritative facts (rather than a copy
/// of each domain event). Every key pins recipient/link and source occurrence.
/// The same source read is rerun immediately before Telegram delivery.</summary>
internal sealed class TelegramNotificationPlanner(PlatformDbContext db,TelegramNotificationPreferences prefs,
    ITelegramOutbox outbox,TelegramOptions options,TimeProvider clock):ITelegramNotificationOutboundPolicy
{
    private const int Page=100;
    private sealed record LessonChange(Guid EventId,Guid LessonId,string Kind,DateTimeOffset ScheduledAt,DateTimeOffset ChangedAt);
    private static DateTimeOffset Since(TelegramNotificationRecipient r,DateTimeOffset now) =>
        r.EnabledSince > now.AddHours(-24)?r.EnabledSince:now.AddHours(-24);
    internal static DateTimeOffset EndOfLocalDay(DateTimeOffset now,TimeZoneInfo zone)
    {
        var next=TimeZoneInfo.ConvertTime(now,zone).Date.AddDays(1);
        while(zone.IsInvalidTime(next))next=next.AddMinutes(1);
        return new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(next,zone),TimeSpan.Zero);
    }
    private static long LocalDay(DateTimeOffset now,TimeZoneInfo zone)=>DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now,zone).DateTime).DayNumber;
    private static DateTimeOffset Min(DateTimeOffset a,DateTimeOffset b)=>a<b?a:b;
    private static string Time(DateTimeOffset utc,TimeZoneInfo zone)=>TimeZoneInfo.ConvertTime(utc,zone).ToString("HH:mm",CultureInfo.InvariantCulture);
    private static string DateTimeLabel(DateTimeOffset utc,TimeZoneInfo zone)=>TimeZoneInfo.ConvertTime(utc,zone).ToString("dd.MM HH:mm",CultureInfo.InvariantCulture);

    internal async Task ReconcileAsync(long recipientId,CancellationToken ct)
    {
        if(!options.IsOperational)return;
        var now=clock.GetUtcNow();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockReadsAsync(db,ct);
        var r=await prefs.FindEnabledAsync(recipientId,ct);
        if(r is null||!Ready(r,now,out var zone))return;
        var p=await prefs.ActivePrincipalAsync(r,ct);
        if(p is null)return;
        var notices=await Candidates(r,p,now,zone,null,null,ct);
        foreach(var n in notices)
        {
            var baseUrl=options.PublicBaseUrl!+"/board-pilot/cabinet/";
            var url=r.Role=="teacher"?baseUrl+"teacher.html"+ (n.TeacherLesson is string lesson?"?tas-view=overview&tas-lesson="+lesson:
                n.TeacherView is string view?"?tas-view="+view:""):baseUrl+"student.html";
            var keyboard=new TelegramInlineKeyboard([new TelegramInlineButton("Открыть TAS",Url:url)]);
            await outbox.EnqueueAsync(r.TelegramUserId,n.Text,n.Key(r),keyboard,ct);
        }
        await tx.CommitAsync(ct);
    }
    private static bool Ready(TelegramNotificationRecipient r,DateTimeOffset now,out TimeZoneInfo zone)
    {
        zone=TimeZoneInfo.Utc;
        return r.Enabled&&r.Settings.IsValid()&&TelegramNotificationSettings.TryZone(r.Timezone,out zone)&&
            !r.Settings.InQuietHours(TelegramNotificationSettings.LocalMinute(now,zone));
    }
    public async Task<bool> CanSendAsync(long chatId,string key,CancellationToken ct)
    {
        // Other ordinary chat replies are not a scheduled external notification.
        if(!key.StartsWith(TelegramNotificationPreferences.Prefix,StringComparison.Ordinal))return true;
        if(!options.IsOperational||!TelegramNotice.TryParse(key,out var user,out var generation,out var workspace,out var member,
            out var kind,out var source,out var occurrence)||user!=chatId)return false;
        var now=clock.GetUtcNow();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockReadsAsync(db,ct);
        var r=await prefs.FindEnabledAsync(user,ct);
        if(r is null||r.LinkCreatedAt.UtcTicks!=generation||r.WorkspaceId!=workspace||r.MembershipId!=member||!Ready(r,now,out var zone))return false;
        var p=await prefs.ActivePrincipalAsync(r,ct);
        if(p is null)return false;
        var notices=await Candidates(r,p,now,zone,kind,source,ct);
        return notices.Any(n=>n.Kind==kind&&n.SourceId==source&&n.Occurrence==occurrence);
    }
    private async Task<List<TelegramNotice>> Candidates(TelegramNotificationRecipient r,ClaimsPrincipal p,DateTimeOffset now,
        TimeZoneInfo zone,string? onlyKind,Guid? onlySource,CancellationToken ct)
    {
        var result=new List<TelegramNotice>();
        bool Want(string kind)=>onlyKind is null||onlyKind==kind;
        var teacher=r.Role=="teacher";
        var lead=now.AddMinutes(r.LeadMinutes);
        var pupil=new StudentCabinetReadIdentity(r.WorkspaceId,r.MembershipId,r.AccountId);
        var teacherScope=teacher?new TeacherEducationalScope(p,db):null;
        if(r.Lessons&&Want("lesson"))
        {
            if(teacher)
            {
                var lessons=await TeacherReminderEndpoints.Upcoming(db,p,now,Page,ct,onlySource,lead,true);
                result.AddRange(lessons.Select(l=>new TelegramNotice("lesson",l.SourceId,l.ScheduledAt.UtcTicks,
                    $"Скоро занятие: {DateTimeLabel(l.ScheduledAt,zone)}.",TeacherLesson:l.SourceId.ToString("D"))));
            }
            else
            {
                var lessons=await StudentUpcomingLessonReader.ReadAsync(db,p,pupil,now,lead.AddTicks(10),now,ct);
                result.AddRange(lessons.Items.Where(l=>!onlySource.HasValue||l.LessonId==onlySource).Select(l=>
                    new TelegramNotice("lesson",l.LessonId,l.LessonAt.UtcTicks,$"Скоро занятие: {DateTimeLabel(l.LessonAt,zone)}. Открой TAS, чтобы присоединиться.")));
            }
        }
        if(!teacher&&r.Lessons&&(Want("lesson-canceled")||Want("lesson-rescheduled")))
        {
            var since=Since(r,now);
            var events=db.Database.SqlQuery<LessonChange>($"""
                SELECT event_id AS "EventId",lesson_id AS "LessonId",kind AS "Kind",scheduled_at AS "ScheduledAt",changed_at AS "ChangedAt"
                FROM platform."TelegramLessonNoticeEvents" WHERE telegram_user_id={r.TelegramUserId} AND workspace_id={r.WorkspaceId}
                    AND membership_id={r.MembershipId} AND link_created_at={r.LinkCreatedAt} AND changed_at>={since} AND changed_at<={now}
                """);
            if(onlySource.HasValue)events=events.Where(e=>e.EventId==onlySource.Value);
            if(onlyKind is not null)events=events.Where(e=>e.Kind==onlyKind);
            var (individual,groups)=ClassResourceAccess.StudentVisible(p,db);
            var rows=await events.Where(e=>db.LessonParticipants.Any(part=>part.LessonId==e.LessonId&&part.WorkspaceId==r.WorkspaceId&&
                part.MembershipId==r.MembershipId&&part.StudentId==r.AccountId&&part.ProgramId==part.Membership.ProgramId&&
                part.Lesson.CompletedAt==null&&part.Lesson.LessonAt==e.ScheduledAt&&
                ((e.Kind=="lesson-canceled"&&part.AttendanceStatus=="Canceled")||
                 (e.Kind=="lesson-rescheduled"&&part.AttendanceStatus=="Unknown"&&e.ScheduledAt>now))&&
                ((part.Lesson.IndividualClassId!=null&&part.Lesson.GroupClassId==null&&individual.Any(c=>c.Id==part.Lesson.IndividualClassId&&c.StudentId==r.AccountId))||
                 (part.Lesson.GroupClassId!=null&&part.Lesson.IndividualClassId==null&&groups.Any(g=>g.Id==part.Lesson.GroupClassId&&
                    g.Members.Any(m=>m.MembershipId==r.MembershipId&&m.StudentId==r.AccountId&&m.IsApproved))))))
                .OrderBy(e=>e.ChangedAt).Take(Page).ToListAsync(ct);
            result.AddRange(rows.Select(e=>new TelegramNotice(e.Kind,e.EventId,e.ChangedAt.UtcTicks,
                e.Kind=="lesson-canceled"?"Преподаватель отменил занятие. Проверь расписание в TAS.":
                $"Преподаватель перенёс занятие на {DateTimeLabel(e.ScheduledAt,zone)}.")));
        }
        if(r.Homework&&(onlyKind is null||onlyKind.StartsWith("native-",StringComparison.Ordinal)||onlyKind.StartsWith("legacy-",StringComparison.Ordinal)))
        {
            var since=Since(r,now);
            var owned=pupil.ActiveMemberships(db);
            var native=teacherScope?.NativeHomework()??StructuredHomeworkVisibility.StudentAssignments(db,
                db.NativeHomeworkAssignments.AsNoTracking().Where(a=>owned.Any(m=>m.WorkspaceId==a.WorkspaceId&&m.Id==a.MembershipId&&
                    m.StudentId==a.StudentId&&m.ProgramId==a.ProgramId)),pupil);
            var imported=teacherScope?.ImportedHomework()??db.HomeworkAssignments.AsNoTracking().Where(a=>owned.Any(m=>
                m.WorkspaceId==a.WorkspaceId&&m.Id==a.MembershipId&&m.StudentId==a.StudentId&&m.ProgramId==a.ProgramId));
            if(onlySource.HasValue){native=native.Where(a=>a.Id==onlySource.Value);imported=imported.Where(a=>a.Id==onlySource.Value);}
            if(teacher)
            {
                if(Want("native-submitted"))
                {
                    var rows=await native.Where(a=>a.SubmittedAt>=since&&a.SubmittedAt<=now&&a.GradedAt==null)
                        .OrderBy(a=>a.SubmittedAt).ThenBy(a=>a.Id).Take(Page).Select(a=>new {a.Id,a.SubmittedAt}).ToListAsync(ct);
                    result.AddRange(rows.Select(a=>new TelegramNotice("native-submitted",a.Id,a.SubmittedAt!.Value.UtcTicks,
                        "Сдана домашняя работа. Открой TAS для проверки.","homework")));
                }
                if(Want("legacy-submitted"))
                {
                    var rows=await imported.Where(a=>a.SubmittedAt>=since&&a.SubmittedAt<=now)
                        .OrderBy(a=>a.SubmittedAt).ThenBy(a=>a.Id).Take(Page).Select(a=>new {a.Id,a.SubmittedAt}).ToListAsync(ct);
                    result.AddRange(rows.Select(a=>new TelegramNotice("legacy-submitted",a.Id,a.SubmittedAt!.Value.UtcTicks,
                        "Получен результат домашней работы. Подробности в TAS.","homework")));
                }
            }
            else
            {
                if(Want("native-new"))
                {
                    var rows=await native.Where(a=>a.AssignedAt>=since&&a.AssignedAt<=now&&a.SubmittedAt==null&&a.DeadlineAt>now)
                        .OrderBy(a=>a.AssignedAt).ThenBy(a=>a.Id).Take(Page).Select(a=>new {a.Id,a.AssignedAt}).ToListAsync(ct);
                    result.AddRange(rows.Select(a=>new TelegramNotice("native-new",a.Id,a.AssignedAt.UtcTicks,"Тебе назначили новое домашнее задание.")));
                }
                if(Want("native-due"))
                {
                    var rows=await native.Where(a=>a.SubmittedAt==null&&a.DeadlineAt>now&&a.DeadlineAt<=now.AddHours(2))
                        .OrderBy(a=>a.DeadlineAt).ThenBy(a=>a.Id).Take(Page).Select(a=>new {a.Id,a.DeadlineAt}).ToListAsync(ct);
                    result.AddRange(rows.Select(a=>new TelegramNotice("native-due",a.Id,a.DeadlineAt.UtcTicks,
                        $"Срок сдачи домашнего задания приближается: {DateTimeLabel(a.DeadlineAt,zone)}.")));
                }
                if(Want("native-graded"))
                {
                    // Reuse the same protected reveal guard as the pupil cabinet.
                    var schema=await PracticeRevealGuard.LockStudy(db,r.WorkspaceId,r.MembershipId,ct);
                    var hidden=StructuredHomeworkVisibility.HiddenStudentAssignments(db,r.WorkspaceId,r.MembershipId,now,schema);
                    var rows=await native.Where(a=>a.GradedAt>=since&&a.GradedAt<=now&&!hidden.Any(id=>id==a.Id))
                        .OrderBy(a=>a.GradedAt).ThenBy(a=>a.Id).Take(Page).Select(a=>new {a.Id,a.GradedAt}).ToListAsync(ct);
                    result.AddRange(rows.Select(a=>new TelegramNotice("native-graded",a.Id,a.GradedAt!.Value.UtcTicks,
                        "Преподаватель проверил домашнюю работу. Результат доступен в TAS.")));
                }
                if(Want("legacy-new"))
                {
                    var rows=await imported.Where(a=>a.AssignedAt>=since&&a.AssignedAt<=now&&a.SubmittedAt==null&&a.Status=="assigned"&&a.DeadlineAt>now)
                        .OrderBy(a=>a.AssignedAt).ThenBy(a=>a.Id).Take(Page).Select(a=>new {a.Id,a.AssignedAt}).ToListAsync(ct);
                    result.AddRange(rows.Select(a=>new TelegramNotice("legacy-new",a.Id,a.AssignedAt.UtcTicks,"Тебе назначили новое домашнее задание.")));
                }
                if(Want("legacy-due"))
                {
                    var rows=await imported.Where(a=>a.SubmittedAt==null&&a.Status=="assigned"&&a.DeadlineAt>now&&a.DeadlineAt<=now.AddHours(2))
                        .OrderBy(a=>a.DeadlineAt).ThenBy(a=>a.Id).Take(Page).Select(a=>new {a.Id,a.DeadlineAt}).ToListAsync(ct);
                    result.AddRange(rows.Select(a=>new TelegramNotice("legacy-due",a.Id,a.DeadlineAt.UtcTicks,
                        $"Срок сдачи домашнего задания приближается: {DateTimeLabel(a.DeadlineAt,zone)}.")));
                }
            }
        }
        if(r.Finance&&Want("invoice")&&(!teacher||await TeacherFinanceShadowEndpoints.Allowed(p,db,false,ct)))
        {
            // Preserve the authoritative ledger's date-only overdue semantics.
            // It is distinct from the recipient's local notification time.
            var ledgerDay=TeacherReminderPolicy.MoscowDay(now);
            var invoices=TuitionLedgerEndpoints.Invoices(db,r.WorkspaceId).Where(i=>i.CancelledAt==null&&i.DueOn<ledgerDay&&i.Amount>i.Paid&&
                db.WorkspaceStudentMemberships.Any(m=>m.WorkspaceId==r.WorkspaceId&&m.Id==i.MembershipId&&m.IsActive&&m.Student.IsActive&&m.Program.IsActive));
            if(!teacher)invoices=invoices.Where(i=>i.MembershipId==r.MembershipId);
            // One payment reminder per recipient and ledger day, rather than a
            // burst of old individual invoices when a teacher first opts in.
            if((!onlySource.HasValue||onlySource==r.MembershipId)&&await invoices.AnyAsync(ct))
                result.Add(new("invoice",r.MembershipId,ledgerDay.DayNumber,
                    teacher?"Есть просроченная оплата. Проверь счета в TAS.":"Есть неоплаченный счёт. Уточни детали у преподавателя.","invoices"));
        }
        if(r.Finance&&Want("subscription")&&(!onlySource.HasValue||onlySource==r.MembershipId)&&
            (!teacher||await TeacherFinanceShadowEndpoints.Allowed(p,db,false,ct)))
        {
            // Reuse the site's authoritative attendance-based package
            // projection. Unknown imported baselines never become reminders.
            var packages=await SubscriptionDashboard.ReadAsync(db,p,r.WorkspaceId,now,ct,teacher?null:r.MembershipId);
            if(packages.Total>0)result.Add(new("subscription",r.MembershipId,LocalDay(now,zone),
                teacher?"Есть абонементы, которые скоро закончатся или уже закончились. Проверь их в TAS.":
                "Твой абонемент скоро закончится или уже закончился. Уточни детали у преподавателя.","subscriptions"));
        }
        if(r.DailySummary&&Want("summary")&&(!onlySource.HasValue||onlySource==r.MembershipId)&&
            r.Settings.IsSummaryWindow(TelegramNotificationSettings.LocalMinute(now,zone)))
        {
            var dayEnd=EndOfLocalDay(now,zone);
            var count=teacher?(await TeacherReminderEndpoints.Upcoming(db,p,now,Page,ct,null,dayEnd,true)).Count:
                (await StudentUpcomingLessonReader.ReadAsync(db,p,pupil,now,dayEnd,now,ct)).Items.Count;
            // Include the snapshot time, not personalized names, grades or debts.
            var text=count==0?"Доброе утро! На сегодня больше не запланировано занятий.":
                $"Доброе утро! По расписанию на {Time(now,zone)} осталось занятий: {(count>=Page?"100+":count.ToString(CultureInfo.InvariantCulture))}.";
            result.Add(new("summary",r.MembershipId,LocalDay(now,zone),text,teacher?"lessons":null));
        }
        return result;
    }
}
