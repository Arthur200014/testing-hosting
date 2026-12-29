using System;
using System.Linq;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeMeasurementSourceProofTests
{
    private static (string[][] Source,string[][] Pdf) Cells()=>
        ([["ВЕЛИЧИНЫ","ЗНАЧЕНИЯ"],["А) рост жирафа;","$1$ ) $6\\,400$ км;"],
          ["Б) возраст $16$ – $17$ лет;","$2$ ) $500$ см;"],
          ["В) площадь;","$3$ ) $23\\,615{,}39$ кв. км;"],["Г) ширина.","$4$ ) $0{,}08$ мм."]],
         [["ВЕЛИЧИНЫ","ЗНАЧЕНИЯ"],["А) рост жирафа;","1) 6 400 км;"],
          ["Б) возраст 16–17 лет;","2) 500 см;"],
          ["В) площадь;","3) 23 615,39 кв. км;"],["Г) ширина.","4) 0,08 мм."]]);
    [Fact]
    public void Literal_source_table_renderer_preserves_order_grouping_decimals_and_age_range()
    {
        var f=Cells();var actual=PracticeBankMetadataBackfill.RenderMeasurementNative(f.Source,f.Pdf);
        Assert.Contains("ВЕЛИЧИНЫ\nА) рост жирафа\nБ) возраст 16–17 лет\nВ) площадь\nГ) ширина",actual);
        Assert.Contains("ЗНАЧЕНИЯ\n1) 6 400 км\n2) 500 см\n3) 23 615,39 кв. км\n4) 0,08 мм",actual);
        Assert.EndsWith("Запишите в порядке букв А, Б, В, Г номера соответствующих значений без пробелов.",actual);
    }
    [Theory]
    [InlineData("exponent")][InlineData("wrong-unit")][InlineData("source-row-swap")][InlineData("pdf-row-swap")][InlineData("wrong-number")]
    [InlineData("arbitrary-tex")][InlineData("wrong-decimal")][InlineData("broad-whitespace")][InlineData("wrong-header")][InlineData("extra-cell")]
    public void Semantic_or_structural_mutation_is_not_admitted(string kind)
    {
        var f=Cells();switch(kind)
        {
            case "exponent": f.Source[1][1]="$1$ ) $10^{24}$ кг;";f.Pdf[1][1]="1) 1024 кг;";break;
            case "wrong-unit":f.Pdf[1][1]="1) 6 400 м;";break;
            case "source-row-swap":(f.Source[1],f.Source[2])=(f.Source[2],f.Source[1]);break;
            case "pdf-row-swap":(f.Pdf[1],f.Pdf[2])=(f.Pdf[2],f.Pdf[1]);break;
            case "wrong-number":f.Source[1][1]="$2$ ) $6\\,400$ км;";break;
            case "arbitrary-tex":f.Source[1][1]="$1$ ) $\\sqrt{4}$ км;";break;
            case "wrong-decimal":f.Pdf[3][1]="3) 23 615,93 кв. км;";break;
            case "broad-whitespace":f.Source[1][0]="А) рост  жирафа;";break;
            case "wrong-header":f.Pdf[0][0]="ВЕЛИЧИНА";break;
            case "extra-cell":f.Pdf[3]=["В) площадь;","3) 23 615,39 кв. км;","unexpected"];break;
            default:throw new InvalidOperationException(kind);
        }
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RenderMeasurementNative(f.Source,f.Pdf));
    }
    [Fact]
    public void Reviewed_corpus_has_96_selected_and_irrevocably_holds_four_exponents_and_absent_60()
    {
        var all=Enumerable.Range(1,63).Select(n=>(n,PracticeBankMetadataBackfill.MeasurementOrdinalStatus("mass",n))).ToArray();
        Assert.Equal(new[]{4,5,17,54},all.Where(x=>x.Item2.StartsWith("HOLD_CURRENT_PLAINTEXT",StringComparison.Ordinal)).Select(x=>x.n).ToArray());
        Assert.Equal(60,Assert.Single(all,x=>x.Item2=="HOLD_SOURCE_DEFECT_AND_ABSENT_CURRENT").n);
        Assert.Equal(58,all.Count(x=>x.Item2=="EXACT_NATIVE_SINGLE_TEXT_SOURCE_CONDITION_CURRENT_CAS"));
        Assert.All(Enumerable.Range(1,38),n=>Assert.Equal("EXACT_NATIVE_SINGLE_TEXT_SOURCE_CONDITION_CURRENT_CAS",PracticeBankMetadataBackfill.MeasurementOrdinalStatus("length",n)));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.MeasurementOrdinalStatus("mass",64));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.MeasurementOrdinalStatus("other",1));
    }
}
