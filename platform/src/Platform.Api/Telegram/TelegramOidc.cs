using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.IdentityModel.Tokens;

namespace TestingHosting.Platform.Telegram;

internal sealed record TelegramOidcIdentity(string Subject,long UserId);

internal sealed class TelegramOidc(IHttpClientFactory clients,TelegramOidcOptions options,TimeProvider clock)
{
    internal const string ClientName="telegram-oidc";
    internal const string Issuer="https://oauth.telegram.org";
    internal static string Random()=>WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
    internal static string Hash(string value)=>Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    internal static bool IsSecret(string? value)=>value is {Length:43} && value.All(c=>char.IsAsciiLetterOrDigit(c)||c is '-' or '_');
    internal static string Challenge(string verifier)=>WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(verifier)));
    internal string AuthorizationUrl(string state,string nonce,string verifier)=>QueryHelpers.AddQueryString(Issuer+"/auth",
        new Dictionary<string,string?>{["client_id"]=options.ClientId,["redirect_uri"]=options.CallbackUrl,["response_type"]="code",
            ["scope"]="openid profile",["state"]=state,["nonce"]=nonce,["code_challenge"]=Challenge(verifier),["code_challenge_method"]="S256"});
    internal async Task<TelegramOidcIdentity?> ExchangeAsync(string code,string nonce,string verifier,CancellationToken ct)
    {
        if(!options.Enabled || code.Length is <1 or >2048 || code.Any(char.IsControl))return null;
        try
        {
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);timeout.CancelAfter(TimeSpan.FromSeconds(15));
            using var client=clients.CreateClient(ClientName);
            using var req=new HttpRequestMessage(HttpMethod.Post,Issuer+"/token"){
                Content=new FormUrlEncodedContent(new Dictionary<string,string>{
                    ["grant_type"]="authorization_code",["code"]=code,["redirect_uri"]=options.CallbackUrl,
                    ["client_id"]=options.ClientId!,["code_verifier"]=verifier})};
            req.Headers.Authorization=new AuthenticationHeaderValue("Basic",Convert.ToBase64String(Encoding.UTF8.GetBytes(options.ClientId+":"+options.ClientSecret)));
            using var response=await client.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,timeout.Token);
            if(!response.IsSuccessStatusCode)return null;
            using var payload=JsonDocument.Parse(await ReadBoundedAsync(response.Content,96*1024,timeout.Token));
            if(!payload.RootElement.TryGetProperty("id_token",out var tokenValue)||tokenValue.ValueKind!=JsonValueKind.String)return null;
            var token=tokenValue.GetString()!;if(token.Length is <16 or >24*1024)return null;
            using var jwksReq=new HttpRequestMessage(HttpMethod.Get,Issuer+"/.well-known/jwks.json");
            using var jwksResponse=await client.SendAsync(jwksReq,HttpCompletionOption.ResponseHeadersRead,timeout.Token);
            if(!jwksResponse.IsSuccessStatusCode)return null;
            var jwks=new JsonWebKeySet(Encoding.UTF8.GetString(await ReadBoundedAsync(jwksResponse.Content,128*1024,timeout.Token)));
            return ValidateToken(token,jwks.GetSigningKeys(),options.ClientId!,nonce,clock.GetUtcNow());
        }
        catch(Exception e) when(e is HttpRequestException or JsonException or SecurityTokenException or ArgumentException or IOException or InvalidOperationException || e is OperationCanceledException && !ct.IsCancellationRequested)
        {
            // Authentication failures are deliberately generic; never include code, token, body or credentials in logs.
            return null;
        }
    }
    internal static TelegramOidcIdentity? ValidateToken(string token,IEnumerable<SecurityKey> keys,string clientId,string nonce,DateTimeOffset now)
    {
        try
        {
            var handler=new JwtSecurityTokenHandler{MapInboundClaims=false,MaximumTokenSizeInBytes=24*1024};
            var parsed=handler.ReadJwtToken(token);
            if(parsed.Header.Alg!=SecurityAlgorithms.RsaSha256 || string.IsNullOrEmpty(parsed.Header.Kid))return null;
            var principal=handler.ValidateToken(token,new TokenValidationParameters{
                ValidateIssuer=true,ValidIssuer=Issuer,ValidateAudience=true,ValidAudience=clientId,
                RequireSignedTokens=true,ValidateIssuerSigningKey=true,IssuerSigningKeys=keys,
                ValidAlgorithms=[SecurityAlgorithms.RsaSha256],TryAllIssuerSigningKeys=false,
                RequireExpirationTime=true,ValidateLifetime=true,ClockSkew=TimeSpan.Zero,
                LifetimeValidator=(start,end,_,_)=>end.HasValue&&end.Value>now.UtcDateTime&&(!start.HasValue||start.Value<=now.UtcDateTime.AddSeconds(30))
            },out _);
            string? Single(string claim)=>principal.Claims.Where(c=>c.Type==claim).Select(c=>c.Value).SingleOrDefault();
            var subject=Single("sub");var audience=Single("aud");var actualNonce=Single("nonce");
            if(subject is not {Length:>0 and <=256}||subject.Any(char.IsControl)||audience!=clientId ||
               actualNonce is null || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(actualNonce),Encoding.UTF8.GetBytes(nonce)) ||
               !long.TryParse(Single("id"),System.Globalization.NumberStyles.None,System.Globalization.CultureInfo.InvariantCulture,out var id)||id<=0 ||
               !long.TryParse(Single("iat"),out var issued)||issued<now.AddMinutes(-10).ToUnixTimeSeconds()||issued>now.AddSeconds(30).ToUnixTimeSeconds())return null;
            return new(subject,id);
        }
        catch(Exception e) when(e is SecurityTokenException or ArgumentException or InvalidOperationException or FormatException){return null;}
    }
    private static async Task<byte[]> ReadBoundedAsync(HttpContent content,int max,CancellationToken ct)
    {
        if(content.Headers.ContentLength>max)throw new IOException("Oversize OIDC response");
        await using var source=await content.ReadAsStreamAsync(ct);using var output=new MemoryStream();var buffer=new byte[4096];
        while(true){var n=await source.ReadAsync(buffer,ct);if(n==0)break;if(output.Length+n>max)throw new IOException("Oversize OIDC response");output.Write(buffer,0,n);}
        return output.ToArray();
    }
}
