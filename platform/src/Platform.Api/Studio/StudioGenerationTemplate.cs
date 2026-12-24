using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioGeneratedCandidate(JsonElement Document, string InputSha256, string DocumentSha256,
    string TemplateVersion, string Provider, string Model);

// Closed local teaching templates. Teacher-authored content stays text; there is
// no URL, external provider, expression evaluation, or automatic publication.
internal static class StudioGenerationTemplate
{
    internal const string Version = "studio-template-v1";
    internal const string Provider = "local-deterministic";
    internal const string Model = "template-v1";
    internal const int MaximumInputBytes = 4096;
    internal const string DocumentSchemaSha256 = "eeca373dfd4198e6f94df5c0f9aaa3b1631efb8bb8664cc145381ebf54d19c5f";
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    internal sealed record Choice(string Id, string Label);
    internal static IReadOnlyList<Choice> Choices { get; } = Array.AsReadOnly(new Choice[]
    {
        new("parameter-level", "Параметр как уровень графика"),
        new("right-triangle", "Прямоугольный треугольник"),
        new("circle-radius", "Окружность"),
        new("cube", "Куб"),
        new("cuboid", "Прямоугольный параллелепипед"),
        new("square-pyramid", "Квадратная пирамида"),
        new("fact-matching", "Теория и сопоставление по вашим фактам"),
    });

    private abstract record Options;
    private sealed record ParameterOptions(int[] Levels) : Options;
    private sealed record TriangleOptions(int Width, int Height) : Options;
    private sealed record CircleOptions(int Radius) : Options;
    private sealed record CubeOptions(int Side) : Options;
    private sealed record CuboidOptions(int Width, int Depth, int Height) : Options;
    private sealed record PyramidOptions(int Side, int Height) : Options;
    private sealed record FactPair(string Term, string Definition);
    private sealed record FactOptions(string Intro, FactPair[] Pairs) : Options;
    private sealed record Spec(string Template, string Title, Options Options);
    private sealed record Point2(string Id, string Label, double X, double Y);
    private sealed record Line2(string From, string To);
    private sealed record Circle2(string Center, double Radius);
    private sealed record Vertex(string Label, double X, double Y, double Z);
    private sealed record Edge3(int From, int To);
    private sealed record GraphPoint(double X, double Y);

    internal static bool TryNormalizeRequest(ReadOnlyMemory<byte> request, out string? canonicalSpec,
        out string? inputSha256, out string? issue)
    {
        canonicalSpec = null; inputSha256 = null;
        if (!TryRead(request, out var spec, out issue)) return false;
        canonicalSpec = CanonicalSpec(spec!);
        if (Encoding.UTF8.GetByteCount(canonicalSpec) > MaximumInputBytes)
        { canonicalSpec = null; issue = "invalid_generation_spec"; return false; }
        inputSha256 = Hash(canonicalSpec);
        return true;
    }

    internal static bool TryGenerate(ReadOnlyMemory<byte> request, out StudioGeneratedCandidate? candidate, out string? issue)
    {
        candidate = null;
        if (!TryRead(request, out var spec, out issue)) return false;
        var canonicalSpec = CanonicalSpec(spec!);
        if (Encoding.UTF8.GetByteCount(canonicalSpec) > MaximumInputBytes)
        { issue = "invalid_generation_spec"; return false; }
        var document = Generate(spec!);
        issue = Validate(spec!, document);
        if (issue is not null) return false;
        candidate = new(document, Hash(canonicalSpec), Hash(StudioDocument.CanonicalJson(document)),
            Version, Provider, Model);
        return true;
    }

    // Re-check the actual candidate, including its mathematical values, before
    // accepting a durable provider result. Schema validity alone is insufficient.
    internal static string? ValidateCandidate(ReadOnlyMemory<byte> request, JsonElement document)
    {
        if (!TryRead(request, out var spec, out var issue)) return issue;
        return Encoding.UTF8.GetByteCount(CanonicalSpec(spec!)) <= MaximumInputBytes
            ? Validate(spec!, document) : "invalid_generation_spec";
    }

