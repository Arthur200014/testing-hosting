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
