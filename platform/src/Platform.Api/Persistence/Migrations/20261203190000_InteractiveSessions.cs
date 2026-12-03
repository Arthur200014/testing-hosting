using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261203190000_InteractiveSessions")]
public sealed class InteractiveSessions : Migration
{
    // Additive, independent of board data and existing homework/report weights.
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        CREATE TABLE platform."InteractiveSessions" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            id uuid NOT NULL,
            material_id varchar(100) NOT NULL,
            material_version integer NOT NULL CHECK (material_version > 0),
            mode varchar(20) NOT NULL CHECK (mode IN ('teacher-led','shared','personal')),
            individual_class_id uuid,
            group_class_id uuid,
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (workspace_id,id),
            FOREIGN KEY (workspace_id,individual_class_id) REFERENCES platform."TeacherClasses" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,group_class_id) REFERENCES platform."TeacherGroupClasses" ("WorkspaceId","Id") ON DELETE RESTRICT,
            CHECK (num_nonnulls(individual_class_id,group_class_id)=1)
        );
        CREATE TABLE platform."InteractiveParticipants" (
            workspace_id uuid NOT NULL,
            session_id uuid NOT NULL,
            membership_id uuid NOT NULL,
            student_id uuid NOT NULL,
            PRIMARY KEY (workspace_id,session_id,membership_id),
            FOREIGN KEY (workspace_id,session_id) REFERENCES platform."InteractiveSessions" (workspace_id,id) ON DELETE CASCADE,
            FOREIGN KEY (workspace_id,membership_id,student_id) REFERENCES platform."WorkspaceStudentMemberships" ("WorkspaceId","Id","StudentId") ON DELETE RESTRICT
        );
        CREATE INDEX "IX_InteractiveParticipants_Member" ON platform."InteractiveParticipants" (workspace_id,membership_id,session_id);
        CREATE TABLE platform."InteractiveStreams" (
            workspace_id uuid NOT NULL,
            session_id uuid NOT NULL,
            stream varchar(48) NOT NULL,
            revision integer NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 4096),
            bytes integer NOT NULL DEFAULT 0 CHECK (bytes BETWEEN 0 AND 16777216),
            PRIMARY KEY (workspace_id,session_id,stream),
            FOREIGN KEY (workspace_id,session_id) REFERENCES platform."InteractiveSessions" (workspace_id,id) ON DELETE CASCADE
        );
        CREATE TABLE platform."InteractiveEvents" (
            workspace_id uuid NOT NULL,
            session_id uuid NOT NULL,
            stream varchar(48) NOT NULL,
            revision integer NOT NULL CHECK (revision > 0),
            actor uuid NOT NULL,
            operation_id uuid NOT NULL,
            kind varchar(20) NOT NULL,
            target varchar(128) NOT NULL,
            value jsonb NOT NULL,
            base_revision integer NOT NULL CHECK (base_revision >= 0),
            PRIMARY KEY (workspace_id,session_id,stream,revision),
            UNIQUE (workspace_id,session_id,stream,actor,operation_id),
            FOREIGN KEY (workspace_id,session_id,stream)
                REFERENCES platform."InteractiveStreams" (workspace_id,session_id,stream) ON DELETE CASCADE
        );
        """);

    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        DROP TABLE platform."InteractiveEvents";
        DROP TABLE platform."InteractiveStreams";
        DROP TABLE platform."InteractiveParticipants";
        DROP TABLE platform."InteractiveSessions";
        """);
}
