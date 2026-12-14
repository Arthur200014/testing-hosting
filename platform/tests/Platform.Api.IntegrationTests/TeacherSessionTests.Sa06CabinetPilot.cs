using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public void BrowserSa06CabinetPilotConfigurationRequiresExplicitValidUniqueTuples()
    {
        var workspace = Guid.NewGuid();
        var membership = Guid.NewGuid();
        var entry = $"teacher|{workspace:D}|{membership:D}";
        var configuration = new ConfigurationBuilder().AddInMemoryCollection().Build();
        bool IsAllowed() => Sa06CabinetPilot.Allows(configuration, "teacher", workspace, membership);
        Assert.False(IsAllowed());
        configuration["Sa06Pilot:Cohort"] = entry;
        foreach (var setting in new[] { null, "false", "1", "enabled" })
        {
            configuration["Sa06Pilot:Enabled"] = setting;
            Assert.False(IsAllowed());
        }
        configuration["Sa06Pilot:Enabled"] = "true";
        Assert.True(IsAllowed());
        Assert.False(Sa06CabinetPilot.Allows(configuration, "student", workspace, membership));
        Assert.False(Sa06CabinetPilot.Allows(configuration, "teacher", Guid.NewGuid(), membership));
        Assert.False(Sa06CabinetPilot.Allows(configuration, "teacher", workspace, Guid.NewGuid()));
        foreach (var invalid in new[] { null, "", "*", entry+";", entry+";"+entry, entry+";student|*|*", entry+";representative|"+workspace+"|"+membership,
                     entry+";teacher|"+Guid.Empty+"|"+membership, entry+";teacher|"+workspace+"|"+Guid.Empty,
                     string.Join(';',Enumerable.Range(0,25).Select(_=>$"teacher|{workspace:D}|{Guid.NewGuid():D}")) })
        {
            configuration["Sa06Pilot:Cohort"] = invalid;
            Assert.False(IsAllowed());
        }
    }

    [Fact]
    public async Task BrowserSa06CabinetPilotRestoredSessionEnforcesExplicitCohortAndRevocation()
    {
        await ResetAsync(factory);
        const string slug = "sa06-cabinet-synthetic", email = "sa06-cabinet@example.invalid";
        const string alternateSlug = "sa06-cabinet-nonmember", alternateEmail = "sa06-cabinet-nonmember@example.invalid";
        const string pupilCode = "PILOT-SYNTHETIC-01", otherCode = "PILOT-SYNTHETIC-02";
        const string teacherField = "sa06HomeworkPilot", studentField = "sa06WorksPilot";
        var teacher = await SeedAsync(factory, slug, email, "owner");
        var alternate = await SeedAsync(factory, alternateSlug, alternateEmail, "owner");
        var pupil = await SeedStudentAsync(factory, teacher.WorkspaceId, "Pilot pupil", true);
        var other = await SeedStudentAsync(factory, teacher.WorkspaceId, "Other pupil", true);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            foreach(var (id,code) in new[]{(pupil,pupilCode),(other,otherCode)})
            {
                var member = await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==id);
                member.CodeHash = hasher.Hash(slug, code);
            }
            await db.SaveChangesAsync();
        }
        using var teacherClient = Browser();
        using var alternateClient = Browser();
        using var pupilClient = Browser();
        using var otherClient = Browser();
        using var anonymous = Browser();
        var settings = factory.Services.GetRequiredService<IConfiguration>();
        var originalEnabled = settings["Sa06Pilot:Enabled"];
        var originalCohort = settings["Sa06Pilot:Cohort"];
        var valid = $"teacher|{teacher.WorkspaceId:D}|{teacher.MembershipId:D};student|{teacher.WorkspaceId:D}|{pupil:D}";
        try
        {
            // Even when configured ON, initial sign-in responses do not enable a pilot renderer.
            settings["Sa06Pilot:Enabled"] = "true";
            settings["Sa06Pilot:Cohort"] = valid;
            await LoginTeacher(teacherClient, slug, email);
            await LoginTeacher(alternateClient, alternateSlug, alternateEmail);
            await LoginPupil(pupilClient, pupilCode);
            await LoginPupil(otherClient, otherCode);
            settings["Sa06Pilot:Enabled"] = null;
            AssertAbsent(await Read(teacherClient,"teacher"));
            AssertAbsent(await Read(pupilClient,"student"));
            settings["Sa06Pilot:Enabled"] = "true";
            Assert.Equal(HttpStatusCode.NoContent,(await anonymous.GetAsync(Path("teacher"))).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,(await anonymous.GetAsync(Path("student"))).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,(await pupilClient.GetAsync(Path("teacher"))).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,(await teacherClient.GetAsync(Path("student"))).StatusCode);
            var teacherOn = await Read(teacherClient,"teacher");
            var pupilOn = await Read(pupilClient,"student");
            Assert.True(teacherOn.GetProperty(teacherField).GetBoolean());
            Assert.False(teacherOn.TryGetProperty(studentField, out _));
            Assert.True(pupilOn.GetProperty(studentField).GetBoolean());
            Assert.False(pupilOn.TryGetProperty(teacherField, out _));
            Assert.Equal(teacher.WorkspaceId,teacherOn.GetProperty("workspaceId").GetGuid());
            Assert.Equal(teacher.WorkspaceId,pupilOn.GetProperty("student").GetProperty("workspaceId").GetGuid());
            AssertAbsent(await Read(alternateClient,"teacher"));
            AssertAbsent(await Read(otherClient,"student"));
            var teacherToken = teacherOn.GetProperty("accessToken").GetString()!;
            var tokenReader = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler();
            Assert.DoesNotContain(tokenReader.ReadJwtToken(teacherToken).Claims,x=>x.Type.Contains("sa06",StringComparison.OrdinalIgnoreCase));
            Assert.DoesNotContain(tokenReader.ReadJwtToken(pupilOn.GetProperty("accessToken").GetString()!).Claims,
                x=>x.Type.Contains("sa06",StringComparison.OrdinalIgnoreCase));
            foreach (var denied in new[]
            {
                null,
                $"student|{teacher.WorkspaceId:D}|{teacher.MembershipId:D};teacher|{teacher.WorkspaceId:D}|{pupil:D}",
                $"teacher|{alternate.WorkspaceId:D}|{teacher.MembershipId:D};student|{alternate.WorkspaceId:D}|{pupil:D}",
                $"teacher|{teacher.WorkspaceId:D}|{alternate.MembershipId:D};student|{teacher.WorkspaceId:D}|{other:D}",
                valid+";invalid"
            })
            {
                settings["Sa06Pilot:Cohort"] = denied;
                AssertAbsent(await Read(teacherClient,"teacher"));
                AssertAbsent(await Read(pupilClient,"student"));
            }
            settings["Sa06Pilot:Cohort"] = valid;
            settings["Sa06Pilot:Enabled"] = "false";
            AssertAbsent(await Read(teacherClient,"teacher"));
            AssertAbsent(await Read(pupilClient,"student"));
            settings["Sa06Pilot:Enabled"] = "true";
            Assert.True((await Read(teacherClient,"teacher")).GetProperty(teacherField).GetBoolean());
            Assert.True((await Read(pupilClient,"student")).GetProperty(studentField).GetBoolean());

            // Use existing logout routes. Resending the original persistent cookies must no longer restore either session.
            teacherClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", teacherToken);
            Assert.Equal(HttpStatusCode.NoContent,(await teacherClient.PostAsync("/api/v1/teacher-sessions/logout",null)).StatusCode);
            teacherClient.DefaultRequestHeaders.Authorization = null;
            pupilClient.DefaultRequestHeaders.Add("Sec-Fetch-Site","same-origin");
            Assert.Equal(HttpStatusCode.NoContent,(await pupilClient.PostAsync("/api/v1/student-sessions/logout",null)).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,(await teacherClient.GetAsync(Path("teacher"))).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,(await pupilClient.GetAsync(Path("student"))).StatusCode);
        }
        finally
        {
            settings["Sa06Pilot:Enabled"] = originalEnabled;
            settings["Sa06Pilot:Cohort"] = originalCohort;
        }

        HttpClient Browser() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies=false });
        static string Path(string role) => "/api/v1/"+role+"-sessions/current";
        static void AssertAbsent(JsonElement body)
        {
            Assert.False(body.TryGetProperty(teacherField,out _));
            Assert.False(body.TryGetProperty(studentField,out _));
        }
        async Task LoginTeacher(HttpClient client,string workspace,string account)
        {
            using var response = await client.PostAsJsonAsync("/api/v1/teacher-sessions",new TeacherLoginRequest(workspace,account,Password,Persistent:true));
            await SaveLogin(client,response,"teacher");
        }
        async Task LoginPupil(HttpClient client,string code)
        {
            using var response = await client.PostAsJsonAsync("/api/v1/student-sessions",new { workspace=slug,code,persistent=true });
            await SaveLogin(client,response,"student");
        }
        static async Task SaveLogin(HttpClient client,HttpResponseMessage response,string role)
        {
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            var cookie = response.Headers.GetValues("Set-Cookie").Single();
            Assert.Contains("path=/api/v1/"+role+"-sessions",cookie.ToLowerInvariant());
            Assert.Contains("httponly",cookie.ToLowerInvariant());
            AssertAbsent(await response.Content.ReadFromJsonAsync<JsonElement>());
            client.DefaultRequestHeaders.Add("Cookie",cookie.Split(';')[0]);
        }
        static async Task<JsonElement> Read(HttpClient client,string role)
        {
            using var response = await client.GetAsync(Path(role));
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.Equal("no-store",response.Headers.CacheControl!.ToString());
            return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
    }
}
