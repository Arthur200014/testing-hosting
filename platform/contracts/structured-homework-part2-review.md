# Optional second-part homework review: AI readiness and boundaries

**Status: design only; external model review is NOT IMPLEMENTED / NOT_ADMITTED.**
This is a follow-up to the structured native homework contract, not a
release claim, an instruction to enable a provider, or a new grade writer.

## Current, no-provider path

- First-part accepted answers are graded against the exact pinned
  Practice answer; structured weighted totals distinguish incorrect zero from
  pending manual items. A drawn or typed second-part solution remains pending
  until the teacher reviews it.
- Teacher review already exposes the pinned reference solution, awarded /
  maximum points, a comment and a separate annotation layer. A teacher can
  award partial credit and correct a review. Label these controls
  **«Сверка с эталоном»**, not AI. The teacher-defined practice weight is not
  automatically the official OGE/EGE score.
- [SA-11 local numeric contract](../src/Platform.Api/AI/AiGatewayContracts.cs)
  accepts only a bounded numeric answer and numeric-v1 rubric, evaluates
  exact rational arithmetic with tolerance, and returns deterministic evidence.
  It is not a language model. The current child protocol has 8 KiB input/output,
  50 accepted requests per UTC day and four outstanding per workspace, zero
  external tokens/cost. Its legacy assignment-level rubric must not be forced
  onto structured manual items.
- [Printed OCR](../frontend/ocr-assets/README.md) is a teacher-started local
  editable transcription aid for an authorized sealed PNG/JPEG, not reliable
  handwriting or mathematical/formula recognition. Its documented sample
  character error rates for mathematical glyphs and stacked fractions were
  38.46% and 66.67%. Never substitute this transcription for the student's
  original solution or use its confidence as a grading probability.
- [PracticeImport](../src/Platform.Api/Practice/PracticeImport.cs) stores
  accepted answer forms or manual kind, reference solution blocks and source
  provenance. A solution example or machine-verified PDF extraction is not
  a verified official partial-credit rubric.

No provider request is needed for this path. Do not invent a score by comparing
free-form answers to the reference solution's spelling or by matching keywords.

## Required admission for optional model recommendations

All conditions must hold before sending any real work to an external model:

1. Owner approves a concrete provider, model, intended use, retention,
   location/data protection and spending cap; student data authorization is
   established. Remote review has a separate explicit opt-in, default off.
   Existing WorkspaceAiFeatures.Homework controls the local feature and
   defaults to true; it is **not** remote consent.
2. The exact practice task revision has an independently reviewed, source-linked
   criterion rubric. Manual-only or missing/ambiguous criteria stay manual-only.
3. Student evidence is submitted, immutable for this attempt and authorized for
   this reviewer's current workspace/class. A teacher-verified redacted
   transcription is required if the model input otherwise depends on uncertain
   OCR. Do not send student name, class, school, tokens, attachment URL,
   account identifiers or unrelated work.
4. A bounded provider adapter, out-of-band security validation, cost admission,
   cancel/revoke behavior, and teacher-adjudicated quality gate have been
   separately tested. No silent fallback to another provider or larger model.

## Proposed private contract (not yet implemented)

Extend the import and verification contract with a versioned rubric associated
with a **specific** task revision; legacy rows without one remain supported.
Keep it private like PracticeTaskAnswers, never include it in unanswered
student task projections.

Example, illustrative only (not official exam criteria):

~~~json
{
  "schemaVersion": 1,
  "source": {
    "reference": "verified-source-reference",
    "sha256": "<digest-of-reviewed-rubric-source>",
    "edition": "edition-or-year",
    "reviewStatus": "teacher-verified"
  },
  "maxPoints": 3,
  "criteria": [
    {"id": "a", "part": "а", "maxPoints": 1, "descriptor": "Reviewed source criterion A"},
    {"id": "b", "part": "б", "maxPoints": 2, "descriptor": "Reviewed source criterion B"}
  ],
  "aggregation": "verified-additive"
}
~~~

