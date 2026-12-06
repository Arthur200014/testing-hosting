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
