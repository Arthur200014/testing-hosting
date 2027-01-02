using System.Security.Claims;
using System.Text.Json;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using TestingHosting.Platform.IdentityAccess;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Subscriptions;
using TestingHosting.Platform.TestAttempts;
using TestingHosting.Platform.VideoConferencing;

// Explicit practice data package validation/import; never performed at application startup.
if (args.Length > 0 && args[0] is TestingHosting.Platform.Practice.PracticeImport.PlanCommand or
    TestingHosting.Platform.Practice.PracticeImport.ApplyCommand)
{
    try { await TestingHosting.Platform.Practice.PracticeImport.RunOperatorAsync(args); }
    catch (TestingHosting.Platform.Practice.PracticeImportRejected error)
    { Console.Error.WriteLine(error.Message); Environment.ExitCode = 1; }
    catch (Exception)
    { Console.Error.WriteLine("PRACTICE_IMPORT_FAILED"); Environment.ExitCode = 1; }
    return;
}

// Explicit metadata-only bank recovery; no HTTP route or startup mutation.
if (args.Length > 0 && args[0] is TestingHosting.Platform.Practice.PracticeBankMetadataBackfill.PlanCommand or
    TestingHosting.Platform.Practice.PracticeBankMetadataBackfill.ApplyCommand)
{
    try { await TestingHosting.Platform.Practice.PracticeBankMetadataBackfill.RunOperatorAsync(args); }
    catch (TestingHosting.Platform.Practice.PracticeImportRejected error)
    { Console.Error.WriteLine(error.Message); Environment.ExitCode = 1; }
    catch (Exception)
    { Console.Error.WriteLine("PRACTICE_BANK_METADATA_FAILED"); Environment.ExitCode = 1; }
    return;
}


// Explicit primary read-only bank audit. Never starts the HTTP application.
if (args.Contains(TestingHosting.Platform.Practice.PracticeBankAudit.Command, StringComparer.Ordinal))
{
    try { await TestingHosting.Platform.Practice.PracticeBankAudit.RunOperatorAsync(args); }
    catch (TestingHosting.Platform.Practice.PracticeBankAuditRejected error)
    { Console.Error.WriteLine(error.Message); Environment.ExitCode = 1; }
    catch (Exception)
    { Console.Error.WriteLine("PRACTICE_AUDIT_FAILED"); Environment.ExitCode = 1; }
    return;
}

// Exact stand operator only. The existing generic read-only command stays unchanged.
if (args.Contains(OwnTeacherIds.StageCommand, StringComparer.Ordinal))
{
    try
    {
        if (args.Length != 1) throw new InvalidOperationException();
        var workspace = await OwnTeacherIds.FindStagingWorkspaceAsync(WebApplication.CreateBuilder([]),
            Console.In, Console.IsInputRedirected);
        Console.WriteLine($"workspace_id={workspace:D}");
    }
    catch (OwnTeacherIds.StageRejected error)
    {
        Console.Error.WriteLine(error.Code);
        Environment.ExitCode = 1;
    }
    catch (Exception)
    {
        Console.Error.WriteLine("SA08_OWN_WORKSPACE_LOOKUP_REJECTED");
        Environment.ExitCode = 1;
    }
    return;
}

// Owner-only production provisioning. No HTTP, migration of materials or worker startup.
if (args.Contains("--sa09-provision-main-material-queue", StringComparer.Ordinal))
{
    try
    {
        if (args.Length != 1) throw new InvalidOperationException("SA09_PRODUCTION_COMMAND_REJECTED");
        var provision = WebApplication.CreateBuilder([]);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await TestingHosting.Platform.BackgroundJobs.PostgresBackgroundJobQueue.ProvisionMainMaterialsAsync(
            provision.Environment, provision.Configuration, timeout.Token);
        Console.WriteLine("SA09_MAIN_QUEUE_PROVISIONED");
    }
    catch (InvalidOperationException error) when (error.Message is
        "SA09_PRODUCTION_COMMAND_REJECTED" or "SA09_PRODUCTION_CONFIG_REJECTED" or
        "SA09_PRODUCTION_DATABASE_REJECTED" or "SA09_PRODUCTION_ROLE_OR_SCHEMA_REJECTED" or
        "SA09_PRODUCTION_WORKER_RIGHTS_REJECTED")
    {
        Console.Error.WriteLine(error.Message);
        Environment.ExitCode = 1;
    }
    catch (Exception)
    {
        Console.Error.WriteLine("SA09_MAIN_QUEUE_PROVISION_FAILED");
        Environment.ExitCode = 1;
    }
    return;
}

