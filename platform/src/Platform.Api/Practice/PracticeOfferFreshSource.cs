using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;
internal static partial class PracticeBankMetadataBackfill
{
    private const string AttributionOfferFresh="exact-reviewed-native-offer-fresh-v1";
    private const string OfferPdf="708b0893b816e03ea8de4751d31dad8d5fe34f14f4013c50869a00e7260c66b9";
    private const string OfferWitness="0e335b60a8baaca9ed368e24025aa054ed54ff27b6009aba3932dfcc3019a4dc";
    private const string OfferFreshReview="97d83533b1f1c91cad2e47b1e2501b5bd7e377f554fc1dc0ca5cdf69ed53a749";
    private const string OfferRaw="45ab3276bc26e0a6288a74958aefaf3698bc5a5d8cdc6f47e776d19760528e4f";
    private const string OfferMap="ae0481222d6bda9f84fa0574df9adfdfdc6febc5d4d9a8a8e88481742350c9b9";
    private const string OfferMapDecoded="ca85fe8317dd4436b5ca18ee81f6aeae01129c3240f4bd5cd52bbed82d48f6f0";
    private const string OfferPaths="17867c6daa22271d51874f3263082b0efe4aa45295438bfc69ac2e519ae74a29";
    private const string OfferPathsDecoded="c2a5280c526ecd3c81e23f52a634f6c93a3498b42ce1f5a378aace264bb23b33";
    private const string OfferRoute="https://bank-zadach.ru/tasks/65bc02d1-0a16-4d2d-bc9d-4c09c8ab9939",OfferFreshUtc="2026-12-29T22:24:09.018Z";
    internal sealed record OfferFreshSelectionProof(string OriginalMapFile,string OriginalMapSha256,string OriginalMapDecodedSha256,string SvgPathMapFile,string SvgPathMapSha256,string SvgPathMapDecodedSha256,string SvgFile,string SvgCaptureSha256,string ReadingCandidateDigest,bool? OriginalRawBrowserCaptureRetained=null,bool? FreshAllBanksObserved=null,bool? FreshSourceFigureBytesFetched=null,bool? FreshPdfReexported=null,string? FreshSourceReviewSha256=null,bool? OriginalSeparateReceiptRetained=null);
    private sealed record OfferCurrent(Guid TaskId,int ExpectedRevision,string ExpectedDigest,string SourceId,string Provider);
    private sealed record OfferSource(int ObservedOrdinal,string RawBankBadge,string SourceConditionSha256Prefix,string SourceSvgSha256,string SourceUrl,string SourceUuid,int SvgBytes,string SvgDownloadFileUuid,double NormalizedVectorRelativeError);
    private sealed record OfferWitnessRow(int SourcePdfOrdinal,string ConditionFromPdf,string[][] PdfTable,JsonElement SourceStatement,string StatementExactDigest,string ReadingCandidateDigest,OfferSource Source,OfferCurrent Current,Guid TaskId);
    private sealed record OfferWitnessDoc(string Schema,int Count,string SourcePdfSha256,string SourceMapDecodedSha256,string SvgPathMapDecodedSha256,OfferWitnessRow[] Rows,Dictionary<string,int> BankCounts,string CellIndicesSha256,string CurrentFingerprintSha256,string NativeWitnessSha256,bool NormalizedStemAggregateRecomputed,string OriginalObservedNormalizedStemAggregateSha256,string PdfExportedUtc,bool RawBrowserCaptureRetained,string SourceObservedUtc,string Status,string SvgCapturedUtc,string TableTextSha256,string VectorReplaySha256);
    private sealed record OfferVerifiedCorpus(Dictionary<Guid,OfferWitnessRow> Rows);
    private static bool IsOfferFreshSource(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionOfferFresh;
    internal static bool OfferFreshScopeIsReviewed(PdfAttributionProof p,Evidence e)=>p.CorpusMode==AttributionOfferFresh&&p.OfferFreshSelection is {} m&&p.SourcePdfSha256==OfferPdf&&p.HistoricalPdfSha256==OfferPdf&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&p.HistoricalOrdinal is >=1 and <=70&&p.SourceCount==70&&p.WitnessSha256==OfferWitness&&e.CaptureSha256==OfferRaw&&
        p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==6&&p.Topic=="Выбор оптимального варианта"&&p.Subtopic=="Выбор предложения с ограничениями"&&p.ThematicUrl==OfferRoute&&p.CapturedUtc==OfferFreshUtc&&
        m.OriginalMapSha256==OfferMap&&m.OriginalMapFile=="captures/"+OfferMap+".b64"&&m.OriginalMapDecodedSha256==OfferMapDecoded&&m.SvgPathMapSha256==OfferPaths&&m.SvgPathMapFile=="captures/"+OfferPaths+".b64"&&m.SvgPathMapDecodedSha256==OfferPathsDecoded&&
        ValidHash(m.SvgCaptureSha256)&&m.SvgFile=="captures/"+m.SvgCaptureSha256+".json"&&ValidHash(m.ReadingCandidateDigest)&&m.OriginalRawBrowserCaptureRetained is false&&m.FreshAllBanksObserved is true&&m.FreshSourceFigureBytesFetched is false&&m.FreshPdfReexported is false&&m.FreshSourceReviewSha256==OfferFreshReview&&m.OriginalSeparateReceiptRetained is false&&
        p.ObservationFile is null&&p.ObservationSha256 is null&&p.StatementStructureDigest is null&&p.CompatibleCorpusMode is null&&p.NativeSelection is null&&p.PreservedSolutionAssets is null&&p.MixedInlineSelection is null&&p.NumberedTextSelection is null&&p.FormulaProseSelection is null&&p.ProfileNativeSelection is null&&p.CompactNonfigureSelection is null&&p.ConstructTextSelection is null&&p.ComparisonFreshSelection is null&&
        (e.RawLabel=="ФИПИ"&&e.BankId=="bank-zadach-fipi"||e.RawLabel=="Профиматика"&&e.BankId=="bank-zadach-profimatika");
    internal static void RequireOfferFreshBatch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsOfferFreshSource).ToArray();if(selected.Length==0)return;
        Need(all.Length==entries&&entries==70&&selected.Length==70&&selected.All(x=>OfferFreshScopeIsReviewed(x.Attribution!,x))&&selected.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(Enumerable.Range(1,70))&&selected.Count(x=>x.RawLabel=="ФИПИ")==8&&selected.Count(x=>x.RawLabel=="Профиматика")==62,"ATTRIBUTION_OFFER_FULL_SELECTION");
    }
    private enum OfferTableFamily { Vacuum, Foam, Guide, Brick, Appliances, Rating, Hotel }
    private static readonly string[] OfferHeaders=[
        "Номер магазина|Стоимость пылесоса (руб.)|Удалённость от дома Алексея (км)",
        "Поставщик|Стоимость пеноблоков (руб. за 1 м 3 )|Стоимость доставки (руб.)|Дополнительные условия",
        "Интернет- магазин|Цена путеводителя (руб. за шт.)|Стоимость доставки (руб.)|Дополнительные условия",
        "Поставщик|Цена кирпича (руб. за шт.)|Стоимость доставки (руб.)|Дополнительные условия",
        "Магазин|Эл. плита|Стиральная машина|Холодильник",
        "Номер магазина|Рейтинг магазина|Стоимость товара (руб.)|Стоимость доставки (руб.)",
        "Название гостиницы|Рейтинг гостиницы|Расстояние до центральной площади (км)|Цена номера (руб. за сутки)"];
    private static int OfferPinnedFamily(int n)=>n<=12?0:n==13?1:n<=17?2:n<=37?3:n<=39?4:n<=49?5:6;
    private static bool OfferInteger(string s)=>Regex.IsMatch(s,@"\A(?:[0-9]+|[0-9]{1,3}(?: [0-9]{3})+)\z");
    private static bool OfferDecimal(string s)=>Regex.IsMatch(s,@"\A[0-9]+(?:,[0-9]+)?\z");
    private static bool OfferDelivery(string s)=>s=="Нет"||Regex.IsMatch(s,@"\AПри заказе товара на сумму свыше (?:[0-9]+|[0-9]{1,3}(?: [0-9]{3})+) рублей (?:доставка бесплатная|скидка 50% на доставку)\z");
    private static bool OfferPriceWithRoubles(string s)=>s.EndsWith(" рублей",StringComparison.Ordinal)&&OfferInteger(s[..^7]);
    private static bool OfferNamedRow(string s,bool hotel)=>hotel?s is "«Южная»" or "«Уют-плюс»" or "«Центральная»" or "«Вокзальная»" or "«Турист»" or "«Эльдорадо»":s is "«Для дома»" or "«Техно»" or "«Электро»";
    private static bool OfferHeaderFamily(int n,string[][] table,out OfferTableFamily family)
    {
        family=default;if(n is <1 or >70||table.Length==0)return false;
        int idx=Array.IndexOf(OfferHeaders,string.Join("|",table[0]));if(idx<0||idx!=OfferPinnedFamily(n))return false;
        family=(OfferTableFamily)idx;return true;
    }
    internal static string? RenderOfferStem(int n,string raw)
    {
        if(n is <1 or >70||!ValidText(raw,8192)||raw.Any(char.IsControl))return null;
        return RenderOfferStemByHeader((OfferTableFamily)OfferPinnedFamily(n),raw);
    }
    private static string? RenderOfferStemByHeader(OfferTableFamily f,string raw)
    {
        // Only observed numeric tokens and two reviewed typography exceptions.
        var rendered=Regex.Replace(raw,@"(?<![\p{L}\p{N}])\$([0-9]+(?:\{,\}[0-9]+)?)\$(?![\p{L}\p{N}])",m=>m.Groups[1].Value.Replace("{,}",",",StringComparison.Ordinal));
        if(f==OfferTableFamily.Foam)rendered=rendered.Replace("м$^{3}$","м3",StringComparison.Ordinal);
        if(f==OfferTableFamily.Rating)rendered=rendered.Replace("интернет-магазинов","интернет- магазинов",StringComparison.Ordinal);
        if(rendered.Contains('$')||rendered.Contains('\\'))return null;
        return AttributionText(rendered,false);
    }
    internal static string[]? RenderOfferNative(int n,string stem,string[][] table)
    {
        // Family selected by exact semantic header. Ordinal independently pins
        // the reviewed corpus expected family, never chooses a row renderer.
        if(!OfferHeaderFamily(n,table,out var f)||!ValidText(stem,8192)||table.Length!=(f is OfferTableFamily.Foam or OfferTableFamily.Guide or OfferTableFamily.Brick or OfferTableFamily.Appliances?4:7))return null;
        if(!table.All(r=>r.Length==table[0].Length&&r.All(x=>ValidText(x,4000)&&!x.Any(char.IsControl)&&!x.Contains('|'))))return null;
        string a,b;if(f is OfferTableFamily.Vacuum or OfferTableFamily.Rating){a="В таблице показано";b="Ниже приведено";}else if(f is OfferTableFamily.Foam or OfferTableFamily.Guide or OfferTableFamily.Brick){a="приведены в таблице";b="приведены ниже";}else if(f==OfferTableFamily.Appliances){a="приведена в таблице";b="приведена ниже";}else{a="В таблице дана информация";b="Ниже приведена информация";}
        if(stem.Split(a,StringSplitOptions.None).Length!=2)return null;var result=new List<string>{stem.Replace(a,b,StringComparison.Ordinal)};
        if(f==OfferTableFamily.Foam)result[0]=result[0].Replace("м3","м³",StringComparison.Ordinal);
        static string Num(string s)=>s.Replace(" рублей","",StringComparison.Ordinal).Replace(" ","",StringComparison.Ordinal);
        var names=new HashSet<string>(StringComparer.Ordinal);
        for(int i=1;i<table.Length;i++)
        {
            var c=table[i];
            if(!names.Add(c[0]))return null;
            if(f is OfferTableFamily.Vacuum or OfferTableFamily.Rating){if(c[0]!=i.ToString(CultureInfo.InvariantCulture))return null;}
            if(f==OfferTableFamily.Vacuum){if(!OfferInteger(c[1])||!OfferDecimal(c[2]))return null;result.Add($"Магазин №{c[0]}: {Num(c[1])} руб.; расстояние {c[2]} км.");}
            else if(f is OfferTableFamily.Foam or OfferTableFamily.Guide or OfferTableFamily.Brick){if(c[0]!="АБВ"[i-1].ToString()||!OfferInteger(c[1])||!OfferInteger(c[2])||!OfferDelivery(c[3]))return null;var name=f==OfferTableFamily.Guide?"Интернет-магазин":"Поставщик";var unit=f==OfferTableFamily.Foam?"за 1 м³":"за штуку";var extra=c[3]=="Нет"?"Дополнительных условий нет.":Regex.Replace(c[3],@"(?<=\d) (?=\d)","")+".";result.Add($"{name} {c[0]}: цена {Num(c[1])} руб. {unit}; стоимость доставки {Num(c[2])} руб. {extra}");}
            else if(f==OfferTableFamily.Appliances){if(!OfferNamedRow(c[0],false)||!c.Skip(1).All(OfferPriceWithRoubles))return null;result.Add($"{c[0]}: электроплита {Num(c[1])} руб.; стиральная машина {Num(c[2])} руб.; холодильник {Num(c[3])} руб.");}
            else if(f==OfferTableFamily.Rating){if(!OfferDecimal(c[1])||!OfferInteger(c[2])||!OfferInteger(c[3]))return null;result.Add($"Магазин №{c[0]}: рейтинг {c[1]}; цена {Num(c[2])} руб.; доставка {Num(c[3])} руб.");}
            else{if(!OfferNamedRow(c[0],true)||!OfferDecimal(c[1])||!OfferDecimal(c[2])||!OfferInteger(c[3]))return null;result.Add($"{c[0]}: рейтинг {c[1]}; расстояние до центральной площади {c[2]} км; цена {Num(c[3])} руб. за сутки.");}
        }
        return result.ToArray();
    }
    internal static bool ValidOfferFreshBlocks(JsonElement blocks)=>blocks.ValueKind==JsonValueKind.Array&&blocks.GetArrayLength() is 4 or 7&&UniqueKeys(blocks)&&blocks.EnumerateArray().All(b=>ExactHomogeneousFields(b,["type","text"])&&b.GetProperty("type").ValueKind==JsonValueKind.String&&b.GetProperty("type").GetString()=="text"&&b.GetProperty("text").ValueKind==JsonValueKind.String&&ValidText(b.GetProperty("text").GetString(),8192));
    private static byte[] OfferDecodeMap(byte[] encoded,int size,string checksum)
    {
        var s=new UTF8Encoding(false,true).GetString(encoded).TrimEnd('\n');var b=Convert.FromBase64String(s);
        Need(b.Length==size&&Hash(b)==checksum&&Convert.ToBase64String(b)==s,"ATTRIBUTION_OFFER_MAP");return b;
    }
    private static OfferWitnessDoc ParseOfferWitnessShape(byte[] bytes)
    {
        using var d=JsonDocument.Parse(bytes);var r=d.RootElement;
        Need(UniqueKeys(r)&&ExactHomogeneousFields(r,["schema","count","sourcePdfSha256","sourceMapDecodedSha256","svgPathMapDecodedSha256","rows","bankCounts","cellIndicesSha256","currentFingerprintSha256","nativeWitnessSha256","normalizedStemAggregateRecomputed","originalObservedNormalizedStemAggregateSha256","pdfExportedUtc","rawBrowserCaptureRetained","sourceObservedUtc","status","svgCapturedUtc","tableTextSha256","vectorReplaySha256"])&&r.GetProperty("rows").ValueKind==JsonValueKind.Array&&r.GetProperty("rows").GetArrayLength() is >0 and <=70&&ExactHomogeneousFields(r.GetProperty("bankCounts"),["ФИПИ","Профиматика"]),"ATTRIBUTION_OFFER_WITNESS");
        foreach(var x in r.GetProperty("rows").EnumerateArray())
            Need(ExactHomogeneousFields(x,["sourcePdfOrdinal","conditionFromPdf","pdfTable","sourceStatement","statementExactDigest","readingCandidateDigest","source","current","taskId"])&&ExactHomogeneousFields(x.GetProperty("source"),["observedOrdinal","rawBankBadge","sourceConditionSha256Prefix","sourceSvgSha256","sourceUrl","sourceUuid","svgBytes","svgDownloadFileUuid","normalizedVectorRelativeError"])&&ExactHomogeneousFields(x.GetProperty("current"),["taskId","expectedRevision","expectedDigest","sourceId","provider"]),"ATTRIBUTION_OFFER_WITNESS");
        var parsed=JsonSerializer.Deserialize<OfferWitnessDoc>(bytes,Json);Need(parsed is not null,"ATTRIBUTION_OFFER_WITNESS");return parsed;
    }
    // Strict DTO parser test helper only; not an HTTP endpoint or proof/admission path.
    internal static int OfferWitnessShapeCount(byte[] bytes)=>ParseOfferWitnessShape(bytes).Rows.Length;
    private static OfferWitnessDoc ParseOfferWitness(byte[] bytes)
    {
        var w=ParseOfferWitnessShape(bytes);
        Need(w.Schema=="tas-native-offer-source-witness-v1"&&w.Count==70&&w.SourcePdfSha256==OfferPdf&&w.SourceMapDecodedSha256==OfferMapDecoded&&w.SvgPathMapDecodedSha256==OfferPathsDecoded&&w.Rows.Length==70&&w.BankCounts.Count==2&&w.BankCounts.GetValueOrDefault("ФИПИ")==8&&w.BankCounts.GetValueOrDefault("Профиматика")==62&&
            w.CellIndicesSha256=="f64aefffaee041e8e2c7dc5d88126a91aced106d2810c8eae56d4e19cc8f9253"&&w.CurrentFingerprintSha256=="acadaa0d1671de6f2979532d03f2387ca75a38e4001a20ac056f442e58b2dcad"&&w.NativeWitnessSha256=="c4763230d9b6e6a08d632f2129e4b35069c9e0f436bfd4f230c0d4161e8b28b7"&&
            !w.NormalizedStemAggregateRecomputed&&w.OriginalObservedNormalizedStemAggregateSha256=="36826a41e8f7553107aa96f7c1e926175d3680e3e6e9d5f89f660cbd21456d03"&&w.PdfExportedUtc=="2026-12-29T18:21:45.314Z"&&!w.RawBrowserCaptureRetained&&w.SourceObservedUtc=="2026-12-29T18:21:17.101Z"&&w.Status=="SOURCE_ONLY_NATIVE_PUBLIC_EXACT_COMPACT_OBSERVATION_RAW_BROWSER_NOT_RETAINED_REGISTRY_NOT_VALIDATED_NO_PRIVATE_QA"&&
            w.SvgCapturedUtc=="2026-12-29T18:21:42.273Z"&&w.TableTextSha256=="fc5d35169883b5eb3cdb8716dc5f16b83328e4d8d7b72c84e6bfebe2fb2e4aa5"&&w.VectorReplaySha256=="9dfded238f1ef768d68eb3bc208595fa4ad1743e44c2954fe0cf39ea40f4faf8","ATTRIBUTION_OFFER_WITNESS");
        return w;
    }
    internal static int ReplayPinnedOfferWitness(byte[] bytes)
    {
        Need(bytes.Length==255600&&Hash(bytes)==OfferWitness,"ATTRIBUTION_OFFER_REVIEWED");
        var w=ParseOfferWitness(bytes);int n=0;
        foreach(var row in w.Rows)
        {
            n++;var texts=RenderOfferNative(n,row.ConditionFromPdf,row.PdfTable);
            Need(row.SourcePdfOrdinal==n&&texts is not null&&ValidOfferFreshBlocks(row.SourceStatement)&&row.SourceStatement.EnumerateArray().Select(b=>b.GetProperty("text").GetString()!).SequenceEqual(texts,StringComparer.Ordinal),"ATTRIBUTION_OFFER_NATIVE");
            var fp=PracticeAliasFingerprintV1.Statement(row.SourceStatement);Need(fp.StatementExactDigest==row.StatementExactDigest&&fp.ReadingCandidateDigest==row.ReadingCandidateDigest,"ATTRIBUTION_OFFER_NATIVE");
        }
        return n;
    }
    private static VerifiedAttributionCorpus ValidateOfferFreshCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] encodedMap,byte[] encodedPaths,byte[] witnessBytes,CancellationToken ct)
    {
        Need(OfferFreshScopeIsReviewed(p,e)&&raw.Length==63462&&Hash(raw)==OfferRaw&&encodedMap.Length==3736&&Hash(encodedMap)==OfferMap&&encodedPaths.Length==1497&&Hash(encodedPaths)==OfferPaths&&witnessBytes.Length==255600&&Hash(witnessBytes)==OfferWitness,"ATTRIBUTION_OFFER_REVIEWED");
        var map=OfferDecodeMap(encodedMap,2800,OfferMapDecoded);var paths=OfferDecodeMap(encodedPaths,1120,OfferPathsDecoded);
        using var rd=JsonDocument.Parse(raw);var ra=rd.RootElement;Need(ra.ValueKind==JsonValueKind.Array&&ra.GetArrayLength()==70,"ATTRIBUTION_OFFER_CAPTURE");
        var w=ParseOfferWitness(witnessBytes);
        var selected=new Dictionary<Guid,OfferWitnessRow>();var usedSources=new HashSet<string>(StringComparer.Ordinal);var images=new HashSet<string>(StringComparer.Ordinal);var downloads=new HashSet<string>(StringComparer.Ordinal);var svgHashes=new HashSet<string>(StringComparer.Ordinal);var ords=new HashSet<int>();var exact=new HashSet<string>(StringComparer.Ordinal);var reading=new HashSet<string>(StringComparer.Ordinal);int n=0,fipi=0;
        foreach(var row in w.Rows)
        {
            ct.ThrowIfCancellationRequested();n++;var s=row.Source;var c=row.Current;int i=s.ObservedOrdinal-1;
            Need(row.SourcePdfOrdinal==n&&i is >=0 and <70&&ords.Add(i)&&s.RawBankBadge is "ФИПИ" or "Профиматика"&&usedSources.Add(s.SourceUuid)&&s.SourceUrl=="https://bank-zadach.ru/task/"+s.SourceUuid&&ValidHash(s.SourceSvgSha256)&&s.SvgBytes is >0 and <=256*1024&&s.NormalizedVectorRelativeError is >=0 and <0.0005&&c.Provider=="bank-zadach-pdf"&&c.TaskId==row.TaskId&&c.TaskId!=Guid.Empty&&c.SourceId=="pdf:"+OfferPdf+":"+n.ToString(CultureInfo.InvariantCulture)&&c.ExpectedRevision>0&&ValidHash(c.ExpectedDigest)&&selected.TryAdd(c.TaskId,row),"ATTRIBUTION_OFFER_WITNESS");
            int offset=i*40;var uid=new Guid(map.AsSpan(offset+2,16),bigEndian:true).ToString("D");var img=new Guid(map.AsSpan(offset+18,16),bigEndian:true).ToString("D");var version=Convert.ToHexString(map.AsSpan(offset+34,6)).ToLowerInvariant();
            var download=new Guid(paths.AsSpan(i*16,16),bigEndian:true).ToString("D");bool isFipi=s.RawBankBadge=="ФИПИ";if(isFipi)fipi++;
            Need(map[offset]==i+1&&map[offset+1]==(isFipi?1:0)&&uid==s.SourceUuid&&download==s.SvgDownloadFileUuid&&images.Add(img)&&downloads.Add(download)&&svgHashes.Add(s.SourceSvgSha256)&&s.SourceConditionSha256Prefix==img.Replace("-","",StringComparison.Ordinal)+version,"ATTRIBUTION_OFFER_MAP"); // old field means image UUID+version, NOT condition hash
            var card=ra[i];Need(card.ValueKind==JsonValueKind.Array&&card.GetArrayLength()==5&&card[0].GetInt32()==i+1&&card[1].GetString()=="/task/"+uid&&card[2].ValueKind==JsonValueKind.Array&&card[2].GetArrayLength()==1&&card[2][0].GetString()==s.RawBankBadge&&card[3].ValueKind==JsonValueKind.Array&&card[3].GetArrayLength()==1&&card[3][0].ValueKind==JsonValueKind.Array&&card[3][0].GetArrayLength()==2&&Regex.IsMatch(card[3][0][0].GetString()??"",@"\AИллюстрация к условию задачи 6\.\d+\.\d+\z")&&card[3][0][1].GetString()=="/api/v1/task-images/"+img+"/original.svg?v="+version&&card[4].ValueKind==JsonValueKind.String&&OfferHeaderFamily(n,row.PdfTable,out var family)&&RenderOfferStemByHeader(family,card[4].GetString()!)==row.ConditionFromPdf,"ATTRIBUTION_OFFER_CAPTURE");
            var texts=RenderOfferNative(n,row.ConditionFromPdf,row.PdfTable);Need(texts is not null&&ValidOfferFreshBlocks(row.SourceStatement)&&row.SourceStatement.EnumerateArray().Select(b=>b.GetProperty("text").GetString()!).SequenceEqual(texts,StringComparer.Ordinal),"ATTRIBUTION_OFFER_NATIVE");
            var fp=PracticeAliasFingerprintV1.Statement(row.SourceStatement);Need(fp.StatementExactDigest==row.StatementExactDigest&&fp.ReadingCandidateDigest==row.ReadingCandidateDigest&&exact.Add(fp.StatementExactDigest)&&reading.Add(fp.ReadingCandidateDigest),"ATTRIBUTION_OFFER_NATIVE");
        }
        Need(fipi==8&&selected.Count==70&&!usedSources.Overlaps(images)&&!usedSources.Overlaps(downloads)&&!images.Overlaps(downloads),"ATTRIBUTION_OFFER_WITNESS");
        return new(new AttributionWitness("tas-native-offer-source-witness-v1",OfferPdf,70,[]),new(StringComparer.Ordinal),new(StringComparer.Ordinal),OfferFresh:new(selected));
    }
    private static async Task ValidateOfferFreshSelectedSvgAsync(string root,Entry row,Evidence e,OfferVerifiedCorpus corpus,CancellationToken ct)
    {
        var p=e.Attribution!;var m=p.OfferFreshSelection!;
        Need(corpus.Rows.TryGetValue(row.TaskId,out var x)&&x.Current.SourceId==row.SourceId&&x.Current.ExpectedRevision==row.ExpectedRevision&&x.Current.ExpectedDigest==row.ExpectedDigest&&x.SourcePdfOrdinal==p.HistoricalOrdinal&&x.Source.SourceUuid==e.ObservedSourceId&&x.Source.SourceUrl==e.SourceRef&&x.Source.RawBankBadge==e.RawLabel&&x.StatementExactDigest==p.StatementExactDigest&&x.ReadingCandidateDigest==m.ReadingCandidateDigest,"ATTRIBUTION_OFFER_SELECTED_STALE");
        var bytes=await Bytes(SafeFile(root,m.SvgFile),512*1024,ct);Need(Hash(bytes)==m.SvgCaptureSha256,"ATTRIBUTION_OFFER_SVG");
        using(var d=JsonDocument.Parse(bytes))Need(UniqueKeys(d.RootElement)&&ExactHomogeneousFields(d.RootElement,["schema","svgSha256","base64"]),"ATTRIBUTION_OFFER_SVG");
        var capture=NativeJson<NativeSvgCapture>(bytes);Need(capture.Schema=="tas-native-source-svg-v1"&&capture.SvgSha256==x.Source.SourceSvgSha256,"ATTRIBUTION_OFFER_SVG");
        var svg=NativeArtifactBytes(new(capture.SvgSha256,capture.Base64),256*1024,x.Source.SourceSvgSha256);Need(svg.Length==x.Source.SvgBytes,"ATTRIBUTION_OFFER_SVG"); // opaque, no XML execution
    }
}
