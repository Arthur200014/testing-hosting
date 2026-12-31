# TAS lesson composition: isolated activation pilot

The existing scheduled lesson remains the single workspace. Its board iframe,
media controller, controls, and authenticated cabinet owner are not replaced.
The new Studio pane is hosted in the same shell. Material events still go by
the existing Interactive SignalR SDK and PostgreSQL journal, and private
answers by the existing Studio assignment writer.

## Activation selection

An append-only table `StudioLessonActivations` stores a bounded history for
`(workspace_id, lesson_id)`: revision 1–10,000, operation UUID, optional existing
Studio session id (null = show board), teacher membership and timestamp.
The existing lesson row serializes competing teacher writes for that lesson.
The transaction checks live teacher identity and class grant, the actual
scheduled lesson/class and the existing, open Studio binding. Replaying a
committed operation cannot restore an older screen or increment revision.
Unconfirmed commands can be repeated with their exact id and expected revision.

Student reads assert live identity, approved active class membership and
scheduled lesson participant roster. A Studio session id is returned only to an
entitled recipient of that active session; an ended or invisible session
projects the board without erasing history. No answers, rubrics, or other
student IDs are included in this response.

## Transport

`GET /api/v1/{teacher|student}/lessons/{lessonId}/studio-active-material`
returns `{lessonId,revision,sessionId}`. Teacher-only PUT accepts
`{operationId,expectedRevision,sessionId}`. All are private/no-store.
The pointer is intentionally polled every 2s plus jitter by the admitted
isolated cabinet, with one request in flight, timeout, cancellation, visibility
pause, and monotonic revisions. No global broadcast or second SignalR client
for the pointer. Pointer transitions select an existing verified material;
they do not duplicate Studio sessions, board or call state.

An existing active pane remains mounted when the visible surface becomes
the board. A different material is opened only once in-flight shared operations
and private attempts permit switching. Confirmed state is restored by existing
Studio replay, and existing session-scoped transient answer drafts are
preserved. The pilot has no arbitrary HTML/AI code execution or new provider.

## Activation and rollback boundaries

- Backend activation is enabled by default; the two Studio keys
  `Studio:LessonActivationEnabled` and `Studio:ScheduledCallCompositionEnabled`
  need no environment configuration. Explicit `false` is an emergency stop.
  Production still maps routes only for the already admitted video cabinet
  lane, and every request validates workspace and scheduled lesson access.
- Isolated UI requires a loopback host and `tas-lesson-composition=1` meta
  marker; hosted production UI receives `tas-studio-call-composition=1`
  from that admitted server lane. Neither accepts a URL flag.
- Migration `20261231011000_StudioLessonActivations` is additive. Do not apply
  it to production without separate approval and backup/restore review. Its
  rollback refuses to remove nonempty activation history.
- If the selection endpoint is not available, old manual Studio session links
  continue to work. Scheduled lesson direct access uses the authenticated
  pointer read before opening the existing board admission path.
- A configured media pilot continues to use the existing call entrance; the
  no-call direct lesson link does not create a media room.
- Live media and production activation are NOT_RUN until separately authorized.
  Browser tests use synthetic role data and media probes; no real user data.

Acceptance includes exact session and lesson scope, private visibility,
cross-tenant denial, revocation, conflict/replay, no extra joins, board→material
→board→material, and stale pointer responses. The targeted SA10 workflow includes
server HTTP tests against its isolated PostgreSQL and Chromium tests.