// An explicit owner console command, never an HTTP endpoint or a startup task.
var sa09BackfillCommand = args.FirstOrDefault(arg => arg is
    TestingHosting.Platform.BackgroundJobs.PostgresBackgroundJobQueue.MaterialBackfillPlanCommand or
    TestingHosting.Platform.BackgroundJobs.PostgresBackgroundJobQueue.MaterialBackfillApplyCommand or
    TestingHosting.Platform.BackgroundJobs.PostgresBackgroundJobQueue.MaterialRetryCommand);
if (sa09BackfillCommand is not null)
{
    try
    {
        if (args.Length != 1) throw new InvalidOperationException("SA09_BACKFILL_CONFIG_REJECTED");
        var apply = sa09BackfillCommand ==
            TestingHosting.Platform.BackgroundJobs.PostgresBackgroundJobQueue.MaterialBackfillApplyCommand;
        var backfill = WebApplication.CreateBuilder([]);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        if (sa09BackfillCommand == TestingHosting.Platform.BackgroundJobs.PostgresBackgroundJobQueue.MaterialRetryCommand)
        {
            if (!await TestingHosting.Platform.BackgroundJobs.PostgresBackgroundJobQueue.RunMainMaterialRetryAsync(
                    backfill.Environment, backfill.Configuration, timeout.Token))
                throw new InvalidOperationException("SA09_MATERIAL_RETRY_REFUSED");
            Console.WriteLine("SA09_MATERIAL_RETRY_QUEUED");
            return;
        }
        var result = await TestingHosting.Platform.BackgroundJobs.PostgresBackgroundJobQueue.RunMainMaterialBackfillAsync(
            backfill.Environment, backfill.Configuration, apply, timeout.Token);
        Console.WriteLine(FormattableString.Invariant(
            $"SA09_BACKFILL_{(apply ? "COMMITTED" : "PLAN")} active={result.ActiveFiles} eligible={result.EligibleFiles} eligible_bytes={result.EligibleBytes} completed_jobs_before={result.CompletedJobs} pending_jobs_before={result.PendingJobs} failed_or_conflicting={result.FailedOrConflictingJobs} unscheduled_before={result.UnscheduledFiles} batch_files={result.BatchFiles} batch_bytes={result.BatchBytes}"));
    }
    catch (InvalidOperationException error) when (error.Message is
        "SA09_BACKFILL_CONFIG_REJECTED" or "SA09_BACKFILL_OWNER_REJECTED" or
        "SA09_BACKFILL_BUSY" or "SA09_BACKFILL_BINDING_REJECTED" or
        "SA09_BACKFILL_BATCH_PENDING" or "SA09_BACKFILL_REVIEW_REQUIRED" or
        "SA09_MATERIAL_RETRY_CONFIG_REJECTED" or "SA09_MATERIAL_RETRY_REFUSED")
    {
        Console.Error.WriteLine(error.Message);
        Environment.ExitCode = 1;
    }
    catch (Exception)
    {
        Console.Error.WriteLine("SA09_BACKFILL_FAILED");
        Environment.ExitCode = 1;
    }
    return;
}