Do not infer criteria/point weights from task number or an LLM-written solution.
The verified source must confirm the aggregation rule, disjoint criterion IDs,
positive maxima and maximum total; reject unsupported dependent/capping rules
instead of converting them into an additive rubric. Record the reviewer's
identity internally, review time and exact source/rubric hash. Preserve the
rubric snapshot on assignment/submission even if its source is later updated.
A general proof, algebraic transformation or geometry diagram without
machine-readable verified criteria remains a human judgment.

A future request binds the current workspace, reviewer, assignment,
submission, item and revision; input/rubric/evidence SHA-256, model alias,
schema and prompt versions, and operation ID are stored server-side. The
provider receives only the bounded necessary problem, reviewed criteria and
redacted submitted evidence (not the internal binding IDs). The provider
cannot choose URLs, credentials, tools, grade routes or executables.
Treat every statement, answer, transcription and provider output as untrusted
data. Use a closed schema with strict duplicate/unknown-property rejection,
length/depth/item/token bounds and no arbitrary expression execution.

Illustrative response shape:

~~~json
{
  "schemaVersion": 1,
  "disposition": "teacher-review",
  "criteria": [
    {"criterionId":"a","proposedPoints":1,"evidenceRef":"step-2","reason":"Reviewable explanation"},
    {"criterionId":"b","proposedPoints":null,"evidenceRef":null,"reason":"Insufficient evidence"}
  ]
}
~~~

Validate each criterion ID, point precision/range and evidence reference
against the exact submitted snapshot; reject forged or contradictory fields.
Null means unresolved, never zero or correctness. No recommended aggregate
when any required criterion is unresolved. A finite, structurally valid output
does not establish mathematical correctness. Render as inert text and
source-linked reviewable evidence.

## Implementation boundary for a later approved task

- PracticeImport and private Practice revision storage: verified rubric
  import/admission; separate optional metadata and backward compatibility.
- New AiStructuredHomeworkReviewContract, queue/handler/authority and
  recommendation receipt storage under the existing AI/background-job
  architecture, distinct kind sa11.homework.structured.review.v1.
  Existing AiGradeQueue/AiHomeworkAuthority bind the legacy numeric submission
  and rubric; do not overload their wire or pretend that the numeric worker
  understands reasoning. Reuse the workspace and authoritative submission
  fences, cancellation, idempotency, bounded queue and budget patterns.
  Recheck current permissions, feature consent and hashes before execution
  and before committing a proposal; reject stale/reopened attempts.
- NativeHomeworkReview: only show «Получить рекомендацию ИИ» when backend
  capability + verified rubric + actual opt-in permit it. Show criterion-level
  uncertainty and model provenance; no required dependency on recommendation.
  Accept or edit via the existing explicit review-item command and its teacher
  review audit (include recommendation receipt ID and decision if added).
  The recommendation does not write ScorePercent, GradedAt, progress or
  journal records, and does not change original student evidence.

## Acceptance before real use

Use existing isolated .NET/Playwright checks with synthetic pupils and a
fixture-only adapter. No external API key, real student data or network calls
in these tests.

- Rubric: reject missing/unsupported source or aggregation, wrong digest,
  duplicate criteria, inconsistent maxima, stale task revision.
- Contract: reject wrong criterion, over/negative points, unknown/duplicate
  fields, invalid evidence reference, oversized payload, injection and unsafe
  output. Pending stay pending.
- Authority: test cross-workspace/class, revoked reviewer/session, disabled
  opt-in, prior attempt/reopen and stale evidence; exact retry cannot consume
  quota or create duplicate proposal. Cancellation and quota/cost limit fail
  closed. No unrelated PII in fixture payload, logs or result.
- Review: correct/incorrect/partial exercise, blank manual, alternative valid
  solution, correct final answer with invalid reasoning, missing OCR term,
  diagram uncertainty. Teacher can reject/override suggestion, review is
  auditable, and no grade changes until explicit teacher command.
- Golden set: separately curate representative independently adjudicated OGE/EGE
  part-2 solutions with reference criterion scores and disagreements;
  calibrate abstention and criterion-level error against this set, including
  different valid solving methods. Establish thresholds and human-review
  process before actual provider/production admission; a fixture or syntactic
  test does not measure model grading quality.

No provider credentials, specific paid model selection, charges, production
configuration, migration or provider execution are authorized by this document.
