using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Boards;

namespace TestingHosting.Platform.IntegrationTests;

// Pure contract tests. FromHost reads configuration but never opens a DB here.
// The real 10-room seed, actual authorization and generation row locks are
// separate unexecuted integration prerequisites.
public sealed class Split40RoomRoutingTests
{
    private static string Id(int n)=>n.ToString("x32",System.Globalization.CultureInfo.InvariantCulture);
    private static string Workspace(int i)=>Id(i<5?2:1);
    private static string Board(int i)=>"lesson-"+Id(100+i);
    private static string Owner(int i)=>i<5?"a":"b";
    private static string Section=>StaticBoardRoomRouting.Split40Section;
    private static Dictionary<string,string?> Values(string localOwner="a",int count=10)
    {
        var v=new Dictionary<string,string?>{["LocalOwner"]=localOwner};
        for(var i=0;i<count;i++)
        {
            v[$"Rooms:{i}:Workspace"]=Workspace(i);v[$"Rooms:{i}:Board"]=Board(i);v[$"Rooms:{i}:Owner"]=Owner(i);
        }
        return v;
    }
    private static IConfigurationSection Config(Dictionary<string,string?> v)=>
        new ConfigurationBuilder().AddInMemoryCollection(v.Select(p=>new KeyValuePair<string,string?>(Section+":"+p.Key,p.Value))).Build().GetSection(Section);
    private static StaticBoardRoomRouting Parse(Dictionary<string,string?> v)=>StaticBoardRoomRouting.ParseSplit40(Config(v));
    private static BoardPrototypeEndpoints.Permit Permit(int i,StaticBoardRoomRouting.Route route)=>
        new(Workspace(i),Board(i),Id(200+i),"editor","tas-board-prototype",1000,1120,Id(300+i),Id(400+i),"teacher",Id(500+i),"owner",Guid.ParseExact(Board(i)[7..],"N"),routeOwner:route.owner,routeRevision:route.revision);
    private static string Token(BoardPrototypeEndpoints.Permit p,byte[] key)
    {
        var body=Base64UrlEncoder.Encode(JsonSerializer.SerializeToUtf8Bytes(p));
        return body+"."+Base64UrlEncoder.Encode(HMACSHA256.HashData(key,Encoding.UTF8.GetBytes(body)));
    }
    [Fact]
    public void ExactMapAndSignedClaimsAdmitOnlyAssignedOwner()
    {
        var a=Parse(Values("a"));var b=Parse(Values("b"));var key=RandomNumberGenerator.GetBytes(32);
        Assert.True(a.Split40&&b.Split40);Assert.False(a.Planned||b.Planned);
        var expected=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("tas-static-room-routing:v1\n"+
            string.Join("\n",Enumerable.Range(0,10).Select(i=>Workspace(i)+"|"+Board(i)+"|"+Owner(i)).OrderBy(v=>v,StringComparer.Ordinal))))).ToLowerInvariant();
        for(var i=0;i<10;i++)
        {
            var route=a.Resolve(Workspace(i),Board(i))!;
            Assert.Equal(route,b.Resolve(Workspace(i),Board(i)));Assert.Equal(Owner(i),route.owner);Assert.Equal(expected,route.revision);
            Assert.Equal(i<5?"http://127.0.0.1:18081":"http://127.0.0.1:18082",route.origin);Assert.Null(route.generation);
            var p=Permit(i,route);var token=Token(p,key);Assert.True(token.Length<=2048);
            var read=BoardPrototypeEndpoints.ReadPermit(key,token,1000);Assert.NotNull(read);
            Assert.Equal(i<5,a.Allows(read!));Assert.Equal(i>=5,b.Allows(read!));
            Assert.False(a.Allows(p with {routeGeneration=1}));Assert.False(b.Allows(p with {routeGeneration=1}));
            Assert.Null(BoardPrototypeEndpoints.ReadPermit(key,token,1120));
            Assert.False(a.Allows(p with {workspace=Id(999)}));Assert.False(b.Allows(p with {board=Board(99)}));
            Assert.False(a.Allows(p with {routeRevision=new string('a',64)}));Assert.False(b.Allows(p with {routeOwner=null}));
        }
        Assert.Null(a.Resolve(Workspace(0),Board(5)));
        var changed=Values();changed["Rooms:9:Board"]=Board(99);Assert.NotEqual(expected,Parse(changed).Resolve(Workspace(0),Board(0))!.revision);
    }
    [Theory]
    [InlineData(0)] [InlineData(2)] [InlineData(9)] [InlineData(11)]
    public void RejectWrongRoomCounts(int count)=>Assert.Throws<InvalidOperationException>(()=>Parse(Values("a",count)));
    [Fact]
    public void RejectAmbiguousMapAndKeepTwoRoomParserStrict()
    {
        void Reject(Action<Dictionary<string,string?>> change){var v=Values();change(v);Assert.Throws<InvalidOperationException>(()=>Parse(v));}
        Reject(v=>v["Rooms:9:Board"]=Board(0));
        Reject(v=>v["Rooms:1:Workspace"]=Workspace(5));
        Reject(v=>v["Rooms:5:Workspace"]=Workspace(0));
        Reject(v=>v["Rooms:9:Owner"]="a");
        Reject(v=>v["Rooms:0:Board"]="board-"+Id(100));
        Reject(v=>v["Rooms:0:Extra"]="true");
        Reject(v=>v["LocalOwner"]="c");
        Reject(v=>v.Remove("Rooms:9:Owner"));
        Assert.Throws<InvalidOperationException>(()=>StaticBoardRoomRouting.Parse(Config(Values())));
    }
    private sealed class TestHost:IWebHostEnvironment
    {
        public string EnvironmentName {get;set;}="IntegrationTests";
        public string ApplicationName {get;set;}="Split40Contract";
        public string WebRootPath {get;set;}="";
        public IFileProvider WebRootFileProvider {get;set;}=new NullFileProvider();
        public string ContentRootPath {get;set;}="";
        public IFileProvider ContentRootFileProvider {get;set;}=new NullFileProvider();
    }
    private static Dictionary<string,string?> HostValues()
    {
        var v=Values().ToDictionary(p=>Section+":"+p.Key,p=>p.Value);
        v["BoardPrototype:Enabled"]="true";v[SignalRBoardPilot.Flag]="true";
        v["Database:ConnectionString"]="Host=127.0.0.1;Port=15439;Database=platform_tests;Username=platform_tests;Password=synthetic-fixture-only-password;Maximum Pool Size=12;Minimum Pool Size=0";
        v["urls"]="http://127.0.0.1:18081";
        return v;
    }
    private static StaticBoardRoomRouting Host(Dictionary<string,string?> v,string environment="IntegrationTests")=>
        StaticBoardRoomRouting.FromHost(new ConfigurationBuilder().AddInMemoryCollection(v).Build(),new TestHost{EnvironmentName=environment});
    [Fact]
    public void HostIsIsolatedAndMutuallyExclusive()
    {
        Assert.True(Host(HostValues()).Split40);
        Assert.Throws<InvalidOperationException>(()=>Host(HostValues(),"Production"));
        Assert.Throws<InvalidOperationException>(()=>Host(HostValues(),"Development"));
        void Reject(string key,string value){var v=HostValues();v[key]=value;Assert.Throws<InvalidOperationException>(()=>Host(v));}
        Reject(StaticBoardRoomRouting.PlannedFlag,"true");
        Reject(StaticBoardRoomRouting.Section+":LocalOwner","a");
        Reject(HostedSignalRBoard.TestFlag,"true");Reject(HostedSignalRBoard.Flag,"true");
        Reject("BoardPrototype:HostedPilot","true");Reject(SignalRBoardPilot.Flag,"false");
        Reject(SignalRBoardPreviewStore.Scale1000FixtureFlag,"true");
        Reject("urls","http://127.0.0.1:18082");Reject("urls","http://0.0.0.0:18081");
        Reject("Database:ConnectionString",HostValues()["Database:ConnectionString"]!.Replace("Port=15439","Port=5432"));
        Reject("Database:ConnectionString",HostValues()["Database:ConnectionString"]!.Replace("Database=platform_tests","Database=platform"));
        var empty=HostValues();foreach(var k in empty.Keys.Where(k=>k.StartsWith(Section+":",StringComparison.Ordinal)).ToArray())empty.Remove(k);
        Assert.False(Host(empty).Enabled);
    }
    [Fact]
    public void Split100IsExactLoopbackOnlyAndExclusive()
    {
        var prefix=StaticBoardRoomRouting.Split100Section+":";
        Dictionary<string,string?> Config100(string local="a")
        {
            var v=HostValues().Where(p=>!p.Key.StartsWith(Section+":",StringComparison.Ordinal)).ToDictionary(p=>p.Key,p=>p.Value);
            v[prefix+"LocalOwner"]=local;v["urls"]=local=="a"?"http://127.0.0.1:18081":"http://127.0.0.1:18082";
            for(var i=0;i<25;i++){
                var k=prefix+"Rooms:"+i+":";
                v[k+"Workspace"]=Id(i<13?2:1);v[k+"Board"]=Board(i);v[k+"Owner"]=i<13?"a":"b";
            }
            return v;
        }
        var a=Host(Config100());var b=Host(Config100("b"));
        Assert.True(a.Split40&&b.Split40);Assert.False(a.Planned||b.Planned);
        for(var i=0;i<25;i++){
            var w=Id(i<13?2:1);var route=a.Resolve(w,Board(i))!;
            Assert.Equal(route,b.Resolve(w,Board(i)));Assert.Equal(i<13?"a":"b",route.owner);
            var p=Permit(i,route) with {workspace=w};
            Assert.Equal(i<13,a.Allows(p));Assert.Equal(i>=13,b.Allows(p));
        }
        void Reject(Action<Dictionary<string,string?>> change){var v=Config100();change(v);Assert.Throws<InvalidOperationException>(()=>Host(v));}
        Reject(v=>v[Section+":LocalOwner"]="b");Reject(v=>v[StaticBoardRoomRouting.Section+":LocalOwner"]="b");
        Reject(v=>v[StaticBoardRoomRouting.PlannedFlag]="true");Reject(v=>v[SignalRBoardPreviewStore.Scale1000FixtureFlag]="true");
        Reject(v=>v[HostedSignalRBoard.TestFlag]="true");Reject(v=>v[HostedSignalRBoard.Flag]="true");
        Reject(v=>v.Remove(prefix+"Rooms:24:Board"));Reject(v=>v[prefix+"Rooms:25:Owner"]="b");
        Reject(v=>v[prefix+"Rooms:12:Owner"]="b");Reject(v=>v[prefix+"Rooms:13:Board"]=Board(12));
        Reject(v=>v[prefix+"Rooms:13:Workspace"]=Id(2));Reject(v=>v["urls"]="http://127.0.0.1:18082");
        Reject(v=>v["Database:ConnectionString"]=v["Database:ConnectionString"]!.Replace("Port=15439","Port=5432"));
        Assert.Throws<InvalidOperationException>(()=>Host(Config100(),"Production"));
        Assert.Throws<InvalidOperationException>(()=>Parse(Values("a",25)));
    }
    [Fact]
    public async Task TransactionGuardRejectsWrongOwnerBeforeDatabaseAccess()
    {
        var a=Parse(Values("a"));var b=Parse(Values("b"));var p=Permit(0,a.Resolve(Workspace(0),Board(0))!);
        // No real connection: proves rejection precedes DB access for wrong
        // owner/claims, not the positive real-transaction lock.
        var e=await Assert.ThrowsAsync<HubException>(()=>b.RequireWriteAsync(null!,null!,p,CancellationToken.None));
        Assert.Equal("ACCESS_DENIED",e.Message);
        await Assert.ThrowsAsync<HubException>(()=>a.RequireWriteAsync(null!,null!,p with {routeGeneration=1},CancellationToken.None));
        await Assert.ThrowsAsync<HubException>(()=>a.RequireWriteAsync(null!,null!,p with {board=Board(99)},CancellationToken.None));
    }
}
