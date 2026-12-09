# R2-07 / SCALE-06 — 100-participant multi-room profile (09.12.2026)

Status: **PASS_100_PROFILE** on exact scenario SHA `b3518552`, run 48327399607; only the 100 step is authorized following the owner's instruction to continue. Overall SCALE-06 IN_PROGRESS; 500+ NOT_RUN. The original 40-participant run [48303101480](https://github.com/Arthur200014/testing-hosting/actions/runs/48303101480) remains PASS_FIRST_PROFILE on `7f1beb5`, 189.989 s, 40 participants / 10 rooms / 124 commits / 10 of 10 recoveries. See [first profile](r207-scale06-first-profile.md). SCALE-05 21-editor PASS and separate 40-editor reference FAIL (83 ms against unchanged 30–50 ms) remain independent; remediation deferred, mandatory before release.

## Bounded second profile

- 100 distinct authenticated synthetic participants; 25 rooms of four, distributed 12/13 across the existing two disposable workspaces. Eight genuine Chromium editors in two control rooms; 92 genuine protocol participants in 23 rooms. No simulated transport or repeated identities.
- Reuse the exact existing private API/PostgreSQL and Chromium GitHub-hosted runner fixture, original OIDC identities and restricted peer access, existing test rate-limit settings, no public endpoints or production state. The workflow selects only scale06-100. Do not run SCALE-05 or the completed 40 first profile again.
- Same functional checks and minimum 180 s/8 mixed rounds, original 240 s workload bound. Two browser rooms active; 11 or 12 protocol rooms active each round, others idle. Every participant writes; same-workspace and cross-workspace permit denial, exact durable convergence, peer preview correctness, 25 exits and 25 reconnects after an intervening commit, final cleanup. Preserve failed assertion evidence rather than relaxing it.
- Capture actual durations, room counts, observed timings, wire/resource samples, available runtime and PostgreSQL measurements. Client-clock proxies are not cross-host commit-to-DOM latency; this is not a full Chromium capacity or release test. No production capacity claim.

## Execution evidence