// Read-only production call verification: no HTTP host, writes, or migrations.
if (args.Contains("--sa08-verify-production-call-store", StringComparer.Ordinal))
{
    try
    {
        if (args.Length != 1) throw new InvalidOperationException();
        var probe = WebApplication.CreateBuilder([]);
        if (!probe.Environment.IsProduction() ||
            VideoPreviewOptions.TryRead(probe.Environment, probe.Configuration) is not { } settings)
        {
            Console.Error.WriteLine("SA08_PRODUCTION_CONFIG_REJECTED");
            Environment.ExitCode = 1;
            return;
        }
        using var tls = await StagingDatabaseTls.ReadProductionCallStoreAsync(
            probe.Environment, probe.Configuration, settings.StoreConnectionString);
        await using var source = tls?.CreateDataSource(settings.StoreConnectionString) ??
            Npgsql.NpgsqlDataSource.Create(settings.StoreConnectionString);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        if (!await PostgresCallSessionStore.IsPreviewReadyAsync(source, timeout.Token))
        {
            Console.Error.WriteLine("SA08_PRODUCTION_STORE_NOT_READY");
            Environment.ExitCode = 1;
            return;
        }
        using var provider = new PreviewLiveKitProvider(settings, TimeProvider.System,
            providerDeploymentId: settings.ObservedProviderDeploymentId);
        if (!await provider.IsReadyAsync(timeout.Token))
        {
            Console.Error.WriteLine("SA08_PRODUCTION_PROVIDER_NOT_READY");
            Environment.ExitCode = 1;
            return;
        }
        Console.WriteLine("SA08_PRODUCTION_STORE_AND_PROVIDER_READY");
    }
    catch (Exception)
    {
        Console.Error.WriteLine("SA08_PRODUCTION_PREFLIGHT_FAILED");
        Environment.ExitCode = 1;
    }
    return;
}

// Private staging operator modes never start HTTP, run application migrations, or enable video.
var sa08Command = args.FirstOrDefault(arg => arg is StagingCallStoreOperator.ProvisionCommand
    or StagingCallStoreOperator.VerifyCommand or StagingCallStoreOperator.CheckSetupCommand
    or StagingCallStoreOperator.CheckConfiguredSetupCommand or StagingCallStoreOperator.ProvisionConfiguredCommand);
if (sa08Command is not null)
{
    try
    {
        if (args.Length != 1) throw new StagingCallStoreOperator.Rejected("SA08_STORE_COMMAND_INVALID");
        await StagingCallStoreOperator.RunAsync(WebApplication.CreateBuilder([]), sa08Command);
    }
    catch (StagingCallStoreOperator.Rejected e)
    {
        Console.Error.WriteLine(e.Message);
        Environment.ExitCode = 1;
    }
    catch (Exception)
    {
        // Never expose a connection string, authentication details, or server error.
        Console.Error.WriteLine("SA08_STORE_OPERATION_FAILED");
        Environment.ExitCode = 1;
    }
    return;
}

// Fresh private lesson-board journal is a separate owner-only console operation.
var boardStoreCommand = args.FirstOrDefault(arg => arg is StagingBoardStoreOperator.ProvisionCommand or StagingBoardStoreOperator.VerifyCommand or StagingBoardStoreOperator.CheckCreatorCommand);
if (boardStoreCommand is not null)
{
    try
    {
        if (args.Length != 1) throw new StagingBoardStoreOperator.Rejected("SA08_BOARD_COMMAND_INVALID");
        await StagingBoardStoreOperator.RunAsync(WebApplication.CreateBuilder([]), boardStoreCommand);
    }
    catch (StagingBoardStoreOperator.Rejected e) { Console.Error.WriteLine(e.Message); Environment.ExitCode = 1; }
    catch (StagingCallStoreOperator.Rejected e) { Console.Error.WriteLine(e.Message); Environment.ExitCode = 1; }
    catch (Exception) { Console.Error.WriteLine("SA08_BOARD_OPERATION_FAILED"); Environment.ExitCode = 1; }
    return;
}

// Explicit one-shot staging operator command. It never starts the web host.
if (args.Contains(Sa08SyntheticTeacherSeed.CommandName, StringComparer.Ordinal))
{
    try
    {
        var workspaceId = await Sa08SyntheticTeacherSeed.RunAsync(args, Console.In, Console.IsInputRedirected);
        Console.WriteLine($"workspace_id={workspaceId:D}");
    }
    catch (Exception)
    {
        Console.Error.WriteLine("SA08_SYNTHETIC_TEACHER_SEED_REJECTED");
        Environment.ExitCode = 1;
    }
    return;
}

