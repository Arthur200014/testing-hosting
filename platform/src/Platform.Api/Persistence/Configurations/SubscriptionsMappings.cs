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

internal sealed class SubscriptionSnapshotMapping : IEntityTypeConfiguration<SubscriptionSnapshot>
{
    public void Configure(EntityTypeBuilder<SubscriptionSnapshot> entity)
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
    }
}
