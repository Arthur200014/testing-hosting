using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;
using F=TestingHosting.Platform.Practice.PracticeOfficialFipiMembership;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeOfficialFipiMembershipTests
{
    internal static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    internal const string Html="<p>Найдите значение выражения 15+8.</p>";
    internal const string Statement="[{\"type\":\"text\",\"text\":\"Найдите значение выражения 15+8.\"}]";
    internal static string Hash(byte[] bytes)=>Convert.ToHexStringLower(SHA256.HashData(bytes));
    internal static string Hash(string s)=>Hash(Encoding.UTF8.GetBytes(s));
    internal static byte[] Zip(params (string Name,byte[] Data)[] files)
    {
        using var result=new MemoryStream();using(var zip=new ZipArchive(result,ZipArchiveMode.Create,true))foreach(var f in files){using var e=zip.CreateEntry(f.Name).Open();e.Write(f.Data);}return result.ToArray();
    }
    internal static byte[] Archive(string condition=Html,string sourceUrl=F.Url,string officialId="A1B2C3",int count=1)
    {
        var manifest=JsonSerializer.SerializeToUtf8Bytes(new{schema_version="fipi-tas-import-draft/2",source="ФИПИ",exam="ЕГЭ профиль",project_id=F.Project,source_url=sourceUrl,tasks_file="tasks.jsonl",expected_tasks=count,extracted_tasks=count});
        var row=JsonSerializer.Serialize(new{source_id=officialId,source="ФИПИ",exam="ЕГЭ профиль",source_url=sourceUrl,condition_html=condition,content_hash=Hash(condition),number=6,assets=Array.Empty<object>()});
        return Zip(("manifest.json",manifest),("tasks.jsonl",Encoding.UTF8.GetBytes(row+"\n")));
    }
    internal static F.Selection Selection(Guid id,string provider="qa",string sourceId="one",string? digest=null,string statement=Statement)
    {
        using var doc=JsonDocument.Parse(statement);var f=PracticeAliasFingerprintV1.Statement(doc.RootElement);
        return new(id,provider,sourceId,1,digest??new string('a',64),"A1B2C3",6,Hash(Html),[],f.StatementExactDigest,f.ReadingCandidateDigest,f.FigureShapeDigest,f.FigureByteRefDigest,"reviewed-exact-format","First reviewer","Compared original expression", "Second reviewer","Independent data and target comparison");
    }
    internal static byte[] Bundle(Guid workspace,F.Selection[] entries,byte[]? source=null,string? hash=null)
    {
        source??=Archive();var req=new F.Request(F.Schema,workspace,hash??Hash(source),entries);return Zip(("official-fipi-membership.json",JsonSerializer.SerializeToUtf8Bytes(req,Json)),("source.zip",source));
    }
    [Fact] public async Task ExactArchiveAndCurrentPinsAdmitted()
    {
        var w=Guid.NewGuid();var e=Selection(Guid.NewGuid());var source=Archive();var loaded=Assert.IsType<F.Loaded>(await F.TryLoadAsync(Bundle(w,[e],source),CancellationToken.None));
        Assert.Equal(Hash(source),loaded.Request.ArchiveSha256);Assert.Equal(Html,loaded.SourceHtml[e.OfficialSourceId]);Assert.True(F.Matches(e,e.TaskId,e.Provider,e.SourceId,1,e.ExpectedDigest,F.Exam,F.Subject,6,Statement,true));
        Assert.False(F.Matches(e,e.TaskId,e.Provider,e.SourceId,2,e.ExpectedDigest,F.Exam,F.Subject,6,Statement,true));Assert.False(F.Matches(e,e.TaskId,e.Provider,e.SourceId,1,e.ExpectedDigest,F.Exam,F.Subject,5,Statement,true));
        Assert.False(F.Matches(e,e.TaskId,e.Provider,e.SourceId,1,e.ExpectedDigest,F.Exam,F.Subject,6,Statement.Replace("15+8","15+9"),true));Assert.False(F.Matches(e,e.TaskId,e.Provider,e.SourceId,1,e.ExpectedDigest,F.Exam,F.Subject,6,Statement,false));
        Assert.True(F.ReadingAnchors(Html,Statement,e.MatchKind));Assert.False(F.ReadingAnchors(Html,Statement.Replace("15+8","15+9"),e.MatchKind));
        Assert.Equal(F.Url+" | ID A1B2C3",F.Reference(e.OfficialSourceId));
    }
    [Fact] public async Task RejectsSourceHashIdentityDuplicateReviewAndSchemaForgery()
    {
        var w=Guid.NewGuid();var e=Selection(Guid.NewGuid());var source=Archive();
        foreach(var bytes in new[]{Bundle(w,[e],source,new string('0',64)),Bundle(w,[e],Archive(Html.Replace("15+8","15+9"))),Bundle(w,[e],Archive(sourceUrl:"https://example.invalid")),Bundle(w,[e],Archive(count:2)),Bundle(w,[e,e]),Bundle(w,[e with{IndependentReviewer=e.Reviewer}]),Bundle(w,[e with{OfficialSourceId="a1b2c3"}]),Bundle(w,[e with{ConditionHtmlSha256=new string('b',64)}]),Bundle(w,[e with{MatchKind="reviewed-visual-or-raster"}]),Zip(("official-fipi-membership.json",[1]),("extra",[2]))})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>F.TryLoadAsync(bytes,CancellationToken.None));
        Assert.Null(await F.TryLoadAsync(Zip(("manifest.json",[1])),CancellationToken.None));
    }
}
