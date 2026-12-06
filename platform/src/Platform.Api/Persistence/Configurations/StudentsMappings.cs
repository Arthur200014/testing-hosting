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

internal sealed class LearningProgramMapping : IEntityTypeConfiguration<LearningProgram>
{
    public void Configure(EntityTypeBuilder<LearningProgram> entity)
    {
        entity.ToTable(table => table.HasCheckConstraint("CK_Programs_Code_NotEmpty", "length(\"Code\") > 0"));
        entity.HasKey(x => x.Id);
        entity.Property(x => x.Code).HasMaxLength(64);
        entity.Property(x => x.DisplayName).HasMaxLength(200);
        entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id });
        entity.HasIndex(x => new { x.WorkspaceId, x.Code }).IsUnique();
        entity.HasOne(x => x.Workspace).WithMany().HasForeignKey(x => x.WorkspaceId);
    }
}

internal sealed class StudentMapping : IEntityTypeConfiguration<Student>
{
    public void Configure(EntityTypeBuilder<Student> entity)
    {
        entity.HasKey(x => x.Id);
        entity.Property(x => x.DisplayName).HasMaxLength(200);
    }
}

internal sealed class WorkspaceStudentMembershipMapping : IEntityTypeConfiguration<WorkspaceStudentMembership>
{
    public void Configure(EntityTypeBuilder<WorkspaceStudentMembership> entity)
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
    }
}

internal sealed class StudentImportBatchMapping : IEntityTypeConfiguration<StudentImportBatch>
{
    public void Configure(EntityTypeBuilder<StudentImportBatch> entity)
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
    }
}
