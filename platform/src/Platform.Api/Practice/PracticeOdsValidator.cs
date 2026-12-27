using System.Buffers.Binary;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;

namespace TestingHosting.Platform.Practice;

// Conservative data-only ODS profile. Only the three mandatory ODF parts
// are accepted. Rich office documents (styles/settings/scripts/embeddings)
// remain quarantined, not rewritten. Never extract, render or execute them.
internal static class PracticeOdsValidator
{
    internal const string MediaType="application/vnd.oasis.opendocument.spreadsheet";
    private const int MaxContent=4*1024*1024, MaxManifest=64*1024, MaxNodes=100000;
    private const string Office="urn:oasis:names:tc:opendocument:xmlns:office:1.0",
        Table="urn:oasis:names:tc:opendocument:xmlns:table:1.0",
        Text="urn:oasis:names:tc:opendocument:xmlns:text:1.0",
        Manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0",
        Xmlns="http://www.w3.org/2000/xmlns/";
    private static readonly UTF8Encoding StrictUtf8=new(false,true);
    private sealed record Entry(string Name,int Offset,int Compressed,int Length,uint Crc,int Method);
    private static ushort U16(byte[] b,int at)=>BinaryPrimitives.ReadUInt16LittleEndian(b.AsSpan(at,2));
    private static uint U32(byte[] b,int at)=>BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(at,4));
    private static int Cap(string name)=>name switch{"mimetype"=>MediaType.Length,"content.xml"=>MaxContent,"META-INF/manifest.xml"=>MaxManifest,_=>0};
    private static uint Crc32(byte[] data)
    {
        uint crc=0xffffffff;
        foreach(byte x in data)
        {
            crc^=x;
            for(int i=0;i<8;i++)crc=(crc&1)!=0?(crc>>1)^0xedb88320u:crc>>1;
        }
        return ~crc;
    }

    // The local and central headers must agree, the three data segments must
    // be contiguous, and EOCD must end the file. No ZIP64, extra fields,
    // descriptors, encryption, comments, symlinks, unknown methods or entries.
    private static List<Entry>? Directory(byte[] b)
    {
        if(b.Length<22||b.Length>PracticeAssetRef.MaxTextBytes)return null;
        int end=b.Length-22;
        if(U32(b,end)!=0x06054b50||U16(b,end+4)!=0||U16(b,end+6)!=0||U16(b,end+8)!=3||
            U16(b,end+10)!=3||U16(b,end+20)!=0)return null;
        var cdOffset=U32(b,end+16);var cdLength=U32(b,end+12);
        if(cdOffset>(uint)end||cdLength!=(uint)end-cdOffset)return null;
        int cd=(int)cdOffset, local=0;var entries=new List<Entry>(3);var names=new HashSet<string>(StringComparer.Ordinal);
        for(int i=0;i<3;i++)
        {
            if(cd>end-46||U32(b,cd)!=0x02014b50)return null;
            int flags=U16(b,cd+8),method=U16(b,cd+10),nameLength=U16(b,cd+28);
            var compressed=U32(b,cd+20);var length=U32(b,cd+24);var crc=U32(b,cd+16);
            var attr=U32(b,cd+38);var mode=(attr>>16)&0xf000;
            if((flags&~0x0800)!=0||method is not (0 or 8)||U16(b,cd+30)!=0||U16(b,cd+32)!=0||
                U16(b,cd+34)!=0||U32(b,cd+42)!=(uint)local||nameLength is <1 or >64||
                cd+46+nameLength>end||(mode!=0&&mode!=0x8000)||(attr&0x410)!=0)return null;
            string name=StrictUtf8.GetString(b,cd+46,nameLength);
            if(!names.Add(name)||Cap(name)==0||length==0||length>(uint)Cap(name)||
                compressed==0||compressed>(uint)b.Length||length>100L*compressed||
                method==0&&compressed!=length)return null;
            if(i==0&&(name!="mimetype"||method!=0||length!=MediaType.Length))return null;
            if(local>(int)cdOffset-30||U32(b,local)!=0x04034b50||
                U16(b,local+6)!=flags||U16(b,local+8)!=method||U32(b,local+14)!=crc||
                U32(b,local+18)!=compressed||U32(b,local+22)!=length||U16(b,local+26)!=nameLength||
                U16(b,local+28)!=0||local+30+nameLength>(int)cdOffset||
                !b.AsSpan(local+30,nameLength).SequenceEqual(b.AsSpan(cd+46,nameLength)))return null;
            int start=local+30+nameLength;
            if(compressed>(uint)((int)cdOffset-start))return null;
            entries.Add(new(name,start,(int)compressed,(int)length,crc,method));
            local=start+(int)compressed;cd+=46+nameLength;
        }
        return cd==end&&local==(int)cdOffset&&names.SetEquals(["mimetype","content.xml","META-INF/manifest.xml"])?entries:null;
    }

    // DeflateStream can otherwise buffer and silently discard bytes beyond a
    // valid DEFLATE end marker. A one-byte bounded source makes its consumption
    // observable; asking for EOF before reaching the marker means truncation.
    private sealed class ExactDeflateInput(byte[] bytes,int offset,int size):MemoryStream(bytes,offset,size,false,false)
    {
        internal bool EndRequested{get;private set;}
        public override int Read(byte[] buffer,int offset,int count)
        {
            if(count==0)return 0;
            int n=base.Read(buffer,offset,1);if(n==0)EndRequested=true;return n;
        }
        public override int Read(Span<byte> buffer)
        {
            if(buffer.Length==0)return 0;
            int n=base.Read(buffer[..1]);if(n==0)EndRequested=true;return n;
        }
        public override int ReadByte()
        {
            int n=base.ReadByte();if(n<0)EndRequested=true;return n;
        }
    }

    private static byte[]? Decode(byte[] bytes,Entry entry)
    {
        if(entry.Method==0)return bytes.AsSpan(entry.Offset,entry.Length).ToArray();
        using var source=new ExactDeflateInput(bytes,entry.Offset,entry.Compressed);
        using var decoder=new DeflateStream(source,CompressionMode.Decompress,true);
        var data=new byte[entry.Length];decoder.ReadExactly(data);
        if(decoder.ReadByte()!=-1||source.EndRequested||source.Position!=entry.Compressed)return null;
        return data;
    }

    internal static bool Valid(byte[] bytes)
    {
        try
        {
            var entries=Directory(bytes);if(entries is null)return false;
            using var archive=new ZipArchive(new MemoryStream(bytes,false),ZipArchiveMode.Read,false);
            if(archive.Entries.Count!=3)return false;
            foreach(var e in entries)
            {
                var item=archive.GetEntry(e.Name);if(item is null||item.Length!=e.Length||item.CompressedLength!=e.Compressed)return false;
                var data=Decode(bytes,e);
                if(data is null||data.Length!=e.Length||Crc32(data)!=e.Crc)return false;
                if(e.Name=="mimetype"){if(!data.AsSpan().SequenceEqual(Encoding.ASCII.GetBytes(MediaType)))return false;}
                else if(!ValidXml(data,e.Name=="META-INF/manifest.xml"))return false;
            }
            return true;
        }
        catch(Exception ex) when(ex is IOException or InvalidDataException or ArgumentException or XmlException or OverflowException or InvalidOperationException or NotSupportedException)
        {return false;}
    }

    private static bool ValidXml(byte[] bytes,bool manifest)
    {
        // Force UTF-8 rather than trusting a document-supplied encoding.
        string xml=StrictUtf8.GetString(bytes);
        using var reader=XmlReader.Create(new StringReader(xml),new XmlReaderSettings{
            DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=manifest?MaxManifest:MaxContent,
            MaxCharactersFromEntities=0,IgnoreComments=false,IgnoreProcessingInstructions=false});
        var stack=new string[8];var children=new int[8];var manifestPaths=new HashSet<string>(StringComparer.Ordinal);
        int nodes=0,tables=0,rows=0,cells=0,tableRows=0,rowCells=0,roots=0;
        while(reader.Read())
        {
            if(++nodes>MaxNodes||reader.Depth>=stack.Length)return false;
            int depth=reader.Depth;
            if(reader.NodeType==XmlNodeType.XmlDeclaration)
            {
                var encoding=reader.GetAttribute("encoding");
                if(encoding is not null&&!string.Equals(encoding,"UTF-8",StringComparison.OrdinalIgnoreCase))return false;
                continue;
            }
            if(reader.NodeType is XmlNodeType.Whitespace or XmlNodeType.SignificantWhitespace)continue;
            if(reader.NodeType is XmlNodeType.Text or XmlNodeType.CDATA)
            {
                if(depth==0||stack[depth-1]!="p"&&!string.IsNullOrWhiteSpace(reader.Value)||reader.Value.Length>32768)return false;
                continue;
            }
            if(reader.NodeType==XmlNodeType.EndElement)
            {
                if(!Complete(stack[depth],children[depth]))return false;
                continue;
            }
            if(reader.NodeType!=XmlNodeType.Element)return false;
            string local=reader.LocalName,ns=reader.NamespaceURI,parent=depth==0?"":stack[depth-1];
            if(depth==0){if(++roots!=1)return false;}
            else children[depth-1]++;
            stack[depth]=local;children[depth]=0;
            if(manifest)
            {
                if(ns!=Manifest||!((depth==0&&local=="manifest")||(depth==1&&parent=="manifest"&&local=="file-entry")))return false;
            }
            else
            {
                bool allowed=(ns,local,parent) switch{
                    (Office,"document-content","")=>depth==0,(Office,"body","document-content")=>true,
                    (Office,"spreadsheet","body")=>true,(Table,"table","spreadsheet")=>true,
                    (Table,"table-row","table")=>true,(Table,"table-cell","table-row")=>true,
                    (Text,"p","table-cell")=>true,_=>false};
                if(!allowed)return false;
                if(local=="table"){if(++tables>16)return false;tableRows=0;}
                if(local=="table-row"){if(++rows>20000||++tableRows>10000)return false;rowCells=0;}
                if(local=="table-cell"&&(++cells>50000||++rowCells>256))return false;
            }
            var attrs=new Dictionary<string,string>(StringComparer.Ordinal);
            if(reader.MoveToFirstAttribute())do
            {
                if(reader.NamespaceURI==Xmlns)continue;
                if(reader.Value.Length>4096)return false;
                string key=reader.NamespaceURI+"|"+reader.LocalName;
                if(!attrs.TryAdd(key,reader.Value))return false;
            }while(reader.MoveToNextAttribute());
            reader.MoveToElement();
            bool Attrs(params string[] allowed)=>attrs.Keys.All(k=>allowed.Contains(k,StringComparer.Ordinal));
            string? Attr(string n,string name)=>attrs.GetValueOrDefault(n+"|"+name);
            if(manifest)
            {
                if(local=="manifest"){if(!Attrs(Manifest+"|version")||Attr(Manifest,"version") is not ("1.2" or "1.3"))return false;}
                else
                {
                    if(!Attrs(Manifest+"|full-path",Manifest+"|media-type",Manifest+"|version"))return false;
                    string? path=Attr(Manifest,"full-path"),media=Attr(Manifest,"media-type"),version=Attr(Manifest,"version");
                    if(path is null||!manifestPaths.Add(path)||version is not (null or "1.2" or "1.3")||
                        !(path=="/"&&media==MediaType||path=="content.xml"&&media=="text/xml"))return false;
                }
            }
            else if(local=="document-content"){if(!Attrs(Office+"|version")||Attr(Office,"version") is not ("1.2" or "1.3"))return false;}
            else if(local=="table")
            {
                if(!Attrs(Table+"|name")||Attr(Table,"name") is not {Length:>0 and <=128})return false;
            }
            else if(local=="table-cell")
            {
                if(!Attrs(Office+"|value-type",Office+"|value",Office+"|string-value"))return false;
                string? type=Attr(Office,"value-type"),value=Attr(Office,"value");
                // Only plain scalar values; never formulas, external hrefs, links,
                // events, repeats or dynamic table constructs.
                if(type is not (null or "string" or "float"))return false;
                if(type=="float"&&(value is null||!Regex.IsMatch(value,@"\A[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?\z",RegexOptions.CultureInvariant)||!double.TryParse(value,System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out double f)||!double.IsFinite(f)))return false;
                if(type!="float"&&value is not null)return false;
                if(Attr(Office,"string-value") is not null&&type!="string")return false;
            }
            else if(attrs.Count!=0)return false;
            if(reader.IsEmptyElement&&!Complete(local,0))return false;
        }
        return roots==1&&(manifest?manifestPaths.SetEquals(["/","content.xml"]):tables>0&&rows>0&&cells>0);
    }
    private static bool Complete(string local,int count)=>local switch{
        "document-content" or "body"=>count==1,"spreadsheet" or "table" or "table-row"=>count>0,
        "manifest"=>count==2,"file-entry" or "p"=>count==0,_=>true};
}
