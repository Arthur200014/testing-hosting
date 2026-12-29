# Practice bank: offline conversion and review

These commands process a **private, authorized export**; they do not access the provider, make requests, run code from a provider, import into the live database, or publish any third-party content. Use a private work directory outside the repository. Never commit PDFs, provider records, figures, review notes, generated manifests or credentials.

## PDF review (profile for the verified numbered, typeset export)

Requires Python 3 and PyMuPDF (`fitz`). Example:

```sh
python3 inspect_pdf.py --pdf /private/catalog.pdf \
  --source-url https://example.invalid/tasks/catalog --expected 30 \
  --output /private/review
```

The inspector preserves exact PDF locators (SHA-256, page/coordinates, ordinal, spans, font) and segments candidate statement, solution and answer sections. It extracts bounded raster candidates for detected diagram clusters; complete pages are not treated as task images. All results are explicitly review-only. A PDF ordinal is **not** a source ID, and order can differ between catalog and export. The profile does not infer a provider ID, bank membership, difficulty, variant membership, mathematical equivalence or missing alternative solution. Review every condition/solution, formula (superscripts, fractions, roots, signs and glyphs), answer, diagram, classification and exact source identity against the original. Unsupported or incomplete data stays in review. Repeated source IDs may occur across categories.

## Source-bank preflight (all ЕГЭ/ОГЭ subjects)

Use the actual authorized catalog, without assuming that PDF numbering follows the
visible card order. Keep the following in a **private evidence directory** (not
in Git and not as public task text):

1. **Capture/export receipt:** exam, subject, exact topic URL and selected filter
   URL, literal selected bank label, observed task/card count, sort order, UTC
   timestamp, PDF options, SHA-256 of original bytes and independently counted
   printed occurrences. Retain the raw PDF, a capture of the selected filter,
   and source-side visible card UUID/href/badge where available. A PDF alone
   does not establish a bank label; missing attribution stays unknown.
2. **Occurrence evidence:** original PDF digest/page/ordinal/semantic condition,
   answer kind and exact answer, ordered solution, figure/attachment labels and
   digests, exam/number/topic classification, and an independent reviewer.
   Match the complete content, not ordinal position, answer alone or similar
   wording. Multiple indistinguishable candidates remain in review. For grouped
   tasks retain the original stimulus and exact group position.
3. **Reconcile with the owner's current audit:** exact provider/source identity
   or independently reviewed alias, existing immutable task ID, latest revision
   and digest. A known existing PDF occurrence retains its original
   `pdf:<sha256>:<ordinal>` identity even if a UUID has now been observed.
   Confirm that the task is absent before using `insertOnly: true` for new
   tasks. Never insert an existing occurrence under a different provider/ID.
4. **Combine bank memberships before sealing the record hash:** one task may
   belong to several confirmed banks. Union exact
   `(bankId, title, sourceRef, year)` observations without guessing a title,
   year or filter association. Keep each provenance sourceRef. A canonical
   unfiltered catalog URL remains the existing PDF task's sourceUrl; the
   independently observed filtered URL belongs to the confirmed membership's
   sourceRef. Do not mix the unknown sentinel with confirmed memberships;
   unresolved conflicting observations are quarantined. Apply the review hash
   only after final membership/classification union.
5. **Produce separate queues:** existing task with newly proven metadata →
   metadata-only CAS operator (copies the current revision, keeps original
   task ID/content and historical variant/homework/attempt pins); truly absent
   verified task → insert-only package; unknown source → explicit legitimate
   unknown membership if all content is reviewed; ambiguous or unsupported →
   hold. Keep counts of seen, exported, exact matched, confirmed, unknown,
   conflicting and missing separately. Compare the planned membership union
   against all current confirmed memberships; no ordinary content import may
   silently drop one. The owner plan checks this before issuing a new token,
   and apply checks again under the catalog lock.
6. Retain a separately hashed private evidence sidecar/receipt even after
   successful conversion. Optional input `originEvidence` is bounded locator
   validation, not a persisted raw audit archive. Never commit provider PDFs,
   task exports, images, actual answers or credentials.

The workflow is subject-neutral. Do not rebuild the catalog, copy results,
   alter existing IDs, or replace current content merely to fix missing bank
   metadata.

## Structured import package

Requires Python 3; Pillow is needed when accepting PNG/JPEG assets. Prepare an independently reviewed private JSON input. A neutral small schema example (not a provider record):

