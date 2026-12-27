using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IdentityAccess;

// Contract-compatible educational DTOs. Finance, private directory fields,
// invitation metadata and pending group applicants never ride along by default.
internal static class TeacherOperationalReads
{
    internal static Task<List<TeacherClassView>> Classes(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var (individual,_)=ClassResourceAccess.AssignedVisible(p,"teacher",db);
        var pupils=new TeacherEducationalScope(p,db).Pupils();
        return individual.Where(c=>pupils.Any(m=>m.WorkspaceId==c.WorkspaceId&&m.Id==c.StudentMembershipId&&m.StudentId==c.StudentId))
            .OrderBy(x=>x.Title).ThenBy(x=>x.Id)
            .Select(x=>new TeacherClassView(x.Id,x.Title,x.Description,x.Kind,x.StudentMembershipId,
                x.StudentMembership!.Student.DisplayName,x.StudentMembership.ProgramId,x.StudentMembership.Program.DisplayName,
                x.IsArchived,x.CreatedAt,x.DurationMinutes,null,null,null,x.AllowLessonChat,x.AllowPrivateMessages,
                x.Revision,x.CoverStyle,null,null,null)).ToListAsync(ct);
    }
    internal static Task<List<TeacherGroupClassView>> Groups(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var (_,groups)=ClassResourceAccess.AssignedVisible(p,"teacher",db);
        return groups.OrderBy(x=>x.Title).ThenBy(x=>x.Id).Select(x=>new TeacherGroupClassView(
            x.Id,x.Title,x.Description,"group",x.IsArchived,x.Revision,x.CreatedAt,x.CoverStyle,x.Capacity,
            x.AutoApproveInvites,x.DurationMinutes,null,null,null,x.AllowLessonChat,x.AllowPrivateMessages,null,null,
            x.Members.Where(m=>m.IsApproved&&m.Membership.IsActive&&m.Membership.Student.IsActive&&m.Membership.Program.IsActive)
                .OrderBy(m=>m.Membership.Student.DisplayName).ThenBy(m=>m.MembershipId)
                .Select(m=>new TeacherGroupMemberView(m.MembershipId,m.Membership.Student.DisplayName,
                    m.Membership.Program.DisplayName,true)).ToList())).ToListAsync(ct);
    }
    private static IQueryable<TeacherStudentView> PupilRows(IQueryable<WorkspaceStudentMembership> query)=>
        query.Select(x=>new TeacherStudentView(x.Id,x.StudentId,x.Student.DisplayName,x.ProgramId,
            x.Program.Code,x.Program.DisplayName,null,x.Grade,null,x.TargetScore,x.TargetGrade,
            x.InitialScore,x.InitialPrimaryScore,x.InitialGrade,null,null));
    internal static Task<List<TeacherStudentView>> Pupils(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)=>
        PupilRows(new TeacherEducationalScope(p,db).Pupils().OrderBy(x=>x.Student.DisplayName).ThenBy(x=>x.Id)).ToListAsync(ct);
    internal static Task<List<DashboardStudentName>> DashboardPupils(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)=>
        TeacherStudentDirectory.DashboardNamesAsync(new TeacherEducationalScope(p,db).Pupils(),ct);
    internal static Task<TeacherStudentView?> Pupil(ClaimsPrincipal p,PlatformDbContext db,Guid id,CancellationToken ct)=>
        PupilRows(new TeacherEducationalScope(p,db).Pupils().Where(x=>x.Id==id)).SingleOrDefaultAsync(ct);
    internal static async Task<List<TeacherLessonView>> Lessons(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct,
        DateTimeOffset? from = null, DateTimeOffset? to = null)
    {
        var query = new TeacherEducationalScope(p,db).Lessons();
        if (from.HasValue) query = query.Where(l=>l.LessonAt >= from.Value);
        if (to.HasValue) query = query.Where(l=>l.LessonAt < to.Value);
        return (await query.Include(l=>l.Participants).AsSingleQuery()
            .OrderByDescending(l=>l.LessonAt).ThenBy(l=>l.Id).ToListAsync(ct))
            .Select(TeacherLessonRevision.FromEntity).ToList();
    }
    internal static Task<List<TeacherScheduleRuleView>> Rules(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)=>
        new TeacherEducationalScope(p,db).Rules().OrderBy(r=>r.IndividualClassId).ThenBy(r=>r.GroupClassId).ThenBy(r=>r.StartMinute)
            .Select(r=>new TeacherScheduleRuleView(r.Id,r.IndividualClassId??r.GroupClassId!.Value,
                r.IndividualClassId.HasValue?"individual":"group",r.DaysMask,r.StartMinute,r.DurationMinutes,r.TimeZoneId,r.IsActive,r.Revision,r.StartsOn,r.EndsOn)).ToListAsync(ct);
    internal static Task<List<NativeAssignmentView>> NativeAssignments(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct,
        Guid? individual=null,Guid? group=null,Guid? lesson=null)=>
        new TeacherEducationalScope(p,db).NativeHomework().Where(a=>(individual==null||a.IndividualClassId==individual)&&
            (group==null||a.GroupClassId==group)&&(lesson==null||a.LessonId==lesson))
            .OrderByDescending(a=>a.AssignedAt).ThenByDescending(a=>a.Id).Take(300)
            .Select(a=>new NativeAssignmentView(a.Id,a.TaskId,a.MembershipId,a.ProgramId,
                db.NativeHomeworkTasks.Where(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.ProgramId==a.ProgramId).Select(t=>t.Title).First(),
                db.NativeHomeworkTasks.Where(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.ProgramId==a.ProgramId).Select(t=>t.Prompt).First(),
                a.AssignedAt,a.DeadlineAt,a.Answer,a.SubmittedAt,a.ScorePercent,a.TeacherFeedback,a.GradedAt,
                a.GroupClassId,a.IndividualClassId,a.LessonId,a.GroupClassId!=null?a.RequestId:null,db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.StructuredSpec!=null))).ToListAsync(ct);
    internal static Task<List<TeacherHomeworkAssignmentView>> Imported(ClaimsPrincipal p,PlatformDbContext db,Guid? member,CancellationToken ct)=>
        new TeacherEducationalScope(p,db).ImportedHomework().Where(a=>member==null||a.MembershipId==member)
            .OrderByDescending(a=>a.AssignedAt).ThenBy(a=>a.Id)
            .Select(a=>new TeacherHomeworkAssignmentView(a.Id,a.MembershipId,a.StudentId,a.ProgramId,a.AssignmentRecordId,
                a.HomeworkId,a.TaskNumber,a.Name,a.Url,a.AssignedAt,a.DeadlineAt,a.SubmittedAt,a.Status,a.ScorePercent,a.LegacyLessonId)).ToListAsync(ct);
    internal static Task<List<TeacherHomeworkSubmissionView>> Submissions(ClaimsPrincipal p,PlatformDbContext db,Guid? member,CancellationToken ct)=>
        new TeacherEducationalScope(p,db).ImportedSubmissions().Where(a=>member==null||a.MembershipId==member)
            .OrderByDescending(a=>a.CompletedAt).ThenBy(a=>a.Id)
            .Select(a=>new TeacherHomeworkSubmissionView(a.Id,a.AssignmentId,a.MembershipId,a.StudentId,a.ProgramId,
                a.ScorePercent,a.DurationSeconds,a.CompletedAt,a.IsLate)).ToListAsync(ct);
    internal static async Task<StudentHomeworkPage?> PupilHomework(ClaimsPrincipal p,PlatformDbContext db,
        Guid member,int page,bool results,DateOnly? month,Guid? classId,string? classKind,CancellationToken ct)
    {
        var scope=new TeacherEducationalScope(p,db);
        if(!await scope.Pupils().AnyAsync(m=>m.Id==member,ct))return null;
        if(classId is Guid cls)
        {
            var (individual,groups)=ClassResourceAccess.AssignedVisible(p,"teacher",db);
            var allowed=classKind=="individual"
                ? await individual.AnyAsync(c=>c.Id==cls&&c.StudentMembershipId==member,ct)
                : await groups.AnyAsync(g=>g.Id==cls&&g.Members.Any(e=>e.MembershipId==member&&e.IsApproved),ct);
            if(!allowed)return null;
        }
        var from=month.HasValue?PupilHistoryReader.MoscowStart(month.Value):(DateTimeOffset?)null;
        var until=month.HasValue?PupilHistoryReader.MoscowStart(month.Value.AddMonths(1)):(DateTimeOffset?)null;
        var query=scope.NativeHomework().Where(a=>a.MembershipId==member&&(!results||a.GradedAt!=null)&&
            (!from.HasValue||a.AssignedAt>=from&&a.AssignedAt<until)&&
            (!classId.HasValue||(classKind=="group"?a.GroupClassId==classId:a.IndividualClassId==classId)));
        const int size=20;
        var total=await query.CountAsync(ct);
        page=Math.Clamp(page,0,Math.Max(0,(total-1)/size));
        var rows=await query.OrderByDescending(a=>a.AssignedAt).ThenByDescending(a=>a.Id).Skip(page*size).Take(size)
            .Select(a=>new NativeAssignmentView(a.Id,a.TaskId,a.MembershipId,a.ProgramId,
                db.NativeHomeworkTasks.Where(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.ProgramId==a.ProgramId).Select(t=>t.Title).First(),
                db.NativeHomeworkTasks.Where(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.ProgramId==a.ProgramId).Select(t=>t.Prompt).First(),
                a.AssignedAt,a.DeadlineAt,a.Answer,a.SubmittedAt,a.ScorePercent,a.TeacherFeedback,a.GradedAt,
                a.GroupClassId,a.IndividualClassId,a.LessonId,a.GroupClassId!=null?a.RequestId:null,db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.StructuredSpec!=null))).ToListAsync(ct);
        return new(rows,total,page,size);
    }

    internal static async Task<PupilHistoryPage?> PupilImportedHistory(ClaimsPrincipal p,PlatformDbContext db,
        Guid member,int page,bool results,DateOnly? month,CancellationToken ct)
    {
        var scope=new TeacherEducationalScope(p,db);
        if(!await scope.Pupils().AnyAsync(m=>m.Id==member,ct))return null;
        var from=month.HasValue?PupilHistoryReader.MoscowStart(month.Value):(DateTimeOffset?)null;
        var until=month.HasValue?PupilHistoryReader.MoscowStart(month.Value.AddMonths(1)):(DateTimeOffset?)null;
        var submissions=scope.ImportedSubmissions();
        var query=scope.ImportedHomework().Where(a=>a.MembershipId==member&&
            (!from.HasValue||a.AssignedAt>=from&&a.AssignedAt<until)&&
            (!results||a.ScorePercent!=null||submissions.Any(s=>s.AssignmentId==a.Id)));
        const int size=20;
        var total=await query.CountAsync(ct);
        page=Math.Clamp(page,0,Math.Max(0,(total-1)/size));
        var rows=await query.OrderByDescending(a=>a.AssignedAt).ThenBy(a=>a.Id).Skip(page*size).Take(size).ToListAsync(ct);
        var ids=rows.Select(a=>a.Id).ToArray();
        var attempts=await submissions.Where(s=>ids.Contains(s.AssignmentId)).OrderByDescending(s=>s.CompletedAt).ThenBy(s=>s.Id)
            .Select(s=>new{s.Id,s.AssignmentId,s.ScorePercent,s.CompletedAt,s.DurationSeconds,s.IsLate}).ToListAsync(ct);
        return new(rows.Select(a=>new PupilHistoryRow(a.Id,a.MembershipId,a.ProgramId,"imported",a.Name,
            DateOnly.FromDateTime(a.AssignedAt.ToOffset(TimeSpan.FromHours(3)).DateTime),a.ScorePercent,
            new{a.HomeworkId,a.TaskNumber,a.Url,a.AssignedAt,a.DeadlineAt,a.SubmittedAt,a.Status,a.LegacyLessonId},
            attempts.Where(s=>s.AssignmentId==a.Id).Cast<object>().ToArray())).ToArray(),total,page,size);
    }

    internal static Task<List<NativeTaskView>> Tasks(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)=>
        new TeacherEducationalScope(p,db).NativeTasks().OrderByDescending(t=>t.CreatedAt).ThenBy(t=>t.Id)
            .Select(t=>new NativeTaskView(t.Id,t.ProgramId,t.Title,t.Prompt,t.CreatedAt,t.StructuredSpec)).ToListAsync(ct);
}
