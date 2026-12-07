# TAS teacher read OpenAPI/TS foundation

Source: [OpenAPI 3.1](../tests/Platform.Api.IntegrationTests/Contracts/teacher-read.openapi.json).
The fifteen operations are existing teacher cabinet reads, including subscriptions with existing finance authorization, profile/settings object responses, ordinary native homework task/assignment lists and class/group/lesson homework lists. Paged homework and grading mutations are separate contracts. Profile and settings contracts do not include mutation or session-lifecycle operations. This is intentionally a scoped contract, not an inventory or typed client for every API. No new HTTP route, dependency in production, authentication method, cache or storage is introduced.

`node platform/contracts/generate-client.mjs` regenerates the checked-in TypeScript client from OpenAPI; `--check` fails on drift. CI compiles with TypeScript strict, validates existing DTO fields/nullability and real HTTP responses against the document, and exercises the restricted cabinet. Client failures are status-based; it does not assume JSON errors, log tokens, retry writes, follow redirects or persist credentials. Extra response fields are accepted; missing/wrong required fields fail safely. The trusted origin is caller configuration; the client gets the current token on every call.

Use from a future SA-06 read-only pilot only after its own UI parity checks. Existing JS cabinets are unchanged. Write operations, board/interactive hubs, file bytes, custom representative credentials and other routes require their own contracts before migration.
