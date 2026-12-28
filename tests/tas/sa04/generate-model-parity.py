#!/usr/bin/env python3
"""Generate a test-only copy of the pre-refactor mapping from an exact Git commit."""
import pathlib
import subprocess
baseline = "e6fa92a66a46b7637428cba455d160ea24db3dcc"
source = subprocess.check_output(["git", "show", baseline + ":platform/src/Platform.Api/Persistence/PlatformDbContext.cs"], text=True)
start = source.index("public sealed class PlatformDbContext(")
sets = source.index("    public DbSet<Workspace> Workspaces", start)
old = source[:start] + "public sealed class Sa04BaselineContext(DbContextOptions<Sa04BaselineContext> options) : DbContext(options)\n{\n" + source[sets:]
# SA-09 deliberately adds one nullable, bounded column after the refactor.
# The historical mapping is generated against current entity classes, so it
# discovers this field automatically as unbounded text without this exact overlay.
asset_title = "entity.Property(x=>x.Sha256).HasMaxLength(64);entity.Property(x=>x.UploadTitle).HasMaxLength(250);"
if old.count(asset_title) != 1:
    raise RuntimeError("The historic SA-04 file metadata mapping changed")
old = old.replace(asset_title, asset_title + "\n            entity.Property(x=>x.PrimaryObjectKey).HasMaxLength(96);", 1)
# SA-11 attachment migration 20261224190000 intentionally adds a nullable UUID
# and a bounded SHA-256 column, and permits sealed attachment-only submissions.
# The generated context sees current entity properties via conventions; preserve
# the precise EF model changes approved by that migration. Do not copy current
# mapping at runtime or infer new changes: each overlay is fixed and fail-closed.
attachment_anchor = "entity.Property(x => x.Answer).HasMaxLength(10000);"
old_deadline = r'''entity.ToTable(t => t.HasCheckConstraint("CK_NativeHomeworkAssignments_DeadlineAnswer",
                "\"DeadlineAt\" > \"AssignedAt\" AND ((\"Answer\" IS NULL AND \"SubmittedAt\" IS NULL AND \"SubmissionId\" IS NULL) OR (length(\"Answer\") > 0 AND \"SubmittedAt\" IS NOT NULL AND \"SubmissionId\" IS NOT NULL))"));'''
new_deadline = r'''entity.ToTable(t => t.HasCheckConstraint("CK_NativeHomeworkAssignments_DeadlineAnswer",
                "\"DeadlineAt\" > \"AssignedAt\" AND ((\"Answer\" IS NULL AND \"SubmittedAt\" IS NULL AND \"SubmissionId\" IS NULL AND \"SubmissionAttachmentId\" IS NULL AND \"SubmissionAttachmentSha256\" IS NULL) OR (\"SubmittedAt\" IS NOT NULL AND \"SubmissionId\" IS NOT NULL AND ((\"Answer\" IS NOT NULL AND length(\"Answer\") > 0) OR \"SubmissionAttachmentId\" IS NOT NULL) AND ((\"SubmissionAttachmentId\" IS NULL AND \"SubmissionAttachmentSha256\" IS NULL) OR (\"SubmissionAttachmentId\" IS NOT NULL AND \"SubmissionAttachmentSha256\" IS NOT NULL AND \"SubmissionAttachmentSha256\" ~ '^[0-9a-f]{64}$'))))"));'''
if old.count(attachment_anchor) != 1 or old.count(old_deadline) != 1:
    raise RuntimeError("The historic SA-04 homework assignment mapping changed")
