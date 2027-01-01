using Microsoft.EntityFrameworkCore;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    // Review the actual endpoint metadata, not a grep of MapGet or a list of UI links.
    // These are intentionally unavailable to restricted teachers until separately scoped.
    private static readonly string[] RestrictedDeniedRoutes =
    [
        "POST /api/v1/teacher/groups",
        "PATCH /api/v1/teacher/groups/{groupId:guid}",
        "POST /api/v1/teacher/groups/{groupId:guid}/archive",
        "POST /api/v1/teacher/groups/{groupId:guid}/restore",
        "POST /api/v1/teacher/groups/{groupId:guid}/invitation",
        "POST /api/v1/teacher/groups/{groupId:guid}/invitation/revoke",
        "POST /api/v1/teacher/groups/{groupId:guid}/members/{membershipId:guid}/approve",
        "GET /api/v1/teacher/class-representatives/{kind}/{classId:guid}",
        "POST /api/v1/teacher/class-representatives/{kind}/{classId:guid}",
        "POST /api/v1/teacher/class-representatives/{kind}/{classId:guid}/{id:guid}/revoke",
        "POST /api/v1/teacher/classes",
        "PATCH /api/v1/teacher/classes/{classId:guid}",
        "POST /api/v1/teacher/classes/{classId:guid}/archive",
        "POST /api/v1/teacher/classes/{classId:guid}/restore",
        "POST /api/v1/teacher/classes/{classId:guid}/invitation",
        "POST /api/v1/teacher/classes/{classId:guid}/invitation/revoke",
        "POST /api/v1/teacher/students",
        "POST /api/v1/teacher/students/{membershipId:guid}/edit",
        "POST /api/v1/teacher/students/{membershipId:guid}/archive",
        "GET /api/v1/teacher/homework/catalog",
        "POST /api/v1/teacher/homework/catalog",
        "POST /api/v1/teacher/homework/assignments",
        "GET /api/v1/teacher/students/{membershipId:guid}/feedback",
        "POST /api/v1/teacher/students/{membershipId:guid}/feedback",
        "GET /api/v1/teacher/tests/history",
        "GET /api/v1/teacher/tests/attempts",
        "GET /api/v1/teacher/mocks/results",
        "GET /api/v1/teacher/mocks/tasks",
        "GET /api/v1/teacher/mocks/sessions",
        "GET /api/v1/teacher/interactive-lessons/practice-results",
        "PATCH /api/v1/teacher/profile/settings/payment-details",
        "POST /api/v1/teacher/profile/settings/payment-details/clear"
    ];

    [Fact]
    public async Task RestrictedEndpointInventoryRejectsUnreviewedPublicAndUncoveredTeacherRoutes()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"inventory-north","inventory-north@example.invalid","owner");
        var other=await SeedAsync(factory,"inventory-south","inventory-south@example.invalid","teacher");
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,
                TeacherUserId=other.TeacherId,Role="teacher"});
            await db.SaveChangesAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """);
        }
        using var baseHost=SignalRHost();
        using var host=baseHost.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["InteractiveLessons:Enabled"]="true"})));
        using var anonymous=host.CreateClient();
        using var teacher=host.CreateClient();
        using var ownerClient=host.CreateClient();
        async Task SignIn(HttpClient client,string email)
        {
            using var response=await LoginAsync(client,"inventory-north",email,Password);
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        await SignIn(teacher,"inventory-south@example.invalid");
        await SignIn(ownerClient,"inventory-north@example.invalid");
        Assert.True((await teacher.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/v1/teacher/me")).GetProperty("restrictedPilot").GetBoolean());

        var publicPaths=new HashSet<string>(StringComparer.Ordinal)
        {
            "/api/v1/student-sessions","/api/v1/teacher-sessions",
            "/api/v1/student-sessions/login","/api/v1/student-invitations/preview","/api/v1/student-invitations/register",
            "/api/v1/student-sessions/current","/api/v1/teacher-sessions/current",
            "/api/v1/student-sessions/logout","/api/v1/teacher-signups","/api/v1/teacher-registrations",
            "/api/v1/teacher-invitation-acceptance","/api/v1/representative/accept",
            "/api/v1/representative/session","/api/v1/representative/logout",
            "/api/v1/board-prototype/access","/health/live","/health/ready","/health/migrations","/health/version",
            "/hubs/board-rt01","/hubs/board-rt01/negotiate","/hubs/interactives","/hubs/interactives/negotiate"
        };
        var endpoints=host.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>().ToArray();
        Assert.NotEmpty(endpoints);
        var denied=new List<string>();
        var publicSeen=new HashSet<string>(StringComparer.Ordinal);
        var scopedRoutes=0;
        var ownerWorkspaceSeen=new HashSet<string>(StringComparer.Ordinal);
        // Workspace management and practice maintenance are independent owner
        // surfaces. Exact route sets, not an aggregate count, prevent an
        // added route in one surface hiding a missing route in the other.
        string[] ownerWorkspaceRoutes =
        [
            "GET /api/v1/teacher/workspace-access",
            "GET /api/v1/teacher/workspace-access/feature-controls",
            "PATCH /api/v1/teacher/workspace-access/feature-controls",
            "GET /api/v1/teacher/workspace-access/usage",
            "POST /api/v1/teacher/workspace-access/invitations",
            "POST /api/v1/teacher/workspace-access/invitations/{id:guid}/revoke",
            "POST /api/v1/teacher/workspace-access/members/{id:guid}/revoke",
            "GET /api/v1/teacher/workspace-access/class-assignments",
            "POST /api/v1/teacher/workspace-access/class-assignments",
            "POST /api/v1/teacher/workspace-access/class-assignments/{id:guid}/revoke",
            "GET /api/v1/teacher/workspace-access/finance-grants",
            "POST /api/v1/teacher/workspace-access/finance-grants",
            "POST /api/v1/teacher/workspace-access/finance-grants/{id:guid}/revoke",
            "GET /api/v1/teacher/workspace-access/material-shares",
            "POST /api/v1/teacher/workspace-access/material-shares",
            "POST /api/v1/teacher/workspace-access/material-shares/{id:guid}/revoke"
        ];
        var ownerPracticeSeen=new HashSet<string>(StringComparer.Ordinal);
        string[] ownerPracticeRoutes =
        [
            "GET /api/v1/teacher/practice/import/audit",
            "GET /api/v1/teacher/practice/import/fingerprints",
            "POST /api/v1/teacher/practice/import/plan",
            "POST /api/v1/teacher/practice/import/apply",
            "POST /api/v1/teacher/practice/import/source/plan",
            "POST /api/v1/teacher/practice/import/source/apply",
            "POST /api/v1/teacher/practice/import/placements/plan",
            "POST /api/v1/teacher/practice/import/placements/apply",
            "POST /api/v1/teacher/practice/bank-metadata/plan",
            "POST /api/v1/teacher/practice/bank-metadata/apply",
            "POST /api/v1/teacher/practice/bank-metadata/purge/plan",
            "POST /api/v1/teacher/practice/bank-metadata/purge/apply",
            "POST /api/v1/teacher/practice/bank-metadata/purge-assets/plan",
            "POST /api/v1/teacher/practice/bank-metadata/purge-assets/apply",
            "POST /api/v1/teacher/practice/bank-metadata/typed-proof-export",
            "POST /api/v1/teacher/practice/bank-metadata/identity/inspect",
            "POST /api/v1/teacher/practice/bank-metadata/identity/plan",
            "POST /api/v1/teacher/practice/bank-metadata/identity/apply",
            "POST /api/v1/teacher/practice/bank-metadata/registration/inspect",
            "POST /api/v1/teacher/practice/bank-metadata/registration/plan",
            "POST /api/v1/teacher/practice/bank-metadata/registration/apply",
            "POST /api/v1/teacher/practice/bank-metadata/classification/plan",
            "POST /api/v1/teacher/practice/bank-metadata/classification/apply",
            "POST /api/v1/teacher/practice/bank-metadata/reviewed-solutions/plan",
            "POST /api/v1/teacher/practice/bank-metadata/reviewed-solutions/apply",
            "POST /api/v1/teacher/practice/bank-metadata/duplicate-suppression/plan",
            "POST /api/v1/teacher/practice/bank-metadata/duplicate-suppression/apply"
        ];
        foreach(var endpoint in endpoints)
        {
            var path="/"+(endpoint.RoutePattern.RawText??throw new InvalidOperationException("Missing route pattern")).Trim('/');
            var policies=endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Select(a=>a.Policy).ToArray();
            Assert.False(endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null,
                $"Unexpected AllowAnonymous on {path}; review explicitly");
            if(policies.Length==0)
            {
                Assert.Contains(path,publicPaths);
                publicSeen.Add(path);
                continue; // Credential-specific and hub authorization is tested separately.
            }
            Assert.All(policies,p=>Assert.Contains(p,new[]{"teacher","student","workspace-owner"}));
            if(path.StartsWith("/api/v1/teacher/",StringComparison.Ordinal))
                Assert.True(policies.Contains("teacher")||policies.Contains("workspace-owner"),path);
            if(!policies.Contains("teacher")&&!policies.Contains("workspace-owner"))continue;
            var covered=endpoint.Metadata.Any(m=>m.GetType().FullName==
                "TestingHosting.Platform.IdentityAccess.RestrictedAccessPilot+CoverageMarker");
            var methods=endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods
                ??throw new InvalidOperationException("Missing HTTP methods: "+path);
            foreach(var method in methods)
            {
                var key=method+" "+path;
                var url=Regex.Replace(path,@"\{([^}]+)\}",m=>m.Groups[1].Value.EndsWith(":guid",StringComparison.Ordinal)
                    ?Guid.NewGuid().ToString(): m.Groups[1].Value.Contains(":int",StringComparison.Ordinal) ? "1" : "individual");
                using(var request=new HttpRequestMessage(new HttpMethod(method),url))
                using(var response=await anonymous.SendAsync(request))
                    Assert.True(response.StatusCode==HttpStatusCode.Unauthorized,$"{key}: anonymous got {response.StatusCode}");
                if(policies.Contains("workspace-owner"))
                {
                    // Exact reviewed owner-only practice import, audit and metadata routes.
                    // Preserve the anonymous/restricted HTTP denial checks below.
                    if(path.StartsWith("/api/v1/teacher/practice/",StringComparison.Ordinal))
                    {
                        Assert.Contains(key,ownerPracticeRoutes);
                        Assert.True(covered,key);
                        Assert.True(ownerPracticeSeen.Add(key),key);
                    }
                    else
                    {
                        Assert.Contains(key,ownerWorkspaceRoutes);
                        Assert.True(ownerWorkspaceSeen.Add(key),key);
                    }
                }
                else if(covered)
                {
                    scopedRoutes++;
                    continue; // Metadata is not a proof of object-level permission.
                }
                else
                {
                    denied.Add(key);
                }
                using(var request=new HttpRequestMessage(new HttpMethod(method),url))
                using(var response=await teacher.SendAsync(request))
                    Assert.True(response.StatusCode==HttpStatusCode.Forbidden,$"{key}: restricted got {response.StatusCode}");
            }
        }
        Assert.Equal(publicPaths.OrderBy(x=>x).ToArray(),publicSeen.OrderBy(x=>x).ToArray());
        Assert.Equal(RestrictedDeniedRoutes.OrderBy(x=>x).ToArray(),denied.OrderBy(x=>x).ToArray());
        Assert.Equal(ownerWorkspaceRoutes.OrderBy(x=>x).ToArray(),ownerWorkspaceSeen.OrderBy(x=>x).ToArray());
        Assert.Equal(ownerPracticeRoutes.OrderBy(x=>x).ToArray(),ownerPracticeSeen.OrderBy(x=>x).ToArray());
        Assert.True(scopedRoutes>40);
        using var ownerResponse=await ownerClient.GetAsync("/api/v1/teacher/workspace-access");
        Assert.Equal(HttpStatusCode.OK,ownerResponse.StatusCode);
        // These maintenance routes are reviewed owner-only operations:
        // a real owner session is still insufficient on this unauthorized
        // non-primary test host (no ExactOrigin / primary binding). Exercise
        // denial with a bindable request, without a signed plan, confirmation,
        // primary workspace config or external storage credentials.
        foreach(var route in new[]{"purge/plan","purge/apply","purge-assets/plan","purge-assets/apply","reviewed-solutions/plan","reviewed-solutions/apply","duplicate-suppression/plan","duplicate-suppression/apply"})
        {
            using var response=await ownerClient.PostAsJsonAsync(
                "/api/v1/teacher/practice/bank-metadata/"+route,
                new{includePersonalVariants=false,confirmation=""});
            Assert.True(response.StatusCode==HttpStatusCode.Forbidden,
                $"{route}: owner without primary host/origin got {response.StatusCode}");
        }
        foreach(var route in new[]{"source/plan","source/apply","placements/plan","placements/apply"})
        {
            using var response=await ownerClient.PostAsJsonAsync("/api/v1/teacher/practice/import/"+route,new{});
            Assert.Equal(HttpStatusCode.Forbidden,response.StatusCode);
        }
        using var invalidPermit=await anonymous.PostAsJsonAsync("/api/v1/board-prototype/access",new{token="invalid"});
        Assert.Equal(HttpStatusCode.NotFound,invalidPermit.StatusCode);
    }
}
