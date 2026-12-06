using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence.Configurations;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Mocks;
using TestingHosting.Platform.Subscriptions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.TestAttempts;

namespace TestingHosting.Platform.Persistence;

public sealed class PlatformDbContext(DbContextOptions<PlatformDbContext> options,
    IConfiguration? configuration=null, IWebHostEnvironment? environment=null) : DbContext(options)
{
    // The test override remains confined to IntegrationTests. All other
    // consumers read the same durable per-workspace mode, never a global flag.
    // No application writer may change the mode while requests are in flight.
    internal async Task<bool> IsRestrictedWorkspaceAsync(Guid workspace, CancellationToken ct = default)
        => await TryIsRestrictedWorkspaceAsync(workspace,ct)
            ?? throw new InvalidOperationException("Workspace access mode is unavailable.");

    internal async Task<bool?> TryIsRestrictedWorkspaceAsync(Guid workspace, CancellationToken ct = default)
    {
        if (environment?.IsEnvironment("IntegrationTests") == true &&
            Guid.TryParse(configuration?["TeacherAssignments:RestrictedTestWorkspaceId"], out var target) &&
            target != Guid.Empty && workspace == target)
            return true;
        var mode=await WorkspaceAccessModeReader.TryReadAsync(this,workspace,ct);
        return mode is null ? null : mode.Mode == WorkspaceAccessMode.Restricted;
    }

    internal async Task<bool> IsRestrictedTeacherAsync(System.Security.Claims.ClaimsPrincipal principal,
        CancellationToken ct = default)
    {
        if (principal.FindFirst("role")?.Value != "teacher" ||
            principal.FindFirst("workspace_role")?.Value != "teacher")
            return false;
        if (!Guid.TryParse(principal.FindFirst("workspace_id")?.Value, out var workspace))
            throw new InvalidOperationException("Teacher workspace scope is unavailable.");
        return await IsRestrictedWorkspaceAsync(workspace, ct);
    }

    public DbSet<Workspace> Workspaces => Set<Workspace>();
    public DbSet<TeacherUser> TeacherUsers => Set<TeacherUser>();
    public DbSet<TeacherSession> TeacherSessions => Set<TeacherSession>();
    public DbSet<WorkspaceMembership> WorkspaceMemberships => Set<WorkspaceMembership>();
    public DbSet<LearningProgram> Programs => Set<LearningProgram>();
    public DbSet<Student> Students => Set<Student>();
    public DbSet<WorkspaceStudentMembership> WorkspaceStudentMemberships => Set<WorkspaceStudentMembership>();
    public DbSet<StudentImportBatch> StudentImportBatches => Set<StudentImportBatch>();
    public DbSet<TestAttempt> TestAttempts => Set<TestAttempt>();
    public DbSet<HistoricalTestResult> HistoricalTestResults => Set<HistoricalTestResult>();
    public DbSet<HistoricalMockResult> HistoricalMockResults => Set<HistoricalMockResult>();
    public DbSet<HistoricalMockTaskResult> HistoricalMockTaskResults => Set<HistoricalMockTaskResult>();
    public DbSet<HistoricalMockSession> HistoricalMockSessions => Set<HistoricalMockSession>();
    public DbSet<HistoricalMockVariant> HistoricalMockVariants => Set<HistoricalMockVariant>();
    public DbSet<HomeworkCatalogItem> HomeworkCatalogItems => Set<HomeworkCatalogItem>();
    public DbSet<HomeworkAssignment> HomeworkAssignments => Set<HomeworkAssignment>();
    public DbSet<HomeworkSubmission> HomeworkSubmissions => Set<HomeworkSubmission>();
    public DbSet<HomeworkImportBatch> HomeworkImportBatches => Set<HomeworkImportBatch>();
    public DbSet<NativeHomeworkTask> NativeHomeworkTasks => Set<NativeHomeworkTask>();
    public DbSet<NativeHomeworkAssignment> NativeHomeworkAssignments => Set<NativeHomeworkAssignment>();
    public DbSet<LessonRecording> LessonRecordings => Set<LessonRecording>();
    public DbSet<LessonRecordingOperation> LessonRecordingOperations => Set<LessonRecordingOperation>();
    public DbSet<Lesson> Lessons => Set<Lesson>();
    public DbSet<LessonParticipant> LessonParticipants => Set<LessonParticipant>();
    public DbSet<SubscriptionSnapshot> SubscriptionSnapshots => Set<SubscriptionSnapshot>();
    public DbSet<TeacherClass> TeacherClasses => Set<TeacherClass>();
    public DbSet<TeacherGroupClass> TeacherGroupClasses => Set<TeacherGroupClass>();
    public DbSet<TeacherGroupEnrollment> TeacherGroupEnrollments => Set<TeacherGroupEnrollment>();
    public DbSet<TeacherScheduleRule> TeacherScheduleRules => Set<TeacherScheduleRule>();
    public DbSet<TeacherLibraryFolder> TeacherLibraryFolders => Set<TeacherLibraryFolder>();
    public DbSet<TeacherLibraryFolderOperation> TeacherLibraryFolderOperations => Set<TeacherLibraryFolderOperation>();
    public DbSet<TeacherMaterialOperation> TeacherMaterialOperations => Set<TeacherMaterialOperation>();
    public DbSet<TeacherFileAsset> TeacherFileAssets => Set<TeacherFileAsset>();
    public DbSet<TeacherFileContent> TeacherFileContents => Set<TeacherFileContent>();
    public DbSet<TeacherMaterial> TeacherMaterials => Set<TeacherMaterial>();
    public DbSet<TeacherClassMaterialLink> TeacherClassMaterialLinks => Set<TeacherClassMaterialLink>();
    public DbSet<TeacherLessonMaterialLink> TeacherLessonMaterialLinks => Set<TeacherLessonMaterialLink>();
    public DbSet<TeacherClassTopic> TeacherClassTopics => Set<TeacherClassTopic>();
    public DbSet<TeacherTopicMaterialLink> TeacherTopicMaterialLinks => Set<TeacherTopicMaterialLink>();

    public DbSet<TeacherTopicTaskLink> TeacherTopicTaskLinks => Set<TeacherTopicTaskLink>();

    public DbSet<TeacherLessonTopicLink> TeacherLessonTopicLinks => Set<TeacherLessonTopicLink>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema("platform");
        modelBuilder.ApplyConfiguration(new TeacherLessonTopicLinkMapping());
        modelBuilder.ApplyConfiguration(new TeacherLessonMaterialLinkMapping());
        modelBuilder.ApplyConfiguration(new TeacherClassTopicMapping());
        modelBuilder.ApplyConfiguration(new TeacherTopicMaterialLinkMapping());
        modelBuilder.ApplyConfiguration(new TeacherTopicTaskLinkMapping());
        modelBuilder.ApplyConfiguration(new TeacherLibraryFolderMapping());
        modelBuilder.ApplyConfiguration(new TeacherLibraryFolderOperationMapping());
        modelBuilder.ApplyConfiguration(new TeacherMaterialOperationMapping());
        modelBuilder.ApplyConfiguration(new TeacherFileAssetMapping());
        modelBuilder.ApplyConfiguration(new TeacherFileContentMapping());
        modelBuilder.ApplyConfiguration(new TeacherMaterialMapping());
        modelBuilder.ApplyConfiguration(new TeacherClassMaterialLinkMapping());
        modelBuilder.ApplyConfiguration(new TeacherPeriodPlanMapping());
        modelBuilder.ApplyConfiguration(new NativeHomeworkTaskMapping());
        modelBuilder.ApplyConfiguration(new NativeHomeworkAssignmentMapping());
        modelBuilder.ApplyConfiguration(new WorkspaceMapping());
        modelBuilder.ApplyConfiguration(new TeacherClassMapping());
        modelBuilder.ApplyConfiguration(new TeacherGroupClassMapping());
        modelBuilder.ApplyConfiguration(new TeacherScheduleRuleMapping());
        modelBuilder.ApplyConfiguration(new TeacherGroupEnrollmentMapping());
        modelBuilder.ApplyConfiguration(new TeacherUserMapping());
        modelBuilder.ApplyConfiguration(new TeacherSessionMapping());
        modelBuilder.ApplyConfiguration(new WorkspaceMembershipMapping());
        modelBuilder.ApplyConfiguration(new LearningProgramMapping());
        modelBuilder.ApplyConfiguration(new StudentMapping());
        modelBuilder.ApplyConfiguration(new WorkspaceStudentMembershipMapping());
        modelBuilder.ApplyConfiguration(new StudentImportBatchMapping());
        modelBuilder.ApplyConfiguration(new HomeworkCatalogItemMapping());
        modelBuilder.ApplyConfiguration(new HomeworkAssignmentMapping());
        modelBuilder.ApplyConfiguration(new HomeworkSubmissionMapping());
        modelBuilder.ApplyConfiguration(new HomeworkImportBatchMapping());
        modelBuilder.ApplyConfiguration(new LessonRecordingMapping());
        modelBuilder.ApplyConfiguration(new LessonRecordingOperationMapping());
        modelBuilder.ApplyConfiguration(new LessonMapping());
        modelBuilder.ApplyConfiguration(new LessonParticipantMapping());
        modelBuilder.ApplyConfiguration(new SubscriptionSnapshotMapping());
        modelBuilder.ApplyConfiguration(new HistoricalMockResultMapping());
        modelBuilder.ApplyConfiguration(new HistoricalMockTaskResultMapping());
        modelBuilder.ApplyConfiguration(new HistoricalMockSessionMapping());
        modelBuilder.ApplyConfiguration(new HistoricalMockVariantMapping());
        modelBuilder.ApplyConfiguration(new HistoricalTestResultMapping());
        modelBuilder.ApplyConfiguration(new TestAttemptMapping());
    }
}
