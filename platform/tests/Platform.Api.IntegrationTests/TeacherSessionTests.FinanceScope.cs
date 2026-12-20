using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task FinanceShadowRequiresExplicitPermissionAndRevokesBeforeRetries()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"finance-north","finance-north@example.invalid","owner");
        var south=await SeedAsync(factory,"finance-south","finance-south@example.invalid","teacher");
        var foreign=await SeedAsync(factory,"finance-foreign","finance-foreign@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Finance pupil",true);
        var otherPupil=await SeedStudentAsync(factory,foreign.WorkspaceId,"Foreign finance pupil",true);
        var member=Guid.NewGuid();var classroom=Guid.NewGuid();var group=Guid.NewGuid();var foreignClass=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var student=await db.WorkspaceStudentMemberships.SingleAsync(m=>m.Id==pupil);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,
                TeacherUserId=south.TeacherId,Role="teacher"});
            db.TeacherClasses.Add(new TeacherClass{Id=classroom,WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),StudentMembershipId=pupil,StudentId=student.StudentId,Title="Finance class",
                PriceAmount=1200,PriceCurrency="RUB",PriceBasis="lesson"});
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),Title="Finance group",PriceAmount=1000,PriceCurrency="RUB",PriceBasis="lesson"});
            var foreignStudent=await db.WorkspaceStudentMemberships.SingleAsync(m=>m.Id==otherPupil);
            db.TeacherClasses.Add(new TeacherClass{Id=foreignClass,WorkspaceId=foreign.WorkspaceId,
                RequestId=Guid.NewGuid(),StudentMembershipId=otherPupil,StudentId=foreignStudent.StudentId,Title="Foreign class"});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true",
                ["TeacherAssignments:RestrictedTestWorkspaceId"]=north.WorkspaceId.ToString()})));
        using var client=host.CreateClient();
        const string finance="/api/v1/teacher/finance-shadow/";
        const string access="/api/v1/teacher/workspace-access/";
        const string real="/api/v1/teacher/tuition-invoices";
        const string subscriptions="/api/v1/teacher/subscriptions";
        const string prices="/api/v1/teacher/finance/class-prices";
        Task<HttpResponseMessage> SetPrice(string kind,Guid id,int rev,decimal amount)=>
            client.PatchAsJsonAsync(prices+"/"+kind+"/"+id,new{expectedRevision=rev,priceAmount=amount,priceCurrency="RUB",priceBasis="lesson"});

        async Task<string> SignIn(string slug,string email)
        {
            client.DefaultRequestHeaders.Authorization=null;
            var res=await LoginAsync(client,slug,email,Password);
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            return (await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        }
        void Use(string token)=>client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        Assert.Equal(HttpStatusCode.Unauthorized,(await client.GetAsync(finance+"invoices")).StatusCode);
        var owner=await SignIn("finance-north","finance-north@example.invalid");
        var teacher=await SignIn("finance-north","finance-south@example.invalid");
        var foreignOwner=await SignIn("finance-foreign","finance-foreign@example.invalid");
        var read=Guid.NewGuid();var write=Guid.NewGuid();var request=Guid.NewGuid();var payment=Guid.NewGuid();
        Task<HttpResponseMessage> Grant(Guid id,Guid who,string permission)=>client.PostAsJsonAsync(access+"finance-grants",
            new{requestId=id,teacherMembershipId=who,permission});
        Task<HttpResponseMessage> Invoice(Guid id,Guid who)=>client.PostAsJsonAsync(finance+"invoices",
            new{requestId=id,membershipId=who,description="Synthetic invoice",amount=1200});
        Task<HttpResponseMessage> Pay(Guid id,Guid operation)=>client.PostAsJsonAsync(finance+"invoices/"+id+"/payments",
            new{requestId=operation,amount=200,receivedOn="2026-01-01",note="Synthetic"});
        Task<HttpResponseMessage> RealPay(Guid id,Guid operation)=>client.PostAsJsonAsync(real+"/"+id+"/payments",
            new{requestId=operation,amount=200,receivedOn="2026-01-01",note="Synthetic"});
        Task<HttpResponseMessage> CreateRealInvoice()=>client.PostAsJsonAsync(real,
            new{requestId=Guid.NewGuid(),membershipId=pupil,description="Restricted fixture invoice",amount=1300m});
        Task<HttpResponseMessage> SaveSubscription()=>client.PostAsJsonAsync(subscriptions+"/"+pupil,
            new{packageSize=4,lessonPrice=1200m,baseLessonCount=0});
        Use(owner);
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(access+"class-assignments",
            new{requestId=Guid.NewGuid(),teacherMembershipId=member,classKind="individual",classId=classroom})).StatusCode);
        var created=await Invoice(request,pupil);
        Assert.Equal(HttpStatusCode.Created,created.StatusCode);
        var invoice=(await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.NotFound,(await Invoice(Guid.NewGuid(),otherPupil)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Grant(Guid.NewGuid(),south.MembershipId,"finance.read")).StatusCode);
        Use(teacher);
        foreach(var path in new[]{"invoices","subscriptions","class-prices","invoices/"+invoice+"/payments"})
            Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(finance+path)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(real)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(real+"/"+invoice+"/payments")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(real+"?summary=dashboard&day=2030-06-02")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(subscriptions)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(prices)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await SaveSubscription()).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await Grant(read,member,"finance.read")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await Invoice(request,pupil)).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.Created,(await Grant(read,member,"finance.read")).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Grant(read,member,"finance.read")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await Grant(read,member,"finance.write")).StatusCode);
        Use(teacher);
        var list=await client.GetAsync(finance+"invoices");
        Assert.Equal(HttpStatusCode.OK,list.StatusCode);Assert.True(list.Headers.CacheControl!.NoStore);
        Assert.Single((await list.Content.ReadFromJsonAsync<JsonElement[]>())!);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(finance+"class-prices")).StatusCode);
        Assert.Equal(2,(await client.GetFromJsonAsync<JsonElement[]>(prices))!.Length);
        Assert.Equal(HttpStatusCode.Forbidden,(await SetPrice("individual",classroom,1,1400)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(finance+"subscriptions")).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(real)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(real+"/"+invoice+"/payments")).StatusCode);
        var summary=await client.GetFromJsonAsync<JsonElement>(real+"?summary=dashboard&day=2030-06-02");
        Assert.Equal(0,summary.GetProperty("total").GetInt64());Assert.Empty(summary.GetProperty("items").EnumerateArray());
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(subscriptions)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await RealPay(invoice,payment)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await CreateRealInvoice()).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await SaveSubscription()).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await Pay(invoice,payment)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await Invoice(request,pupil)).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.Created,(await Grant(write,member,"finance.write")).StatusCode);
        Use(teacher);
        Assert.Equal(HttpStatusCode.OK,(await SetPrice("individual",classroom,1,1400)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await SetPrice("group",group,1,1100)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await SetPrice("individual",classroom,1,1500)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await SetPrice("individual",foreignClass,1,1400)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.PatchAsJsonAsync("/api/v1/teacher/classes/"+classroom,
            new{expectedRevision=2,title="Unauthorized metadata edit"})).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await RealPay(invoice,payment)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Pay(invoice,payment)).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await SaveSubscription()).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await SaveSubscription()).StatusCode);
        Use(foreignOwner);
        Assert.Equal(HttpStatusCode.NotFound,(await Pay(invoice,Guid.NewGuid())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await SetPrice("individual",classroom,2,100)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(finance+"invoices/"+invoice+"/payments")).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(access+"finance-grants/"+write+"/revoke",null)).StatusCode);
        Use(teacher);
        Assert.Equal(HttpStatusCode.Forbidden,(await Pay(invoice,payment)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await SetPrice("individual",classroom,2,1600)).StatusCode);
        Assert.Equal(1400m,(await client.GetFromJsonAsync<JsonElement[]>(prices))!.Single(x=>x.GetProperty("id").GetGuid()==classroom).GetProperty("priceAmount").GetDecimal());
        Assert.Equal(HttpStatusCode.Forbidden,(await RealPay(invoice,payment)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await SaveSubscription()).StatusCode);
        Assert.Single((await client.GetFromJsonAsync<JsonElement[]>(finance+"invoices/"+invoice+"/payments"))!);
        Assert.Single((await client.GetFromJsonAsync<JsonElement[]>(subscriptions))!);
        Use(owner);
        Assert.Equal(HttpStatusCode.Gone,(await Grant(write,member,"finance.write")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(access+"members/"+member+"/revoke",null)).StatusCode);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.WorkspaceMemberships.Where(m=>m.Id==member).ExecuteUpdateAsync(s=>s.SetProperty(m=>m.IsActive,true));
        }
        teacher=await SignIn("finance-north","finance-south@example.invalid");Use(teacher);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(finance+"invoices")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(real)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(real+"?summary=dashboard&day=2030-06-02")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(subscriptions)).StatusCode);
        using var disabled=factory.CreateClient();
        disabled.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        Assert.Equal(HttpStatusCode.NotFound,(await disabled.GetAsync(finance+"invoices")).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await disabled.GetAsync("/api/v1/teacher/tuition-invoices")).StatusCode);
    }
}
