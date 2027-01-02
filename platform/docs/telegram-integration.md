# TAS Telegram transport

## Deployment (existing API only)

The integration starts automatically when **all six configuration values** are present, locally valid and consistent. Store secrets in the existing Timeweb application environment, never the source tree, screenshots, chat or shell command arguments:

- `Telegram__BotToken=<BotFather token>` (secret)
- `Telegram__WebhookSecret=<random 32–256 URL-safe chars>` (secret)
- `Telegram__PublicBaseUrl=<exact existing HTTPS TAS origin in Cors:AllowedOrigins>`
- `Telegram__BotUsername=tas_platform_bot`
- `Telegram__Oidc__ClientId=<numeric bot ID>` (must equal the bot token prefix)
- `Telegram__Oidc__ClientSecret=<OIDC secret>` (secret)

No additional flags need to be set. Missing, malformed or inconsistent credentials keep Telegram disabled: login/webhook and workers remain inactive, and the public status flag remains false. At startup the application verifies the bot ID and username against Telegram `getMe`, then registers the exact allowed `/api/telegram/webhook` URL with the secret header and private-message/callback update types, preserves pending updates, verifies the registered URL and configures the public menu. Registration is idempotent and uses sanitized logs; provider failure does not bring down TAS. The login flow independently validates provider tokens and credentials. Existing installations with `Telegram__Enabled=false` or `Telegram__RegisterWebhook=false` must remove those optional overrides to use automatic activation/registration; they remain emergency/manual stop switches (respectively disable integration or disable startup registration). No need to set either to `true`. Remove the remote webhook separately if retiring the bot.

## Guarantees and limits

- Incoming private chat update is acknowledged only after durable PostgreSQL insert or duplicate update ID. Callback spinner is acknowledged in the webhook response, not by an extra send. Groups, channels, bots, unsupported events and non-matching sender IDs are ignored. Authentication uses a constant-time digest comparison of the secret header. Body/depth limits cover chunked requests. DB event timestamp fences commands queued before identity relinking.
- Inbox handlers use the same scoped database transaction; savepoint rollback covers local domain changes and outbox insert on failure, then bounded retry. A domain handler that independently commits outside this transaction must have its own idempotency; not guaranteed by core. Pending commands per chat are processed serially; Telegram might deliver an older update late, so dialog state must pin exact link/session and revision and expire. No arbitrary external calls in inbox command handlers.
- Outbox uses unique dedupe keys, persistent leases, per-chat ordering, global dispatch admission ≤20/s and per-chat delay ≥1s. Explicit Telegram 429 respects `retry_after`; explicit rejections use bounded backoff or terminal failure. A 403 blocks the chat until a new unique incoming update. Identity policy marker required before any network dispatch; timed notifications additionally require notification policy marker. Policy checks immediately before send; revocation after external send has begun cannot retract the transmitted data. Paid broadcast disabled, external button hosts rejected, previews disabled, no parse mode.
- Telegram does not offer a sendMessage idempotency key. A timeout, malformed provider response or worker crash before the durable receipt can mean Telegram already displayed the message; such rows are marked `ambiguous`, not blindly resent. This deliberately sacrifices automatic retry for ambiguous messages to avoid duplicates. Explicit provider rejection can be retried. Terminal rows keep dedupe/audit status and erase the private payload (including queued message text). No raw token or provider error body appears in logs.
- New Telegram tables are additive in the existing `platform` schema; there is no separate hosted database or deployment. Test fixtures never invoke Telegram network APIs. Existing browser sign-in remains untouched.


## Reviewed HTTP entry points (SA-02)

| Method and route | Authority / disabled behavior |
|---|---|
| `POST /api/telegram/webhook` | Explicit anonymous-to-browser ingress; Telegram secret header and private-chat checks are the independent authorization boundary. Disabled: 404. |
| `GET /api/v1/telegram/auth/status` | Public enabled flag only; no linked identities or credentials. |
| `POST /api/v1/telegram/auth/login/{role}` | Public login initiation, fixed teacher/student roles, same-origin check, per-client rate bound and PKCE/state; disabled: 404. |
| `GET /api/v1/telegram/auth/callback` | Public OAuth return, one-time state and matching secure challenge cookie, verified provider token, active-account binding; disabled: 404. |
| `GET /api/v1/{teacher,student}/telegram/account`; `POST .../account/link`; `POST .../account/unlink` | Exact active teacher/student bearer policy and same-account/revocable session rules. Scoped restricted teacher coverage, no anonymous access. |
| `GET /api/v1/{teacher,student}/telegram/notifications`; `POST` same | Exact active role and same linked account; scoped restricted teacher coverage, no anonymous access. |

