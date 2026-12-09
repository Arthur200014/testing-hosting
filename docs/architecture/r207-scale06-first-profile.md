# R2-07 / SCALE-06 — first 40-participant multi-room profile (09.12.2026)

Status: first profile authored; acceptance pending exact-SHA run. No SCALE-05 overall PASS, no release readiness. Owner authorizes only this step while the 40-editor send cadence remediation is deferred; the original 30–50 ms threshold remains mandatory. See [SCALE-05 separated report](r207-scale05-separated-runners.md) and [tasks](../../.ai/tasks.md).

## Scope and evidence contract

- 40 independently authenticated synthetic participants; 10 four-participant rooms across two workspaces. Two browser control rooms (8 actual Chromium editors); eight protocol rooms (32 real SignalR clients with independent durable, preview reader and publisher lanes). Teachers are actual participants in two browser rooms; each other participant is a distinct student, no repeated identity counted.
- Exactly the existing private separated GitHub-hosted server and browser jobs; same restricted workflow path and ephemeral fixture, no real data, credentials in artifacts, public endpoint or paid resource. API and PostgreSQL are disposable; the browser peer uses only the existing private loopback relay. No changes to application runtime or production configuration.
- First bounded profile: minimum 180 seconds mixed active/idle rounds, rotate writers, protocol encrypted preview and durable scene operations, real held-stroke Chromium peer SVG changes, per-room convergence. Assert every participant writes, all observed protocol geometry and ordered durable records match the expected room, same-workspace and cross-workspace permit denial, 10 exits while remaining participants commit, reconnect and catch up, final exit and protocol socket cleanup. This is not the previous two-room 15-minute SCALE-05 scenario.
- Capture actual duration, unique participant count, room shape, counts, wire payload frames/bytes, timings and per-room results, browser and server resources, PG and available runtime timing. Cross-host commit-to-DOM percentile is not claimed by this first profile; available timings are client-clock request/observation proxies. Server GC and queue metrics are recorded when exposed, not fabricated. Full capacity, long-term stability, further steps and 100+ NOT_RUN until separately authorized.
- Run only once via the existing `.github/workflows/r207-scale05-preflight.yml` exact private OIDC path, selecting `scale06-40`. Browser artifact `r207-scale06-browser-40`, server artifact `r207-scale06-server-40`. Do not repeat the prior SCALE-05 workflows. On any failure preserve the result and isolate cause before another run. A first-profile PASS is not a SCALE-06 overall PASS.

## Historical acceptance retained

21-editor separated profile: PASS, exact `541abdc`, [48275731944](https://github.com/Arthur200014/testing-hosting/actions/runs/48275731944), ~910 s, send/first/durable p95 50/66/330 ms. 40-editor SCALE-05: separate reference FAIL on send cadence, exact `417286b`, [48259893792](https://github.com/Arthur200014/testing-hosting/actions/runs/48259893792), 909.955 s, send/first/durable p95 83/147/337 ms. The owner deferred correction, not the gate or release obligation. No threshold change or retroactive PASS.


## Exact execution

[Run 48303101480](https://github.com/Arthur200014/testing-hosting/actions/runs/48303101480), exact scenario SHA `7f1beb528d6c2a5fb0ba0638b3adb965978df21c`: configuration job 148300322271 SUCCESS; server job 148300368916 and browser job 148300368871 scheduled. Status at recording: queued; assertions, artifacts and profile conclusion pending. No SCALE-05 rerun and no 100+ profile selected. This documentation update is not a new test execution.
