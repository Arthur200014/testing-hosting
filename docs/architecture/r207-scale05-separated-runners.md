# R2-07 / SCALE-05 — private separated GitHub-hosted runners

Status: network preflight authored; configuration gate executed; network and real 21/40 load NOT_RUN until isolated approved network is available. The shared-runner performance FAIL remains unchanged. This is a test-only design, not production infrastructure or a release waiver.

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
   - subject: `repo:Arthur200014/testing-hosting:ref:refs/heads/tas/release-02-r2-07-board-navigation`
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