// This private startup mode is passed by the entrypoint. Do not mix it with
// administration commands or pass it as an ASP.NET configuration switch.
var serveMigrated = args.Contains("--serve-migrated", StringComparer.Ordinal);
if (serveMigrated && args.Length != 1)
{
    Console.Error.WriteLine("The migration-first startup command must be used alone.");
    Environment.ExitCode = 2;
    return;
}

var builder = WebApplication.CreateBuilder(serveMigrated ? [] : args);

// This command is a private synthetic fixture coordinator, not a hosted API.
if (args.Contains(TestingHosting.Platform.Boards.PlannedRoomOwnershipFixture.CommandName,StringComparer.Ordinal))
{
    try{await TestingHosting.Platform.Boards.PlannedRoomOwnershipFixture.RunAsync(builder,args);}
    catch(Exception){Console.Error.WriteLine("SCALE07_HANDOFF_FIXTURE_REJECTED");Environment.ExitCode=1;}
    return;
}

// Private operator CLI. Input is two lines: the exact teacher email and workspace slug (blank requires a unique active match).
if (args.Contains("--own-teacher-ids-readonly", StringComparer.Ordinal))
{
    try
    {
        if (args.Length != 1) throw new InvalidOperationException();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        await OwnTeacherIds.WriteAsync(StartupConfiguration.GetConnectionString(builder.Configuration),
            Console.In, Console.Out, Console.IsInputRedirected, timeout.Token);
    }
    catch (Exception)
    {
        Console.Error.WriteLine("Teacher ID lookup failed or did not match exactly one active membership.");
        Environment.ExitCode = 1;
    }
    return;
}

// Private CLI only: no web host, migrations, bootstrap or arbitrary SQL.
if (args.Contains("--db-role-readonly", StringComparer.Ordinal))
{
    try
    {
        if (args.Length != 1) throw new InvalidOperationException();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        await DatabaseRoleReport.WriteAsync(StartupConfiguration.GetConnectionString(builder.Configuration),
            Console.Out, timeout.Token);
    }
    catch (Exception)
    {
        // Do not disclose connection strings, usernames or server errors.
        Console.Error.WriteLine("Database role report failed; no changes were requested.");
        Environment.ExitCode = 1;
    }
    return;
}

var stagingGate = StagingPilotGate.Read(builder.Environment, builder.Configuration);
using var stagingTls = await StagingDatabaseTls.ReadAsync(builder.Environment, builder.Configuration);
var productionCallTlsRejected = false;
StagingDatabaseTls? productionCallTls = null;
if (builder.Environment.IsProduction() &&
    VideoPreviewOptions.TryRead(builder.Environment, builder.Configuration) is { } productionCalls)
{
    try
    {
        productionCallTls = await StagingDatabaseTls.ReadProductionCallStoreAsync(
            builder.Environment, builder.Configuration, productionCalls.StoreConnectionString);
    }
    catch (Exception)
    {
        // An unavailable or untrusted optional call store must not prevent ordinary TAS startup.
        productionCallTlsRejected = true;
        Console.Error.WriteLine("SA08_PRODUCTION_CALL_STORE_TLS_REJECTED");
    }
}
using var ownedProductionCallTls = productionCallTls;

TestingHosting.Platform.Boards.HostedBoardPilot.Register(builder);
TestingHosting.Platform.Boards.SignalRBoardPilot.Register(builder, hasPinnedAppDataSource: stagingTls is not null);
TestingHosting.Platform.InteractiveLessons.InteractiveEndpoints.Register(builder);

