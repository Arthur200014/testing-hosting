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

internal sealed class TeacherPeriodPlanMapping : IEntityTypeConfiguration<TeacherPeriodPlan>
{
    public void Configure(EntityTypeBuilder<TeacherPeriodPlan> entity)
    {
        entity.HasKey(x => new { x.WorkspaceId, x.Id });
        entity.ToTable("TeacherPeriodPlans");
        entity.HasOne<Workspace>().WithMany().HasForeignKey(x => x.WorkspaceId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class TeacherClassMapping : IEntityTypeConfiguration<TeacherClass>
{
    public void Configure(EntityTypeBuilder<TeacherClass> entity)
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
            table.HasCheckConstraint("CK_TeacherClasses_StudentPair", "(\"StudentMembershipId\" IS NULL) = (\"StudentId\" IS NULL)");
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
    }
}

internal sealed class TeacherGroupClassMapping : IEntityTypeConfiguration<TeacherGroupClass>
{
    public void Configure(EntityTypeBuilder<TeacherGroupClass> entity)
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
    }
}

internal sealed class TeacherScheduleRuleMapping : IEntityTypeConfiguration<TeacherScheduleRule>
{
    public void Configure(EntityTypeBuilder<TeacherScheduleRule> entity)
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
            table.HasCheckConstraint("CK_ScheduleRules_DateBounds",
                "(\"StartsOn\" IS NULL AND \"EndsOn\" IS NULL) OR (\"StartsOn\" IS NOT NULL AND \"EndsOn\" IS NOT NULL AND \"StartsOn\" <= \"EndsOn\")");
            table.HasCheckConstraint("CK_ScheduleRules_Time",
                "\"StartMinute\" BETWEEN 0 AND 1439 AND \"StartMinute\" % 5 = 0 AND " +
                "\"DurationMinutes\" BETWEEN 15 AND 240 AND \"DurationMinutes\" % 5 = 0 AND " +
                "\"StartMinute\" + \"DurationMinutes\" <= 1440");
        });
    }
}

internal sealed class TeacherGroupEnrollmentMapping : IEntityTypeConfiguration<TeacherGroupEnrollment>
{
    public void Configure(EntityTypeBuilder<TeacherGroupEnrollment> entity)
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
    }
}
