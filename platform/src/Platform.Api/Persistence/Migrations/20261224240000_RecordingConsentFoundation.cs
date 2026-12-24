using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224240000_RecordingConsentFoundation")]
public sealed class RecordingConsentFoundation : Migration
{
    // Consent/lifecycle only. Every row must be marked synthetic until a
    // separately authorized real egress, admission and retention migration.
    // No recording bytes, URLs, object keys or external operation credentials.
    protected override void Up(MigrationBuilder m)=>m.Sql("""
        CREATE TABLE platform."RecordingConsentSessions" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            id uuid NOT NULL CHECK (id<>'00000000-0000-0000-0000-000000000000'),
            lesson_id uuid NOT NULL,
            call_session_id uuid NOT NULL CHECK (call_session_id<>'00000000-0000-0000-0000-000000000000'),
            generation integer NOT NULL CHECK (generation>0),
            class_kind integer NOT NULL CHECK (class_kind IN (1,2)),
            class_id uuid NOT NULL,
            binding_sha256 text NOT NULL CHECK (binding_sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
            roster_sha256 text NOT NULL CHECK (roster_sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
            initiator_member_id uuid NOT NULL,
            initiator_user_id uuid NOT NULL,
            policy_version text NOT NULL CHECK (policy_version='recording-consent-v1'),
            fixture_only boolean NOT NULL CHECK (fixture_only),
            state text NOT NULL CHECK (state IN ('consent_pending','starting','recording','stopping','stopped','cancelled','failed')),
            revision integer NOT NULL CHECK (revision BETWEEN 1 AND 256),
            created_at timestamptz NOT NULL,
            consent_until timestamptz NOT NULL CHECK (consent_until>created_at AND consent_until<=created_at+interval '10 minutes'),
            retain_until timestamptz NOT NULL CHECK (retain_until>created_at AND retain_until<=created_at+interval '30 days'),
            start_operation_id uuid,
            recording_until timestamptz,
            PRIMARY KEY (workspace_id,id),
            UNIQUE (workspace_id,call_session_id,generation),
            FOREIGN KEY (workspace_id,initiator_member_id) REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (initiator_user_id) REFERENCES platform."TeacherUsers" ("Id") ON DELETE RESTRICT,
            CHECK ((start_operation_id IS NULL)=(recording_until IS NULL)),
            CHECK (state NOT IN ('starting','recording','stopping','stopped') OR start_operation_id IS NOT NULL),
            CHECK (recording_until IS NULL OR (recording_until>created_at AND recording_until<=consent_until+interval '2 hours'))
        );
        CREATE TABLE platform."RecordingConsentParticipants" (
            workspace_id uuid NOT NULL,
            session_id uuid NOT NULL,
            member_id uuid NOT NULL,
            user_id uuid NOT NULL,
            role integer NOT NULL CHECK (role IN (1,2)),
            consent text NOT NULL CHECK (consent IN ('pending','accepted','revoked')),
            PRIMARY KEY (workspace_id,session_id,member_id),
            FOREIGN KEY (workspace_id,session_id) REFERENCES platform."RecordingConsentSessions" (workspace_id,id) ON DELETE CASCADE
        );
        CREATE TABLE platform."RecordingConsentEvents" (
            workspace_id uuid NOT NULL,
            session_id uuid NOT NULL,
            revision integer NOT NULL CHECK (revision BETWEEN 1 AND 256),
            operation_id uuid NOT NULL CHECK (operation_id<>'00000000-0000-0000-0000-000000000000'),
            actor_member_id uuid,
            actor_user_id uuid,
            actor_role integer CHECK (actor_role IN (1,2)),
            system_event boolean NOT NULL,
            CHECK ((actor_member_id IS NULL AND actor_user_id IS NULL AND actor_role IS NULL AND system_event)
                OR (actor_member_id IS NOT NULL AND actor_user_id IS NOT NULL AND actor_role IS NOT NULL AND NOT system_event)),
            kind text NOT NULL CHECK (kind IN ('request','accept','revoke','start','started','stop','stopped','failed')),
            created_at timestamptz NOT NULL,
            PRIMARY KEY (workspace_id,session_id,revision),
            UNIQUE (workspace_id,operation_id),
            FOREIGN KEY (workspace_id,session_id) REFERENCES platform."RecordingConsentSessions" (workspace_id,id) ON DELETE CASCADE
        );
        CREATE INDEX recording_consent_retention ON platform."RecordingConsentSessions" (workspace_id,retain_until,id);
        """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
        DO $recording$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."RecordingConsentSessions") THEN
                RAISE EXCEPTION 'Cannot remove durable recording consent history';
            END IF;
        END $recording$;
        DROP TABLE platform."RecordingConsentEvents";
        DROP TABLE platform."RecordingConsentParticipants";
        DROP TABLE platform."RecordingConsentSessions";
        """);
}