builder.Services.AddStackExchangeRedisCache(_ => { });
builder.Services.AddOptions<Microsoft.Extensions.Caching.StackExchangeRedis.RedisCacheOptions>()
    .Configure<IConfiguration>((options, configuration) =>
    {
        var connection = configuration["Redis:ConnectionString"];
        if (string.IsNullOrWhiteSpace(connection)) return;
        var redis = StackExchange.Redis.ConfigurationOptions.Parse(connection);
        redis.AbortOnConnectFail = false;
        redis.ConnectTimeout = 1000;
        redis.ConnectRetry = 0;
        redis.AsyncTimeout = 750;
        options.ConfigurationOptions = redis;
        options.InstanceName = "tas:lookup:v1:";
    });
builder.Services.AddScoped<WorkspaceLookupCache>();
builder.Services.AddSingleton<WorkspaceCacheAvailability>();


builder.Services.AddSingleton(serviceProvider =>
    StartupConfiguration.GetJwtOptions(serviceProvider.GetRequiredService<IConfiguration>()));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<IStudentCodeHasher>(serviceProvider =>
    new StudentCodeHasher(StartupConfiguration.GetPepper(serviceProvider.GetRequiredService<IConfiguration>())));
SessionEndpoints.Register(builder.Services);
TestingHosting.Platform.Telegram.TelegramTransport.Register(builder);
TestingHosting.Platform.Telegram.TelegramCabinetSyncEndpoints.Register(builder.Services);
TestingHosting.Platform.Telegram.TelegramAuthEndpoints.Register(builder.Services);
TestingHosting.Platform.Telegram.TelegramNotificationRegistration.AddTelegramNotifications(builder.Services);
builder.Services.AddScoped<TestingHosting.Platform.Telegram.TelegramTeacherFlow>();
builder.Services.AddScoped<TestingHosting.Platform.Telegram.ITelegramUpdateHandler, TestingHosting.Platform.Telegram.TelegramTeacherHandler>();
TestingHosting.Platform.Telegram.TelegramStudentHandler.Register(builder.Services);
StudentEndpoints.Register(builder.Services);
LessonEndpoints.Register(builder.Services);
TestingHosting.Platform.VideoConferencing.LessonVideoPreviewLane.Register(builder, stagingTls ?? productionCallTls, productionCallTlsRejected);
TestingHosting.Platform.BackgroundJobs.Sa09MaterialWorkerSupervisor.Register(builder);
SubscriptionEndpoints.Register(builder.Services);
HomeworkEndpoints.Register(builder.Services);
builder.Services.AddSingleton(serviceProvider => new TeacherInviteCodeIssuer(
    StartupConfiguration.GetPepper(serviceProvider.GetRequiredService<IConfiguration>())));
ResultEndpoints.Register(builder.Services);
StudentProgressEndpoints.Register(builder.Services);
PupilHistoryEndpoints.Register(builder.Services);
AnnouncementEndpoints.Register(builder.Services);
RepresentativeEndpoints.Register(builder.Services);
IndividualClassEndpoints.Register(builder.Services);
MaterialEndpoints.Register(builder.Services);
Sa09MaterialRead.Register(builder);
TestingHosting.Platform.Practice.PracticeEndpoints.Register(builder);
Sa09PrimaryMaterialStore.Register(builder);
CurriculumEndpoints.Register(builder.Services);
RecordingEndpoints.Register(builder.Services);
GroupEndpoints.Register(builder.Services);
ScheduleEndpoints.Register(builder.Services);
builder.Services.AddSingleton<IPasswordHasher<TeacherUser>, PasswordHasher<TeacherUser>>();
builder.Services.AddSingleton<TeacherTokenIssuer>();
builder.Services.AddScoped<IAuthorizationHandler, ActiveTeacherSessionHandler>();
builder.Services.AddScoped<IAuthorizationHandler, ActiveStudentBrowserSessionHandler>();
builder.Services.AddSingleton<StudentTokenIssuer>();
if (stagingTls is not null)
    builder.Services.AddSingleton<Npgsql.NpgsqlDataSource>(_ =>
        stagingTls.CreateDataSource(StartupConfiguration.GetConnectionString(builder.Configuration)));
