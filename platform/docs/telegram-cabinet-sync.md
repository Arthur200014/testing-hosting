# Cabinet synchronization for Telegram writes (successor release)

This change is independent of the initial bot feature release. The bot and the
browser continue to use the same domain services and PostgreSQL. There is no
second service, no test site, no extra paid infrastructure.

A mutation performed by Telegram records a durable per-recipient revision in
the same committed command transaction, or in the durable media completion
transaction once the ordinary submission succeeded. Only the affected active
student and appropriate active teacher(s) receive revision changes; restricted
co-teachers are checked against the existing educational or finance grant.
Private practice revisions affect the current student only. A transaction
rollback discards the local push. Replayed updates do not increment twice.

## Security / endpoint inventory

| Exact method and route | Authentication and behavior |
| --- | --- |
| GET /api/v1/teacher/telegram/sync/revision | Existing active-teacher-session + same workspace membership. Indexed recipient key; returns only decimal revision string. |
| GET /api/v1/student/telegram/sync/revision | Active student browser session + session ID and credential stamp. Same recipient key; no resource contents. |
| GET /api/v1/teacher/telegram/sync/events | Same active-teacher-session policy; a generic SSE hint only. |
| GET /api/v1/student/telegram/sync/events | Same active-student browser-session policy; a generic SSE hint only. |

All are restricted-pilot-covered; anonymous or wrong role rejected. Disabled
bot returns 404 after normal authentication. Browser uses same-origin fetch,
Authorization header (never query token), no cookies on sync calls, no redirect,
no-store/no-referrer; existing exact-origin CORS applies. No caller-supplied
workspace or membership selector. Event streams have bounded local recipient
and global concurrency, one coalescing hint, 20-second heartbeat, 60-second
maximum lifetime and shorter JWT expiration. The existing active session policy
is rechecked before a hint or heartbeat is sent; server-side logout/revocation
therefore stops the old stream even if its JWT has not expired.

## Refresh behavior / known scope

Visible authenticated cabinets connect to SSE. A generic hint schedules a
revision GET immediately; a 15-second visible-only indexed fallback handles
proxy buffering, missed events, restarts or different app replicas. Hidden
tabs stop both requests; a failed connection retries with capped backoff.
A single-instance normal path is event-driven; across replicas the guaranteed
fallback is near-real-time, not instantaneous. No token, name, grades or
resource identifiers are carried in an SSE hint.

The teacher common data-backed safe list routes refresh in place, not via a
navigation/remount. Active form dialogs, nested editors, pending guarded work,
focused inputs and expanded selects defer. Student ordinary homework list and
learning overview refresh only when no unsent draft, upload, busy/native
editor or pending submission is active. Student practice history may refresh;
active practice attempt never does. Closing a form or clearing a draft permits
the next hint or bounded revision tick to perform the read. The teacher homework custom-owned workspace and other unsupported/custom nested routes use
their ordinary existing read when opened; this does not add a blanket reload or
claim that every individual widget is live-updated.

The native existing browser session module is a sixth descriptor-digest-checked
sibling in React asset manifest schema 11. Old schema manifests retain their
prior exact native-set compatibility. The teacher asset cap remains 1 MB;
no relaxation or new dependency is required.

## Acceptance

Synthetic PostgreSQL and HTTP tested the real bot class-create command against
real native domain writes, one SSE hint, durable revision 1, duplicate/stale
confirmation replay, other workspace non-delivery/revision 0, anonymous/wrong-role
rejection, and revocation of an already-open stream. Real Chromium with exact
compiled candidate assets independently tests safe draft preservation and
subsequent in-place refresh with a controlled same-origin SSE source. Production
deployment, authenticated real provider bot and real browser event delivery are
separate live acceptance gates and are not represented by these synthetic tests.
