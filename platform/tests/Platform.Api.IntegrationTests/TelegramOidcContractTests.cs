using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Telegram;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class TelegramOidcContractTests
{
    private const string Client="123456789";
    private const string Nonce="test-nonce";
    private static readonly DateTimeOffset Now=new(2027,1,2,12,30,0,TimeSpan.Zero);
    internal static Dictionary<string,string?> Config()=>new(){["Telegram:BotUsername"]="tas_platform_bot",["Telegram:RegisterWebhook"]="false",["Telegram:BotToken"]=Client+":test-only-synthetic-token-1234567890",["Telegram:WebhookSecret"]=new string('a',32),
        ["Telegram:PublicOrigin"]="https://tests.invalid",["Telegram:Oidc:ClientId"]=Client,["Telegram:Oidc:ClientSecret"]="synthetic-test-secret-123456",["Cors:AllowedOrigins:0"]="https://tests.invalid"};
    [Fact]
    public void RequiresSecureMatchingBotAndAllowlistedOrigin()
    {
        var cfg=Config();TelegramOidcOptions Options()=>new(new ConfigurationBuilder().AddInMemoryCollection(cfg).Build());
        Assert.True(Options().Enabled); // credentials suffice without an Enabled switch
        cfg.Remove("Telegram:RegisterWebhook");Assert.True(Options().Enabled);
        cfg["Telegram:Oidc:ClientId"]="111111111";Assert.False(Options().Enabled);
        cfg["Telegram:Oidc:ClientId"]=Client;cfg["Telegram:PublicOrigin"]="https://evil.invalid";Assert.False(Options().Enabled);
        cfg["Telegram:PublicOrigin"]="https://tests.invalid";cfg["Telegram:Enabled"]="false";Assert.False(Options().Enabled);
    }
    [Fact]
    public void PkceUsesPublishedS256ExampleAndUnpredictableOpaqueValues()
    {
        Assert.Equal("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",TelegramOidc.Challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"));
        var a=TelegramOidc.Random();Assert.True(TelegramOidc.IsSecret(a));Assert.NotEqual(a,TelegramOidc.Random());Assert.Equal(64,TelegramOidc.Hash(a).Length);
    }
    [Fact]
    public void TokenSignatureAudienceIssuerNonceFreshnessAndIdentityAllRequired()
    {
        using var signer=RSA.Create(2048);using var wrongSigner=RSA.Create(2048);
        var key=new RsaSecurityKey(signer){KeyId="qa"};var wrong=new RsaSecurityKey(wrongSigner){KeyId="qa"};
        string Token(SecurityKey k,string issuer=TelegramOidc.Issuer,string aud=Client,string nonce=Nonce,string userId="987654321",DateTimeOffset? issued=null,bool expired=false)=>
            new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(issuer,aud,new[]{new Claim("sub","opaque-subject-987"),new Claim("id",userId),
                new Claim("nonce",nonce),new Claim("iat",(issued??Now).ToUnixTimeSeconds().ToString(),ClaimValueTypes.Integer64)},
                Now.AddMinutes(-20).UtcDateTime,(expired?Now.AddSeconds(-1):Now.AddMinutes(10)).UtcDateTime,new SigningCredentials(k,SecurityAlgorithms.RsaSha256)));
        TelegramOidcIdentity? Validate(string token)=>TelegramOidc.ValidateToken(token,[key],Client,Nonce,Now);
        var valid=Validate(Token(key));Assert.NotNull(valid);Assert.Equal(987654321,valid.UserId);Assert.Equal("opaque-subject-987",valid.Subject);
        Assert.Null(Validate(Token(wrong)));Assert.Null(Validate(Token(key,issuer:"https://evil.invalid")));
        Assert.Null(Validate(Token(key,aud:"other")));Assert.Null(Validate(Token(key,nonce:"different")));
        Assert.Null(Validate(Token(key,userId:"-1")));Assert.Null(Validate(Token(key,issued:Now.AddMinutes(-11))));Assert.Null(Validate(Token(key,expired:true)));
        Assert.Null(Validate("invalid"));
    }
    [Theory]
    [InlineData("teacher","/board-pilot/cabinet/teacher.html?tas-view=lessons",true)]
    [InlineData("teacher","/board-pilot/cabinet/teacher.html?tas-view=overview&tas-class=12345678-1234-1234-1234-1234567890ab&tas-kind=group",true)]
    [InlineData("student","/board-pilot/cabinet/student.html#practice",true)]
    [InlineData("student","/board-pilot/cabinet/student.html#lesson-call=12345678-1234-1234-1234-1234567890ab",true)]
    [InlineData("teacher","//evil.invalid/board-pilot/cabinet/teacher.html",false)]
    [InlineData("teacher","/board-pilot/cabinet/teacher.html?tas-view=home&return=https://evil.invalid",false)]
    [InlineData("teacher","/board-pilot/cabinet/teacher.html?tas-view=home&tas-view=profile",false)]
    [InlineData("student","/board-pilot/cabinet/student.html#invite=secret-code",false)]
    [InlineData("student","/board-pilot/cabinet/teacher.html",false)]
    public void ReturnPathStrictlyLocalKnownReadRoutes(string role,string path,bool allowed)=>
        Assert.Equal(allowed,TelegramAuthEndpoints.SafeReturn(role,path)!=null);
}