builder.Services.AddDbContext<PlatformDbContext>((services, options) =>
{
    if (stagingTls is null)
        options.UseNpgsql(StartupConfiguration.GetConnectionString(builder.Configuration),
            postgres => postgres.MigrationsHistoryTable("__EFMigrationsHistory", "public"));
    else
        options.UseNpgsql(services.GetRequiredService<Npgsql.NpgsqlDataSource>(),
            postgres => postgres.MigrationsHistoryTable("__EFMigrationsHistory", "public"));
});
builder.Services.AddHealthChecks()
    .AddCheck<DatabaseHealthCheck>("database", tags: ["ready"])
    .AddCheck<DatabaseMigrationsHealthCheck>("migrations", tags: ["migrations"],
        timeout: TimeSpan.FromSeconds(6));

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        var jwtOptions = StartupConfiguration.GetJwtOptions(builder.Configuration);
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwtOptions.Issuer,
            ValidateAudience = true,
            ValidAudience = jwtOptions.Audience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Convert.FromBase64String(jwtOptions.SigningKey)),
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30),
            RoleClaimType = "role",
            NameClaimType = ClaimsIdentity.DefaultNameClaimType
        };
    });
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("student", policy => policy.RequireAuthenticatedUser().RequireClaim("role", "student")
        .AddRequirements(new ActiveStudentBrowserSessionRequirement()));
    options.AddPolicy("teacher", policy => policy.RequireAuthenticatedUser()
        .RequireClaim("role", "teacher").AddRequirements(new ActiveTeacherSessionRequirement()));
    options.AddPolicy("workspace-owner", policy => policy.RequireAuthenticatedUser()
        .RequireClaim("role", "teacher").RequireClaim("workspace_role", "owner")
        .AddRequirements(new ActiveTeacherSessionRequirement()));
});
builder.Services.AddCors(options => options.AddPolicy("browser", policy =>
    policy.WithOrigins(StartupConfiguration.GetAllowedOrigins(builder.Configuration))
        .WithMethods("GET", "POST", "PATCH").WithHeaders("Content-Type", "Authorization")));
TestingHosting.Platform.Studio.StudioEndpoints.Register(builder);
TestingHosting.Platform.AI.AiGatewayModule.Register(builder);
builder.Services.AddRateLimiter(options =>
{
    var studentSessionOptions = StartupConfiguration.GetStudentSessionOptions(builder.Configuration);
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddConcurrencyLimiter("sa08-video-preview", limit =>
    {
        limit.PermitLimit = 8;
        limit.QueueLimit = 0;
    });
    // Dashboard polling must never occupy the separate call start/join limiter.
    options.AddConcurrencyLimiter("sa08-student-live-lessons", limit =>
    {
        limit.PermitLimit = 3;
        limit.QueueLimit = 0;
    });
    options.AddConcurrencyLimiter("file-uploads", limiter => { limiter.PermitLimit=2;limiter.QueueLimit=0; });
    // Public, immutable OCR artifacts have a separate bounded streaming lane.
    options.AddConcurrencyLimiter("printed-ocr-assets", limiter => { limiter.PermitLimit=8;limiter.QueueLimit=0; });
    options.AddPolicy("teacher-signups", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 5, Window = TimeSpan.FromMinutes(1), QueueLimit = 0
        }));
    options.AddPolicy("teacher-sessions", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = studentSessionOptions.RateLimitPermitLimit,
            Window = TimeSpan.FromSeconds(studentSessionOptions.RateLimitWindowSeconds),
            QueueLimit = 0, AutoReplenishment = true
        }));
    options.AddPolicy("teacher-invitation-acceptance", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = studentSessionOptions.RateLimitPermitLimit,
            Window = TimeSpan.FromSeconds(studentSessionOptions.RateLimitWindowSeconds),
            QueueLimit = 0, AutoReplenishment = true
        }));
    options.AddPolicy("teacher-password-change", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = studentSessionOptions.RateLimitPermitLimit,
            Window = TimeSpan.FromSeconds(studentSessionOptions.RateLimitWindowSeconds),
            QueueLimit = 0, AutoReplenishment = true
        }));
    // One classroom can be behind a single NAT. Opening a link must not
    // spend a password attempt. Registration still requires a valid grant.
    foreach (var (policy, limit) in new[] { ("student-link-preview", 90), ("student-link-register", 30), ("student-link-accept", 60) })
        options.AddPolicy(policy, context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = limit, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true
            }));
    options.AddPolicy("student-sessions", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = studentSessionOptions.RateLimitPermitLimit,
            Window = TimeSpan.FromSeconds(studentSessionOptions.RateLimitWindowSeconds),
            QueueLimit = 0,
            AutoReplenishment = true
        }));
    options.AddPolicy("representative-acceptance", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 15,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        }));
});

