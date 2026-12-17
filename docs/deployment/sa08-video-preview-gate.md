# SA-08: private staging video preview (default off)

This is a narrow pre-release preview, not SA-08 acceptance or a rollout to real
learners. The normal application registers no LiveKit client or video DB pool.
Valid cabinet users can discover `available=false`; no room or credentials are
created. There is no fallback to the test provider or to another service.

## Pilot scope

- Standard TAS bearer sessions, exact uncompleted lesson with a current linked
  class; per-role lesson and class access, pupil must be on this lesson.
- Teacher starts once; an operator-independent request retry returns the same
  current room. Pupil can join the same live room, not create one. Every grant is
  limited to its room, participant and at most 90 seconds to connect. Clients
  can publish camera/microphone and subscribe, not administer, list, record, or
  transmit application data via the provider.
- Media is not started by discovery. A browser handles camera/mic permissions.
  Exiting only leaves the local client; it is not ending the room for everyone.
  Provider end, remove and hard revocation, recording, automated failover,
  capacity, and reconnect on separate real networks remain release gates.
- Discovery never returns provider IDs, credentials or provider origin. Start
  returns the durable session id and generation. Join alone returns short-lived
  credentials over HTTPS, with no-store. Do not persist or log credentials,
  including in reverse-proxy WebSocket query logs and browser analytics.
- The lesson, attendance, board and attempt records remain in their normal
  application database. The preview DB stores only call state and opaque media
  participant metadata, never the join token.

## Activation requires separate change approval

Keep the staging service physically isolated from Timeweb/working application,
its DNS/edge, accounts and the primary database. Pin and review the exact media
build, certificate/host, network ingress, ICE/STUN/TURN behavior, metrics and
secret distribution with the operator. Self-hosted LiveKit must disable room
auto-creation; verified staging config plus media acceptance are prerequisites,
not inferred from TCP/HTTP health. Review management bearer egress to the single
configured host, no redirects/proxy, strict TLS, and no public debug endpoints.
Choose dedicated still-tested synthetic workspace(s); never enable for actual
pupils here.

Prepare **separate** durable PostgreSQL storage with backed-up, audited ownership
and runtime roles in the isolated preview environment. Derive reviewed forward
DDL and grants from the independently tested layout in
`platform/test-fixtures/sa08-call-store.sql`. The fixture script is not a deploy
command or automatic migration. Stage and review additive schema first using
the operator role, verify the unique workspace/idempotency constraint, exact
columns and DML through the bounded runtime role, and rehearse removal/backup
offline. The API never creates schema. Its readiness verifies usage, required
runtime rights and the unique constraint; it does not replace rollout review,
RLS/role validation, restore, or operator verification. Concurrency is bounded in
the API route and call DS pool; enable only one preview lane/isolated scope.

Only a deliberately configured **Staging** application can opt in, with its
actual process environment controlled by the operator. Settings (secret values
from the secret store only): `VideoCallPreview__Enabled`,
`VideoCallPreview__StagingMediaVerified`, `VideoCallPreview__WorkspaceAllowlist`
(comma-separated canonical workspace UUIDs, at most 8),
`VideoCallPreview__LiveKitHost` (bare canonical lower-case DNS host on TLS
port 443), `VideoCallPreview__LiveKitApiKey`, `VideoCallPreview__LiveKitApiSecret`,
and `VideoCallPreview__StoreConnectionString` (single explicitly configured DB
with TLS VerifyFull and the runtime credentials). Set the verified flag only
after the corresponding staging-media check has actually passed. Add only
the chosen WSS provider to staging CSP; never wildcard it on the public site.

## Dedicated same-origin staging cabinet

The optional entry points are `/video-pilot/cabinet/teacher.html` and
`/video-pilot/cabinet/student.html`, only on the **isolated Staging** service.
They do not use or enable the hosted production board switch.
The existing GitHub Pages and Timeweb cabinets never receive a video marker or
send a video availability/SDK request. The staged shell serves an explicit
asset list, and requires the separately reviewed frontend and pinned SDK files
in that same release. Missing staged assets leave the preview unavailable.
The shell does not perform a provider health or database request; authenticated
lesson discovery confirms live readiness before showing any call.

Set `VideoCallPreview__PrivateCabinetVerified` only after reviewing private
ingress, and `VideoCallPreview__CabinetOrigin` to the exact canonical
`https://video-preview.<dedicated domain>` origin, also the sole configured
CORS origin for that isolated app. Allow access only through approved private
ingress for the synthetic users, not by merely keeping a URL unlisted. Require
end-to-end TLS or trusted proxy scheme configuration so the API observes a
genuine secure request; do not publish the API backend port or trust raw
caller forwarded headers. The marker is not authorization: sign-in, authorized
lesson, workspace allowlist, private call DB, and provider readiness still apply.

The shell rewrites only built cabinet HTML, does not provision a board or media
service, and is not proof of a functioning staged board. Lesson controls and
media transport must be accepted with their actual integrations in place.

Before increasing access, perform one exact-build browser acceptance on the
**actual lesson screen** in two separate browser contexts with genuine synthetic
teacher/student login. Verify startup, two-way audio/video, local leave and
rejoin, provider offline state, stale selection, and board continuity. Offline
routing/protocol tests do not verify an external TLS WebRTC route.

## Failure and rollback

A failed/possibly completed provisioning attempt retains one durable reservation
instead of silently generating a different room. Missing/expired provider rooms
stop discovery and joins; never recreate the same provider room from an old
token. This first staging slice does not allow a second provider generation on
the same lesson. Use a new synthetic lesson for the next standing pilot and
separately review explicit room reconciliation and safe generation transitions
before recurrent/commercial use. Do not delete durable rows to mask a failure.

Disable the preview setting and restart only the isolated staging service to
stop new grants. That **does not** instantly disconnect users or revoke tokens
that were already delivered, including provider SDK refresh credentials.
Use the separate operator incident procedure for provider silence/termination;
confirm the final state at the provider before making any stronger claim.
