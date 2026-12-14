using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Boards;

namespace TestingHosting.Platform.IntegrationTests;

// Pure server contract tests; no host, database or production data.
// Actual two-process ownership and browser behavior need separate integration.
public sealed class StaticBoardRoomRoutingTests
{
    private const string W="00000000000040008000000000000001";
    private const string A="board-00000000000040008000000000000011";
    private const string B="board-00000000000040008000000000000012";
    private const string C="board-00000000000040008000000000000013";
    private static Dictionary<string,string?> Values(string owner,string second=B,string secondOwner="b")=>new()
    {
        ["LocalOwner"]=owner,["Rooms:0:Workspace"]=W,["Rooms:0:Board"]=A,["Rooms:0:Owner"]="a",
        ["Rooms:1:Workspace"]=W,["Rooms:1:Board"]=second,["Rooms:1:Owner"]=secondOwner
    };
    private static StaticBoardRoomRouting Mode(Dictionary<string,string?> values)=>
        StaticBoardRoomRouting.Parse(new ConfigurationBuilder().AddInMemoryCollection(
            values.Select(p=>new KeyValuePair<string,string?>(StaticBoardRoomRouting.Section+":"+p.Key,p.Value)))
            .Build().GetSection(StaticBoardRoomRouting.Section));
    private static BoardPrototypeEndpoints.Permit Permit(string board,StaticBoardRoomRouting.Route? route=null)=>
        new(W,board,"00000000000040008000000000000002","editor","tas-board-prototype",1000,1120,
            "00000000000040008000000000000003","00000000000040008000000000000004","teacher",
            "00000000000040008000000000000005","owner",Guid.Empty,independentBoard:Guid.ParseExact(board[6..],"N"),
            routeOwner:route?.owner,routeRevision:route?.revision);
    private static string Token(BoardPrototypeEndpoints.Permit permit,byte[] key)
    {
        var body=Base64UrlEncoder.Encode(JsonSerializer.SerializeToUtf8Bytes(permit));
        return body+"."+Base64UrlEncoder.Encode(HMACSHA256.HashData(key,Encoding.UTF8.GetBytes(body)));
    }

    [Fact]
    public void SameMapOnBothInstancesHasStableOwnerAndRevision()
    {
        var a=Mode(Values("a"));var b=Mode(Values("b"));
        var routeA=a.Resolve(W,A)!;var routeB=b.Resolve(W,B)!;
        Assert.Equal(routeA,b.Resolve(W,A));Assert.Equal(routeB,a.Resolve(W,B));
        Assert.Equal("http://127.0.0.1:18081",routeA.origin);
        Assert.Equal("http://127.0.0.1:18082",routeB.origin);
        Assert.Equal(routeA.revision,routeB.revision);
        Assert.True(a.Allows(Permit(A,routeA)));Assert.False(b.Allows(Permit(A,routeA)));
        Assert.True(b.Allows(Permit(B,routeB)));Assert.False(a.Allows(Permit(B,routeB)));
        Assert.Null(a.Resolve(W,C));Assert.False(a.Allows(Permit(C,routeA)));
        Assert.False(a.Allows(Permit(A)));
        Assert.False(Mode(Values("a",C)).Allows(Permit(A,routeA)));
    }

    [Fact]
    public void DisabledModeOmitsNewFieldsAndRejectsRoutedPermits()
    {
        var disabled=Mode(new());var old=Permit(A);var route=Mode(Values("a")).Resolve(W,A);
        Assert.False(disabled.Enabled);Assert.True(disabled.Allows(old));Assert.False(disabled.Allows(Permit(A,route)));
        Assert.Null(disabled.Resolve(W,A));
        var json=JsonSerializer.SerializeToElement(old);
        Assert.False(json.TryGetProperty("routeOwner",out _));Assert.False(json.TryGetProperty("routeRevision",out _));
        var joined=JsonSerializer.SerializeToElement(new SignalRBoardHub.Joined(1,W,A,"editor"),new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.False(joined.TryGetProperty("routeOwner",out _));Assert.False(joined.TryGetProperty("routeRevision",out _));
    }

    [Fact]
    public void SignedPermitRetainsExistingExpiryAndChecksRouteClaimShape()
    {
        var key=RandomNumberGenerator.GetBytes(32);var mode=Mode(Values("a"));var p=Permit(A,mode.Resolve(W,A));
        var token=Token(p,key);Assert.True(token.Length<=2048);
        var parsed=BoardPrototypeEndpoints.ReadPermit(key,token,1000);
        Assert.NotNull(parsed);Assert.True(mode.Allows(parsed!));
        Assert.Null(BoardPrototypeEndpoints.ReadPermit(key,token,1120));
        Assert.Null(BoardPrototypeEndpoints.ReadPermit(key,Token(p with {routeRevision=null},key),1000));
        Assert.Null(BoardPrototypeEndpoints.ReadPermit(key,Token(p with {routeOwner="c"},key),1000));
        var mismatched=BoardPrototypeEndpoints.ReadPermit(key,Token(p with {routeRevision=new string('a',64)},key),1000);
        Assert.NotNull(mismatched);Assert.False(mode.Allows(mismatched!));
        Assert.NotNull(BoardPrototypeEndpoints.ReadPermit(key,Token(Permit(A),key),1000));
    }

    [Fact]
    public void PartialDuplicateAndUnknownConfigurationIsRejected()
    {
        Assert.Throws<InvalidOperationException>(()=>Mode(new() {["LocalOwner"]="a"}));
        Assert.Throws<InvalidOperationException>(()=>Mode(Values("a",A)));
        Assert.Throws<InvalidOperationException>(()=>Mode(Values("a",B,"a")));
        Assert.Throws<InvalidOperationException>(()=>Mode(Values("c")));
        var extra=Values("a");extra["Unexpected"]="true";
        Assert.Throws<InvalidOperationException>(()=>Mode(extra));
    }
}
