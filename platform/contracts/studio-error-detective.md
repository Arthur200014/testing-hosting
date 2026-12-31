# Studio formative mechanic: Error Detective (isolated V1 domain)

This is the second own mechanic, not a reskinned answer quiz. The learner
must (1) identify the false mathematical line, (2) explain the kind of
error, (3) build an equivalent replacement from ordered mathematical
tokens, and only then (4) study the proof and visit the next case.

**Not yet wired into StudioGameRegistry or the editor, renderer, game
endpoint, room, storage, Journal or BKT.** No official marks, production
resources, AI calls or database changes. Use the existing authoritative
game transport after a coordinated integration; the current replay accepts
only an explicitly supplied, immutable private definition and trusted
ordered history. The caller must enforce existing workspace/student/
publication/revision scope and validate strict command JSON before replay.

## Domain contract

`Studio/Mechanics/StudioErrorDetective.cs` defines the typed private
`StudioDetectiveDefinition` (public authoring cues + private rubrics) and
the student-only `StudioDetectiveState`. V1 validates case count (1–8),
unique IDs and option labels, bounded plain mathematical text, and every
private reference. It deliberately does not solve arbitrary equations or
prove that an arbitrary authored replacement is correct; methodological
admission must independently verify each case and alternatives.

Commands use the unique operation UUID and exact case ID; only these forms
are supported:

- `find` + a known draft step choice; an incorrect selection leaves the phase unchanged.
- `classify` + a known misconception choice; wrong types remain on the phase.
- `repair` + an ordered array of mathematical token IDs. It must match one
  vetted correct sequence; equivalent orders, where reviewed, are separate
  accepted sequences. Unlisted, repeated or missing tokens are not admitted.
  Admitted but mathematically wrong sequences do not advance the case.
- `hint` without payload, available only during the three active phases.
- `continue` without payload, admitted only after the learner completes
  all three mathematical stages and receives the worked explanation.

Replay is deterministic and bounded to 80 input commands. Exact duplicate
operation payloads (including the token sequence by value) are inert even
after a phase/case transition. A reused operation UUID with different
payload, an unknown case, premature continue or foreign phase is rejected.
There is no random state, generated problem, or score.

Only current-phase choices/tokens, earned feedback and a final explanation
are projected to the student. The future repair prompt, correct step and
type are not exposed upfront; the teacher rubric, alternate corrections and
unearned explanation fields never enter the student projection. This is a structural
guarantee; authored hints and labels still need a separate pedagogical review. Mistake and hint
counts are local formative progress only and are **not** assessment or
independent BKT evidence.

## Verified rehearsal

`platform/test-fixtures/studio-error-detective-oge.json` contains four
source-pinned OGE cards (13.1, 8.3, 9.10, 13.3.2). The math conditions are
from the repository's original bank and reviewed native edition; new draft
steps, three types, token pools, hints and solutions are authored for this
exercise. Each card has one false mathematical line and other assertions
independently true for the original problem (including explicitly labeled
substitution checks). The six accepted repair orders were verified
separately. Fixture publication and live PracticeTask identity mapping are
not implied.

From a checkout with the fixture's pinned commit/blobs:
`python3 platform/tests/verify_studio_error_detective_fixture.py`.
This recomputes results with exact arithmetic, not just remembered keys;
it verifies the 16 draft statements and finds every accepted ordered repair
within each fixed exercise. The domain tests consume the same CI-only fixture:
`dotnet test platform/tests/Platform.Api.IntegrationTests --filter FullyQualifiedName~StudioErrorDetectiveTests`.
