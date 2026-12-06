using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task MaterialCursorPagesPreserveFullTenantDataAndMeasurePayload()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"pages-north","pages-north@example.invalid","owner");
        var south=await SeedAsync(factory,"pages-south","pages-south@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Mixed pupil",true);
        var foreignPupil=await SeedStudentAsync(factory,south.WorkspaceId,"Foreign pupil",true);
        var instant=new DateTimeOffset(2030,1,1,0,0,0,TimeSpan.Zero);
        const int count=250, size=24;
        await using(var seed=factory.Services.CreateAsyncScope())
        {
            var db=seed.ServiceProvider.GetRequiredService<PlatformDbContext>();
            for(int i=0;i<count+9;i++)
                db.TeacherMaterials.Add(new TeacherMaterial { Id=Guid.NewGuid(),WorkspaceId=i<count+1?north.WorkspaceId:south.WorkspaceId,
                    Title="Synthetic material "+i,Url="https://example.invalid/"+i,
                    CreatedAt=instant.AddMinutes(i/8),DeletedAt=i==count?instant:null });
            var members=await db.WorkspaceStudentMemberships.Where(m=>m.Id==pupil||m.Id==foreignPupil).ToArrayAsync();
            foreach(var member in members)
                for(int i=0;i<(member.Id==pupil?19:3);i++)
                    db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=Guid.NewGuid(),WorkspaceId=member.WorkspaceId,ProgramId=member.ProgramId,
                        RequestId=Guid.NewGuid(),Title="Synthetic task "+i,Prompt="Synthetic prompt",CreatedAt=instant.AddMinutes(i)});
            await db.SaveChangesAsync();
        }
        using var client=factory.CreateClient();
        const string path="/api/v1/teacher/materials";
        Assert.Equal(HttpStatusCode.Unauthorized,(await client.GetAsync(path+"?pageSize=24")).StatusCode);
        using var login=await LoginAsync(client,"pages-north","pages-north@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        async Task<(JsonElement Body,int Bytes,double Ms)> Read(string suffix)
        {
            var watch=Stopwatch.StartNew();
            using var response=await client.GetAsync(path+suffix);
            response.EnsureSuccessStatusCode();
            var bytes=await response.Content.ReadAsByteArrayAsync();watch.Stop();
            if(suffix.Length>0) Assert.True(response.Headers.CacheControl?.NoStore);
            return (JsonSerializer.Deserialize<JsonElement>(bytes),bytes.Length,watch.Elapsed.TotalMilliseconds);
        }
        var full=await Read("");
        var first=await Read("?pageSize="+size);
        var catalog=(await Read("?pageSize=8&catalog=true&folder=unfiled&kind=material")).Body;
        Assert.Equal(8,catalog.GetProperty("items").GetArrayLength());
        var totals=Assert.Single(catalog.GetProperty("totals").EnumerateArray());
        Assert.Equal(count,totals.GetProperty("count").GetInt32());
        Assert.Equal(JsonValueKind.Null,totals.GetProperty("folderId").ValueKind);
        Assert.Equal(0,totals.GetProperty("usedBytes").GetInt64());
        Assert.Empty((await Read("?pageSize=8&catalog=true&kind=file")).Body.GetProperty("items").EnumerateArray());
        Assert.Empty((await Read("?pageSize=8&catalog=true&folder="+Guid.NewGuid())).Body.GetProperty("items").EnumerateArray());
        Assert.Equal(HttpStatusCode.BadRequest,(await client.GetAsync(path+"?pageSize=8&catalog=true&kind=bad")).StatusCode);
        var expected=full.Body.EnumerateArray().OrderByDescending(x=>x.GetProperty("createdAt").GetDateTimeOffset()).ThenBy(x=>x.GetProperty("id").GetGuid()).Select(x=>x.GetRawText()).ToArray();
        Assert.Equal(count,expected.Length);
        Assert.Equal(size,first.Body.GetProperty("items").GetArrayLength());
        Assert.True(first.Bytes<full.Bytes/3);
        var received=new List<string>();var cursors=new HashSet<string>();
        var next=first;int pages=0;
        while(true)
        {
            pages++;
            received.AddRange(next.Body.GetProperty("items").EnumerateArray().Select(x=>x.GetRawText()));
            var cursor=next.Body.GetProperty("nextCursor").GetString();
            if(cursor is null)break;
            Assert.True(cursors.Add(cursor));
            Assert.True(pages<=11);
            next=await Read("?pageSize="+size+"&cursor="+Uri.EscapeDataString(cursor));
        }
        Assert.Equal(11,pages);
        Assert.Equal(expected,received);
        var taskRows=await client.GetFromJsonAsync<JsonElement>("/api/v1/teacher/homework/native/tasks");
        var mixedExpected=full.Body.EnumerateArray().Select(x=>(At:x.GetProperty("createdAt").GetDateTimeOffset(),Kind:"material:",Id:x.GetProperty("id").GetGuid()))
            .Concat(taskRows.EnumerateArray().Select(x=>(At:x.GetProperty("createdAt").GetDateTimeOffset(),Kind:"task:",Id:x.GetProperty("id").GetGuid())))
            .OrderByDescending(x=>x.At).ThenBy(x=>x.Kind,StringComparer.Ordinal).ThenBy(x=>x.Id).Select(x=>x.Kind+x.Id).ToArray();
        Assert.Equal(269,mixedExpected.Length);
        const string mixedQuery="?pageSize=8&catalog=true&mixed=true";
        var mixedFirst=await Read(mixedQuery);var mixedPage=mixedFirst;
        var mixedReceived=new List<string>();var mixedCursors=new HashSet<string>();
        while(true)
        {
            var body=mixedPage.Body;
            Assert.Equal(1,body.GetProperty("mixedVersion").GetInt32());
            Assert.Equal(19,body.GetProperty("taskCount").GetInt32());
            var order=body.GetProperty("order").EnumerateArray().Select(x=>x.GetString()!).ToArray();
            Assert.InRange(order.Length,1,8);
            Assert.Equal(order.Order(),body.GetProperty("items").EnumerateArray().Select(x=>"material:"+x.GetProperty("id").GetGuid())
                .Concat(body.GetProperty("tasks").EnumerateArray().Select(x=>"task:"+x.GetProperty("id").GetGuid())).Order());
            mixedReceived.AddRange(order);
            var cursor=body.GetProperty("nextCursor").GetString();
            if(cursor is null)break;
            Assert.True(mixedCursors.Add(cursor));Assert.True(mixedCursors.Count<35);
            mixedPage=await Read(mixedQuery+"&cursor="+Uri.EscapeDataString(cursor));
        }
        Assert.Equal(mixedExpected,mixedReceived);
        Assert.Equal(HttpStatusCode.BadRequest,(await client.GetAsync(path+mixedQuery+"&cursor=invalid")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await client.GetAsync(path+mixedQuery+"&kind=file")).StatusCode);
        Console.WriteLine("SA05_MIXED "+JsonSerializer.Serialize(new{rows=mixedExpected.Length,pages=mixedCursors.Count+1,
            firstPageBytes=mixedFirst.Bytes,legacyMaterialBytes=full.Bytes,legacyTaskBytes=System.Text.Encoding.UTF8.GetByteCount(taskRows.GetRawText())}));
        foreach(var bad in new[]{"?pageSize=0","?pageSize=101","?pageSize=1&pageSize=2","?cursor=abc","?pageSize=3&cursor=abc","?pageSize=3&cursor="})
            Assert.Equal(HttpStatusCode.BadRequest,(await client.GetAsync(path+bad)).StatusCode);
        var a=new List<double>();var b=new List<double>();
        for(int i=0;i<20;i++)
        {
            if(i%2==0){a.Add((await Read("")).Ms);b.Add((await Read("?pageSize="+size)).Ms);}
            else{b.Add((await Read("?pageSize="+size)).Ms);a.Add((await Read("")).Ms);}
        }
        static double P95(List<double> v)=>v.Order().ElementAt((int)Math.Ceiling(v.Count*.95)-1);
        Console.WriteLine("SA05_MATERIALS "+JsonSerializer.Serialize(new{fixture="250 own active, 1 deleted, 8 foreign",pages,samples=20,
            legacy=new{rows=count,bytes=full.Bytes,firstMs=full.Ms,p95Ms=P95(a)},
            paged=new{rows=size,bytes=first.Bytes,firstMs=first.Ms,p95Ms=P95(b)}}));
        using var southLogin=await LoginAsync(client,"pages-south","pages-south@example.invalid",Password);
        southLogin.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await southLogin.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        var foreign=(await Read("?pageSize=100")).Body;
        Assert.Equal(8,foreign.GetProperty("items").GetArrayLength());
        Assert.Equal(JsonValueKind.Null,foreign.GetProperty("nextCursor").ValueKind);
        Assert.DoesNotContain(foreign.GetProperty("items").EnumerateArray(),x=>expected.Contains(x.GetRawText()));
        await using var verify=factory.Services.CreateAsyncScope();
        var store=verify.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await Sa05PostgresProfile.ExplainAsync(store,"materials-full",
            """SELECT "Id","CreatedAt" FROM platform."TeacherMaterials" WHERE "WorkspaceId"=@workspace AND "DeletedAt" IS NULL ORDER BY "CreatedAt" DESC,"Id" """,
            ("workspace",north.WorkspaceId));
        await Sa05PostgresProfile.ExplainAsync(store,"materials-page",
            """SELECT "Id","CreatedAt" FROM platform."TeacherMaterials" WHERE "WorkspaceId"=@workspace AND "DeletedAt" IS NULL ORDER BY "CreatedAt" DESC,"Id" LIMIT 9""",
            ("workspace",north.WorkspaceId));
        await Sa05PostgresProfile.ExplainAsync(store,"native-tasks-page",
            """SELECT "Id","CreatedAt" FROM platform."NativeHomeworkTasks" WHERE "WorkspaceId"=@workspace ORDER BY "CreatedAt" DESC,"Id" LIMIT 9""",
            ("workspace",north.WorkspaceId));
    }
}
