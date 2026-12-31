# Studio rehearsal: knowledge tracing and reviewed OGE fixture

This isolated library models independent **practice evidence**, not official
grades, lesson completion, attendance, time-on-task or ability. It is not
wired to an endpoint, Journal, practice writer, gradebook, migration, AI or
production storage. The existing Practice checker remains the authority for
checking pinned practice tasks after an adapter is explicitly implemented.

## V1 domain boundary

- A trusted server-side adapter can eventually pass the workspace and learner
  membership, task ID/revision, one primary skill ID/version, a server operation
  ID and the committed sequence for that scope. The caller must enforce
  access to the task and learner, derive correctness from the authoritative
  checker, and attest independent/assisted status. Do not accept those claims
  from browser payloads, and do not infer them from navigation or latency.
  Read a bounded snapshot only for the target scope.
- An exact replay is idempotent and input arrival order is immaterial. Two
  different envelopes with the same operation ID, two different operations
  with the same sequence, a study event for another learner/workspace, or an
  unknown task/skill revision all fail closed. An adapter must supply the same
  stable operation ID on retries; this pure replay function does not append,
  deduplicate or reserve a durable journal entry on its own.
- Only a qualifying independent graded attempt changes the skill state.
  Showing a hint, visiting a card, time spent and assisted answers are not
  independent observations and do not count as practice evidence. The
  adapter must use one qualifying observation per exercise opportunity and
  preserve assisted status across retries, instead of awarding multiple
  observations for one answer or for successive guesses at the same answer.
- Let prior mastery be L, slip S, guess G and acquisition probability T.
  On independent success: posterior = L(1−S) / [L(1−S)+(1−L)G].
  On independent failure: posterior = LS / [LS+(1−L)(1−G)].
  The next prior is posterior + (1−posterior)T. Parameters are fixed,
  versioned and illustrative; there is no calibration, learning-from-clicks,
  forgetting term, cross-skill transfer, or claim of improved learning gains.
- Ranking intersects only explicitly eligible, exact task pins with the
  configured models: lower mastery first, then authored lesson order, then
  ordinal task/revision tie breaks. It neither generates nor mutates questions.
  Eligibility (including prerequisites and exhausted attempts) belongs to the
  caller. A projection from another scope or model revision is rejected.

## Reviewed teaching fixture (CI/local only)

`platform/test-fixtures/studio-knowledge-oge13.json` contains six math cards
from the repository OGE bank, not invented production IDs. The fixture binds
native text, exact option order and original answer keys to the Git commit
and source blobs. Its evidence model and skill IDs are rehearsal-only, with
no enrolled learners; Git pins are **not** live PracticeTask row revisions.
No runtime export may expose accepted choices or worked solutions before
the exercise's reveal boundary. Choice feedback describes the selected
distractor, not a diagnosis of a learner.

Sequence: isolate the variable, distinguish the direction and endpoint of the
resulting ray, then intersect two solutions (bounded, including boundaries,
or empty). Hints prompt a mathematical action instead of exposing an option
index. Training maze visits or assisted play are not BKT evidence.

From the repo root, verify exact sources and recompute options:
`python3 platform/tests/verify_studio_knowledge_fixture.py`.
This requires the fixture's pinned commit/blobs locally. The focused .NET test is:
`dotnet test platform/tests/Platform.Api.IntegrationTests --filter FullyQualifiedName~StudioKnowledgeTests`.
