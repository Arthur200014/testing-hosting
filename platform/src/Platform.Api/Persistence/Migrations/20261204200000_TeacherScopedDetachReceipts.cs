using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261204200000_TeacherScopedDetachReceipts")]
public sealed class TeacherScopedDetachReceipts : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."TeacherScopedDetachReceipts" (
            workspace_id uuid NOT NULL,
            request_id uuid NOT NULL,
            kind varchar(24) NOT NULL,
            material_id uuid NOT NULL,
            link_id uuid NOT NULL,
            individual_class_id uuid,
            group_class_id uuid,
            topic_id uuid,
            lesson_id uuid,
            PRIMARY KEY (workspace_id,request_id,kind),
            FOREIGN KEY (workspace_id,request_id,kind)
                REFERENCES platform."TeacherMaterialOperations" ("WorkspaceId","RequestId","Kind") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,material_id)
                REFERENCES platform."TeacherMaterials" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,individual_class_id)
                REFERENCES platform."TeacherClasses" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,group_class_id)
                REFERENCES platform."TeacherGroupClasses" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,topic_id)
                REFERENCES platform."TeacherClassTopics" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,lesson_id)
                REFERENCES platform."Lessons" ("WorkspaceId","Id") ON DELETE RESTRICT,
            CHECK (num_nonnulls(individual_class_id,group_class_id,topic_id,lesson_id)=1),
            CHECK ((kind='unlink-class' AND (individual_class_id IS NOT NULL OR group_class_id IS NOT NULL))
                OR (kind='unlink-topic' AND topic_id IS NOT NULL)
                OR (kind='unlink-lesson' AND lesson_id IS NOT NULL))
        );
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM platform."TeacherScopedDetachReceipts") THEN
            RAISE EXCEPTION 'Cannot discard scoped detachment history';
          END IF;
        END $$;
        DROP TABLE platform."TeacherScopedDetachReceipts";
        """);
}
