using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Students;

public sealed record TeacherStudentView(
    Guid MembershipId, Guid StudentId, string StudentName,
    Guid ProgramId, string ProgramCode, string ProgramName,
    string? ImportExternalId, string? Grade, string? GroupId,
    string? TargetScore, string? TargetGrade, string? InitialScore,
    string? InitialPrimaryScore, string? InitialGrade, string? ParentName, string? Notes);

internal sealed record DashboardStudentName(Guid MembershipId,string StudentName);

public sealed class TeacherStudentDirectory(PlatformDbContext db)
{
    private IQueryable<WorkspaceStudentMembership> InWorkspace(Guid workspaceId) =>
        db.WorkspaceStudentMemberships.AsNoTracking()
            .Where(x => x.WorkspaceId == workspaceId && x.IsActive && x.Student.IsActive && x.Program.IsActive);

    private static IQueryable<TeacherStudentView> Project(IQueryable<WorkspaceStudentMembership> memberships) =>
        memberships.Select(x => new TeacherStudentView(
            x.Id, x.StudentId, x.Student.DisplayName,
            x.ProgramId, x.Program.Code, x.Program.DisplayName,
            x.ImportExternalId, x.Grade, x.GroupId, x.TargetScore, x.TargetGrade,
            x.InitialScore, x.InitialPrimaryScore, x.InitialGrade, x.ParentName, x.Notes));

    internal static Task<List<DashboardStudentName>> DashboardNamesAsync(IQueryable<WorkspaceStudentMembership> memberships,CancellationToken ct)=>
        memberships.OrderBy(x=>x.Student.DisplayName).ThenBy(x=>x.Id)
            .Select(x=>new DashboardStudentName(x.Id,x.Student.DisplayName)).ToListAsync(ct);

    internal Task<List<DashboardStudentName>> DashboardNamesAsync(Guid workspaceId,CancellationToken ct)=>
        DashboardNamesAsync(InWorkspace(workspaceId),ct);

    public Task<List<TeacherStudentView>> ListAsync(Guid workspaceId, CancellationToken cancellationToken) =>
        Project(InWorkspace(workspaceId).OrderBy(x => x.Student.DisplayName).ThenBy(x => x.Id))
            .ToListAsync(cancellationToken);

    public Task<TeacherStudentView?> GetAsync(
        Guid workspaceId, Guid membershipId, CancellationToken cancellationToken) =>
        Project(InWorkspace(workspaceId).Where(x => x.Id == membershipId))
            .SingleOrDefaultAsync(cancellationToken);
}
