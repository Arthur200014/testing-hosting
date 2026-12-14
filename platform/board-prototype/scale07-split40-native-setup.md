# Split40: one private native ordinary-setup job (candidate; no run attached)

Scope: one ordinary API, two workspaces/owners, 38 synthetic students and 10 groups/lessons.
Not an A/B or profile test. No production/Timeweb, purchase, board traffic, journal, ownership seeding,
container, TTL/permission change, secrets or external runtime address. Public NuGet.org used only
during restore for the isolated build. The prior SQL-only run 48831823990 measured a DIFFERENT
cluster; don't rerun that in isolation or reuse its observations here.

## Exactly one future job
1. Keep the workflow template here, outside .github/workflows; its presence does not register a job.
   Review the source plus the source files. In the future use a source already present on a feature
   branch, not main. Record that exact 40-hex source SHA and scan the then-current 71 workflow blobs
   and default-branch workflow_run/create filters. If competing triggers, duplicate run or a paid/nonstandard
   runner can't be excluded, don't schedule this route.
2. With separate authorization, prepare one NEW technical commit, whose sole tree difference from
   that reviewed SHA is addition of .github/workflows/split40-native-ordinary-setup.yml with bytes
   identical to scale07-split40-native-setup.workflow.yml. Point a previously absent branch named
   ci/split40-native-setup-<40-hex-reviewed-SHA> at that one commit. No PR, changes to other workflows,
   manual dispatch, retry, write credentials, broad CI or feature/main deployment. Changes to ordinary
   application source and new scripts MUST already exist at reviewed SHA, not be pushed in this commit.
   The job proves both the SHA suffix == technical parent and template blob == triggered workflow blob,
   then checks out the source detached; it refuses attempts after the first.
3. At baseline 115fd6e9c8a7f8195bada7ab386511e9558c80e6 there are 71 workflows. Of 29 push rules,
   21 are branch-filtered and exclude this namespace, and the remaining 8 have paths not matching
   this one workflow file. Three workflow_run rules select only "Homework import integration".
   Default-branch scan: 67 workflows, same three named downstream hooks and no create trigger. None may be disabled to obtain isolation. This is a scope audit of
   repository Actions, not a guarantee about external GitHub Apps; recheck live before a future push.

## What the real provisioner does
- Fresh 0700 RUNNER_TEMP root under non-root runner; acquire the official Linux x64 SDK 10.0.405 archive from Microsoft into that root and verify its pinned SHA512 before extracting. Use only its absolute dotnet, explicit build DOTNET_ROOT/X64, and both private shared runtimes 10.0.16. Report the expected/actual SDK before restore or PG; reject any system SDK or runtime fallback. Compile reviewed Platform.Api
  from approved packages. Verify five exact 10.0.0 runtime assets via manifest, NuGet package
  archive SHA512 versus its raw pin/sidecar, separate logical NuGet contentHash versus assets/restore metadata/manifest, and byte-identical DLL from signed archive/cache/publish; verify Platform.Api binary vs separate
  Release output. Print elapsed build time separately. Digests bind the build, not all runtime DI.
- initdb + single owned native postgres child; block on preexisting 15439/18081/18082, launch
  only 127.0.0.1:15439 and private Unix socket, verify both listener inodes against retained
  postmaster handle and read actual settings 100/3/0 + clean census. Private stdin creates only
  platform_tests role/DB with 66/67. No dependency on system PG service.
- Proposed setup-only ceiling P=4, not a workload choice/minimum: even if two distinct ordinary
  allocations each reach four, plus two separately budgeted helper/observer connections, upper
  bound is 10; 10+20<=97, 10<=66 and 10<=67. Lease=0 only for IntegrationTests and explicit
  TestAdmission=false. No A/B or journal in this phase. The bound is NOT a measured peak; database
  identity, caps and zero drainage are observed. An inadequate P yields a real failure, not a retry.
- Serial migration -> insert two workspace/program pairs in one application-role transaction ->
  separate official --bootstrap-teacher CLI per workspace -> verify persisted active owner/program
  -> spawn ONE loopback web host -> invoke actual prepareOrdinarySplit40. Before each request
  verify OS process identity and start, executable/cwd/argv/env, socket owner, fresh PG and owner
  records, and absence of routing/second endpoint. No fake inspect or transport.
- The student-login quota remains 5/min: seven 60.1 s waits (420.7 s) before build/HTTP/cleanup.
  Job timeout 20 min; internal abort at 18 min, then dedicated owned cleanup. A slow runner fails,
  never shortens a quota or extends session TTL. Before transitioning, verify same cluster and strict
  zero client/walsender backends with bounded five-second drain. Only normal 503/readiness races
  are retried; identity/config errors immediately fail. No raw application output/credentials.
- After 10 real lesson/roster DB matches, retain run/source + SHA256 over exact ordered lesson,
  group, workspace and index bindings, never passwords/invites/tokens. Readback is an intermediate
  result. Only after graceful API exit 0, closed listeners, zero client backends, stopped PG,
  vanished postmaster and deletion of the exact owned root can the outer job print PASS.
  IDs are scoped to this destroyed cluster generation. No 40 participants are connected.

Sources: scale07-native-handoff.mjs (initialization/serial bootstrap only; do not invoke its later
phases), TeacherBootstrapper.cs, scale07-split40-launch.mjs (closed setup environment),
and scale07-split40-ordinary-setup.mjs (real normal endpoints).
