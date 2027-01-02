using TestingHosting.Platform.Students;
using System.Security.Claims;
using TestingHosting.Platform.IdentityAccess;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Homework;

internal sealed record StudentLessonAssignmentView(Guid Id, string Title, string Prompt, DateTimeOffset DeadlineAt,
    bool Submitted, bool Graded);

public sealed partial class NativeHomeworkService
{
    private readonly PlatformDbContext db;
    private readonly TimeProvider clock;
    public NativeHomeworkService(PlatformDbContext db, TimeProvider clock) { this.db=db; this.clock=clock; }
    public Task<List<NativeTaskView>> TasksAsync(Guid workspace, CancellationToken ct,ClaimsPrincipal? structuredPrincipal=null) =>
        TaskViews(db,StructuredHomeworkVisibility.TeacherTasks(db,db.NativeHomeworkTasks.AsNoTracking().Where(x => x.WorkspaceId == workspace),structuredPrincipal),structuredPrincipal).ToListAsync(ct);

    // Keep every visible historical task in the API to resolve existing lesson
    // and topic links. Editors filter IsCurrent for their default catalog view.
    // Do not leak IDs of versions outside the reader's educational scope.
    internal static IQueryable<NativeTaskView> TaskViews(PlatformDbContext db,IQueryable<NativeHomeworkTask> rows,ClaimsPrincipal? principal,Guid? onlyId=null)
    {
        var ordered=(onlyId.HasValue?rows.Where(t=>t.Id==onlyId.Value):rows).OrderByDescending(x=>x.CreatedAt).ThenBy(x=>x.Id);
        if(principal is null)
            return ordered.Select(t=>new NativeTaskView(t.Id,t.ProgramId,t.Title,t.Prompt,t.CreatedAt,t.StructuredSpec,
                t.SupersedesTaskId,!rows.Any(n=>n.WorkspaceId==t.WorkspaceId&&n.SupersedesTaskId==t.Id),false));
        var owner=principal.FindFirstValue("workspace_role")=="owner";
        var owned=TeacherNativeTaskOwnership.Active(principal,db);
        return ordered.Select(t=>new NativeTaskView(t.Id,t.ProgramId,t.Title,t.Prompt,t.CreatedAt,t.StructuredSpec,
            rows.Any(previous=>previous.WorkspaceId==t.WorkspaceId&&previous.Id==t.SupersedesTaskId)?t.SupersedesTaskId:null,
            !rows.Any(n=>n.WorkspaceId==t.WorkspaceId&&n.SupersedesTaskId==t.Id),
            t.StructuredSpec!=null&&(owner||owned.Any(o=>o.WorkspaceId==t.WorkspaceId&&o.TaskId==t.Id&&o.ProgramId==t.ProgramId))&&
            !db.NativeHomeworkTasks.Any(n=>n.WorkspaceId==t.WorkspaceId&&n.SupersedesTaskId==t.Id)));
    }

    private Task<NativeTaskView> ReadCreatedTask(Guid workspace,Guid id,ClaimsPrincipal? principal,CancellationToken ct)=>
        TaskViews(db,StructuredHomeworkVisibility.TeacherTasks(db,db.NativeHomeworkTasks.AsNoTracking().Where(t=>t.WorkspaceId==workspace),principal),principal,id)
            .SingleAsync(ct);

    public Task<(int Status, object? Value)> CreateAsync(Guid workspace, CreateNativeTaskRequest request, CancellationToken ct) =>
        CreateCoreAsync(workspace,request,null,false,ct);

    internal Task<(int Status, object? Value)> CreateOwnedAsync(ClaimsPrincipal p,CreateNativeTaskRequest request,CancellationToken ct) =>
        CreateCoreAsync(TeacherOperationalMutations.Workspace(p),request,p,true,ct);

    // Legacy workspace access has always permitted staff to create a template
    // using an active program. Record the authenticated creator for newly
    // created templates only, without retrospectively claiming any old task.
    internal Task<(int Status,object? Value)> CreateLegacyOwnedAsync(ClaimsPrincipal p,CreateNativeTaskRequest request,CancellationToken ct) =>
        CreateCoreAsync(TeacherOperationalMutations.Workspace(p),request,p,false,ct);

