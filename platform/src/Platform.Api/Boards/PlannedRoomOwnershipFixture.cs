using System.Globalization;
using System.Text.Json;
using System.Text;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Boards;

// Private one-command fixture coordinator; never maps an HTTP/SignalR endpoint.
// Reuse the same ownership transaction methods as the test contract. No host,
// migrations, background tasks or separate pool. The runner must establish
// process/DB ownership, browser drain evidence and the serialized consumer budget.
internal static class PlannedRoomOwnershipFixture
{
    internal const string CommandName="--scale07-handoff-fixture";
    private static void Need(bool condition)
    {
        if(!condition)throw new InvalidOperationException("ROOM_HANDOFF_FIXTURE_REJECTED");
    }
    internal static async Task RunAsync(WebApplicationBuilder builder,string[] args)
    {
        SignalRBoardPilot.ValidateTestDatabase(builder.Configuration,builder.Environment);
        Need(Environment.GetEnvironmentVariable("SCALE07_NATIVE_HANDOFF_FIXTURE")=="1");
        var routing=StaticBoardRoomRouting.FromHost(builder.Configuration,builder.Environment);
        Need(routing.Planned);
        var cs=StartupConfiguration.GetConnectionString(builder.Configuration);
        var settings=new NpgsqlConnectionStringBuilder(cs);
        Need(settings.Host=="127.0.0.1"&&settings.Port==15439&&settings.Database=="platform_tests"&&settings.Username=="platform_tests");
        settings.Pooling=false;
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(15));var ct=timeout.Token;
        Need(args.Length>=4&&args[0]==CommandName);
        var op=args[1];var w=args[2];var a=args[3];
        Need(routing.Resolve(w,a)?.owner=="a");
        if(op=="probe-stale")
        {
            Need(args.Length==4);
            var key=Convert.FromBase64String(builder.Configuration["BoardPrototype:SigningKey"]!);
            var permit=BoardPrototypeEndpoints.ReadPermit(key,Environment.GetEnvironmentVariable("SCALE07_STALE_PERMIT"),DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            Need(permit is not null&&permit.workspace==w&&permit.board==a&&permit.routeOwner=="a"&&permit.routeGeneration==1&&permit.role=="editor"&&permit.authRole=="teacher");
            // No pool and no parallel commands in this one-command probe.
            builder.Configuration["Database:ConnectionString"]=settings.ConnectionString;
            var writer=new SignalRLegacyBoardWriter(builder.Configuration,builder.Environment,TimeProvider.System,routing,
                new SignalRBoardStorage(builder.Configuration,builder.Environment));
            static async Task Denied(Func<Task> action)
            {
                try{await action();}
                catch(HubException e) when(e.Message=="ROOM_OWNER_CHANGED"){return;}
                throw new InvalidOperationException("ROOM_HANDOFF_STALE_WRITE_NOT_REJECTED");
            }
            var marker=Guid.NewGuid().ToString("N");
            await Denied(()=>writer.Append(permit!,new(marker,new byte[16],new byte[12],[]),ct));
            await Denied(()=>writer.Checkpoint(permit!,new(1,marker,new byte[16],new byte[12],[]),ct));
            await Denied(()=>writer.PutFile(permit!,new(marker,"fixture.pdf","application/pdf",Encoding.UTF8.GetBytes("%PDF-1.4\\n%%EOF".Replace("\\n","\n"))),ct));
            Console.WriteLine("SCALE07_HANDOFF_RECEIPT "+JsonSerializer.Serialize(new{status="stale-rejected",frame=true,checkpoint=true,file=true}));
            return;
        }
        await using var c=new NpgsqlConnection(settings.ConnectionString);
        await c.OpenAsync(ct);
        await using var tx=await c.BeginTransactionAsync(ct);
        await using(var q=new NpgsqlCommand("SELECT mode FROM tas_board_rt02_test.writer_fence WHERE singleton=true FOR SHARE",c,tx))
            Need((string?)await q.ExecuteScalarAsync(ct)=="signalr");
        object receipt;
        if(op=="seed")
        {
            Need(args.Length==5&&routing.Resolve(w,args[4])?.owner=="b"&&args[4]!=a);
            await using(var q=new NpgsqlCommand(PlannedRoomOwnership.FixtureSchemaSql,c,tx))await q.ExecuteNonQueryAsync(ct);
            await PlannedRoomOwnership.SeedAsync(c,tx,w,a,"a",ct);
            await PlannedRoomOwnership.SeedAsync(c,tx,w,args[4],"b",ct);
            receipt=new{status="seeded",rooms=2};
        }
        else if(op=="drain")
        {
            Need(args.Length==5);
            var id=Guid.ParseExact(args[4],"D");
            var drained=await PlannedRoomOwnership.BeginDrainAsync(c,tx,w,a,"a",1,"b",id,ct);
            receipt=new{status="draining",generation=drained.Generation,transferId=drained.TransferId,head=drained.CutoverHead};
        }
        else if(op=="activate")
        {
            Need(args.Length==6);
            var id=Guid.ParseExact(args[4],"D");
            var head=int.Parse(args[5],NumberStyles.None,CultureInfo.InvariantCulture);
            var activated=await PlannedRoomOwnership.ActivateAsync(c,tx,new(w,a,"a","b",1,id,head),ct);
            receipt=new{status="active",owner=activated.Owner,generation=activated.Generation,transferId=activated.TransferId,head=activated.CutoverHead,revision=activated.Revision};
        }
        else throw new InvalidOperationException("ROOM_HANDOFF_FIXTURE_REJECTED");
        await tx.CommitAsync(ct);
        Console.WriteLine("SCALE07_HANDOFF_RECEIPT "+JsonSerializer.Serialize(receipt));
    }
}
