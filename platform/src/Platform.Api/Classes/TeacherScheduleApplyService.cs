using System.Data;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Classes;

public sealed record TeacherScheduleApplyChange(Guid? RuleId = null, int? ExpectedRevision = null,
    bool Remove = false, bool RepeatWeekly = true, int DaysMask = 0, int StartMinute = 0,
    int DurationMinutes = 0, string? TimeZoneId = null, DateOnly? StartsOn = null, DateOnly? EndsOn = null);
public sealed record TeacherScheduleApplyRequest(Guid RequestId, Guid ClassId, string? ClassKind,
    List<TeacherScheduleApplyChange>? Changes);
public sealed record TeacherScheduleApplyResponse(List<TeacherScheduleRuleView> Rules, List<Guid> CreatedLessonIds, int SkippedCount);
public sealed record TeacherScheduleApplyResult(int Status, TeacherScheduleApplyResponse? Response = null,
    string? Code = null, string? Message = null);

/// <summary>One bounded, idempotent write of explicit rule changes and future concrete lessons.</summary>
public sealed class TeacherScheduleApplyService(PlatformDbContext db, TeacherLessonService lessons, TimeProvider clock)
{
    private const int Horizon = 366, MaxChanges = 32, MaxCandidates = 512;
    private const string ReceiptPrefix = "schedule-apply-v1:";
    private sealed record Occurrence(Guid RuleId, DateTimeOffset At, int Duration);
    private sealed record SavedParticipant(Guid MembershipId, int Duration, string Attendance);
    private sealed record Saved(Guid Id, DateTimeOffset At, int Duration, bool SameClass, DateTimeOffset? CompletedAt, List<SavedParticipant> Participants);
    private static TeacherScheduleApplyResult Invalid() => new(400, Code: "SCHEDULE_INVALID", Message: "Проверьте дни, время и срок повторения.");
    private static TeacherScheduleApplyResult Conflict() => new(409, Code: "SCHEDULE_CONFLICT", Message: "Расписание изменилось или занятия пересекаются. Обновите список и проверьте время.");
    private static TeacherScheduleApplyResult Existing() => new(409, Code: "SCHEDULE_EXISTING_LESSONS", Message: "По прежнему времени уже сохранены будущие занятия. Измените их отдельно в расписании; правило не заменяет сохранённые занятия.");
    private static DateOnly Today(DateTimeOffset now, TimeZoneInfo zone) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, zone).DateTime);
    private static int DayMask(DateOnly day) => 1 << (((int)day.DayOfWeek + 6) % 7);
    private static bool Overlaps(DateTimeOffset at, int duration, DateTimeOffset other, int otherDuration) => at < other.AddMinutes(otherDuration) && other < at.AddMinutes(duration);
    private static bool Within(TeacherScheduleRule rule, DateOnly day) => (!rule.StartsOn.HasValue || day >= rule.StartsOn.Value) && (!rule.EndsOn.HasValue || day <= rule.EndsOn.Value);
    private static bool IsRuleStart(TeacherScheduleRule rule, DateTimeOffset at)
    {
        var local = TimeZoneInfo.ConvertTime(at, TimeZoneInfo.FindSystemTimeZoneById(rule.TimeZoneId));
        var day = DateOnly.FromDateTime(local.DateTime);
        return Within(rule, day) && (DayMask(day) & rule.DaysMask) != 0 && local.TimeOfDay == TimeSpan.FromMinutes(rule.StartMinute);
    }
    private static IEnumerable<DateTimeOffset> RuleInstants(TeacherScheduleRule rule, DateOnly day, TimeZoneInfo zone)
    {
        if (!Within(rule, day) || (DayMask(day) & rule.DaysMask) == 0) yield break;
        var wall = day.ToDateTime(TimeOnly.MinValue).AddMinutes(rule.StartMinute);
        if (zone.IsInvalidTime(wall)) yield break;
        if (zone.IsAmbiguousTime(wall))
        {
            foreach (var offset in zone.GetAmbiguousTimeOffsets(wall)) yield return new DateTimeOffset(wall,offset).ToUniversalTime();
        }
        else yield return new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(wall,zone));
    }
    private static bool RuleOverlaps(Occurrence occurrence, TeacherScheduleRule rule, bool allowExact)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(rule.TimeZoneId);
        var day = Today(occurrence.At,zone);
        for (var delta=-1;delta<=1;delta++)
            foreach (var instant in RuleInstants(rule,day.AddDays(delta),zone))
                if (Overlaps(occurrence.At,occurrence.Duration,instant,rule.DurationMinutes) &&
                    !(allowExact&&occurrence.At==instant&&occurrence.Duration==rule.DurationMinutes)) return true;
        return false;
    }
    private static bool SameRule(TeacherScheduleRule rule, TeacherScheduleApplyChange change) =>
        rule.DaysMask==change.DaysMask&&rule.StartMinute==change.StartMinute&&rule.DurationMinutes==change.DurationMinutes&&
        rule.TimeZoneId==change.TimeZoneId&&rule.StartsOn==change.StartsOn&&rule.EndsOn==change.EndsOn;

    public async Task<TeacherScheduleApplyResult> ApplyAsync(Guid workspaceId, TeacherScheduleApplyRequest request,
        ClaimsPrincipal? restricted, CancellationToken ct)
    {
        try { return await ApplyCoreAsync(workspaceId,request,restricted,ct); }
        catch (PostgresException e) when (e.SqlState is "40001" or "40P01" or "23505") { return Conflict(); }
        catch (DbUpdateConcurrencyException) { return Conflict(); }
        catch (DbUpdateException e) when (e.InnerException is PostgresException p && p.SqlState is "40001" or "40P01" or "23505") { return Conflict(); }
        catch (InvalidOperationException e) when (e.InnerException is PostgresException p && p.SqlState is "40001" or "40P01" or "23505") { return Conflict(); }
    }

    private async Task<TeacherScheduleApplyResult> ApplyCoreAsync(Guid workspaceId, TeacherScheduleApplyRequest request,
        ClaimsPrincipal? restricted, CancellationToken ct)
    {
        if(request.RequestId==Guid.Empty||request.ClassId==Guid.Empty||request.ClassKind is not("individual" or "group")||
            request.Changes is null or { Count: <1 or >MaxChanges }||request.Changes.Any(x=>x is null)) return Invalid();
        var changes=request.Changes;
        var ids=changes.Where(x=>x.RuleId.HasValue).Select(x=>x.RuleId!.Value).ToArray();
        if(ids.Any(x=>x==Guid.Empty)||ids.Distinct().Count()!=ids.Length||changes.Any(x=>x.RuleId.HasValue?x.ExpectedRevision is not (>0):x.ExpectedRevision.HasValue)) return Invalid();
        await using var tx=db.Database.CurrentTransaction is null?await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,ct):null;
        var lockKey="lesson-workspace:"+workspaceId.ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({lockKey}, 0))",ct);
        if(restricted is not null&&!await TeacherOperationalMutations.AssignedClassLocked(restricted,db,request.ClassKind,request.ClassId,ct)) return new(404);
        var group=request.ClassKind=="group";
        var exists=group?await db.TeacherGroupClasses.AnyAsync(x=>x.WorkspaceId==workspaceId&&x.Id==request.ClassId&&!x.IsArchived,ct):
            await db.TeacherClasses.AnyAsync(x=>x.WorkspaceId==workspaceId&&x.Id==request.ClassId&&!x.IsArchived,ct);
        if(!exists)return new(404);
        var json=ReceiptPrefix+JsonSerializer.Serialize(request);
        var prior=await db.Set<TeacherPeriodPlan>().AsNoTracking().SingleOrDefaultAsync(x=>x.WorkspaceId==workspaceId&&x.Id==request.RequestId,ct);
        if(prior is not null)
        {
            if(restricted is not null)
            {
                // An idempotency key may belong to a different teacher's private class
                // (or to the older period-plan writer); do not reveal its existence.
                if(!prior.RequestJson.StartsWith(ReceiptPrefix,StringComparison.Ordinal))return new(404);
                try
                {
                    var original=JsonSerializer.Deserialize<TeacherScheduleApplyRequest>(prior.RequestJson[ReceiptPrefix.Length..]);
                    if(original is null||original.ClassId!=request.ClassId||original.ClassKind!=request.ClassKind)return new(404);
                }
                catch(JsonException){return new(404);}
            }
            if(prior.RequestJson!=json)return Conflict();
            var receipt=JsonSerializer.Deserialize<TeacherScheduleApplyResponse>(prior.ResultJson);
            if(receipt is null)return Conflict();
            if(restricted is not null&&await new TeacherEducationalScope(restricted,db).Lessons().CountAsync(x=>receipt.CreatedLessonIds.Contains(x.Id),ct)!=receipt.CreatedLessonIds.Count)return new(404);
            return new(200,receipt);
        }
        var now=clock.GetUtcNow();
        var rules=await db.TeacherScheduleRules.Where(x=>x.WorkspaceId==workspaceId&&
            (group?x.GroupClassId==request.ClassId:x.IndividualClassId==request.ClassId)).ToListAsync(ct);
        var byId=rules.ToDictionary(x=>x.Id);
        foreach(var change in changes.Where(x=>x.RuleId.HasValue))
        {
            if(!byId.TryGetValue(change.RuleId!.Value,out var rule))return new(404);
            if(rule.Revision!=change.ExpectedRevision||!rule.IsActive)return Conflict();
        }
        var persisted=await db.Lessons.AsNoTracking().Where(x=>x.WorkspaceId==workspaceId&&
            x.LessonAt>=now.AddDays(-1)&&x.LessonAt<now.AddDays(Horizon+3)).Select(x=>new {
            x.Id,x.LessonAt,x.CompletedAt,Participants=x.Participants.Select(p=>new{p.MembershipId,p.DurationMinutes,p.AttendanceStatus}).ToList(),
            SameClass=group?x.GroupClassId==request.ClassId:x.IndividualClassId==request.ClassId }).ToListAsync(ct);
        var saved=persisted.Select(x=>new Saved(x.Id,x.LessonAt,x.Participants.Select(p=>p.DurationMinutes).DefaultIfEmpty(60).Max(),x.SameClass,x.CompletedAt,
            x.Participants.Select(p=>new SavedParticipant(p.MembershipId,p.DurationMinutes,p.AttendanceStatus)).ToList())).ToList();
        var requested=new List<Occurrence>();
        var removed=new List<TeacherScheduleRule>();
        foreach(var change in changes)
        {
            var old=change.RuleId.HasValue?byId[change.RuleId.Value]:null;
            if(change.Remove)
            {
                if(old is null)return Invalid();
                removed.Add(old);old.IsActive=false;old.Revision++;continue;
            }
            if(change.DaysMask is <1 or >127||change.StartMinute is <0 or >1439||change.StartMinute%5!=0||
                change.DurationMinutes is <15 or >240||change.DurationMinutes%5!=0||change.StartMinute+change.DurationMinutes>1440||
                string.IsNullOrWhiteSpace(change.TimeZoneId)||change.TimeZoneId.Length>64||
                !TimeZoneInfo.TryFindSystemTimeZoneById(change.TimeZoneId,out var zone)||change.StartsOn is null||
                (change.RepeatWeekly&&change.EndsOn is null)||(!change.RepeatWeekly&&change.EndsOn.HasValue&&change.EndsOn!=change.StartsOn))return Invalid();
            var today=Today(now,zone);var from=change.StartsOn.Value;var until=change.RepeatWeekly?change.EndsOn!.Value:from;
            if(from>until||until<today||until.DayNumber-today.DayNumber>=Horizon||(!change.RepeatWeekly&&change.DaysMask!=DayMask(from)))return Invalid();
            // New schedules never project backwards; an existing bounded
            // extension may retain its originally saved start date.
            if(from<today&&(old is null||old.StartsOn!=from||!change.RepeatWeekly||old.DaysMask!=change.DaysMask||
                old.StartMinute!=change.StartMinute||old.DurationMinutes!=change.DurationMinutes||old.TimeZoneId!=change.TimeZoneId))return Invalid();
            var ruleId=old?.Id??Guid.NewGuid();var row=new List<Occurrence>();
            for(var dayNo=Math.Max(from.DayNumber,today.DayNumber);dayNo<=until.DayNumber;dayNo++)
            {
                var day=DateOnly.FromDayNumber(dayNo);if((DayMask(day)&change.DaysMask)==0)continue;
                var wall=day.ToDateTime(TimeOnly.MinValue).AddMinutes(change.StartMinute);
                if(zone.IsInvalidTime(wall)||zone.IsAmbiguousTime(wall))return new(400,Code:"SCHEDULE_TIME_ZONE",Message:"Выбранное местное время неоднозначно или отсутствует из-за перевода часов.");
                var instant=new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(wall,zone));
                if(instant<now)continue;
                row.Add(new(ruleId,instant,change.DurationMinutes));
                if(requested.Count+row.Count>MaxCandidates)return Invalid();
            }
            if(row.Count==0)return Invalid();
            if(old is not null)
            {
                var changedTiming=old.DaysMask!=change.DaysMask||old.StartMinute!=change.StartMinute||old.DurationMinutes!=change.DurationMinutes||old.TimeZoneId!=change.TimeZoneId||!change.RepeatWeekly;
                if(changedTiming&&saved.Any(s=>s.SameClass&&s.At>=now&&IsRuleStart(old,s.At)&&!row.Any(r=>r.At==s.At&&r.Duration==s.Duration)))return Existing();
            }
            if(change.RepeatWeekly)
            {
                // A fresh exact repeat of the same recurring rule is harmless, even under a new request ID.
                var exact=old??rules.FirstOrDefault(r=>r.IsActive&&SameRule(r,change));
                if(exact is null)
                {
                    exact=new TeacherScheduleRule {Id=ruleId,WorkspaceId=workspaceId,RequestId=Guid.NewGuid(),IndividualClassId=group?null:request.ClassId,GroupClassId=group?request.ClassId:null,
                        DaysMask=change.DaysMask,StartMinute=change.StartMinute,DurationMinutes=change.DurationMinutes,TimeZoneId=change.TimeZoneId,StartsOn=from,EndsOn=until,IsActive=true,CreatedAt=now};
                    db.TeacherScheduleRules.Add(exact);rules.Add(exact);
                }
                else if(!SameRule(exact,change))
                {
                    exact.DaysMask=change.DaysMask;exact.StartMinute=change.StartMinute;exact.DurationMinutes=change.DurationMinutes;
                    exact.TimeZoneId=change.TimeZoneId;exact.StartsOn=from;exact.EndsOn=until;exact.Revision++;
                }
                row=row.Select(x=>x with{RuleId=exact.Id}).ToList();
            }
            else if(old is not null) {old.IsActive=false;old.Revision++;}
            requested.AddRange(row);
        }
        // Removing a recurrence preserves all prior saved lessons. Combining removal with
        // a shifted replacement must not quietly add another lesson on the same old day.
        foreach(var old in removed)
        {
            var zone=TimeZoneInfo.FindSystemTimeZoneById(old.TimeZoneId);
            if(saved.Where(s=>s.SameClass&&s.At>=now&&IsRuleStart(old,s.At)).Any(s=>requested.Any(r=>r.At!=s.At&&Today(r.At,zone)==Today(s.At,zone))))return Existing();
        }
        var occurrences=requested.Distinct().OrderBy(x=>x.At).ThenBy(x=>x.RuleId).ToList();
        for(var i=0;i<occurrences.Count;i++)
        {
            var slot=occurrences[i];
            var single=!rules.Any(r=>r.IsActive&&r.Id==slot.RuleId);
            if(occurrences.Take(i).Any(x=>Overlaps(slot.At,slot.Duration,x.At,x.Duration))||
                rules.Any(r=>r.IsActive&&r.Id!=slot.RuleId&&RuleOverlaps(slot,r,single)))return Conflict();
        }
        var members=group?await db.TeacherGroupEnrollments.Where(x=>x.WorkspaceId==workspaceId&&x.GroupClassId==request.ClassId&&x.IsApproved).Select(x=>x.MembershipId).ToListAsync(ct):
            await db.TeacherClasses.Where(x=>x.WorkspaceId==workspaceId&&x.Id==request.ClassId&&x.StudentMembershipId.HasValue).Select(x=>x.StudentMembershipId!.Value).ToListAsync(ct);
        if(occurrences.Count>0&&(members.Count==0||members.Count>100))return Conflict();
        var memberSet=members.ToHashSet();var pending=new List<Occurrence>();var skippedIds=new List<Guid>();
        foreach(var slot in occurrences)
        {
            var exact=saved.Where(s=>s.SameClass&&s.At==slot.At).ToList();
            if(exact.Count>0)
            {
                // A fixed existing start is only an exact replay if the real roster
                // and every participant's duration match this operation.
                if(exact.Count!=1||exact[0].CompletedAt.HasValue||exact[0].Participants.Count!=members.Count||
                    !memberSet.SetEquals(exact[0].Participants.Select(p=>p.MembershipId))||
                    exact[0].Participants.Any(p=>p.Duration!=slot.Duration||p.Attendance!="Unknown"))return Existing();
                skippedIds.Add(exact[0].Id);
            }
            else pending.Add(slot);
            if(saved.Any(s=>(exact.Count==0||s.Id!=exact[0].Id)&&Overlaps(slot.At,slot.Duration,s.At,s.Duration)))return Conflict();
        }
        if(restricted is not null&&await new TeacherEducationalScope(restricted,db).Lessons().CountAsync(l=>skippedIds.Contains(l.Id),ct)!=skippedIds.Count)return new(404);
        if(restricted is not null&&pending.Count>0&&!await HttpWriteAuthorization.ParticipantsAsync(db,workspaceId,group?null:request.ClassId,group?request.ClassId:null,members.ToArray(),ct))return new(404);
        var created=new List<Guid>();
        foreach(var slot in pending)
        {
            var result=await lessons.SaveAsync(workspaceId,new(Guid.NewGuid(),slot.At,
                members.Select(id=>new TeacherLessonParticipantRequest(id,slot.Duration,null,null,"Unknown")).ToList(),
                IndividualClassId:group?null:request.ClassId,GroupClassId:group?request.ClassId:null),ct);
            if(result.Status!=TeacherLessonWriteStatus.Created)return Conflict();
            created.Add(result.Response!.LessonId);
        }
        var response=new TeacherScheduleApplyResponse(rules.OrderBy(r=>r.StartMinute).ThenBy(r=>r.Id).Select(TeacherScheduleRuleService.View).ToList(),created,occurrences.Count-pending.Count);
        db.Set<TeacherPeriodPlan>().Add(new(){WorkspaceId=workspaceId,Id=request.RequestId,RequestJson=json,ResultJson=JsonSerializer.Serialize(response)});
        await db.SaveChangesAsync(ct);if(tx is not null)await tx.CommitAsync(ct);return new(200,response);
    }
}