    private async Task<(int Status, object? Value)> CreateCoreAsync(Guid workspace, CreateNativeTaskRequest request,
        ClaimsPrincipal? principal,bool restrictedScope,CancellationToken ct)
    {
        var title = request.Title?.Trim() ?? "";
        var prompt = request.Prompt?.Trim() ?? "";
        if(request.Items is {Length:>0}&&prompt.Length==0)prompt="Работа с заданиями банка";
        var spec = request.Items is null && request.Policy is null ? null : request.Items is {Length:>=1 and <=50} && request.Policy is {} policy && StructuredHomeworkSpec.ValidPolicy(policy) ? new StructuredHomeworkSpec(request.Items,policy) : null;
        if((request.Items is not null||request.Policy is not null)&&spec is null)return (400,new {code="structured_spec_invalid"});
        if(request.SupersedesTaskId.HasValue&&(request.SupersedesTaskId==Guid.Empty||spec is null||principal is null))
            return (400,new {code="template_revision_invalid"});
        var specJson=spec is null?null:System.Text.Json.JsonSerializer.Serialize(spec,StructuredHomeworkSpec.Wire);
        if (request.RequestId == Guid.Empty || request.ProgramId == Guid.Empty || title.Length is < 1 or > 200 ||
            prompt.Length is < 1 or > 10000) return (400, "Fill in the program, title (1–200) and task text (1–10000).");
        await using var tx = db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(ct) : null;
        await LockAsync(workspace, request.RequestId, ct);
        var existing = await db.NativeHomeworkTasks.AsNoTracking().SingleOrDefaultAsync(x =>
            x.WorkspaceId == workspace && x.RequestId == request.RequestId, ct);
        if (existing is not null)
        {
            // Shared read/assignment permission never grants template ownership.
            if(restrictedScope&&principal is not null&&!await TeacherNativeTaskOwnership.Active(principal,db)
                .AnyAsync(o=>o.TaskId==existing.Id&&o.ProgramId==existing.ProgramId,ct))return (404,null);
            return existing.ProgramId == request.ProgramId && existing.Title == title && existing.Prompt == prompt && existing.StructuredSpec==specJson
                &&existing.SupersedesTaskId==request.SupersedesTaskId
                ? (200, await ReadCreatedTask(workspace,existing.Id,principal,ct))
                : (409, "Request ID already used for another task.");
        }
        if(restrictedScope&&principal is not null&&(spec is null||principal.FindFirstValue("workspace_role")!="owner")&&!await new TeacherEducationalScope(principal,db).Pupils()
            .AnyAsync(p=>p.ProgramId==request.ProgramId,ct))return (404,null);
        if (!await db.Programs.AnyAsync(x => x.WorkspaceId == workspace && x.Id == request.ProgramId && x.IsActive, ct))
            return (404, null);
        if(request.SupersedesTaskId is Guid predecessor)
        {
            if(principal is null)return (400,new {code="template_revision_invalid"});
            // Serialize revisions of one immutable predecessor. The unique
            // predecessor index is a second, database-level fork guard.
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT 1 FROM platform.\"NativeHomeworkTasks\" WHERE \"WorkspaceId\"={workspace} AND \"Id\"={predecessor} AND \"ProgramId\"={request.ProgramId} FOR UPDATE",ct);
            var prior=await db.NativeHomeworkTasks.AsNoTracking().SingleOrDefaultAsync(t=>t.WorkspaceId==workspace&&t.Id==predecessor&&
                t.ProgramId==request.ProgramId&&t.StructuredSpec!=null,ct);
            if(prior is null||principal.FindFirstValue("workspace_role")!="owner"&&
                !await TeacherNativeTaskOwnership.Active(principal,db).AnyAsync(o=>o.TaskId==predecessor&&o.ProgramId==request.ProgramId,ct))
                return (404,null);
            if(await db.NativeHomeworkTasks.AsNoTracking().AnyAsync(t=>t.WorkspaceId==workspace&&t.SupersedesTaskId==predecessor,ct))
                return (409,new {code="template_superseded"});
        }
        if(spec is not null&&!await ValidateStructuredSpec(workspace,spec,ct))return (400,new {code="structured_pins_invalid"});
        var task = new NativeHomeworkTask { Id = Guid.NewGuid(), WorkspaceId = workspace,
            ProgramId = request.ProgramId, RequestId = request.RequestId, Title = title, Prompt = prompt,
            CreatedAt = clock.GetUtcNow(), StructuredSpec=specJson, SupersedesTaskId=request.SupersedesTaskId };
        db.NativeHomeworkTasks.Add(task);
        await db.SaveChangesAsync(ct);
        if(spec is not null)
        {
            for(int i=0;i<spec.Items.Length;i++)
            {
                var pin=spec.Items[i];
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."NativeHomeworkTaskPracticePins" (workspace_id,native_task_id,program_id,position,practice_task_id,revision)
                    VALUES ({workspace},{task.Id},{task.ProgramId},{i+1},{pin.TaskId},{pin.Revision})
                    """,ct);
            }
        }
        if(principal is not null)await TeacherNativeTaskOwnership.AddAsync(principal,db,task,ct);
        var view=await ReadCreatedTask(workspace,task.Id,principal,ct);
        if(tx is not null)await tx.CommitAsync(ct);
        return (201,view);
    }

    public Task<(int Status, object? Value)> AssignAsync(Guid workspace, AssignNativeTaskRequest request, CancellationToken ct) =>
        AssignCoreAsync(workspace,request,false,ct);

    internal Task<(int Status, object? Value)> AssignRubricAsync(Guid workspace,AssignNativeTaskRequest request,CancellationToken ct) =>
        AssignCoreAsync(workspace,request,true,ct);

    private async Task<(int Status, object? Value)> AssignCoreAsync(Guid workspace, AssignNativeTaskRequest request,bool rubricAuthorized,CancellationToken ct)
    {
        if(request.VariantMode is not ("same" or "equivalent")||request.RubricVersion.HasValue!=rubricAuthorized||
            rubricAuthorized&&(db.Database.CurrentTransaction is null||request.RubricVersion is not (>=1 and <=NativeHomeworkRubricStore.VersionLimit)))
            return (400,new {code="invalid_request"});
        var ids = request.MembershipIds?.Distinct().Order().ToArray() ?? [];
        if (request.RequestId == Guid.Empty || request.TaskId == Guid.Empty || ids.Length is < 1 or > 100 ||
            ids.Any(x => x == Guid.Empty) || request.GroupClassId == Guid.Empty || request.IndividualClassId == Guid.Empty || request.LessonId == Guid.Empty ||
            (request.GroupClassId != null && request.IndividualClassId != null) ||
            (request.LessonId != null && request.GroupClassId == null && request.IndividualClassId == null) || (request.DeadlineAt is null&&request.DeadlineHours is not (24 or 48 or 72)))
            return (400, "Choose a task, students and a 24/48/72 hour deadline.");
        await using var tx = db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(ct) : null;
        await LockAsync(workspace, request.RequestId, ct);
        var existing = await db.NativeHomeworkAssignments.AsNoTracking()
            .Where(x => x.WorkspaceId == workspace && x.RequestId == request.RequestId).ToListAsync(ct);
        if (existing.Count > 0)
            return existing.Count == ids.Length && existing.All(x => x.GroupClassId == request.GroupClassId && x.IndividualClassId == request.IndividualClassId && x.LessonId == request.LessonId && x.TaskId == request.TaskId &&
                ids.Contains(x.MembershipId) && (x.StructuredVariant is not null)==(request.VariantMode=="equivalent") && (request.DeadlineAt.HasValue ? x.DeadlineAt==request.DeadlineAt.Value : (x.DeadlineAt - x.AssignedAt).TotalHours == request.DeadlineHours)) &&
                await NativeHomeworkRubricStore.MatchBatch(db,workspace,request.RequestId,existing.Count,request.RubricVersion,ct)
                ? (200, existing.Select(x => x.Id).ToArray()) : (409, "Request ID already used for another assignment.");
        if (request.GroupClassId is { } groupId)
        {
            // Serialize assignment with edits/archiving of the owning group.
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT 1 FROM platform.\"TeacherGroupClasses\" WHERE \"WorkspaceId\" = {workspace} AND \"Id\" = {groupId} FOR SHARE", ct);
            var approved = await db.TeacherGroupClasses.AsNoTracking()
                .Where(x => x.WorkspaceId == workspace && x.Id == groupId && !x.IsArchived)
                .Select(x => x.Members.Where(m => m.IsApproved).Select(m => m.MembershipId).ToList())
                .SingleOrDefaultAsync(ct);
            if (approved is null || ids.Any(id => !approved.Contains(id))) return (404, null);
        }
        if (request.IndividualClassId is { } classId)
        {
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT 1 FROM platform.\"TeacherClasses\" WHERE \"WorkspaceId\" = {workspace} AND \"Id\" = {classId} FOR SHARE", ct);
            var member = await db.TeacherClasses.AsNoTracking()
                .Where(x => x.WorkspaceId == workspace && x.Id == classId && !x.IsArchived)
                .Select(x => (Guid?)x.StudentMembershipId).SingleOrDefaultAsync(ct);
            if (member is null || ids.Length != 1 || ids[0] != member) return (404, null);
        }
        if (request.LessonId is { } lessonId)
        {
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT 1 FROM platform.\"Lessons\" WHERE \"WorkspaceId\" = {workspace} AND \"Id\" = {lessonId} FOR SHARE", ct);
            var lesson = await db.Lessons.AsNoTracking().SingleOrDefaultAsync(x => x.WorkspaceId == workspace && x.Id == lessonId, ct);
            if (lesson is null || lesson.IndividualClassId != request.IndividualClassId || lesson.GroupClassId != request.GroupClassId)
                return (404, null);
            var participants = await db.LessonParticipants.Where(x => x.WorkspaceId == workspace && x.LessonId == lessonId)
                .Select(x => x.MembershipId).ToListAsync(ct);
            if (ids.Any(id => !participants.Contains(id))) return (404, null);
        }
        var task = await db.NativeHomeworkTasks.AsNoTracking().SingleOrDefaultAsync(x =>
            x.WorkspaceId == workspace && x.Id == request.TaskId, ct);
        if (task is null) return (404, null);
        if((task.StructuredSpec is null&&(request.DeadlineAt.HasValue||request.VariantMode=="equivalent"))||(task.StructuredSpec is not null&&rubricAuthorized))return (400,new {code="structured_assignment_invalid"});
        var members = await db.WorkspaceStudentMemberships.AsNoTracking().Where(x =>
            x.WorkspaceId == workspace && x.ProgramId == task.ProgramId && x.IsActive && ids.Contains(x.Id) &&
            ((request.GroupClassId == null && request.IndividualClassId == null) || (x.Student.IsActive && x.Program.IsActive)))
            .Select(x => new { x.Id, x.StudentId }).ToListAsync(ct);
        if (members.Count != ids.Length) return (404, null);
        var now = clock.GetUtcNow();
        var deadline=request.DeadlineAt?.ToUniversalTime()??now.AddHours(request.DeadlineHours);
        if(deadline<=now||deadline>now.AddDays(365))return (400,new {code="deadline_invalid"});
        Dictionary<Guid,StructuredHomeworkSpec>? individualSpecs=null;
        if(request.VariantMode=="equivalent")
        {
            var baseSpec=StructuredHomeworkSpec.Read(task.StructuredSpec)!;
            var selection=await EquivalentVariants(workspace,request.RequestId,ids,baseSpec,ct);
            if(selection.Specs is null)return (409,new {code=selection.Error});
            individualSpecs=selection.Specs;
        }
        var items = members.Select(m => new NativeHomeworkAssignment { Id = Guid.NewGuid(),
            WorkspaceId = workspace, TaskId = task.Id, ProgramId = task.ProgramId,
            MembershipId = m.Id, StudentId = m.StudentId, RequestId = request.RequestId, GroupClassId = request.GroupClassId,
            IndividualClassId = request.IndividualClassId, LessonId = request.LessonId,
            AssignedAt = now, DeadlineAt = deadline, StructuredVariant=individualSpecs is null?null:System.Text.Json.JsonSerializer.Serialize(individualSpecs[m.Id],StructuredHomeworkSpec.Wire) }).ToArray();
        db.NativeHomeworkAssignments.AddRange(items);
        await db.SaveChangesAsync(ct);
        if(individualSpecs is not null)
        {
            foreach(var assignment in items)
            {
                var pins=individualSpecs[assignment.MembershipId].Items;
                for(int i=0;i<pins.Length;i++)
                {
                    var pin=pins[i];
                    await db.Database.ExecuteSqlInterpolatedAsync($"""
                        INSERT INTO platform."NativeHomeworkAssignmentPracticePins" (workspace_id,assignment_id,position,practice_task_id,revision)
                        VALUES ({workspace},{assignment.Id},{i+1},{pin.TaskId},{pin.Revision})
                        """,ct);
                }
            }
        }
        if(request.RubricVersion is int pinned &&
            await NativeHomeworkRubricStore.PinBatch(db,workspace,request.RequestId,pinned,ct)!=items.Length)
            throw new InvalidOperationException("Homework rubric pins did not match assigned recipients.");
        if(tx is not null)await tx.CommitAsync(ct);
        return (201, items.Select(x => x.Id).ToArray());
    }

    public async Task<StudentHomeworkPage?> PupilAssignmentsAsync(Guid workspace, Guid membershipId, int page, bool results, CancellationToken ct,
        DateOnly? month = null, Guid? classId = null, string? classKind = null, ClaimsPrincipal? structuredPrincipal=null)
    {
        var member = await db.WorkspaceStudentMemberships.AsNoTracking().Where(x =>
            x.WorkspaceId == workspace && x.Id == membershipId && x.IsActive)
            .Select(x => new { x.StudentId, x.ProgramId }).SingleOrDefaultAsync(ct);
        if (member is null) return null;
        if (classId.HasValue && !(classKind == "group"
            ? await db.TeacherGroupClasses.AnyAsync(x => x.WorkspaceId == workspace && x.Id == classId &&
                (x.Members.Any(m => m.MembershipId == membershipId) || db.NativeHomeworkAssignments.Any(a =>
                    a.WorkspaceId == workspace && a.MembershipId == membershipId && a.GroupClassId == classId)), ct)
            : await db.TeacherClasses.AnyAsync(x => x.WorkspaceId == workspace && x.Id == classId && x.StudentMembershipId == membershipId, ct))) return null;
        var from = month.HasValue ? Students.PupilHistoryReader.MoscowStart(month.Value) : (DateTimeOffset?)null;
        var until = month.HasValue ? Students.PupilHistoryReader.MoscowStart(month.Value.AddMonths(1)) : (DateTimeOffset?)null;
        var query = StructuredHomeworkVisibility.TeacherAssignments(db,Query(workspace).AsNoTracking(),structuredPrincipal).Where(x => x.MembershipId == membershipId &&
            x.StudentId == member.StudentId && x.ProgramId == member.ProgramId && (!results || x.GradedAt != null) &&
            (!from.HasValue || x.AssignedAt >= from && x.AssignedAt < until) &&
            (!classId.HasValue || (classKind == "group" ? x.GroupClassId == classId : x.IndividualClassId == classId)));
        var total = await query.CountAsync(ct);
        const int size = 20;
        page = Math.Clamp(page, 0, Math.Max(0, (total - 1) / size));
        var rows = await query.OrderByDescending(x => x.AssignedAt).ThenByDescending(x => x.Id)
            .Skip(page * size).Take(size)
            .Select(x => new NativeAssignmentView(x.Id, x.TaskId, x.MembershipId, x.ProgramId,
                db.NativeHomeworkTasks.Where(t => t.Id == x.TaskId && t.WorkspaceId == workspace).Select(t => t.Title).First(),
                db.NativeHomeworkTasks.Where(t => t.Id == x.TaskId && t.WorkspaceId == workspace).Select(t => t.Prompt).First(),
                x.AssignedAt, x.DeadlineAt, x.Answer, x.SubmittedAt, x.ScorePercent, x.TeacherFeedback, x.GradedAt,
                x.GroupClassId, x.IndividualClassId, x.LessonId, null, db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==x.WorkspaceId&&t.Id==x.TaskId&&t.StructuredSpec!=null))).ToListAsync(ct);
        return new StudentHomeworkPage(rows, total, page, size);
    }

    public async Task<List<NativeAssignmentView>?> GroupAssignmentsAsync(Guid workspace, Guid groupId, CancellationToken ct, ClaimsPrincipal? structuredPrincipal=null)
    {
        if (!await db.TeacherGroupClasses.AsNoTracking().AnyAsync(x => x.WorkspaceId == workspace && x.Id == groupId, ct))
            return null;
        return await TeacherAssignmentsAsync(workspace, ct, groupId,structuredPrincipal:structuredPrincipal);
    }

    public async Task<List<NativeAssignmentView>?> ClassAssignmentsAsync(Guid workspace, Guid classId, CancellationToken ct, ClaimsPrincipal? structuredPrincipal=null)
    {
        var member = await db.TeacherClasses.AsNoTracking().Where(x => x.WorkspaceId == workspace && x.Id == classId)
            .Select(x => (Guid?)x.StudentMembershipId).SingleOrDefaultAsync(ct);
        return member is null ? null : await TeacherAssignmentsAsync(workspace, ct, individualId: classId, memberId: member,structuredPrincipal:structuredPrincipal);
    }

    public async Task<List<NativeAssignmentView>?> LessonAssignmentsAsync(Guid workspace, Guid lessonId, CancellationToken ct, ClaimsPrincipal? structuredPrincipal=null)
    {
        if (!await db.Lessons.AsNoTracking().AnyAsync(x => x.WorkspaceId == workspace && x.Id == lessonId, ct)) return null;
        return await TeacherAssignmentsAsync(workspace, ct, lessonId: lessonId,structuredPrincipal:structuredPrincipal);
    }

    public async Task<List<NativeAssignmentView>> TeacherAssignmentsAsync(Guid workspace, CancellationToken ct, Guid? groupId = null, Guid? individualId = null, Guid? lessonId = null, Guid? memberId = null, ClaimsPrincipal? structuredPrincipal=null) =>
        await StructuredHomeworkVisibility.TeacherAssignments(db,Query(workspace),structuredPrincipal).Where(x => (groupId == null || x.GroupClassId == groupId) &&
                (lessonId == null || x.LessonId == lessonId) &&
                (individualId == null || x.IndividualClassId == individualId ||
                    (x.IndividualClassId == null && x.GroupClassId == null && x.MembershipId == memberId)))
            .OrderByDescending(x => x.AssignedAt).ThenByDescending(x => x.Id).Take(300)
            .Select(x => new NativeAssignmentView(x.Id, x.TaskId, x.MembershipId, x.ProgramId,
                db.NativeHomeworkTasks.Where(t => t.Id == x.TaskId && t.WorkspaceId == workspace).Select(t => t.Title).First(),
                db.NativeHomeworkTasks.Where(t => t.Id == x.TaskId && t.WorkspaceId == workspace).Select(t => t.Prompt).First(),
                x.AssignedAt, x.DeadlineAt, x.Answer, x.SubmittedAt, x.ScorePercent, x.TeacherFeedback, x.GradedAt, x.GroupClassId, x.IndividualClassId, x.LessonId, x.GroupClassId != null ? x.RequestId : null, db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==x.WorkspaceId&&t.Id==x.TaskId&&t.StructuredSpec!=null))).ToListAsync(ct);

    public Task<List<NativeAssignmentView>?> StudentAssignmentsAsync(ClaimsPrincipal principal, CancellationToken ct) =>
        StudentAssignmentsCore(principal, ct, false);

    // Telegram runs under a verified binding and the existing durable inbox transaction.
    internal async Task<List<NativeAssignmentView>?> StudentAssignmentsCore(ClaimsPrincipal principal, CancellationToken ct, bool joinTransaction)
    {
        if (joinTransaction && db.Database.CurrentTransaction is null) throw new InvalidOperationException("Missing Telegram transaction.");
        var identity = await StudentAsync(principal, ct);
        if (identity is null) return null;
        var (workspace, membership, student) = identity.Value;
        await using var study=joinTransaction?null:await db.Database.BeginTransactionAsync(ct);
        var schema=await PracticeRevealGuard.LockStudy(db,workspace,membership,ct);
        StudentCabinetReadIdentity? bound=StudentCabinetReadIdentity.TryCreate(principal,out var pupil)?pupil:null;
        var items=await StructuredHomeworkVisibility.StudentAssignments(db,StudentOwnedAssignments(workspace, membership, student),bound)
            .OrderByDescending(x => x.AssignedAt).Take(100)
            .Select(x => new NativeAssignmentView(x.Id, x.TaskId, x.MembershipId, x.ProgramId,
                db.NativeHomeworkTasks.Where(t => t.Id == x.TaskId && t.WorkspaceId == x.WorkspaceId).Select(t => t.Title).First(),
                db.NativeHomeworkTasks.Where(t => t.Id == x.TaskId && t.WorkspaceId == x.WorkspaceId).Select(t => t.Prompt).First(),
                x.AssignedAt, x.DeadlineAt, x.Answer, x.SubmittedAt, x.ScorePercent, x.TeacherFeedback, x.GradedAt, x.GroupClassId, x.IndividualClassId, x.LessonId, null, db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==x.WorkspaceId&&t.Id==x.TaskId&&t.StructuredSpec!=null))).ToListAsync(ct);
        var ids=items.Where(x=>x.Structured).Select(x=>x.Id).ToArray();
        if(ids.Length==0)return items;
        var hidden=await StructuredHomeworkVisibility.HiddenStudentAssignments(db,workspace,membership,clock.GetUtcNow(),schema)
            .Where(id=>ids.Contains(id)).ToListAsync(ct);
        return items.Select(x=>!hidden.Contains(x.Id)?x:x with {ScorePercent=null,TeacherFeedback=null,GradedAt=null}).ToList();

    }

    private IQueryable<NativeHomeworkAssignment> StudentOwnedAssignments(Guid workspace, Guid membership, Guid student) =>
        Query(workspace).Where(x => x.MembershipId == membership && x.StudentId == student);

    internal async Task<List<StudentLessonAssignmentView>?> StudentLessonAssignmentsAsync(
        ClaimsPrincipal principal, Guid lessonId, CancellationToken ct)
    {
        var identity = await StudentAsync(principal, ct);
        if (identity is null) return null;
        var (workspace, membership, student) = identity.Value;
        await using var study=await db.Database.BeginTransactionAsync(ct);
        var schema=await PracticeRevealGuard.LockStudy(db,workspace,membership,ct);
        var hidden=StructuredHomeworkVisibility.HiddenStudentAssignments(db,workspace,membership,clock.GetUtcNow(),schema);
        StudentCabinetReadIdentity? bound=StudentCabinetReadIdentity.TryCreate(principal,out var pupil)?pupil:null;
        return await StructuredHomeworkVisibility.StudentAssignments(db,StudentOwnedAssignments(workspace, membership, student),bound)
            .Where(x => x.LessonId == lessonId)
            .OrderByDescending(x => x.AssignedAt).ThenByDescending(x => x.Id).Take(100)
            .Select(x => new StudentLessonAssignmentView(x.Id,
                db.NativeHomeworkTasks.Where(t => t.Id == x.TaskId && t.WorkspaceId == x.WorkspaceId).Select(t => t.Title).First(),
                db.NativeHomeworkTasks.Where(t => t.Id == x.TaskId && t.WorkspaceId == x.WorkspaceId).Select(t => t.Prompt).First(),
                x.DeadlineAt, x.SubmittedAt != null, (x.ScorePercent != null || x.GradedAt != null)&&!hidden.Any(id=>id==x.Id))).ToListAsync(ct);
    }

    public Task<(int Status, object? Value)> SubmitAsync(ClaimsPrincipal principal, SubmitNativeAnswerRequest request, CancellationToken ct) =>
        SubmitCore(principal, request, ct, false);

    internal async Task<(int Status, object? Value)> SubmitCore(ClaimsPrincipal principal, SubmitNativeAnswerRequest request, CancellationToken ct, bool joinTransaction)
    {
        if (joinTransaction && db.Database.CurrentTransaction is null) throw new InvalidOperationException("Missing Telegram transaction.");
        var answer = request.Answer?.Trim() ?? "";
        var attachments=request.AttachmentIds??[];
        if (request.AssignmentId == Guid.Empty || request.SubmissionId == Guid.Empty || answer.Length>10000 ||
            attachments.Length>1||attachments.Any(id=>id==Guid.Empty)||attachments.Length==0&&answer.Length==0)
            return (400, "Provide text (1–10000 characters) or one verified attachment.");
        Guid? selected=attachments.Length==1?attachments[0]:null;
        string? submittedAnswer=answer.Length>0?answer:null;
        var identity = await StudentAsync(principal, ct);
        if (identity is null) return (401, null);
        var (workspace, membership, student) = identity.Value;
        await using var tx = joinTransaction?null:await db.Database.BeginTransactionAsync(ct);
        await LockAsync(workspace, request.AssignmentId, ct);
        if(!await HttpWriteAuthorization.StudentAsync(principal,db,workspace,clock,ct))return (401,null);
        var assignment = await Query(workspace).SingleOrDefaultAsync(x =>
            x.Id == request.AssignmentId && x.MembershipId == membership &&
            x.StudentId == student, ct);
        if (assignment is null) return (404, null);
        if(await db.NativeHomeworkTasks.AnyAsync(t=>t.WorkspaceId==workspace&&t.Id==assignment.TaskId&&t.StructuredSpec!=null,ct))return (409,new {code="structured_assignment_requires_work_endpoint"});
        if(selected.HasValue)
        {
            var strict=await NativeHomeworkAttachmentStore.LockStudent(db,principal,request.AssignmentId,clock,ct);
            if(strict.Assignment is null)return (strict.Status,null);
        }
        if (assignment.SubmissionId is not null)
        {
            bool exact=assignment.SubmissionId==request.SubmissionId&&assignment.Answer==submittedAnswer&&
                assignment.SubmissionAttachmentId==selected;
            if(exact&&selected.HasValue)
            {
                var sealedRow=await NativeHomeworkAttachmentStore.Read(db,workspace,assignment.Id,selected.Value,ct);
                exact=sealedRow?.SealedFor(assignment)==true;
            }
            return exact?(200,new {assignment.Id,assignment.SubmittedAt}):(409,"This assignment has already been submitted.");
        }
        var active=await NativeHomeworkAttachmentStore.Active(db,workspace,assignment.Id,ct);
        if(selected.HasValue)
        {
            if(active is not {State:"staged"}||active.Id!=selected.Value||!active.Belongs(assignment))
                return (409,new {code="attachment_not_staged"});
        }
        else if(active is not null)
            return (409,new {code="attachment_remove_or_include"});
        var now=clock.GetUtcNow();
        if(active is not null)
        {
            if(await NativeHomeworkAttachmentStore.Seal(db,active,request.SubmissionId,now,ct)!=1)
                throw new InvalidOperationException("Homework attachment seal missing.");
            assignment.SubmissionAttachmentId=active.Id;
            assignment.SubmissionAttachmentSha256=active.Sha256;
        }
        assignment.Answer = submittedAnswer;
        assignment.SubmissionId = request.SubmissionId;
        assignment.SubmittedAt = now;
        await db.SaveChangesAsync(ct);
        if(tx is not null) await tx.CommitAsync(ct);
        return (201, new { assignment.Id, assignment.SubmittedAt });
    }

    public Task<(int Status, object? Value)> GradeAsync(Guid workspace, GradeNativeAnswerRequest request, CancellationToken ct) =>
        GradeCoreAsync(workspace,request,null,null,false,ct);

    // Used only by the isolated shadow endpoint. Serialize with assignment
    // and team revocation; re-check the live session after acquiring the lock.
    // Keep legacy grade behavior unchanged for existing callers.
    internal Task<(int Status, object? Value)> GradeAssignedAsync(ClaimsPrincipal principal,
        GradeNativeAnswerRequest request, IAuthorizationService authorization, CancellationToken ct) =>
        GradeCoreAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),request,principal,authorization,false,ct);

    internal Task<(int Status,object? Value)> GradeReviewedAsync(ClaimsPrincipal principal,GradeNativeAnswerRequest request,
        IAuthorizationService authorization,CancellationToken ct) =>
        GradeCoreAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),request,principal,authorization,true,ct);

    private async Task<(int Status, object? Value)> GradeCoreAsync(Guid workspace, GradeNativeAnswerRequest request,
        ClaimsPrincipal? principal, IAuthorizationService? authorization,bool reviewed,CancellationToken ct)
    {
        var proof=request.EvaluationId.HasValue||request.Decision is not null;
        if(proof!=reviewed||reviewed&&(principal is null||request.EvaluationId is not Guid evaluation||evaluation==Guid.Empty||
            request.Decision is not ("accepted" or "overridden")))
            return (400,new {code="evaluation_decision_invalid"});
        var feedback = string.IsNullOrWhiteSpace(request.Feedback) ? null : request.Feedback.Trim();
        if (request.RequestId == Guid.Empty || request.AssignmentId == Guid.Empty ||
            request.ScorePercent is < 0 or > 100 || feedback?.Length > 2000)
            return (400, "Score must be 0–100; feedback must be at most 2000 characters.");
        await using var tx = db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(ct) : null;
        if(principal is not null)
        {
            await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
            if(!await HttpWriteAuthorization.TeacherAsync(principal,db,authorization!,ct,clock))
                return (403,null);
        }
        await LockAsync(workspace, request.AssignmentId, ct);
        if(reviewed)
        {
            if(await NativeHomeworkRubricStore.LockScoped(db,principal!,request.AssignmentId,clock,ct) is null)
                return (404,null);
        }
        else if(principal is not null)
        {
            var scope=new TeacherEducationalScope(principal,db);
            var link=await scope.NativeHomework().Where(a=>a.Id==request.AssignmentId)
                .Select(a=>new{a.IndividualClassId,a.GroupClassId,a.LessonId,a.MembershipId}).SingleOrDefaultAsync(ct);
            if(link is null||link.IndividualClassId.HasValue==link.GroupClassId.HasValue||
                !await TeacherOperationalMutations.AssignedClassLocked(principal,db,
                    link.IndividualClassId.HasValue?"individual":"group",link.IndividualClassId??link.GroupClassId!.Value,ct)||
                (link.LessonId is Guid lesson&&!await TeacherOperationalMutations.ExistingLesson(principal,db,lesson,ct))||
                !await HttpWriteAuthorization.ParticipantsAsync(db,workspace,link.IndividualClassId,link.GroupClassId,[link.MembershipId],ct)||
                !await scope.NativeHomework().AnyAsync(a=>a.Id==request.AssignmentId,ct))return (404,null);
        }
        var assignment = await Query(workspace).SingleOrDefaultAsync(x => x.Id == request.AssignmentId, ct);
        if (assignment is null) return (404, null);
        if(await db.NativeHomeworkTasks.AnyAsync(t=>t.WorkspaceId==workspace&&t.Id==assignment.TaskId&&t.StructuredSpec!=null,ct))return (409,new {code="structured_assignment_requires_work_endpoint"});
        if (assignment.SubmittedAt is null || assignment.SubmissionId is null)
            return (409, "Student has not submitted an answer.");
        if (assignment.GradeRequestId is not null)
        {
            var priorDecision=await NativeHomeworkReviewStore.Decision(db,workspace,assignment.Id,ct);
            var sameProof=priorDecision is null?!proof:proof&&priorDecision.EvaluationId==request.EvaluationId&&
                priorDecision.Decision==request.Decision&&priorDecision.ScorePercent==request.ScorePercent;
            return assignment.GradeRequestId == request.RequestId &&
                   assignment.ScorePercent == request.ScorePercent &&
                   assignment.TeacherFeedback == feedback && sameProof
                ? (200, new { assignment.Id, assignment.ScorePercent, assignment.TeacherFeedback, assignment.GradedAt })
                : (409, "This answer has already been graded. Refresh the assignment.");
        }
        if(reviewed&&!await NativeHomeworkReviewStore.IsReadyDecision(db,workspace,assignment,request,ct))
            return (409,new {code="evaluation_not_ready"});
        assignment.ScorePercent = request.ScorePercent;
        assignment.TeacherFeedback = feedback;
        assignment.GradedAt = clock.GetUtcNow();
        assignment.GradeRequestId = request.RequestId;
        await db.SaveChangesAsync(ct);
        if(reviewed && await NativeHomeworkReviewStore.SaveDecision(db,workspace,assignment,request,
                Guid.Parse(principal!.FindFirstValue("membership_id")!),assignment.GradedAt!.Value,ct)!=1)
            throw new InvalidOperationException("Homework grade review receipt missing.");
        if(tx is not null) await tx.CommitAsync(ct);
        return (201, new { assignment.Id, assignment.ScorePercent, assignment.TeacherFeedback, assignment.GradedAt });
    }

    private IQueryable<NativeHomeworkAssignment> Query(Guid workspace) =>
        db.NativeHomeworkAssignments.Where(x => x.WorkspaceId == workspace);

    private async Task<(Guid Workspace, Guid Membership, Guid Student)?> StudentAsync(ClaimsPrincipal principal, CancellationToken ct)
    {
        if (!Guid.TryParse(principal.FindFirst("workspace_id")?.Value, out var workspace) ||
            !Guid.TryParse(principal.FindFirst("membership_id")?.Value, out var membership) ||
            !Guid.TryParse(principal.FindFirst("sub")?.Value, out var student)) return null;
        return await db.WorkspaceStudentMemberships.AsNoTracking().AnyAsync(x => x.WorkspaceId == workspace &&
            x.Id == membership && x.StudentId == student && x.IsActive, ct)
            ? (workspace, membership, student) : null;
    }

    private async Task LockAsync(Guid workspace, Guid request, CancellationToken ct)
    {
        var key = "native-homework:" + workspace.ToString("N") + ":" + request.ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
    }
}