Exact 100-participant run [48327399607](https://github.com/Arthur200014/testing-hosting/actions/runs/48327399607), scenario SHA `b3518552b3d60d0a0355172253621784952ade7a`: configuration job 148386171541, server 148386255721 and browser 148386255747 completed SUCCESS. Browser result PASS_100_PROFILE; failure=null. Only scale06-100 is selected by the dedicated load workflow. Other existing path-triggered CI runs were observed on this push (Isolated board prototype, Homework import integration, RT-01 SignalR isolated, TAS task CI); not separately requested or launched. No second load run, no 500+. Completed evidence verified against exact-run logs and artifact metadata below. Stop at 100; no 500/1000/5000/10000 or SCALE-07/08 without further authorization.


## Completed profile evidence — PASS_100_PROFILE

| Metric | Observed result |
| --- | ---: |
| Distinct authenticated participants / peak | 100 / 100 |
| Rooms / workspaces | 25 / 2 |
| Chromium editors / SignalR participants | 8 / 92 |
| Steady mixed workload | 189.991 s (~190 s) |
| Rounds / active room-rounds / idle-room checks | 19 / 257 / 218 |
| Committed durable changes | 282 |
| Departures / reconnects with exact catch-up | 25 / 25 |
| Same-/cross-workspace permit denials | 50 |
| Protocol preview observations | 2109 |
| Durable observations | 968 |
| Browser peer updates | 1288 |

All six recorded phases PASS: identity/room uniqueness; same- and cross-workspace permit isolation; join of 92 protocol clients and 8 Chromium editors; simultaneous drawing in active/idle rooms; leave, writes while absent, reconnect and exact durable catch-up; orderly participant exit and bounded socket cleanup. Two Chromium rooms and 11 or 12 protocol rooms were active per round. Every room's rotating-writer and convergence assertions were retained.

## Comparison with first SCALE-06 profile (40 → 100)

| Client-clock timing proxy | 40 samples | 40 p95 (ms) | 100 samples | 100 p95 (ms) | Ratio 100/40 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Join | 82 | 320.944 | 217 | 825.504 | 2.57× |
| Protocol preview | 732 | 38.673 | 2109 | 151.145 | 3.91× |
| Protocol durable ACK | 84 | 94.942 | 242 | 191.597 | 2.02× |
| Replay | 696 | 65.977 | 2001 | 175.547 | 2.66× |
| Browser-visible | 118 | 233 | 118 | 267 | 1.15× |
| Browser convergence | 44 | 484.425 | 44 | 631.771 | 1.30× |
| Rejoin | 10 | 861.866 | 25 | 1572.257 | 1.82× |

Baseline is [48303101480](https://github.com/Arthur200014/testing-hosting/actions/runs/48303101480) on `7f1beb5`, not the separate SCALE-05 40-editor run. Both bounded isolated runs use 8 Chromium editors, two browser rooms, 19 mixed rounds and about 190 s. Participants/rooms increase 2.5× (40/10 → 100/25), committed changes 124 → 282, successful recoveries 10/10 → 25/25. Protocol preview p95 increases ~3.91× and browser-visible p95 increases 14.6%; all functional assertions still pass. These are distinct hosted-runner observations, not a controlled causal diagnosis, an SLA, a cross-host commit-to-DOM percentile, a full Chromium scale test, or evidence of production capacity. Protocol preview and browser-visible are different measurement contracts, not interchangeable with SCALE-05 send interval / first peer ink gates. Do not waive or revise the existing thresholds.

## Recorded resource and transport observations

The 100-profile browser log includes protocol frames sent/received 13444/11443, bytes sent/received 1494799/4149896, sockets opened/closed 621/621, peak 281 and final live 0. Browser counters: frames sent/received 13382/13181, bytes 1274273/4232881, sockets opened/closed 64/34, peak/live 30. The final browser-context cleanup assertion passed, but the browser socket-event counters do not establish zero live sockets; do not infer a leak or claim complete browser socket accounting from these counters alone. Server timing maxima reported by the browser result: pending thread-pool work 106, managed bytes 111207720, generation counters 234/9/3. Node event-loop p95 21.299 ms. A maximum pending count is not evidence of sustained backlog or its cause. No resource/CPU/PG values beyond verified logs are inferred from archive metadata. Keep the existing detailed artifacts for later resource analysis.

Evidence: [browser job](https://github.com/Arthur200014/testing-hosting/actions/runs/48327399607/job/148386255747), [server job](https://github.com/Arthur200014/testing-hosting/actions/runs/48327399607/job/148386255721), [browser artifact 16295269179](https://github.com/Arthur200014/testing-hosting/actions/runs/48327399607/artifacts/16295269179), [server artifact 16295049543](https://github.com/Arthur200014/testing-hosting/actions/runs/48327399607/artifacts/16295049543). Both uploads confirmed in logs and artifact metadata, unexpired at verification. Server log confirms isolated API/disposable PostgreSQL readiness and private fixture teardown request. Browser phase assertions, result, timing proxies and counters verified against the logs. Binary archives linked, not independently unpacked here. Before this documentation change HEAD `71f29e91134f4ee23de7b506589ef072b2d6359b` was one documentation-only commit beyond exact tested SHA `b3518552b3d60d0a0355172253621784952ade7a`; keep test evidence on its actual SHA.

**Acceptance boundary:** SCALE-06 40 PASS_FIRST_PROFILE, 100 PASS_100_PROFILE; overall IN_PROGRESS, 500/1000/5000/10000 NOT_RUN, SCALE-07/08 open. SCALE-05 21-editor PASS and separate 40-editor reference FAIL at 83 ms against unchanged 30–50 ms target remain independent; deferred correction mandatory before full SCALE-05/release acceptance. No overall PASS or production capacity/release readiness conclusion. Stop at 100; no repeat or 500+ without separate owner authorization. Documentation only; no new tests, runtime/config changes, main, Timeweb, working DB, legacy HTML/Firebase, public access or new paid resources.
