# SA-06 frontend read-only pilot

The production cabinet still uses its existing renderer. The first React island
renders the already-authorized dashboard daily agenda only. Existing CSS tokens,
calendar projection, session/permission handling, bounded reads, delegated
buttons and public route stay in the legacy cabinet; no duplicate fetch or writer.
The generated SA-04 TypeScript contract supplies the lesson ID type. The current
dashboard summary/range endpoints are not yet part of that generated client;
do not replace the scoped/compatibility-aware loader with unbounded generated
reads or create a second token owner. Expand those contracts when needed.

Run `npm ci && npm run typecheck && npm run build` here using the
committed lock file. Vite uses a relative base and outputs
`dist/sa06-agenda-bundle.mjs`. The release image build includes this module from
this lock file, but the broad legacy pilot flags are still default OFF. Isolated
CI flips literal flags only for broader parity fixtures, not for staged users.
Missing bundle or mount failure retains the original renderer. No URL parameter
or browser storage can enable release behaviour. Do not remove legacy or activate
live before acceptance and explicit admission.

Threat boundaries: all read data are server authorized by the unchanged loader;
React renders strings as text, uses no injected HTML and has no access to tokens,
storage, fetch or mutation handlers. Unmount on rerender/logout. Existing
session restore, deep links, mobile and focus remain acceptance requirements;
the dedicated real hosted browser job uses a disposable PostgreSQL/API and checks session restoration, correction persistence and cross-workspace logout. Neither CI job proves live publication.
No new animation, font or CSS. Impeccable upstream launcher is not run locally
if npm/network/checkout unavailable; use TAS visual parity assertions and CI.

Second slice: active roster cards and profile tab only, separate default-off flag; restricted cabinet, archived roster, groups, forms and other tabs retain legacy behavior. Both renderers use shared card/page/profile projections. One existing session and writer. TanStack Query core owns freshness/deduplication only for the explicit dashboard student/debt summaries and bounded calendar reads; the existing scoped loader remains the sole fetch, authorization, normalization and mutation path. No React hooks, token ownership, persistence, background retries or focus/reconnect refetch. The query flag remains default off; all other resources retain the legacy cache. No live activation.

Third slice: active class cards and month grid, separate default-off flags. Existing bounded calendar reads, day/week grids, archive/statistics, class detail, lesson forms and writers remain unchanged. No new dependencies or activation. Keep shared projection, verify actual UI and persisted navigation.

Calendar follow-up: day/week grids reuse the existing event and lane projections. The legacy clock owns transient time-line decorations; there are no new timers or writers. Dialog background, restricted mode and missing bundle retain the original renderer.

Class detail follow-up: owner active class tabs, individual nearest-lesson card and group roster share existing data and delegated actions. Class banner, remaining tab bodies, forms, lesson detail, board, archive and restricted surfaces remain legacy. No change to routes or writers.

Class detail schedule/lesson follow-up: rule rows, class lesson history, lesson hero and participant outcomes use shared projections. Editors and mutations remain under existing controller; no extra fetch or permission changes.

Class content: material lists and class/lesson topic cards use typed views, existing safe link/file policy, no new requests or write paths. Forms and existing controllers remain legacy.

Homework slice: current/checked queue and template cards reuse the existing status, batch, pagination and deadline projections. Dialog backgrounds, drafts, retry/grade writers and restricted mode remain legacy; one data/session owner, flag default off.

Context homework follow-up: scoped class/group/lesson assignment and template lists, including native grade markup and existing delegated submit/filter handlers. Creation/assignment forms remain legacy, bounded scoped reads and permissions unchanged. Context islands require both class and homework flags.

Homework drawer: typed recipient results and compose form children; cabinet draft, delegated native input/change/submit, retry IDs, busy locks, focus, scroll and grade details stay owned by the original controller. Capture drawer focus before unmount; fallback when bundle missing. No change to external HTML tasks.

Homework follow-up: context create/assign form children and homework detail body migrate behind the existing flags; native form validation, scoped recipient checking, delegated actions, draft restore and grading stay cabinet-owned. Draft snapshots precede unmount. External HTML work unchanged.

Library catalog slice: typed material/file/task result rows, cursor/local pager, folder navigation and header. Existing folder editor, management, upload/download, recordings and interactive library controllers unchanged. Single cabinet cache; no new API calls. Search-only updates dispose the catalog root before replacing it. Default off.

Library follow-up: typed material management forms and recording rows/class filters. The cabinet owns native draft, revision, request and source-link handling; recording editor, upload and other legacy forms stay native. No new dependencies, network requests or live flags. No new movement.

Library forms follow-up: typed native form children for folder, attach/assignment navigation, protected upload and recording editor. Existing form elements, dataset revision/context, native validation, File object and request ID remain cabinet-owned. React receives only display metadata, not File, session, or writer. Dirty snapshots are restored after mounting. No animation or live flag changes.

