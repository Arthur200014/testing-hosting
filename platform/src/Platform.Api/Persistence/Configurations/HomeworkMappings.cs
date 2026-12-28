using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Mocks;
using TestingHosting.Platform.Subscriptions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.TestAttempts;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Persistence.Configurations;

internal sealed class NativeHomeworkTaskMapping : IEntityTypeConfiguration<NativeHomeworkTask>
{
    public void Configure(EntityTypeBuilder<NativeHomeworkTask> entity)
    {
        entity.HasKey(x => x.Id);
        entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id, x.ProgramId });
        entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();
        entity.HasIndex(x => new { x.WorkspaceId, x.SupersedesTaskId, x.ProgramId }).IsUnique()
            .HasFilter("\"SupersedesTaskId\" IS NOT NULL").HasDatabaseName("IX_NativeHomeworkTasks_Supersession");
        entity.HasOne<NativeHomeworkTask>().WithMany()
            .HasForeignKey(x => new { x.WorkspaceId, x.SupersedesTaskId, x.ProgramId })
            .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.ProgramId }).OnDelete(DeleteBehavior.Restrict)
            .HasConstraintName("FK_NativeHomeworkTasks_Supersedes");
        entity.ToTable(t => t.HasCheckConstraint("CK_NativeHomeworkTasks_Supersedes",
            "\"SupersedesTaskId\" IS NULL OR (\"SupersedesTaskId\" <> \"Id\" AND \"StructuredSpec\" IS NOT NULL)"));
        entity.Property(x => x.Title).HasMaxLength(200);
        entity.Property(x => x.Prompt).HasMaxLength(10000);
        entity.HasOne<LearningProgram>().WithMany()
            .HasForeignKey(x => new { x.WorkspaceId, x.ProgramId })
            .HasPrincipalKey(x => new { x.WorkspaceId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        entity.ToTable(t => t.HasCheckConstraint("CK_NativeHomeworkTasks_Content",
            "length(\"Title\") > 0 AND length(\"Prompt\") > 0"));
    }
}

internal sealed class NativeHomeworkAssignmentMapping : IEntityTypeConfiguration<NativeHomeworkAssignment>
{
    public void Configure(EntityTypeBuilder<NativeHomeworkAssignment> entity)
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
        entity.Property(x => x.SubmissionAttachmentSha256).HasMaxLength(64);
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
            "\"DeadlineAt\" > \"AssignedAt\" AND ((\"Answer\" IS NULL AND \"SubmittedAt\" IS NULL AND \"SubmissionId\" IS NULL AND \"SubmissionAttachmentId\" IS NULL AND \"SubmissionAttachmentSha256\" IS NULL) OR (\"SubmittedAt\" IS NOT NULL AND \"SubmissionId\" IS NOT NULL AND ((\"Answer\" IS NOT NULL AND length(\"Answer\") > 0) OR \"SubmissionAttachmentId\" IS NOT NULL) AND ((\"SubmissionAttachmentId\" IS NULL AND \"SubmissionAttachmentSha256\" IS NULL) OR (\"SubmissionAttachmentId\" IS NOT NULL AND \"SubmissionAttachmentSha256\" IS NOT NULL AND \"SubmissionAttachmentSha256\" ~ '^[0-9a-f]{64}$'))))"));
    }
}

internal sealed class HomeworkCatalogItemMapping : IEntityTypeConfiguration<HomeworkCatalogItem>
{
    public void Configure(EntityTypeBuilder<HomeworkCatalogItem> entity)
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
    }
}

internal sealed class HomeworkAssignmentMapping : IEntityTypeConfiguration<HomeworkAssignment>
{
    public void Configure(EntityTypeBuilder<HomeworkAssignment> entity)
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
    }
}

internal sealed class HomeworkSubmissionMapping : IEntityTypeConfiguration<HomeworkSubmission>
{
    public void Configure(EntityTypeBuilder<HomeworkSubmission> entity)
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
    }
}

internal sealed class HomeworkImportBatchMapping : IEntityTypeConfiguration<HomeworkImportBatch>
{
    public void Configure(EntityTypeBuilder<HomeworkImportBatch> entity)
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
    }
}
