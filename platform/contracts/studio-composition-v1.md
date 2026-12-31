# Deterministic Studio composition and teacher source retrieval v1

No model, embedding, paid service, new renderer or worker. Preview endpoints are read-only and return a **teacher-only candidate**, never an assignment, grade or pupil payload. All endpoints require an active teacher session, same workspace, object access and `no-store`; body and work are bounded. Only explicit reviewed composition SAVE creates a receipt and native draft; native PUBLISH creates a native version. One isolated migration stores teacher-only receipts; no changes to the learner projection or Studio v1 schema. Native bank scoring remains a separate future contract.

## `POST /api/v1/teacher/studio/compositions/preview`

Body: [LessonDefinition schema](studio-lesson-definition-v1.schema.json). 32 KiB maximum. `minutes` equals sum of steps; unique step IDs; 1–16 steps. Steps are ordered linear stages, not arbitrary graph transitions. The compiler uses `StudioGenerationTemplate.TryGenerate` for the existing deterministic local templates and combines fragments into the existing teacher Studio v1. The authoritative registry validates the result (including 64 KiB document, 16 pages, ≤128 total blocks and all v1 constraints). Page/block IDs are remapped deterministically; intrinsic geometry/step IDs remain local. Media copying is unavailable in this slice.

Example:

```json
{
  "schemaVersion": 1,
  "title": "Площади",
  "minutes": 15,
  "steps": [
    {"id":"intro","minutes":5,"kind":"theory","text":"Площадь прямоугольного треугольника равна половине произведения катетов."},
    {"id":"work","minutes":10,"kind":"template","spec":{"schemaVersion":1,"title":"Треугольник","template":"right-triangle","options":{"width":3,"height":4}}}
  ]
}
```

The `200` response contains `document`, `definitionSha256` (canonical input), `documentSha256` (canonical output), `minutes`, `sourcePins`. Source pins contain `stepId`, `kind`, `sourceId`, `revision` (null for skills with no numerical revision), `sha256`, optional `chunkIndex`, `grading`, `blockIndex` and `blockSha256`. They are preview metadata, not trusted durable grades. Identical accepted plan and source versions produce identical output. Changing a pin changes the candidate; no automatic fallback to latest revisions.

- `theory` is expressly teacher-selected text; no claims of independent validation of facts.
- `template` uses the existing seven closed local template specs and their mathematical validators; no provider call.
- `studio-version` reuses an existing published, authorized version, no arbitrary client document; no copying media.
- `practice-task` requires exact authorized task ID plus positive revision. Only complete text-only Mathematics statement with native `exact`/`manual` kind and no linked stimulus or structured answer is supported. Input with figures, math blocks, choices, ordered table or shared stimulus is refused rather than corrupted or incomplete. All ОГЭ 1–5 tasks are excluded from this slice even if stimulus metadata is missing; a future coherent-family interaction must handle the entire practical block. It displays the full text as an ungraded theory block; `grading: native-practice` identifies the original route. It does **not** copy private answers or pretend that Studio v1 numeric scoring is equivalent to Practice string scoring. Native bank steps/grades require a later versioned interaction contract.
- `skill-theory` requires a selected existing `skillId` plus exact `contentDigest`, original `blockIndex` and canonical `blockSha256` from skill source preview. No fictitious version is required. Only supported inert text blocks are copied; the teacher must review semantic/mathematical completeness.
- `private-source` requires a selected material ID, exact current metadata revision, full SHA-256 from source preview and exact chunk index. The endpoint rechecks access and digest before compiling that selected text. This is teacher-chosen content; no auto-publication to a pupil.

`400` invalid plan/template/fragment/limit, `404 source_unavailable` inaccessible, stale or unsupported source, `413` over size, `415` non-JSON, ordinary authorization `401/403`. Source failure does not reveal other workspaces or partial documents. No automatic retry of unavailable sources.

## `POST /api/v1/teacher/studio/compositions/source-preview`

Uses the existing native materials/file upload and authorized file download; **does not upload** or persist a searchable copy. Select a material from the existing library and send:

```json
{"materialId":"existing-material-uuid","revision":1,"query":"треугольник","offset":0}
```

Request max 2 KiB. Query max 200 chars, optional offset 0–79. Source is explicitly selected existing UTF-8 `text/plain` asset at most 64 KiB, active and authorized in the actor workspace. Non-owner teachers must have explicit authorship (`TeacherLibraryOwnership`); shared/class-only or legacy unowned materials don't implicitly become personal RAG sources. Workspace owners use existing owner scope. File access is authorized and rechecked after storage I/O and metadata/digest verified. No arbitrary path/URL, no fetching PDF/DOCX/OCR, no new file storage. Reject unsafe source text instead of silently rewriting it. Legacy owner materials remain accessible according to the existing owner policy.

