# SA-05 reproducible PostgreSQL profile

Run on the disposable PostgreSQL 17 integration service only. The existing
calendar fixture has 480 own / 8 foreign lessons; compare full, seven-day
and one-day payloads and p95 on 20 samples. The material fixture has 250 own
active / 1 deleted / 8 foreign rows plus 19 own / 3 foreign templates. Verify
every cursor page against the full authorized sources.

`SA05_EXPLAIN` logs representative parameterized SELECT projections for
owner calendar, participants, material and native-task queries (not full
restricted EF plans). Nodes, actual rows/loops, buffers and timing are
reported without connection strings, filters or bind values. `SA05_POOL`
uses a separate two-slot pool, deliberately holds two connections for 100 ms,
observes a third pending acquisition, samples pg_stat_activity/pg_locks for
that application only, and releases a slot. The observed queue time is a
controlled diagnostic, not real production pool saturation. No DDL or index
changes; no real user data, no hosted traffic.

Acceptance: identical authorized rows, exact mixed cursor ordering and
counts, no schema change. Report measured regression rather than imposing
unreliable absolute timing thresholds on shared CI runners. A future index
proposal requires representative staging data, real EF query plans and
before/after evidence; do not infer necessity from a tiny synthetic fixture.
Before real launch, collect actual workload pool/locks and read latency on
approved staging; CI does not certify Timeweb performance.

## Identified calendar bottleneck
The initial repeated synthetic profile (run 47609481181) reproduced the
warm p95 regression. The representative correlated participant EXISTS
plan used 480 nested-loop lookups and 4,322 shared-hit blocks. The owner
bounded query now uses the already selected lesson IDs as a PostgreSQL
array predicate, preserving the workspace/membership scope. Empty ranges
short-circuit. Both representative plans are logged on the same fixture;
compare the new exact CI before declaring the regression resolved.

Accepted #241 exact 574b9cf (run 47609781400): full/week/day p95 19.5349/5.2446/5.1383 ms, bytes 427571/6238/892; same-fixture representative participants plan 12.67→0.103 ms, 4327→27 buffers. No production index proposed. Final dashboard profile added as `SA05_DASHBOARD` (sequential sum of two HTTP calls, not browser page latency).


## Dashboard acceptance (#242)

- #242 exact `627082ef4dd5a8ca7871c88d491027385867973c`, merged `23962fda9d1022c0fb416d4c3750a734bb3821cf`: all 15 PR workflows SUCCESS; [dashboard summary 47613815921](https://github.com/Arthur200014/testing-hosting/actions/runs/47613815921), [profile 145969273128](https://github.com/Arthur200014/testing-hosting/actions/runs/47613815921/job/145969273128) 12 tests PASS; 24 active pupils/250 invoices, 23093+69311 → 2175+337 bytes, first sequential sum 94.4179→28.295ms, p95 9.277→7.5242ms (20 alternating samples). [Real Chromium navigation/motion 47613815954](https://github.com/Arthur200014/testing-hosting/actions/runs/47613815954) both jobs SUCCESS. Old/new API, scope/revoke and data parity accepted. SA-05 code/targeted synthetic acceptance DONE; actual hosted performance/staging EF EXPLAIN, pool/locks and independent deployment verification remain NOT_RUN/UNVERIFIED launch gates. No index/Redis/schema changes.
