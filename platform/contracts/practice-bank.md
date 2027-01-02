# Practice catalog: operator and client contract

This is a workspace-private catalog used by authenticated teacher and student
cabinets. It does not write official grades or assignments. It is not a new
service, public asset host, bucket, or database.

The conversion package is external to Git. Publish reviewed, authorized
content only, via an immutable version-1 JSON manifest and its relative
PNG/JPEG files; no HTML, scripts, credentials or remote source URL fetching.
The operator validates assets (SHA-256, type, length, safe file paths), all
references and identifiers. Unsupported/unreviewed records stay quarantined.
Quarantine counts are not imported as tasks.

For a PDF lacking upstream item identity, a reviewed occurrence may use an
explicit internal `pdf:<sha256>:<ordinal>` identifier with the actual catalog
URL; it is **not** a source-site task identifier or cross-file deduplication
key. The sentinel bank ID `bank-not-verified` must be the only membership,
with title «Банк не установлен (PDF)», exact source URL and no year. Never
infer actual bank membership or difficulty. Machine-verified records carry
the PDF hash, ordinal, distinct extractor/verifier, exact canonical input
record digest, actual private verification-report digest, and six completed
checks (statement, solution, answer, math, figures, reading order).
The operator must retain and independently verify the report bytes before
conversion. The converter and importer enforce evidence shape and binding,
not mathematical correctness; unresolved records remain quarantined.


* `dotnet Platform.Api.dll --practice-import-plan /private/package/manifest.json`
  validates and summarizes locally; never connects to DB/S3.
* Apply is an explicit primary-site operator operation after migration and
  approval of available private-bucket capacity:
  `dotnet Platform.Api.dll --practice-import-apply /private/package/manifest.json <workspace-guid> <max-asset-bytes>`.
  It fails closed unless environment, primary origin, configured workspace,
  migration and private storage match. Supply capacity from the actual
  existing allocation, not an arbitrary number; this command creates no services.
  Keep original manifest and files private for exact retry.
* The primary workspace owner may also use Practice → Import materials with
  a private ZIP containing exactly manifest.json and referenced
  assets/<sha256>.(png|jpg). The owner session performs an explicit read-only
  plan and applies only the identical archive with a short-lived receipt
  bound to the workspace/member and manifest digest. Same-origin bearer and
  current owner authorization are rechecked. Limits: 8 MiB ZIP, 24 MiB
  expanded, 512 entries, 1 MiB asset bytes per import, 64 MiB cumulative
  unique practice asset bytes within the existing primary workspace allocation.
  Plan includes current, new unique, projected and remaining cumulative bytes,
  plus whether the package fits. This is read-only and advisory: apply atomically
  rechecks the budget under the catalog lock before storage writes. Exact
  committed retries remain valid even if the cumulative budget is exhausted. No external URL fetch, bucket
  creation, arbitrary tenant ID, or raw source uploads. Existing S3 capacity
  must be sufficient.
* An individually reviewed occurrence from an authorized solution-variant PDF
  may use the internal `pdf:<sha256>:<ordinal>` identifier with the exact source
  `https://bank-zadach.ru/variant/<lowercase-uuid>/pdf/solutions`. It must be
  machine-verified with matching PDF digest/ordinal, distinct extractor and verifier,
  canonical record and actual verification report digests, and six true review gates.
  No alternate hostname, port, userinfo, query, fragment, encoded path, arbitrary PDF
  URL or human-only variant assertion is accepted. Catalog `/tasks/` rules are unchanged.
  Variant occurrence provenance is not an upstream individual task ID or evidence of
  bank membership; use unknown-bank attribution for non-catalog occurrences.
* Individually reviewed static solution-PDF occurrences can use the exact
  source page `https://bank-zadach.ru/variants` only with provider
  `bank-zadach-pdf`, a machine-verified PDF digest/ordinal identity and all six
  review gates, plus paired evidence `staticCollectionId` and `staticSourceKey`:
  `bank-zadach-static-100-parameters` / `param001`…`param020`, or
  `bank-zadach-static-trigonometry-intensive` / `trig001`…`trig006`.
  These describe the observed static collection and receipt key, not individual
  provider task UUIDs or task-card bank badges. No alternate URL/path/query or
  static evidence attached to a different source URL is accepted.
* An exact snapshot retry is idempotent. A changed snapshot receives a new ID.
  Stable workspace/provider/source identifiers remain unchanged; changed tasks
  get immutable new revisions. Imported variants and skills preserve the
  original pinned task revisions; conflicts with already-imported variants or
  skills are rejected rather than silently overwrite historical content.
