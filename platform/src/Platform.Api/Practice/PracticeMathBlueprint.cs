namespace TestingHosting.Platform.Practice;

// One programme family, two incompatible numbered blueprints. No source data,
// immutable pin, original number or scoring metadata is translated here.
internal static class PracticeMathBlueprint
{
    internal const string Subject="Математика";
    internal const string ProfileExam="ЕГЭ (профильный уровень)";
    internal const string Profile2027Exam="ЕГЭ (профильный уровень, 2027)";
    internal const string ProfileCollectionExam="ЕГЭ (профильный уровень, сборник Ященко 2027)";
    internal static string CanonicalExam(string exam,string subject) =>
        subject==Subject&&exam==ProfileCollectionExam?ProfileExam:exam;
    internal static bool ValidRelatedProfile(bool includeRelatedProfile,string? exam,string? subject,int? number,string? topic,string? subtopic) =>
        !includeRelatedProfile || exam==ProfileExam&&subject==Subject&&number is null&&string.IsNullOrEmpty(topic)&&string.IsNullOrEmpty(subtopic);
}
