using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeSourceTableCaptureProofTests
{
    private static readonly string Page="https://bank-zadach.ru/tasks/00000000-0000-4000-8000-000000000003";
    private const string Id="00000000-0000-4000-8000-000000000004", When="2026-12-29T01:46:13.936Z", Sub="Оценка массы, времени и объёма";
    private static readonly string Prefix="Установите соответствие между величинами и их возможными значениями: к каждому элементу первого столбца подберите соответствующий элемент из второго. ";
    private static readonly string Suffix=" В таблице под каждой буквой, соответствующей величине, укажите номер её возможного значения.";
    // Deliberately synthetic byte fixture; this method checks integrity, not PDF rendering.
    private static (PracticeSourceTableCaptureProof.Scope S,byte[] C,byte[] R,byte[] T,byte[] P) Build(string mutation="")
    {
        byte[] pdf=Encoding.UTF8.GetBytes("%PDF-synthetic-fixture");
        string ph=PracticeSourceTableCaptureProof.Sha(pdf);
        string[][] cells=[["ВЕЛИЧИНЫ","ЗНАЧЕНИЯ"],["А) масса;","$1$ ) $10^{24}$ кг;"],["Б) время;","$2$ ) $10^{-27}$ с;"],
            ["В) объём;","$3$ ) $17{,}1$ м³;"],["Г) длина.","$4$ ) $2$ м."]];
        string original=Prefix+string.Join(" ",cells.SelectMany(x=>x))+Suffix;
        if(mutation=="wrong-header")cells[0][0]="ВЕЛИЧИНА";
        if(mutation=="swap-rows")(cells[1],cells[2])=(cells[2],cells[1]);
        if(mutation=="exponent")cells[1][1]="$1$ ) $1024$ кг;";
        if(mutation=="minus")cells[2][1]="$2$ ) $10^{27}$ с;";
        if(mutation=="unit")cells[3][1]="$3$ ) $17{,}1$ м;";
        if(mutation=="wrong-label")cells[4][1]="$2$ ) $2$ м.";
        if(mutation=="extra-cell")cells[4]=["Г) длина.","$4$ ) $2$ м.","extra"];
        var row=new Dictionary<string,object>{
            ["exam"]="ЕГЭ (базовый уровень)",["exportedAt"]=When,["number"]=2,["observedAt"]=When,["observedOrdinal"]=1,["rawBankBadge"]="ФИПИ",
            ["reexportPdfSha256"]=ph,["selectedFilter"]="Все банки",["sourceConditionLatex"]=original,["sourceFigureCount"]=0,
            ["sourceProof"]="user-visible hydrated card; exact structured table cells and full condition; PDF with solutions main method explanations off; TAS join still pending",
            ["sourceTables"]=new[]{cells},["sourceUrl"]="https://bank-zadach.ru/task/"+Id,["sourceUuid"]=Id,["subject"]="Математика",
            ["subtopic"]=Sub,["thematicUrl"]=Page,["topic"]="Размеры и единицы измерения"};
        if(mutation=="extra-field")row["expectedPdfSha256"]=ph;
        if(mutation=="wrong-href")row["sourceUrl"]="https://bank-zadach.ru/task/00000000-0000-4000-8000-000000000009";
        if(mutation=="wrong-badge")row["rawBankBadge"]="Профиматика";
        if(mutation=="ordinal")row["observedOrdinal"]=2;
        if(mutation=="figure")row["sourceFigureCount"]=1;
        string json=JsonSerializer.Serialize(row);
        if(mutation=="duplicate-field")json=json[..^1]+",\"rawBankBadge\":\"ФИПИ\"}";
        byte[] capture=Encoding.UTF8.GetBytes(json+"\n");
        string cp="1\t"+Id+"\t"+original;
        string tp="1|"+Id+"|масса;|$10^{24}$ кг;|время;|$10^{-27}$ с;|объём;|$17{,}1$ м³;|длина.|$2$ м.";
        byte[] compact=Encoding.UTF8.GetBytes(tp+(mutation=="compact"?"x":"")+"\n");
        var receipt=new Dictionary<string,object>{
            ["source"]=Page,["sourceCardsObserved"]=1,["distinctSourceUuids"]=1,["selectedFilter"]="Все банки",
            ["rawBadges"]=new Dictionary<string,int>{{"ФИПИ",1}},["conditionFigures"]=0,["structuredTablesPerCondition"]=1,
            ["observedAt"]=When,["downloadedAt"]=When,["pdfSha256"]=ph,["pdfPages"]=1,["pdfHashMatchesHistorical"]=true,
            ["pdfOptions"]="С решениями; Основной способ; Включить пояснения OFF",
            ["uiConditionWithRawRenderedTexFNV1a32"]=PracticeSourceTableCaptureProof.Fnv(cp),["uiConditionPacketCharacters"]=cp.Length,
            ["compactTablePacketFNV1a32"]=PracticeSourceTableCaptureProof.Fnv(tp),["manifestSha256"]=PracticeSourceTableCaptureProof.Sha(capture),
            ["caveat"]="Source evidence only, not matched TAS IDs, private source answer/solution keys not read from cards, independent PDF table and solution verification pending."};
        if(mutation=="fnv")receipt["compactTablePacketFNV1a32"]="00000000";
        if(mutation=="length")receipt["uiConditionPacketCharacters"]=cp.Length+1;
        if(mutation=="receipt-count")receipt["sourceCardsObserved"]=2;
        byte[] rb=JsonSerializer.SerializeToUtf8Bytes(receipt);
        return (new(Page,Sub,1,When,When,PracticeSourceTableCaptureProof.Sha(capture),PracticeSourceTableCaptureProof.Sha(rb),
            PracticeSourceTableCaptureProof.Sha(compact),ph),capture,rb,compact,pdf);
    }
    [Fact]
    public void Preserves_Ordered_Exponent_And_Unit_Tokens()
    {
        var f=Build();
        var row=Assert.Single(PracticeSourceTableCaptureProof.Validate(f.S,f.C,f.R,f.T,f.P));
        Assert.Equal(5,row.OrderedCells.Length);
        Assert.Equal("$1$ ) $10^{24}$ кг;",row.OrderedCells[1][1]);
        Assert.Equal("$2$ ) $10^{-27}$ с;",row.OrderedCells[2][1]);
        Assert.Equal("$3$ ) $17{,}1$ м³;",row.OrderedCells[3][1]);
    }
    [Theory]
    [InlineData("wrong-header")][InlineData("swap-rows")][InlineData("exponent")][InlineData("minus")][InlineData("unit")]
    [InlineData("wrong-label")][InlineData("extra-cell")][InlineData("extra-field")][InlineData("wrong-href")]
    [InlineData("wrong-badge")][InlineData("ordinal")][InlineData("figure")][InlineData("duplicate-field")][InlineData("compact")]
    [InlineData("fnv")][InlineData("length")][InlineData("receipt-count")]
    public void Rejects_Changed_Structural_Proof_Even_If_Hashes_Recalculated(string change)
    {
        var f=Build(change);
        Assert.Throws<FormatException>(()=>PracticeSourceTableCaptureProof.Validate(f.S,f.C,f.R,f.T,f.P));
    }
    [Fact]
    public void Rejects_Changed_Pdf_Against_Trusted_Scope()
    {
        var f=Build();
        Assert.Throws<FormatException>(()=>PracticeSourceTableCaptureProof.Validate(f.S,f.C,f.R,f.T,Encoding.UTF8.GetBytes("%PDF-changed")));
    }
}
