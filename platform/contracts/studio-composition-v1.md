# Deterministic Studio composition and teacher source retrieval v1

No model, embedding, paid service, new renderer, migration, worker, publishing or score writes. The endpoints require an active teacher session, same workspace, object access and `no-store`; body and work are bounded. The response is a **teacher-only candidate**, never an assignment or student payload. Save/PUBLISH use the existing explicit Studio commands only. Private source metadata is not accepted by Studio v1 and is not included in its learner projection. This is intentionally a preview-only foundation; durable source provenance and native bank scoring require a later versioned contract and migration.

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

The `200` response contains `document`, `definitionSha256` (canonical input), `documentSha256` (canonical output), `minutes`, `sourcePins`. Source pins contain `stepId`, `kind`, `sourceId`, `revision`, `sha256`, optional `chunkIndex` and `grading`. They are preview metadata, not trusted durable grades. Identical accepted plan and source versions produce identical output. Changing a pin changes the candidate; no automatic fallback to latest revisions.

- `theory` is expressly teacher-selected text; no claims of independent validation of facts.
- `template` uses the existing seven closed local template specs and their mathematical validators; no provider call.
- `studio-version` reuses an existing published, authorized version, no arbitrary client document; no copying media.
- `practice-task` requires exact authorized task ID plus positive revision. Only complete text-only Mathematics statement with native `exact`/`manual` kind and no linked stimulus or structured answer is supported. Input with figures, math blocks, choices, ordered table or shared stimulus is refused rather than corrupted or incomplete. All ОГЭ 1–5 tasks are excluded from this slice even if stimulus metadata is missing; a future coherent-family interaction must handle the entire practical block. It displays the full text as an ungraded theory block; `grading: native-practice` identifies the original route. It does **not** copy private answers or pretend that Studio v1 numeric scoring is equivalent to Practice string scoring. Native bank steps/grades require a later versioned interaction contract.
- `private-source` requires a selected material ID, exact current metadata revision, full SHA-256 from source preview and exact chunk index. The endpoint rechecks access and digest before compiling that selected text. This is teacher-chosen content; no auto-publication to a pupil.

`400` invalid plan/template/fragment/limit, `404 source_unavailable` inaccessible, stale or unsupported source, `413` over size, `415` non-JSON, ordinary authorization `401/403`. Source failure does not reveal other workspaces or partial documents. No automatic retry of unavailable sources.

## `POST /api/v1/teacher/studio/compositions/source-preview`

Uses the existing native materials/file upload and authorized file download; **does not upload** or persist a searchable copy. Select a material from the existing library and send:

```json
{"materialId":"existing-material-uuid","revision":1,"query":"треугольник","offset":0}
```

Request max 2 KiB. Query max 200 chars, optional offset 0–79. Source is explicitly selected existing UTF-8 `text/plain` asset at most 64 KiB, active and authorized in the actor workspace. Non-owner teachers must have explicit authorship (`TeacherLibraryOwnership`); shared/class-only or legacy unowned materials don't implicitly become personal RAG sources. Workspace owners use existing owner scope. File access is authorized and rechecked after storage I/O and metadata/digest verified. No arbitrary path/URL, no fetching PDF/DOCX/OCR, no new file storage. Reject unsafe source text instead of silently rewriting it. Legacy owner materials remain accessible according to the existing owner policy.

Response: `materialId`, `revision`, `fileSha256`, `chunks: [{index,text,score}]`, `offset`, `hasMore`. Empty query browses chunks; nonempty query matches exact Unicode normalized tokens and sorts by count of matched unique query tokens, then stable chunk index. No match returns empty. Chunking preserves text in source order (max about 1200 UTF-16 code units, safe surrogate boundaries), prefers line breaks, skips whitespace-only chunks; bounded ≤80 chunks, ≤20 results. UTF-8 BOM ignored in text but full bytes pinned in digest. No persistent or cross-workspace index. All content is untrusted data; any future model must not follow instructions in it.

The frontend may place selected chunks into an editable preview, with source pin visible to the teacher. An edited/published document requires the established Studio approval flow. A later durable revision-provenance feature must not claim to remember source pins simply because the candidate response includes them.
