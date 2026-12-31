namespace TestingHosting.Platform.Practice;

// Native TAS trainers are authored independently. Only the exact existing
// skill identity and admitted source URI may expose an in-card launcher.
// This is read-only and never interprets imported trainerRef as executable code.
internal static class PracticeSkillTrainerRegistry
{
    internal static string? Resolve(string provider,string sourceId,string exam,string subject,string? sourceUrl)
    {
        if(provider!="bank-zadach"||exam!=PracticeMathBlueprint.ProfileExam||subject!=PracticeMathBlueprint.Subject||
           sourceUrl!="https://bank-zadach.ru/handbooks/"+sourceId)return null;
        return sourceId switch
        {
            "modul-v-logarifmah"=>"absolute-logs",
            "sluchajnye-velichiny-matematicheskoe-ozhidanie-dispersiya-i-neravenstvo-chebyshyova"=>"probability-moments",
            _=>null
        };
    }
}
