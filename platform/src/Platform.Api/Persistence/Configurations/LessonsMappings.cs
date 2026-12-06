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

internal sealed class LessonRecordingMapping : IEntityTypeConfiguration<LessonRecording>
{
    public void Configure(EntityTypeBuilder<LessonRecording> entity)
    {
        entity.HasKey(x=>x.Id);entity.HasAlternateKey(x=>new{x.WorkspaceId,x.Id});
        entity.Property(x=>x.Title).HasMaxLength(250);entity.Property(x=>x.SourceUrl).HasMaxLength(2048);entity.Property(x=>x.Revision).HasDefaultValue(1);
        entity.HasOne<Lesson>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.LessonId}).HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_Recordings_Lesson");
    }
}

internal sealed class LessonRecordingOperationMapping : IEntityTypeConfiguration<LessonRecordingOperation>
{
    public void Configure(EntityTypeBuilder<LessonRecordingOperation> entity)
    {
        entity.HasKey(x=>new{x.WorkspaceId,x.RequestId,x.Kind});entity.Property(x=>x.Kind).HasMaxLength(24);entity.Property(x=>x.PayloadHash).HasMaxLength(64);
        entity.HasOne<LessonRecording>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.RecordingId}).HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_RecordingOperations_Recording");
    }
}

internal sealed class LessonMapping : IEntityTypeConfiguration<Lesson>
{
    public void Configure(EntityTypeBuilder<Lesson> entity)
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
    }
}

internal sealed class LessonParticipantMapping : IEntityTypeConfiguration<LessonParticipant>
{
    public void Configure(EntityTypeBuilder<LessonParticipant> entity)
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
    }
}
