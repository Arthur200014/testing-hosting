# TAS SA-09 background worker process

This standalone .NET process does not start the API, migrate PostgreSQL, or listen on a network port. No command starts processing by default. This slice deliberately admits only the synthetic process acceptance fixture; it does not register a product or storage handler.

The `--isolated-fixture` entrypoint uses `Sa09WorkerFixture__ConnectionString` (explicit IPv4 loopback, high port, only the five usual connection fields, dedicated `tas_sa09_worker_fixture` database and user), `Sa09WorkerFixture__WorkspaceId` (one fixture workspace), and optionally `Sa09WorkerFixture__LeaseMilliseconds` (600–15000; default 1800). Run the repository's `SA-09 standalone worker lifecycle` workflow or its local acceptance script with a fresh disposable database. Do not copy these settings into any app deployment.

The runner leases at most one known-kind job per process, renews while executing, and uses the existing database fence for terminal writes. Normal process cancellation stops claiming and leaves any unfinished lease to expire. A crash can also leave a lease behind; a successor may reclaim the same job. A successful general handler must own its own idempotency, since the job queue alone does not make domain effects exactly-once. Bounded polling and fixed process/outcome events expose lifecycle without payload, connection details, workspace, or job identifiers.

This change does not enable an API producer, schedule work, apply a schema, register a real provider, or move any material. A separate explicit composition for a reviewed product handler, operating grants, and staging/rollout verification is required before activation.
