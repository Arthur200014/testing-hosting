using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Telegram;

internal sealed record InboxRow(long UpdateId,long ChatId,string Payload,int Attempts,DateTimeOffset ReceivedAt);
internal sealed record OutboxRow(Guid Id,long ChatId,string DedupeKey,string Body,int Attempts,Guid LeaseId);
internal sealed class TelegramStore(PlatformDbContext db,TelegramCabinetRevisionWriter sync)
{
    internal async Task AcceptAsync(TelegramUpdate update,CancellationToken ct)
    {
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var inserted=await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TelegramInbox" (update_id,chat_id,payload)
            VALUES ({update.UpdateId},{update.ChatId},CAST({update.Raw.GetRawText()} AS jsonb)) ON CONFLICT(update_id) DO NOTHING
            """,ct);
        if(inserted==1)
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"TelegramBlockedChats\" WHERE chat_id={update.ChatId}",ct);
        await tx.CommitAsync(ct);
    }

    internal async Task<bool> ProcessOneAsync(IEnumerable<ITelegramUpdateHandler> handlers,CancellationToken ct)
    {
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var rows=await db.Database.SqlQuery<InboxRow>($"""
            SELECT update_id AS "UpdateId",chat_id AS "ChatId",payload::text AS "Payload",attempts AS "Attempts",received_at AS "ReceivedAt"
            FROM platform."TelegramInbox" i WHERE i.state='pending' AND i.available_at<=clock_timestamp()
              AND NOT EXISTS(SELECT 1 FROM platform."TelegramInbox" p WHERE p.chat_id=i.chat_id AND p.state='pending' AND p.update_id<i.update_id)
            ORDER BY i.available_at,i.update_id LIMIT 1 FOR UPDATE OF i SKIP LOCKED
            """).ToArrayAsync(ct);
        if(rows.Length==0){await tx.CommitAsync(ct);return false;}
        var row=rows[0];
        // Different workers may process different chats, never two commands from the same chat at once.
        var key=$"tas-telegram:inbox:{row.ChatId}";
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
        await tx.CreateSavepointAsync("telegram_handler",ct);
        try
        {
            using var doc=JsonDocument.Parse(row.Payload);
            var update=TelegramUpdate.Read(doc.RootElement);
            if(update is not null)
            {
                update=update with{ReceivedAt=row.ReceivedAt};
                foreach(var handler in handlers)
                    if(await handler.HandleAsync(update,ct))break;
            }
            // Flush domain writes if a handler uses tracked EF entities. Commands consuming the
            // scoped context must participate in this transaction rather than independently commit.
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TelegramInbox" SET state='processed',payload=NULL,completed_at=clock_timestamp(),attempts=attempts+1
                WHERE update_id={row.UpdateId}
                """,ct);
        }
        catch(OperationCanceledException) when(ct.IsCancellationRequested){throw;}
        catch(Exception)
        {
            // No private text or handler exception reaches logs. Every participating change
            // rolls back; the durable update is retried with bounded exponential delay.
            await tx.RollbackToSavepointAsync("telegram_handler",ct);
            sync.Discard();
            db.ChangeTracker.Clear();
            if(row.Attempts>=5)
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    UPDATE platform."TelegramInbox" SET state='failed',payload=NULL,completed_at=clock_timestamp(),attempts=attempts+1
                    WHERE update_id={row.UpdateId}
                    """,ct);
            else
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    UPDATE platform."TelegramInbox" SET attempts=attempts+1,available_at=clock_timestamp()+make_interval(secs=>{Backoff(row.Attempts+1)})
                    WHERE update_id={row.UpdateId}
                    """,ct);
        }
        await tx.CommitAsync(ct);
        sync.Committed();
        return true;
    }

    internal async Task<OutboxRow?> ClaimAsync(CancellationToken ct)
    {
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        // Serialize dispatch admissions across replicas, while network sends occur outside transactions.
        var gate=await db.Database.SqlQuery<bool>($"""
            SELECT next_send_at<=clock_timestamp() AS "Value" FROM platform."TelegramDispatchState" WHERE singleton=true FOR UPDATE
            """).ToArrayAsync(ct);
        if(gate.Length!=1||!gate[0]){await tx.CommitAsync(ct);return null;}
        // A crash after a network request may have delivered the message. Do not retry blindly.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."TelegramOutbox" SET state='ambiguous',body=NULL,finished_at=clock_timestamp(),reason='lease_expired',lease_id=NULL,lease_until=NULL
            WHERE state='sending' AND lease_until<=clock_timestamp()
            """,ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."TelegramOutbox" o SET state='canceled',body=NULL,finished_at=clock_timestamp(),reason='recipient_blocked'
            WHERE state='pending' AND EXISTS(SELECT 1 FROM platform."TelegramBlockedChats" b WHERE b.chat_id=o.chat_id)
            """,ct);
        var lease=Guid.NewGuid();
        var rows=await db.Database.SqlQuery<OutboxRow>($"""
            WITH candidate AS (
              SELECT o.id FROM platform."TelegramOutbox" o
              WHERE o.state='pending' AND o.available_at<=clock_timestamp()
                AND NOT EXISTS(SELECT 1 FROM platform."TelegramOutbox" p WHERE p.chat_id=o.chat_id AND (
                   p.state='sending' OR (p.state='pending' AND (p.created_at,p.id)<(o.created_at,o.id)) OR
                   p.last_attempt_at>clock_timestamp()-interval '1 second'))
              ORDER BY o.available_at,o.created_at,o.id LIMIT 1 FOR UPDATE OF o SKIP LOCKED
            ) UPDATE platform."TelegramOutbox" o SET state='sending',lease_id={lease},lease_until=clock_timestamp()+interval '60 seconds',attempts=attempts+1,last_attempt_at=clock_timestamp()
              FROM candidate c WHERE o.id=c.id
              RETURNING o.id AS "Id",o.chat_id AS "ChatId",o.dedupe_key AS "DedupeKey",o.body::text AS "Body",o.attempts AS "Attempts",o.lease_id AS "LeaseId"
            """).ToArrayAsync(ct);
        if(rows.Length==1)
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"TelegramDispatchState\" SET next_send_at=clock_timestamp()+interval '50 milliseconds' WHERE singleton=true",ct);
        await tx.CommitAsync(ct);
        return rows.SingleOrDefault();
    }

    internal async Task CompleteAsync(OutboxRow row,TelegramSendOutcome outcome,CancellationToken ct)
    {
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var state=outcome.State=="pending"&&row.Attempts>=8?"failed":outcome.State;
        int changed;
        if(state=="pending")
        {
            var delay=Math.Max(outcome.RetrySeconds,Backoff(row.Attempts));
            changed=await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TelegramOutbox" SET state='pending',available_at=clock_timestamp()+make_interval(secs=>{delay}),
                    reason={outcome.Reason},lease_id=NULL,lease_until=NULL WHERE id={row.Id} AND lease_id={row.LeaseId} AND state='sending'
                """,ct);
        }
        else
            changed=await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TelegramOutbox" SET state={state},reason={outcome.Reason},message_id={outcome.MessageId},
                    lease_id=NULL,lease_until=NULL,finished_at=clock_timestamp(),body=NULL WHERE id={row.Id} AND lease_id={row.LeaseId} AND state='sending'
                """,ct);
        if(changed==1&&outcome.Reason=="rate_limited")
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TelegramDispatchState" SET next_send_at=GREATEST(next_send_at,clock_timestamp()+make_interval(secs=>{outcome.RetrySeconds})) WHERE singleton=true
                """,ct);
        if(changed==1&&outcome.Reason=="recipient_blocked")
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TelegramBlockedChats" (chat_id) VALUES ({row.ChatId}) ON CONFLICT(chat_id) DO UPDATE SET blocked_at=clock_timestamp()
                """,ct);
        }
        await tx.CommitAsync(ct);
    }
    private static double Backoff(int attempts)=>Math.Min(3600,Math.Pow(2,attempts)*2);
}
