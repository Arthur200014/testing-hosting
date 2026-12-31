using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace TestingHosting.Platform.Practice;

// Full original per-page drawing/glyph trees are verified once per package.
// A vector task can then prove every selected source path and mandatory clipping
// ancestor, not just an arbitrary screenshot digest or an invented image xref.
// The independently reviewed source-to-native rendering remains an owner attestation.
internal sealed record PracticeImportAuthorVectorPage(int Page,string LeafJson,string[] Siblings,string DrawingsJson,string GlyphsJson);
internal sealed record PracticeAuthorVectorRegion(string[] CropHex,int[] CropMilliPt,int[] DrawIndices,int[] GlyphIndices,int[] ContextIndices);
internal sealed record PracticeAuthorVectorFigure(int Page,string AssetId,int AssetBytes,string Mode,decimal RasterScale,string? NativeSvg,string? NativeSvgSha256,PracticeAuthorVectorRegion[] Regions,string SourceGeometrySha256);
internal sealed record PracticeAuthorDerivedSolutionFigure(string AssetId,int AssetBytes,string Provenance,int RasterScale,string NativeSvg,string NativeSvgSha256,string DerivationSha256);
internal static class PracticeAuthorVectorProof
{
    internal const string Schema="reviewed-author-corpus-v3", Root="463897385bbe1bb48e8f660b645b0cfca27a76b7dee9e895c8179a54c581f444", IndexSha="9f8a6ea5679deedc3103a14038a3b190b8dd8fa9625f12a1fa6c834706b77c20", ReceiptProvider="tas-bank-metadata-author-vector-corpus-v3";
    internal const int PageCount=1150;
    internal sealed record Drawing(string Kind,int Level,double[]? Rect,double Width);
    internal sealed record Page(int Number,Drawing[] Drawings,JsonElement[] Glyphs);
    private static bool Sha(string? v)=>PracticeAssetRef.ValidDigest(v);
    internal static string Hash(string v)=>Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(v)));
    private static byte[] Node(byte tag,byte[] a,byte[]? b=null){var bytes=new byte[1+a.Length+(b?.Length??0)];bytes[0]=tag;a.CopyTo(bytes,1);if(b is not null)b.CopyTo(bytes,1+a.Length);return SHA256.HashData(bytes);}
    private static string Merkle(JsonElement a,byte leaf,byte node)
    {
        var rows=a.EnumerateArray().Select(v=>Node(leaf,Encoding.UTF8.GetBytes(v.GetRawText()))).ToArray();if(rows.Length==0)return Convert.ToHexStringLower(SHA256.HashData([leaf]));
        while(rows.Length>1){var next=new byte[(rows.Length+1)/2][];for(var i=0;i<rows.Length;i+=2)next[i/2]=Node(node,rows[i],i+1<rows.Length?rows[i+1]:rows[i]);rows=next;}
        return Convert.ToHexStringLower(rows[0]);
    }
    internal static bool Inclusion(PracticeImportAuthorVectorPage p)
    {
        if(p.Page is <1 or >PageCount||p.LeafJson is not {Length:>0 and <=4096}||p.Siblings is not {Length:11}||p.Siblings.Any(x=>!Sha(x)))return false;
        var k=p.Page-1;var n=PageCount;var h=Node(0x10,Encoding.UTF8.GetBytes(p.LeafJson));
        foreach(var s in p.Siblings){if(n<=1)return false;var other=Convert.FromHexString(s);if(k%2==0){if(k+1>=n&&!h.SequenceEqual(other))return false;h=Node(0x11,h,other);}else h=Node(0x11,other,h);k/=2;n=(n+1)/2;}
        return n==1&&Convert.ToHexStringLower(h)==Root;
    }
    // Python float.hex is pinned losslessly; decode only finite bounded PDF geometry.
    private static double Hex(string? value)
    {
        if(value is null||value.Length>40||!Regex.IsMatch(value,@"\A-?0x[0-9a-f]+\.[0-9a-f]+p[+-]?[0-9]+\z"))throw new FormatException();var neg=value[0]=='-';var parts=value[(neg?3:2)..].Split('p');var m=parts[0].Split('.');var whole=Convert.ToInt64(m[0],16);double fraction=0,place=1.0/16;foreach(var c in m[1]){fraction+=(c<='9'?c-'0':c-'a'+10)*place;place/=16;}var exp=int.Parse(parts[1],CultureInfo.InvariantCulture);var d=Math.ScaleB(whole+fraction,exp);if(!double.IsFinite(d)||d>1_000_000)throw new FormatException();return neg?-d:d;
    }
    private static int Milli(double n)=>checked((int)Math.Floor(n*1000+0.5));
    private static JsonElement Field(JsonElement map,string k)
    {foreach(var e in map.EnumerateArray().Skip(1))if(e[0].GetString()==k)return e[1];return default;}
    private static double[] Rect(JsonElement v)
    {if(v.ValueKind!=JsonValueKind.Array||v.GetArrayLength()!=5||v[0].GetString()!="rect")throw new FormatException();return v.EnumerateArray().Skip(1).Select(a=>Hex(a.GetString())).ToArray();}
    private static double Width(JsonElement v)=>v.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined?0:v.ValueKind==JsonValueKind.Number?v.GetDouble():v[0].GetString()=="f"?Hex(v[1].GetString()):throw new FormatException();
    internal static Dictionary<int,Page>? VerifyPages(PracticeImportAuthorVectorPage[]? pages)
    {
        var result=new Dictionary<int,Page>();if(pages is null)return result;if(pages.Length is <1 or >PageCount)return null;
        try{
            foreach(var p in pages){if(p is null||result.ContainsKey(p.Page)||!Inclusion(p)||p.DrawingsJson is not {Length:>0 and <=2_000_000}||p.GlyphsJson is not {Length:>0 and <=1_000_000})return null;
                using var ld=JsonDocument.Parse(p.LeafJson,new JsonDocumentOptions{MaxDepth=12});using var dd=JsonDocument.Parse(p.DrawingsJson,new JsonDocumentOptions{MaxDepth=24});using var gd=JsonDocument.Parse(p.GlyphsJson,new JsonDocumentOptions{MaxDepth=12});var l=ld.RootElement;var dr=dd.RootElement;var gr=gd.RootElement;
                if(l.GetArrayLength()!=11||l[0].GetString()!="tas-mathstart-vector-page-v1"||l[1].GetString()!=PracticeAuthorCorpusProof.PdfSha||l[2].GetInt32()!=p.Page||dr.GetArrayLength()!=l[7].GetInt32()||gr.GetArrayLength()!=l[9].GetInt32()||Merkle(dr,0x20,0x21)!=l[8].GetString()||Merkle(gr,0x30,0x31)!=l[10].GetString())return null;
                var drawings=new List<Drawing>();foreach(var d in dr.EnumerateArray()){
                    if(d.GetArrayLength()!=5||d[0].GetString()!="tas-mathstart-vector-occurrence-v1"||d[1].GetString()!=PracticeAuthorCorpusProof.PdfSha||d[2].GetInt32()!=p.Page||d[3].GetInt32()!=drawings.Count||d[4][0].GetString()!="map")return null;
                    var map=d[4];var kind=Field(map,"type").GetString();var level=Field(map,"level").GetInt32();if(level<0||kind is not ("clip" or "group" or "s" or "f" or "fs"))return null;
                    var rect=kind is "clip" or "group"?null:Rect(Field(map,"rect"));var width=kind is "clip" or "group"?0:Width(Field(map,"width"));if(width<0)return null;drawings.Add(new(kind,level,rect,width));
                }
                var glyphs=gr.EnumerateArray().Select(g=>g.Clone()).ToArray();if(glyphs.Any(g=>g.GetArrayLength()!=8||g[0].GetInt32()!=p.Page||g[6].GetArrayLength()!=4))return null;
                result.Add(p.Page,new(p.Page,drawings.ToArray(),glyphs));
            }
            return result;
        }catch(Exception e) when(e is JsonException or InvalidOperationException or ArgumentException or FormatException or OverflowException){return null;}
    }
    private static bool Overlap(double[] a,double[] b)=>Math.Max(a[0],b[0])<=Math.Min(a[2],b[2])&&Math.Max(a[1],b[1])<=Math.Min(a[3],b[3]);
    private static int[] IntRect(JsonElement a)=>a.EnumerateArray().Select(x=>x.GetInt32()).ToArray();
    internal static bool Region(Page page,PracticeAuthorVectorRegion r,JsonElement source)
    {
        try{
            if(r is null||r.CropHex is not {Length:4}||r.CropMilliPt is not {Length:4}||r.DrawIndices is null||r.GlyphIndices is null||r.ContextIndices is null)return false;
            var crop=r.CropHex.Select(Hex).ToArray();var q=crop.Select(Milli).ToArray();if(!q.SequenceEqual(r.CropMilliPt)||q[2]<=q[0]||q[3]<=q[1]||q[2]-q[0]>500000||q[3]-q[1]>500000||(long)(q[2]-q[0])*(q[3]-q[1])>150000000000L)return false;
            var bands=source[6].EnumerateArray().Concat(source[18].ValueKind==JsonValueKind.Null?[]:source[18].EnumerateArray().ToArray());
            if(!bands.Any(b=>b[0].GetInt32()==page.Number&&b[1][0].GetInt32()<=q[0]&&b[1][1].GetInt32()<=q[1]&&q[2]<=b[1][2].GetInt32()&&q[3]<=b[1][3].GetInt32()))return false;
            if(page.Number==source[6][0][0].GetInt32()&&Overlap(q.Select(x=>(double)x).ToArray(),IntRect(source[5]).Select(x=>(double)x).ToArray()))return false;
            var draw=new List<int>();var ctx=new SortedSet<int>();var stack=new List<(int Level,int Index)>();
            for(var i=0;i<page.Drawings.Length;i++){var d=page.Drawings[i];while(stack.Count>0&&stack[^1].Level>=d.Level)stack.RemoveAt(stack.Count-1);if(d.Kind is "clip" or "group"){stack.Add((d.Level,i));continue;}var a=d.Rect!;var w=d.Width/2;var b=new[]{a[0]-w,a[1]-w,a[2]+w,a[3]+w};if(Overlap(b,crop)){draw.Add(i);foreach(var c in stack)ctx.Add(c.Index);}}
            var glyph=new List<int>();var text=new StringBuilder();for(var i=0;i<page.Glyphs.Length;i++){var g=page.Glyphs[i];var b=IntRect(g[6]);var x=(b[0]+b[2])/2;var y=(b[1]+b[3])/2;if(q[0]<=x&&x<q[2]&&q[1]<=y&&y<q[3]){glyph.Add(i);foreach(var c in g[5].EnumerateArray())text.Append(char.ConvertFromUtf32(c.GetInt32()));}}
            return draw.Count>0&&draw.SequenceEqual(r.DrawIndices)&&ctx.SequenceEqual(r.ContextIndices)&&glyph.SequenceEqual(r.GlyphIndices)&&!Regex.IsMatch(text.ToString(),"задача|аналог|ответ|найдите|вычислите",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        }catch(Exception e) when(e is JsonException or InvalidOperationException or ArgumentException or FormatException or OverflowException){return false;}
    }
    private static bool Svg(string? svg,string? digest)
    {
        if(svg is not {Length:>0 and <=1_000_000}||!Sha(digest)||Hash(svg)!=digest||svg.Contains("<!",StringComparison.Ordinal))return false;
        try{using var text=new StringReader(svg);using var reader=XmlReader.Create(text,new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=1_000_000});var doc=XDocument.Load(reader);if(doc.Root?.Name!="{http://www.w3.org/2000/svg}svg")return false;
            foreach(var e in doc.Descendants()){if(e.Name.NamespaceName!="http://www.w3.org/2000/svg"||e.Name.LocalName is not ("svg" or "rect" or "defs" or "clipPath" or "g" or "path" or "text" or "line" or "polygon" or "polyline" or "circle" or "ellipse" or "marker"))return false;foreach(var a in e.Attributes().Where(a=>!a.IsNamespaceDeclaration)){var k=a.Name.LocalName.ToLowerInvariant();var v=a.Value;if(k.StartsWith("on",StringComparison.Ordinal)||k.Contains("href",StringComparison.Ordinal)||k.Contains("style",StringComparison.Ordinal)||Regex.IsMatch(v,"https?:|data:|file:|javascript:",RegexOptions.IgnoreCase)||v.Contains("url(",StringComparison.Ordinal)&&!Regex.IsMatch(v,@"\Aurl\(#[a-zA-Z0-9_-]+\)\z"))return false;}}return true;
        }catch(XmlException){return false;}
    }
    internal static bool Derived(PracticeAuthorDerivedSolutionFigure f,Dictionary<string,PracticeImportAsset> assets)
    {
        return f is not null&&f.Provenance=="reviewed-derived-solution-not-source-figure"&&Sha(f.AssetId)&&assets.TryGetValue(f.AssetId,out var a)&&a.MediaType=="image/png"&&a.Bytes==f.AssetBytes&&f.RasterScale is >=1 and <=4&&Sha(f.DerivationSha256)&&Svg(f.NativeSvg,f.NativeSvgSha256);
    }
    internal static bool Figure(PracticeAuthorVectorFigure f,JsonElement source,Dictionary<int,Page> pages,Dictionary<string,PracticeImportAsset> assets)
    {
        if(f is null||!pages.TryGetValue(f.Page,out var page)||!Sha(f.AssetId)||!assets.TryGetValue(f.AssetId,out var a)||a.MediaType!="image/png"||a.Bytes!=f.AssetBytes||!Sha(f.SourceGeometrySha256)||(f.RasterScale is <1 or >4||f.RasterScale*2!=decimal.Truncate(f.RasterScale*2))||f.Regions is not {Length:>=1 and <=12}||!f.Regions.All(r=>Region(page,r,source)))return false;
        return f.Mode switch{"native-svg-raster"=>Svg(f.NativeSvg,f.NativeSvgSha256),"isolated-source-vector-raster"=>f.Regions.Length==1&&f.NativeSvg is null&&f.NativeSvgSha256 is null,_=>false};
    }
}
