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

internal sealed class TeacherLessonTopicLinkMapping : IEntityTypeConfiguration<TeacherLessonTopicLink>
{
    public void Configure(EntityTypeBuilder<TeacherLessonTopicLink> entity)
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
    }
}

internal sealed class TeacherLessonMaterialLinkMapping : IEntityTypeConfiguration<TeacherLessonMaterialLink>
{
    public void Configure(EntityTypeBuilder<TeacherLessonMaterialLink> entity)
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
    }
}

internal sealed class TeacherClassTopicMapping : IEntityTypeConfiguration<TeacherClassTopic>
{
    public void Configure(EntityTypeBuilder<TeacherClassTopic> entity)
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
    }
}

internal sealed class TeacherTopicMaterialLinkMapping : IEntityTypeConfiguration<TeacherTopicMaterialLink>
{
    public void Configure(EntityTypeBuilder<TeacherTopicMaterialLink> entity)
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
    }
}

internal sealed class TeacherTopicTaskLinkMapping : IEntityTypeConfiguration<TeacherTopicTaskLink>
{
    public void Configure(EntityTypeBuilder<TeacherTopicTaskLink> entity)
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
    }
}

internal sealed class TeacherLibraryFolderMapping : IEntityTypeConfiguration<TeacherLibraryFolder>
{
    public void Configure(EntityTypeBuilder<TeacherLibraryFolder> entity)
    {
        entity.HasKey(x=>x.Id);entity.HasAlternateKey(x=>new{x.WorkspaceId,x.Id});
        entity.Property(x=>x.Title).HasMaxLength(100);entity.Property(x=>x.Revision).HasDefaultValue(1);
        entity.HasOne<Workspace>().WithMany().HasForeignKey(x=>x.WorkspaceId).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_LibraryFolders_Workspace");
    }
}

internal sealed class TeacherLibraryFolderOperationMapping : IEntityTypeConfiguration<TeacherLibraryFolderOperation>
{
    public void Configure(EntityTypeBuilder<TeacherLibraryFolderOperation> entity)
    {
        entity.HasKey(x=>new{x.WorkspaceId,x.RequestId,x.Kind});
        entity.Property(x=>x.Kind).HasMaxLength(24);entity.Property(x=>x.PayloadHash).HasMaxLength(64);
        entity.HasOne<TeacherLibraryFolder>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.FolderId})
            .HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_LibraryFolderOperations_Folder");
    }
}

internal sealed class TeacherMaterialOperationMapping : IEntityTypeConfiguration<TeacherMaterialOperation>
{
    public void Configure(EntityTypeBuilder<TeacherMaterialOperation> entity)
    {
        entity.HasKey(x=>new{x.WorkspaceId,x.RequestId,x.Kind});
        entity.Property(x=>x.Kind).HasMaxLength(24);entity.Property(x=>x.PayloadHash).HasMaxLength(64);
        entity.HasOne<TeacherMaterial>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.MaterialId})
            .HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_MaterialOperations_Material");
    }
}

internal sealed class TeacherFileAssetMapping : IEntityTypeConfiguration<TeacherFileAsset>
{
    public void Configure(EntityTypeBuilder<TeacherFileAsset> entity)
    {
        entity.HasKey(x=>x.Id);entity.HasAlternateKey(x=>new{x.WorkspaceId,x.Id});
        entity.HasIndex(x=>new{x.WorkspaceId,x.RequestId}).IsUnique();
        entity.Property(x=>x.FileName).HasMaxLength(180);entity.Property(x=>x.ContentType).HasMaxLength(80);
        entity.Property(x=>x.Sha256).HasMaxLength(64);entity.Property(x=>x.UploadTitle).HasMaxLength(250);
        entity.Property(x=>x.PrimaryObjectKey).HasMaxLength(96);
        entity.HasOne<Workspace>().WithMany().HasForeignKey(x=>x.WorkspaceId).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_FileAssets_Workspace");
        entity.ToTable(t=>t.HasCheckConstraint("CK_FileAssets_Size","\"SizeBytes\" BETWEEN 1 AND 5242880"));
    }
}

internal sealed class TeacherFileContentMapping : IEntityTypeConfiguration<TeacherFileContent>
{
    public void Configure(EntityTypeBuilder<TeacherFileContent> entity)
    {
        entity.HasKey(x=>new{x.WorkspaceId,x.FileId});entity.Property(x=>x.Bytes).HasColumnType("bytea");
        entity.HasOne<TeacherFileAsset>().WithMany().HasForeignKey(x=>new{x.WorkspaceId,x.FileId})
            .HasPrincipalKey(x=>new{x.WorkspaceId,x.Id}).OnDelete(DeleteBehavior.Restrict).HasConstraintName("FK_FileContents_Asset");
        entity.ToTable(t=>t.HasCheckConstraint("CK_FileContents_Size","octet_length(\"Bytes\") BETWEEN 1 AND 5242880"));
    }
}

internal sealed class TeacherMaterialMapping : IEntityTypeConfiguration<TeacherMaterial>
{
    public void Configure(EntityTypeBuilder<TeacherMaterial> entity)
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
    }
}

internal sealed class TeacherClassMaterialLinkMapping : IEntityTypeConfiguration<TeacherClassMaterialLink>
{
    public void Configure(EntityTypeBuilder<TeacherClassMaterialLink> entity)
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
    }
}
