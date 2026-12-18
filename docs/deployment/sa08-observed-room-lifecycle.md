# SA-08 observed ordinary close, private staging candidate

No production activation or migration is performed by this candidate. The
normal host and the existing unbound pilot keep their previous behavior. The
ordinary-close action is mapped only in explicitly configured private staging;
its feature flag is OFF by default. Ordinary room shutdown is
weaker than the existing strong room termination or participant revocation
contracts. A confirmed ordinary close does not prove hard expiry or revocation
of issued credentials. Board rooms, content, permits, lessons, attendance and
student attempts are not written.

## Private pilot contract

Require the existing verified video preview and its exact HTTPS cabinet
origin, restricted workspace allowlist, isolated call database, and a dedicated
provider. The immutable **VideoCallPreview:ObservedProviderDeploymentId**
binds new reservations to that exact provider deployment. The separate
**VideoCallPreview:OrdinaryCloseEnabled** controls the new action/status. Do
not rotate the deployment identifier or point the new binding at a database
with active unbound/foreign reservations. Switching off the action alone keeps
the existing bound provider so it does not change active room identity.
Without a binding, an enabled close flag fails closed. Production never
maps the new action.

The existing teacher/lesson video-call API adds **POST /end** (that prefix,
not an external or provider endpoint), accepting only sessionId plus
expectedGeneration. It returns state ended with HTTP 200, ending with
HTTP 202, or an unconfirmed/unavailable response. Both ordinary roles can
read an authorized persisted status via the existing GET, including after
lesson completion while exact class/lesson access applies. Only the teacher
can close. Once a call exists, that teacher may close it after lesson
completion if their current class rights still apply; no new start/join is
allowed on a completed lesson. There is no second generation.

After HTTP admission, the endpoint awaits one server-owned attempt in the
same dependency-injection scope. The initial policy is 17 seconds plus up to
3 seconds of total deadline reserved for a trusted terminal write. Its token
is linked to host shutdown, not to browser navigation. An admitted request
may finish after its client goes away, but never survives process shutdown.
Unconfirmed client responses must use read-only status, never automatic
repeat of a provider write. No new endpoints open at default configuration.

## Durable sequence

1. An authorized teacher starts an exact lesson-scoped call. Derive the same
   existing preview reservation key from the trusted lesson ID, independent of
   actor or client; PostgreSQL enforces uniqueness by workspace and key. An
   unbound reservation from the existing preview blocks rather than spawning a
   second room. Reserve the bound deployment's exact room name before
   CreateRoom. Require the expected opaque ownership marker when observing it.
2. After ambiguous creation remain in provisioning with no grants. An
   authorized repeat observes the existing reservation and adopts only a
   positively identified room. Missing does not prove CreateRoom was never
   dispatched; do not repeat CreateRoom, remove the reservation or roll over.
3. An authorized teacher requests ordinary close of the exact session and
   generation. Atomically commit active → ending, which stops new TAS grants.
   Only the winner of that durable transition can attempt remote DeleteRoom.
   If its own read reports the room absent, it needs no DeleteRoom. Otherwise
   require the expected marker, one application-level DeleteRoom dispatch,
   a trusted reply and a separate positive observation of absence. Unknown
   reply, untrusted room identity or continued presence leaves ending.
4. Only the original winner records ended from that sequence, using a bounded
   receipt write and the conditional PostgreSQL transition. Repeat close does
   not repeat the delete or mark ended. An authorized diagnostic can observe
   presence, absence, or unknown, but cannot change ending. Even absence
   observed by another process is only a point-in-time result, possibly while
   the winner's remote operation is in flight. A crash before dispatch or an
   interrupted reply/receipt can leave the reservation pending.

LiveKit DeleteRoom is name-only: a separate ListRooms marker check is not a
condition the provider enforces atomically. In the pinned source the service
uses an existence check followed by the room router's CreateRoom internally,
so a provider-side disappearance race still needs staged validation. This
candidate only prevents duplicate application dispatches, not provider-side
race or retry semantics. Require an exclusive dedicated provider and room-name
namespace with no other writers. Keep the instance identity stable for the
same provider and change it on replacement. Do not adopt rows or trust results
from another deployment, partition, DNS cutover, or backup.

## Interrupted close and criteria to wire it

- Leave an indeterminate row in ending and stop issuing new TAS grants. An
  operator must first establish that the original dispatcher and any provider
  request have settled, then inspect trusted provider logs/inventory for the
  exact reserved identity. Do not assume quiescence from elapsed time, a lone
  absence snapshot, or a short token lifetime. There is no automatic retry,
  fallback, force-close, direct data edit, or automatic generation rollover.
  If quiescence cannot be proved, keep the call unavailable. A reviewed
  operator reconciliation mechanism is required before enabling this workflow;
  this candidate intentionally only supplies read-only diagnostics.
- Validate the tagged provider in an isolated TLS stand: two authorized
  browsers disconnect, the exact room is absent, the independent board
  still draws, and repeated close, natural disappearance, provider failure,
  restart and persistence behave as described. Test on the same deployment
  and permissions intended for activation.
- Review teacher authority to manage the exact lesson (including a lesson
  just completed), operator recovery of indeterminate creates/closes, UI
  pending-state copy, availability flags and log redaction. No hard participant
  revocation, credential lifetime or strong-room-end claim follows.

LiveKit protocol references:
[RoomService](https://docs.livekit.io/reference/other/roomservice-api/) and
[server v1.14.0](https://github.com/livekit/livekit/blob/v1.14.0/pkg/service/roomservice.go).
