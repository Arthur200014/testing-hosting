# Native structured mathematics homework (v1)

This extends NativeHomeworkTask and NativeHomeworkAssignment, not the legacy HTML
catalog. A template snapshots 1–50 ordered immutable practice task IDs and
revisions, FK-pinned in the workspace; supported tracks are the exact catalog
math ОГЭ, ЕГЭ base/profile and named profile collection. Linked ОГЭ 1–5 must
retain a complete coherent family. Reviewed original statements and their assets
are intact; the source schema has no separate verified common-condition
boundary, so do not strip or copy another item's question to invent one.

## Teacher
* Existing POST /api/v1/teacher/homework/native/tasks accepts
  `items:[{taskId,revision,maxPoints?:1}]` plus
  `policy:{timerMinutes?:number,allowLate:boolean,allowResubmission:boolean,reveal:string}`.
  maxPoints is user-selected practice weighting (1–10, defaults 1), **not**
  an asserted official exam rubric. Reveal one of afterSubmission, afterDeadline,
  afterGrading, never. Timer 1–1440 minutes.
* Existing assignment/context/group POST accepts optional `deadlineAt` UTC
  (strictly future, at most 365 days), or 24/48/72-hour presets. `variantMode`
  is same or equivalent (default same). Equivalent mode requires verified
  identical track, number, topic, subtopic, known difficulty, answer kind,
  compatible family if supplied and overlapping bank membership when available.
  Distinct task identities across the batch; linked groups stay intact. If
  metadata or compatible supply is insufficient, the entire assignment fails
  atomically; no fallback to invented classification or non-equivalent tasks. Bounded deterministic augmenting-path matching finds a distinct allocation across overlapping candidate pools; explicit limit errors fail closed.
* GET /api/v1/teacher/homework/native/assignments/{id}/work shows submitted
  item answers and teacher-only audit/history.
* POST same prefix /review-item:
  `{operationId,version,itemId,correct,points?,feedback?,teacherDrawing?}`.
  Automatically graded points are immutable (teacher may annotate); manual
  review supports correction with operation/version receipt and before/after
  audit. Awarded points 0..maxPoints, up to 2 decimals. Manual blank remains
  pending until teacher marks it. Aggregate percent is weighted practice points,
  not an official exam score, and only finalized when every item is graded.
* POST /reopen `{operationId}` requires template permission, existing submission,
  hard deadline not expired, and at most 4 historical attempts. Existing
  answer/result snapshots are archived; assignment-owned sealed attachment
  prevents reopening in this version to avoid deleting or reusing its evidence.

## Student
* GET /api/v1/homework/native/assignments/{id}/work; student sees only own
  assigned version. Existing list includes `structured`. Start explicitly
  POST /start `{operationId}` (untimed and timed); timer begins on server once.
* PUT /draft `{operationId,version,itemId,answer?,rows?,drawing?}`.
  Version is optimistic and replay receipts are bounded to 2000 operations.
  Timer expiry freezes drafts; existing frozen drafts may be submitted until
  hard deadline (or any time when late is allowed). Blank items allowed.
  Each drawing is `{strokes:[...],pages?:[{strokes:[...]}]}`, up to 8 sheets,
  128 strokes/sheet, 4096 normalized finite points/item, color allowlist and
  width 1..12. Max draft request 256 KiB; state 4 MiB. Over-limit operations
  reject rather than silently erase content. Teacher overlay separate.
* POST /submit `{submissionId,version,attachmentIds?}`, one assignment-owned
  staged attachment (optional), exact retries idempotent. One official current
  attempt; only teacher can reopen. No updates after submission. Auto score
  from pinned server rubric; invalid/blank auto response is incorrect.
* Work key/solution/grade are withheld until policy permits. Student direct
  practice /check and /solution are denied for all revisions of task identities
  in an unrevealed assignment, including individualized assigned pins. This is
  classroom privacy, not a proof against external access to public source
  material or independent duplicated bank tasks.

Existing legacy assignment submit/aggregate grade refuse structured work; normal
legacy behavior remains unchanged. Do not assign a numeric legacy rubric to
structured tasks. No provider call is required for deterministic scoring.
