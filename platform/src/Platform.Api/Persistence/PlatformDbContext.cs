using Microsoft.EntityFrameworkCore;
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
        modelBuilder.Entity<TeacherLessonTopicLink>(entity =>
        {
            entity.HasKey(x => new { x.WorkspaceId, x.LessonId, x.TopicId });
            entity.HasIndex(x => new { x.WorkspaceId, x.TopicId });
            entity.HasOne<Lesson>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.LessonId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_LessonTopics_Lesson");
            entity.HasOne<TeacherClassTopic>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.TopicId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_LessonTopics_Topic");
        });

        modelBuilder.Entity<TeacherLessonMaterialLink>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.LessonId, x.MaterialId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.MaterialId });
            entity.HasOne<TeacherMaterial>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MaterialId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("FK_LessonMaterialLinks_Material");
            entity.HasOne<Lesson>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.LessonId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("FK_LessonMaterialLinks_Lesson");
        });

        modelBuilder.Entity<TeacherClassTopic>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id });
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.IndividualClassId, x.SortOrder });
            entity.HasIndex(x => new { x.WorkspaceId, x.GroupClassId, x.SortOrder });
            entity.Property(x => x.Title).HasMaxLength(200);
            entity.Property(x => x.Plan).HasMaxLength(2000);
            entity.HasOne<TeacherClass>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.IndividualClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<TeacherGroupClass>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.GroupClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(x => {
                x.HasCheckConstraint("CK_ClassTopics_ExactlyOneClass",
                    "(\"IndividualClassId\" IS NOT NULL) <> (\"GroupClassId\" IS NOT NULL)");
                x.HasCheckConstraint("CK_ClassTopics_Title", "length(\"Title\") > 0");
            });
        });
        modelBuilder.Entity<TeacherTopicMaterialLink>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.TopicId, x.MaterialId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.MaterialId });
            entity.HasOne<TeacherClassTopic>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.TopicId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<TeacherMaterial>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MaterialId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<TeacherTopicTaskLink>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.TopicId, x.TaskId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.TaskId, x.ProgramId });
            entity.HasOne<TeacherClassTopic>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.TopicId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_TopicTasks_Topic");
            entity.HasOne<NativeHomeworkTask>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.TaskId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.ProgramId })
                .OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_TopicTasks_Task");
        });

        modelBuilder.Entity<TeacherLibraryFolder>(entity =>
        {
            entity.HasKey(x=>x.Id);entity.HasAlternateKey(x=>new{x.WorkspaceId,x.Id});
            entity.Property(x=>x.Title).HasMaxLength(100);entity.Property(x=>x.Revision).HasDefaultValue(1);
            entity.HasOne<Workspace>().WithMany().HasForeignKey(x=>x.WorkspaceId).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_LibraryFolders_Workspace");
        });
        modelBuilder.Entity<TeacherLibraryFolderOperation>(entity =>
        {
            entity.HasKey(x=>new{x.WorkspaceId,x.RequestId,x.Kind});
            entity.Property(x=>x.Kind).HasMaxLength(24);entity.Property(x=>x.PayloadHash).HasMaxLength(64);
            entity.HasOne<TeacherLibraryFolder>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.FolderId})
                .HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_LibraryFolderOperations_Folder");
        });
        modelBuilder.Entity<TeacherMaterialOperation>(entity =>
        {
            entity.HasKey(x=>new{x.WorkspaceId,x.RequestId,x.Kind});
            entity.Property(x=>x.Kind).HasMaxLength(24);entity.Property(x=>x.PayloadHash).HasMaxLength(64);
            entity.HasOne<TeacherMaterial>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.MaterialId})
                .HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_MaterialOperations_Material");
        });
        modelBuilder.Entity<TeacherFileAsset>(entity =>
        {
            entity.HasKey(x=>x.Id);entity.HasAlternateKey(x=>new{x.WorkspaceId,x.Id});
            entity.HasIndex(x=>new{x.WorkspaceId,x.RequestId}).IsUnique();
            entity.Property(x=>x.FileName).HasMaxLength(180);entity.Property(x=>x.ContentType).HasMaxLength(80);
            entity.Property(x=>x.Sha256).HasMaxLength(64);entity.Property(x=>x.UploadTitle).HasMaxLength(250);
            entity.HasOne<Workspace>().WithMany().HasForeignKey(x=>x.WorkspaceId).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_FileAssets_Workspace");
            entity.ToTable(t=>t.HasCheckConstraint("CK_FileAssets_Size","\"SizeBytes\" BETWEEN 1 AND 5242880"));
        });
        modelBuilder.Entity<TeacherFileContent>(entity =>
        {
            entity.HasKey(x=>new{x.WorkspaceId,x.FileId});entity.Property(x=>x.Bytes).HasColumnType("bytea");
            entity.HasOne<TeacherFileAsset>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.FileId})
                .HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_FileContents_Asset");
            entity.ToTable(t=>t.HasCheckConstraint("CK_FileContents_Size","octet_length(\"Bytes\") BETWEEN 1 AND 5242880"));
        });
        modelBuilder.Entity<TeacherMaterial>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id });
            entity.Property(x=>x.Revision).HasDefaultValue(1);
            entity.HasOne<TeacherLibraryFolder>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.FolderId})
                .HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_Materials_Folder");
            entity.Property(x => x.Title).HasMaxLength(250);
            entity.Property(x => x.Url).HasMaxLength(2048);
            entity.HasIndex(x=>new{x.WorkspaceId,x.FileAssetId}).IsUnique();
            entity.HasOne(x=>x.FileAsset).WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.FileAssetId})
                .HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_Materials_File");
            entity.HasIndex(x => new { x.WorkspaceId, x.CreatedAt });
            entity.HasOne<Workspace>().WithMany().HasForeignKey(x => x.WorkspaceId)
                .OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<TeacherClassMaterialLink>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.IndividualClassId });
            entity.HasIndex(x => new { x.WorkspaceId, x.GroupClassId });
            entity.HasIndex(x => new { x.WorkspaceId, x.MaterialId, x.IndividualClassId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.MaterialId, x.GroupClassId }).IsUnique();
            entity.HasOne<TeacherMaterial>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MaterialId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<TeacherClass>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.IndividualClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<TeacherGroupClass>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.GroupClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(t => t.HasCheckConstraint("CK_TeacherClassMaterialLinks_ExactlyOneClass",
                "(\"IndividualClassId\" IS NOT NULL) <> (\"GroupClassId\" IS NOT NULL)"));
        });

        modelBuilder.Entity<TeacherPeriodPlan>(entity =>
        {
            entity.HasKey(x => new { x.WorkspaceId, x.Id });
            entity.ToTable("TeacherPeriodPlans");
            entity.HasOne<Workspace>().WithMany().HasForeignKey(x => x.WorkspaceId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<NativeHomeworkTask>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id, x.ProgramId });
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();
            entity.Property(x => x.Title).HasMaxLength(200);
            entity.Property(x => x.Prompt).HasMaxLength(10000);
            entity.HasOne<LearningProgram>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(t => t.HasCheckConstraint("CK_NativeHomeworkTasks_Content",
                "length(\"Title\") > 0 AND length(\"Prompt\") > 0"));
        });

        modelBuilder.Entity<NativeHomeworkAssignment>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.WorkspaceId, x.GroupClassId });
            entity.HasOne<TeacherGroupClass>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.GroupClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id }).OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("FK_NativeAssignments_Group");
            entity.HasIndex(x => new { x.WorkspaceId, x.IndividualClassId });
            entity.HasOne<TeacherClass>().WithMany().HasForeignKey(x => new { x.WorkspaceId, x.IndividualClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id }).OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("FK_NativeAssignments_Class");
            entity.HasIndex(x => new { x.WorkspaceId, x.LessonId });
            entity.HasOne<Lesson>().WithMany().HasForeignKey(x => new { x.WorkspaceId, x.LessonId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id }).OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("FK_NativeAssignments_Lesson");
            entity.ToTable(t => t.HasCheckConstraint("CK_NativeAssignments_ClassContext", "\"GroupClassId\" IS NULL OR \"IndividualClassId\" IS NULL"));
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId, x.MembershipId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.AssignedAt });
            entity.Property(x => x.Answer).HasMaxLength(10000);
            entity.Property(x => x.TeacherFeedback).HasMaxLength(2000);
            entity.ToTable(t => t.HasCheckConstraint("CK_NativeHomeworkAssignments_Grade",
                "(\"ScorePercent\" IS NULL AND \"GradeRequestId\" IS NULL AND \"GradedAt\" IS NULL AND \"TeacherFeedback\" IS NULL) OR (\"ScorePercent\" BETWEEN 0 AND 100 AND \"GradeRequestId\" IS NOT NULL AND \"GradedAt\" IS NOT NULL AND \"SubmittedAt\" IS NOT NULL)"));
            entity.HasOne<NativeHomeworkTask>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.TaskId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.ProgramId }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<WorkspaceStudentMembership>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId, x.ProgramId })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(t => t.HasCheckConstraint("CK_NativeHomeworkAssignments_DeadlineAnswer",
                "\"DeadlineAt\" > \"AssignedAt\" AND ((\"Answer\" IS NULL AND \"SubmittedAt\" IS NULL AND \"SubmissionId\" IS NULL) OR (length(\"Answer\") > 0 AND \"SubmittedAt\" IS NOT NULL AND \"SubmissionId\" IS NOT NULL))"));
        });

        modelBuilder.Entity<Workspace>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Slug).HasMaxLength(63);
            entity.HasIndex(x => x.Slug).IsUnique();
        });

        modelBuilder.Entity<TeacherClass>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id });
            entity.Property(x => x.Title).HasMaxLength(200);
            entity.Property(x => x.Description).HasMaxLength(200);
            entity.Property(x => x.CoverStyle).HasMaxLength(16).HasDefaultValue("lavender");
            entity.Property(x => x.InvitationStatus).HasMaxLength(16);
            entity.Property(x => x.PriceAmount).HasPrecision(12, 2);
            entity.Property(x => x.PriceCurrency).HasMaxLength(3);
            entity.Property(x => x.PriceBasis).HasMaxLength(16);
            entity.Property(x => x.AllowLessonChat).HasDefaultValue(false);
            entity.Property(x => x.AllowPrivateMessages).HasDefaultValue(false);
            entity.Property(x => x.Kind).HasMaxLength(32);
            entity.Property(x => x.Revision).IsConcurrencyToken().HasDefaultValue(1);
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.StudentMembershipId, x.StudentId });
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.StudentMembership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.StudentMembershipId, x.StudentId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_TeacherClasses_Title_NotEmpty", "length(\"Title\") > 0");
                table.HasCheckConstraint("CK_TeacherClasses_Kind", "\"Kind\" = 'individual'");
                table.HasCheckConstraint("CK_TeacherClasses_Cover", "\"CoverStyle\" IN ('lavender', 'sky', 'peach', 'mint')");
                table.HasCheckConstraint("CK_TeacherClasses_Invitation", "\"InvitationStatus\" IS NULL OR \"InvitationStatus\" IN ('pending', 'accepted', 'revoked')");
                table.HasCheckConstraint("CK_TeacherClasses_Duration",
                    "\"DurationMinutes\" IS NULL OR (\"DurationMinutes\" BETWEEN 15 AND 240 AND \"DurationMinutes\" % 5 = 0)");
                table.HasCheckConstraint("CK_TeacherClasses_Price",
                    "(\"PriceAmount\" IS NULL AND \"PriceCurrency\" IS NULL AND \"PriceBasis\" IS NULL) OR " +
                    "(\"PriceAmount\" BETWEEN 0 AND 10000000 AND \"PriceCurrency\" IN ('RUB', 'EUR', 'USD') " +
                    "AND \"PriceBasis\" IN ('lesson', 'month'))");
            });
        });


        modelBuilder.Entity<TeacherGroupClass>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id });
            entity.Property(x => x.Title).HasMaxLength(200);
            entity.Property(x => x.Description).HasMaxLength(200);
            entity.Property(x => x.CoverStyle).HasMaxLength(16).HasDefaultValue("lavender");
            entity.Property(x => x.PriceAmount).HasPrecision(12, 2);
            entity.Property(x => x.PriceCurrency).HasMaxLength(3);
            entity.Property(x => x.PriceBasis).HasMaxLength(16);
            entity.Property(x => x.InvitationStatus).HasMaxLength(16);
            entity.Property(x => x.Capacity).HasDefaultValue(20);
            entity.Property(x => x.AutoApproveInvites).HasDefaultValue(true);
            entity.Property(x => x.Revision).IsConcurrencyToken().HasDefaultValue(1);
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_TeacherGroupClasses_Capacity", "\"Capacity\" BETWEEN 1 AND 20");
                table.HasCheckConstraint("CK_TeacherGroupClasses_Title", "length(\"Title\") > 0");
                table.HasCheckConstraint("CK_TeacherGroupClasses_Cover", "\"CoverStyle\" IN ('lavender','sky','peach','mint')");
                table.HasCheckConstraint("CK_TeacherGroupClasses_Duration",
                    "\"DurationMinutes\" IS NULL OR (\"DurationMinutes\" BETWEEN 15 AND 240 AND \"DurationMinutes\" % 5 = 0)");
                table.HasCheckConstraint("CK_TeacherGroupClasses_Price",
                    "(\"PriceAmount\" IS NULL AND \"PriceCurrency\" IS NULL AND \"PriceBasis\" IS NULL) OR " +
                    "(\"PriceAmount\" BETWEEN 0 AND 10000000 AND \"PriceCurrency\" IN ('RUB','EUR','USD') " +
                    "AND \"PriceBasis\" IN ('lesson','month'))");
                table.HasCheckConstraint("CK_TeacherGroupClasses_Invite",
                    "\"InvitationStatus\" IS NULL OR \"InvitationStatus\" IN ('pending','revoked')");
            });
        });
        modelBuilder.Entity<TeacherScheduleRule>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.TimeZoneId).HasMaxLength(64);
            entity.Property(x => x.IsActive).HasDefaultValue(true);
            entity.Property(x => x.Revision).IsConcurrencyToken().HasDefaultValue(1);
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId })
                .IsUnique().HasDatabaseName("IX_ScheduleRules_Workspace_Request");
            entity.HasIndex(x => new { x.WorkspaceId, x.IndividualClassId })
                .HasDatabaseName("IX_ScheduleRules_Individual");
            entity.HasIndex(x => new { x.WorkspaceId, x.GroupClassId })
                .HasDatabaseName("IX_ScheduleRules_Group");
            entity.HasOne<Workspace>().WithMany()
                .HasForeignKey(x => x.WorkspaceId).OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("FK_ScheduleRules_Workspaces");
            entity.HasOne<TeacherClass>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.IndividualClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_ScheduleRules_IndividualClass");
            entity.HasOne<TeacherGroupClass>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.GroupClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_ScheduleRules_GroupClass");
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_ScheduleRules_ExactlyOneClass",
                    "(\"IndividualClassId\" IS NOT NULL) <> (\"GroupClassId\" IS NOT NULL)");
                table.HasCheckConstraint("CK_ScheduleRules_Days", "\"DaysMask\" BETWEEN 1 AND 127");
                table.HasCheckConstraint("CK_ScheduleRules_Time",
                    "\"StartMinute\" BETWEEN 0 AND 1439 AND \"StartMinute\" % 5 = 0 AND " +
                    "\"DurationMinutes\" BETWEEN 15 AND 240 AND \"DurationMinutes\" % 5 = 0 AND " +
                    "\"StartMinute\" + \"DurationMinutes\" <= 1440");
            });
        });

        modelBuilder.Entity<TeacherGroupEnrollment>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.WorkspaceId, x.GroupClassId, x.MembershipId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.StudentId });
            entity.HasOne(x => x.GroupClass).WithMany(x => x.Members)
                .HasForeignKey(x => new { x.WorkspaceId, x.GroupClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId })
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<TeacherUser>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Email).HasMaxLength(320);
            entity.Property(x => x.NormalizedEmail).HasMaxLength(320);
            entity.Property(x => x.PasswordHash).HasColumnType("text");
            entity.HasIndex(x => x.NormalizedEmail).IsUnique();
        });

        modelBuilder.Entity<TeacherSession>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => x.MembershipId);
            entity.HasOne(x => x.Membership).WithMany().HasForeignKey(x => x.MembershipId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<WorkspaceMembership>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Role).HasMaxLength(32);
            entity.HasIndex(x => new { x.WorkspaceId, x.TeacherUserId }).IsUnique();
            entity.HasOne(x => x.Workspace).WithMany(x => x.TeacherMemberships).HasForeignKey(x => x.WorkspaceId);
            entity.HasOne(x => x.TeacherUser).WithMany(x => x.WorkspaceMemberships).HasForeignKey(x => x.TeacherUserId);
        });

        modelBuilder.Entity<LearningProgram>(entity =>
        {
            entity.ToTable(table => table.HasCheckConstraint("CK_Programs_Code_NotEmpty", "length(\"Code\") > 0"));
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Code).HasMaxLength(64);
            entity.Property(x => x.DisplayName).HasMaxLength(200);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id });
            entity.HasIndex(x => new { x.WorkspaceId, x.Code }).IsUnique();
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId);
        });

        modelBuilder.Entity<Student>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.DisplayName).HasMaxLength(200);
        });

        modelBuilder.Entity<WorkspaceStudentMembership>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id, x.StudentId });
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id, x.StudentId, x.ProgramId })
                .HasName("AK_StudentMemberships_HomeworkIdentity");
            entity.Property(x => x.CodeHash).HasColumnType("bytea").HasMaxLength(32);
            entity.Property(x => x.ImportSource).HasMaxLength(64);
            entity.Property(x => x.ImportExternalId).HasMaxLength(200);
            entity.Property(x => x.Grade).HasMaxLength(32);
            entity.Property(x => x.GroupId).HasMaxLength(128);
            entity.Property(x => x.TargetScore).HasMaxLength(32);
            entity.Property(x => x.TargetGrade).HasMaxLength(32);
            entity.Property(x => x.InitialScore).HasMaxLength(32);
            entity.Property(x => x.InitialPrimaryScore).HasMaxLength(32);
            entity.Property(x => x.InitialGrade).HasMaxLength(32);
            entity.Property(x => x.ParentName).HasMaxLength(200);
            entity.Property(x => x.Notes).HasMaxLength(4096);
            entity.HasIndex(x => new { x.WorkspaceId, x.StudentId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.CodeHash }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.ImportSource, x.ImportExternalId })
                .IsUnique()
                .HasFilter("\"ImportSource\" IS NOT NULL AND \"ImportExternalId\" IS NOT NULL");
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId);
            entity.HasOne(x => x.Student).WithMany(x => x.WorkspaceMemberships).HasForeignKey(x => x.StudentId);
            entity.HasOne(x => x.Program).WithMany(x => x.StudentMemberships)
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_WorkspaceStudentMemberships_CodeHash_Length", "octet_length(\"CodeHash\") = 32");
                table.HasCheckConstraint("CK_WorkspaceStudentMemberships_ImportIdentity", "(\"ImportSource\" IS NULL) = (\"ImportExternalId\" IS NULL)");
            });
        });

        modelBuilder.Entity<StudentImportBatch>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Source).HasMaxLength(64);
            entity.Property(x => x.WorkbookDigest).HasMaxLength(64).IsFixedLength();
            entity.Property(x => x.ProgramMapDigest).HasMaxLength(64).IsFixedLength();
            entity.Property(x => x.Status).HasMaxLength(32);
            entity.HasIndex(x => new { x.WorkspaceId, x.Source, x.WorkbookDigest, x.ProgramMapDigest }).IsUnique();
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId).OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_StudentImportBatches_WorkbookDigest_Length", "length(\"WorkbookDigest\") = 64");
                table.HasCheckConstraint("CK_StudentImportBatches_ProgramMapDigest_Length", "length(\"ProgramMapDigest\") = 64");
                table.HasCheckConstraint("CK_StudentImportBatches_Counts", "\"RowCount\" >= 0 AND \"CreatedStudentCount\" >= 0 AND \"UnchangedStudentCount\" >= 0 AND \"CreatedStudentCount\" + \"UnchangedStudentCount\" = \"RowCount\"");
            });
        });

        modelBuilder.Entity<HomeworkCatalogItem>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.HomeworkId).HasMaxLength(128);
            entity.Property(x => x.Name).HasMaxLength(200);
            entity.Property(x => x.Url).HasMaxLength(2048);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id });
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id, x.ProgramId, x.HomeworkId })
                .HasName("AK_HomeworkCatalog_Identity");
            entity.HasIndex(x => new { x.WorkspaceId, x.ProgramId, x.HomeworkId }).IsUnique();
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Program).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_HomeworkCatalog_RequiredStrings", "length(\"HomeworkId\") > 0 AND length(\"Name\") > 0 AND length(\"Url\") > 0");
                table.HasCheckConstraint("CK_HomeworkCatalog_TaskAndOrder", "\"TaskNumber\" BETWEEN 1 AND 1000 AND \"SortOrder\" >= 0");
            });
        });

        modelBuilder.Entity<HomeworkAssignment>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id });
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id, x.MembershipId, x.StudentId, x.ProgramId })
                .HasName("AK_HomeworkAssignments_SubmissionIdentity");
            entity.Property(x => x.AssignmentRecordId).HasMaxLength(128);
            entity.Property(x => x.HomeworkId).HasMaxLength(128);
            entity.Property(x => x.Name).HasMaxLength(200);
            entity.Property(x => x.Url).HasMaxLength(2048);
            entity.Property(x => x.Status).HasMaxLength(32);
            entity.Property(x => x.HomeworkEventId).HasMaxLength(128);
            entity.Property(x => x.LegacyLessonId).HasMaxLength(128);
            entity.Property(x => x.SchemaVersion).HasMaxLength(64);
            entity.HasIndex(x => new { x.WorkspaceId, x.AssignmentRecordId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.ProgramId, x.HomeworkId, x.AssignedAt });
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId, x.ProgramId })
                .HasConstraintName("FK_HomeworkAssignments_MembershipIdentity")
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Program).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.CatalogItem).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.CatalogItemId, x.ProgramId, x.HomeworkId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.ProgramId, x.HomeworkId })
                .HasConstraintName("FK_HomeworkAssignments_CatalogIdentity")
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_HomeworkAssignments_RequiredStrings", "length(\"AssignmentRecordId\") > 0 AND length(\"HomeworkId\") > 0 AND length(\"Name\") > 0 AND length(\"Url\") > 0 AND length(\"Status\") > 0 AND length(\"SchemaVersion\") > 0");
                table.HasCheckConstraint("CK_HomeworkAssignments_Deadline", "\"DeadlineAt\" > \"AssignedAt\"");
                table.HasCheckConstraint("CK_HomeworkAssignments_TaskScore", "\"TaskNumber\" BETWEEN 1 AND 1000 AND (\"ScorePercent\" IS NULL OR \"ScorePercent\" BETWEEN 0 AND 100)");
            });
        });

        modelBuilder.Entity<HomeworkSubmission>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.EventId).HasMaxLength(128);
            entity.Property(x => x.SchemaVersion).HasMaxLength(64);
            entity.HasIndex(x => new { x.WorkspaceId, x.EventId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.AssignmentId, x.CompletedAt });
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Assignment).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.AssignmentId, x.MembershipId, x.StudentId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.MembershipId, x.StudentId, x.ProgramId })
                .HasConstraintName("FK_HomeworkSubmissions_AssignmentIdentity")
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Program).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_HomeworkSubmissions_RequiredStrings", "length(\"EventId\") > 0 AND length(\"SchemaVersion\") > 0");
                table.HasCheckConstraint("CK_HomeworkSubmissions_ScoreDuration", "\"ScorePercent\" BETWEEN 0 AND 100 AND \"DurationSeconds\" BETWEEN 0 AND 86400");
            });
        });

        modelBuilder.Entity<HomeworkImportBatch>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Source).HasMaxLength(64);
            entity.Property(x => x.WorkbookDigest).HasMaxLength(64).IsFixedLength();
            entity.Property(x => x.ProgramMapDigest).HasMaxLength(64).IsFixedLength();
            entity.Property(x => x.Status).HasMaxLength(32);
            entity.HasIndex(x => new { x.WorkspaceId, x.Source, x.WorkbookDigest, x.ProgramMapDigest })
                .IsUnique()
                .HasDatabaseName("IX_HomeworkImportBatches_Digests");
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_HomeworkImportBatches_WorkbookDigest_Length", "length(\"WorkbookDigest\") = 64");
                table.HasCheckConstraint("CK_HomeworkImportBatches_ProgramMapDigest_Length", "length(\"ProgramMapDigest\") = 64");
                table.HasCheckConstraint("CK_HomeworkImportBatches_Status", "\"Status\" = 'applied'");
                table.HasCheckConstraint("CK_HomeworkImportBatches_Counts", "\"CatalogRowCount\" >= 0 AND \"AssignmentRowCount\" >= 0 AND \"SubmissionRowCount\" >= 0 AND \"CatalogCreatedCount\" >= 0 AND \"CatalogUnchangedCount\" >= 0 AND \"CatalogCreatedCount\" + \"CatalogUnchangedCount\" = \"CatalogRowCount\" AND \"AssignmentCreatedCount\" >= 0 AND \"AssignmentUnchangedCount\" >= 0 AND \"AssignmentCreatedCount\" + \"AssignmentUnchangedCount\" = \"AssignmentRowCount\" AND \"SubmissionCreatedCount\" >= 0 AND \"SubmissionUnchangedCount\" >= 0 AND \"SubmissionCreatedCount\" + \"SubmissionUnchangedCount\" = \"SubmissionRowCount\"");
            });
        });

        modelBuilder.Entity<LessonRecording>(entity =>
        {
            entity.HasKey(x=>x.Id);entity.HasAlternateKey(x=>new{x.WorkspaceId,x.Id});
            entity.Property(x=>x.Title).HasMaxLength(250);entity.Property(x=>x.SourceUrl).HasMaxLength(2048);entity.Property(x=>x.Revision).HasDefaultValue(1);
            entity.HasOne<Lesson>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.LessonId}).HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_Recordings_Lesson");
        });
        modelBuilder.Entity<LessonRecordingOperation>(entity =>
        {
            entity.HasKey(x=>new{x.WorkspaceId,x.RequestId,x.Kind});entity.Property(x=>x.Kind).HasMaxLength(24);entity.Property(x=>x.PayloadHash).HasMaxLength(64);
            entity.HasOne<LessonRecording>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.RecordingId}).HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_RecordingOperations_Recording");
        });
        modelBuilder.Entity<Lesson>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id });
            entity.Property(x => x.LegacyLessonId).HasMaxLength(128);
            entity.Property(x => x.Title).HasMaxLength(50);
            entity.Property(x => x.Description).HasMaxLength(1000);
            entity.HasIndex(x => new { x.WorkspaceId, x.LegacyLessonId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.IndividualClassId });
            entity.HasIndex(x => new { x.WorkspaceId, x.GroupClassId });
            entity.HasOne<TeacherClass>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.IndividualClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<TeacherGroupClass>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.GroupClassId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_Lessons_LegacyId", "length(\"LegacyLessonId\") > 0");
                table.HasCheckConstraint("CK_Lessons_ClassLink",
                    "\"IndividualClassId\" IS NULL OR \"GroupClassId\" IS NULL");
            });
        });

        modelBuilder.Entity<LessonParticipant>(entity =>
        {
            entity.Property(x => x.Reaction).HasMaxLength(16);
            entity.Property(x => x.Feedback).HasMaxLength(2000);
            entity.HasKey(x => x.Id);
            entity.Property(x => x.TaskNumbers).HasMaxLength(2048);
            entity.Property(x => x.TopicComment).HasMaxLength(4096);
            entity.Property(x => x.AttendanceStatus).HasMaxLength(128);
            entity.HasIndex(x => new { x.WorkspaceId, x.LessonId, x.StudentId }).IsUnique();
            entity.HasOne(x => x.Lesson).WithMany(x => x.Participants)
                .HasForeignKey(x => new { x.WorkspaceId, x.LessonId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId, x.ProgramId })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_LessonParticipants_Duration", "\"DurationMinutes\" BETWEEN 1 AND 1440");
                table.HasCheckConstraint("CK_LessonParticipants_Attendance", "length(\"AttendanceStatus\") > 0");
            });
        });

        modelBuilder.Entity<SubscriptionSnapshot>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.LessonPrice).HasPrecision(12, 2);
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.StudentId, x.ProgramId })
                .HasDatabaseName("IX_SubscriptionSnapshots_MembershipIdentity");
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId, x.ProgramId })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_SubscriptionSnapshots_Package", "\"PackageSize\" BETWEEN 1 AND 1000");
                table.HasCheckConstraint("CK_SubscriptionSnapshots_PriceCount", "(\"LessonPrice\" IS NULL OR \"LessonPrice\" >= 0) AND (\"BaseLessonCount\" IS NULL OR \"BaseLessonCount\" >= 0)");
            });
        });

        modelBuilder.Entity<HistoricalMockResult>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.EventId).HasMaxLength(128);
            entity.Property(x => x.MockId).HasMaxLength(128);
            entity.Property(x => x.VariantName).HasMaxLength(200);
            entity.Property(x => x.SchemaVersion).HasMaxLength(64);
            entity.HasIndex(x => new { x.WorkspaceId, x.EventId }).IsUnique().HasDatabaseName("IX_MockResults_Event");
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.MockDate }).HasDatabaseName("IX_MockResults_StudentDate");
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.StudentId }).HasDatabaseName("IX_MockResults_Membership");
            entity.HasIndex(x => new { x.WorkspaceId, x.ProgramId }).HasDatabaseName("IX_MockResults_Program");
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId })
                .HasConstraintName("FK_MockResults_Membership")
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Program).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .HasConstraintName("FK_MockResults_Program")
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(t => t.HasCheckConstraint("CK_HistoricalMockResults_Scores",
                "(\"Score\" IS NULL OR \"Score\" BETWEEN 0 AND 100) AND \"PrimaryScore\" >= 0 AND \"MaxPrimaryScore\" > 0 AND \"ScorePercent\" BETWEEN 0 AND 100 AND \"DurationSeconds\" BETWEEN 0 AND 86400"));
        });

        modelBuilder.Entity<HistoricalMockTaskResult>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.EventId).HasMaxLength(128);
            entity.Property(x => x.MockId).HasMaxLength(128);
            entity.Property(x => x.TopicId).HasMaxLength(200);
            entity.Property(x => x.TopicName).HasMaxLength(200);
            entity.Property(x => x.SchemaVersion).HasMaxLength(64);
            entity.HasIndex(x => new { x.WorkspaceId, x.EventId, x.TaskNumber }).IsUnique().HasDatabaseName("IX_MockTasks_EventTask");
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.StudentId }).HasDatabaseName("IX_MockTasks_Membership");
            entity.HasIndex(x => new { x.WorkspaceId, x.ProgramId }).HasDatabaseName("IX_MockTasks_Program");
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId })
                .HasConstraintName("FK_MockTasks_Membership")
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Program).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .HasConstraintName("FK_MockTasks_Program")
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(t => t.HasCheckConstraint("CK_HistoricalMockTaskResults_Points",
                "\"TaskNumber\" BETWEEN 1 AND 1000 AND (\"EarnedPoints\" IS NULL OR \"EarnedPoints\" >= 0) AND (\"MaxPoints\" IS NULL OR \"MaxPoints\" > 0) AND (\"EarnedPoints\" IS NULL OR \"MaxPoints\" IS NULL OR \"EarnedPoints\" <= \"MaxPoints\")"));
        });

        modelBuilder.Entity<HistoricalMockSession>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.SessionId).HasMaxLength(128);
            entity.Property(x => x.MockId).HasMaxLength(128);
            entity.Property(x => x.Status).HasMaxLength(64);
            entity.Property(x => x.EventId).HasMaxLength(128);
            entity.Property(x => x.SchemaVersion).HasMaxLength(64);
            entity.Property(x => x.AnswersJson).HasColumnType("text");
            entity.Property(x => x.MockConfigJson).HasColumnType("text");
            entity.HasIndex(x => new { x.WorkspaceId, x.SessionId }).IsUnique().HasDatabaseName("IX_MockSessions_Session");
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.StudentId }).HasDatabaseName("IX_MockSessions_Membership");
            entity.HasIndex(x => new { x.WorkspaceId, x.ProgramId }).HasDatabaseName("IX_MockSessions_Program");
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId })
                .HasConstraintName("FK_MockSessions_Membership")
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Program).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .HasConstraintName("FK_MockSessions_Program")
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(t => t.HasCheckConstraint("CK_HistoricalMockSessions_Values",
                "\"DeadlineAt\" >= \"StartedAt\" AND (\"DurationSeconds\" IS NULL OR \"DurationSeconds\" BETWEEN 0 AND 86400) AND (\"ScorePercent\" IS NULL OR \"ScorePercent\" BETWEEN 0 AND 100)"));
        });

        modelBuilder.Entity<HistoricalMockVariant>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.MockId).HasMaxLength(128);
            entity.Property(x => x.VariantName).HasMaxLength(200);
            entity.Property(x => x.SchemaVersion).HasMaxLength(64);
            entity.Property(x => x.ConfigJson).HasColumnType("text");
            entity.HasIndex(x => new { x.WorkspaceId, x.ProgramId, x.MockId, x.VariantName })
                .IsUnique().HasDatabaseName("IX_MockVariants_NaturalKey");
            entity.HasOne(x => x.Program).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .HasConstraintName("FK_MockVariants_Program")
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(t => t.HasCheckConstraint("CK_HistoricalMockVariants_Values",
                "\"DurationSeconds\" BETWEEN 1 AND 86400 AND \"TaskCount\" BETWEEN 1 AND 1000"));
        });

        modelBuilder.Entity<HistoricalTestResult>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.EventId).HasMaxLength(128);
            entity.Property(x => x.TestId).HasMaxLength(128);
            entity.Property(x => x.TopicId).HasMaxLength(200);
            entity.Property(x => x.TopicName).HasMaxLength(200);
            entity.Property(x => x.SchemaVersion).HasMaxLength(64);
            entity.HasIndex(x => new { x.WorkspaceId, x.EventId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.TestId, x.TestDate });
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId })
                .HasConstraintName("FK_HistoricalTestResults_WorkspaceStudentMemberships_Identity")
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Program).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_HistoricalTestResults_Required", "length(\"EventId\") > 0 AND length(\"TestId\") > 0 AND length(\"TopicId\") > 0 AND length(\"TopicName\") > 0 AND length(\"SchemaVersion\") > 0");
                table.HasCheckConstraint("CK_HistoricalTestResults_Score", "\"TaskNumber\" BETWEEN 1 AND 1000 AND \"ScorePercent\" BETWEEN 0 AND 100 AND \"DurationSeconds\" BETWEEN 0 AND 86400 AND (\"CorrectCount\" IS NULL OR \"CorrectCount\" >= 0) AND (\"TotalCount\" IS NULL OR \"TotalCount\" > 0) AND (\"CorrectCount\" IS NULL OR \"TotalCount\" IS NULL OR \"CorrectCount\" <= \"TotalCount\")");
            });
        });

        modelBuilder.Entity<TestAttempt>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.EventId).HasMaxLength(128);
            entity.Property(x => x.TestId).HasMaxLength(128);
            entity.Property(x => x.Topic).HasMaxLength(200);
            entity.Property(x => x.SchemaVersion).HasMaxLength(64);
            entity.Property(x => x.MoscowMonthKey).HasMaxLength(7).IsFixedLength();
            entity.HasIndex(x => new { x.WorkspaceId, x.EventId }).IsUnique();
            entity.HasIndex(x => new { x.WorkspaceId, x.MembershipId, x.TestId, x.MoscowMonthKey, x.Percent, x.DurationSeconds, x.CompletedAt, x.Id })
                .HasDatabaseName("IX_TestAttempts_MonthlyBest")
                .IsDescending(false, false, false, false, true, false, false, false);
            entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Membership).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.MembershipId, x.StudentId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.StudentId })
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(x => x.Program).WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id })
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_TestAttempts_RequiredStrings", "length(\"EventId\") > 0 AND length(\"TestId\") > 0 AND length(\"Topic\") > 0 AND length(\"SchemaVersion\") > 0");
                table.HasCheckConstraint("CK_TestAttempts_CountsAndPercent", "\"TaskNumber\" BETWEEN 1 AND 1000 AND \"Total\" BETWEEN 1 AND 10000 AND \"Correct\" BETWEEN 0 AND \"Total\" AND \"Percent\" = (\"Correct\" * 100 / \"Total\")");
                table.HasCheckConstraint("CK_TestAttempts_TimestampsAndDuration", "\"CompletedAt\" >= \"StartedAt\" AND \"DurationSeconds\" BETWEEN 0 AND 86400 AND \"CompletedAt\" - \"StartedAt\" <= interval '1 day' AND \"DurationSeconds\" = round(extract(epoch from (\"CompletedAt\" - \"StartedAt\")))::integer");
                table.HasCheckConstraint("CK_TestAttempts_MoscowMonthKey", "\"MoscowMonthKey\" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND \"MoscowMonthKey\" = (lpad(extract(year from (\"CompletedAt\" AT TIME ZONE 'Europe/Moscow'))::integer::text, 4, '0') || '-' || lpad(extract(month from (\"CompletedAt\" AT TIME ZONE 'Europe/Moscow'))::integer::text, 2, '0'))");
            });
        });
    }
}
