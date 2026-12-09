# R2-07 / SCALE-05 — private separated GitHub-hosted runners

Status: private network and four-editor smoke PASS; full 40-editor comparison complete (performance FAIL on original send gate); 21-editor attempt BLOCKED by measurement boundary, targeted retry only. The shared-runner performance FAIL remains unchanged. This is a test-only design, not production infrastructure or a release waiver.

## Owner setup (no purchase)

Use only a dedicated test-only tailnet that contains no production, personal, other-project or subnet-router nodes. Tailscale's Personal plan is for non-commercial use; eligible new accounts with a work/custom domain may use the 14-day free trial for internal business testing (https://tailscale.com/free-trial-offer-terms). Verify eligibility and avoid paid plan enrollment. Do not reuse a broad existing tailnet or pay without approval. If there is no eligible no-cost isolated tailnet, record BLOCKED and select another approved private network before proceeding.

1. In the new isolated tailnet, open Access controls and set a deny-by-default policy. This example is for the NEW empty test tailnet only; do not overwrite a pre-existing network's policy:
```json
{
  "tagOwners": {
    "tag:tas-scale05-server": ["autogroup:admin"],
    "tag:tas-scale05-browser": ["autogroup:admin"]
  },
  "grants": [
    {
      "src": ["tag:tas-scale05-browser"],
      "dst": ["tag:tas-scale05-server"],
      "ip": ["tcp:18705"]
    }
  ]
}
```
No wildcard allow rule, subnet route, SSH, Funnel or exit node. Check the effective policy, including any inherited rules. At this stage no API or PostgreSQL port is granted.
2. In https://login.tailscale.com/admin/settings/keys create **two federated workload identities** (not reusable auth keys, not OAuth secrets), one for each corresponding tag, scope limited to auth_keys write. Issuer GitHub Actions / https://token.actions.githubusercontent.com. Match the exact subject for the trusted feature branch, not pull_request or a repository-wide wildcard:
   - subject: `repo:Arthur200014@103813672/testing-hosting@1307680370:ref:refs/heads/tas/release-02-r2-07-board-navigation`
   - custom claim workflow_ref: `Arthur200014/testing-hosting/.github/workflows/r207-scale05-preflight.yml@refs/heads/tas/release-02-r2-07-board-navigation`
   - event_name: `push` (preflight can be triggered by a reviewed push; no PR/fork execution).
   - If the exact claim case/format differs, verify against GitHub's documented OIDC claims; never broaden to wildcard to fix authentication.
   - Generate separate client ID and audience for each identity. These OIDC identifiers are not reusable secrets; do not create or share access tokens.
3. In https://github.com/Arthur200014/testing-hosting/settings/variables/actions create repository Actions variables:
   - TAS_SCALE05_SERVER_CLIENT_ID
   - TAS_SCALE05_SERVER_AUDIENCE
   - TAS_SCALE05_BROWSER_CLIENT_ID
   - TAS_SCALE05_BROWSER_AUDIENCE
   - TAS_SCALE05_ENABLED = true (set last).
4. Report only readiness to the developer. Do not send access tokens or account passwords. Trigger a reviewed push changing only the preflight workflow on the feature branch. The current workflow is intentionally off until opt-in. The initial workflow dispatch action is not relied on because the file is not on main.

References: https://tailscale.com/docs/integrations/github/github-action ; https://tailscale.com/docs/features/workload-identity-federation ; https://tailscale.com/docs/reference/syntax/grants ; https://docs.github.com/en/actions/concepts/runners/private-networking .

## Preflight

The two standard ubuntu-24.04 jobs run concurrently on independent GitHub-managed VMs (no physical-host placement guarantee). Each uses a pinned Tailscale action and ephemeral device; exact branch gate and role tag; no checkout, no repository write, no persistent runner. Server listens only on its tailnet IPv4, port 18705, and checks the exact browser peer hostname/tag/source IP and workflow-attempt identifier. Browser checks server identity and measures 20 bounded HTTP probes. RTT includes HTTP processing/peer verification (not pure network latency); clock offset interval is a preliminary bound, not an acceptance measurement. Both jobs must finish and clean up before load integration. Configuration success with skipped network jobs is BLOCKED, never a network or performance PASS.

## Implementation boundary after preflight

- API and disposable PostgreSQL live on server runner; browser and Node harness/Vite on browser runner. Keep existing 21 / 40 independent synthetic identities and browser workload, 15 minutes each, exact same release SHA. Use private-only fixed port forwarding for HTTP/WS and, only if needed for existing compatibility fixture, disposable PostgreSQL; retain loopback browser addresses/Origin and existing guards. No Docker API/SSH/general shell exposed. Prefer seed/fence setup on the server side and return only synthetic fixture identity/credentials across the authenticated private connection, not public workflow outputs or artifacts.
- Keep existing load scenario unmodified until the separate network is verified. Refactor test-only startup/teardown into reusable server fixture and browser invocation; ensure existing single-runner workflow is not triggered as an identical shared-host experiment by the adaptation. Preserve production auth, database migrations, test-only seed, rate limits and guards. Do not touch main, Timeweb, live data, legacy HTML/Firebase, or the user's other projects.
- Separate server and browser resource metrics, record actual hardware/limits and VM identities without disclosing IPs/credentials. On server collect Docker CPU/RAM, PG metrics and PSI; on browser collect process RSS/CPU, scheduler/RAF/PSI, Node event-loop and headroom. Collect both timestamped evidence sets; no remote Docker socket. Use bounded run lifecycle with failure/timeout/cancel teardown and synthetic secrets destroyed.
- Both browser-to-browser measurements stay on one client clock. Durable commit timestamps originate on server. For cross-host metrics use repeated timestamp exchange with monotonic RTT and conservative offset interval, detect clock jumps/drift, and record uncertainty at the time of measurement. Correct cross-host time comparisons and steady-phase filtering; do not clamp negative timing or pass an uncertain threshold. Only count performance PASS when conservative upper bound satisfies the original budget. If clock quality is insufficient, BLOCKED rather than invented latency. Do not subtract network RTT from end-to-end gates.
- First verify two authenticated browsers and end-to-end metrics on the split topology. Then run the original 21 / 40 real Chromium sustained profiles, once per profile. No repeat of the old shared-runner baseline. Preserve thresholds: send p95 30–50ms, first visible peer ink <=150ms, durable delivery <=500ms, submit ACK <=2000ms; all revisions delivered, no truncation, recovery and convergence. Browser generator saturation is a measured limitation; if necessary, separately design a multi-generator profile with clock bounds.
- Preserve SCALE-05 BLOCKED until real evidence. Network preflight alone does not close it. Follow the established SCALE-06/07/08 sequence.

