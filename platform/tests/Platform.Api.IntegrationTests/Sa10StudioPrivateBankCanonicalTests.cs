using System.Text.Json;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa10StudioPrivateBankCanonicalTests
{
    [Fact]
    public void Private_bank_nulls_are_explicit_nested_and_order_stable_without_relaxing_public_documents()
    {
        using var withNull=JsonDocument.Parse("""{"b":null,"a":[null,{"z":null,"x":1.0}]}""");
        using var reordered=JsonDocument.Parse("""{"a":[null,{"x":1,"z":null}],"b":null}""");
        Assert.Equal("""{"a":[null,{"x":1,"z":null}],"b":null}""",StudioDocument.CanonicalPracticeBankJson(withNull.RootElement));
        Assert.Equal(StudioDocument.CanonicalPracticeBankJson(withNull.RootElement),StudioDocument.CanonicalPracticeBankJson(reordered.RootElement));
        Assert.Throws<InvalidOperationException>(()=>StudioDocument.CanonicalJson(withNull.RootElement));
        Assert.Throws<InvalidOperationException>(()=>StudioDocument.CanonicalPracticeBankJson(default));
        using var previous=JsonDocument.Parse("""{"z":[-0,1.0,true,"Текст"],"a":{"b":4,"a":false}}""");
        Assert.Equal(StudioDocument.CanonicalJson(previous.RootElement),StudioDocument.CanonicalPracticeBankJson(previous.RootElement));
        using var publicDocument=JsonDocument.Parse("""{"schemaVersion":1,"title":"Public","pages":[{"id":"page","blocks":[{"id":"theory","type":"theory","version":1,"config":{"text":null}}]}]}""");
        Assert.NotEmpty(StudioDocument.Validate(publicDocument.RootElement));
        Assert.Throws<InvalidOperationException>(()=>StudioDocument.CanonicalJson(publicDocument.RootElement));
    }

    [Fact]
    public void Exact_and_manual_native_rubric_hashes_pin_explicit_null_spec_and_nested_solution_fields()
    {
        var exact=new PracticePrivateAnswer("""{"kind":"exact","accepted":["0.5"]}""",
            """[{"title":"Разбор","blocks":[{"type":"text","text":"Ответ","assetId":null}]}]""","ОГЭ","Математика","exact",null);
        const string exactCanonical="""{"AnswerKind":"exact","Exam":"ОГЭ","Subject":"Математика","answer":{"accepted":["0.5"],"kind":"exact"},"solutions":[{"blocks":[{"assetId":null,"text":"Ответ","type":"text"}],"title":"Разбор"}],"spec":null}""";
        Assert.Equal(StudioLessonDefinition.Hash(exactCanonical),StudioBankAssessmentStore.RubricDigest(exact));
        Assert.Equal(StudioBankAssessmentStore.RubricDigest(exact),
            StudioBankAssessmentStore.RubricDigest(exact with{AnswerJson="""{"accepted":["0.5"],"kind":"exact"}"""}));
        Assert.NotEqual(StudioBankAssessmentStore.RubricDigest(exact),StudioBankAssessmentStore.RubricDigest(exact with
            {AnswerJson="""{"kind":"exact","accepted":["1"]}"""}));
        Assert.NotEqual(StudioBankAssessmentStore.RubricDigest(exact),StudioBankAssessmentStore.RubricDigest(exact with
            {SolutionsJson="""[{"title":"Разбор","blocks":[{"type":"text","text":"Ответ"}]}]"""}));
        var manual=new PracticePrivateAnswer("""{"kind":"manual"}""","[]","ОГЭ","Математика","manual",null);
        Assert.Equal(StudioLessonDefinition.Hash("""{"AnswerKind":"manual","Exam":"ОГЭ","Subject":"Математика","answer":{"kind":"manual"},"solutions":[],"spec":null}"""),
            StudioBankAssessmentStore.RubricDigest(manual));
        Assert.Null(StructuredHomeworkScoring.Score(exact,default,default,foldExactDecimalSeparator:true).Correct);
        Assert.Null(StructuredHomeworkScoring.Score(manual,default,default,foldExactDecimalSeparator:true).Correct);
    }

    [Fact]
    public void Submission_digest_pins_order_explicit_blank_and_nonnull_legacy_bytes()
    {
        var first=Guid.Parse("00000000-0000-0000-0000-000000000001");
        var second=Guid.Parse("00000000-0000-0000-0000-000000000002");
        (Guid ItemId,string? Answer)[] mixed=[(first,null),(second,"0.5")];
        var digest=StudioBankAssessmentStore.SubmissionDigest(mixed);
        Assert.Equal(StudioLessonDefinition.Hash("""[{"answer":null,"itemId":"00000000-0000-0000-0000-000000000001"},{"answer":"0.5","itemId":"00000000-0000-0000-0000-000000000002"}]"""),digest);
        Assert.Equal(digest,StudioBankAssessmentStore.SubmissionDigest(mixed.Select(x=>(x.ItemId,x.Answer))));
        Assert.NotEqual(digest,StudioBankAssessmentStore.SubmissionDigest([(first,""),(second,"0.5")]));
        Assert.NotEqual(digest,StudioBankAssessmentStore.SubmissionDigest([(first,"null"),(second,"0.5")]));
        Assert.NotEqual(digest,StudioBankAssessmentStore.SubmissionDigest(mixed.Reverse()));
        var old=JsonSerializer.SerializeToElement(new[]{new{itemId=first,answer="2"},new{itemId=second,answer="0,5"}});
        Assert.Equal(StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(old)),
            StudioBankAssessmentStore.SubmissionDigest([(first,"2"),(second,"0,5")]));
    }

    [Fact]
    public void Practice_text_statement_preserves_nullable_source_metadata_without_copying_it_into_student_document()
    {
        var id=Guid.NewGuid();
        var task=new PracticeTaskRow(id,1,"fixture",null,"ОГЭ","Математика",13,"Тема","Тип",null,null,"fixture","[]",
            """[{"type":"text","text":"Решите пример.","assetId":null,"latex":null}]""","exact",null,null,null,null,"[]",1);
        var step=new StudioCompositionStep("bank",1,"practice-task",default);
        var resolved=Assert.IsType<StudioCompositionFragment>(StudioCompositionEndpoints.PracticeFragment(step,task));
        Assert.Equal(StudioLessonDefinition.Hash("""[{"assetId":null,"latex":null,"text":"Решите пример.","type":"text"}]"""),resolved.Pin.Sha256);
        Assert.DoesNotContain("assetId",resolved.Document.GetRawText());
        Assert.DoesNotContain("latex",resolved.Document.GetRawText());
        Assert.Empty(StudioDocument.Validate(resolved.Document));
        Assert.Equal(resolved.Pin.Sha256,StudioCompositionEndpoints.PracticeFragment(step,task with
            {StatementJson="""[{"latex":null,"text":"Решите пример.","assetId":null,"type":"text"}]"""})!.Pin.Sha256);
        Assert.Null(StudioCompositionEndpoints.PracticeFragment(step,task with
            {StatementJson="""[{"type":"text","text":"Решите пример.","assetId":"not-null"}]"""}));
    }
}