    private static string Hash(string value) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    private static string CanonicalSpec(Spec spec) => StudioDocument.CanonicalJson(JsonSerializer.SerializeToElement(new
    {
        schemaVersion = 1, template = spec.Template, title = spec.Title, options = spec.Options switch
        {
            ParameterOptions p => (object)p, TriangleOptions p => p, CircleOptions p => p,
            CubeOptions p => p, CuboidOptions p => p, PyramidOptions p => p, FactOptions p => p,
            _ => throw new InvalidOperationException("Unsupported template.")
        }
    }, Wire));

    private static bool Shape(JsonElement value, params string[] fields) =>
        value.ValueKind == JsonValueKind.Object &&
        value.EnumerateObject().Select(x => x.Name).Order(StringComparer.Ordinal)
            .SequenceEqual(fields.Order(StringComparer.Ordinal), StringComparer.Ordinal);

    private static bool Plain(JsonElement value, int maximum, out string text, bool multiline = false)
    {
        text = "";
        if (value.ValueKind != JsonValueKind.String) return false;
        text = (value.GetString() ?? "").Trim();
        if (text.Length == 0 || text.EnumerateRunes().Count() > maximum ||
            text.Any(c => char.IsControl(c) && !(multiline && (c is '\n' or '\r' or '\t'))) ||
            text.EnumerateRunes().Any(r => Rune.GetUnicodeCategory(r) is System.Globalization.UnicodeCategory.Format
                or System.Globalization.UnicodeCategory.Surrogate) ||
            text.Contains("http://", StringComparison.OrdinalIgnoreCase) ||
            text.Contains("https://", StringComparison.OrdinalIgnoreCase) ||
            text.Contains("www.", StringComparison.OrdinalIgnoreCase) ||
            text.Contains("javascript:", StringComparison.OrdinalIgnoreCase) ||
            text.Contains("data:", StringComparison.OrdinalIgnoreCase)) return false;
        // Reuse the same inert text validation as ordinary Studio; this also
        // rejects invalid Unicode/hidden controls and HTML-like markup.
        var witness = Doc("Проверка", [Theory(text)]);
        return StudioDocument.Validate(witness).Count == 0;
    }

