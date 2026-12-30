using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticePdfSourceAttributionTests
{
    internal static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
    internal static readonly byte[] SourcePdf=PracticeFilteredPdfProofTests.Original;
    internal static readonly string SourceSha=PracticeFilteredPdfProofTests.Hash(SourcePdf),HistoricalSha=SourceSha;
    internal const string Page=PracticeFilteredPdfProofTests.Page,Provider="bank-zadach-pdf",Time="2026-12-29T00:00:00Z",Bank="qa-attribution-fipi";
    internal static string Source(int n)=>"pdf:"+HistoricalSha+":"+n;
    internal static string Text(int n)=>"Synthetic banking attribution statement "+n+".";
    internal static string UUID(int n)=>"00000000-0000-4000-8000-"+n.ToString("D12",System.Globalization.CultureInfo.InvariantCulture);
    private static string Hash(byte[] bytes)=>PracticeFilteredPdfProofTests.Hash(bytes);
    internal static byte[] Zip(Guid workspace,string snapshot,string[] digests,int count=100,bool duplicate=false,bool media=false,bool mcko=false,bool privateClaim=false,bool crossHash=false,bool crossOrdinal=false,bool multipleBadges=false,bool joinedInline=false)
    {
        var texts=Enumerable.Range(1,count).Select(n=>duplicate&&n==2?Text(1):Text(n)).ToArray();
        var witness=JsonSerializer.SerializeToUtf8Bytes(new PracticeBankMetadataBackfill.AttributionWitness("tas-attribution-pdf-statement-corpus-v1",SourceSha,count,
            texts.Select((t,i)=>new PracticeBankMetadataBackfill.AttributionWitnessRow(i+1,t)).ToArray()),Json);
        var capture=Encoding.UTF8.GetBytes(string.Join("\n",texts.Select((t,i)=>JsonSerializer.Serialize(new{sourceUuid=UUID(i+1),sourceUrl="https://bank-zadach.ru/task/"+UUID(i+1),
            thematicUrl=Page,selectedFilter="Все банки",observedAt=Time,observedOrdinal=i+1,historicalPdfSha256=HistoricalSha,reexportPdfSha256=SourceSha,
            exam="ЕГЭ (базовый уровень)",subject="Математика",number=21,topic="QA",subtopic="",sourceFigureCount=media&&i==0?1:0,
            rawBankBadge=mcko&&i==0?"МЦКО":"ФИПИ",rawBankBadgeTokens=multipleBadges&&i==0?new[]{"ФИПИ","Профиматика"}:null,sourceConditionLatex=joinedInline&&i==0?t.Replace("1.","1$2$."):t},Json)))+"\n");
        var ch=Hash(capture);var wh=Hash(witness);var cf="captures/"+ch+".jsonl";var wf="captures/"+wh+".json";var pf="pdfs/"+SourceSha+".pdf";
        var entries=digests.Select((d,i)=>{
            int n=i+1;var source=Source(n);var id=PracticeImport.StableId(workspace,Provider,"task",source);
            var statement=JsonSerializer.SerializeToElement(new[]{new{type="text",text=texts[i]}},Json);
            var proof=new PracticeBankMetadataBackfill.PdfAttributionProof(HistoricalSha,n,pf,crossHash?new string('c',64):SourceSha,crossOrdinal&&n==1?2:n,count,wf,wh,Page,Time,
                "ЕГЭ (базовый уровень)","Математика",21,"QA","",PracticeAliasFingerprintV1.Statement(statement).StatementExactDigest);
            var checks=new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true);
            if(privateClaim)checks.Add("answer",true);
            var review=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",workspace,id,Provider,source,1,d,UUID(n),
                "reviewed-source-attribution-only-v1","ФИПИ",Bank,"https://bank-zadach.ru/task/"+UUID(n),null,"synthetic reviewer A","synthetic reviewer B",
                cf,ch,"source-attribution-only-reviewed",Checks:checks,EvidencePageUrl:Page,Attribution:proof);
            var evidence=JsonSerializer.SerializeToUtf8Bytes(review,Json);var eh=Hash(evidence);var ef="evidence/"+eh+".json";
            return (new PracticeBankMetadataBackfill.Entry(id,Provider,source,1,d,[new(Bank,"ФИПИ",ef,eh)]),
                new Dictionary<string,byte[]>{{cf,capture},{wf,witness},{pf,SourcePdf},{ef,evidence}});
        }).ToArray();
        return PracticeFilteredPdfProofTests.Zip(workspace,snapshot,entries);
    }
    internal const string StructuralPrompt="Найдите значение выражения.";
    internal static string StructuralCurrentMath(int n)=>@"\dfrac{"+n+"}{2}";
    internal static byte[] ZipStructural(Guid workspace,string snapshot,string[] digests,bool differentStructure=false,bool invalidSource=false,string? compatibleMode=null)
    {
        int count=digests.Length;var options=new JsonSerializerOptions(JsonSerializerDefaults.Web);
        string SourceMath(int n)=>@"\frac{"+(differentStructure&&n==1?n+1000:n)+"}{2}";
        JsonElement Blocks(string latex)=>JsonSerializer.SerializeToElement(new object[]{new{type="text",text=StructuralPrompt},new{type="math",latex,display=true}},options);
        var witness=JsonSerializer.SerializeToUtf8Bytes(new PracticeBankMetadataBackfill.AttributionWitness("tas-attribution-pdf-statement-corpus-v1",SourceSha,count,
            Enumerable.Range(1,count).Select(n=>new PracticeBankMetadataBackfill.AttributionWitnessRow(n,null,Blocks(SourceMath(n)))).ToArray()),options);
        var raw=Encoding.UTF8.GetBytes(string.Join("\n",Enumerable.Range(1,count).Select(n=>JsonSerializer.Serialize(new{track="ege_math_base",exam="ЕГЭ (базовый уровень)",subject="Математика",number=16,topic="QA",subtopic="",
            sourceUrl="https://bank-zadach.ru/task/"+UUID(n),sourceUuid=UUID(n),thematicUrl=Page,observedOrdinal=n,rawBankBadge="ФИПИ",
            rawBankBadgeStatus="observed from fully hydrated card",sourceConditionLatex="Найдите значение выражения $"+(invalidSource&&n==1?@"\frac{99}{2}":SourceMath(n))+"$.",
            sourceFigureAlt=(string?)null,figureBytesVerified=(bool?)null,selectedBank=(string?)null,expectedPdfSha256=SourceSha,reexportPdfSha256=SourceSha,
            observedUtc=Time,observationStartUtc=Time,evidenceStatus="exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; never ordinal"},options)))+"\n");
        var ch=Hash(raw);var wh=Hash(witness);var pf="pdfs/"+SourceSha+".pdf";var wf="captures/"+wh+".json";var cf="captures/"+ch+".jsonl";
        var entries=digests.Select((d,i)=>{
            int n=i+1;var source=Source(n);var id=PracticeImport.StableId(workspace,Provider,"task",source);
            var p=new PracticeBankMetadataBackfill.PdfAttributionProof(SourceSha,n,pf,SourceSha,n,count,wf,wh,Page,Time,"ЕГЭ (базовый уровень)","Математика",16,"QA","",
                PracticeAliasFingerprintV1.Statement(Blocks(StructuralCurrentMath(n))).StatementExactDigest,"exact-structural-math-v1",StatementStructureDigest:PracticeMathStructureV1.Digest(StructuralPrompt,SourceMath(n),16),CompatibleCorpusMode:compatibleMode);
            var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",workspace,id,Provider,source,1,d,UUID(n),"reviewed-source-attribution-only-v1","ФИПИ",Bank,"https://bank-zadach.ru/task/"+UUID(n),null,"review A","review B",cf,ch,"source-attribution-only-reviewed",
                Checks:new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:Page,Attribution:p);
            var eb=JsonSerializer.SerializeToUtf8Bytes(e,Json);var eh=Hash(eb);var ef="evidence/"+eh+".json";
            return (new PracticeBankMetadataBackfill.Entry(id,Provider,source,1,d,[new(Bank,"ФИПИ",ef,eh)]),new Dictionary<string,byte[]>{{ef,eb},{cf,raw},{wf,witness},{pf,SourcePdf}});
        }).ToArray();
        return PracticeFilteredPdfProofTests.Zip(workspace,snapshot,entries);
    }
    [Fact]
    public async Task StructuralSourceCorpusRequiresCompleteSourceAndPdfStructure()
    {
        var w=Guid.NewGuid();var hashes=Enumerable.Repeat(new string('a',64),100).ToArray();
        Assert.Equal(100,(await Load(ZipStructural(w,"qa-source-structure",hashes))).Manifest.Entries.Length);
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(ZipStructural(w,"qa-source-structure-bad",hashes,invalidSource:true)));
    }
    [Fact]
    public async Task StructuralCompatibilityPreservesImmutableCorpusReceipt()
    {
        var w=Guid.NewGuid();var hashes=new[]{new string('a',64),new string('b',64)};
        var archive=await Load(ZipStructural(w,"qa-source-compatibility",hashes,compatibleMode:"exact-literal-typed-math-v1"));
        foreach(var e in archive.Evidence.Values.SelectMany(x=>x))
        {
            var old=e with{Attribution=e.Attribution! with{CorpusMode="exact-literal-typed-math-v1",StatementStructureDigest=null,CompatibleCorpusMode=null}};
            Assert.Equal(PracticeBankMetadataBackfill.AttributionCorpusDigest(old),PracticeBankMetadataBackfill.AttributionCorpusDigest(e));
            var changed=e with{Attribution=e.Attribution! with{WitnessSha256=new string('d',64)}};
            Assert.NotEqual(PracticeBankMetadataBackfill.AttributionCorpusDigest(old),PracticeBankMetadataBackfill.AttributionCorpusDigest(changed));
        }
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(ZipStructural(w,"qa-source-compatibility-invalid",hashes,compatibleMode:"exact-power-display-v1")));
    }
    internal const string ProfBank="qa-attribution-profimatika";
    internal static byte[] ZipHydrated(Guid workspace,string snapshot,string[] digests,int? selectedOnly=null,
        bool wrongBadge=false,bool wrongUuid=false,bool wrongOrdinal=false,bool wrongStatementHash=false,bool badBase64=false,
        bool wrongDecodedHash=false,bool duplicate=false,bool missingCard=false,bool wrongTime=false,bool figure=false,bool wrongSourceRef=false)
    {
        int count=digests.Length;var options=new JsonSerializerOptions(JsonSerializerDefaults.Web);
        string Condition(int n)=>duplicate&&n==count?Text(n-1):Text(n);
        string Badge(int pdfOrdinal)=>pdfOrdinal%2==0?"ФИПИ":"Профиматика";
        string BankId(int pdfOrdinal)=>pdfOrdinal%2==0?Bank:ProfBank;
        string ObservedId(int pdfOrdinal)=>UUID(count-pdfOrdinal+1);
        var witness=JsonSerializer.SerializeToUtf8Bytes(new PracticeBankMetadataBackfill.AttributionWitness("tas-attribution-pdf-statement-corpus-v1",SourceSha,count,
            Enumerable.Range(1,count).Select(n=>new PracticeBankMetadataBackfill.AttributionWitnessRow(n,null,JsonSerializer.SerializeToElement(new[]{new{type="text",text=Condition(n)}},options))).ToArray()),options);
        const string exported="2026-12-29T00:01:00Z";var map=new byte[count*50];
        var cards=Enumerable.Range(1,count).Select(observed=>{
            int pdfOrdinal=count-observed+1;int offset=(observed-1)*50;
            map[offset]=(byte)(wrongOrdinal&&observed==1?2:observed);
            map[offset+1]=(byte)(Badge(pdfOrdinal)=="ФИПИ"?1:0);
            if(wrongBadge&&observed==1)map[offset+1]^=1;
            var uuid=ObservedId(pdfOrdinal);Convert.FromHexString((wrongUuid&&observed==1?UUID(count+1):uuid).Replace("-","",StringComparison.Ordinal)).CopyTo(map,offset+2);
            var statementHash=Hash(Encoding.UTF8.GetBytes(wrongStatementHash&&observed==1?"Altered text":Condition(pdfOrdinal)));
            Convert.FromHexString(statementHash).CopyTo(map,offset+18);
            return JsonSerializer.Serialize(new{observedOrdinal=observed,sourceUuid=uuid,sourceUrl="https://bank-zadach.ru/task/"+uuid,topic="QA",subtopic="",number=21,
                exam="ЕГЭ (базовый уровень)",subject="Математика",thematicUrl=Page,selectedFilter="Все банки",rawBankBadge=Badge(pdfOrdinal),sourceCondition=Condition(pdfOrdinal),
                sourceFigureCount=figure&&observed==1?1:0,observedAt=wrongTime&&observed==1?exported:Time,exportedAt=exported,reexportPdfSha256=SourceSha,
                sourceProof="user-visible hydrated card; full exact normalized condition; PDF exported with solutions, main method, explanations off; TAS join still pending"},options);
        }).ToArray();
        var raw=Encoding.UTF8.GetBytes(string.Join("\n",missingCard?cards[..^1]:cards)+"\n");
        var rawMapBase64=Convert.ToBase64String(map)+(badBase64?"\n\n":"\n");
        var receipt=JsonSerializer.SerializeToUtf8Bytes(new{schema="tas-hydrated-compact-map-v1",observedCount=count,thematicUrl=Page,exam="ЕГЭ (базовый уровень)",subject="Математика",
            number=21,topic="QA",subtopic="",selectedFilter="Все банки",figureCount=0,observedCompletedUtc=Time,exportedUtc=exported,sourcePdfSha256=SourceSha,
            rawMapBase64,rawMapSha256=Hash(Encoding.UTF8.GetBytes(rawMapBase64)),decodedMapSha256=wrongDecodedHash?new string('c',64):Hash(map)},options);
        var ch=Hash(raw);var wh=Hash(witness);var rh=Hash(receipt);var pf="pdfs/"+SourceSha+".pdf";var wf="captures/"+wh+".json";var cf="captures/"+ch+".jsonl";var rf="captures/"+rh+".json";
        var entries=digests.Select((d,i)=>(d,i)).Where(x=>selectedOnly is null||selectedOnly==x.i+1).Select(a=>{
            int n=a.i+1;var source=Source(n);var id=PracticeImport.StableId(workspace,Provider,"task",source);
            var statement=JsonSerializer.SerializeToElement(new[]{new{type="text",text=Condition(n)}},options);
            var p=new PracticeBankMetadataBackfill.PdfAttributionProof(SourceSha,n,pf,SourceSha,n,count,wf,wh,Page,Time,"ЕГЭ (базовый уровень)","Математика",21,"QA","",
                PracticeAliasFingerprintV1.Statement(statement).StatementExactDigest,"exact-hydrated-plain-text-v1",rf,rh);
            var uuid=wrongSourceRef?UUID(n):ObservedId(n);
            var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",workspace,id,Provider,source,1,a.d,uuid,"reviewed-source-attribution-only-v1",Badge(n),BankId(n),"https://bank-zadach.ru/task/"+uuid,null,"review A","review B",cf,ch,"source-attribution-only-reviewed",
                Checks:new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:Page,Attribution:p);
            var eb=JsonSerializer.SerializeToUtf8Bytes(e,Json);var eh=Hash(eb);var ef="evidence/"+eh+".json";
            return (new PracticeBankMetadataBackfill.Entry(id,Provider,source,1,a.d,[new(BankId(n),Badge(n),ef,eh)]),new Dictionary<string,byte[]>{{ef,eb},{cf,raw},{wf,witness},{rf,receipt},{pf,SourcePdf}});
        }).ToArray();
        return PracticeFilteredPdfProofTests.Zip(workspace,snapshot,entries);
    }
    [Fact]
    public async Task HydratedCompactMapBindsLiteralBadgeUuidStatementAndCompleteCorpus()
    {
        var w=Guid.NewGuid();var hashes=Enumerable.Repeat(new string('a',64),4).ToArray();
        var good=await Load(ZipHydrated(w,"qa-source-hydrated",hashes));
        Assert.Equal(4,good.Manifest.Entries.Length);
        Assert.Equal(2,good.Evidence.Values.SelectMany(x=>x).Count(x=>x.RawLabel=="Профиматика"));
        Assert.Equal(2,good.Evidence.Values.SelectMany(x=>x).Count(x=>x.RawLabel=="ФИПИ"));
        // Full duplicate-containing corpus accepted only with genuinely unique selected occurrence.
        Assert.Single((await Load(ZipHydrated(w,"qa-source-hydrated-unique",hashes,selectedOnly:1,duplicate:true))).Manifest.Entries);
        foreach(var bad in new[]{ZipHydrated(w,"qa-hydrated-badge",hashes,wrongBadge:true),ZipHydrated(w,"qa-hydrated-uuid",hashes,wrongUuid:true),
            ZipHydrated(w,"qa-hydrated-order",hashes,wrongOrdinal:true),ZipHydrated(w,"qa-hydrated-statement",hashes,wrongStatementHash:true),
            ZipHydrated(w,"qa-hydrated-base64",hashes,badBase64:true),ZipHydrated(w,"qa-hydrated-map-hash",hashes,wrongDecodedHash:true),
            ZipHydrated(w,"qa-hydrated-missing",hashes,missingCard:true),ZipHydrated(w,"qa-hydrated-time",hashes,wrongTime:true),
            ZipHydrated(w,"qa-hydrated-media",hashes,figure:true),ZipHydrated(w,"qa-hydrated-ordinaljoin",hashes,wrongSourceRef:true),
            ZipHydrated(w,"qa-hydrated-duplicate",hashes,selectedOnly:3,duplicate:true)})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(bad));
    }
    private static byte[] ZipNativeSelection(Guid workspace,string tamper="")
    {
        const int count=136; const string topic="Выбор оптимального варианта",subtopic="Подбор набора по нескольким условиям",exported="2026-12-29T00:01:00Z";
        var options=new JsonSerializerOptions(JsonSerializerDefaults.Web);
        byte[] BytesOf(object o)=>JsonSerializer.SerializeToUtf8Bytes(o,options);
        object Artifact(byte[] b)=>new{sha256=Hash(b),base64=Convert.ToBase64String(b)};
        byte[] Map(byte[] b)=>Encoding.UTF8.GetBytes(Convert.ToBase64String(b)+"\n");
        string Badge(int n)=>n%2==0?"ФИПИ":"Профиматика";
        int PdfOrdinal(int observed)=>count+1-observed;
        int Observed(int pdf)=>count+1-pdf;
        int[] held=[8,67,73];
        string Uuid(int n)=>UUID(n);
        string PathId(int n)=>UUID(n+200);
        string DownloadId(int n)=>UUID(n+400);
        string Path(int n)=>"/api/v1/task-images/"+PathId(n)+"/original.svg?v=123456789abc";
        byte[] Svg(int n)=>Encoding.UTF8.GetBytes("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100\" height=\"100\"><text>"+n+"</text></svg>");
        string[] Prose(int n)=>["Условие "+(tamper=="canonical-duplicate"&&n==2?1:n)+" представлено в таблице.","Выберите варианты до 1000 рублей."];
        string[][] Table()=>[["Номер экскурсии","Посещаемые объекты","Стоимость (руб.)"],..Enumerable.Range(1,6).Select(i=>new[]{i.ToString(),"Объект "+i,"100"})];
        JsonElement Blocks(int n)=>JsonSerializer.SerializeToElement(new[]{new{type="text",text=Prose(n)[0]}}.Concat(Enumerable.Range(1,6).Select(i=>new{type="text",text="Экскурсия №"+i+": Объект "+i+" — 100 руб."+(n%2==0?" ":"")+(tamper=="mixed-space"&&n==1&&i==1?" ":"")})).Append(new{type="text",text=Prose(n)[1]}),options);
        var pathMap=new byte[count*16];var pdfMap=new byte[count];var cards=new List<string>();var svgManifest=new List<string>();var vectors=new List<object[]>();
        for(int o=1;o<=count;o++)
        {
            int n=PdfOrdinal(o);Convert.FromHexString(DownloadId(o).Replace("-","",StringComparison.Ordinal)).CopyTo(pathMap,(o-1)*16);
            if(n is not (67 or 73)){pdfMap[n-1]=(byte)o;vectors.Add([o,n,tamper=="vector-error"&&n==1?0.001:0.0001,Hash(Svg(o)),Badge(n)]);}
            cards.Add(JsonSerializer.Serialize(new{observedOrdinal=o,sourceUuid=Uuid(o),sourceUrl="https://bank-zadach.ru/task/"+Uuid(o),topic,subtopic,number=6,
                exam="ЕГЭ (базовый уровень)",subject="Математика",thematicUrl=Page,selectedFilter="Все банки",rawBankBadge=Badge(n),sourceConditionLatex=tamper=="prose"&&n==1?"Изменённое условие.":string.Join(" ",Prose(n)),
                sourceFigureCount=1,sourceFigureMetadata=new[]{new{src=Path(o),alt="Synthetic figure",naturalWidth=100,naturalHeight=100,loaded=true,mediaPayloadVerified=tamper=="false-claim"&&n==1}},
                observedAt=Time,exportedAt=exported,reexportPdfSha256=SourceSha,sourceProof="user-visible hydrated card; exact full stem and source image metadata only, source SVG content NOT captured or matched; PDF exported with solutions, main method, explanations off; TAS join must be held pending independent media proof"},options));
            svgManifest.Add(JsonSerializer.Serialize(new{observedOrdinal=o,sourceUuid=Uuid(o),rawBankBadge=tamper=="badge"&&n==1?"ФИПИ":Badge(n),observedSrc=tamper=="source-path"&&n==1?Path(o-1):Path(o),
                downloadFileUuid=tamper=="download-id"&&n==1?DownloadId(o-1):DownloadId(o),svgSha256=Hash(Svg(o)),svgBytes=Svg(o).Length},options));
        }
        if(tamper=="map")pdfMap[0]=1;
        if(tamper=="path-map")pathMap[0]^=1;
        var raw=Encoding.UTF8.GetBytes(string.Join("\n",cards)+"\n");var svgRaw=Encoding.UTF8.GetBytes(string.Join("\n",svgManifest)+"\n");
        var vectorRaw=BytesOf(vectors);var tables=BytesOf(Enumerable.Range(1,count).Select(n=>new{ordinal=n,conditionLines=Prose(n),table=Table()}).ToArray());
        var labels=Table().SelectMany(r=>r).Distinct(StringComparer.Ordinal).ToList();
        while(labels.Count<290)labels.Add("unused "+labels.Count);
        var cells=Table().Select(r=>r.Select(c=>new[]{labels.IndexOf(c)}).ToArray()).ToArray();
        if(tamper=="cell")cells[1][1][0]=labels.IndexOf("Объект 2");
        var vectorCells=BytesOf(new{pages=Enumerable.Range(1,count).Select(n=>new{page=n,gridX=new[]{1,2,3,4},gridY=Enumerable.Range(1,8).ToArray(),cells}).ToArray(),
            groups=Enumerable.Range(0,290).Select(n=>new{page=1,cell=new[]{0,0},bbox=new[]{1,1,2,2},ratio=1,count=1}).ToArray()});
        var labelsBytes=Encoding.UTF8.GetBytes(string.Join("\n",labels)+"\n");
        var rows=Enumerable.Range(1,count).Select(n=>{
            int o=Observed(n);var blocks=Blocks(n);var fingerprint=PracticeAliasFingerprintV1.Statement(blocks);var source=Source(n);
            var result=new Dictionary<string,object?>{{"ordinal",n},{"conditionLines",Prose(n)},{"table",Table()},{"blocks",blocks},
                {"statementExactDigest",fingerprint.StatementExactDigest},{"readingCandidateDigest",fingerprint.ReadingCandidateDigest},
                {"source",n is 67 or 73?null:new{observedOrdinal=o,sourceUuid=Uuid(o),sourceUrl="https://bank-zadach.ru/task/"+Uuid(o),rawBankBadge=Badge(n),
                    svgSha256=Hash(Svg(o)),normalizedVectorRelativeError=0.0001}},{"status",held.Contains(n)?"HELD_NOT_SELECTED":"PUBLIC_NATIVE_EXACT_SOURCE_MATCH"}};
            if(!held.Contains(n))result.Add("current",new{taskId=PracticeImport.StableId(workspace,Provider,"task",source),expectedRevision=1,expectedDigest=new string('a',64),sourceId=source});
            return result;
        }).ToArray();
        var witness=BytesOf(new{schema="tas-native-selection-source-witness-v1",sourcePdfSha256=SourceSha,count,selected=133,heldPdfOrdinals=held,
            bankCounts=Enumerable.Range(1,count).Where(n=>!held.Contains(n)).GroupBy(Badge).ToDictionary(g=>g.Key,g=>g.Count()),sourceCaptureSha256=Hash(raw),sourceSvgManifestSha256=Hash(svgRaw),
            vectorProofSha256=Hash(vectorRaw),pdfTableExtractionSha256=Hash(tables),vectorCellsSha256=Hash(vectorCells),cellLabelsSha256=Hash(labelsBytes),
            status="SOURCE_ONLY_NATIVE_PUBLIC_EXACT_REGISTRY_NOT_VALIDATED_NO_PRIVATE_QA",rows});
        var old=BytesOf(new{source=Page,sourceCardsObserved=count,distinctSourceUuids=count,selectedFilter="Все банки",rawBadges=Enumerable.Range(1,count).GroupBy(Badge).ToDictionary(g=>g.Key,g=>g.Count()),
            conditionFigures=count,loadedConditionFigures=count,figureFormat="SVG visible HTML image src; actual media payload not captured/verified; no native HTML table",
            observedAt=Time,downloadedAt=exported,pdfSha256=SourceSha,pdfPages=count,pdfHashMatchesHistorical=true,pdfOptions="С решениями; Основной способ; Включить пояснения OFF",
            uiConditionWithRawRenderedTexFNV1a32="00000000",uiConditionPacketCharacters=1,visibleImageMetadataPacketFNV1a32="00000000",visibleImageMetadataPacketCharacters=1,manifestSha256=Hash(raw),
            caveat="HELD: source stems and visible image metadata only, image contents not captured nor matched; media-dependent source identity cannot be asserted, ordinal and filter alone forbidden. Independent PDF/SVG linking and current TAS CAS pending."});
        var receipt=BytesOf(new{schema="tas-native-selection-source-receipt-v1",originalObservation=Artifact(old),svgManifest=Artifact(svgRaw),observedPathMap=Artifact(Map(pathMap)),
            pdfUiMap=Artifact(Map(pdfMap)),vectorProof=Artifact(vectorRaw),pdfTables=Artifact(tables),vectorCells=Artifact(vectorCells),cellLabels=Artifact(labelsBytes)});
        int target=tamper=="held"?8:1;int observed=Observed(target);var sourceId=Source(target);var task=PracticeImport.StableId(workspace,Provider,"task",sourceId);
        var svg=BytesOf(new{schema="tas-native-source-svg-v1",svgSha256=Hash(Svg(observed)),base64=Convert.ToBase64String(Svg(tamper=="svg-bytes"?observed-1:observed))});
        string cf="captures/"+Hash(raw)+".jsonl",wf="captures/"+Hash(witness)+".json",rf="captures/"+Hash(receipt)+".json",sf="captures/"+Hash(svg)+".json",pf="pdfs/"+SourceSha+".pdf";
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(SourceSha,target,pf,SourceSha,target,count,wf,Hash(witness),Page,Time,"ЕГЭ (базовый уровень)","Математика",6,topic,subtopic,
            PracticeAliasFingerprintV1.Statement(Blocks(target)).StatementExactDigest,"exact-native-selection-table-v1",rf,Hash(receipt),NativeSelection:new(sf,Hash(svg)));
        var badge=Badge(target);var bank=badge=="ФИПИ"?Bank:ProfBank;
        var review=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",workspace,task,Provider,sourceId,1,new string('a',64),Uuid(observed),
            "reviewed-source-attribution-only-v1",badge,bank,"https://bank-zadach.ru/task/"+Uuid(observed),null,"review A","review B",cf,Hash(raw),"source-attribution-only-reviewed",
            Checks:new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:Page,Attribution:p);
        var ev=BytesOf(review);var ef="evidence/"+Hash(ev)+".json";
        return PracticeFilteredPdfProofTests.Zip(workspace,"qa-native-selection",[(new PracticeBankMetadataBackfill.Entry(task,Provider,sourceId,1,new string('a',64),[new(bank,badge,ef,Hash(ev))]),
            new Dictionary<string,byte[]>{{cf,raw},{wf,witness},{rf,receipt},{sf,svg},{pf,SourcePdf},{ef,ev}})]);
    }
    [Fact]
    public async Task NativeSelectionSourceProofChecksFullCorpusAndSelectedInertSvg()
    {
        var w=Guid.NewGuid();
        // Generic semantic validation is directly exercised with synthetic data.
        // The real owner endpoint must reject it because it is not the fixed,
        // independently reviewed source corpus; no HTTP test bypass exists.
        async Task Validate(byte[] zip)
        {
            var dir=Directory.CreateTempSubdirectory("qa-native-selection-");
            try
            {
                using var input=new MemoryStream(zip);
                using var archive=new System.IO.Compression.ZipArchive(input);
                foreach(var e in archive.Entries)
                {
                    var path=System.IO.Path.Combine(dir.FullName,e.FullName);
                    Directory.CreateDirectory(System.IO.Path.GetDirectoryName(path)!);
                    using var target=File.Create(path);using var source=e.Open();source.CopyTo(target);
                }
                byte[] Read(string path)=>File.ReadAllBytes(System.IO.Path.Combine(dir.FullName,path));
                var manifest=JsonSerializer.Deserialize<PracticeBankMetadataBackfill.Manifest>(Read("manifest.json"),Json)!;
                var entry=Assert.Single(manifest.Entries);
                var evidence=JsonSerializer.Deserialize<PracticeBankMetadataBackfill.Evidence>(Read(Assert.Single(entry.Memberships).EvidenceFile),Json)!;
                var p=evidence.Attribution!;
                var corpus=PracticeBankMetadataBackfill.ValidateNativeSelectionCorpus(p,evidence,Read(evidence.CaptureFile),
                    Read(p.WitnessFile),Read(p.ObservationFile!),CancellationToken.None);
                await PracticeBankMetadataBackfill.ValidateNativeSelectedSvgAsync(dir.FullName,entry,evidence,corpus,CancellationToken.None);
            }
            finally{dir.Delete(true);}
        }
        var good=ZipNativeSelection(w);await Validate(good);
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(good));
        foreach(var tamper in new[]{"mixed-space","vector-error","prose","false-claim","badge","map","path-map","cell","held","svg-bytes","canonical-duplicate","source-path","download-id"})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Validate(ZipNativeSelection(w,tamper)));
    }

    [Fact]
    public void NativeSelectionCompactMapBindsDownloadNotSourcePath()
    {
        const string download="12345678-9abc-4def-8012-3456789abcde",sourcePath="fedcba98-7654-4321-8012-3456789abcde";
        var network=Convert.FromHexString(download.Replace("-","",StringComparison.Ordinal));
        Assert.True(PracticeBankMetadataBackfill.NativeDownloadMapRowMatches(network,1,download));
        Assert.False(PracticeBankMetadataBackfill.NativeDownloadMapRowMatches(network,1,sourcePath));
        Assert.False(PracticeBankMetadataBackfill.NativeDownloadMapRowMatches(network,2,download));
        Assert.False(PracticeBankMetadataBackfill.NativeDownloadMapRowMatches(network[..15],1,download));
        Assert.False(PracticeBankMetadataBackfill.NativeDownloadMapRowMatches(Guid.Parse(download).ToByteArray(),1,download));
    }
    [Fact]
    public void NativeSelectionCurrentCanonicalKeyRecognizesOnlyUniformHistoricalSpaces()
    {
        JsonElement B(bool trailing,bool mixed=false)=>JsonSerializer.SerializeToElement(new[]{"Intro"}.Concat(Enumerable.Range(1,6).Select(n=>"Экскурсия №"+n+": Объект — 100 руб."+(trailing||mixed&&n==1?" ":""))).Append("Question").Select(text=>new{type="text",text}),Json);
        Assert.NotNull(PracticeBankMetadataBackfill.NativeCurrentCanonicalKey(B(false)));
        Assert.Equal(PracticeBankMetadataBackfill.NativeCurrentCanonicalKey(B(false)),PracticeBankMetadataBackfill.NativeCurrentCanonicalKey(B(true)));
        Assert.Null(PracticeBankMetadataBackfill.NativeCurrentCanonicalKey(B(false,true)));
    }
    private static async Task<PracticeBankMetadataBackfill.Loaded> Load(byte[] zip)
    {
        var dir=Directory.CreateTempSubdirectory("qa-attribution-");try{return await PracticeOwnerBankMetadataEndpoints.LoadZipAsync(zip,dir.FullName,CancellationToken.None);}finally{dir.Delete(true);}
    }
    [Fact]
    public async Task AttributionCorpusBatch100StrictClaimsAndBounds()
    {
        var w=Guid.NewGuid();var hashes=Enumerable.Repeat(new string('a',64),100).ToArray();
        Assert.Equal(100,(await Load(Zip(w,"qa-source-100",hashes))).Manifest.Entries.Length);
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"qa-too-many",Enumerable.Repeat(new string('a',64),101).ToArray(),101)));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"qa-duplicate",hashes,duplicate:true)));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"qa-media",hashes,media:true)));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"qa-mcko",hashes,mcko:true)));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"qa-private",hashes,privateClaim:true)));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"qa-cross-hash",hashes,crossHash:true)));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"qa-cross-ordinal",hashes,crossOrdinal:true)));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"qa-multiple-badges",hashes,multipleBadges:true)));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"qa-invalid-inline",hashes,joinedInline:true)));
    }
    [Fact]
    public async Task HomogeneousAttributionKeepsNoUuidAndExactReviewedMap()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var c=PracticeDirectPdfAliasProofTests.Current();
        var sd=PracticeAliasFingerprintV1.Statement(JsonSerializer.SerializeToElement(new[]{new{type="text",text="Synthetic condition"}},Json)).StatementExactDigest;
        (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Fixture(int ordinal,bool badBadge=false)=>
            PracticeHomogeneousPdfProofTests.Evidence(w,digest,1,c,ordinal,rawChange:badBadge?r=>r[0]["rawBankBadgeTokens"]=new[]{"ФИПИ","Профиматика"}:null,
                change:e=>{
                    var h=e.Homogeneous!;
                    return e with{Type="exact-pdf-source-attribution-v1",MatchKind="reviewed-source-attribution-only-v1",ReviewStatus="source-attribution-only-reviewed",
                        Homogeneous=null,Checks=new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true),
                        Attribution=new(h.OriginalPdfSha256,h.OriginalOrdinal,h.OriginalPdfFile,h.OriginalPdfSha256,h.OriginalOrdinal,h.OriginalExportCount,h.MapFile,h.MapSha256,
                            h.OriginalPageUrl,Time,c.Exam,c.Subject,c.Number,c.Topic,c.Subtopic,sd,"homogeneous-text-v1",h.ReceiptFile,h.ReceiptSha256)};
                });
        var valid=await PracticeDirectPdfAliasProofTests.Load(w,"qa-homogeneous-attribution",Fixture(1),Fixture(2));
        Assert.Equal(2,valid.Manifest.Entries.Length);
        Assert.All(valid.Evidence.Values.SelectMany(x=>x),e=>{Assert.Null(e.ObservedSourceId);Assert.Null(e.Homogeneous);Assert.NotNull(e.Attribution);});
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"qa-homogeneous-badge",Fixture(1,true)));
    }
    [Fact]
    public async Task DigitsAttributionPreservesLiteralSupplementalAnswerInstructionCount()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);
        var c=PracticeDirectPdfAliasProofTests.Current() with{
            Exam="ЕГЭ (базовый уровень)",Number=19,Topic="Числа и их свойства",Subtopic="Ограничения на цифры и делимость"};
        var statement=JsonSerializer.SerializeToElement(new[]{new{type="text",text="Synthetic condition"}},Json);
        var sd=PracticeAliasFingerprintV1.Statement(statement).StatementExactDigest;
        (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Fixture(int? total,bool missingFlag=false,bool wrongScope=false)
        {
            var content=wrongScope?c with{Number=18}:c;
            var old=PracticeHomogeneousPdfProofTests.Evidence(w,digest,1,content,rawChange:r=>{
                r[0]["explicitAnyValidAnswer"]=true;
                if(!missingFlag)r[1]["explicitAnyValidAnswer"]=false;
            });
            var member=old.Entry.Memberships[0];var e=JsonSerializer.Deserialize<PracticeBankMetadataBackfill.Evidence>(old.Files[member.EvidenceFile],Json)!;
            var h=e.Homogeneous!;var files=old.Files;
            var receipt=System.Text.Json.Nodes.JsonNode.Parse(files[h.ReceiptFile])!.AsObject();
            if(total is int n)receipt["explicitAnyValidAnswer"]=n;
            var rb=Encoding.UTF8.GetBytes(receipt.ToJsonString());var rh=Hash(rb);var rf="captures/"+rh+".json";
            files.Remove(h.ReceiptFile);files[rf]=rb;
            var map=System.Text.Json.Nodes.JsonNode.Parse(files[h.MapFile])!.AsObject();map["receiptSha256"]=rh;
            var mb=Encoding.UTF8.GetBytes(map.ToJsonString());var mh=Hash(mb);var mf="captures/"+mh+".json";
            files.Remove(h.MapFile);files[mf]=mb;
            e=e with{Type="exact-pdf-source-attribution-v1",MatchKind="reviewed-source-attribution-only-v1",ReviewStatus="source-attribution-only-reviewed",
                Homogeneous=null,Checks=new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true),
                Attribution=new(h.OriginalPdfSha256,h.OriginalOrdinal,h.OriginalPdfFile,h.OriginalPdfSha256,h.OriginalOrdinal,h.OriginalExportCount,mf,mh,
                    h.OriginalPageUrl,Time,content.Exam,content.Subject,content.Number,content.Topic,content.Subtopic,sd,"homogeneous-text-v1",rf,rh)};
            var eb=JsonSerializer.SerializeToUtf8Bytes(e,Json);var eh=Hash(eb);var ef="evidence/"+eh+".json";
            files.Remove(member.EvidenceFile);files[ef]=eb;
            return (old.Entry with{Memberships=[member with{EvidenceFile=ef,EvidenceSha256=eh}]},files);
        }
        var good=await PracticeDirectPdfAliasProofTests.Load(w,"qa-digits-supplement",Fixture(1));Assert.Single(good.Evidence);
        foreach(var invalid in new[]{Fixture(2),Fixture(null),Fixture(1,missingFlag:true),Fixture(1,wrongScope:true)})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"qa-digits-invalid",invalid));
    }
    [Fact]
    public async Task LegacyDirectNumericAcceptsOnlyExactWrappedNumericCorpus()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);
        (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Fixture(string rawCondition="Синтетическое число $0{,}25$.",string[]? badges=null,bool figure=false,bool invalidTimestamp=false)
        {
            var options=new JsonSerializerOptions(JsonSerializerDefaults.Web);
            const string text="Синтетическое число 0,25.";
            var statement=JsonSerializer.SerializeToElement(new[]{new{type="text",text}},options);
            var witness=JsonSerializer.SerializeToUtf8Bytes(new PracticeBankMetadataBackfill.AttributionWitness("tas-attribution-pdf-statement-corpus-v1",SourceSha,1,[new(1,text)]),options);
            var raw=Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new{track="ege_math_base",exam="ЕГЭ (базовый уровень)",subject="Математика",number=5,topic="Теория вероятностей",subtopic="QA",
                sourceUrl="https://bank-zadach.ru/task/"+UUID(1),sourceUuid=UUID(1),thematicUrl=Page,observedOrdinal=1,rawBankBadge="ФИПИ",
                rawBankBadgeTokens=badges??["ФИПИ"],rawBankBadgeStatus="observed from fully hydrated same card",sourceConditionLatex=rawCondition,
                sourceFigureAlt=figure?"Synthetic figure":(string?)null,figureBytesVerified=false,selectedBank=(string?)null,expectedPdfSha256=SourceSha,reexportPdfSha256=SourceSha,
                observedUtc=invalidTimestamp?"2026-12-28T00:00:00Z":Time,observationStartUtc=Time,evidenceStatus="exact verified PDF hash and rendered card condition; requires content match, never ordinal"},options)+"\n");
            var ch=Hash(raw);var wh=Hash(witness);var pf="pdfs/"+SourceSha+".pdf";var wf="captures/"+wh+".json";var cf="captures/"+ch+".jsonl";
            var p=new PracticeBankMetadataBackfill.PdfAttributionProof(SourceSha,1,pf,SourceSha,1,1,wf,wh,Page,Time,"ЕГЭ (базовый уровень)","Математика",5,"Теория вероятностей","QA",
                PracticeAliasFingerprintV1.Statement(statement).StatementExactDigest,"legacy-direct-numeric-v1");
            var source=Source(1);var id=PracticeImport.StableId(w,Provider,"task",source);
            var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",w,id,Provider,source,1,digest,UUID(1),"reviewed-source-attribution-only-v1","ФИПИ",Bank,"https://bank-zadach.ru/task/"+UUID(1),null,"review A","review B",cf,ch,"source-attribution-only-reviewed",
                Checks:new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:Page,Attribution:p);
            var eb=JsonSerializer.SerializeToUtf8Bytes(e,Json);var eh=Hash(eb);var ef="evidence/"+eh+".json";
            return (new(id,Provider,source,1,digest,[new(Bank,"ФИПИ",ef,eh)]),new(){{ef,eb},{cf,raw},{wf,witness},{pf,SourcePdf}});
        }
        Assert.Single((await PracticeDirectPdfAliasProofTests.Load(w,"qa-legacy-numeric",Fixture())).Evidence);
        foreach(var invalid in new[]{Fixture("Синтетическое число 0$25$."),Fixture("Синтетическое число $A$."),Fixture("Синтетическое число $0{,}25$ ."),
            Fixture(badges:["ФИПИ","Профиматика"]),Fixture(badges:[]),Fixture(figure:true),Fixture(invalidTimestamp:true)})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"qa-legacy-numeric-invalid",invalid));
    }
    [Fact]
    public async Task OrderedSourceAttributionStrictTypedCorpus()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);
        (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Fixture(bool math,bool old,string rawCondition,object[] blocks,
            bool badBadge=false,bool figure=false,bool badTime=false)
        {
            var options=new JsonSerializerOptions(JsonSerializerDefaults.Web);
            var statement=JsonSerializer.SerializeToElement(blocks,options);
            var witness=JsonSerializer.SerializeToUtf8Bytes(new PracticeBankMetadataBackfill.AttributionWitness("tas-attribution-pdf-statement-corpus-v1",SourceSha,1,[new(1,null,statement)]),options);
            var card=new Dictionary<string,object?>{
                ["track"]="ege_math_base",["exam"]="ЕГЭ (базовый уровень)",["subject"]="Математика",["number"]=16,["topic"]="QA",["subtopic"]="",
                ["sourceUrl"]="https://bank-zadach.ru/task/"+UUID(1),["sourceUuid"]=UUID(1),["thematicUrl"]=Page,["observedOrdinal"]=1,["rawBankBadge"]="ФИПИ",
                ["rawBankBadgeStatus"]=old?"observed from fully hydrated card":"observed from fully hydrated same card",["sourceConditionLatex"]=rawCondition,
                ["sourceFigureAlt"]=figure?"figure":null,["figureBytesVerified"]=old?null:false,["selectedBank"]=null,["expectedPdfSha256"]=SourceSha,["reexportPdfSha256"]=SourceSha,
                ["observedUtc"]=badTime?"2026-12-28T00:00:00Z":Time,["observationStartUtc"]=Time,
                ["evidenceStatus"]=old?"exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; never ordinal":"exact verified PDF hash and rendered card condition; requires content match, never ordinal"};
            if(!old)card["rawBankBadgeTokens"]=badBadge?new[]{"ФИПИ","СтатГрад"}:new[]{"ФИПИ"};
            var raw=Encoding.UTF8.GetBytes(JsonSerializer.Serialize(card,options)+"\n");
            var ch=Hash(raw);var wh=Hash(witness);var pf="pdfs/"+SourceSha+".pdf";var wf="captures/"+wh+".json";var cf="captures/"+ch+".jsonl";
            var p=new PracticeBankMetadataBackfill.PdfAttributionProof(SourceSha,1,pf,SourceSha,1,1,wf,wh,Page,Time,"ЕГЭ (базовый уровень)","Математика",16,"QA","",
                PracticeAliasFingerprintV1.Statement(statement).StatementExactDigest,math?"exact-literal-typed-math-v1":"exact-legacy-inline-text-v1");
            var source=Source(1);var id=PracticeImport.StableId(w,Provider,"task",source);
            var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",w,id,Provider,source,1,digest,UUID(1),"reviewed-source-attribution-only-v1","ФИПИ",Bank,"https://bank-zadach.ru/task/"+UUID(1),null,"review A","review B",cf,ch,"source-attribution-only-reviewed",
                Checks:new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:Page,Attribution:p);
            var eb=JsonSerializer.SerializeToUtf8Bytes(e,Json);var eh=Hash(eb);var ef="evidence/"+eh+".json";
            return (new(id,Provider,source,1,digest,[new(Bank,"ФИПИ",ef,eh)]),new(){{ef,eb},{cf,raw},{wf,witness},{pf,SourcePdf}});
        }
        const string src=@"Величины $A$, $B$, $A + 2$, $10\%$, $0{,}25$.";
        object[] text=[new{type="text",text="Величины A, B, A + 2, 10%, 0,25."}];
        const string tex=@"\frac{\sqrt{9}}{\log_{2}(4)}";
        object[] math=[new{type="text",text="Найдите значение выражения."},new{type="math",latex=tex,display=true}];
        foreach(var valid in new[]{Fixture(false,true,src,text),Fixture(false,false,src,text),Fixture(true,true,"Найдите значение выражения $"+tex+"$.",math)})
            Assert.Single((await PracticeDirectPdfAliasProofTests.Load(w,"qa-source-ordered",valid)).Evidence);
        foreach(var invalid in new[]{Fixture(false,false,src,text,badBadge:true),Fixture(false,true,src,text,figure:true),Fixture(false,true,src,text,badTime:true),
            Fixture(false,true,src.Replace("$A$","1$A$"),text),Fixture(false,true,src.Replace("$B$","$C$"),text),
            Fixture(true,true,"Найдите значение выражения $"+tex+"$.",math.Reverse().ToArray()),
            Fixture(true,true,"Найдите значение выражения $"+tex.Replace("9","8")+"$.",math),
            Fixture(true,true,"Найдите значение выражения $\\text{hidden}$.",[new{type="text",text="Найдите значение выражения."},new{type="math",latex="\\text{hidden}",display=true}]),
            Fixture(true,true,"Найдите значение выражения $([)]$.",[new{type="text",text="Найдите значение выражения."},new{type="math",latex="([)]",display=true}])})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"qa-source-ordered-invalid",invalid));
    }
    [Fact]
    public async Task HomogeneousArithmeticAttributionPreservesFormulaStructure()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);
        var c=PracticeDirectPdfAliasProofTests.Current() with{Exam="ЕГЭ (базовый уровень)",Number=14,Topic="QA",Subtopic=""};
        (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Fixture(string rawFormula,string native)
        {
            var sd=PracticeAliasFingerprintV1.Statement(JsonSerializer.SerializeToElement(new object[]{new{type="text",text="Найдите значение выражения."},new{type="math",latex=native,display=true}},Json)).StatementExactDigest;
            return PracticeHomogeneousPdfProofTests.Evidence(w,digest,1,c,condition:rawFormula,rawChange:r=>{
                foreach(var row in r){row["sourceCondition"]="Найдите значение выражения";row["normalizedKaTex"]=rawFormula;}
            },mapChange:m=>m with{PdfOccurrences=[new(1,"Найдите значение выражения",rawFormula),new(2,"Найдите значение выражения",rawFormula)]},
                change:e=>{
                    var h=e.Homogeneous!;
                    return e with{Type="exact-pdf-source-attribution-v1",MatchKind="reviewed-source-attribution-only-v1",ReviewStatus="source-attribution-only-reviewed",
                        Homogeneous=null,Checks=new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true),
                        Attribution=new(h.OriginalPdfSha256,h.OriginalOrdinal,h.OriginalPdfFile,h.OriginalPdfSha256,h.OriginalOrdinal,h.OriginalExportCount,h.MapFile,h.MapSha256,
                            h.OriginalPageUrl,Time,c.Exam,c.Subject,c.Number,c.Topic,c.Subtopic,sd,"homogeneous-literal-arithmetic-v1",h.ReceiptFile,h.ReceiptSha256)};
                });
        }
        Assert.Single((await PracticeDirectPdfAliasProofTests.Load(w,"qa-homogeneous-arithmetic",Fixture("[1/2]*3:4",@"\frac{1}{2}\cdot 3\div 4"))).Evidence);
        foreach(var invalid in new[]{Fixture("[1/2]*3:4",@"\frac{2}{1}\cdot 3\div 4"),Fixture("[1/2]/3",@"\frac{1}{2}/3"),Fixture(@"\text{hidden}",@"\text{hidden}")})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"qa-homogeneous-arithmetic-invalid",invalid));
    }
    [Fact]
    public async Task PowerAttributionExactSourceBlocksAndStrictObservation()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);
        (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Fixture(bool invalidObservation=false,bool invalidMath=false)
        {
            var options=new JsonSerializerOptions(JsonSerializerDefaults.Web);
            var latex=invalidMath?"\\text{hidden}":"3\\cdot 2";
            var block=JsonSerializer.SerializeToElement(new object[]{new{type="text",text="Найдите значение выражения."},new{type="math",latex,display=true}},options);
            var witness=JsonSerializer.SerializeToUtf8Bytes(new PracticeBankMetadataBackfill.AttributionWitness("tas-attribution-pdf-statement-corpus-v1",SourceSha,1,[new(1,null,block)]),options);
            var raw=Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new{track="ege_math_base",exam="ЕГЭ (базовый уровень)",number=16,topic="QA",subtopic="",sourceUrl="https://bank-zadach.ru/task/"+UUID(1),sourceUuid=UUID(1),
                thematicUrl=Page,observedOrdinal=1,rawBankBadge="ФИПИ",rawBankBadgeStatus="observed from fully hydrated card",sourceConditionLatex="Найдите значение выражения $"+latex+"$.",
                sourceFigureAlt=(string?)null,figureBytesVerified=(bool?)null,selectedBank=(string?)null,expectedPdfSha256=SourceSha,reexportPdfSha256=SourceSha,evidenceStatus="synthetic"},options)+"\n");
            var ch=Hash(raw);var wh=Hash(witness);
            var observation=JsonSerializer.SerializeToUtf8Bytes(new{sourceObservations=new[]{new{manifestSha256=ch,url=Page,filterDisplayed="Все банки",observationStartUtc=Time,
                count=invalidObservation?"wrong":(object)1,exam="ЕГЭ (базовый уровень)",subject="Математика",number=16,topic="QA",subtopic=""}}},options);
            var oh=Hash(observation);var pf="pdfs/"+SourceSha+".pdf";var wf="captures/"+wh+".json";var of="captures/"+oh+".json";var cf="captures/"+ch+".jsonl";
            var p=new PracticeBankMetadataBackfill.PdfAttributionProof(SourceSha,1,pf,SourceSha,1,1,wf,wh,Page,Time,"ЕГЭ (базовый уровень)","Математика",16,"QA","",
                PracticeAliasFingerprintV1.Statement(block).StatementExactDigest,"exact-power-display-v1",of,oh);
            var source=Source(1);var id=PracticeImport.StableId(w,Provider,"task",source);
            var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",w,id,Provider,source,1,digest,UUID(1),"reviewed-source-attribution-only-v1","ФИПИ",Bank,"https://bank-zadach.ru/task/"+UUID(1),null,"review A","review B",cf,ch,"source-attribution-only-reviewed",
                Checks:new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:Page,Attribution:p);
            var eb=JsonSerializer.SerializeToUtf8Bytes(e,Json);var eh=Hash(eb);var ef="evidence/"+eh+".json";
            return (new(id,Provider,source,1,digest,[new(Bank,"ФИПИ",ef,eh)]),new(){{ef,eb},{cf,raw},{wf,witness},{of,observation},{pf,SourcePdf}});
        }
        Assert.Single((await PracticeDirectPdfAliasProofTests.Load(w,"qa-power-attribution",Fixture())).Evidence);
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"qa-power-observation",Fixture(invalidObservation:true)));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"qa-power-math",Fixture(invalidMath:true)));
    }

}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public Task PracticeQaOwnerAttributionBatch100HttpAtomicNoPrivateChange()=>RunAttributionBatch(false);
    [PracticeQaLoopbackFact]
    public Task PracticeQaOwnerStructuralAttributionBatch100HttpAtomicNoPrivateChange()=>RunAttributionBatch(true);
    [PracticeQaLoopbackFact]
    public Task PracticeQaOwnerHydratedAttributionBatch100HttpAtomicNoPrivateChange()=>RunAttributionBatch(false,true);
    [PracticeQaLoopbackFact]
    public async Task PracticeQaOwnerCanonicalBankIdentitySignedCasPreservesHistoricalMemberships()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(5));var ct=life.Token;
        await ResetAsync(factory);
        const string slug="qa-bank-alias",email="qa-bank-alias@example.invalid";
        var owner=await SeedAsync(factory,slug,email,"owner");
        _=await SeedAsync(factory,"qa-bank-alias-foreign","qa-bank-alias-foreign@example.invalid","owner");
        _=await SeedAsync(factory,"qa-bank-alias-teacher","qa-bank-alias-teacher@example.invalid","teacher");
        var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-bank-alias-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var json=PracticePdfSourceAttributionTests.Json;
            const string provider="bank-zadach",oldId="profimatika",canonical="bank-zadach-profimatika",title="Профиматика";
            PracticeImportTask Fixture(int n,string bank)=>new(PracticePdfSourceAttributionTests.UUID(n),"https://bank-zadach.ru/task/"+PracticePdfSourceAttributionTests.UUID(n),
                "ЕГЭ","Информатика",17,"QA","",null,null,[new(bank,title,"https://bank-zadach.ru/task/"+PracticePdfSourceAttributionTests.UUID(n),null)],
                [new("text","Synthetic public statement "+n,null,null,null,null)],new("exact",["PRIVATE_SEED_"+n],null),
                [new("Synthetic private review",[new("text","PRIVATE_SOLUTION_"+n,null,null,null,null)])],null,null,null);
            var old=Fixture(1,oldId);var canonicalTask=Fixture(2,canonical);
            var manifest=new PracticeImportManifest(1,new(provider,"qa-alias-fixtures"),[old,canonicalTask],[],[],[],null,null);
            var file=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(file,JsonSerializer.SerializeToUtf8Bytes(manifest,json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(file,ct),0,ct);
            var baseline=await PracticeBankCanonicalIdentity.ReadAsync(db,w,ct);
            Assert.True(PracticeBankCanonicalIdentity.Scope(baseline));Assert.Single(baseline.LegacyRows);Assert.Equal(1,baseline.CanonicalScope.LatestTasks);
            Assert.Equal(1,baseline.CanonicalScope.VerifiedLatestCards);
            // Same-title/scope alone is not source identity: a canonical row
            // with a conflicting or absent public card must not authorize it.
            await using(var invalidCanonical=await db.Database.BeginTransactionAsync(ct))
            {
                var canonicalTaskId=PracticeImport.StableId(w,provider,"task",canonicalTask.SourceId);
                await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskBanks" SET source_ref='https://bank-zadach.ru/task/wrong' WHERE workspace_id={w} AND task_id={canonicalTaskId}""",ct);
                var badCanonical=await PracticeBankCanonicalIdentity.ReadAsync(db,w,ct);
                Assert.Equal(1,badCanonical.CanonicalScope.LatestTasks);Assert.Equal(0,badCanonical.CanonicalScope.VerifiedLatestCards);
                Assert.False(PracticeBankCanonicalIdentity.Scope(badCanonical));
                await invalidCanonical.RollbackAsync(ct);
            }
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,"bank-zadach-pdf",canonical,title,ct));
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,provider,oldId,title,ct));
            var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
            using var login=factory.CreateClient();
            async Task<string> TeacherToken(string workspace,string account)
            {
                using var reply=await LoginAsync(login,workspace,account,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct)).AccessToken;
            }
            var ownerToken=await TeacherToken(slug,email);var foreign=await TeacherToken("qa-bank-alias-foreign","qa-bank-alias-foreign@example.invalid");
            var teacher=await TeacherToken("qa-bank-alias-teacher","qa-bank-alias-teacher@example.invalid");
            var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});b.WebHost.UseTestServer();
            b.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=w.ToString("D")});
            b.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));b.Services.AddSingleton(TimeProvider.System);
            b.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
            b.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new()
            {ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,ValidateIssuerSigningKey=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
            b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));
            b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});
            b.Services.AddSingleton<PracticeImportPlanSigner>();
            b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
            await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerBankMetadataEndpoints.Map(app);await app.StartAsync(ct);
            using var client=app.GetTestClient();
            async Task<HttpResponseMessage> Post(string step,object body,string? auth,string? plan=null)
            {
                using var request=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/bank-metadata/identity/"+step);
                request.Headers.Add("Origin",PracticeOwnerImportEndpoints.PrimarySite);
                if(auth is not null)request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",auth);
                request.Content=new ByteArrayContent(JsonSerializer.SerializeToUtf8Bytes(step=="apply"?new{request=body,plan}:body,json));
                request.Content.Headers.ContentType=new MediaTypeHeaderValue("application/json");
                return await client.SendAsync(request,ct);
            }
            foreach(var auth in new[]{foreign,teacher})
            {
                foreach(var step in new[]{"inspect","plan","apply"})
                {using var denied=await Post(step,new{},auth);Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);}
            }
            using(var inspect=await Post("inspect",new{},ownerToken))
            {
                inspect.EnsureSuccessStatusCode();var raw=await inspect.Content.ReadAsStringAsync(ct);
                Assert.DoesNotContain("PRIVATE_SEED",raw);Assert.DoesNotContain("PRIVATE_SOLUTION",raw);
                using var doc=JsonDocument.Parse(raw);Assert.Equal(baseline.SnapshotDigest,doc.RootElement.GetProperty("snapshotDigest").GetString());
                Assert.Equal(old.SourceId,doc.RootElement.GetProperty("legacyMemberships")[0].GetProperty("sourceId").GetString());
            }
            var req=new PracticeBankCanonicalIdentity.AliasRequest("register",0,baseline.SnapshotDigest,old.SourceId,old.Memberships[0].SourceRef!,old.SourceUrl!,title,new string('a',64),"review A","review B");
            using(var noPlan=await Post("apply",req,ownerToken))Assert.Equal(HttpStatusCode.Conflict,noPlan.StatusCode);
            string token;
            using(var planned=await Post("plan",req,ownerToken))
            {
                planned.EnsureSuccessStatusCode();using var doc=JsonDocument.Parse(await planned.Content.ReadAsStringAsync(ct));token=doc.RootElement.GetProperty("plan").GetString()!;
            }
            Assert.Null(await PracticeBankCanonicalIdentity.CurrentAsync(db,w,ct));
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES({w},'qa-unreviewed-third',{title})""",ct);
            using(var conflictAfterPlan=await Post("apply",req,ownerToken,token))Assert.Equal(HttpStatusCode.Conflict,conflictAfterPlan.StatusCode);
            Assert.Null(await PracticeBankCanonicalIdentity.CurrentAsync(db,w,ct));
            // Synthetic fixture only: restore the pre-plan registry shape and
            // obtain a fresh signed plan; no production bank rename/delete.
            await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeBanks" SET title='QA unrelated' WHERE workspace_id={w} AND bank_id='qa-unreviewed-third'""",ct);
            using(var fresh=await Post("plan",req,ownerToken))
            {fresh.EnsureSuccessStatusCode();using var doc=JsonDocument.Parse(await fresh.Content.ReadAsStringAsync(ct));token=doc.RootElement.GetProperty("plan").GetString()!;}
            using(var tampered=await Post("apply",req with{SourceEvidenceSha256=new string('b',64)},ownerToken,token))Assert.Equal(HttpStatusCode.Conflict,tampered.StatusCode);
            using(var applied=await Post("apply",req,ownerToken,token))applied.EnsureSuccessStatusCode();
            var active=await PracticeBankCanonicalIdentity.ReadAsync(db,w,ct);
            Assert.True(PracticeBankCanonicalIdentity.Active(active));Assert.Equal(baseline.LegacyRows,active.LegacyRows);
            Assert.Equal(1,active.Mapping!.Revision);
            Assert.True(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,"bank-zadach-pdf",canonical,title,ct));
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,provider,oldId,title,ct));
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,"unrelated",canonical,title,ct));
            using(var stale=await Post("apply",req,ownerToken,token))Assert.Equal(HttpStatusCode.Conflict,stale.StatusCode);
            // Exact old replay still valid; a new old-alias task is rejected
            // before any storage I/O and no signed import is rewritten.
            await PracticeImport.RequireCanonicalBankImportsAsync(db,w,provider,manifest,ct);
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.RequireCanonicalBankImportsAsync(db,w,provider,manifest with{Tasks=[Fixture(3,oldId)]},ct));
            // A tampered chain/cycle in the relation registry is fail-closed;
            // this synthetic corruption is rolled back, never published.
            await using(var invalid=await db.Database.BeginTransactionAsync(ct))
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeBankIdentityAliasEvents"(workspace_id,alias_bank_id,revision,canonical_bank_id,raw_label,source_provider,
                        legacy_evidence_digest,source_evidence_sha256,reviewer,independent_reviewer,actor_member_id,active,created_at)
                    VALUES({w},{canonical},1,{oldId},{title},{provider},{baseline.LegacyEvidenceDigest},{req.SourceEvidenceSha256},'synthetic','independent',{Guid.NewGuid()},true,{DateTimeOffset.UtcNow})
                    """,ct);
                Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,"bank-zadach-pdf",canonical,title,ct));
                await invalid.RollbackAsync(ct);
            }
            // Unknown third title remains a conflict; revocation still possible.
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeBanks\" SET title={title} WHERE workspace_id={w} AND bank_id='qa-unreviewed-third'",ct);
            Assert.False(await PracticeBankCanonicalIdentity.IsCanonicalAttributionAsync(db,w,"bank-zadach-pdf",canonical,title,ct));
            var conflicted=await PracticeBankCanonicalIdentity.ReadAsync(db,w,ct);
            var revoke=req with{Action="revoke",ExpectedRevision=1,ExpectedSnapshotDigest=conflicted.SnapshotDigest};
            string rt;
            using(var planned=await Post("plan",revoke,ownerToken))
            {planned.EnsureSuccessStatusCode();using var doc=JsonDocument.Parse(await planned.Content.ReadAsStringAsync(ct));rt=doc.RootElement.GetProperty("plan").GetString()!;}
            using(var revoked=await Post("apply",revoke,ownerToken,rt))revoked.EnsureSuccessStatusCode();
            var final=await PracticeBankCanonicalIdentity.ReadAsync(db,w,ct);Assert.False(PracticeBankCanonicalIdentity.Active(final));Assert.Equal(2,final.Mapping!.Revision);
            Assert.Equal(baseline.LegacyRows,final.LegacyRows);
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w}").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskAnswers\" WHERE workspace_id={w}").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w}").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeBankIdentityAliasEvents\" WHERE workspace_id={w}").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }

    private async Task RunAttributionBatch(bool structural,bool hydrated=false)
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(5));var ct=life.Token;
        await ResetAsync(factory);
        const string slug="qa-attribution-north",email="qa-attribution-owner@example.invalid";
        var owner=await SeedAsync(factory,slug,email,"owner");
        _=await SeedAsync(factory,"qa-attribution-foreign","qa-attribution-foreign@example.invalid","owner");
        _=await SeedAsync(factory,"qa-attribution-teacher","qa-attribution-teacher@example.invalid","teacher");
        var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-attribution-100-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var json=PracticePdfSourceAttributionTests.Json;
            var tasks=Enumerable.Range(1,100).Select(n=>new PracticeImportTask(PracticePdfSourceAttributionTests.Source(n),PracticePdfSourceAttributionTests.Page,
                "ЕГЭ (базовый уровень)","Математика",structural?16:21,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",PracticePdfSourceAttributionTests.Page,null)],
                structural?[new("text",PracticePdfSourceAttributionTests.StructuralPrompt,null,null,null,null),new("math",null,PracticePdfSourceAttributionTests.StructuralCurrentMath(n),null,true,null)]:
                [new("text",PracticePdfSourceAttributionTests.Text(n),null,null,null,null)],new("exact",["PRIVATE_SEED_"+n],null),
                [new("Synthetic private review",[new("text","PRIVATE_SOLUTION_"+n,null,null,null,null)])],null,null,null,
                new(PracticePdfSourceAttributionTests.HistoricalSha,n,"human-reviewed"))).ToArray();
            var provider=PracticePdfSourceAttributionTests.Provider;var bank=PracticePdfSourceAttributionTests.Bank;
            var manifest=new PracticeImportManifest(1,new(provider,"qa-attribution-fixtures"),tasks,[],[],[],null,null);
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(manifest,json),ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},{bank},'ФИПИ')",ct);
            if(hydrated)await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},{PracticePdfSourceAttributionTests.ProfBank},'Профиматика')",ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            var digests=new List<string>();foreach(var task in tasks)
            {
                var id=PracticeImport.StableId(w,provider,"task",task.SourceId);
                digests.Add(await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct));
            }
            byte[] Pack(string[] digestRows)=>structural?PracticePdfSourceAttributionTests.ZipStructural(w,"qa-attribution-100",digestRows):
                hydrated?PracticePdfSourceAttributionTests.ZipHydrated(w,"qa-attribution-100",digestRows):PracticePdfSourceAttributionTests.Zip(w,"qa-attribution-100",digestRows);
            var zip=Pack(digests.ToArray());
            Assert.True(zip.Length<8*1024*1024);
            var cs=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
            using var login=factory.CreateClient();
            async Task<string> TeacherToken(string workspace,string account)
            {
                using var reply=await LoginAsync(login,workspace,account,Password);reply.EnsureSuccessStatusCode();return Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct)).AccessToken;
            }
            var token=await TeacherToken(slug,email);var foreign=await TeacherToken("qa-attribution-foreign","qa-attribution-foreign@example.invalid");
            var teacher=await TeacherToken("qa-attribution-teacher","qa-attribution-teacher@example.invalid");
            var b=WebApplication.CreateBuilder(new WebApplicationOptions{EnvironmentName="Production"});b.WebHost.UseTestServer();
            b.Configuration.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:HostedOrigin"]=PracticeOwnerImportEndpoints.PrimarySite,["Sa09MaterialProducer:WorkspaceId"]=w.ToString("D")});
            b.Services.AddDbContext<PlatformDbContext>(o=>o.UseNpgsql(cs.ConnectionString));b.Services.AddSingleton(TimeProvider.System);
            b.Services.AddScoped<IAuthorizationHandler,ActiveTeacherSessionHandler>();
            b.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o=>{o.MapInboundClaims=false;o.TokenValidationParameters=new()
            {ValidateIssuer=true,ValidIssuer=ApiFactory.Issuer,ValidateAudience=true,ValidAudience=ApiFactory.Audience,ValidateLifetime=true,ValidateIssuerSigningKey=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey))};});
            b.Services.AddAuthorization(o=>o.AddPolicy("workspace-owner",p=>p.RequireAuthenticatedUser().RequireClaim("role","teacher").RequireClaim("workspace_role","owner").AddRequirements(new ActiveTeacherSessionRequirement())));
            b.Services.AddRateLimiter(o=>{o.AddConcurrencyLimiter("file-uploads",r=>{r.PermitLimit=1;r.QueueLimit=0;});o.AddConcurrencyLimiter("practice-bank-audit",r=>{r.PermitLimit=1;r.QueueLimit=0;});});
            b.Services.AddSingleton<PracticeImportPlanSigner>();
            b.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
            await using var app=b.Build();app.UseRateLimiter();app.UseAuthentication();app.UseAuthorization();PracticeOwnerBankMetadataEndpoints.Map(app);await app.StartAsync(ct);
            using var client=app.GetTestClient();
            async Task<HttpResponseMessage> Post(string step,byte[] bytes,string? auth,string? plan=null)
            {
                using var request=new HttpRequestMessage(HttpMethod.Post,"/api/v1/teacher/practice/bank-metadata/"+step){Content=new ByteArrayContent(bytes)};
                request.Content.Headers.ContentType=new MediaTypeHeaderValue("application/zip");request.Headers.Add("Origin",PracticeOwnerImportEndpoints.PrimarySite);
                if(auth is not null)request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",auth);if(plan is not null)request.Headers.Add("X-Practice-Plan",plan);
                return await client.SendAsync(request,ct);
            }
            foreach(var (auth,status) in new (string?,HttpStatusCode)[]{(null,HttpStatusCode.Unauthorized),(foreign,HttpStatusCode.Forbidden),(teacher,HttpStatusCode.Forbidden)})
            {using var denied=await Post("plan",zip,auth);Assert.Equal(status,denied.StatusCode);}
            async Task<int> Revisions()=>await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision=2").SingleAsync(ct);
            if(structural)
            {
                using var changed=await Post("plan",PracticePdfSourceAttributionTests.ZipStructural(w,"qa-structural-mismatch",digests.ToArray(),differentStructure:true),token);
                Assert.Equal(HttpStatusCode.Conflict,changed.StatusCode);Assert.Equal(0,await Revisions());
                // Different exact native spelling, identical ordered public structure.
                // Reject the whole batch under the catalog lock before any revision.
                var duplicateId=PracticeImport.StableId(w,provider,"task",tasks[^1].SourceId);
                var original=await db.Database.SqlQuery<string>($"SELECT statement::text AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={duplicateId} AND revision=1").SingleAsync(ct);
                var duplicate=JsonSerializer.Serialize(new object[]{new{type="text",text=PracticePdfSourceAttributionTests.StructuralPrompt},new{type="math",latex=@"\frac{1}{2}",display=true}},json);
                await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({duplicate} AS jsonb) WHERE workspace_id={w} AND task_id={duplicateId} AND revision=1",ct);
                using(var collision=await Post("plan",zip,token)){Assert.Equal(HttpStatusCode.Conflict,collision.StatusCode);Assert.Contains("PRACTICE_BANK_METADATA_ATTRIBUTION_CURRENT_SCOPE",await collision.Content.ReadAsStringAsync(ct));}
                Assert.Equal(0,await Revisions());
                await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({original} AS jsonb) WHERE workspace_id={w} AND task_id={duplicateId} AND revision=1",ct);
            }
            if(hydrated)
            {
                using var badMap=await Post("plan",PracticePdfSourceAttributionTests.ZipHydrated(w,"qa-hydrated-bad-map",digests.ToArray(),wrongBadge:true),token);
                Assert.Equal(HttpStatusCode.BadRequest,badMap.StatusCode);Assert.Equal(0,await Revisions());
            }
            var elapsed=Stopwatch.StartNew();string plan;
            using(var response=await Post("plan",zip,token))
            {
                Assert.Equal(HttpStatusCode.OK,response.StatusCode);var raw=await response.Content.ReadAsByteArrayAsync(ct);Assert.True(raw.Length<524288);
                Assert.DoesNotContain("PRIVATE_",Encoding.UTF8.GetString(raw));using var doc=JsonDocument.Parse(raw);
                plan=doc.RootElement.GetProperty("plan").GetString()!;
                Assert.Equal(100,doc.RootElement.GetProperty("result").GetProperty("changes").GetArrayLength());
            }
            Assert.True(elapsed.Elapsed<TimeSpan.FromSeconds(45));Assert.Equal(0,await Revisions());
            var staleDigest=digests.ToArray();staleDigest[^1]=new string('c',64);
            using(var wrong=await Post("apply",Pack(staleDigest),token,plan))Assert.Equal(HttpStatusCode.Conflict,wrong.StatusCode);
            Assert.Equal(0,await Revisions());
            var lastId=PracticeImport.StableId(w,provider,"task",tasks[^1].SourceId);var changedDigest=new string('d',64);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET content_digest={changedDigest} WHERE workspace_id={w} AND task_id={lastId} AND revision=1",ct);
            using(var stale=await Post("apply",zip,token,plan))Assert.Equal(HttpStatusCode.Conflict,stale.StatusCode);
            Assert.Equal(0,await Revisions());
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET content_digest={digests[^1]} WHERE workspace_id={w} AND task_id={lastId} AND revision=1",ct);
            elapsed.Restart();using(var response=await Post("apply",zip,token,plan))
            {
                Assert.Equal(HttpStatusCode.OK,response.StatusCode);var raw=await response.Content.ReadAsByteArrayAsync(ct);Assert.True(raw.Length<524288);Assert.DoesNotContain("PRIVATE_",Encoding.UTF8.GetString(raw));
                using var doc=JsonDocument.Parse(raw);Assert.Equal(100,doc.RootElement.GetProperty("result").GetProperty("changes").GetArrayLength());
            }
            Assert.True(elapsed.Elapsed<TimeSpan.FromSeconds(110));Assert.Equal(100,await Revisions());
            if(hydrated)
            {
                Assert.Equal(50,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND revision=2 AND bank_id={PracticePdfSourceAttributionTests.ProfBank}").SingleAsync(ct));
                Assert.Equal(50,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND revision=2 AND bank_id={bank}").SingleAsync(ct));
            }
            Assert.Equal(100,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                WHERE a.workspace_id={w} AND a.revision=1 AND b.revision=2 AND (to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest')
                AND (to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')
                """).SingleAsync(ct));
            using(var retry=await Post("apply",zip,token,plan)){Assert.Equal(HttpStatusCode.OK,retry.StatusCode);using var doc=JsonDocument.Parse(await retry.Content.ReadAsByteArrayAsync(ct));Assert.True(doc.RootElement.GetProperty("result").GetProperty("alreadyCommitted").GetBoolean());}
            Assert.Equal(100,await Revisions());
        }
        finally{root.Delete(true);}
    }
}
