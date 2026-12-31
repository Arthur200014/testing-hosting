# Studio exact source-backed formative bank assessment (isolated candidate)

This is a distinct, explicitly activated educational sidecar to an existing native Studio assignment, not a game rubric, official exam grade, BKT observation, or automatic claim that a copied `practice-task` block is assessed. Routes are disabled by default and unavailable in production in this candidate; isolated test enables `Studio:BankAssessmentEnabled=true`. The persistent study fences are not disabled by the route flag when the isolated schema exists. Older unmigrated databases probe metadata only (`to_regclass`); when all three new tables are absent they never query them and continue the existing native policy. A partially applied schema fails closed. Even explicitly enabled isolated routes refuse a request with `503 bank_assessment_schema_unavailable` until all three tables are verified present. Migration `20261231023000_StudioBankAssessment` adds normalized private immutable pins and one final educational submission, not a new task bank, renderer, or model. Production apply is not authorized by this patch.

## Teacher reviewed activation

`PUT /api/v1/teacher/studio/assignments/{assignmentId}/bank-assessment` body:

```json
{"reviewed":true,"pins":[{"taskId":"existing-reviewed-practice-task-uuid","revision":1}]}
```

Only the lesson creator/workspace owner with active class and recipient access can activate. Selection must be 1–10 distinct exact task IDs already present as `practice-task` pins in that assignment's published version's teacher-reviewed composition receipt, with matching statement digest and still-existing exact native task/rubric. No arbitrary client rubric, selected score, guessed revision, alternate task, generated content, new assignment after the native assignment is submitted, or retroactive scoring. Initial admission is strictly complete text-only Mathematics `exact`/`manual`, no linked context/figures/math blocks/ОГЭ 1–5, same as the existing composition text-only policy. Private task content and rubric digests pin the original rows. Existing pending protected task for that learner conflicts, rather than silently making two simultaneous assessments from one question.

`GET` same teacher path reads activation and final selected responses with teacher-only exact pins. Only a currently authorized teacher with a not-yet-submitted assignment and no assessment receives explicit `404 bank_assessment_not_activated`; unknown/forbidden assignment remains bare 404, disabled feature `404 bank_assessment_unavailable`, already submitted native lesson `409 lesson_already_submitted`. PUT exact retry is idempotent, incompatible selection conflicts. The ordinary `practice-task` display-only Studio document, native Studio attempts/scores and regular homework remain separate; no assessment appears automatically.

## Learner access and one final submission

`GET /api/v1/student/studio/assignments/{assignmentId}/bank-assessment` requires own immutable assignment, active session, class and recipient scope. Only an authorized own not-yet-submitted assignment with no sidecar returns `404 bank_assessment_not_activated` (no poll for old/disabled/bare404 or completed native lesson). Initial learner projection contains only opaque item ID, position, exact public prompt and answer kind; no bank task UUID/revision, source links, rubric, solutions or expected answer. `POST .../bank-assessment/submit` body:

```json
{"operationId":"unique-uuid","answers":[{"itemId":"opaque-item-uuid","answer":"0,5"}]}
```

One atomic final submission; partial/blank answers permitted. Manual answer max 8000, exact max 1000, bounded request 64 KiB; unknown/duplicate item IDs, invalid/forged score or rubric fields fail before any state change. Exact same submission retry returns the prior outcome, conflicting replay fails. All native rubric checks use exact private `PracticeTaskAnswers`; shared canonical scalar comparator is `PracticeEndpoints.NormalizeScalarAnswer` including current Practice decimal comma/dot equivalence for complete exact decimals, no arbitrary expression/algebra or floating tolerance. This new lane explicitly opts into that policy; prior native homework default behavior remains unchanged. Manual/blank result is null, not falsely correct or incorrect. No official marks/aggregate Studio score writes, no automatic BKT update. Feedback label: «Учебная проверка, не официальный балл экзамена».

After final submission, correctness and native expected answer/solutions may be read for the own assessment, unless another still-active protection covers that task. Teacher view remains authorized. Normal learner view never includes private bank IDs/revisions, even after submission. There is no client-side answer oracle during an active assessment. No new student UI is enabled by this server-only candidate.

## Reveal fence

Creation binds exact assignment identity, published version, private bank item pins and original rubric digests in one transaction. Student final submission holds current session/class/recipient and assignment locks, stores all immutable item answers and completion in one transaction. Membership-scoped advisory gate serializes Studio activation/final submission with the learner's open-study solution/check/asset reads. Asset routes check before object storage and recheck after verified I/O (no database lock over S3). Pending assessed task ID is protected across all revisions, and linked asset hashes are conservatively protected through task/skill routes; first lane's text-only statement needs no such assets. Existing protected native homework still permits required exact statement assets but denies solution-only asset references before reveal. Direct historical native homework item feedback is withheld when a pending Studio assessment protects the same task. Teachers, unrelated learners and non-assessed tasks keep ordinary study access. A protected shared asset may be temporarily inaccessible through a different study task during the assessment.

This is an internal reveal fence, **not proctored exam security**. A learner may have previously seen or memorized a bank answer, may search the publicly available bank statement/external sources, and may have cached prior feedback that cannot be unlearned. No source-linked task is promoted automatically into independent learning/BKT evidence merely because this formative submission exists. Future verified evidence requires separate provenance/assistance/skill-mapping validation.
