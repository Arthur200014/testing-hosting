# R2-07 / SCALE-06 — first 40-participant multi-room profile (09.12.2026)

Status: **PASS_FIRST_PROFILE** for the completed 40-participant profile on exact SHA `7f1beb5`, run 48303101480. SCALE-06 overall remains IN_PROGRESS; 100+ NOT_RUN. No SCALE-05 overall PASS, no release readiness. Owner authorizes only this step while the 40-editor send cadence remediation is deferred; the original 30–50 ms threshold remains mandatory. See [SCALE-05 separated report](r207-scale05-separated-runners.md) and [tasks](../../.ai/tasks.md).

## Scope and evidence contract

- 40 independently authenticated synthetic participants; 10 four-participant rooms across two workspaces. Two browser control rooms (8 actual Chromium editors); eight protocol rooms (32 real SignalR clients with independent durable, preview reader and publisher lanes). Teachers are actual participants in two browser rooms; each other participant is a distinct student, no repeated identity counted.
- Exactly the existing private separated GitHub-hosted server and browser jobs; same restricted workflow path and ephemeral fixture, no real data, credentials in artifacts, public endpoint or paid resource. API and PostgreSQL are disposable; the browser peer uses only the existing private loopback relay. No changes to application runtime or production configuration.
- First bounded profile: minimum 180 seconds mixed active/idle rounds, rotate writers, protocol encrypted preview and durable scene operations, real held-stroke Chromium peer SVG changes, per-room convergence. Assert every participant writes, all observed protocol geometry and ordered durable records match the expected room, same-workspace and cross-workspace permit denial, 10 exits while remaining participants commit, reconnect and catch up, final exit and protocol socket cleanup. This is not the previous two-room 15-minute SCALE-05 scenario.
- Capture actual duration, unique participant count, room shape, counts, wire payload frames/bytes, timings and per-room results, browser and server resources, PG and available runtime timing. Cross-host commit-to-DOM percentile is not claimed by this first profile; available timings are client-clock request/observation proxies. Server GC and queue metrics are recorded when exposed, not fabricated. Full capacity, long-term stability, further steps and 100+ NOT_RUN until separately authorized.
- Run only once via the existing `.github/workflows/r207-scale05-preflight.yml` exact private OIDC path, selecting `scale06-40`. Browser artifact `r207-scale06-browser-40`, server artifact `r207-scale06-server-40`. Do not repeat the prior SCALE-05 workflows. On any failure preserve the result and isolate cause before another run. A first-profile PASS is not a SCALE-06 overall PASS.

## Historical acceptance retained

21-editor separated profile: PASS, exact `541abdc`, [48275731944](https://github.com/Arthur200014/testing-hosting/actions/runs/48275731944), ~910 s, send/first/durable p95 50/66/330 ms. 40-editor SCALE-05: separate reference FAIL on send cadence, exact `417286b`, [48259893792](https://github.com/Arthur200014/testing-hosting/actions/runs/48259893792), 909.955 s, send/first/durable p95 83/147/337 ms. The owner deferred correction, not the gate or release obligation. No threshold change or retroactive PASS.


## Exact execution

[Run 48303101480](https://github.com/Arthur200014/testing-hosting/actions/runs/48303101480), exact scenario SHA `7f1beb528d6c2a5fb0ba0638b3adb965978df21c`: configuration job 148300322271, server job 148300368916 and browser job 148300368871 completed SUCCESS. Browser result: PASS_FIRST_PROFILE; failure=null. Server log confirms isolated API/disposable PostgreSQL readiness and private fixture teardown request. No SCALE-05 rerun and no 100+ profile selected. This documentation update is not a new test execution.


## Completed first-profile evidence — PASS_FIRST_PROFILE (09.12.2026)

| Metric | Observed result |
| --- | ---: |
| Authenticated unique participants / peak | 40 / 40 |
| Rooms / workspaces | 10 / 2 |
| Chromium editors / SignalR protocol participants | 8 / 32 |
| Steady mixed workload | 189.989 s (~190 s) |
| Rounds / active room-rounds / idle-room checks | 19 / 114 / 76 |
| Committed durable changes | 124 |
| Leave / rejoin with exact catch-up | 10 / 10 |
| Same- and cross-workspace permit denials | 20 |
| Protocol preview observations | 732 |
| Durable observations | 336 |
| Browser peer updates | 1,874 |

All six recorded phases PASS: unique authenticated identities and distinct rooms; same-workspace and cross-workspace permit isolation; join 32 real protocol clients and eight Chromium editors; simultaneous drawing with active/idle room rotation; leave, writes while absent, reconnect and exact durable catch-up; orderly exit and bounded socket cleanup. Two Chromium rooms and four protocol rooms are active per round; four protocol rooms are idle, with rotating writers.

| Client-clock timing proxy | Samples | p95 (ms) |
| --- | ---: | ---: |
| Join | 82 | 320.944 |
| Protocol preview | 732 | 38.673 |
| Protocol durable ACK | 84 | 94.942 |
| Replay | 696 | 65.977 |
| Browser-visible | 118 | 233 |
| Browser convergence | 44 | 484.425 |
| Rejoin | 10 | 861.866 |

These are observations for this bounded first profile, not a claim that the original SCALE-05 performance gates pass; in particular browser-visible p95 233 ms is reported without applying or relaxing a different scenario's gate. No cross-host commit-to-DOM percentile is claimed. No further resource, wire-volume or runtime metric values are asserted from artifact metadata alone.

Evidence: [browser job log](https://github.com/Arthur200014/testing-hosting/actions/runs/48303101480/job/148300368871), [server job log](https://github.com/Arthur200014/testing-hosting/actions/runs/48303101480/job/148300368916), [browser artifact 16283658689](https://github.com/Arthur200014/testing-hosting/actions/runs/48303101480/artifacts/16283658689), [server artifact 16284579664](https://github.com/Arthur200014/testing-hosting/actions/runs/48303101480/artifacts/16284579664). Both artifacts are present and unexpired at verification. Result and phase assertions were verified against existing browser logs; server readiness and teardown request against server logs. Archives are linked for further analysis, not independently unpacked here. The branch head before this update was `dbb91d14fc7873359c157679db15470441b98b97`, one documentation-only commit beyond the exact tested SHA `7f1beb528d6c2a5fb0ba0638b3adb965978df21c`. Runtime evidence remains attributed to the tested SHA.

**Acceptance boundary:** first profile only PASS_FIRST_PROFILE; SCALE-06 overall IN_PROGRESS, 100/500/1000/5000/10000 NOT_RUN, SCALE-07/08 open. This new 10-room scenario is not a repeat of SCALE-05 or proof of production capacity. SCALE-05 21-editor PASS remains separate; its 40-editor reference FAIL (83 ms p95 send vs the unchanged 30–50 ms target) remains OPEN/DEFERRED_REMEDIATION and mandatory before full acceptance/release. No overall PASS for either stage and no release readiness claim. Do not start a new load run or 100+ without separate owner authorization. Documentation only; no runtime/config changes, main, Timeweb, working DB, old HTML/Firebase, public access or new paid resources.
