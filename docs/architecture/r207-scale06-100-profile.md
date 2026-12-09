# R2-07 / SCALE-06 — 100-participant multi-room profile (09.12.2026)

Status: planned/NOT_RUN at authoring; only the 100 step is authorized following the owner's instruction to continue. Overall SCALE-06 IN_PROGRESS; 500+ NOT_RUN. The original 40-participant run [48303101480](https://github.com/Arthur200014/testing-hosting/actions/runs/48303101480) remains PASS_FIRST_PROFILE on `7f1beb5`, 189.989 s, 40 participants / 10 rooms / 124 commits / 10 of 10 recoveries. See [first profile](r207-scale06-first-profile.md). SCALE-05 21-editor PASS and separate 40-editor reference FAIL (83 ms against unchanged 30–50 ms) remain independent; remediation deferred, mandatory before release.

## Bounded second profile

- 100 distinct authenticated synthetic participants; 25 rooms of four, distributed 12/13 across the existing two disposable workspaces. Eight genuine Chromium editors in two control rooms; 92 genuine protocol participants in 23 rooms. No simulated transport or repeated identities.
- Reuse the exact existing private API/PostgreSQL and Chromium GitHub-hosted runner fixture, original OIDC identities and restricted peer access, existing test rate-limit settings, no public endpoints or production state. The workflow selects only scale06-100. Do not run SCALE-05 or the completed 40 first profile again.
- Same functional checks and minimum 180 s/8 mixed rounds, original 240 s workload bound. Two browser rooms active; 11 or 12 protocol rooms active each round, others idle. Every participant writes; same-workspace and cross-workspace permit denial, exact durable convergence, peer preview correctness, 25 exits and 25 reconnects after an intervening commit, final cleanup. Preserve failed assertion evidence rather than relaxing it.
- Capture actual durations, room counts, observed timings, wire/resource samples, available runtime and PostgreSQL measurements. Client-clock proxies are not cross-host commit-to-DOM latency; this is not a full Chromium capacity or release test. No production capacity claim.

## Execution evidence

Pending exact-SHA workflow run. Record link, job status, results and artifacts when available; do not infer PASS from workflow configuration or scheduling. Stop at 100; no 500/1000/5000/10000 or SCALE-07/08 without further authorization.