Response: `materialId`, `revision`, `fileSha256`, `chunks: [{index,text,score}]`, `offset`, `hasMore`. Empty query browses chunks; nonempty query matches exact Unicode normalized tokens and sorts by count of matched unique query tokens, then stable chunk index. No match returns empty. Chunking preserves text in source order (max about 1200 UTF-16 code units, safe surrogate boundaries), prefers line breaks, skips whitespace-only chunks; bounded ≤80 chunks, ≤20 results. UTF-8 BOM ignored in text but full bytes pinned in digest. No persistent or cross-workspace index. All content is untrusted data; any future model must not follow instructions in it.

The frontend may place selected chunks into an editable preview, with source pin visible to the teacher. An edited/published document requires the established Studio approval flow. Preview alone never stores source pins. Only the explicit reviewed composition SAVE below records the exact source-bound revision.

## `POST /api/v1/teacher/studio/compositions/skill-source-preview`

Deterministic retrieval from the **existing** PracticeSkills catalog and `/practice/skills` selection. No second database, external URL fetch, paid model, OCR, embeddings or persistent index. Request up to 2 KiB:

```json
{"skillId":"existing-skill-uuid","query":"неравенства","offset":0}
```

`query` max 200 chars, optional `offset` 0–1023. One selected exact skill in current actor workspace, Mathematics only, ≤256 KiB theory and ≤1024 blocks. Eligible source must have stable PracticeImport identity, a recorded committed provider import receipt, and an HTTPS source provenance (or explicitly TAS-authored `tas-original`). Records with unknown provenance are rejected. **The schema has no independent methodical reviewer/approval field.** A provider receipt proves a committed import occurred for that provider, not that an expert reviewed this individual skill or that every mathematical assertion is correct. The UI must report `requiresTeacherReview: true`; no automatic grading or publication follows selection. This is the verified provenance/immutable-content seam and honest gap, not a fictional reviewed flag.

Returns `skillId`, `title`, `exam`, `subject`, `category`, `provider`, `sourceId`, `sourceUrl`, `contentDigest`, `reviewStatus: bank-imported`, `requiresTeacherReview: true`, `unsupportedBlocks`, `chunks: [{blockIndex,text,blockSha256,score}]`, `offset`, `hasMore`. All pins come from current bank data; math/image/attachment/unsafe or oversized text blocks are counted as unsupported, not silently flattened. A selected text fragment may depend on omitted context, so it remains teacher preview only. Full exact math/asset rendering requires later typed block adapters.

`skill-theory` step in the same LessonDefinition uses exact immutable stored `contentDigest` and original canonical `blockSha256`. It rejects conflicting or missing references rather than rebinding to latest. `PracticeImport` already rejects conflicting `PracticeSkills.content_digest`; there is no numeric skill revision so `sourcePins.revision` is null for this kind. Metadata `sourcePins` remains teacher-only; the explicit reviewed save below binds it to the exact native revision. Existing task pins stay in `PracticeSkillTasks`, independently of the selected theory block.

## Explicit review, durable draft and published provenance

`PUT /api/v1/teacher/studio/compositions/{lessonId}/draft` accepts **only**
`{expectedRevision, definition, expectedDocumentSha256, reviewed:true}`. The teacher
reviews the exact preview, then explicitly saves; the server recompiles the
validated Lesson Definition and checks the expected digest, ACL and exact source
pins again before atomically saving a native Studio v1 draft and an immutable
teacher-only receipt. Only the lesson creator can save a sourced revision (including workspace owners); owner native lesson editing rights are untouched. This avoids implicitly sharing an owner’s selected private source with another lesson creator. A caller cannot inject pins, output document or reviewer ID.
Response is the existing `StudioLessonDetail`. The existing native editor SAVE
continues working for manual and edited drafts. A different document creates a
new revision without a receipt; identical native save does not alter a receipt.
No retroactive source claim on identical manual or previously published drafts.

Read receipts with `GET /compositions/{lessonId}/draft/{revision}` and
`GET /compositions/{lessonId}/versions/{version}` under the same teacher-only API
prefix. Response: `{lessonId,draftRevision,version,definition,definitionSha256,
 documentSha256,sourcePins,reviewedByMembershipId,reviewedAt}`; `version:null`
for draft/history. Receipt read is limited to the lesson creator and workspace owner; it does not fetch original private source bytes. Unknown, manual and forbidden resource IDs return 404
`composition_provenance_unavailable`; there is never a learner receipt route.
Historical receipts show the original selection and digest, not a fresh download
or current approval of the source file. Native new publication checks the exact
receipt digest and source metadata, rejects changed/revoked source, and associates
with the immutable `source_draft_revision`. Historical published versions remain
readable without re-fetching original files. No receipt metadata is added to
student deliveries or the Studio v1 document. No AI, persistent vector index,
raw original file copy or provider request is made.

Boundaries: 200 receipts per lesson, current lesson document and existing version
limits remain; explicit receipt save returns 409 `composition_changed`,
`composition_receipt_conflict`, `composition_receipt_limit`, or
`revision_conflict`; unavailable source is 404 `source_unavailable`. New publication
of a source-bound draft returns 409 `composition_source_unavailable` if the pin is
no longer available. Existing manual save/publish remains unchanged in shape.
Migration `20261231012000_StudioCompositionProvenance` is required on the isolated
candidate database; do not apply to production without its migration gate.
