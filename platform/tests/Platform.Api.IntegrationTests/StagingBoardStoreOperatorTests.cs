using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Npgsql;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StagingBoardStoreOperatorTests
{
    private const string Pilot = StagingCallStoreOperator.PilotOrigin;
    private const string DbName = "platform_tests";
    private const string Owner = "platform_tests";
    private const string Runtime = "board_fixture_app";
    private const string Creator = "gen_user";
    private static readonly Guid Workspace = new("11111111-1234-1234-1234-111111111111");

    [Fact]
    public void RequiresExactStandAppDatabaseWorkspaceAndDisabledRoutes()
    {
        foreach (var (name,key,value,expected) in new (string,string,string?,string)[]
        {
            ("Production","StagingPilotGate:Origin",Pilot,"SA08_BOARD_WRONG_STAND"),
            ("Staging","StagingPilotGate:Origin","https://unrelated-stand-aaaa.twc1.net","SA08_BOARD_WRONG_STAND"),
            ("Staging","BoardPrototype:Enabled","true","SA08_BOARD_ROUTES_MUST_BE_OFF"),
            ("Staging",StagingBoardStoreOperator.StageFlag,"true","SA08_BOARD_ROUTES_MUST_BE_OFF"),
            ("Staging","Sa08BoardStore:ExpectedAppDatabase","other_app","SA08_BOARD_WRONG_APP_DATABASE"),
            ("Staging","StagingDatabaseTls:Host","172.16.0.17","SA08_BOARD_WRONG_APP_DATABASE"),
            ("Staging","VideoCallPreview:WorkspaceAllowlist",$"{Workspace},{Guid.NewGuid():D}","SA08_BOARD_ONE_SYNTHETIC_WORKSPACE_REQUIRED"),
            ("Staging","BoardPrototype:StagingWorkspaceId",Guid.NewGuid().ToString("D"),"SA08_BOARD_ONE_SYNTHETIC_WORKSPACE_REQUIRED")
        })
        {
            var cfg = Settings();
            cfg[key] = value;
            var failure = Assert.Throws<StagingBoardStoreOperator.Rejected>(() => StagingBoardStoreOperator.ReadPlan(Build(name, cfg)));
            Assert.Equal(expected, failure.Message);
        }
        var plan = StagingBoardStoreOperator.ReadPlan(Build("Staging", Settings()));
        Assert.Equal(DbName, plan.App.Database);
        Assert.Equal(Runtime, plan.App.Username);
        Assert.Equal(Workspace, plan.Workspace);
        Assert.False(plan.App.Pooling);
        Assert.Equal(Creator, StagingBoardStoreOperator.RequireDistinctCreator(Creator, Runtime));
        Assert.Equal("SA08_BOARD_SEPARATE_CREATOR_REQUIRED", Assert.Throws<StagingBoardStoreOperator.Rejected>(
            () => StagingBoardStoreOperator.RequireDistinctCreator(Creator, Creator)).Message);
    }

    private sealed class LocalTlsBoardStoreFactAttribute : FactAttribute
    {
        public LocalTlsBoardStoreFactAttribute()
        {
            if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("TAS_SA08_BOARD_OPERATOR_FIXTURE")))
                Skip = "Requires explicit disposable loopback PostgreSQL VerifyFull owner fixture.";
        }
    }

    [LocalTlsBoardStoreFact]
    public async Task DistinctDelegatedCreatorCanProvisionOnceAndOnlyAfterReadOnlyProof()
    {
        var raw = Environment.GetEnvironmentVariable("TAS_SA08_BOARD_OPERATOR_FIXTURE") ?? throw new InvalidOperationException();
        var config = new NpgsqlConnectionStringBuilder(raw);
        Assert.Equal("127.0.0.1", config.Host);
        Assert.Equal(DbName,config.Database);
        Assert.Equal(Owner,config.Username);
        Assert.Equal(SslMode.VerifyFull,config.SslMode);
        Assert.NotEmpty(config.RootCertificate!);
        await using var admin = NpgsqlDataSource.Create(raw);
        await using var owner = await admin.OpenConnectionAsync();
        await using (var seed = new NpgsqlCommand("""
            CREATE ROLE board_fixture_app LOGIN;
            CREATE ROLE gen_user LOGIN;
            CREATE SCHEMA platform;
            CREATE TABLE platform."TeacherUsers"("Id" uuid PRIMARY KEY, "IsActive" bool, "Email" text);
            CREATE TABLE platform."Workspaces"("Id" uuid PRIMARY KEY, "IsActive" bool);
            CREATE TABLE platform."WorkspaceMemberships"("WorkspaceId" uuid,"TeacherUserId" uuid,"Role" text,"IsActive" bool);
            INSERT INTO platform."TeacherUsers" VALUES('10101010-1010-1010-1010-101010101010',true,
                'sa08-pilot-0123456789abcdef0123456789abcdef@qa.invalid');
            INSERT INTO platform."Workspaces" VALUES('11111111-1234-1234-1234-111111111111',true);
            INSERT INTO platform."WorkspaceMemberships" VALUES('11111111-1234-1234-1234-111111111111',
                '10101010-1010-1010-1010-101010101010','owner',true);
            """, owner)) await seed.ExecuteNonQueryAsync();

        config.Username = Runtime;
        config.Password = "";
        await using var runtime = NpgsqlDataSource.Create(config.ConnectionString);
        config.Username = Creator;
        await using var creator = NpgsqlDataSource.Create(config.ConnectionString);

        async Task Configure(string sql)
        {
            await using var command = new NpgsqlCommand(sql, owner);
            await command.ExecuteNonQueryAsync();
        }

        async Task<string> ExistingPlatformAcl()
        {
            await using var query = new NpgsqlCommand("""
                WITH acl AS (
                    SELECT 'schema' AS name,nspacl::text AS entries FROM pg_namespace WHERE nspname='platform'
                    UNION ALL
                    SELECT c.relname, c.relacl::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                        WHERE n.nspname='platform'
                    UNION ALL
                    SELECT c.relname || '.' || a.attname,a.attacl::text FROM pg_attribute a
                        JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
                        WHERE n.nspname='platform' AND a.attnum>0 AND NOT a.attisdropped
                )
                SELECT string_agg(name || '=' || coalesce(entries,'<>'), ';' ORDER BY name) FROM acl
                """, owner);
            return Assert.IsType<string>(await query.ExecuteScalarAsync());
        }

        Task Check(Guid? workspace = null, string db = DbName) =>
            StagingBoardStoreOperator.VerifyCreatorAsync(creator, db, Runtime, workspace ?? Workspace, default);

        var ownerAttempt = await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => StagingBoardStoreOperator.VerifyRuntimeAsync(admin, DbName, Owner, false, default));
        Assert.Equal("SA08_BOARD_RUNTIME_NOT_SEPARATE", ownerAttempt.Message);
        Assert.False(await StagingBoardStoreOperator.VerifyRuntimeAsync(runtime, DbName, Runtime, false, default));

        Assert.Equal("SA08_BOARD_WRONG_DATABASE_OR_OWNER", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => Check(db: "wrong_stage_db"))).Message);
        Assert.Equal("SA08_BOARD_WRONG_DATABASE_OR_OWNER", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => StagingBoardStoreOperator.VerifyCreatorAsync(runtime, DbName, Runtime, Workspace, default))).Message);
        Assert.Equal("SA08_BOARD_CREATOR_CANNOT_CREATE_SCHEMA", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => Check())).Message);
        await Configure("GRANT CREATE ON DATABASE platform_tests TO gen_user");
        Assert.Equal("SA08_BOARD_CREATOR_CANNOT_VERIFY_WORKSPACE", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => Check())).Message);
        await Configure("""
            GRANT USAGE ON SCHEMA platform TO gen_user;
            GRANT SELECT ("Id","IsActive") ON platform."Workspaces" TO gen_user;
            GRANT SELECT ("WorkspaceId","TeacherUserId","Role","IsActive")
                ON platform."WorkspaceMemberships" TO gen_user;
            GRANT SELECT ("Id","Email","IsActive") ON platform."TeacherUsers" TO gen_user;
            GRANT gen_user TO board_fixture_app;
            """);
        Assert.Equal("SA08_BOARD_SEPARATE_RUNTIME_REQUIRED", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => Check())).Message);
        await Configure("REVOKE gen_user FROM board_fixture_app");
        Assert.Equal("SA08_BOARD_WRONG_DATABASE_OR_OWNER", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => StagingBoardStoreOperator.VerifyCreatorAsync(creator, DbName, Creator, Workspace, default))).Message);
        Assert.Equal("SA08_BOARD_WRONG_DATABASE_OR_OWNER", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => StagingBoardStoreOperator.ProvisionAsync(creator, DbName, Creator, Workspace, default))).Message);
        Assert.False(await StagingBoardStoreOperator.VerifyRuntimeAsync(runtime, DbName, Runtime, false, default));
        await Configure("""
            ALTER TABLE platform."TeacherUsers" ENABLE ROW LEVEL SECURITY;
            CREATE POLICY hidden_members ON platform."TeacherUsers" FOR SELECT TO gen_user
                USING ("Email" ~ '^sa08-pilot-');
            """);
        Assert.Equal("SA08_BOARD_CREATOR_CANNOT_VERIFY_WORKSPACE", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => Check())).Message);
        await Configure("""
            ALTER TABLE platform."TeacherUsers" DISABLE ROW LEVEL SECURITY;
            INSERT INTO platform."TeacherUsers" VALUES('10101010-1010-1010-1010-101010101011',true,'not-a-fixture@example.invalid');
            INSERT INTO platform."WorkspaceMemberships" VALUES('11111111-1234-1234-1234-111111111111',
                '10101010-1010-1010-1010-101010101011','teacher',true);
            """);
        Assert.Equal("SA08_BOARD_FRESH_SYNTHETIC_WORKSPACE_REQUIRED", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => Check())).Message);
        await Configure("DELETE FROM platform.\"WorkspaceMemberships\" WHERE \"Role\"='teacher'");
        Assert.Equal("SA08_BOARD_FRESH_SYNTHETIC_WORKSPACE_REQUIRED", (await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => Check(Guid.NewGuid()))).Message);

        // Database owner still works. The chosen nonowner can prove readiness without writing any schema.
        await StagingBoardStoreOperator.VerifyCreatorAsync(admin, DbName, Runtime, Workspace, default);
        var existingAcl = await ExistingPlatformAcl();
        await Check();
        Assert.False(await StagingBoardStoreOperator.VerifyRuntimeAsync(runtime, DbName, Runtime, false, default));
        await StagingBoardStoreOperator.ProvisionAsync(creator, DbName, Runtime, Workspace, default);
        Assert.True(await StagingBoardStoreOperator.VerifyRuntimeAsync(runtime, DbName, Runtime, true, default));
        Assert.Equal(existingAcl, await ExistingPlatformAcl());
        await using (var ownership = new NpgsqlCommand("""
            SELECT pg_get_userbyid(nspowner)='gen_user'
                AND NOT has_table_privilege(nspowner,'platform."TeacherUsers"','SELECT')
                AND NOT has_table_privilege(nspowner,'platform."TeacherUsers"','UPDATE')
            FROM pg_namespace WHERE nspname='tas_board_video_sa08'
            """, owner))
            Assert.True(await ownership.ExecuteScalarAsync() is true);
        var twice = await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => StagingBoardStoreOperator.ProvisionAsync(creator, DbName, Runtime, Workspace, default));
        Assert.Equal("SA08_BOARD_WRONG_DATABASE_OR_OWNER",twice.Message);

        await using (var app = await runtime.OpenConnectionAsync())
        {
            await using var fence = new NpgsqlCommand("SELECT mode FROM tas_board_video_sa08.writer_fence WHERE singleton FOR SHARE",app);
            Assert.Equal("signalr",await fence.ExecuteScalarAsync());
            await using var mutate = new NpgsqlCommand("UPDATE tas_board_video_sa08.writer_fence SET singleton=true",app);
            Assert.Equal("SA08_BOARD_FENCE_OPERATOR_ONLY",(await Assert.ThrowsAsync<PostgresException>(
                () => mutate.ExecuteNonQueryAsync())).MessageText);
        }

        await using var accidentalWidening =
            new NpgsqlCommand("GRANT UPDATE(mode) ON tas_board_video_sa08.writer_fence TO board_fixture_app", owner);
        await accidentalWidening.ExecuteNonQueryAsync();
        var widened = await Assert.ThrowsAsync<StagingBoardStoreOperator.Rejected>(
            () => StagingBoardStoreOperator.VerifyRuntimeAsync(runtime, DbName, Runtime, true, default));
        Assert.Equal("SA08_BOARD_RUNTIME_PRIVILEGES_REJECTED", widened.Message);
    }

    private static WebApplicationBuilder Build(string environment, Dictionary<string,string?> settings)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = environment });
        builder.Configuration.AddInMemoryCollection(settings);
        return builder;
    }

    private static Dictionary<string, string?> Settings() => new()
    {
        ["Cors:AllowedOrigins:0"] = Pilot,
        ["StagingPilotGate:Enabled"] = "true",
        ["StagingPilotGate:Origin"] = Pilot,
        ["StagingPilotGate:AccessSecret"] = new string('a',64),
        ["StagingDatabaseTls:Host"] = "10.19.11.17",
        ["Database:ConnectionString"] = "Host=10.19.11.17;Database=platform_tests;Username=board_fixture_app;Password=synthetic-fixture;Ssl Mode=VerifyFull",
        ["Sa08BoardStore:ExpectedAppDatabase"] = DbName,
        ["VideoCallPreview:CabinetOrigin"] = Pilot,
        ["VideoCallPreview:WorkspaceAllowlist"] = Workspace.ToString("D")
    };
}
