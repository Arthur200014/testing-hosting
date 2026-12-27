# Native homework: read-only mathematics bank coverage

This diagnostic answers what is actually present in a TAS practice-bank snapshot.
It does not assign a homework, grade a pupil, import data, call a provider, query
production by itself, or attest FIPI/official exam score coverage. It is an
operator-run audit, not a feature in the student cabinet.

## Run

Use PostgreSQL 17 (the current local integration-test engine) or a compatible
version with the existing Practice tables. Supply an authorized disposable or
sanitized staging snapshot and a read-only database role. Do not copy connection
credentials to the repository. Set the normal libpq host/port/user via the
operator's shell, service file, or .pgpass. No password is passed in the wrapper
command. The wrapper requires an explicit database name and workspace UUID:

```sh
export TAS_AUDIT_DB='tas_disposable_snapshot'
export TAS_AUDIT_WORKSPACE='<authorized workspace UUID>'
# Set PGHOST/PGPORT/PGUSER for your local disposable instance as needed.
sh platform/scripts/audit-native-homework-bank.sh > coverage.csv
```

The example is intentionally not a usable production address or credential.
Keep the CSV in the authorized operator context. It has only counts and
taxonomic dimensions (exam, number, topic, subtopic, difficulty, answer kind).
It never returns workspace/task/source/provider/family/stimulus/asset IDs, URLs,
raw statement text, private keys/answers, solution text, or student submissions.
The command uses `psql -X`, `ON_ERROR_STOP`, `BEGIN ISOLATION LEVEL REPEATABLE READ
READ ONLY`, bounded statement/lock timeouts and `ROLLBACK`. It performs no
DDL, temp-table creation, writes or external calls. A missing workspace parameter
or SQL/connection failure results in an error; do not treat an empty workspace
as proof that the intended snapshot was selected.

Direct SQL use is also possible by the operator against the explicitly selected
database, e.g. `psql -X -q --csv --dbname=tas_disposable_snapshot
-v workspace_id=... -f platform/scripts/native-homework-bank-coverage.sql`.
The shell wrapper is preferable because it requires the explicit operator
parameters. Do not run against production without a separate authorized
read-only inspection plan.

## Meaning of the report

Each CSV row has section, exam, number (nullable), and a JSON object of aggregate
metrics. All snapshots are latest revisions only, scoped to one workspace.
Supported exact canonical tracks are ОГЭ (25 positions), ЕГЭ profile (19),
ЕГЭ base (21), and the distinct profile Ященко 2027 collection (20), synchronized
with the repository's `practice-presets.ts` and `StructuredHomeworkSelection`.
These are source-catalog number ranges, not exam maximum points. МЦКО is
excluded; unqualified ЕГЭ is not a canonical mathematics track.

- `01_track_summary`: expected, present, missing and out-of-range numbers,
  canonical task count and number of positions with an answer metadata match.
  A position is present even when its only task lacks an answer row.
- `02_number_coverage`: all expected numbers, including true zero rows, plus
  unexpected canonical numbers. Counts four answer kinds, missing keys,
  unsupported/mismatched kind, nonempty solution arrays, distinct topic/subtopic
  pairs and families (IDs not exported), missing families, nonempty source IDs
  and distinct provider/source pairs, nonempty source URLs, bank links, asset
  link registrations. The difference between source ID rows and distinct
  provider/source pairs is only a potential duplicate signal; matching content
  across different source IDs is not detected.
- `03_prototype_breakdown`: aggregate taxonomy (topic/subtopic), difficulty
  and answer kind distribution, with answer/solution presence and family count.
  A family count per subgroup is not additive across subgroup rows. A taxonomy
  label is source taxonomy, not proof of a pedagogically distinct prototype.
- `04_alias_only`: classification tuples different from canonical
  exam/number/topic/subtopic. Counts distinct tasks *per tuple*, and separates
  cross-track/number matches from taxonomy-only aliases. Canonical unsupported
  tracks (e.g. ambiguous ЕГЭ) are counted if aliased into a supported track;
  МЦКО is excluded even from that source population. These rows do not fill
  canonical native-homework coverage. Counts across tuples can overlap.
- `05_oge_group_integrity`: provider-qualified current stimulus families for
  №1–5. Complete means exactly five members, distinct numbers 1 through 5,
  position equal to number for every member; extra rows in a group count as
  malformed. Missing provider/stimulus tasks have a separate count. The group
  count with answer metadata requires all five answer rows and matching kinds.

## Limits

Answer metadata agrees if the private JSON is an object with a matching,
supported kind. This is **not** a full `StructuredHomeworkScoring` validation,
proof that a table rubric is structurally correct, or official partial-credit
criteria. Manual keys can be placeholders; solution presence means a nonempty
array, not a verified worked solution. Asset registration proves only metadata,
not object bytes, content renderability or checksum. Some tasks correctly have
no visual assets. If an imported PDF is missing portions, no aggregate can
discover tasks that never entered the bank. Compare the canonical counts against
the separately verified import manifests/source index and inspect representative
real source tasks in a disposable environment. Do not count aliases as new tasks,
or compare weighted practice percentage to official primary/test score.

Recommended follow-up: validate all private keys server-side with the existing
scorer in a local snapshot without outputting values; sample a real exact,
choice, ordered-table and manual task per available track, including one complete
OGE 1–5 set, through the real teacher assign → student submit → teacher review
flow on the disposable database. Confirm zero, partial points and ungraded
null semantics; verify figure rendering/asset bytes via authorized local object
store. Do not call a remote AI provider.

## Regression checklist (disposable/synthetic DB only)

1. Empty workspace: four track-summary rows; 85 expected numbers total
   (25+19+21+20), all zero, zero groups; no МЦКО rows.
2. Seed one latest task and an older revision for it; count only the latest
   revision/key/asset links. Seed another workspace; that tenant must contribute
   zero. Include an unsupported canonical МЦКО task and alias from it: neither
   appears.
3. Seed each answer kind, an absent answer and a mismatched kind; verify count
   equations in each number row, including answer_rows + missing_answer_rows =
   task_count and answer_kind_agrees + answer_kind_mismatch = answer_rows.
4. Add an alternative classification for an existing task into a different
   number and/or supported track; it appears only in alias counts, not canonical
   target counts. Add a taxonomy-only alias; no extra task in number coverage.
5. Seed two sets with the same stimulus string from different providers,
   one complete and one four-member; show separate groups. Add an overfull group,
   duplicate number/position and absent stimulus; all excluded from complete.
   A valid group with a missing private answer is complete but not
   complete_groups_with_answer_metadata.
6. Verify exported CSV includes neither fixture source IDs, provider names,
   family IDs, secret answer/solution strings, nor asset IDs. Failure/invalid
   workspace UUID must exit nonzero. Inspect database before/after; counts and
   records unchanged.

This is a static diagnostic and regression plan; no production data audit is
asserted. Run the exact script against a disposable migrated snapshot before
using the output as evidence.