old = old.replace(attachment_anchor, attachment_anchor + "\n            entity.Property(x => x.SubmissionAttachmentSha256).HasMaxLength(64);", 1)
old = old.replace(old_deadline, new_deadline, 1)
# Invite-first individual classes allow the two pupil keys to be jointly null.
# EF conventions already discover nullable current properties and the optional
# composite relationship. Overlay only the exact additional pair constraint
# introduced by 20261225010000; keep the historic scoped FK and all other SQL.
teacher_class_anchor = r"""table.HasCheckConstraint("CK_TeacherClasses_Kind", "\"Kind\" = 'individual'");"""
student_pair_constraint = r"""table.HasCheckConstraint("CK_TeacherClasses_StudentPair", "(\"StudentMembershipId\" IS NULL) = (\"StudentId\" IS NULL)");"""
if old.count(teacher_class_anchor) != 1:
    raise RuntimeError("The historic SA-04 individual class kind mapping changed")
old = old.replace(teacher_class_anchor, teacher_class_anchor + "\n                " + student_pair_constraint, 1)
# Class scheduling migration 20261226000000 explicitly adds the date-bounds constraint.
schedule_days = r'''table.HasCheckConstraint("CK_ScheduleRules_Days", "\"DaysMask\" BETWEEN 1 AND 127");'''
schedule_date = r'''table.HasCheckConstraint("CK_ScheduleRules_DateBounds", "(\"StartsOn\" IS NULL AND \"EndsOn\" IS NULL) OR (\"StartsOn\" IS NOT NULL AND \"EndsOn\" IS NOT NULL AND \"StartsOn\" <= \"EndsOn\")");'''
if old.count(schedule_days) != 1:
    raise RuntimeError("The historic SA-04 schedule day mapping changed")
old = old.replace(schedule_days, schedule_days + "\n                " + schedule_date, 1)
# Native homework template version migration 20261228010000 deliberately
# adds one nullable, immutable predecessor FK and forbids forks. The historic
# model discovers the property, but must explicitly mirror only this reviewed
# additive relation, index, and constraint.
template_anchor = """modelBuilder.Entity<NativeHomeworkTask>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasAlternateKey(x => new { x.WorkspaceId, x.Id, x.ProgramId });
            entity.HasIndex(x => new { x.WorkspaceId, x.RequestId }).IsUnique();"""
template_versions = r"""
            entity.HasIndex(x => new { x.WorkspaceId, x.SupersedesTaskId, x.ProgramId }).IsUnique()
                .HasFilter("\"SupersedesTaskId\" IS NOT NULL").HasDatabaseName("IX_NativeHomeworkTasks_Supersession");
            entity.HasOne<NativeHomeworkTask>().WithMany()
                .HasForeignKey(x => new { x.WorkspaceId, x.SupersedesTaskId, x.ProgramId })
                .HasPrincipalKey(x => new { x.WorkspaceId, x.Id, x.ProgramId }).OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("FK_NativeHomeworkTasks_Supersedes");
            entity.ToTable(t => t.HasCheckConstraint("CK_NativeHomeworkTasks_Supersedes",
                "\"SupersedesTaskId\" IS NULL OR (\"SupersedesTaskId\" <> \"Id\" AND \"StructuredSpec\" IS NOT NULL)"));"""
if old.count(template_anchor) != 1:
    raise RuntimeError("The historic SA-04 homework template mapping changed")
old = old.replace(template_anchor, template_anchor + template_versions, 1)
test_dir = pathlib.Path("platform/tests/Platform.Api.IntegrationTests")
(test_dir / "Sa04BaselineContext.generated.cs").write_text(old)
(test_dir / "Sa04ModelParity.generated.cs").write_text("""using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa04ModelParity
{
    [Fact]
    public void RelationalCreateSqlExactlyMatchesPreRefactorModel()
    {
        // GenerateCreateScript does not connect to any database.
        const string cs = "Host=localhost;Database=platform_tests;Username=platform_tests;Password=unused";
        using var old = new Sa04BaselineContext(new DbContextOptionsBuilder<Sa04BaselineContext>().UseNpgsql(cs).Options);
        using var next = new PlatformDbContext(new DbContextOptionsBuilder<PlatformDbContext>().UseNpgsql(cs).Options);
        Assert.Equal(old.Database.GenerateCreateScript(), next.Database.GenerateCreateScript());
    }
}
""")

