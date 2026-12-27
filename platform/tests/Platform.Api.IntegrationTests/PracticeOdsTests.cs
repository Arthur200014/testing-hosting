using System.IO.Compression;
using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeOdsTests
{
    private const string Mime="application/vnd.oasis.opendocument.spreadsheet";
    private const string Content="""
        <?xml version="1.0" encoding="UTF-8"?>
        <office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:body><office:spreadsheet><table:table table:name="Data"><table:table-row><table:table-cell office:value-type="string"><text:p>Literal</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="-42.5"><text:p>-42.5</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>
        """;
    private const string Manifest="""
        <?xml version="1.0" encoding="UTF-8"?>
        <manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>
        """;
    private static byte[] Zip(params (string Name,byte[] Bytes,CompressionLevel Level)[] entries)
    {
        using var buffer=new MemoryStream();
        using(var archive=new ZipArchive(buffer,ZipArchiveMode.Create,true))
        {
            foreach(var (name,bytes,level) in entries)
            {
                var e=archive.CreateEntry(name,level);e.ExternalAttributes=0;
                using var output=e.Open();output.Write(bytes);
            }
        }
        return buffer.ToArray();
    }
    private static byte[] Ods(string content=Content,string manifest=Manifest,string mime=Mime,string? extra=null)
    {
        var entries=new List<(string,byte[],CompressionLevel)>{
            ("mimetype",Encoding.UTF8.GetBytes(mime),CompressionLevel.NoCompression),
            ("content.xml",Encoding.UTF8.GetBytes(content),CompressionLevel.Optimal),
            ("META-INF/manifest.xml",Encoding.UTF8.GetBytes(manifest),CompressionLevel.Optimal)};
        if(extra is not null)entries.Add((extra,Encoding.UTF8.GetBytes("payload"),CompressionLevel.Optimal));
        return Zip(entries.ToArray());
    }
    private static string Hash(byte[] bytes)=>Convert.ToHexStringLower(SHA256.HashData(bytes));
    private static bool Valid(byte[] bytes)
    {
        string sha=Hash(bytes);return new PracticeAssetRef(Guid.NewGuid(),sha,sha,Mime,bytes.Length).Matches(bytes);
    }

    [Fact]
    public void DataOnlyOdsValidatesAndKeepsExistingTextContract()
    {
        Assert.True(Valid(Ods()));
        Assert.True(PracticeAssetRef.ValidAttachmentName("data file.ods"));
        Assert.True(PracticeAssetRef.ValidAttachmentName("existing.txt"));
        Assert.False(PracticeAssetRef.ValidAttachmentName("../data.ods"));
        Assert.False(PracticeAssetRef.ValidAttachmentName("bad..ods"));
        Assert.False(PracticeAssetRef.ValidAttachmentName("data.xlsx"));
        Assert.False(PracticeAssetRef.ValidAttachmentName("data .ods"));
        var bytes=Ods();string sha=Hash(bytes);
        Assert.False(new PracticeAssetRef(Guid.NewGuid(),sha,sha,"text/plain",bytes.Length).Matches(bytes));
        Assert.False(new PracticeAssetRef(Guid.NewGuid(),new string('a',64),new string('a',64),Mime,bytes.Length).Matches(bytes));
    }

    [Fact]
    public void ActiveComplexOrMalformedOdsAreRejectedBeforeStorage()
    {
        var active=new[]{
            Ods(Content.Replace("<office:body>","<office:scripts/><office:body>")),
            Ods(Content.Replace("office:value-type=\"float\"","table:formula=\"of:=1+1\" office:value-type=\"float\"")),
            Ods(Content.Replace("office:value-type=\"float\"","table:number-columns-repeated=\"100000\" office:value-type=\"float\"")),
            Ods(Content.Replace("office:value-type=\"float\"","xlink:href=\"https://example.invalid\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" office:value-type=\"float\"")),
            Ods(Content.Replace("office:value=\"-42.5\"","office:value=\"NaN\"")),
            Ods(Content.Replace("<text:p>Literal</text:p>","<text:p>"+new string('x',1000000)+"</text:p>")),
            Ods(Content.Replace("<office:body>","<?danger exec?><office:body>")),
            Ods(Content.Replace("<office:body>","<office:binary-data>payload</office:binary-data><office:body>")),
            Ods(Content.Replace("<office:document-content", "<!DOCTYPE a [<!ENTITY x SYSTEM 'file:///etc/passwd'>]><office:document-content")),
            Ods(manifest:Manifest.Replace("content.xml","../content.xml")),
            Ods(mime:"application/vnd.oasis.opendocument.text"),
            Ods(extra:"settings.xml"),Ods(extra:"Basic/script.xml"),Ods(extra:"../escape"),Ods(extra:"content.xml"),
            Ods().Concat(new byte[]{1,2,3}).ToArray(),
            Ods()[..^1],
        };
        foreach(var bytes in active)Assert.False(Valid(bytes));
        var corrupt=Ods();corrupt[45]^=1;Assert.False(Valid(corrupt));
    }

    [Fact]
    public void DeflateMustConsumeExactAdvertisedPayloadAndReachEndMarker()
    {
        byte[] good=Ods();
        static int U16(byte[] b,int at)=>BinaryPrimitives.ReadUInt16LittleEndian(b.AsSpan(at,2));
        static int U32(byte[] b,int at)=>checked((int)BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(at,4)));
        static void P32(byte[] b,int at,int v)=>BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(at,4),checked((uint)v));
        int cd=U32(good,good.Length-6),c2=cd+46+U16(good,cd+28),c3=c2+46+U16(good,c2+28);
        int l2=U32(good,c2+42),l3=U32(good,c3+42),start=l2+30+U16(good,l2+26);
        var invalid=good.ToArray();invalid[start]=0x07;Assert.False(Valid(invalid));
        byte[] ChangedTail(int removed,byte[] tail)
        {
            int delta=tail.Length-removed;var v=good[..(l3-removed)].Concat(tail).Concat(good[l3..]).ToArray();
            P32(v,l2+18,U32(good,l2+18)+delta);P32(v,c2+delta+20,U32(good,c2+20)+delta);
            P32(v,c3+delta+42,l3+delta);P32(v,v.Length-6,cd+delta);return v;
        }
        Assert.False(Valid(ChangedTail(0,"opaque-tail"u8.ToArray())));
        Assert.False(Valid(ChangedTail(1,Array.Empty<byte>())));
    }

    [Theory]
    [InlineData("data.ods","attachment","ods",true)]
    [InlineData("data.txt","attachment","ods",false)]
    [InlineData("data.ods","attachment","txt",false)]
    [InlineData("data.ods","image","ods",false)]
    public async Task OwnerPackagePlanRequiresExactAttachmentNameMediaAndCanonicalEntry(string name,string kind,string extension,bool expected)
    {
        byte[] ods=Ods();string sha=Hash(ods),entry="assets/"+sha+"."+extension;
        var manifest=JsonSerializer.SerializeToUtf8Bytes(new{
            schemaVersion=1,source=new{provider="synthetic",snapshotId="data-ods-plan"},
            tasks=new[]{new{sourceId="synthetic-ods",sourceUrl="https://example.invalid/task/ods",exam="ОГЭ",subject="Информатика",number=14,topic="Табличные данные",subtopic="Тренировка",
                memberships=new[]{new{bankId="synthetic",title="Тест"}},statement=new[]{new{type=kind,assetId=sha,alt=name}},answer=new{kind="exact",accepted=new[]{"42"}},
                solutions=new[]{new{title="Решение",blocks=new[]{new{type="text",text="Ответ 42."}}}}}},
            assets=new[]{new{id=sha,sha256=sha,mediaType=Mime,file=entry,bytes=ods.Length}},variants=Array.Empty<object>(),skills=Array.Empty<object>(),quarantine=Array.Empty<object>()
        });
        var package=Zip(("manifest.json",manifest,CompressionLevel.Optimal),(entry,ods,CompressionLevel.Optimal));
        var tmp=Directory.CreateTempSubdirectory("practice-ods-test-");
        try{
            if(expected)
            {
                var plan=await PracticeOwnerImportEndpoints.LoadZipAsync(package,tmp.FullName,CancellationToken.None);
                Assert.Equal(1,plan.Content.Summary.Tasks);Assert.Equal((long)ods.Length,plan.Content.Summary.AssetBytes);
                Assert.Equal(ods,File.ReadAllBytes(Path.Combine(tmp.FullName,"assets",sha+".ods")));
            }
            else await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOwnerImportEndpoints.LoadZipAsync(package,tmp.FullName,CancellationToken.None));
        }
        finally{tmp.Delete(true);}
    }
}
