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

internal sealed class WorkspaceMapping : IEntityTypeConfiguration<Workspace>
{
    public void Configure(EntityTypeBuilder<Workspace> entity)
    {
        entity.HasKey(x => x.Id);
        entity.Property(x => x.Slug).HasMaxLength(63);
        entity.HasIndex(x => x.Slug).IsUnique();
    }
}

internal sealed class TeacherUserMapping : IEntityTypeConfiguration<TeacherUser>
{
    public void Configure(EntityTypeBuilder<TeacherUser> entity)
    {
        entity.HasKey(x => x.Id);
        entity.Property(x => x.Email).HasMaxLength(320);
        entity.Property(x => x.NormalizedEmail).HasMaxLength(320);
        entity.Property(x => x.PasswordHash).HasColumnType("text");
        entity.HasIndex(x => x.NormalizedEmail).IsUnique();
    }
}

internal sealed class TeacherSessionMapping : IEntityTypeConfiguration<TeacherSession>
{
    public void Configure(EntityTypeBuilder<TeacherSession> entity)
    {
        entity.HasKey(x => x.Id);
        entity.HasIndex(x => x.MembershipId);
        entity.HasOne(x => x.Membership).WithMany().HasForeignKey(x => x.MembershipId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class WorkspaceMembershipMapping : IEntityTypeConfiguration<WorkspaceMembership>
{
    public void Configure(EntityTypeBuilder<WorkspaceMembership> entity)
    {
        entity.HasKey(x => x.Id);
        entity.Property(x => x.Role).HasMaxLength(32);
        entity.HasIndex(x => new { x.WorkspaceId, x.TeacherUserId }).IsUnique();
        entity.HasOne(x => x.Workspace).WithMany(x => x.TeacherMemberships).HasForeignKey(x => x.WorkspaceId);
        entity.HasOne(x => x.TeacherUser).WithMany(x => x.WorkspaceMemberships).HasForeignKey(x => x.TeacherUserId);
    }
}
