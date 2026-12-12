using Npgsql;
using TestingHosting.Platform.Boards;

namespace TestingHosting.Platform.IntegrationTests;

// Real PostgreSQL row-lock contract, not full transfer acceptance. This test
// uses only fresh synthetic room keys and does not change the global fence.
public sealed class PlannedRoomOwnershipTests
{
    [Fact]
    public void RevisionIsScopedToExactlyOneRoomOwnerAndGeneration()
    {
        var w=Guid.NewGuid().ToString("N");
        var a="board-"+Guid.NewGuid().ToString("N");var b="board-"+Guid.NewGuid().ToString("N");
        var original=PlannedRoomOwnership.RoomRevision(w,a,"a",1);
        var other=PlannedRoomOwnership.RoomRevision(w,b,"b",1);
        Assert.Matches("^[a-f0-9]{64}$",original);
        Assert.Equal(original,PlannedRoomOwnership.RoomRevision(w,a,"a",1));
        Assert.NotEqual(original,PlannedRoomOwnership.RoomRevision(w,a,"b",2));
        Assert.NotEqual(original,PlannedRoomOwnership.RoomRevision(w,a,"a",2));
        Assert.NotEqual(original,PlannedRoomOwnership.RoomRevision(w,a,"b",1));
        Assert.NotEqual(original,other);
        Assert.Throws<InvalidOperationException>(()=>PlannedRoomOwnership.RoomRevision(w,a,"a",0));
        Assert.Throws<InvalidOperationException>(()=>PlannedRoomOwnership.RoomRevision(w,a,"a",PlannedRoomOwnership.MaxGeneration+1));
        Assert.Throws<InvalidOperationException>(()=>PlannedRoomOwnership.RoomRevision(w,"bad","a",1));
        Assert.Throws<InvalidOperationException>(()=>PlannedRoomOwnership.RoomRevision(w,a,"unknown",1));
    }

