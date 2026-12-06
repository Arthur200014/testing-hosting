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

internal sealed class HistoricalMockResultMapping : IEntityTypeConfiguration<HistoricalMockResult>
{
    public void Configure(EntityTypeBuilder<HistoricalMockResult> entity)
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
    }
}

internal sealed class HistoricalMockTaskResultMapping : IEntityTypeConfiguration<HistoricalMockTaskResult>
{
    public void Configure(EntityTypeBuilder<HistoricalMockTaskResult> entity)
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
    }
}

internal sealed class HistoricalMockSessionMapping : IEntityTypeConfiguration<HistoricalMockSession>
{
    public void Configure(EntityTypeBuilder<HistoricalMockSession> entity)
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
    }
}

internal sealed class HistoricalMockVariantMapping : IEntityTypeConfiguration<HistoricalMockVariant>
{
    public void Configure(EntityTypeBuilder<HistoricalMockVariant> entity)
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
    }
}

internal sealed class HistoricalTestResultMapping : IEntityTypeConfiguration<HistoricalTestResult>
{
    public void Configure(EntityTypeBuilder<HistoricalTestResult> entity)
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
    }
}

internal sealed class TestAttemptMapping : IEntityTypeConfiguration<TestAttempt>
{
    public void Configure(EntityTypeBuilder<TestAttempt> entity)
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
    }
}
