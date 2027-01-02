using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Telegram;

internal sealed class TelegramOptions
{
    internal bool Enabled { get; init; }
    internal bool IsOperational => Enabled && BotToken is not null && WebhookSecret is not null && PublicBaseUrl is not null;
    internal string? BotToken { get; init; }
    internal string? WebhookSecret { get; init; }
    internal string? PublicBaseUrl { get; init; }
    internal bool RegisterWebhook { get; init; }
    internal long? ExpectedBotId { get; init; }
    internal string? ExpectedBotUsername { get; init; }
    internal bool BotUsernameValid { get; init; }
    internal bool CanRegisterWebhook => IsOperational && RegisterWebhook && BotUsernameValid && ExpectedBotId is long expected &&
        long.TryParse(BotToken!.Split(':',2)[0],out var actual) && actual==expected;
    internal static TelegramOptions Read(IConfiguration cfg)
    {
        var enabled = bool.TryParse(cfg["Telegram:Enabled"],out var flag) && flag;
        if (!enabled) return new();
        var token = cfg["Telegram:BotToken"];
        var secret = cfg["Telegram:WebhookSecret"];
        var url = cfg["Telegram:PublicBaseUrl"] ?? cfg["Telegram:PublicOrigin"];
        var username=cfg["Telegram:BotUsername"]?.TrimStart('@');
        // Bad or absent configuration disables this integration, never the main TAS.
        return new()
        {
            Enabled = true,
            RegisterWebhook = bool.TryParse(cfg["Telegram:RegisterWebhook"],out var registration) && registration,
            ExpectedBotId = long.TryParse(cfg["Telegram:Oidc:ClientId"],out var botId) && botId>0 ? botId : null,
            ExpectedBotUsername = username,
            BotUsernameValid = username is null || Regex.IsMatch(username,@"\A[A-Za-z0-9_]{5,32}\z"),
            BotToken = token is not null && Regex.IsMatch(token, @"\A[0-9]{5,20}:[A-Za-z0-9_-]{20,128}\z") ? token : null,
            WebhookSecret = secret is not null && Regex.IsMatch(secret, @"\A[A-Za-z0-9_-]{32,256}\z") ? secret : null,
            PublicBaseUrl = Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https" &&
                u.UserInfo.Length == 0 && u.Query.Length == 0 && u.Fragment.Length == 0 && u.AbsolutePath == "/" &&
                (cfg.GetSection("Cors:AllowedOrigins").Get<string[]>()??[]).Contains(u.GetLeftPart(UriPartial.Authority),StringComparer.OrdinalIgnoreCase)
                ? u.GetLeftPart(UriPartial.Authority) : null
        };
    }
    internal bool VerifySecret(string supplied) => IsOperational && supplied.Length <= 256 &&
        CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(supplied)),
            SHA256.HashData(Encoding.UTF8.GetBytes(WebhookSecret!)));
}

internal sealed record TelegramUpdate(long UpdateId,long UserId,long ChatId,string? Text,string? CallbackId,string? CallbackData,JsonElement Raw)
{
    // Set only by the durable inbox; Telegram payload cannot supply this value.
    internal DateTimeOffset? ReceivedAt { get; init; }
    internal static TelegramUpdate? Read(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object || !Positive(root,"update_id",out var id)) return null;
        var callback = Property(root,"callback_query");
        var message = callback.ValueKind == JsonValueKind.Object ? Property(callback,"message") : Property(root,"message");
        var chat = Property(message,"chat");
        var from = Property(callback.ValueKind == JsonValueKind.Object ? callback : message,"from");
        if (TextAt(chat,"type") != "private" || !Positive(chat,"id",out var chatId) || !Positive(from,"id",out var userId) ||
            chatId != userId || Property(from,"is_bot").ValueKind != JsonValueKind.False) return null;
        if (callback.ValueKind == JsonValueKind.Object)
        {
            var callbackId = TextAt(callback,"id");
            var data = TextAt(callback,"data");
            return callbackId is { Length: >0 and <=128 } && data is { Length: >0 } && Encoding.UTF8.GetByteCount(data)<=64
                ? new(id,userId,chatId,null,callbackId,data,root.Clone()) : null;
        }
        var text = TextAt(message,"text");
        if (text is { Length: >4096 }) return null;
        // A private attachment is delivered to the same dispatcher; raw metadata stays local.
        return new(id,userId,chatId,text,null,null,root.Clone());
    }
    private static JsonElement Property(JsonElement json,string key) => json.ValueKind == JsonValueKind.Object && json.TryGetProperty(key,out var v)?v:default;
    private static string? TextAt(JsonElement json,string key) => Property(json,key) is { ValueKind:JsonValueKind.String } v?v.GetString():null;
    private static bool Positive(JsonElement json,string key,out long id) { id=0; return Property(json,key) is { ValueKind:JsonValueKind.Number } v && v.TryGetInt64(out id) && id>0; }
}

internal interface ITelegramUpdateHandler
{
    Task<bool> HandleAsync(TelegramUpdate update,CancellationToken ct);
}
internal interface ITelegramOutboundPolicy
{
    Task<bool> CanSendAsync(long chatId,string dedupeKey,CancellationToken ct);
}
internal interface ITelegramIdentityOutboundPolicy:ITelegramOutboundPolicy { }
internal interface ITelegramNotificationOutboundPolicy:ITelegramOutboundPolicy { }
internal sealed record TelegramInlineButton(
    [property:JsonPropertyName("text")] string Text,
    [property:JsonPropertyName("callback_data")] string? CallbackData=null,
    [property:JsonPropertyName("url")] string? Url=null);
internal sealed record TelegramInlineKeyboard([property:JsonPropertyName("inline_keyboard")] params TelegramInlineButton[][] Rows);
internal interface ITelegramOutbox
{
    Task EnqueueAsync(long chatId,string text,string dedupeKey,TelegramInlineKeyboard? keyboard=null,CancellationToken ct=default);
}