    [Fact]
    public async Task TransactionFenceDrainsOldWriterAndPreservesUnrelatedRoom()
    {
        var cs=Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")??
            throw new InvalidOperationException("TEST_DATABASE_CONNECTION_STRING is required.");
        PlannedRoomOwnership.RequireFixtureConnectionString(cs);
        var w=Guid.NewGuid().ToString("N");
        var a="board-"+Guid.NewGuid().ToString("N");var b="board-"+Guid.NewGuid().ToString("N");
        var ct=CancellationToken.None;
        var aRevision=PlannedRoomOwnership.RoomRevision(w,a,"a",1);
        var bRevision=PlannedRoomOwnership.RoomRevision(w,b,"b",1);
        var newRevision=PlannedRoomOwnership.RoomRevision(w,a,"b",2);
        var transfer=Guid.NewGuid();
        await using var c1=new NpgsqlConnection(cs);
        await using var c2=new NpgsqlConnection(cs);
        await c1.OpenAsync(ct);await c2.OpenAsync(ct);
        static async Task Sql(NpgsqlConnection c,NpgsqlTransaction tx,string sql,string w,string a,string b,CancellationToken ct)
        {
            await using var q=new NpgsqlCommand(sql,c,tx);
            q.Parameters.AddWithValue("w",w);q.Parameters.AddWithValue("a",a);q.Parameters.AddWithValue("b",b);
            await q.ExecuteNonQueryAsync(ct);
        }
        bool seeded=false;
        try
        {
            await using(var tx=await c1.BeginTransactionAsync(ct))
            {
                await using(var ddl=new NpgsqlCommand(PlannedRoomOwnership.FixtureSchemaSql+"""
                    CREATE TABLE IF NOT EXISTS tas_board_rt02_test.board_heads (
                        workspace text NOT NULL, board text NOT NULL, revision integer NOT NULL,
                        bytes bigint NOT NULL, PRIMARY KEY(workspace,board));
                    """,c1,tx))await ddl.ExecuteNonQueryAsync(ct);
                await PlannedRoomOwnership.SeedAsync(c1,tx,w,a,"a",ct);
                await PlannedRoomOwnership.SeedAsync(c1,tx,w,b,"b",ct);
                await Sql(c1,tx,"INSERT INTO tas_board_rt02_test.board_heads VALUES(@w,@a,3,0),(@w,@b,7,0)",w,a,b,ct);
                await tx.CommitAsync(ct);seeded=true;
            }
            // Real held shared lock: one old-owner transaction has not yet
            // committed its simulated head advance. The transition cannot pass.
            await using(var old=await c1.BeginTransactionAsync(ct))
            {
                await PlannedRoomOwnership.RequireCurrentAsync(c1,old,w,a,"a","a",1,aRevision,ct);
                await Sql(c1,old,"UPDATE tas_board_rt02_test.board_heads SET revision=4 WHERE workspace=@w AND board=@a",w,a,b,ct);
                await using(var other=await c2.BeginTransactionAsync(ct))
                {
                    Assert.Equal(bRevision,(await PlannedRoomOwnership.RequireCurrentAsync(c2,other,w,b,"b","b",1,bRevision,ct)).Revision);
                    await other.CommitAsync(ct);
                }
                await using(var blocked=await c2.BeginTransactionAsync(ct))
                {
                    await using(var timeout=new NpgsqlCommand("SET LOCAL lock_timeout='250ms'",c2,blocked))await timeout.ExecuteNonQueryAsync(ct);
                    var e=await Assert.ThrowsAsync<PostgresException>(()=>PlannedRoomOwnership.BeginDrainAsync(c2,blocked,w,a,"a",1,"b",transfer,ct));
                    Assert.Equal("55P03",e.SqlState);
                    await blocked.RollbackAsync(ct);
                }
                await old.CommitAsync(ct);
            }
            PlannedRoomOwnership.DrainReceipt receipt;
            await using(var drain=await c2.BeginTransactionAsync(ct))
            {
                receipt=await PlannedRoomOwnership.BeginDrainAsync(c2,drain,w,a,"a",1,"b",transfer,ct);
                Assert.Equal(4,receipt.CutoverHead);
                await drain.CommitAsync(ct);
            }
            await using(var paused=await c1.BeginTransactionAsync(ct))
            {
                var state=await PlannedRoomOwnership.ReadAsync(c1,paused,w,a,ct);
                Assert.Equal("draining",state.State);Assert.Equal(transfer,state.TransferId);Assert.Equal(4,state.CutoverHead);
                await Assert.ThrowsAsync<InvalidOperationException>(()=>PlannedRoomOwnership.RequireCurrentAsync(c1,paused,w,a,"a","a",1,aRevision,ct));
                await Assert.ThrowsAsync<InvalidOperationException>(()=>PlannedRoomOwnership.RequireCurrentAsync(c1,paused,w,a,"b","b",2,newRevision,ct));
                Assert.Equal(bRevision,(await PlannedRoomOwnership.RequireCurrentAsync(c1,paused,w,b,"b","b",1,bRevision,ct)).Revision);
                await paused.CommitAsync(ct);
            }
            await using(var wrong=await c2.BeginTransactionAsync(ct))
            {
                await Assert.ThrowsAsync<InvalidOperationException>(()=>PlannedRoomOwnership.ActivateAsync(c2,wrong,receipt with {TransferId=Guid.NewGuid()},ct));
                await wrong.RollbackAsync(ct);
            }
            await using(var activate=await c2.BeginTransactionAsync(ct))
            {
                var state=await PlannedRoomOwnership.ActivateAsync(c2,activate,receipt,ct);
                Assert.Equal("b",state.Owner);Assert.Equal(2L,state.Generation);Assert.Equal(newRevision,state.Revision);
                await activate.CommitAsync(ct);
            }
            await using(var after=await c1.BeginTransactionAsync(ct))
            {
                await Assert.ThrowsAsync<InvalidOperationException>(()=>PlannedRoomOwnership.RequireCurrentAsync(c1,after,w,a,"a","a",1,aRevision,ct));
                await Assert.ThrowsAsync<InvalidOperationException>(()=>PlannedRoomOwnership.RequireCurrentAsync(c1,after,w,a,"a","b",2,newRevision,ct));
                await Assert.ThrowsAsync<InvalidOperationException>(()=>PlannedRoomOwnership.RequireCurrentAsync(c1,after,w,a,"b","b",2,aRevision,ct));
                Assert.Equal(newRevision,(await PlannedRoomOwnership.RequireCurrentAsync(c1,after,w,a,"b","b",2,newRevision,ct)).Revision);
                Assert.Equal(bRevision,(await PlannedRoomOwnership.RequireCurrentAsync(c1,after,w,b,"b","b",1,bRevision,ct)).Revision);
                await using(var heads=new NpgsqlCommand("SELECT revision FROM tas_board_rt02_test.board_heads WHERE workspace=@w ORDER BY revision",c1,after))
                {
                    heads.Parameters.AddWithValue("w",w);
                    await using var rows=await heads.ExecuteReaderAsync(ct);
                    Assert.True(await rows.ReadAsync(ct));Assert.Equal(4,rows.GetInt32(0));
                    Assert.True(await rows.ReadAsync(ct));Assert.Equal(7,rows.GetInt32(0));
                    Assert.False(await rows.ReadAsync(ct));
                }
                await after.CommitAsync(ct);
            }
        }
        finally
        {
            if(seeded)
            {
                await using var cleanup=await c1.BeginTransactionAsync(ct);
                await Sql(c1,cleanup,"DELETE FROM tas_board_rt02_test.room_owners WHERE workspace=@w AND board IN (@a,@b); DELETE FROM tas_board_rt02_test.board_heads WHERE workspace=@w AND board IN (@a,@b)",w,a,b,ct);
                await cleanup.CommitAsync(ct);
            }
        }
    }
}