    private static bool Integer(JsonElement value, int min, int max, out int number)
    {
        number = 0;
        return value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out number) &&
            number >= min && number <= max;
    }
    private static bool Integer(JsonElement value, string name, int min, int max, out int number)
    {
        number = 0;
        return value.TryGetProperty(name, out var current) && Integer(current, min, max, out number);
    }

    private static bool TryRead(ReadOnlyMemory<byte> json, out Spec? spec, out string? issue)
    {
        spec = null; issue = "invalid_generation_spec";
        if (json.Length is < 1 or > MaximumInputBytes) return false;
        try
        {
            using var parsed = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 7 });
            var value = parsed.RootElement;
            if (!Shape(value, "schemaVersion", "template", "title", "options") ||
                !Integer(value.GetProperty("schemaVersion"), 1, 1, out _) ||
                value.GetProperty("template").ValueKind != JsonValueKind.String ||
                !Plain(value.GetProperty("title"), 140, out var title)) return false;
            var id = value.GetProperty("template").GetString()!;
            var options = value.GetProperty("options");
            if (options.ValueKind != JsonValueKind.Object) return false;
            Options? typed = id switch
            {
                "parameter-level" => ReadParameter(options),
                "right-triangle" when Shape(options,"width","height") &&
                    Integer(options,"width",1,20,out var width) && Integer(options,"height",1,20,out var height) =>
                    new TriangleOptions(width,height),
                "circle-radius" when Shape(options,"radius") && Integer(options,"radius",1,20,out var radius) =>
                    new CircleOptions(radius),
                "cube" when Shape(options,"side") && Integer(options,"side",1,20,out var side) =>
                    new CubeOptions(side),
                "cuboid" when Shape(options,"width","depth","height") &&
                    Integer(options,"width",1,20,out var a) && Integer(options,"depth",1,20,out var b) &&
                    Integer(options,"height",1,20,out var c) => new CuboidOptions(a,b,c),
                "square-pyramid" when Shape(options,"side","height") && Integer(options,"side",1,20,out var baseSide) &&
                    Integer(options,"height",3,30,out var pyramidHeight) && pyramidHeight%3==0 =>
                    new PyramidOptions(baseSide,pyramidHeight),
                "fact-matching" => ReadFacts(options),
                _ => null
            };
            if (typed is null) return false;
            spec = new(id,title,typed); issue = null; return true;
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException or ArgumentException)
        { return false; }
    }

    private static ParameterOptions? ReadParameter(JsonElement options)
    {
        if (!Shape(options,"levels")) return null;
        var value=options.GetProperty("levels");
        if(value.ValueKind!=JsonValueKind.Array||value.GetArrayLength() is <1 or >5)return null;
        var levels=new List<int>();
        foreach(var level in value.EnumerateArray())
        {
            if(!Integer(level,-10,10,out var n)||levels.Contains(n))return null;
            levels.Add(n);
        }
        return new(levels.ToArray());
    }

    private static FactOptions? ReadFacts(JsonElement options)
    {
        if(!Shape(options,"intro","pairs")||!Plain(options.GetProperty("intro"),800,out var intro,multiline:true))return null;
        var pairs=options.GetProperty("pairs");
        if(pairs.ValueKind!=JsonValueKind.Array||pairs.GetArrayLength() is <2 or >6)return null;
        var facts=new List<FactPair>();
        foreach(var pair in pairs.EnumerateArray())
        {
            if(!Shape(pair,"term","definition")||!Plain(pair.GetProperty("term"),120,out var term)||
                !Plain(pair.GetProperty("definition"),160,out var definition,multiline:true)||
                facts.Any(x=>x.Term==term||x.Definition==definition))return null;
            facts.Add(new(term,definition));
        }
        return new(intro,facts.ToArray());
    }

    private static JsonElement Doc(string title, object[] blocks) =>
        JsonSerializer.SerializeToElement(new {schemaVersion=1,title,pages=new[]{new {id="page-1",blocks}}},Wire);
    private static object Block(string id,string type,object config) => new {id,type,version=1,config};
    private static object Theory(string text) => Block("theory-1","theory",new {text});
    private static object Question(string id,string prompt,double answer) => new {id,type="numeric-question",version=1,
        config=new {prompt},rubric=new {correctAnswer=answer,tolerance=0}};
    private const string ParameterTheory="Число решений уравнения x² = a равно числу точек пересечения графика y = x² и горизонтальной прямой y = a. При a < 0 решений нет, при a = 0 решение одно, при a > 0 два.";
    private static string RootsPrompt(int a)=>"Сколько решений уравнения x² = a, если a = "+a.ToString(System.Globalization.CultureInfo.InvariantCulture)+"?";
    private const string TrianglePrompt="Найдите площадь треугольника ABC.";
    private const string CirclePrompt="Найдите диаметр окружности.";
    private const string VolumePrompt="Найдите объём многогранника.";
    private const string SurfacePrompt="Найдите площадь полной поверхности.";
    private const string FactPrompt="Соотнесите каждый термин с определением по вашему учебному материалу.";
    private static string TriangleTheory(int a,int b)=>FormattableString.Invariant($"Катеты AB = {a}, AC = {b}. Площадь прямоугольного треугольника равна половине произведения катетов.");
    private static string CircleTheory(int r)=>FormattableString.Invariant($"Радиус OA = {r}. Диаметр окружности равен двум радиусам.");
    private static string BoxTheory(int a,int b,int c)=>FormattableString.Invariant($"Размеры прямоугольного параллелепипеда: {a}, {b}, {c}. Объём равен произведению трёх размеров. Полная поверхность состоит из трёх пар равных прямоугольников.");
    private static string PyramidTheory(int s,int h)=>FormattableString.Invariant($"Основание пирамиды ABCD — квадрат со стороной {s}. Высота равна {h}, вершина расположена над центром основания. Объём равен одной трети произведения площади основания на высоту.");

    private static JsonElement Generate(Spec spec)=>spec.Options switch
    {
        ParameterOptions p=>Doc(spec.Title,[Theory(ParameterTheory),
            Block("graph-1","graph",new {label="График y = x² и уровень a",
                points=Enumerable.Range(0,33).Select(i=>{double x=(i-16)/4d;return new GraphPoint(x,x*x);}).ToArray(),
                parameter=new {label="a",min=-10,max=10,step=1,initial=p.Levels[0]}}),
            .. p.Levels.Select((a,i)=>Question("question-"+(i+1),RootsPrompt(a),a<0?0:a==0?1:2))]),
        TriangleOptions p=>Doc(spec.Title,[Theory(TriangleTheory(p.Width,p.Height)),Block("geometry-1","geometry",new {
            label="Прямоугольный треугольник ABC",
            points=new Point2[]{new("a","A",0,0),new("b","B",p.Width,0),new("c","C",0,p.Height)},
            lines=new Line2[]{new("a","b"),new("b","c"),new("c","a")},circles=Array.Empty<Circle2>()}),
            Question("question-1",TrianglePrompt,p.Width*p.Height/2d)]),
        CircleOptions p=>Doc(spec.Title,[Theory(CircleTheory(p.Radius)),Block("geometry-1","geometry",new {
            label="Окружность с центром O",points=new Point2[]{new("o","O",0,0),new("a","A",p.Radius,0)},
            lines=new Line2[]{new("o","a")},circles=new Circle2[]{new("o",p.Radius)}}),
            Question("question-1",CirclePrompt,2*p.Radius)]),
        CubeOptions p=>Box(spec.Title,p.Side,p.Side,p.Side,"Куб"),
        CuboidOptions p=>Box(spec.Title,p.Width,p.Depth,p.Height,"Прямоугольный параллелепипед"),
        PyramidOptions p=>Doc(spec.Title,[Theory(PyramidTheory(p.Side,p.Height)),
            Block("geometry-1","geometry-3d",new {label="Квадратная пирамида SABCD",
                vertices=new Vertex[]{new("A",0,0,0),new("B",p.Side,0,0),new("C",p.Side,p.Side,0),new("D",0,p.Side,0),
                    new("S",p.Side/2d,p.Side/2d,p.Height)},
                edges=new Edge3[]{new(0,1),new(1,2),new(2,3),new(3,0),new(0,4),new(1,4),new(2,4),new(3,4)}}),
            Question("question-1",VolumePrompt,p.Side*p.Side*p.Height/3d)]),
        FactOptions p=>Doc(spec.Title,[Theory(p.Intro),Block("matching-1","matching",new {prompt=FactPrompt,
            pairs=p.Pairs.Select((pair,i)=>new {id="pair-"+(i+1),left=pair.Term,right=pair.Definition}).ToArray()})]),
        _=>throw new InvalidOperationException("Unsupported template.")
    };

    private static JsonElement Box(string title,int a,int b,int c,string label)=>Doc(title,[Theory(BoxTheory(a,b,c)),
        Block("geometry-1","geometry-3d",new {label,vertices=new Vertex[]{
            new("A",0,0,0),new("B",a,0,0),new("C",a,b,0),new("D",0,b,0),
            new("A₁",0,0,c),new("B₁",a,0,c),new("C₁",a,b,c),new("D₁",0,b,c)},
            edges=new Edge3[]{new(0,1),new(1,2),new(2,3),new(3,0),new(4,5),new(5,6),new(6,7),new(7,4),
                new(0,4),new(1,5),new(2,6),new(3,7)}}),
        Question("question-1",VolumePrompt,a*b*c),Question("question-2",SurfacePrompt,2*(a*b+b*c+a*c))]);

    private static string? Validate(Spec spec, JsonElement document)
    {
        try
        {
            if (StudioDocument.Validate(document).Count != 0) return "invalid_generated_document";
            var pages = document.GetProperty("pages");
            if (!TextEquals(document,"title",spec.Title) || pages.GetArrayLength()!=1 ||
                !TextEquals(pages[0],"id","page-1")) return "template_mismatch";
            var blocks=pages[0].GetProperty("blocks").EnumerateArray().ToArray();
            var valid=spec.Options switch
            {
                ParameterOptions p=>CheckParameter(blocks,p),
                TriangleOptions p=>CheckTriangle(blocks,p),
                CircleOptions p=>CheckCircle(blocks,p),
                CubeOptions p=>CheckBox(blocks,p.Side,p.Side,p.Side,"Куб"),
                CuboidOptions p=>CheckBox(blocks,p.Width,p.Depth,p.Height,"Прямоугольный параллелепипед"),
                PyramidOptions p=>CheckPyramid(blocks,p),
                FactOptions p=>CheckFacts(blocks,p),
                _=>false
            };
            return valid ? null : "template_mismatch";
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException or ArgumentException or
            IndexOutOfRangeException or KeyNotFoundException or FormatException or OverflowException)
        {
            return "invalid_generated_document";
        }
    }

    private static bool TextEquals(JsonElement value,string field,string expected)=>
        value.TryGetProperty(field,out var part)&&part.ValueKind==JsonValueKind.String&&part.GetString()==expected;
    private static double Number(JsonElement value,string field)=>value.GetProperty(field).GetDouble();
    private static bool BlockMatches(JsonElement block,string id,string type)=>
        TextEquals(block,"id",id)&&TextEquals(block,"type",type)&&Number(block,"version")==1;
    private static bool TheoryMatches(JsonElement block,string text)=>
        BlockMatches(block,"theory-1","theory")&&TextEquals(block.GetProperty("config"),"text",text);
    private static bool QuestionMatches(JsonElement block,int i,string prompt,double answer)=>
        BlockMatches(block,"question-"+i,"numeric-question")&&TextEquals(block.GetProperty("config"),"prompt",prompt)&&
        Number(block.GetProperty("rubric"),"correctAnswer")==answer&&Number(block.GetProperty("rubric"),"tolerance")==0;

    // Independent validation checks the returned sampled parabola and the exact
    // horizontal level, then counts real roots by sign, rather than trusting a
    // candidate's claimed rubric or repeating the generator.
    private static bool CheckParameter(JsonElement[] blocks,ParameterOptions p)
    {
        if(blocks.Length!=2+p.Levels.Length||!TheoryMatches(blocks[0],ParameterTheory)||
            !BlockMatches(blocks[1],"graph-1","graph"))return false;
        var config=blocks[1].GetProperty("config");
        if(!TextEquals(config,"label","График y = x² и уровень a")||
            !config.TryGetProperty("parameter",out var parameter)||!TextEquals(parameter,"label","a")||
            Number(parameter,"min")!=-10||Number(parameter,"max")!=10||Number(parameter,"step")!=1||
            Number(parameter,"initial")!=p.Levels[0])return false;
        var points=config.GetProperty("points");
        if(points.GetArrayLength()!=33)return false;
        for(var i=0;i<33;i++)
        {
            var x=Number(points[i],"x");
            if(x!=-4+i*0.25||Number(points[i],"y")!=Math.Pow(x,2))return false;
        }
        for(var i=0;i<p.Levels.Length;i++)
            if(!QuestionMatches(blocks[i+2],i+1,RootsPrompt(p.Levels[i]),Math.Sign(p.Levels[i])+1))return false;
        return true;
    }

    private static bool PointMatches(JsonElement point,string id,string label,double x,double y)=>
        TextEquals(point,"id",id)&&TextEquals(point,"label",label)&&Number(point,"x")==x&&Number(point,"y")==y;
    private static bool VertexMatches(JsonElement point,string label,double x,double y,double z)=>
        TextEquals(point,"label",label)&&Number(point,"x")==x&&Number(point,"y")==y&&Number(point,"z")==z;
    private static (double X,double Y) XY(JsonElement point)=>(Number(point,"x"),Number(point,"y"));
    private static (double X,double Y,double Z) XYZ(JsonElement point)=>(Number(point,"x"),Number(point,"y"),Number(point,"z"));
    private static bool LinesMatch(JsonElement lines,params (string From,string To)[] expected)
    {
        static (string,string) Normal(string a,string b)=>StringComparer.Ordinal.Compare(a,b)<0?(a,b):(b,a);
        return lines.GetArrayLength()==expected.Length&&lines.EnumerateArray()
            .Select(line=>Normal(line.GetProperty("from").GetString()!,line.GetProperty("to").GetString()!))
            .ToHashSet().SetEquals(expected.Select(line=>Normal(line.From,line.To)));
    }
    private static bool EdgesMatch(JsonElement edges,params (int From,int To)[] expected)
    {
        static (int,int) Normal(int a,int b)=>a<b?(a,b):(b,a);
        return edges.GetArrayLength()==expected.Length&&edges.EnumerateArray()
            .Select(edge=>Normal(edge.GetProperty("from").GetInt32(),edge.GetProperty("to").GetInt32()))
            .ToHashSet().SetEquals(expected.Select(edge=>Normal(edge.From,edge.To)));
    }

    private static bool CheckTriangle(JsonElement[] blocks,TriangleOptions dimensions)
    {
        if(blocks.Length!=3||!TheoryMatches(blocks[0],TriangleTheory(dimensions.Width,dimensions.Height))||
            !BlockMatches(blocks[1],"geometry-1","geometry"))return false;
        var config=blocks[1].GetProperty("config"); var points=config.GetProperty("points");
        if(!TextEquals(config,"label","Прямоугольный треугольник ABC")||points.GetArrayLength()!=3||
            !PointMatches(points[0],"a","A",0,0)||!PointMatches(points[1],"b","B",dimensions.Width,0)||
            !PointMatches(points[2],"c","C",0,dimensions.Height)||
            !LinesMatch(config.GetProperty("lines"),("a","b"),("b","c"),("c","a"))||
            config.GetProperty("circles").GetArrayLength()!=0)return false;
        var a=XY(points[0]);var b=XY(points[1]);var c=XY(points[2]);
        var area=Math.Abs((b.X-a.X)*(c.Y-a.Y)-(b.Y-a.Y)*(c.X-a.X))/2;
        return QuestionMatches(blocks[2],1,TrianglePrompt,area);
    }
    private static bool CheckCircle(JsonElement[] blocks,CircleOptions dimensions)
    {
        if(blocks.Length!=3||!TheoryMatches(blocks[0],CircleTheory(dimensions.Radius))||
            !BlockMatches(blocks[1],"geometry-1","geometry"))return false;
        var config=blocks[1].GetProperty("config");var points=config.GetProperty("points");var circles=config.GetProperty("circles");
        if(!TextEquals(config,"label","Окружность с центром O")||points.GetArrayLength()!=2||
            !PointMatches(points[0],"o","O",0,0)||!PointMatches(points[1],"a","A",dimensions.Radius,0)||
            !LinesMatch(config.GetProperty("lines"),("o","a"))||circles.GetArrayLength()!=1||
            !TextEquals(circles[0],"center","o")||Number(circles[0],"radius")!=dimensions.Radius)return false;
        var o=XY(points[0]);var a=XY(points[1]);
        var r=Math.Sqrt(Math.Pow(o.X-a.X,2)+Math.Pow(o.Y-a.Y,2));
        return r==Number(circles[0],"radius")&&QuestionMatches(blocks[2],1,CirclePrompt,r+r);
    }

    private static bool CheckBox(JsonElement[] blocks,int width,int depth,int height,string label)
    {
        if(blocks.Length!=4||!TheoryMatches(blocks[0],BoxTheory(width,depth,height))||
            !BlockMatches(blocks[1],"geometry-1","geometry-3d"))return false;
        var config=blocks[1].GetProperty("config");var vertices=config.GetProperty("vertices");
        if(!TextEquals(config,"label",label)||vertices.GetArrayLength()!=8)return false;
        for(var i=0;i<8;i++)
        {
            var index=i%4;
            var expectedLabel=((char)('A'+index)).ToString()+(i>=4?"₁":"");
            if(!VertexMatches(vertices[i],expectedLabel,index is 1 or 2?width:0,index>=2?depth:0,i>=4?height:0))return false;
        }
        if(!EdgesMatch(config.GetProperty("edges"),(0,1),(1,2),(2,3),(3,0),(4,5),(5,6),(6,7),(7,4),
            (0,4),(1,5),(2,6),(3,7)))return false;
        var a=XYZ(vertices[0]);var c=XYZ(vertices[6]);
        // Volumetric formula calculated from actual opposite corners.
        var dx=Math.Abs(c.X-a.X);var dy=Math.Abs(c.Y-a.Y);var dz=Math.Abs(c.Z-a.Z);
        var faceAreas=new[]{dx*dy,dx*dy,dy*dz,dy*dz,dx*dz,dx*dz};
        return QuestionMatches(blocks[2],1,VolumePrompt,dx*dy*dz)&&
            QuestionMatches(blocks[3],2,SurfacePrompt,faceAreas.Sum());
    }
    private static bool CheckPyramid(JsonElement[] blocks,PyramidOptions dimensions)
    {
        if(blocks.Length!=3||!TheoryMatches(blocks[0],PyramidTheory(dimensions.Side,dimensions.Height))||
            !BlockMatches(blocks[1],"geometry-1","geometry-3d"))return false;
        var config=blocks[1].GetProperty("config");var vertices=config.GetProperty("vertices");
        if(!TextEquals(config,"label","Квадратная пирамида SABCD")||vertices.GetArrayLength()!=5)return false;
        for(var i=0;i<4;i++)
            if(!VertexMatches(vertices[i],((char)('A'+i)).ToString(),i is 1 or 2?dimensions.Side:0,i>=2?dimensions.Side:0,0))return false;
        var a=XYZ(vertices[0]);var c=XYZ(vertices[2]);
        if(!VertexMatches(vertices[4],"S",(a.X+c.X)/2,(a.Y+c.Y)/2,dimensions.Height)||
            !EdgesMatch(config.GetProperty("edges"),(0,1),(1,2),(2,3),(3,0),(0,4),(1,4),(2,4),(3,4)))return false;
        var b=XYZ(vertices[1]);var d=XYZ(vertices[3]);var top=XYZ(vertices[4]);
        var area=Math.Abs((b.X-a.X)*(d.Y-a.Y)-(b.Y-a.Y)*(d.X-a.X));
        return QuestionMatches(blocks[2],1,VolumePrompt,area*Math.Abs(top.Z-a.Z)/3);
    }
    private static bool CheckFacts(JsonElement[] blocks,FactOptions input)
    {
        if(blocks.Length!=2||!TheoryMatches(blocks[0],input.Intro)||!BlockMatches(blocks[1],"matching-1","matching"))return false;
        var config=blocks[1].GetProperty("config");var pairs=config.GetProperty("pairs");
        if(!TextEquals(config,"prompt",FactPrompt)||pairs.GetArrayLength()!=input.Pairs.Length)return false;
        for(var i=0;i<input.Pairs.Length;i++)
            if(!TextEquals(pairs[i],"id","pair-"+(i+1))||!TextEquals(pairs[i],"left",input.Pairs[i].Term)||
                !TextEquals(pairs[i],"right",input.Pairs[i].Definition))return false;
        return true;
    }
}
