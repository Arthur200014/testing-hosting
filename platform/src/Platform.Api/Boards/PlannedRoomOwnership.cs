using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Npgsql;

namespace TestingHosting.Platform.Boards;

// First isolated database contract only. No DI registration, HTTP endpoint,
// permit issuance, routing switch or production migration. Future callers
// must hold the existing transport-mode guard first, then this room guard,
// then the board head and existing authorization locks, on one transaction.
internal static class PlannedRoomOwnership
{
    internal const long MaxGeneration = 9_007_199_254_740_991L;
    internal const string FixtureSchemaSql = """
        CREATE SCHEMA IF NOT EXISTS tas_board_rt02_test;
        CREATE TABLE IF NOT EXISTS tas_board_rt02_test.room_owners (
            workspace text NOT NULL, board text NOT NULL,
            owner text NOT NULL CHECK(owner IN ('a','b')),
            generation bigint NOT NULL CHECK(generation BETWEEN 1 AND 9007199254740991),
            state text NOT NULL CHECK(state IN ('active','draining')),
            target_owner text CHECK(target_owner IN ('a','b')),
            transfer_id uuid, cutover_head integer CHECK(cutover_head >= 0),
            PRIMARY KEY(workspace,board),
            CHECK (
                (state='active' AND generation=1 AND target_owner IS NULL AND transfer_id IS NULL AND cutover_head IS NULL)
                OR
                (state='draining' AND target_owner IS NOT NULL AND target_owner<>owner AND transfer_id IS NOT NULL AND cutover_head IS NOT NULL)
                OR
                (state='active' AND generation>1 AND target_owner IS NOT NULL AND target_owner=owner AND transfer_id IS NOT NULL AND cutover_head IS NOT NULL)
            )
        );
        """;
    internal sealed record Snapshot(string Workspace,string Board,string Owner,long Generation,
        string State,string? TargetOwner,Guid? TransferId,int? CutoverHead)
    {
        internal string Revision => RoomRevision(Workspace,Board,Owner,Generation);
    }
    internal sealed record DrainReceipt(string Workspace,string Board,string OldOwner,string NewOwner,
        long Generation,Guid TransferId,int CutoverHead);

