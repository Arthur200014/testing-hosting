# SA-14 source-bounded capacity audit and local worker observation

This is a low-load synthetic measurement and an engineering connection-budget inventory. It is not production capacity or a successful 1,000/5,000/10,000-client test.

## Connection census from exact current source

| Process / pool | Constructive configured upper bound | Evidence / conditions |
|---|---:|---|
| Ordinary production API EF / native board / interactive journal using the exact same raw connection string | `P` (actual configured Npgsql max; unknown for Timeweb) | `Program.cs` UseNpgsql(raw); `SignalRBoardStorage.cs`, `InteractiveJournal.cs` use same raw string; `Split40PoolConstructionTests` pinned Npgsql/EF10 proof same pool object. Differing connection strings or explicitly created data sources are **not** equivalent. |
| Workspace maintenance admission | +1 per real API or migration process | `WorkspaceMaintenanceAdmission.AcquireAsync`: `Pooling=false`, shared lifetime lease; TestServer normally skips. |
| AI gateway SA11+SA12 | +2 per running coordinator | `AiGatewayModule`: separate NpgsqlDataSource, min0/max2; one child executing per coordinator, same workspace claim fence across instances; actual child has no DB credential or pool. |
| Existing LiveKit call session ledger | +8 per enabled video lane | `VideoPreviewOptions.TryRead`: separate configured data source min0/max8. May connect to different logical database or cluster. Egress absent; recording consent foundation adds no provider or pool. |
| Optional SA09 material copy child | +2 per supervised enabled child | `MaterialWorker`: max2; `Sa09MaterialWorkerSupervisor` conditionally starts one child, not part of primary byte upload by default. Configuration on main not observed. |
| Optional old Node journal | +12 default per actual Node process | `board-prototype/postgres.mjs`, constructor max12 with fixture overrides; only count when actually alive. Do not infer this from repository presence. |
| SA13 reminder reads, exports/recording capability | shared app pool for provided scoped EF read paths | New reviewed reminder code computes bounded projections on existing DB scope, no separate hosted process here. Recheck actual candidate if future worker introduced. |

Thus an ordinary API with same-cluster enabled AI+video+maintenance and no other variants/processes has a constructive upper bound `P+11`; if the material child shares that cluster as well add 2. Add other replicas, overlap during deployment, importers, Node if running, administrator/backup/management clients and reserve **only as actually observed**. Separate clusters need separate budgets. Legacy startup migrator exits before API exec; startup overlap of old vs new container is not measured. No safe production numeric bound without actual `Database:ConnectionString.MaxPoolSize`/pooling mode, active process census, PostgreSQL max_connections and reserve, and hardware. Do not print connection strings, user names or secrets.

Possible bottlenecks to verify rather than speculate: per-process connection multiplication, DB query/lock latency, mixed API+worker CPU/memory, durable queue age, board/realtime fanout ACK vs visible render, and independent media network/TURN conditions. The one available worker microprofile did not demonstrate DB lock contention or queue failure. No Redis/Valkey, new replica, upgrade, new region or tariff recommended solely from this evidence.

## Measured local worker-only snapshot

Exact SA13 source before later owner-control changes (AI queue/worker files identical to tested SA12 product patch), .NET10, actual PostgreSQL16 on disposable loopback database, actual child stdin/stdout modes executing the current pure numeric and template implementation. Minimal supporting synthetic domain fixture schema + exact AI/rubric/generation migrations; no full API, student records, provider or external network. Two workspaces, one teacher each, 4 numeric + 2 Studio jobs; one coordinator sequential dispatch; separate worker pool max2. Each measured run covers lease claim through durable receipt + completion, includes actual child process startup.

| Observation | Result |
|---|---:|
| Total 6 jobs | 736.96 ms |
| Queue run wall | median 91.03 ms; max 161.78 ms (p95/p99 equal max at n=6) |
| Numeric child | 4 samples, 76.29–95.34 ms |
| Studio child | 2 samples, 136.00–141.06 ms |
| PostgreSQL | 35 samples every ~20 ms, max2 client connections including one monitor, max active2, sampled lock waits0 |
| Durability | all 6 confirmed receipts, 0 external tokens/cost, 0 errors, 0 official grade writes |

