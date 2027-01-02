using System.Net;
using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Telegram;
using Xunit;

namespace TestingHosting.Platform.Api.IntegrationTests;

public sealed class TelegramStudentMediaTests
{
    [Theory]
    [InlineData("documents/file_5.pdf",true)]
    [InlineData("photos/file_5.jpg",true)]
    [InlineData("https://other.example/file.pdf",false)]
    [InlineData("../secret",false)]
    [InlineData("docs/../../secret",false)]
    [InlineData("docs/%2e%2e/secret",false)]
    [InlineData("//evil.example/file",false)]
    [InlineData("docs/file.pdf?secret=x",false)]
    public void OnlyRelativeTelegramFilePathIsAllowed(string path,bool allowed)=>Assert.Equal(allowed,TelegramStudentMediaWorker.SafePath(path));

    [Theory]
    [InlineData("""{"document":{"file_id":"abc_-1","file_name":"work.pdf","mime_type":"application/pdf","file_size":100}}""",true)]
    [InlineData("""{"document":{"file_id":"abc","file_name":"../work.pdf","mime_type":"application/pdf","file_size":100}}""",false)]
    [InlineData("""{"document":{"file_id":"abc","file_name":"work.pdf","mime_type":"image/png","file_size":100}}""",false)]
    [InlineData("""{"document":{"file_id":"abc","file_name":"work.pdf","mime_type":"application/pdf","file_size":5242881}}""",false)]
    [InlineData("""{"document":{"file_id":"abc","file_name":"work.pdf","mime_type":"application/pdf"}}""",false)]
    [InlineData("""{"photo":[{"file_id":"abc","file_size":100}]}""",true)]
    public void MediaAdmissionRejectsUnsafeMetadata(string json,bool allowed)
    {
        using var doc=JsonDocument.Parse(json);Assert.Equal(allowed,TelegramStudentFile.Read(doc.RootElement) is not null);
    }

    private sealed class Fake(string path,int actualBytes):HttpMessageHandler
    {
        internal int Calls;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken cancellationToken)
        {
            Assert.Equal("api.telegram.org",request.RequestUri!.Host);Assert.Equal("https",request.RequestUri.Scheme);Calls++;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK){Content=Calls==1?
                new StringContent(JsonSerializer.Serialize(new{ok=true,result=new{file_id="test",file_size=10,file_path=path}}),Encoding.UTF8,"application/json"):
                new ByteArrayContent(new byte[actualBytes])});
        }
    }
    [Fact]
    public async Task DownloadRejectsTraversalAndOversizedResponseWithoutFetchingOtherHost()
    {
        var traversal=new Fake("../secret",10);using(var client=new HttpClient(traversal)){Assert.Null(await TelegramStudentMediaWorker.Download(client,"fake-token","test",10,CancellationToken.None));Assert.Equal(1,traversal.Calls);}
        var oversized=new Fake("documents/file.pdf",11);using(var client=new HttpClient(oversized)){Assert.Null(await TelegramStudentMediaWorker.Download(client,"fake-token","test",10,CancellationToken.None));Assert.Equal(2,oversized.Calls);}
        var exact=new Fake("documents/file.pdf",10);using(var client=new HttpClient(exact)){Assert.Equal(10,(await TelegramStudentMediaWorker.Download(client,"fake-token","test",10,CancellationToken.None))!.Length);Assert.Equal(2,exact.Calls);}
    }
}
