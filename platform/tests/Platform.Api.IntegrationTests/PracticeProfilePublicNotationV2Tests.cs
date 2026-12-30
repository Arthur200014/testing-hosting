using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeProfilePublicNotationV2Tests
{
    private static JsonElement Blocks(string latex,string prompt="Решите уравнение.")=>JsonSerializer.SerializeToElement(new object[]{new{type="text",text=prompt},new{type="math",latex,display=true}});
    private static string? Digest(string latex,string prompt="Решите уравнение.")=>PracticeProfilePublicNotationV2.Digest(Blocks(latex,prompt),"ЕГЭ (профильный уровень)",PracticeMathBlueprint.Subject,true,0);
    [Theory]
    [InlineData("\\frac{1}{2}","\\dfrac{1}{2}","dfddfb19b28db0cb06164f41cf4c200310de972d47df1b136a931460ed394c73")]
    [InlineData("\\tfrac{x+1}{2}","(x+1)/2","71512e61da5721d5e4a92b40a360efcf221bbaf9e95a77be36d30c2fa0a73036")]
    [InlineData("\\sqrt{(x+2)}","\\sqrt{x+2}","5c9cdbcebdedbee16bbfeb49d3a4cfa8780553b8c94fe4dd670dc896c1fdd84c")]
    [InlineData("\\sin\\left(x\\right)","\\sin(x)","7a1b51e912c87284aac59a1ed7e35b724e42879eecc59513dcd30dcfdff4ca77")]
    [InlineData("\\log_{2}\\left(x+1\\right)","\\log_{2}(x+1)","fab324de54a781b07e30841a1abe0f4980b62e0861038d0b64818e3ad9cbd59c")]
    [InlineData("x^{2}","x^2","ad3f8f2cf718f00d183cf86324c4e27c749c26f4937692c20db0f4724232b771")]
    [InlineData("2\\cdot x","2\\times x","d2c5749d9aee358563b09a76f810102c4e1dfb0b7b16cbef25412b487d3eeada")]
    [InlineData("x\\leq 2","x≤2","ddde3dff795ea3c548e510538ca8f1396801442110ed0e113b68533d0811a20f")]
    [InlineData("2{,}5+x","2{,}5 + x","dddd721ccc861db19c053b58abccfa12dfe64975a758488b3a16c8715f2c3506")]
    [InlineData("\\pi+x","π+x","11976a0e541ee6d86759c884f7b4be940d1acfa3fc4e1b76f10a146a692969cb")]
    [InlineData("−x^2","-x^{2}","cd386bd17438837ead1515dba0386fed8549ae1b7a911e2eb0db321d180ca5a6")]
    public void PresentationVectors(string left,string right,string expected){Assert.Equal(expected,Digest(left));Assert.Equal(expected,Digest(right));}
    [Theory]
    [InlineData("a+b","b+a","2f46adb4fffd225e8948911371b60ab1732e7210875d8276ed6a38543c0f3efe","28e0286f0e0bbb5bf50d0bc849ff9aeaf67183fa3e0c894b53811bda9a22aa0c")]
    [InlineData("a+(b+c)","(a+b)+c","ce912452dfc738dc472beb5d4e07c13a6d2d1673b897736113059007e18ca059","cc8315daf81d9cf0e1fb2968c9753c2a57076d38e5b615f6a42b082ac1866271")]
    [InlineData("-x^2","(-x)^2","cd386bd17438837ead1515dba0386fed8549ae1b7a911e2eb0db321d180ca5a6","9406698de6b369caf608f428c7e1aad8d73798cf3e3f4d12a110abe86186cd02")]
    [InlineData("a/b*c","a/(b*c)","10790462ddc52ed4054dc5120890a50a90f4b70099109e5a99380c4e769f8abb","9328ec0281fd19653bad436b2455b45c496300bd63d17986f7d2c259864cefff")]
    [InlineData("\\frac{x+1}{2}","x+1/2","71512e61da5721d5e4a92b40a360efcf221bbaf9e95a77be36d30c2fa0a73036","4a3435a49cc0d362a69a07f7f7f4406449bdc59bd5a2cd463a2eec456148c8dd")]
    [InlineData("\\log_{2}(x)","\\log_{3}(x)","2e8f39c4ffa675829cd74ca56d5d64156203657557df4206cf69add960d9e22a","c8345f064032e95dfdb787808a730b3a72c605cc028b60f962b48b967cfcedfb")]
    [InlineData("\\sin(x)","\\cos(x)","7a1b51e912c87284aac59a1ed7e35b724e42879eecc59513dcd30dcfdff4ca77","53effcb993ef417e601c0d94306be260803f85ec09a8c78366abe5861384691c")]
    [InlineData("x<2","x≤2","c0370bdf094635e1b0525e29bd3d8110ef28a11232feca2c435ebac21fb76bd2","ddde3dff795ea3c548e510538ca8f1396801442110ed0e113b68533d0811a20f")]
    [InlineData("2{,}5","2.5","f850b580153221a4790410c3b3e314aa9bafa733f92abb26e52087a813fcd49a","6818b98c1e3d66ebd5d1efc73c77cc4ca6b5a463fa7de2d232e5ae6546c0999b")]
    [InlineData("1","1.0","f08d828db8bccab14c483c424647145c706a66a517386559bbe209dccb3316b7","a188ebf6af090a732260378f882480115e2a9c942e7f550822e3dfa48a792119")]
    [InlineData("x","X","b01d5890a21dacb364a8cffdd6c168c870c910738f1193aad6ac20dd788bfd11","f7bf72f76ef67c852e5b0b6cab2618aa349002bd01805d064d5abcffea31eb7c")]
    [InlineData("x","+x","b01d5890a21dacb364a8cffdd6c168c870c910738f1193aad6ac20dd788bfd11","fa4dbcf2ff16a8f955d963f59121255fa1ab7059794278664a255580cdd7a291")]
    [InlineData("2*3","6","39a026526b9de4e56b975d25441e0c917755c53c04220c932873b1bd09032170","9a24074ef37c62d5223670334addcf4b11ed60b777e0e1a2bdac72e231cc0f67")]
    [InlineData("x^2","x^3","ad3f8f2cf718f00d183cf86324c4e27c749c26f4937692c20db0f4724232b771","94b368d27aee01cddb858a271a62b262304ba8a0e04e06a92bc540cbe35a40e0")]
    [InlineData("\\sin(x)^2","\\sin(x^2)","9b92f672128e5490d08a02815433a57a355d3c5d05b39b2d93be774e566cb679","96c5f122ce64a43894095403185fd52954c7a85ea78f2eff8bcae3d8726fb2b7")]
    [InlineData("a/(b/c)","a/b/c","68b78702ec53b137c65f5d86170a052e346c0828eba431f78869ad9d2bb96d32","efef82166f880821d0767f2f009a34b691cbaa6776fd15cf196dd8612265cc55")]
    public void DistinctMeaningVectors(string left,string right,string expectedLeft,string expectedRight){Assert.Equal(expectedLeft,Digest(left));Assert.Equal(expectedRight,Digest(right));Assert.NotEqual(expectedLeft,expectedRight);}
    [Theory]
    [InlineData("(1,2)")]
    [InlineData("1 2")]
    [InlineData("\\sinx")]
    [InlineData("2x")]
    [InlineData("xy")]
    [InlineData("x(y)")]
    [InlineData("\\sin x")]
    [InlineData("\\log_2 x")]
    [InlineData("\\sqrt x")]
    [InlineData("\\sqrt[3]{x}")]
    [InlineData("\\frac12")]
    [InlineData("\\frac{1}{}")]
    [InlineData("x^12")]
    [InlineData("x^-2")]
    [InlineData("x^2^3")]
    [InlineData("\\left(x)")]
    [InlineData("(x\\right)")]
    [InlineData("\\left[x\\right]")]
    [InlineData("\\begin{cases}x=1\\end{cases}")]
    [InlineData("\\begin{matrix}1&2\\end{matrix}")]
    [InlineData("x=2=3")]
    [InlineData("|x|")]
    [InlineData("x!")]
    [InlineData("\\text{x}")]
    [InlineData("\\operatorname{tg}(x)")]
    [InlineData("\\sin^{2}(x)")]
    [InlineData("\\log(x)")]
    [InlineData("1,")]
    [InlineData("1.2.3")]
    [InlineData("\\displaystyle x")]
    [InlineData("x\u0000")]
    [InlineData("x‍")]
    [InlineData("(((((((((((((((((((((((((x)))))))))))))))))))))))))")]
    [InlineData("- - - - - - - - - - - - - - - - - - - - - - - - - x")]
    public void UnsupportedVectors(string latex)=>Assert.Null(Digest(latex));
    [Fact]
    public void LimitsAndScope(){Assert.Null(Digest(new string('1',2049)));Assert.Null(Digest(string.Join("+",Enumerable.Repeat("x",129))));Assert.Null(Digest(new string('(',25)+"x"+new string(')',25)));var b=Blocks("x");Assert.Null(PracticeProfilePublicNotationV2.Digest(b,"ЕГЭ (базовый уровень)",PracticeMathBlueprint.Subject,true,0));Assert.Null(PracticeProfilePublicNotationV2.Digest(b,"ЕГЭ (профильный уровень)","Физика",true,0));Assert.Null(PracticeProfilePublicNotationV2.Digest(b,"ЕГЭ (профильный уровень)",PracticeMathBlueprint.Subject,false,0));Assert.Null(PracticeProfilePublicNotationV2.Digest(b,"ЕГЭ (профильный уровень)",PracticeMathBlueprint.Subject,true,1));}
    [Fact]
    public void ProseOrderAndFields(){Assert.NotEqual(Digest("x","Решите."),Digest("x","решите."));Assert.NotEqual(Digest("x","Решите."),Digest("x","Решите!"));Assert.NotEqual(Digest("x","Решите."),Digest("x","Решите. "));Assert.Null(Digest("x","Решите $x$"));Assert.Null(Digest("x","Решите систему"));Assert.Null(Digest("x","По таблице"));string? D(string json)=>PracticeProfilePublicNotationV2.Digest(JsonDocument.Parse(json).RootElement,"ЕГЭ (профильный уровень)",PracticeMathBlueprint.Subject,true,0);Assert.Null(D("[{\"type\":\"math\",\"latex\":\"x\",\"latex\":\"y\"}]"));Assert.Null(D("[{\"type\":\"image\",\"assetId\":\"a\"}]"));Assert.Null(D("[{\"type\":\"math\",\"latex\":\"x=1\"},{\"type\":\"math\",\"latex\":\"y=2\"}]"));Assert.Null(D("[{\"type\":\"math\",\"latex\":\"x\",\"answer\":\"1\"}]"));Assert.Equal(Digest("x"),D("[{\"type\":\"text\",\"text\":\"Решите уравнение.\"},{\"type\":\"math\",\"latex\":\"x\",\"display\":false}]"));Assert.NotEqual(Digest("x"),D("[{\"type\":\"math\",\"latex\":\"x\"},{\"type\":\"text\",\"text\":\"Решите уравнение.\"}]"));}
}