## Executed network preflight and next operation (09.12.2026)

Owner configured the isolated tailnet, both restricted OIDC credentials and all five GitHub variables. Initial [48250972365](https://github.com/Arthur200014/testing-hosting/actions/runs/48250972365) failed at OIDC subject verification, not at network connectivity. [48252186163](https://github.com/Arthur200014/testing-hosting/actions/runs/48252186163) verified the immutable subject (with repository and owner IDs), exact workflow_ref and push event; owner corrected both credentials without widening claims or scopes. [48253461857](https://github.com/Arthur200014/testing-hosting/actions/runs/48253461857) PASS_NETWORK_ONLY, browser job 148129328872 and server job 148129328880 SUCCESS, 20/20 HTTP probes, median RTT 43.359 ms, max 63.413 ms; narrowest clock interval [-9.195, 33.258] ms before guard. Both post-job logout steps executed. Application load NOT_RUN. The owner selected the current no-cost plan; no billing change or purchase performed.

The same exact workflow path now selects the **smoke** profile only (4 actual editors, 3-minute mixed workload, not capacity acceptance), so existing OIDC conditions need no change. Server job reuses the established disposable Compose/bootstrap and switches only its test fixture writer before forwarding the isolated API. Browser job uses a loopback relay; only the exact corresponding tagged peer can reach the fixed API through private port 18705. No database or signing credentials leave the server; only synthetic teacher fixture credentials traverse that private link, never an artifact or workflow output. No public listener, no remote Docker API. Fixed control endpoints supply clock probes and server-only metrics. Cross-host durable delivery uses conservative bounds (global observed offset envelope plus 10 ms guard); ambiguous commit phase boundaries or stale/unstable clock evidence BLOCKED, never adjusted to force PASS. Browser CPU/RSS and server container/PG/pressure are recorded separately. The original shared-host workflow is skipped only for explicitly marked [scale05-split] test-infrastructure commits; historical baseline remains unchanged. Full profiles 21/40 are authored with original 900-second workload and unchanged performance gates, but not scheduled until smoke is accepted. No Timeweb, main, working data or old HTML/Firebase changes.

## Executed split profiles and revision-window correction (09.12.2026)

- [48256841444](https://github.com/Arthur200014/testing-hosting/actions/runs/48256841444), exact `8262c9308dbc0ba51bfc818589482a7d5c957c8e`: four-editor functional smoke PASS (189.985 s, not performance acceptance), send/first visible/durable upper-bound/submit ACK p95 = 41/217/276/15.795 ms. All startup, isolation and cold reload/recovery phases completed.
- [48259893792](https://github.com/Arthur200014/testing-hosting/actions/runs/48259893792), exact `417286ba06af9ad5eb75d89f325f90e5b7e3f837`: both server jobs SUCCESS; 40 browser job 148150897497 completed 909.955 s mixed workload, 40 independent identities in two rooms, all delivery, isolation and cold recovery assertions passed before the final send cadence assertion. Performance FAIL: p95 send 83 ms (target 30–50), first peer SVG 147 ms (≤150), conservative durable delivery upper bound 337 ms (≤500), server ACK 25.347 ms (≤2000), peer visible update gap 98 ms, send→receipt 82 ms, receipt→DOM 39 ms, pointer→send 58 ms. Peak summed browser RSS 13,211,684,864 bytes (not unique memory). Shared-runner historical baseline send/first/durable/ACK 404/318/404/127.138 ms. Different hosts/topology, clock methodology and network mean this is a comparative observation, not a pure causal attribution or production benchmark. Keep the 40 result as the new separated reference, not PASS; no repeated run for unchanged runtime.
- 21 browser job 148150897445 reached 21 editors, startup parallel draw/edit/delete/undo, files/checkpoints and workspace isolation passed. BLOCKED after 10.119 s of steady phase with `Commit overlaps uncertain cross-host measurement boundary`. Partial values are not a 15-minute baseline. Both server jobs completed private teardown. No need to retest networking or 40.
- Measurement-only correction: drain setup metrics after convergence and require each editor to report the same positive last applied server revision. Per-room workload membership now uses revision > this watermark; delayed pre-phase ACKs cannot contaminate the sample, and all later committed revisions must be contiguous and reach every editor. Clock probes, freshness, conservative offset envelope/guard, sample and timing gates remain unchanged. Reject missing/divergent watermarks, incomplete or unacknowledged revisions; targeted unit tests exercise these cases. No runtime, preview cadence, server authorization, fixture topology, or acceptance threshold changes. Retry ONLY 21 (900 s); do not repeat shared or completed 40. Keep SCALE-05 open until evidence recorded; 40 performance FAIL remains a release gate, not permission to promote. SCALE-06/07/08 remain pending.
