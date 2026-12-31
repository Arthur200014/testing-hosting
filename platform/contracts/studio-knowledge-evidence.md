# Studio knowledge evidence: current sources and rollout gate

Audit base: e2acdf47a60693986f86736c5065ab903a517bf3. This is a source/code
audit. No production query, status update, grade write or API/ACL change.
**There is no live BKT adapter.** The current repository does not contain a
PracticeTaskAttempts store that could supply authoritative history for this
pilot. Do not equate any current score summary with independent evidence.

| Existing source | What it actually proves | Why it is not the first Studio game evidence |
| --- | --- | --- |
| PracticeEndpoints.Check in Platform.Api/Practice/PracticeEndpoints.cs | Existing authenticated, scoped checker evaluates an exact PracticeTask pin, returns correct/kind (manual: null). | The check does not persist an attempt, stable operation or committed order; it knows neither help status nor the primary skill. Log output/repeated checks are not a substitute. |
| PracticeSkills / PracticeSkillTasks, migration 20261227000000_PracticeCatalog.cs; PracticeEndpoints.SkillDetail | A workspace skill row (including provider/source identity and content digest) contains an ordered set of exact task UUID/integer revision pins. | It's a content membership, potentially one of several skills. No selected primary BKT skill mapping, mastery-model version or grade/independence evidence exists in the list. Do not infer identity from topic/title or use latestRevision retroactively. |
| StudioAttempts, migration 20261224130000_StudioPersonalDelivery.cs; StudioPersonalStore and StudioPersonalEndpoints | A single persisted personal attempt per assignment, scoped to workspace/recipient membership, pinned published Studio document version, final operation ID, normalized per-block numeric values, aggregate score and submission time. Revised drafts are not final. | Not a PracticeTask attempt. No immutable per-block PracticeTask/skill pin, help history, per-opportunity evidence ID or evidence order. lastOperationId is replay identity within the assignment; not a new cross-assignment evidence ID. A multi-question points total cannot identify which skill answer was right. |
| StudioInteractiveEventPolicy | The existing Studio journal admits authored page navigation, graph parameters and scoped ink only. | These are controls, not scores or attempt outcomes; no inference from a transition, ink, timing or visits. |
| InteractiveJournal.PracticeHistory / FormulaRoundResults | Existing planimetry formula-round summary reads bounded durable events and uses the legacy internal card/turn IDs. | A different game and namespace, not immutable PracticeTask/skill or Studio game pins. An aggregate round count/percentage cannot provide this pilot's independence attestation. Do not backfill or create a second journal writer. |

## Read-only rehearsal

Tests in StudioKnowledgeRehearsalTests.cs use the **actual**
StudioDeliveryDocument.TryNormalize scorer and
StudioPersonalStore.AttemptRow.View() result model with a one-block,
local Studio representation of verified OGE-13.1 (numeric option index).
The task UUID/revision, binding to an authored skill, and trusted evidence
receipt are all fabricated in the test. There is no runtime adapter or
warehouse. The rehearsed path rejects drafts and a result without matching
receipt, ambiguous aggregate, different scope, revision or grading; help
may be represented but never changes BKT. Actual scoring and existing
student redaction remain unchanged.

## Before any real adapter (not part of this fixture)

1. Establish an authorized, workspace-scoped, immutable mapping from the
   authored exercise opportunity to published Studio lesson/version/block,
   exact PracticeTask UUID/revision and *one* reviewed skill ID/version.
   If a task belongs to several content collections, use an explicit
   primary mapping and version the parameters separately.
2. Let the server grade the pinned task and create/confirm the stable,
   unambiguous per-opportunity receipt and committed order. Attest assistance
   (hint or displayed solution/retry/coaching) in that authoritative flow.
   Unknown assistance is not independent. Do not accept client-supplied
   correctness, affected membership, sequence, skill, or independence.
3. Enforce existing workspace and role/entitlement gates before reading,
   on updates and on result access. Test immutable task pins, absent/foreign
   binding, a revoked learner/class, retries and duplicate delivery with
   synthetic workspace data. Define a scoped event identity for multiple
   exercises in the same submission, never the latest aggregate Studio score.
4. Only then derive a bounded read-only projection of independent practice,
   with no change to official grading, native homework, attendance or
   existing journal semantics. A durable writer, migration and any new
   endpoint need separate scope/authorization and review.
