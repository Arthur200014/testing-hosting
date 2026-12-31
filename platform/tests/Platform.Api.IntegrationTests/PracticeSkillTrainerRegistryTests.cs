using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeSkillTrainerRegistryTests
{
    [Theory]
    [InlineData("modul-v-logarifmah","absolute-logs")]
    [InlineData("sluchajnye-velichiny-matematicheskoe-ozhidanie-dispersiya-i-neravenstvo-chebyshyova","probability-moments")]
    public void OnlyExactSourceIdentityAndTrackExposeNativeTrainer(string sourceId,string expected)
    {
        var url="https://bank-zadach.ru/handbooks/"+sourceId;
        Assert.Equal(expected,PracticeSkillTrainerRegistry.Resolve("bank-zadach",sourceId,PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.Subject,url));
        Assert.Null(PracticeSkillTrainerRegistry.Resolve("tas-original",sourceId,PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.Subject,url));
        Assert.Null(PracticeSkillTrainerRegistry.Resolve("bank-zadach",sourceId,"ОГЭ",PracticeMathBlueprint.Subject,url));
        Assert.Null(PracticeSkillTrainerRegistry.Resolve("bank-zadach",sourceId,PracticeMathBlueprint.ProfileExam,"Информатика",url));
        Assert.Null(PracticeSkillTrainerRegistry.Resolve("bank-zadach",sourceId,PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.Subject,url+"?redirect=1"));
        Assert.Null(PracticeSkillTrainerRegistry.Resolve("bank-zadach",sourceId+"-fake",PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.Subject,url));
        Assert.Null(PracticeSkillTrainerRegistry.Resolve("bank-zadach",sourceId,PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.Subject,null));
    }
}