```json
{
  "schemaVersion": 1,
  "source": {"provider": "example", "snapshotId": "review-001"},
  "assetMap": {},
  "tasks": [{
    "sourceId": "exact-provider-id",
    "sourceUrl": "https://example.invalid/tasks/example",
    "exam": "ЕГЭ", "subject": "Математика", "number": 6,
    "topic": "Уравнения", "subtopic": "Пример",
    "memberships": [{"bankId":"example-bank","title":"Пример"}],
    "statement": [
      {"type":"text","text":"Решите уравнение."},
      {"type":"math","latex":"x+11=17","display":true}
    ],
    "answer":{"kind":"exact","accepted":["6"]},
    "solutions":[{"title":"Решение","blocks":[{"type":"math","latex":"x=6","display":true}]}],
    "reviewStatus":"human-reviewed"
  }],
  "variants": [],
  "skills": []
}
```

If an authorized PDF has no upstream task ID, a verified occurrence may use
the explicitly internal `pdf:<sha256>:<ordinal>` ID and actual catalog URL.
For unknown bank attribution use only `bank-not-verified`, the title
«Банк не установлен (PDF)», and sourceRef equal to sourceUrl (no year).
Do not conflate this with an upstream UUID or deduplication across exports.
For `machine-verified` supply `reviewEvidence` with `pdfSha256`, `ordinal`,
distinct `extractor` and `verifier`, `recordSha256` (canonical input
excluding reviewStatus and reviewEvidence), `verificationReportSha256`
(actual private report), and checks for statement, solution, answer, math,
figures and readingOrder all true. Independently validate the report before
conversion; assertions without evidence never make a record reviewed.
Tasks may have `familyId`, `difficulty`, `classifications` (array of the same exam, subject, number, topic, subtopic fields), and paired `stimulusId` / `position` for a shared OGE story. The same reviewed stimulus blocks should be included in each grouped statement. `originEvidence` is a private bounded locator. For closed-answer tasks, preserve exact answer strings; a manual answer is not guessed or automatically scored. Solutions remain a separate ordered set. Source membership may include `year` and `sourceRef`.

Image blocks in input use `{"type":"image","assetRef":"exact-figure-key","alt":"description"}`; `assetMap` maps the key to `{"file":"relative.png","mediaType":"image/png","sha256":"optional exact digest","bytes":123}`. Verify original figure labels and remove source visual styling only where it does not change mathematical meaning. SVG, remote loading, oversized (>5 MiB), wrong-hash or invalid image assets are rejected. PNG/JPEG remain the only image formats in this contract. Explicit task-file attachments are not images. Use `{"type":"attachment","assetRef":"task-data-key","alt":"17.txt"}` and map the exact exported reference to `{"file":"17.txt","mediaType":"text/plain","sha256":"<verified exact digest>","bytes":123}`. The private file must be valid UTF-8 no larger than 1 MiB, without C0 or C1 controls except tabs/CR/LF. The visible name is ASCII, starting with an alphanumeric character and ending in `.txt`; no paths, double dots, or whitespace before the extension. The converter emits only `assets/<sha256>.txt`; the common owner ZIP remains limited to 1 MiB total asset bytes. The authenticated endpoint serves attachment bytes with `Content-Disposition: attachment`, never as inline HTML or executable content. Use explicit ordered answer strings for multi-number exact answers; never accept an unverified delimiter or reordered values. Math is stored as exact reviewed LaTeX, and display style is separate. Semantic HTML may be normalized only when available in an authorized structured export, preserving KaTeX annotation; ambiguity fails closed.

Variants reference ordered `taskSourceIds` with their own exact source ID/URL, title, exam, subject, optional bank, year, difficulty, minutes, collection ID and collection title. Skills reference exact task IDs and separately hold reviewed theory blocks, category, exam, subject, title, exact source URL and optional trainer reference. No placeholders substitute missing source tasks.

```sh
python3 convert.py --input /private/reviewed.json \
  --asset-dir /private/figures --output /private/package
python3 -m unittest -q test_convert.py
```

The new output directory is private and created atomically, never overwritten. The package contains validated `manifest.json`, content-addressed PNG/JPEG paths, count totals and a quarantine list that does not contain copyrighted material. The output manifest keeps exact source IDs, classifications, answer types, block order and bank membership; identical source IDs with conflicting content or malformed duplicates fail closed. Quarantined records and dependent references are never accepted. Exit 2 means the output exists but review is still required; do not treat it as complete. No command in this directory performs a database or S3 write.