This very small sample does not predict sustained load or production latency; do not extrapolate. Exact profile log `SA14_LOCAL_WORKER_PROFILE` retained in work evidence. Visible logical CPUs=9, not reserved/exclusive capacity.

## Actual mixed API/worker control-plane profile

The new repository test `TeacherSessionTests.Sa14BoundedMixedApiQueueAndMediaControlProfile` uses existing integration DB safety guard and existing native seed/queue helpers. Eight in-process HTTP clients, two distinct authorized teacher identities and workspaces, 6 pupils/classes/lessons/12 material references per workspace. Each phase 5 iterations × 4 bounded reads × 8 clients=160 requests; 40 per route. Warmup outside measurements. Baseline API-only vs same fixture and concurrent sequential production queue-handler work of 6 jobs (4 numeric, 2 Studio). Uses actual PostgreSQL, actual API authorization/store/read routes, pure deterministic fixture worker (no subprocess startup in HTTP test). Teacher media-control capability returns unavailable without provider I/O, not RTP. Scope checks on each response and final 6 durable receipts, no official grade updates.

Definitions: wall from release of clients to all reads/jobs complete (exclude monitor connect/stop); HTTP timing from request through response body, no WAN or TLS, verification after timer. CPU=Process.TotalProcessorTime delta for TestServer/xUnit/EF/monitor during workload; RSS=maximum Process.WorkingSet64 at ~30ms sampler; PG=sampled pg_stat_activity client backends incl one unpooled monitor and idle pools, active and counts awaiting locks. Sampled max is not hard limit; p99 at n40 nearly max; n6 worker p95/max not robust. No production host metrics. CI prints `SA14_MIXED_PROFILE` and writes measured Markdown; exact CI result pending at authoring.

Run only on ordinary free runner with the existing isolated Compose test Postgres profile; workflow `sa14-bounded-profile.yml` builds tests then targets this test and pinned pool proof. No public site traffic, production data, new Timeweb stand or additional service. Optional earlier sequential dashboard/calendar/library profile tests remain separately runnable, but not repeated blindly.

Actual WebRTC FPS/bitrate/jitter/loss/TURN behavior, SignalR client first-visible timing, hardware/DB resource census on main, end-to-end recording/egress, live provider capacity and mixed production network scenarios are unmeasured by this profile. Historical prior 40/100/500 evidence is from different source/topology; 1,000 mixed historical FAIL, 5,000/10,000 not-run; do not relabel. A single existing 40-synthetic-client profile may be considered only after exact current 8-client/worker result, healthy disposable resource census, and a bounded reproducible profile with no production traffic. No further load escalation or tuning is warranted before those prerequisites.

## Exact mixed-profile CI result, 24 December 2026

[Run 51480384168](https://github.com/Arthur200014/testing-hosting/actions/runs/51480384168), job 159091232799, candidate `3ce4d12dd673788547b3f5bd08a33a95e38922ec`: both targeted tests passed. Raw measurement: [http-mixed.json](sa14-evidence/http-mixed.json). The same bounded 8-client, two-identity fixture completed 160 reads per phase, zero errors; API-only wall 474.61 ms, concurrently scheduled mixed reads + 6 jobs 504.44 ms (+6.3%). Exact interval overlap was not measured. p95 calendar 43.41→53.10 ms, dashboard 58.19→34.68, library 54.73→32.02, recording capability 50.56→56.17. Six durable fixture-worker receipts, median run 38.44 ms, max 240.83 ms, no official grade or cost. Sampled PG max connections 9→10 including monitor/idle; active 7→5, sampled lock waits 0. Sampled TestServer RSS 299.6→303.9 MB. This is not a WAN, media RTP, real production child startup, sustained concurrency or production sizing result.

## Measured browser bottleneck and fix

[Studio A/B report](sa14-studio-ab.md), [baseline raw](sa14-evidence/browser-before.json), [optimized raw](sa14-evidence/browser-after.json). At the same synthetic catalogue size (100 lessons), reduce visible rows to 12 with search and pagination. All 144 navigations per version completed without overflow or writes; Studio p95 195.6→79.1 ms, >50 ms frame gaps 23→0. This supports the narrow UI change, not platform-wide or production capacity claims. No current evidence justifies new infrastructure, changing tariffs or 1,000-client stress.
