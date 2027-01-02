using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20270102121500_TelegramAuthentication")]
public sealed class TelegramAuthentication : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."TelegramAccountLinks" (
            telegram_user_id bigint PRIMARY KEY CHECK(telegram_user_id > 0),
            oidc_subject varchar(256) NOT NULL UNIQUE,
            role varchar(12) NOT NULL CHECK(role IN ('teacher','student')),
            account_id uuid NOT NULL, membership_id uuid NOT NULL, workspace_id uuid NOT NULL,
            teacher_membership_id uuid REFERENCES platform."WorkspaceMemberships"("Id") ON DELETE CASCADE,
            student_membership_id uuid REFERENCES platform."WorkspaceStudentMemberships"("Id") ON DELETE CASCADE,
            CHECK((role='teacher' AND teacher_membership_id=membership_id AND teacher_membership_id IS NOT NULL AND student_membership_id IS NULL) OR
                  (role='student' AND student_membership_id=membership_id AND student_membership_id IS NOT NULL AND teacher_membership_id IS NULL)),
            created_at timestamptz NOT NULL,
            bot_session_id uuid, bot_workspace_role varchar(12), bot_credential_stamp varchar(64),
            UNIQUE(role,account_id), UNIQUE(role,membership_id)
        );
        CREATE TABLE platform."TelegramOidcAttempts" (
            state_hash varchar(64) PRIMARY KEY,
            browser_hash varchar(64) NOT NULL,
            verifier varchar(128) NOT NULL,
            nonce varchar(128) NOT NULL,
            purpose varchar(12) NOT NULL CHECK(purpose IN ('login','link')),
            role varchar(12) NOT NULL CHECK(role IN ('teacher','student')),
            initiator_account uuid, initiator_membership uuid, initiator_workspace uuid,
            initiator_session uuid, initiator_workspace_role varchar(12), initiator_stamp varchar(64),
            return_path varchar(512), expires_at timestamptz NOT NULL,
            CHECK((purpose='login' AND initiator_account IS NULL AND initiator_membership IS NULL AND initiator_workspace IS NULL AND initiator_session IS NULL) OR
                  (purpose='link' AND initiator_account IS NOT NULL AND initiator_membership IS NOT NULL AND initiator_workspace IS NOT NULL AND initiator_session IS NOT NULL))
        );
        CREATE INDEX telegram_oidc_expiry ON platform."TelegramOidcAttempts" (expires_at);
        CREATE TABLE platform."TelegramLoginSessions" (
            telegram_user_id bigint NOT NULL REFERENCES platform."TelegramAccountLinks"(telegram_user_id) ON DELETE CASCADE,
            role varchar(12) NOT NULL CHECK(role IN ('teacher','student')),
            session_id uuid PRIMARY KEY,
            expires_at timestamptz NOT NULL
        );
        CREATE INDEX telegram_login_session_link ON platform."TelegramLoginSessions"(telegram_user_id);
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN IF EXISTS(SELECT 1 FROM platform."TelegramAccountLinks") THEN RAISE EXCEPTION 'Cannot remove linked Telegram accounts'; END IF; END $$;
        DROP TABLE platform."TelegramLoginSessions";
        DROP TABLE platform."TelegramOidcAttempts";
        DROP TABLE platform."TelegramAccountLinks";
        """);
}
