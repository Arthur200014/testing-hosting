using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace TestingHosting.Platform.IdentityAccess;

// Recipient-only in-app reminder identity. No external delivery or provider
// payload. The current source schedule/debt, not a notification snapshot, is
// the authority for whether an occurrence remains visible.
internal static class TeacherReminderPolicy
{
    internal const int LeadMinutes = 30;
    internal const int PageSize = 20;
    internal const int MaximumOffset = 1000;
    internal const string Lesson = "lesson";
    internal const string OverdueInvoice = "overdue_invoice";

    internal static DateOnly MoscowDay(DateTimeOffset now) =>
        DateOnly.FromDateTime(now.ToOffset(TimeSpan.FromHours(3)).DateTime);

    internal static bool ValidId(string? value) => value is { Length:64 } &&
        value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');

    internal static string Id(Guid workspace,Guid recipient,string kind,Guid source,
        DateTimeOffset? scheduledAt,DateOnly? dueOn,Guid? classId = null)
    {
        if(workspace==Guid.Empty||recipient==Guid.Empty||source==Guid.Empty)
            throw new ArgumentException("Reminder requires scoped source and recipient.");
        string occurrence=kind switch
        {
            Lesson when scheduledAt.HasValue&&!dueOn.HasValue&&classId is Guid cls&&cls!=Guid.Empty =>
                scheduledAt.Value.UtcTicks.ToString(CultureInfo.InvariantCulture)+":"+cls.ToString("N"),
            OverdueInvoice when !scheduledAt.HasValue&&dueOn.HasValue&&!classId.HasValue =>
                dueOn.Value.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture),
            _=>throw new ArgumentException("Invalid reminder occurrence.")
        };
        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(
            $"tas-reminder-v1:{workspace:N}:{recipient:N}:{kind}:{source:N}:{occurrence}")));
    }
}