Runtime endpoint inventory lists these exact methods and paths, retains all prior owner/restricted/public classifications, and checks disabled ingress and unauthorized protected calls. Independent synthetic configured tests exercise the secret header and OAuth boundaries without contacting Telegram.


# Shared state and cabinet live-refresh follow-up

## Current release boundary
Telegram and normal web cabinet commands use the same ASP.NET Core services and PostgreSQL/S3 authority. A successful bot mutation is visible to an authorized web request immediately after commit; the currently open page may need its existing refresh/navigation action to fetch it. This release must not claim SignalR-driven automatic cabinet refresh. Existing board/interactive-lesson SignalR hubs are separate and must not be reused to broadcast general cabinet data. Neither this document nor a passing fake-provider test constitutes successful Telegram live acceptance without an actual registered test bot and opted-in accounts.

## Why a separate patch
- Teacher `platform/frontend/src/cabinet/teacher/mount-controller.ts` has `refresh(force)` and cache invalidation; `guard()` calls departure guards and may trigger confirmation, and forced refresh of restricted scope clears reads. Calling it from a background socket risks disrupting current editing.
- Student `platform/frontend/src/cabinet/student/mount.tsx` `refreshAll()` increments `routeVersion`, risking remount of practice/structured homework drafts, timer/selection loss. Never call this wholesale on background events.
- Baseline teacher bundle 995,392 / 1,000,000 bytes before Telegram feature; avoid embedding a general SignalR client in eager entry bundle. Reuse an existing independently loadable client only after verifying its public entry/compatibility, or split new listener into a lazy chunk.

## Proposed design
1. Durable coarse revision ledger: successful Telegram domain mutation and revision bump occur in the same DB transaction with existing command idempotency. Key by current workspace and authorized recipient/membership; only increment after a real mutation. Do not bump on read/menu or failed/replayed action. Do not persist payload/answers/names/financial values, only revision and coarse category (schedule, class, homework, finance, practice). Use monotonic revision, not timestamp comparison.
2. Authenticated read endpoint for current recipient's revision, same existing session/role/active membership checks and finance/class grants. No client-supplied workspace/account selector. `Cache-Control: no-store`; no shared or public responses. One endpoint serves mobile and desktop. Feature off: no new listener and no polling.
3. Dedicated cabinet invalidation SignalR hub: authenticate connect with normal TAS policy and scope, token expiry closes connection, reconnect resolves fresh current membership/grants. Do not accept arbitrary subscribe/group from browser. Events are only generic revision/category invalidation hints to recipient scopes, never actual record fields. Commit first, then publish; durable revision covers crash, missed or duplicated events and multiple app replicas without a backplane. Treat polling as bounded fallback, visible tab only, no more than one outstanding check per session, backoff on errors, stop on signout/feature disable.
4. Read UI safely: listen only after correct authenticated role/session ready; discard late responses on role/workspace/epoch change. In teacher controller fetch specific cache keys for visible list only; retain route, focus/scroll, selected class, open form values and version. Do not call departure `guard()` from passive update. Student refresh only the affected read resources, not full `refreshAll()` route-version increment. Keep work/practice/editor mounted while dirty; defer incoming invalidation and show compact non-blocking “Есть обновления” action when relevant. Never replace draft or reset timer automatically.
5. Release through existing main/autodeploy and verify actual live synthetic accounts and no real messages/content. No new hosted test stand, no new external service required.

## Acceptance
- Teacher moves lesson in private test bot -> current open read-only calendar updates without navigation; student upcoming lesson updates only if authorized. Repeat same update: no duplicate revision or mutation.
- Teacher assigns homework / student submits from bot -> authorized respective current list updates; no cross-tenant/cross-class/cross-student event receipt. Revoked/logout/rebound recipient no query access or sensitive cached event.
- Editing teacher form or student practice/homework with unsaved drafts/timer: background hint does not remount, discard, reset focus/scroll or open confirmation; explicit refresh after save reads current revision. Multiple hints coalesce and stale responses cannot overwrite newer data.
- Network disconnect/reconnect, same duplicate hint, out-of-order hint, worker restart and multi-instance: durable revision causes correct recovery without excessive polling or replay mutation. No background messages or queue writes for disabled flag.
- Build, dedicated PG and browser tests and reproducible frontend output remain within bundle caps; actual main site acceptance with synthetic users is required.