    private static InvalidOperationException Rejected()=>new("ROOM_OWNERSHIP_CONFLICT");
    private static bool CanonicalId(string value)=>Guid.TryParseExact(value,"N",out var id)&&id!=Guid.Empty&&value==id.ToString("N");
    private static bool CanonicalBoard(string value)
    {
        foreach(var prefix in new[]{"board-","lesson-","class-individual-","class-group-"})
            if(value.StartsWith(prefix,StringComparison.Ordinal))return CanonicalId(value[prefix.Length..]);
        return false;
    }
    private static bool Owner(string value)=>value is "a" or "b";
    private static void Scope(string workspace,string board)
    {
        if(!CanonicalId(workspace)||!CanonicalBoard(board))throw Rejected();
    }
    internal static string RoomRevision(string workspace,string board,string owner,long generation)
    {
        Scope(workspace,board);
        if(!Owner(owner)||generation<1||generation>MaxGeneration)throw Rejected();
        var canonical="tas-planned-room-ownership:v1\n"+workspace+"|"+board+"|"+owner+"|"+generation.ToString(CultureInfo.InvariantCulture);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))).ToLowerInvariant();
    }
    // Must run before opening any test connection; recheck every operation on
    // the already-open connection and its exact transaction. No arbitrary schema.
    internal static void RequireFixtureConnectionString(string value)
    {
        var b=new NpgsqlConnectionStringBuilder(value);
        if(b.Database!="platform_tests"||b.Username!="platform_tests"||
            b.Host is not ("test-db" or "127.0.0.1" or "localhost" or "::1"))
            throw new InvalidOperationException("ROOM_OWNERSHIP_FIXTURE_REQUIRED");
    }
    private static NpgsqlCommand Command(NpgsqlConnection c,NpgsqlTransaction tx,string workspace,string board,string sql)
    {
        Scope(workspace,board);
        RequireFixtureConnectionString(c.ConnectionString);
        if(c.State!=ConnectionState.Open||!ReferenceEquals(tx.Connection,c))throw Rejected();
        var q=new NpgsqlCommand(sql,c,tx);
        q.Parameters.AddWithValue("w",workspace);q.Parameters.AddWithValue("b",board);
        return q;
    }
    private static async Task<Snapshot> ReadLocked(NpgsqlConnection c,NpgsqlTransaction tx,
        string workspace,string board,bool exclusive,CancellationToken ct)
    {
        await using var q=Command(c,tx,workspace,board,"""
            SELECT owner,generation,state,target_owner,transfer_id,cutover_head
            FROM tas_board_rt02_test.room_owners WHERE workspace=@w AND board=@b
            """+(exclusive?" FOR UPDATE":" FOR SHARE"));
        await using var row=await q.ExecuteReaderAsync(ct);
        if(!await row.ReadAsync(ct))throw Rejected();
        var result=new Snapshot(workspace,board,row.GetString(0),row.GetInt64(1),row.GetString(2),
            row.IsDBNull(3)?null:row.GetString(3),row.IsDBNull(4)?null:row.GetGuid(4),row.IsDBNull(5)?null:row.GetInt32(5));
        if(await row.ReadAsync(ct))throw Rejected();
        return result;
    }
    internal static Task<Snapshot> ReadAsync(NpgsqlConnection c,NpgsqlTransaction tx,
        string workspace,string board,CancellationToken ct)=>ReadLocked(c,tx,workspace,board,false,ct);

    // In the future real writer, this MUST be called on the mutation's own
    // transaction before any board head read/write; not on an earlier probe.
    // The shared row lock remains until that transaction commits or rolls back.
    internal static async Task<Snapshot> RequireCurrentAsync(NpgsqlConnection c,NpgsqlTransaction tx,
        string workspace,string board,string localOwner,string signedOwner,long signedGeneration,string signedRevision,CancellationToken ct)
    {
        if(!Owner(localOwner)||localOwner!=signedOwner||signedGeneration<1||signedGeneration>MaxGeneration)throw Rejected();
        var current=await ReadLocked(c,tx,workspace,board,false,ct);
        if(current.State!="active"||current.Owner!=localOwner||current.Generation!=signedGeneration||
            current.Revision!=signedRevision)throw Rejected();
        return current;
    }
    // Trusted disposable fixture only: never replace an existing assignment.
    internal static async Task SeedAsync(NpgsqlConnection c,NpgsqlTransaction tx,string workspace,string board,string owner,CancellationToken ct)
    {
        _=RoomRevision(workspace,board,owner,1);
        await using var q=Command(c,tx,workspace,board,"""
            INSERT INTO tas_board_rt02_test.room_owners(workspace,board,owner,generation,state)
            VALUES(@w,@b,@owner,1,'active') ON CONFLICT DO NOTHING
            """);
        q.Parameters.AddWithValue("owner",owner);
        if(await q.ExecuteNonQueryAsync(ct)!=1)throw Rejected();
    }
    private static async Task<int> LockedHead(NpgsqlConnection c,NpgsqlTransaction tx,string w,string b,CancellationToken ct)
    {
        await using var q=Command(c,tx,w,b,"""
            SELECT revision FROM tas_board_rt02_test.board_heads WHERE workspace=@w AND board=@b FOR UPDATE
            """);
        if(await q.ExecuteScalarAsync(ct) is not int head||head<0)throw Rejected();
        return head;
    }
    // The private future coordinator must already have frozen A and drained
    // local operations. The DB lock then serializes with every guarded write.
    // Returning a receipt does not imply commit: the coordinator must commit
    // and read it back before any subsequent activation.
    internal static async Task<DrainReceipt> BeginDrainAsync(NpgsqlConnection c,NpgsqlTransaction tx,
        string workspace,string board,string expectedOwner,long expectedGeneration,string targetOwner,Guid transferId,CancellationToken ct)
    {
        if(!Owner(expectedOwner)||!Owner(targetOwner)||expectedOwner==targetOwner||
            expectedGeneration<1||expectedGeneration>=MaxGeneration||transferId==Guid.Empty)throw Rejected();
        var current=await ReadLocked(c,tx,workspace,board,true,ct);
        if(current.State!="active"||current.Owner!=expectedOwner||current.Generation!=expectedGeneration)throw Rejected();
        var head=await LockedHead(c,tx,workspace,board,ct);
        await using var q=Command(c,tx,workspace,board,"""
            UPDATE tas_board_rt02_test.room_owners
            SET state='draining',target_owner=@target,transfer_id=@transfer,cutover_head=@head
            WHERE workspace=@w AND board=@b AND owner=@old AND generation=@generation AND state='active'
            """);
        q.Parameters.AddWithValue("target",targetOwner);q.Parameters.AddWithValue("transfer",transferId);
        q.Parameters.AddWithValue("head",head);q.Parameters.AddWithValue("old",expectedOwner);
        q.Parameters.AddWithValue("generation",expectedGeneration);
        if(await q.ExecuteNonQueryAsync(ct)!=1)throw Rejected();
        return new(workspace,board,expectedOwner,targetOwner,expectedGeneration,transferId,head);
    }
    // Separate committed transaction, only after old room's drain/closure
    // proof. This method checks the DB receipt/head, not browser/socket drain;
    // no caller for activation is exposed by this slice.
    internal static async Task<Snapshot> ActivateAsync(NpgsqlConnection c,NpgsqlTransaction tx,DrainReceipt receipt,CancellationToken ct)
    {
        if(!Owner(receipt.OldOwner)||!Owner(receipt.NewOwner)||receipt.OldOwner==receipt.NewOwner||
            receipt.Generation<1||receipt.Generation>=MaxGeneration||receipt.TransferId==Guid.Empty||receipt.CutoverHead<0)throw Rejected();
        var current=await ReadLocked(c,tx,receipt.Workspace,receipt.Board,true,ct);
        if(current.State!="draining"||current.Owner!=receipt.OldOwner||current.Generation!=receipt.Generation||
            current.TargetOwner!=receipt.NewOwner||current.TransferId!=receipt.TransferId||current.CutoverHead!=receipt.CutoverHead||
            await LockedHead(c,tx,receipt.Workspace,receipt.Board,ct)!=receipt.CutoverHead)throw Rejected();
        await using var q=Command(c,tx,receipt.Workspace,receipt.Board,"""
            UPDATE tas_board_rt02_test.room_owners SET owner=@target,generation=generation+1,state='active'
            WHERE workspace=@w AND board=@b AND owner=@old AND generation=@generation AND state='draining'
                AND target_owner=@target AND transfer_id=@transfer AND cutover_head=@head
            """);
        q.Parameters.AddWithValue("target",receipt.NewOwner);q.Parameters.AddWithValue("old",receipt.OldOwner);
        q.Parameters.AddWithValue("generation",receipt.Generation);q.Parameters.AddWithValue("transfer",receipt.TransferId);
        q.Parameters.AddWithValue("head",receipt.CutoverHead);
        if(await q.ExecuteNonQueryAsync(ct)!=1)throw Rejected();
        return current with {Owner=receipt.NewOwner,Generation=receipt.Generation+1,State="active"};
    }
}
