using TestingHosting.Platform.Telegram;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class TelegramNotificationPolicyTests
{
    [Fact]
    public void Defaults_are_explicitly_off_and_quiet_hours_wrap_midnight()
    {
        var p=TelegramNotificationSettings.Default;
        Assert.False(p.Enabled||p.Finance||p.Homework||p.Lessons||p.DailySummary);
        Assert.True(p.IsValid());
        Assert.False(p.InQuietHours(12*60));Assert.True(p.InQuietHours(22*60));Assert.True(p.InQuietHours(0));Assert.False(p.InQuietHours(8*60));
        Assert.False((p with{QuietStartMinute=0,QuietEndMinute=0}).InQuietHours(0));
        Assert.False((p with{LeadMinutes=7}).IsValid());Assert.False((p with{Timezone="garbage"}).IsValid());
        Assert.True(TelegramNotificationSettings.TryZone("Asia/Yekaterinburg",out var zone));
        var now=new DateTimeOffset(2027,1,1,22,0,0,TimeSpan.Zero);
        Assert.Equal(180,TelegramNotificationSettings.LocalMinute(now,zone));
        Assert.Equal(new DateTimeOffset(2027,1,2,19,0,0,TimeSpan.Zero),TelegramNotificationPlanner.EndOfLocalDay(now,zone));
        Assert.True(p.IsSummaryWindow(8*60));Assert.False(p.IsSummaryWindow(10*60));
        Assert.True(TelegramNotificationCommands.TryMinute("08:05",out var m));Assert.Equal(485,m);
        Assert.False(TelegramNotificationCommands.TryMinute("8:05",out _));
    }
    [Fact]
    public void Dedupe_pins_recipient_link_generation_workspace_membership_and_occurrence()
    {
        var start=new DateTimeOffset(2027,1,2,12,0,0,TimeSpan.Zero);
        var p=new TelegramNotificationRecipient(123,"teacher",Guid.NewGuid(),Guid.NewGuid(),Guid.NewGuid(),start,Guid.NewGuid(),start,
            true,true,true,false,false,30,"UTC",0,0,480);
        var notice=new TelegramNotice("lesson",Guid.NewGuid(),start.AddMinutes(25).UtcTicks,"sample");
        var key=notice.Key(p);
        Assert.True(key.Length<=256);
        Assert.True(TelegramNotice.TryParse(key,out var user,out var generation,out var workspace,out var membership,out var kind,out var source,out var occurrence));
        Assert.Equal(p.TelegramUserId,user);Assert.Equal(p.LinkCreatedAt.UtcTicks,generation);Assert.Equal(p.WorkspaceId,workspace);
        Assert.Equal(p.MembershipId,membership);Assert.Equal(notice.Kind,kind);Assert.Equal(notice.SourceId,source);Assert.Equal(notice.Occurrence,occurrence);
        Assert.NotEqual(key,notice.Key(p with{TelegramUserId=124}));
        Assert.NotEqual(key,notice.Key(p with{LinkCreatedAt=start.AddSeconds(1)}));
        Assert.NotEqual(key,notice.Key(p with{WorkspaceId=Guid.NewGuid()}));
        Assert.NotEqual(key,notice.Key(p with{MembershipId=Guid.NewGuid()}));
        Assert.NotEqual(key,(notice with{Occurrence=start.AddMinutes(26).UtcTicks}).Key(p));
        Assert.False(TelegramNotice.TryParse(key.Replace(":lesson:",":unknown:"),out _,out _,out _,out _,out _,out _,out _));
    }
}
