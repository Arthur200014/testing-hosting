using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task DashboardCompactDirectoryAndDebtSummaryMatchLegacyAndMeasurePayload()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"dash-north","dash-north@example.invalid","owner");
        var south=await SeedAsync(factory,"dash-south","dash-south@example.invalid","owner");
        var pupils=new List<Guid>();
        for(int i=0;i<24;i++)pupils.Add(await SeedStudentAsync(factory,north.WorkspaceId,"Synthetic pupil "+i,true));
        var archived=await SeedStudentAsync(factory,north.WorkspaceId,"Archived",false);
        var foreign=await SeedStudentAsync(factory,south.WorkspaceId,"Foreign",true);
        var anchor=new DateTimeOffset(2030,6,1,0,0,0,TimeSpan.Zero);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var members=await db.WorkspaceStudentMemberships.Where(m=>m.WorkspaceId==north.WorkspaceId).ToListAsync();
            foreach(var m in members)m.Notes=new string('x',512);
            await db.SaveChangesAsync();
            await using var tx=await db.Database.BeginTransactionAsync();
            for(int i=0;i<250;i++)
            {
                var member=i<12?pupils[i%6]:pupils[i%pupils.Count];
                var due=i<12?new DateOnly(2030,6,1):new DateOnly(2030,6,2).AddDays(i%3);
                var id=Guid.NewGuid();var at=anchor.AddMinutes(i);
                DateTimeOffset? cancelled=i==1?at:null;
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."TuitionInvoices" ("Id","WorkspaceId","MembershipId","RequestId","Description","Amount","DueOn","CreatedAt","CancelledAt")
                    VALUES ({id},{north.WorkspaceId},{member},{Guid.NewGuid()},{"Synthetic invoice "+i},{100.25m},{due},{at},{cancelled})
                    """);
                if(i==2||i==3)
                    await db.Database.ExecuteSqlInterpolatedAsync($"""
                        INSERT INTO platform."TuitionPayments" ("Id","InvoiceId","RequestId","Amount","ReceivedOn","RecordedBy")
                        VALUES ({Guid.NewGuid()},{id},{Guid.NewGuid()},{(i==2?100.25m:25.10m)},{new DateOnly(2030,6,1)},{north.TeacherId})
                        """);
            }
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TuitionInvoices" ("Id","WorkspaceId","MembershipId","RequestId","Description","Amount","DueOn","CreatedAt")
                VALUES ({Guid.NewGuid()},{south.WorkspaceId},{foreign},{Guid.NewGuid()},{"Foreign invoice"},{9999m},{new DateOnly(2030,6,1)},{anchor})
                """);
            await tx.CommitAsync();
        }
        using var client=factory.CreateClient();
        const string students="/api/v1/teacher/students";
        const string invoices="/api/v1/teacher/tuition-invoices";
        const string compact=students+"?summary=dashboard";
        const string debts=invoices+"?summary=dashboard&day=2030-06-02";
        Assert.Equal(HttpStatusCode.Unauthorized,(await client.GetAsync(compact)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await client.GetAsync(debts)).StatusCode);
        using var login=await LoginAsync(client,"dash-north","dash-north@example.invalid",Password);
        login.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        async Task<(JsonElement Body,int Bytes,double Ms)> Read(string path)
        {
            var watch=Stopwatch.StartNew();
            using var response=await client.GetAsync(path);
            response.EnsureSuccessStatusCode();
            if(path.Contains("?summary="))Assert.True(response.Headers.CacheControl?.NoStore);
            var bytes=await response.Content.ReadAsByteArrayAsync();watch.Stop();
            return (JsonSerializer.Deserialize<JsonElement>(bytes),bytes.Length,watch.Elapsed.TotalMilliseconds);
        }
        var a=await Read(students);var b=await Read(compact);var c=await Read(invoices);var d=await Read(debts);
        Assert.Equal(24,a.Body.GetArrayLength());
        Assert.Equal(a.Body.EnumerateArray().Select(x=>(x.GetProperty("membershipId").GetGuid(),x.GetProperty("studentName").GetString())),
            b.Body.EnumerateArray().Select(x=>(x.GetProperty("membershipId").GetGuid(),x.GetProperty("studentName").GetString())));
        Assert.All(b.Body.EnumerateArray(),x=>Assert.Equal(2,x.EnumerateObject().Count()));
        Assert.DoesNotContain(b.Body.EnumerateArray(),x=>x.GetProperty("membershipId").GetGuid()==archived);
        Assert.Equal(250,c.Body.GetArrayLength());
        var expected=c.Body.EnumerateArray().Where(x=>x.GetProperty("cancelledAt").ValueKind==JsonValueKind.Null&&
            string.CompareOrdinal(x.GetProperty("dueOn").GetString(),"2030-06-02")<0&&x.GetProperty("amount").GetDecimal()>x.GetProperty("paid").GetDecimal())
            .GroupBy(x=>x.GetProperty("membershipId").GetGuid())
            .Select(g=>(Id:g.Key,Name:g.First().GetProperty("studentName").GetString(),Amount:g.Sum(x=>x.GetProperty("amount").GetDecimal()-x.GetProperty("paid").GetDecimal()))).ToArray();
        Assert.Equal(6,expected.Length);
        Assert.Equal(expected.Length,d.Body.GetProperty("total").GetInt64());
        Assert.Equal(expected.Take(3),d.Body.GetProperty("items").EnumerateArray().Select(x=>(x.GetProperty("membershipId").GetGuid(),x.GetProperty("name").GetString(),x.GetProperty("amount").GetDecimal())));
        Assert.True(b.Bytes<a.Bytes/3);Assert.True(d.Bytes<c.Bytes/10);
        Assert.Equal(0,(await Read(invoices+"?summary=dashboard&day=2020-01-01")).Body.GetProperty("total").GetInt64());
        foreach(var path in new[]{students+"?summary=invalid",invoices+"?summary=dashboard",invoices+"?summary=dashboard&day=invalid",invoices+"?summary=dashboard&day=2030-06-02&day=2030-06-03"})
            Assert.Equal(HttpStatusCode.BadRequest,(await client.GetAsync(path)).StatusCode);
        var before=new List<double>();var after=new List<double>();
        for(int i=0;i<20;i++)
        {
            async Task Legacy()=>before.Add((await Read(students)).Ms+(await Read(invoices)).Ms);
            async Task Summary()=>after.Add((await Read(compact)).Ms+(await Read(debts)).Ms);
            if(i%2==0){await Legacy();await Summary();}else{await Summary();await Legacy();}
        }
        static double P95(List<double> v)=>v.Order().ElementAt((int)Math.Ceiling(v.Count*.95)-1);
        Console.WriteLine("SA05_DASHBOARD "+JsonSerializer.Serialize(new{fixture="24 active pupils, 1 archived, 250 invoices, 1 foreign pupil/invoice, 6 debtors",
            legacy=new{studentBytes=a.Bytes,invoiceBytes=c.Bytes,firstMs=a.Ms+c.Ms,p95SequentialMs=P95(before)},
            summary=new{studentBytes=b.Bytes,debtBytes=d.Bytes,firstMs=b.Ms+d.Ms,p95SequentialMs=P95(after)},samples=20}));
        using var southLogin=await LoginAsync(client,"dash-south","dash-south@example.invalid",Password);
        southLogin.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await southLogin.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        Assert.Equal(foreign,Assert.Single((await Read(compact)).Body.EnumerateArray()).GetProperty("membershipId").GetGuid());
        Assert.Equal(foreign,Assert.Single((await Read(debts)).Body.GetProperty("items").EnumerateArray()).GetProperty("membershipId").GetGuid());
    }
}
