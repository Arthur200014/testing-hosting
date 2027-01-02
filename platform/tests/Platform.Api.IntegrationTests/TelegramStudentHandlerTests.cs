using System.Text.Json;
using TestingHosting.Platform.Telegram;
using Xunit;

namespace TestingHosting.Platform.Api.IntegrationTests;

public sealed class TelegramStudentHandlerTests
{
    [Fact]
    public void ExplicitAnswerIntentRequiresMatchingSelectionCode()
    {
        var member=Guid.NewGuid();var code=TelegramStudentHandler.AnswerCode(member,100);
        Assert.Equal(10,code.Length);
        Assert.Equal(("/answer",$"{code} 123"),TelegramStudentHandler.Parse($"/answer {code} 123"));
        Assert.Equal(("",(string?)null),TelegramStudentHandler.Parse("I think it is 123"));
        Assert.Equal("123",TelegramStudentHandler.VerifiedAnswer($"{code} 123",member,100));
        Assert.Null(TelegramStudentHandler.VerifiedAnswer($"{code} 123",member,101));
        Assert.Null(TelegramStudentHandler.VerifiedAnswer($"{code} 123",Guid.NewGuid(),100));
        Assert.Null(TelegramStudentHandler.VerifiedAnswer($"{code} ",member,100));
    }

    [Fact]
    public void IdempotencyAndTrackKeysAreScoped()
    {
        var member=Guid.NewGuid();
        Assert.Equal(TelegramStudentHandler.OperationId(member,4,"homework"),TelegramStudentHandler.OperationId(member,4,"homework"));
        Assert.NotEqual(TelegramStudentHandler.OperationId(member,4,"homework"),TelegramStudentHandler.OperationId(member,4,"practice"));
        Assert.NotEqual(TelegramStudentHandler.OperationId(member,4,"homework"),TelegramStudentHandler.OperationId(Guid.NewGuid(),4,"homework"));
        Assert.NotEqual(TelegramStudentHandler.TrackKey("ЕГЭ","Математика"),TelegramStudentHandler.TrackKey("ОГЭ","Математика"));
        Assert.Equal(16,TelegramStudentHandler.TrackKey("ЕГЭ","Математика").Length);
    }

    [Theory]
    [InlineData("""{"answerKind":"exact","statement":[{"type":"text","text":"Найдите число."}]}""", "Найдите число.")]
    [InlineData("""{"answerKind":"manual","statement":[{"type":"text","text":"Найдите число."}]}""", null)]
    [InlineData("""{"answerKind":"exact","stimulusId":"group","statement":[{"type":"text","text":"Найдите число."}]}""", null)]
    [InlineData("""{"answerKind":"exact","statement":[{"type":"math","latex":"x+1"}]}""", null)]
    [InlineData("""{"answerKind":"exact","statement":[{"type":"text","text":"$x$"}]}""", null)]
    [InlineData("""{"answerKind":"exact","statement":[{"type":"text","text":"На рисунке"},{"type":"image","assetId":"private"}]}""", null)]
    public void BotOnlyOffersExactlyPrintableSelfContainedShortAnswerTasks(string input,string? expected)
    {
        using var doc=JsonDocument.Parse(input);
        Assert.Equal(expected,TelegramStudentHandler.PlainStatement(doc.RootElement));
    }
}
