# R2-07 SCALE-01 — diagnostic acceptance

Date: 08.12.2026. Runtime under test: `6c185c9ed7ab99d575a8078561c51f10667c231d` (PR #291). **SCALE-01 diagnostic PASS; R2-07 performance FAIL; SCALE-02 NOT STARTED.** This report closes observation/diagnostic acceptance, not performance or production readiness.

## Source and reproducibility

- [Load workflow 48136551252](https://github.com/Arthur200014/testing-hosting/actions/runs/48136551252), jobs 147726501936 (21) / 147726502434 (40). Both completed FAIL on unchanged send p95 assertion after diagnostic assertions and 15-minute mixed workloads.
- Original ZIP artifacts: [21](https://github.com/Arthur200014/testing-hosting/actions/runs/48136551252/artifacts/16204840901) SHA-256 `50dad3aae364d87347fdff1eb29ef98f20e863311dae0940618e0d5d2c3e57eb`; [40](https://github.com/Arthur200014/testing-hosting/actions/runs/48136551252/artifacts/16204471956) SHA-256 `380522b79cd4ab96b60914dd34bf1ff94e408f7a7500ca13e27e39fc5a4ee0f6`. Each contains `signalr-{21|40}-result.json` and `signalr-host.json`. GitHub artifact retention applies; preserve original IDs and extracted evidence here.
- Exact-runtime [RT-01 48136551642](https://github.com/Arthur200014/testing-hosting/actions/runs/48136551642), [RT-03 Chromium 48136567159](https://github.com/Arthur200014/testing-hosting/actions/runs/48136567159), [isolated board 48136567190](https://github.com/Arthur200014/testing-hosting/actions/runs/48136567190), [restricted hosted E2E 48136567345](https://github.com/Arthur200014/testing-hosting/actions/runs/48136567345), [task CI 48136551276](https://github.com/Arthur200014/testing-hosting/actions/runs/48136551276) all completed SUCCESS.

## Measurement validity

| Metric | 21 | 40 |
|---|---:|---:|
| Actual editors / rooms | 21 / 1 | 40 / 2 |
| Steady duration ms | 909969 | 901590 |
| Room-rounds | 31 | 60 |
| First visible peer samples | 620 | 1140 |
| Send interval samples | 710 | 1443 |
| Matched publish ACK | 745 | 1528 |
| Exact sequence receipt→DOM samples | 13912 | 25552 |
| Diagnostic trace overflow / negative clock / missing exact DOM | 0 / 0 / 0 | 0 / 0 / 0 |
| Legacy unmatched DOM / receipt | 0 / 0 | 0 / 0 |
| PG resource samples | 184 | 182 |
| Npgsql pool snapshots / runtime snapshots | 31 / 31 | 60 / 60 |
| Minimum actual geometry updates per peer while held | 16 | 13 |
| Durable delivered / expected | 4767 / 4767 | 11380 / 11380 |
| Browser errors recorded / dropped durable metrics | 0 / 0 | 0 / 0 |

All 18 instrumented metric categories have nonzero samples in every room-round. Stage values below are independent distributions; never add p95 values to produce an end-to-end p95. Browser monotonic local durations and same-host wall timestamps used as documented in the artifact. Exact DOM trace identifies stroke and sequence, not physical paint. Run did not complete later cold-reload checks because the unchanged performance assertion failed; previous separate exact-runtime Chromium evidence covers its own scenarios only.

## Performance gates remain unchanged

| p95 | 21 | 40 | Gate |
|---|---:|---:|---|
| Actual send interval ms | 132 | 399 | 30–50 — FAIL both |
| First peer visible SVG ms | 204 | 262 | ≤150 — FAIL both |
| Durable delivery ms | 233 | 321 | ≤500 — PASS both |
| Server durable submit ACK ms | 51.08 | 55.47 | ≤2000 — PASS both |

## Stage decomposition

Durations in milliseconds unless marked as counts. Sample counts and p50/p95/p99 are read directly from the saved `diagnostics.metrics` and `preview.stages.metrics`.

| Stage | 21 n | 21 p50 / p95 / p99 | 40 n | 40 p50 / p95 / p99 |
|---|---:|---|---:|---|
| Scheduler lateness | 774 | 2.1 / 37.9 / 67.7 | 1663 | 1.7 / 51.6 / 90.8 |
| Last sampled point→encode | 737 | 4.7 / 51 / 75.9 | 1456 | 3.2 / 66.3 / 118 |
| Encode incl. encryption | 737 | 0.1 / 1.7 / 7.9 | 1456 | 0.1 / 3.1 / 13.1 |
| Lazy publisher connect | 31 | 17.3 / 76.5 / 179.6 | 62 | 50.5 / 140.3 / 188.2 |
| In-flight at dispatch (count) | 747 | 1 / 1 / 2 | 1528 | 1 / 2 / 2 |
| Publish authorization | 745 | 7.21 / 21.87 / 40.07 | 1528 | 7.77 / 24.61 / 35.55 |
| Publish store lock wait | 745 | 0.0002 / 0.0004 / 0.0008 | 1528 | 0.0001 / 0.0003 / 0.0004 |
| Publish store work | 745 | 0.0183 / 0.0333 / 0.3847 | 1528 | 0.0138 / 0.0296 / 0.1517 |
| Publish send→hub entry proxy | 745 | 3 / 16 / 47 | 1528 | 7 / 36 / 50 |
| Hub completion→ACK receipt proxy | 745 | 13 / 60 / 85 | 1528 | 21 / 81 / 118 |
| Receive authorization | 14412 | 20.69 / 38.20 / 60.16 | 27901 | 15.92 / 35.33 / 47.62 |
| Receive store lock wait | 14412 | 0.0001 / 0.0003 / 0.0744 | 27901 | 0.0001 / 0.0002 / 0.1082 |
| Receive store work | 14412 | 0.0188 / 0.0378 / 0.0721 | 27901 | 0.0193 / 0.0374 / 0.0815 |
| Receive deliberate wait + scheduling | 14412 | 33.76 / 90.87 / 365.01 | 27901 | 61.00 / 181.59 / 402.35 |
| Decode | 14394 | 0.2 / 1.9 / 6.8 | 27071 | 0.1 / 1.5 / 9.3 |
| RAF wait | 13912 | 15.3 / 50.8 / 73.8 | 25552 | 26.1 / 97 / 156.7 |
| DOM work proxy | 13912 | 0.1 / 0.2 / 2.7 | 25552 | 0.1 / 0.2 / 2.9 |
| Exact receipt→DOM | 13912 | 16 / 46 / 63 | 25552 | 25 / 82 / 123 |
| Wire send intervals | 710 | 72 / 132 / 401 | 1443 | 119 / 399 / 404 |
| Wire send→ACK | 745 | 28 / 82 / 151 | 1528 | 40 / 115 / 150 |
| Wire send→peer receipt | 14394 | 49 / 90 / 131 | 27081 | 61 / 134 / 174 |
| First peer SVG | 620 | 76 / 204 / 334 | 1140 | 135 / 262 / 411 |

### Resource and DB evidence

| Resource | 21 | 40 |
|---|---:|---:|
| Host cores / RAM GiB | 4 / 15.61 | 4 / 15.33 |
| Browser CPU steady p50 / p95 (% of one core) | 86 / 158 | 139 / 183 |
| Driver Node CPU steady p50 / p95 (% of one core) | 6 / 16 | 8 / 18 |
| API / PostgreSQL CPU individual peak (% of one core) | 97.94 / 83.73 | 92.07 / 118.72 |
| Browser RSS peak sum GiB (shared mappings included) | 6.77 | 12.59 |
| Host CPU PSI some delta / elapsed | 41.42% | 62.35% |
| Host memory PSI some delta / elapsed | 0.00% | 0.018% |
| Host IO PSI some delta / elapsed | 0.04% | 1.54% |
| Node event loop monitor p50 / p95 / p99 ms (20 ms resolution) | 20.22 / 25.20 / 44.27 | 20.30 / 34.41 / 85.26 |
| Npgsql operation count delta | 902812 | 1580844 |
| Npgsql sample interval s / operations per s | 900.138 / 1003 | 872.826 / 1811 |
| Npgsql operation histogram p95 / p99 upper bounds ms | 10 / 25 | 10 / 25 |
| Pool used max sampled / configured max | 8 / 100 | 23 / 100 |
| Pending / observed peak pending / timeouts / failed | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| PG sampled ungranted locks max | 0 | 0 |
| PG sampled active / waiting max | 10 / 6 | 8 / 3 |
| .NET thread pool pending max sampled | 22 | 19 |
| .NET GC count delta gen0/gen1/gen2 (probe interval) | 2870/1314/10 | 2784/1224/26 |
| Aggregate sent/received WS frames | 171771 / 170239 | 308107 / 305210 |
| Aggregate sent/received WS payload bytes | 14074244 / 49624261 | 25529809 / 94624808 |

Calculation: for each host-pressure series, subtract last/first Linux PSI `some total` microseconds and divide by elapsed sample milliseconds ×1000; this is time with at least one stalled task, NOT CPU utilization. CPU values from steady-phase resource samples, nearest-rank percentile. Container peaks are separate observations, not simultaneous CPU sums. Npgsql snapshots sorted by timestamp; subtract first from last cumulative histogram buckets, sum counts / elapsed seconds; quantile lies in its containing bucket (p95 in (5,10] ms; not exact 10 ms). Counts include all API process DB operations, not just preview. PostgreSQL statistics include all synthetic workloads; no personal data. No measured sustained pool queue; direct per-acquisition duration not collected. Sampled zero ungranted locks is not proof no brief waits occurred. GC counts do not measure GC pause duration. Node's 20 ms monitor resolution means its raw baseline is not 20 ms of extra scheduling delay.

## Findings and next design constraints

1. **Browser/runner:** actual scheduler lateness and RAF wait are substantial, whereas encode/decode and DOM work are small. CPU pressure is observed on shared four-core runners, particularly with 40 editors. This isolates a substantial measured scheduling component but does not prove a numerical counterfactual on dedicated resources. Keep separate-resource control in SCALE-05; no inference about Timeweb capacity.
2. **Server:** current room-store publish/exchange lock wait p95 <0.001 ms, work p95 <0.04 ms. Thus no evidence that global lock explains the present 132/399 ms send or 204/262 ms first-ink failures. Per-room architecture remains required for many independent rooms (global scans/admission cap), not a claim that its refactor alone fixes latency. Measured fresh authorization costs are meaningful and aggregate query volume is high. Preserve auth correctness; optimize only evidenced duplicate work and validate unchanged rights. Provider metrics do not indicate pool saturation or persistent PG lock contention. Do not expand pools or weaken checks.
3. **Transport:** publisher connection establishment is costly; bounded outstanding count p95 1/2 vs maximum 4 suggests window exhaustion is not dominant in this measured distribution. Wire→entry and completion→wire residuals include transport, parsing, dispatch and scheduling; they are not pure server queue times. Receive wait includes intentional long wait and wake scheduling. No proof of a pure network bottleneck from same-host timestamps. No percentile subtraction or summation for causal attribution.
4. **Cadence:** the 399/404 ms tail is close to the existing 400 ms stationary heartbeat; current report lacks per-event actual motion/idle tags for that tail. Hypothesis only, not a basis to discard samples. During SCALE-03, correlate motion interval, timer due, latest geometry, in-flight and heartbeat classification in a focused synthetic held-pen trace; retain current raw cadence acceptance and workload. Do not repeat this 15-minute baseline without changed hypothesis. SCALE-04 must preserve rendering and final durable behavior. SCALE-05 must compare resource placement and pass unchanged original gates.
5. **Status:** exact runtime diagnostic coverage meets SCALE-01 planned observability evidence (all timing categories sampled, valid matched traces, DB and resource data, regressions passed). No need to rerun load merely to re-obtain already complete diagnostic distributions. Remaining causal-control experiments are explicit next-stage requirements, not claimed done. Performance gates remain FAIL, room refactor and scale-up NOT RUN. No runtime or test criterion modification in this acceptance commit. No main/Timeweb/production DB/#288 changes.