var app = builder.Build();
StartupConfiguration.Validate(app.Configuration);

// Offline administration is deliberately not a network route. Credentials
// and the explicit manifest are read on stdin, never args, logs or output.
if (args.Contains("--activate-workspace-access", StringComparer.Ordinal))
{
    try
    {
        if(args.Length!=1)throw new InvalidOperationException();
        using var timeout=new CancellationTokenSource(TimeSpan.FromMinutes(5));
        var input=await Console.In.ReadToEndAsync(timeout.Token);
        if(input.Length>2_000_000)throw new InvalidOperationException();
        var manifest=JsonSerializer.Deserialize<WorkspaceActivationRequest>(input,new JsonSerializerOptions(JsonSerializerDefaults.Web))
            ?? throw new InvalidOperationException();
        var result=await WorkspaceOfflineActivation.ActivateAsync(
            StartupConfiguration.GetConnectionString(app.Configuration),manifest,timeout.Token);
        Console.WriteLine(JsonSerializer.Serialize(result,new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        Environment.ExitCode=result.Status=="activated"?0:1;
    }
    catch(Exception)
    {
        Console.Error.WriteLine("Activation failed. Inspect database admission and receipt using the private maintenance connection before resuming.");
        Environment.ExitCode=1;
    }
    return;
}

// Verify with the runtime role before acquiring admission or opening a listener.
if (serveMigrated && !await MigrationStartupGate.IsReadyAsync(app.Services))
{
    Console.Error.WriteLine("Migration-first startup blocked: database or migration readiness failed.");
    Environment.ExitCode = 1;
    return;
}

// Real processes (including migration/bootstrap commands) keep a shared
// admission lease. TestServer defaults to no lease; the isolated activation
// test explicitly opts into the real process guard.
await using var admission = !app.Environment.IsEnvironment("IntegrationTests") ||
    app.Configuration.GetValue<bool>("WorkspaceActivation:TestAdmission")
    ? await WorkspaceMaintenanceAdmission.AcquireAsync(StartupConfiguration.GetConnectionString(app.Configuration),
        tlsOptions: stagingTls?.For(StartupConfiguration.GetConnectionString(app.Configuration)))
    : null;
if(admission is not null)
{
    var lifetime=app.Lifetime;
    admission.StateChange+=(_,change)=>{
        if(!lifetime.ApplicationStopping.IsCancellationRequested &&
            change.CurrentState is System.Data.ConnectionState.Broken or System.Data.ConnectionState.Closed)
            lifetime.StopApplication();
    };
}

if (args.Contains("--migrate", StringComparer.Ordinal))
{
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync();
    return;
}

if (args.Contains("--bootstrap-teacher", StringComparer.Ordinal))
{
    await TeacherBootstrapper.RunAsync(app.Services, app.Configuration);
    return;
}

stagingGate?.Use(app);
LessonVideoPreviewCabinet.UseProductionTransport(app);
app.UseMiddleware<TestingHosting.Platform.Observability.RequestTelemetry>();
var releaseIdentity = TestingHosting.Platform.Observability.ReleaseIdentity.Load(
    Path.Combine(AppContext.BaseDirectory, "tas-release.json"));
app.Use(async (context, next) =>
{
    if (releaseIdentity is not null)
        context.Response.OnStarting(() =>
        {
            context.Response.Headers["X-TAS-Source"] = releaseIdentity.SourceId;
            if (releaseIdentity.Commit is not null)
                context.Response.Headers["X-TAS-Commit"] = releaseIdentity.Commit;
            return Task.CompletedTask;
        });
    await next(context);
});
app.Use(TestingHosting.Platform.Observability.ApiFailureDiagnostics.ObserveAsync);
app.UseExceptionHandler(exceptionHandlerApp => exceptionHandlerApp.Run(
    TestingHosting.Platform.Observability.ApiFailureDiagnostics.HandleAsync));
app.UseCors("browser");
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
RestrictedAccessPilot.Use(app);

SessionEndpoints.MapSignIn(app);
TestingHosting.Platform.Telegram.TelegramTransport.Map(app);
TestingHosting.Platform.Telegram.TelegramCabinetSyncEndpoints.Map(app);
TestingHosting.Platform.Telegram.TelegramAuthEndpoints.Map(app);
TestingHosting.Platform.Telegram.TelegramNotificationRegistration.MapTelegramNotifications(app);

TeacherProfileEndpoints.Map(app);
WorkspaceAccessEndpoints.Map(app);
TestingHosting.Platform.Billing.TuitionLedgerEndpoints.Map(app);
TestingHosting.Platform.Billing.ClassPriceEndpoints.Map(app);

ProgramDirectoryEndpoints.Map(app);

StudentEndpoints.MapDirectory(app);

GroupEndpoints.Map(app);

RepresentativeEndpoints.Map(app);

ScheduleEndpoints.Map(app);

CurriculumEndpoints.Map(app);

MaterialEndpoints.MapAttachments(app);

IndividualClassEndpoints.Map(app);

StudentEndpoints.MapLifecycle(app);

LessonEndpoints.Map(app);
StudentUpcomingLessonEndpoints.Map(app);
TestingHosting.Platform.VideoConferencing.LessonVideoPreviewEndpoints.Map(app);
TestingHosting.Platform.VideoConferencing.LessonVideoPreviewCabinet.Map(app);

SubscriptionEndpoints.Map(app);

MaterialEndpoints.MapFolders(app);

RecordingEndpoints.MapTeacherList(app);

AnnouncementEndpoints.Map(app);

RecordingEndpoints.MapRemaining(app);

MaterialEndpoints.MapFilesAndManagement(app);

HomeworkEndpoints.MapCatalogRead(app);

HomeworkEndpoints.MapNativeReadAndCreate(app);

PupilHistoryEndpoints.Map(app);

HomeworkEndpoints.MapTeacherAndNative(app);

ResultEndpoints.MapTeacherResults(app);

SessionEndpoints.MapTeacherLogout(app);

ResultEndpoints.MapStudentAttempt(app);
StudentProgressEndpoints.Map(app);

HomeworkEndpoints.MapStudentLegacy(app);

TestingHosting.Platform.Boards.BoardPrototypeEndpoints.Map(app);
TestingHosting.Platform.Boards.SignalRBoardPilot.Map(app);
TestingHosting.Platform.InteractiveLessons.InteractiveEndpoints.Map(app);
TestingHosting.Platform.Studio.StudioEndpoints.Map(app);
TestingHosting.Platform.Practice.PracticeEndpoints.Map(app);
TestingHosting.Platform.Studio.StudioPersonalEndpoints.Map(app);
app.Services.GetService<TestingHosting.Platform.Boards.HostedBoardPilot>()?.Map(app);

app.MapGet("/health/version", (HttpContext http) =>
{
    http.Response.Headers.CacheControl = "no-store";
    return releaseIdentity is null
        ? Results.Json(new { status = "unknown" }, statusCode: 503)
        : Results.Json(new { schema = 1, commit = releaseIdentity.Commit,
            sourceId = releaseIdentity.SourceId,
            status = releaseIdentity.Commit is null ? "source-only" : "commit-declared" });
});

app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new HealthCheckOptions { Predicate = registration => registration.Tags.Contains("ready") });
app.MapHealthChecks("/health/migrations", new HealthCheckOptions { Predicate = registration => registration.Tags.Contains("migrations") });

await app.RunAsync();

public partial class Program;
