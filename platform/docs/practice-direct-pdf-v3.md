# Direct PDF source card proof v3

An explicit opt-in proof for an original PDF occurrence whose actual separately observed selected heading differs from the broad catalogue topic, or whose source card has several independently observed visible bank badges. It does not repair taxonomy, reconstruct missing tasks or accept changed source exports. Existing v1/v2/filtered/homogeneous proof contracts remain unchanged.

The exact original PDF bytes and SHA/ordinal, provider and stable existing task ID, original source page, actual observed UUID/card URL, raw card capture hash and independently reviewed condition/answer/solution/figure equivalence remain required. Re-exported PDF SHA must equal the original existing source ID; no current-export fallback. The source exam/subject/number/subtopic must equal the reviewed current taxonomy. The exact current private statement, answer, solutions, all classifications, assets and family/stimulus/source URL must match inside the existing workspace catalog lock, under expected revision/digest CAS.

The v3 descriptor includes the literal `RawTopic`, optional literal `ObservedSourceHeading`, and explicit `HeadingMode`. In `selected-heading` mode only a separate actually observed raw heading can equal the exact existing task topic while the broad raw topic differs; in `exact-topic` mode the raw topic equals the existing one and the observed heading is absent or identical. Both raw values are retained in review and returned receipt evidence; neither is rewritten. Raw observed UTC must exactly match the proof observation time.

`BadgeEncoding = visible-sibling-span-pipe-v1` denotes the actual reviewed source capture of each separately visible card-header sibling span, with nonempty literal labels encoded by joining those distinct span texts using a pipe separator. This is not a generic operation that splits arbitrary labels, dates, title strings or inferred variant provenance. Reviewers attest this capture method and the separately observed literal token sequence; the server checks that exact original raw encoded string equals the byte-for-byte ordered token join and checks directly captured badge arrays if present. Two different independent reviewers and explicit source-heading and separate-observed-badges checks are mandatory. No cryptographic authentication of the source web application is claimed.

All observed literal labels must map atomically one-to-one to unique existing canonical bank IDs with exactly matching titles. Partial sets, duplicate tokens or IDs, unexplained labels, unknown/variant-only labels, МЦКО, conflicting captured source scope or different observed UUIDs for the same task are rejected. Raw dated labels remain literal; date/year cannot be independently inferred or added by this proof. If a canonical existing title is absent, quarantine the complete set for actual verified bank creation; do not silently relabel or accept a subset. Previous confirmed memberships are preserved; later confirmed observations of the same original UUID can add memberships without removing old ones.

The original raw capture and review hashes plus explicit source topic/selected heading/badge encoding/token sequence are returned with the plan/receipt evidence. A domain-separated digest of literal source scope is stored under the reserved direct evidence receipt namespace. v1/v2 cannot downgrade a v3 task; existing conflicting UUID associations and other incompatible proof modes are rejected. Same original task identity remains unchanged, and old pinned revisions, answers, solutions and files are copied verbatim. Existing owner-only plan/apply and bounds remain unchanged. No current bank ID should be guessed from a source badge name.

### Literal source card slug href (opt-in)

Some hydrated source cards expose their original UUID in the card root
`data-code-runner-task` attribute and a distinct ordinary `/task/<slug>`
anchor on that same card. The default v3 path still requires the exact UUID
href and its original twelve reviewer checks. The optional
`sourceHrefMode: "hydrated-card-root-slug-v1"` requires the thirteenth
positive dual-review check `sameCardUuidAndHref`. Both values must be
independently observed together in the same hydrated card; preserve the
exact raw card capture and the external observation receipt for review.
Do not infer the UUID from the slug, rewrite the href, or add a fabricated
capture field. The raw `sourceUuid`, `sourceUrl` and all existing v3
scope/capture/badge/archival provenance validations remain mandatory.

The slug is a literal bounded lowercase ASCII alphanumeric single path
segment joined by single hyphens at `https://bank-zadach.ru/task/`.
No query, fragment, percent escape, traversal, redirects, UUID-like slug
or URL normalization is accepted. UUID identity remains the independent
alias key. A second task using the same literal slug in a package, in
recorded source identity/URL, or in any historical bank membership of the
workspace is rejected under the existing catalog lock; no tasks are merged.
The old v3-source-scope receipt hash is unchanged. The separate
`v3-source-href` receipt digest binds the literal href, UUID, mode and
exact raw card capture SHA256; the plan records the href mode explicitly.
This validates the reviewed evidence shape and exact current database
payload, not the authenticity of arbitrary reviewer-supplied data.
