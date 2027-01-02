using System.Globalization;
using System.Text;
using TestingHosting.Platform.Telegram;
using Xunit;

namespace Platform.Api.IntegrationTests;

public sealed class TelegramTeacherTests
{
    [Fact]
    public void DialogCallbackFitsTelegramAndRejectsNoncanonicalIdentity()
    {
        var nonce=Guid.NewGuid();var task=Guid.NewGuid();
        var n=TelegramTeacherHandler.ShortGuid(nonce);var t=TelegramTeacherHandler.ShortGuid(task);
        Assert.True(TelegramTeacherHandler.TryShortGuid(n,out var roundTrip));
        Assert.Equal(nonce,roundTrip);
        Assert.True(Encoding.UTF8.GetByteCount("t:task:"+n+":"+t)<=64);
        Assert.False(TelegramTeacherHandler.TryShortGuid(n+"=",out _));
        Assert.False(TelegramTeacherHandler.TryShortGuid(TelegramTeacherHandler.ShortGuid(Guid.Empty),out _));
        Assert.False(TelegramTeacherHandler.TryShortGuid("bad/../../path",out _));
    }

    [Fact]
    public void LocalScheduleTimeUsesChosenZoneAndRejectsDstAmbiguity()
    {
        var zone=TelegramTeacherHandler.Zone("America/New_York");
        Assert.True(TelegramTeacherHandler.LocalInstant("2027-01-02 12:30",zone,out var at));
        Assert.Equal(DateTimeOffset.Parse("2027-01-02T17:30:00Z",CultureInfo.InvariantCulture),at);
        Assert.False(TelegramTeacherHandler.LocalInstant("2027-03-14 02:30",zone,out _));
        Assert.False(TelegramTeacherHandler.LocalInstant("2027-11-07 01:30",zone,out _));
        Assert.False(TelegramTeacherHandler.LocalInstant("01.02.2027 12:00",zone,out _));
        Assert.Equal(TimeZoneInfo.Utc,TelegramTeacherHandler.Zone("Not/ARegion"));
    }

    [Theory]
    [InlineData("1000",true)]
    [InlineData("1000,25",true)]
    [InlineData("1000.25",true)]
    [InlineData("0.001",false)]
    [InlineData("-5",false)]
    [InlineData("0",false)]
    [InlineData("1e3",false)]
    [InlineData("10000000000",false)]
    public void ReceivedPaymentInputIsStrictDecimal(string input,bool valid)=>
        Assert.Equal(valid,TelegramTeacherHandler.TryAmount(input,out _));

    [Fact]
    public void PlainTextTitleIsBoundedAndDoesNotSplitSurrogate()
    {
        Assert.Equal("Урок 7",TelegramTeacherHandler.Clean("Урок \n7"));
        Assert.Equal("А",TelegramTeacherHandler.Clean("А😀",2));
    }
}