Results journal: shared projection for existing history, filters, metrics, topic/month summaries and finite pager, separate default-off flag. Restricted results stay legacy, no new reads or writes; report navigation and 80/20 rules unchanged. Existing styles and no additional motion.

Finance first slice: shared history, receipt chart and schedule heatmap models, typed islands behind separate default-off finance flag. Existing date draft and native form handlers, payment writer, modal and scoped loader remain authoritative. Restricted roles retain legacy UI. Analytics summary, wallet, billing and reports remain separate pending work.

Finance summary follow-up: typed period controls, finance toolbar, analytics and transaction summaries, receipt selection, debtor/averages/planned panels and wallet behind the same flag. Shared legacy projection retains monetary arithmetic, incomplete-history status and permission gating. No new network requests or write ownership. Existing CSS/geometry and motion retained; legacy reports, invoice/subscription forms and restricted roles remain. Impeccable launcher not run through connector; targeted DOM parity, existing responsive/motion/contrast reference test and isolated real browser evidence are used instead.

Billing/report slice: native form children for invoice create, receipt and subscription editing; same form ids, revision/request/draft/writer and server permissions. Teacher report shared display model uses unchanged buildTeacherReport (latest eight lessons, best attempt, 80/20), separate native print action, empty and restricted states. Billing list filters/details remain legacy pending; no new animation, requests or dependencies. Impeccable launcher unavailable through connector, use targeted parity and real CI instead.

Billing lists follow-up: shared invoice/subscription projection and pager, payment history state, independent list disposer for incremental search/filter/pager updates. Existing native form and request owner remain; no new API, animation, or infrastructure. Restricted roles retain legacy. Impeccable launcher unavailable through connector; targeted parity and real CI instead.

Class archive/statistics follow-up: typed shared monthly statistics view and archive cards behind existing classes flag. Existing buildClassStats arithmetic, scope, filters, selected/page state, mobile transition and archive/restore writer retained. No new motion, API or dependencies; restricted roles remain legacy. Impeccable launcher not run through connector; targeted DOM parity and isolated real browser tests used.

Account slice: native form children for profile, reminders, payment details and invitation, typed member/invitation lists under separate default-off account flag. Password form and one-time code card stay native; no secrets or writer passed into React. Existing session, API permissions, draft preservation and confirmation remain. Impeccable launcher unavailable through connector, targeted fixture and isolated browser acceptance instead.

Student/representative first slice: shared works and representative lesson projections, separate default-off flag in student.html; native draft/pending submission/session owners, collection pagination, deep links, protected files and board controllers unchanged. React receives only display data and native form fields; no session keys or tokens. Disposal on logout/revocation. Targeted DOM parity and isolated real browser checks; no new motion, no live publication; separate Impeccable launcher unavailable through connector.

Student assets follow-up: typed board class choices, file list, recording metadata and announcements; protected download and recording source issuance remain existing delegated actions, source URL never projected. Root disposal precedes replacement and session end. Shared date/action models retain legacy markup, native fallback and existing security. No new motion, API or dependency. Targeted isolated student asset checks and DOM parity.

TanStack Query first read slice: pinned @tanstack/query-core (no React hook provider or mutation owner), default-off flag in teacher.html. Only homeStudents/homeDebts and bounded calendar ranges; existing normalized request function and scope/version fences retained. QueryClient owns freshness for these keys, state.data is a shared-reference display projection. No retry/focus/reconnect polling, no persistence, no tokens or unnormalized responses. Exact removal on write/prune, full clear on login/logout/workspace change; restricted roles and other keys stay legacy. Strict CI dependency audit/lock integrity, existing real dashboard/calendar plus focused QueryClient fencing test. Full migration and live rollout not accepted by this slice.

Server cohort admission: the existing authenticated persistent
session restore can return `sa06HomeworkPilot: true` for a teacher or
`sa06WorksPilot: true` for a student. A missing field is OFF. This capability is
not a data permission, is not in tokens, and is not emitted on login, for
restricted teachers, or for representatives. The hosted cabinet reads it only
from the validated same-origin `/current` response. A positive teacher grant
uses the homework queue and detail renderers; a student grant uses `My work`
only. Recipients/templates/compose, class tabs, assets and the representative
cabinet are not part of this grant. A missing or expired grant, a failed
validation/import or a changed session leaves the original renderer. Grants
stay in memory and never create or change data access.

For an isolated synthetic test only, set `Sa06Pilot__Enabled=true` and
`Sa06Pilot__Cohort` to a semicolon-separated list of up to 24 exact
`role|workspace-guid|membership-guid` entries (`teacher` or `student`;
teacher uses the workspace membership, not teacher user ID; pupil uses the
workspace student membership, not student ID). Empty, malformed, duplicate or
missing entries fail closed for the entire cohort. Disable via
`Sa06Pilot__Enabled=false`; the next authenticated restore omits the capability
without ending the session. Do not copy test IDs or enable this in a deployed
service. This wiring and isolated evidence do not authorize a live rollout.
