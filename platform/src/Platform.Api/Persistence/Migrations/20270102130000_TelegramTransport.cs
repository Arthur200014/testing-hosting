using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20270102130000_TelegramTransport")]
public sealed class TelegramTransport:Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      CREATE TABLE platform."TelegramInbox" (
        update_id bigint PRIMARY KEY CHECK(update_id>0),chat_id bigint NOT NULL CHECK(chat_id>0),payload jsonb,
        received_at timestamptz NOT NULL DEFAULT clock_timestamp(),available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        attempts int NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 6),
        state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','processed','failed')),
        completed_at timestamptz,
        CHECK((state='pending' AND payload IS NOT NULL AND completed_at IS NULL) OR
          (state<>'pending' AND payload IS NULL AND completed_at IS NOT NULL))
      );
      CREATE INDEX telegram_inbox_pending ON platform."TelegramInbox"(available_at,update_id) WHERE state='pending';
      CREATE INDEX telegram_inbox_chat ON platform."TelegramInbox"(chat_id,update_id) WHERE state='pending';
      CREATE TABLE platform."TelegramOutbox" (
        id uuid PRIMARY KEY,dedupe_key text NOT NULL UNIQUE CHECK(length(dedupe_key) BETWEEN 1 AND 256),
        chat_id bigint NOT NULL CHECK(chat_id>0),body jsonb,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        attempts int NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 8),last_attempt_at timestamptz,
        state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','failed','ambiguous','canceled')),
        lease_id uuid,lease_until timestamptz,finished_at timestamptz,
        reason text CHECK(reason IS NULL OR length(reason)<=64),message_id bigint,
        CHECK((state='sending')=(lease_id IS NOT NULL AND lease_until IS NOT NULL)),
        CHECK((state IN ('pending','sending') AND body IS NOT NULL AND finished_at IS NULL) OR
          (state NOT IN ('pending','sending') AND body IS NULL AND finished_at IS NOT NULL))
      );
      CREATE INDEX telegram_outbox_pending ON platform."TelegramOutbox"(available_at,created_at,id) WHERE state='pending';
      CREATE INDEX telegram_outbox_chat_rate ON platform."TelegramOutbox"(chat_id,last_attempt_at DESC) WHERE last_attempt_at IS NOT NULL;
      CREATE INDEX telegram_outbox_leases ON platform."TelegramOutbox"(lease_until) WHERE state='sending';
      CREATE TABLE platform."TelegramDispatchState" (
        singleton boolean PRIMARY KEY CHECK(singleton),next_send_at timestamptz NOT NULL
      );
      INSERT INTO platform."TelegramDispatchState" VALUES (true,'epoch');
      CREATE TABLE platform."TelegramBlockedChats" (chat_id bigint PRIMARY KEY CHECK(chat_id>0),blocked_at timestamptz NOT NULL DEFAULT clock_timestamp());
      """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
      DO $$ BEGIN IF EXISTS(SELECT 1 FROM platform."TelegramInbox") OR EXISTS(SELECT 1 FROM platform."TelegramOutbox") THEN
        RAISE EXCEPTION 'Cannot remove populated Telegram history'; END IF; END $$;
      DROP TABLE platform."TelegramBlockedChats";
      DROP TABLE platform."TelegramDispatchState";
      DROP TABLE platform."TelegramOutbox";
      DROP TABLE platform."TelegramInbox";
      """);
}
