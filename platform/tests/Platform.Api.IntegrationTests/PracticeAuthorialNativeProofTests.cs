using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeAuthorialNativeProofTests
{
    internal static string H(char c)=>new(c,64);
    internal static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
    internal static (PracticeSourcePdfDescriptor Descriptor,PracticeImportTask Task,Dictionary<string,PracticeImportAsset> Assets) Fixture(string exam="ЕГЭ (базовый уровень)",string subject="Математика",int number=9,bool derived=false,bool literal=false,bool figure=true)
    {
        const int ordinal=31;var original=H('e');var asset=derived?H('f'):original;var cropBytes=100;var bytes=derived?110:cropBytes;
        var key=literal?"АБВ":"2,5";var values=new[]{key};var leaf=JsonSerializer.Serialize(new{schema=PracticeAuthorialNativeProof.LeafSchema,sourcePdfSha256=H('a'),printedOrdinal=ordinal,pdfPage=2,pageBoxPt=new[]{0,0,100,100},conditionGlyphBoundsPt=new[]{1,1,40,20},conditionTextSha256=H('b'),conditionRawGlyphSha256=H('c'),
            printedKey=new{pdfPage=3,pageBoxPt=new[]{0,0,100,100},cellBoundsPt=new[]{10,10,20,20},cellTextSha256=H('d'),rawGlyphSha256=H('4'),literal=key,mode=literal?"literal":"numeric",values,ordinal},
            figures=figure?new object[]{new{pdfPage=2,bboxPt=new[]{50,10,70,30},rasterScale=1,pixelDimensions=new[]{20,20},cropSamplesSha256=H('5'),cropPngSha256=original,cropPngBytes=cropBytes}}:[]},Json);
        var root=PracticeCurriculumPlacement.Hash(new[]{(byte)0x42}.Concat(Encoding.UTF8.GetBytes(leaf)).ToArray());
        var d=new PracticeSourcePdfDescriptor(PracticeSourcePdfDescriptor.Version,H('a'),100,3,PracticeAuthorialNativeProof.SourceKind,"native-pdf","Авторские задачи — QA","предоставленная версия","Предоставленный авторский материал",null,exam,subject,PracticeAuthorialNativeProof.IndexKind,1,H('6'),root,H('7'),"extractor","reviewer",false);
        var review=new PracticeAuthorialNativeEvidence(ordinal,H('1'),H('2'),figure?[new(original,asset,bytes,derived?"reviewed-derived-redraw":"original-source-crop",H('1'),derived?"editorial-vector-derived-native-raster-v1":null)]:[]);
        var id=$"user-pdf:{d.PdfSha256}:position:{ordinal}";var p=new PracticeImportUserPdfEvidence(PracticeUserPdfProof.Schema,null,null,2,null,null,new(leaf,0,[]),key,"printed ordinal 31, key page 3","exact-reviewed-printed-key",key,"TAS-authored",[],NativeAuthorial:review);
        var statement=figure?new PracticeImportBlock[]{new("text","QA authored condition",null,null,null,null),new("image",null,null,asset,null,"figure")}: [new("text","QA authored condition",null,null,null,null)];
        var t=new PracticeImportTask(id,null,exam,subject,number,"QA topic","QA prototype",null,"Средний",[new(d.BankId,d.Title,id,null)],statement,new("exact",literal?[key]:["2.5","2,5"],null),[new("Решение TAS",[new("text","QA independently solved",null,null,null,null)])],null,null,null,UserPdfEvidence:p);
        var assets=figure?new Dictionary<string,PracticeImportAsset>(StringComparer.Ordinal){{asset,new(asset,asset,"image/png","assets/"+asset+".png",bytes)}}:new(StringComparer.Ordinal);return(d,t,assets);
    }
    internal static PracticeImportManifest Manifest(PracticeSourcePdfDescriptor d,PracticeImportTask t,Dictionary<string,PracticeImportAsset> assets)
    {
        var descriptor=JsonSerializer.SerializeToUtf8Bytes(d,Json);return new(1,new(PracticeUserPdfProof.Provider,"qa-authorial-source"),[t],assets.Values.ToArray(),[],[],null,null,true,UserPdfSource:new(Encoding.UTF8.GetString(descriptor),PracticeCurriculumPlacement.Hash(descriptor),H('8'),H('9'),H('3'),"native-author","native-reviewer"));
    }
    [Fact] public void NativeAuthorialSourceKeepsLiteralOrdinalBankAndDerivedFigureIdentity()
    {
        foreach(var derived in new[]{false,true}){
            var(d,t,assets)=Fixture(derived:derived);Assert.True(d.IsValid);Assert.True(PracticeUserPdfProof.ValidTask(d,t,assets));PracticeUserPdfProof.Validate(Manifest(d,t,assets));
            var p=t.UserPdfEvidence!;var a=p.NativeAuthorial!;var figure=a.Figures[0];
            bool Valid(PracticeImportTask x)=>PracticeUserPdfProof.ValidTask(d,x,assets);
            Assert.False(Valid(t with{Difficulty="примерно сложно"}));Assert.False(Valid(t with{SourceId=t.SourceId+":wrong"}));
            Assert.False(Valid(t with{UserPdfEvidence=p with{Example=1}}));Assert.False(Valid(t with{UserPdfEvidence=p with{PrintedKeyOrdinal="wrong"}}));
            Assert.False(Valid(t with{UserPdfEvidence=p with{NativeAuthorial=a with{PrintedOrdinal=1}}}));
            Assert.False(Valid(t with{UserPdfEvidence=p with{NativeAuthorial=a with{Figures=[figure with{ReviewSha256=H('0')}]}}}));
            Assert.False(Valid(t with{UserPdfEvidence=p with{NativeAuthorial=a with{Figures=[figure with{SourceCropPngSha256=H('0')}]}}}));
            Assert.False(Valid(t with{UserPdfEvidence=p with{NativeAuthorial=a with{Figures=[figure with{Mode=derived?"original-source-crop":"reviewed-derived-redraw",DerivationMethod=derived?null:"editorial-vector-derived-native-raster-v1"}]}}}));
            Assert.False(Valid(t with{Answer=t.Answer with{Accepted=["2.5","3"]}}));
            Assert.False(Valid(t with{Memberships=[new("official-fipi","ФИПИ",t.SourceId,null)]}));
            Assert.False(PracticeUserPdfProof.ValidTask(d with{SourceIndexRootSha256=H('0')},t,assets));
            Assert.False(PracticeUserPdfProof.ValidTask(d with{SourceKind="author-collection",SourceIndexKind="native-example-v1"},t,assets));
            Assert.False((d with{Title="ФИПИ официальный банк"}).IsValid);Assert.False((d with{Title="Авторские задачи — ФИПИ"}).IsValid);
            Assert.False((d with{OfficialFipiPerCardIdentityVerified=true}).IsValid);Assert.False((d with{Subject="неизвестный предмет"}).IsValid);
            var duplicate=Manifest(d,t,assets) with{Tasks=[t,t with{SourceId=t.SourceId+":duplicate"}]};Assert.False(PracticeAuthorialNativeProof.ValidManifest(duplicate,d));
        }
    }
    [Fact] public void GenericKnownTrackSlotsAndLiteralKeysStayStrict()
    {
        var(d,t,assets)=Fixture("ЕГЭ","Информатика",27,literal:true,figure:false);
        Assert.True(d.IsValid&&PracticeUserPdfProof.ValidTask(d,t,assets));
        Assert.False(PracticeUserPdfProof.ValidTask(d,t with{Number=28},assets));
        Assert.False(PracticeUserPdfProof.ValidTask(d,t with{Answer=t.Answer with{Accepted=["АБВ","АБГ"]}},assets));
        Assert.Equal(0,PracticeAuthorialNativeProof.SlotLimit("ЕГЭ","Математика"));Assert.Equal(0,PracticeAuthorialNativeProof.SlotLimit("МЦКО · 10 класс · Базовый уровень","Математика"));
        Assert.Equal(new[]{"ЕГЭ (базовый уровень)"},PracticeAuthorialNativeProof.DedupExams(Fixture().Descriptor));
        Assert.Equal(new[]{"ОГЭ"},PracticeAuthorialNativeProof.DedupExams(Fixture("ОГЭ","Математика",1).Descriptor));
        Assert.Equal(3,PracticeAuthorialNativeProof.DedupExams(Fixture(PracticeMathBlueprint.Profile2027Exam,"Математика",1).Descriptor).Length);
    }
    [Fact] public async Task ActualAuthorialNativePackagesOptionalLocalProof()
    {
        var paths=Environment.GetEnvironmentVariable("TAS_AUTHORIAL_NATIVE_LOCAL_PACKAGES");if(string.IsNullOrEmpty(paths))return;
        var ids=new HashSet<string>(StringComparer.Ordinal);int total=0;foreach(var path in paths.Split(Path.PathSeparator,StringSplitOptions.RemoveEmptyEntries)){
            var dir=Directory.CreateTempSubdirectory("tas-authorial-proof-");try{var loaded=await PracticeOwnerImportEndpoints.LoadZipAsync(await File.ReadAllBytesAsync(path),dir.FullName,CancellationToken.None);var m=loaded.Content.Manifest;Assert.True(m.InsertOnly);Assert.NotNull(m.UserPdfSource);var d=PracticeUserPdfProof.Descriptor(m.UserPdfSource)!;Assert.True(d.IsValid&&PracticeAuthorialNativeProof.IsSource(d));Assert.Equal(30,m.Tasks.Length);Assert.Equal(30,m.Assets.Length);Assert.All(m.Tasks,t=>{Assert.True(ids.Add(t.SourceId));Assert.Equal(d.BankId,Assert.Single(t.Memberships).BankId);Assert.True(t.Difficulty is "Лёгкий" or "Средний" or "Сложный");});total+=m.Tasks.Length;}finally{dir.Delete(true);}
        }Assert.Equal(60,total);Assert.Equal(60,ids.Count);
    }
}
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact] public async Task PracticeQaAuthorialNativeFreshBaseAndClassificationDuplicatesFailClosed()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromSeconds(90));var ct=life.Token;await ResetAsync(factory);var north=await SeedAsync(factory,"qa-authorial-native","qa-authorial-native@example.invalid","owner");var w=north.WorkspaceId;
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var(d,t,assets)=PracticeAuthorialNativeProofTests.Fixture(figure:false);var m=PracticeAuthorialNativeProofTests.Manifest(d,t,assets);var digest=PracticeCurriculumPlacement.Hash(JsonSerializer.SerializeToUtf8Bytes(m,PracticeAuthorialNativeProofTests.Json));var loaded=new PracticeImportLoaded(m,"",digest,new(1,0,0,0,0,0,0,0));
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeSourceCorpora"(workspace_id,pdf_sha256,size_bytes,descriptor_sha256,descriptor,registered_by,reserved_at,verified_at) VALUES({w},{d.PdfSha256},{d.PdfBytes},{m.UserPdfSource!.DescriptorSha256},CAST({m.UserPdfSource.DescriptorJson} AS jsonb),{north.MembershipId},{DateTimeOffset.UtcNow},{DateTimeOffset.UtcNow})""",ct);
        await PracticeUserPdfProof.RequireFreshAsync(db,w,loaded,ct,reviewPlan:true);
        var id=Guid.NewGuid();var statement=JsonSerializer.Serialize(t.Statement,PracticeAuthorialNativeProofTests.Json);var contentDigest=PracticeAuthorialNativeProofTests.H('f');
        await using(var tx=await db.Database.BeginTransactionAsync(ct)){
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) VALUES({w},{id},{"qa-existing"},{"qa-native-source"},1)""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest) VALUES({w},{id},1,{d.Exam},{d.Subject},9,{"topic"},{"prototype"},CAST({statement} AS jsonb),'exact',{contentDigest})""",ct);
        await tx.CommitAsync(ct);}
        var direct=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeUserPdfProof.RequireFreshAsync(db,w,loaded,ct,reviewPlan:true));Assert.Contains("DUPLICATE_CONDITION",direct.Message);
        // Same immutable condition in another exam but classified for this base
        // track is also a duplicate; no arbitrary cross-subject reads.
        await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTaskRevisions" SET exam={"ОГЭ"} WHERE workspace_id={w} AND task_id={id} AND revision=1""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic) VALUES({w},{id},1,{d.Exam},{d.Subject},9,{"topic"},{"prototype"})""",ct);
        var classification=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeUserPdfProof.RequireFreshAsync(db,w,loaded,ct,reviewPlan:true));Assert.Contains("DUPLICATE_CONDITION",classification.Message);
        Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={w}""").SingleAsync(ct));
    }
}