* A variant may either contain legacy ordered `taskSourceIds` (all IDs resolve
  under the import's provider) or ordered `taskRefs` with objects exactly
  `{"provider":"bank-zadach","sourceId":"…"}`. The two representations are
  mutually exclusive. Explicit identifiers follow the offline export grammar
  (ASCII alphanumeric start; subsequent alphanumerics, `._:/-`; no `..`;
  provider at most 100, source ID at most 256 characters). Each exact pair
  must be unique, 1–500 per variant. References are not permission to fetch
  external data: the authorized import resolves the latest task revision by the
  exact pair in its own workspace under the catalog transaction lock, with the
  same primary exam and subject; missing or cross-track pins reject the entire
  import. Existing variants keep their immutable ordered revision pins.
  Explicit TAS-authored training variants may omit sourceUrl rather than claim
  an upstream source URL. The offline converter validates local records and
  reference structure; references to earlier snapshots are validated at import.
* S3 private asset keys are derived exclusively from workspace and SHA-256 as
  `primary/v1/{workspace:N}/practice/{sha256}`, a disjoint branch of the configured
  private primary workspace prefix, not supplied paths. Assets are validated/verified before DB commit. Failure can
  leave unreachable immutable S3 content, which exact retry can verify and
  claim; no blind deletion/overwrite is performed.
  A deployment changing the original, unaccepted `practice/v1/{workspace}/{sha256}`
  namespace must first confirm that the target workspace has zero PracticeAssets
  rows. If any prior asset metadata exists, stop and perform an explicit verified
  migration; do not silently change historical storage bindings. A failed earlier
  import may have left unreferenced immutable objects; do not delete them blindly.
  The owner importer can classify a provider creation or verification failure as
  WRITE_ACCESS_DENIED, SIGNATURE_REJECTED, READ_ACCESS_DENIED, TIMEOUT,
  INTEGRITY or OTHER (prefix `PRACTICE_IMPORT_PRIVATE_STORE_`, HTTP 503).
  No provider message, key, credential, bucket or request ID is returned.

All routes are role/policy-bound under `/api/v1/{teacher|student}/practice/`:

- `GET catalog`: tracks, banks, taxonomy, difficulties, variant collections,
  skill categories. Counts refer to distinct current tasks. Optional repeated
  `bankIds` query values (or legacy `bankId`) scope topic counts, difficulties
  and imported variant collections; full track and bank choices stay visible.
- `GET tasks`: exam, subject, number, topic, subtopic, bankId, bankIds, difficulty,
  search, offset, limit. `GET tasks/{id}?revision=` loads a pinned
  task revision. Ordinary task views expose no solutions or accepted answers.
- `GET tasks/{id}/solution?revision=` explicitly reveals the solution/answer.
  `POST tasks/{id}/check` with {revision,answer} checks exact/choice strings
  (1000 UTF-16 code units). Exact ЕГЭ Russian language answers compare NFC
  case-insensitively; interior spaces and spelling (including ё/е) stay distinct.
  Other exact/choice checks retain case-sensitive comparison. Manual answers
  allow 8000 code units and line breaks but receive no automatic score. The
  bounded JSON body limit for this check alone is 64 KiB. The legacy check itself still persists no attempt or grade. The student attempt
  endpoints below use the same checker. This is self-practice, not high-stakes exam security.
- `GET tasks/{id}/assets/{sha256}?revision=`, and
  `GET skills/{id}/assets/{sha256}`: private same-workspace image access by
  relational reference; authorization rechecked after storage read.
- `GET variants`: exam, subject, bankId, bankIds, collectionId, difficulty, search,
  offset, limit; imported variants plus actor-owned variants only.
  `GET variants/{id}`: ordered revision pins.
  `POST variants`: client-supplied UUID id, title, exam, subject,
  optional bankId/bankIds (JSON string array)/difficulty/minutes, selections [{number,topic?,subtopic?,count}].
  For all these endpoints repeated query values `bankIds=A&bankIds=B` or
  the JSON list are OR'ed together with the legacy scalar; selected banks
  remain AND'ed with existing taxonomy, track, difficulty, and search filters.
  Omission means all; a legacy empty scalar also means all. No blank/control
  values, at most 50 supplied IDs (120 characters each); trim, deduplicate and
  sort ordinally. Unknown IDs never broaden the filter. Membership uses the
  selected immutable revision. A generated multi-bank variant retains exact
  ordered pins and a null scalar bankId; personal variants without scalar
  provenance are searchable by their pinned tasks' bank memberships. Array
  selection order and duplicate IDs do not change the normalized retry digest.
  An unqualified ОГЭ Mathematics selection of exactly one task per number 1–5
  is one practical block. All five pins come from one complete current stimulus
  group scoped to one provider, after applying bank/difficulty filters in the workspace. Each member must belong to at least one selected bank; other families cannot supply missing members. A missing
  eligible group returns `insufficient_stimulus_group` (409) before writing;
  other selections and custom partial practice retain their existing behaviour.
  Distinct tasks, exact quota or conflict, max 50 generated tasks, immutable
  pinned order, exact-request retry.
- `GET skills`: exam, subject, category, search, offset, limit;
  `GET skills/{id}`: theory blocks and pinned tasks. Trainer references
  preserve provenance, not executable third-party content.

Manifest/source package is produced separately by the converter. A lack of
reviewed input yields an honestly empty catalog; no synthetic content is
published to the working site.

Theory-only skills may use an empty task list when the theory itself is
nonempty. Source-converted skills retain their verified provenance; TAS-authored
teaching material is identified separately. Browser trainers generate original
TAS exercises, not a purported copy of a fixed third-party exercise dataset.
All eight trainer families have topic/method modes, local self-checking and
an explanation. The interactive modes include a keyboard-accessible unit circle, guided interval sign steps, rationalization transformations and exact sections of five polyhedron types with selectable vertices. Long imported skill theory uses the same bounded 1024-block admission limit as the server. Mental arithmetic supports bounded rounds or free practice
and an optional device-local resume scoped to the signed-in opaque account;
unscoped legacy storage is never read or migrated. No official grade or
assignment writes are made by these trainers. The independent practice module
remains lazy for both roles and retains a bounded 150,000-byte admission cap
to accommodate the mathematical generators and diagrams; other asset caps
and exact digest checks are unchanged.

The standard profile mathematics constructor retains 19 positions. The separately identified
Ященко 2027 study collection has 20 positions and must not be mixed into the standard
numbering; its full preset is a collection practice variant, not an official exam.

### TAS-authored skill practice bundles
Owner import may add a variant using provider tas-original, exact sourceId and collectionId equal to tas-skill-practice: followed by SHA-256 of UTF-8 skillRef.provider + newline + skillRef.sourceId, and collectionTitle Практика TAS по навыку. Explicit skillRef identifies an existing same-workspace, same-primary-track skill; taskRefs provides 1–10 distinct qualified tasks. This is separate authored practice, not the original skill's exercises. No sourceUrl, bankId, year, difficulty or minutes; immutable pins and one bundle per skill. Reserved source/collection prefix cannot be used with any other representation. General variant lists and catalog collections exclude this prefix; authorized detail by exact ID remains supported. Skill detail adds separate practiceTasks, which does not replace original skill tasks or mutate the source skill.

### Download-only practice data attachments

The existing practice asset identity, revision and workspace scope also support a single explicit `attachment` block with a content-addressed asset ID and safe display name ending in `.txt`. The current supported evidence-backed file format is UTF-8 `text/plain` with a 1 MiB per-file limit and no binary control characters. The existing owner ZIP uses `assets/<sha256>.txt`; image blocks and attachments must reference matching MIME classes. Attachment downloads are lazy, authenticated, no-store, exact revision/hash verified, and always download rather than render as HTML or execute. The existing private S3 namespace and cumulative budget remain unchanged. Other file formats require an explicit validated extension, not URL or executable content embedding. Multi-number exact answers preserve order and use the explicitly stated answer separator; manual responses remain manual.


### Student-only independent practice history

Student cabinet routes under `/api/v1/student/practice/attempts` store private
practice attempts in PostgreSQL, separately from official homework/grades.
The workspace, student and membership come only from the authenticated learner;
teachers and other learners cannot read or change these records.

* `POST /attempts` accepts a stable client UUID `id`, a title, optional
  `minutes`, optional `variantId` and an ordered `tasks` list of exact
  `{id,revision,placementId?}` pins. The server verifies all pins in this
  workspace. Supplied variant IDs must be public imports or the learner's own
  variants; their exact pin order, title and minutes are authoritative.
  Equal start retries return the existing attempt; conflicting ID reuse is 409.
* `GET /attempts?offset=0&limit=30` returns summaries, total, offset and limit;
  `GET /attempts/{id}` returns ordered pins and private draft/check state.
  Detail includes title, minutes, current zero-based index, version, status
  (in_progress/completed), creation/update/completion timestamps, answers keyed
  by zero-based position, and result counts total/answered/correct/incorrect/
  manual/unchecked. Unchecked counts nonblank but ungraded answers; blanks
  are total minus answered. No accepted-answer keys or solutions are included.
* `POST /attempts/{id}/save` accepts {version,index,position?,answer?,rows?,check?}.
  Omit position and answer/rows for navigation; otherwise supply the draft
  matching the pinned task's answer kind. Blank or incomplete drafts are
  stored without checking. An actual edit clears stale feedback; an unchanged
  draft preserves feedback. The existing server checker, including placement,
  decimal, ordered-table and active homework/Studio reveal safeguards, is
  reused under the same learner study fence. All mutations return full detail.
  Version changes are atomic; the identical immediately preceding save can be
  retried, and other stale writes fail 409 attempt_version_conflict.
* `POST /attempts/{id}/finish` accepts {version}. It checks valid nonblank
  unchecked answers with the same server checker, keeps manual work unscored,
  leaves blanks, incomplete tables and protected work without newly revealed
  feedback, and stores the final state exactly once. Completed attempts
  reject edits; repeated finish requests return the same completed state.
  Timers are advisory; the original server createdAt and minutes let the client
  resume the timer rather than resetting it.
* Bounds: 500 pinned tasks per attempt, 2,000 attempts and 20,000 pinned items per
  learner, 100 history summaries per page, 128 KiB create and 64 KiB save body.
  A catalog purge is blocked when it would remove referenced attempt pins; no
  silent cascade or official-grade side effects. Existing task/asset binding and
  normal read authorization remain unchanged.
