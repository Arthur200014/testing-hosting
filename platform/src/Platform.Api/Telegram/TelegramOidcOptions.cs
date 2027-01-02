using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Telegram;

internal sealed class TelegramOidcOptions(IConfiguration configuration)
{
    internal string? ClientId=>configuration["Telegram:Oidc:ClientId"];
    internal string? ClientSecret=>configuration["Telegram:Oidc:ClientSecret"];
    internal string? PublicOrigin
    {
        get
        {
            var value=configuration["Telegram:PublicBaseUrl"]??configuration["Telegram:PublicOrigin"];
            if(!Uri.TryCreate(value,UriKind.Absolute,out var uri) || uri.Scheme!="https" ||
               uri.AbsolutePath!="/"||uri.Query.Length!=0||uri.Fragment.Length!=0||uri.UserInfo.Length!=0)return null;
            var origin=uri.GetLeftPart(UriPartial.Authority);
            return StartupConfiguration.GetAllowedOrigins(configuration).Contains(origin,StringComparer.OrdinalIgnoreCase)?origin:null;
        }
    }
    internal const string CallbackPath="/api/v1/telegram/auth/callback";
    internal string CallbackUrl=>PublicOrigin+CallbackPath;
    internal bool Enabled=>TelegramOptions.Read(configuration).IsOperational &&
        ClientId is {Length:>0 and <=32} id && id.All(char.IsAsciiDigit) && configuration["Telegram:BotToken"]?.Split(':',2)[0]==id &&
        ClientSecret is {Length:>=16 and <=1024} secret && !secret.Any(char.IsControl) &&
        PublicOrigin is not null;
}
