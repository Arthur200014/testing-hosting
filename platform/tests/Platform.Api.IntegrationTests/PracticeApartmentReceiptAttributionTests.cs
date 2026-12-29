using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using TestingHosting.Platform.Practice;
using Xunit;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeApartmentReceiptAttributionTests
{
    // Original receipt metadata only (no source conditions, answers, or task IDs).
    private static readonly byte[] ActualReceipt=Convert.FromBase64String("eyJzb3VyY2UiOiJodHRwczovL2JhbmstemFkYWNoLnJ1L3Rhc2tzL2U3MTJhOTIxLWUxMTgtNDQxNy1iMjhkLThiZDQ3YzJjZDljMSIsInNvdXJjZUNhcmRzT2JzZXJ2ZWQiOjI3LCJkaXN0aW5jdFNvdXJjZVV1aWRzIjoyNywic2VsZWN0ZWRGaWx0ZXIiOiLQktGB0LUg0LHQsNC90LrQuCIsInJhd0JhZGdlcyI6eyLQpNCY0J/QmCI6Mjd9LCJjb25kaXRpb25GaWd1cmVzIjowLCJvYnNlcnZlZEF0IjoiMjAyNi0xMi0yOVQwMjoyNjoxOS4yOTlaIiwiZG93bmxvYWRlZEF0IjoiMjAyNi0xMi0yOVQwMjoyNjoyOC42NDJaIiwicGRmU2hhMjU2IjoiNWEzMzM1YzYwYzRmN2I5ZmU0ZjI1NGViY2ZmMzlkMWU5NzkzMDY5MzA1Zjk5MjIyZGQ5YjIzMWE1YjI2MTBmYSIsInBkZlBhZ2VzIjo3LCJwZGZIYXNoTWF0Y2hlc0hpc3RvcmljYWwiOnRydWUsInBkZk9wdGlvbnMiOiLQoSDRgNC10YjQtdC90LjRj9C80Lg7INCe0YHQvdC+0LLQvdC+0Lkg0YHQv9C+0YHQvtCxOyDQktC60LvRjtGH0LjRgtGMINC/0L7Rj9GB0L3QtdC90LjRjyBPRkYiLCJ1aUNvbmRpdGlvbldpdGhSYXdSZW5kZXJlZFRleEZOVjFhMzIiOiI1OTM4MTFiOCIsInVpQ29uZGl0aW9uUGFja2V0Q2hhcmFjdGVycyI6NTUxMSwibWFuaWZlc3RTaGEyNTYiOiIxZDRlOTVkNzcyNDgxZDIxMjZjMTdkNjEwMDQ0OWFiNGQyYTEyMjZhZTcwMGVmMmMxMjE5NDk2MjBhNGMzNmQ3IiwiY2F2ZWF0IjoiU291cmNlIGV2aWRlbmNlIG9ubHksIG5vdCBtYXRjaGVkIFRBUyBJRHMsIHByaXZhdGUgc291cmNlIGFuc3dlci9zb2x1dGlvbiBrZXlzIG5vdCByZWFkIGZyb20gY2FyZHMsIGluZGVwZW5kZW50IFBERiBjb250ZW50IGFuZCBzb2x1dGlvbiB2ZXJpZmljYXRpb24gcGVuZGluZy4ifQo=");
    [Fact]
    public void ApartmentReceiptPreservesExactOriginalBytesAndUtf16Fingerprint()
    {
        Assert.Equal(869,ActualReceipt.Length);
        Assert.True(PracticeBankMetadataBackfill.ApartmentReceiptBytesMatch(ActualReceipt));
        using var parsed=JsonDocument.Parse(ActualReceipt);
        Assert.True(PracticeBankMetadataBackfill.ApartmentReceiptFieldsMatch(parsed.RootElement));
        Assert.False(PracticeBankMetadataBackfill.ApartmentReceiptBytesMatch(Encoding.UTF8.GetBytes(parsed.RootElement.GetRawText())));
        var result=PracticeBankMetadataBackfill.ApartmentCompactFingerprint(["1\t00000000-0000-4000-8000-000000000001\tА","2\tu\tB"]);
        Assert.Equal((46,"35fa228c","2c7fb19fc62664c5ac1a0b2ed1775b2417be8ecd8079f6650256533399ae56ee"),result);
    }
    [Fact]
    public void ApartmentReceiptRejectsWrongMissingExtraDuplicateFieldsAndBank()
    {
        var changes=new Dictionary<string,object?>{{"sourceCardsObserved",26},{"distinctSourceUuids",26},{"conditionFigures",1},{"pdfHashMatchesHistorical",false},{"pdfPages",6},{"selectedFilter","ФИПИ"},{"source","https://bank-zadach.ru/tasks/other"},{"downloadedAt","2026-12-29T02:25:00Z"},{"uiConditionPacketCharacters",5512},{"uiConditionWithRawRenderedTexFNV1a32","593811b9"},{"manifestSha256",new string('a',64)},{"pdfOptions","С решениями"},{"rawBadges",new Dictionary<string,int>{{"МЦКО",27}}},{"extra",true}};
        foreach(var change in changes){var node=JsonNode.Parse(ActualReceipt)!.AsObject();node[change.Key]=JsonSerializer.SerializeToNode(change.Value);using var doc=JsonDocument.Parse(node.ToJsonString());Assert.False(PracticeBankMetadataBackfill.ApartmentReceiptFieldsMatch(doc.RootElement));}
        var missing=JsonNode.Parse(ActualReceipt)!.AsObject();missing.Remove("caveat");using var md=JsonDocument.Parse(missing.ToJsonString());Assert.False(PracticeBankMetadataBackfill.ApartmentReceiptFieldsMatch(md.RootElement));
        var duplicate=Encoding.UTF8.GetString(ActualReceipt).TrimEnd();duplicate=duplicate[..^1]+",\"sourceCardsObserved\":27}";using var dd=JsonDocument.Parse(duplicate);Assert.False(PracticeBankMetadataBackfill.ApartmentReceiptFieldsMatch(dd.RootElement));
    }
    [Fact]
    public void ApartmentSourceStatementFormatDoesNotBroadenExistingNumericGrammar()
    {
        var expected=PracticeAliasFingerprintV1.Statement(JsonSerializer.SerializeToElement(new[]{new{type="text",text="№67."}})).StatementExactDigest;
        Assert.Equal(expected,PracticeBankMetadataBackfill.ApartmentSourceStatementKey("№$67$."));
        foreach(var invalid in new[]{"$67$квартир","слово$67$","$x$","$6{,}7$",@"$\frac{1}{2}$","$67",@"test\foo","x\u0001"})Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ApartmentSourceStatementKey(invalid));
    }
}
