# Platform backend

The platform is an ASP.NET Core 10 modular monolith backed by PostgreSQL 17. It contains Identity/Access workspace and teacher-membership boundaries, Students, Test Attempts, and Homework. Local XLSX importers reconcile student-directory and homework snapshots without calling Google APIs.

### First teacher for an imported workspace

The standalone `platform/teacher.html` page can register the first owner of an **existing** imported workspace. In the private Timeweb application environment, set `TeacherRegistration__Workspace=tas-main` and `TeacherRegistration__ClaimCode` to a fresh random secret of at least 24 characters, then redeploy the API. The owner enters the same workspace and code in the registration form and chooses their own email and password (16+ characters). The endpoint does not create a new workspace or import data: it adds the owner membership to the existing workspace and refuses another claim. Remove `TeacherRegistration__ClaimCode` from the app environment after the successful claim. Never put that code, the password, or student data in Git, a URL, or a chat message. The separate GAS manage form is unchanged.

Student codes are normalized and used only as request-body input. PostgreSQL stores a workspace-scoped HMAC-SHA256 digest; the pepper and JWT key are independent base64 environment secrets. Invalid workspace, code, inactive workspace, membership, or student all return the same 401 response. Successful tokens expire within 15 minutes and carry `sub`, `workspace_id`, `membership_id`, and `role=student` claims.

## Commands

Validate Compose without using real secrets:

```sh
docker compose --env-file .env.example config --quiet
```

Run the integration suite against its isolated real PostgreSQL 17 instance:

```sh
docker compose --env-file .env.example --profile test build tests
docker compose --env-file .env.example --profile test run --rm tests
docker compose --env-file .env.example --profile test down
```

If a development network terminates TLS with a private trusted CA, pass that CA to BuildKit without adding it to the repository:

```sh
docker build --secret id=build_ca,src=/path/to/trusted-ca.crt --target test-runner -t testing-hosting-platform-tests platform
```

For local API use, copy `.env.example` to ignored `.env`, replace every `REPLACE_*` value, and generate the JWT key and code pepper independently (for example, `openssl rand -base64 48`). Then:

```sh
docker compose up --build -d db migrate api
curl --fail http://localhost:8080/health/live
curl --fail http://localhost:8080/health/ready
curl -i -X POST http://localhost:8080/api/v1/student-sessions \
  -H 'Content-Type: application/json' \
  --data '{"workspace":"fake-workspace","code":"fake-code"}'
```

The final request is a safe smoke test and should return the generic 401 because this foundation has no production or development seed path. Start pgAdmin only when needed with `docker compose --profile tools up -d pgadmin`; connect it to host `db` on port `5432`.

PostgreSQL is intentionally not published to the host or LAN. For local SQL diagnostics use `docker compose exec db psql -U platform -d platform`. API and pgAdmin host ports bind to `127.0.0.1` only.

Migrations are committed under `src/Platform.Api/Persistence/Migrations`. Compose runs them through the one-shot `migrate` service before starting the API. The application never auto-seeds data.

## TAS Studio (SA-10 / RT-06)

Open **TAS Studio** in the ordinary teacher React cabinet. This is a typed lesson editor, not an HTML upload tool: the author edits named blocks, saves a draft revision, previews it, and explicitly publishes an immutable version. Editing a draft does not change any previously published version. Personal assignments and native shared/teacher-led sessions bind the exact published version; students receive a public document without official numeric rubrics and can save/submit their own attempt. Numeric scores are deterministic server-side checks for the pinned rubric, not AI grading or a write to the legacy 80/20 report.

The registry uses bounded JSON (contracts/studio-document-v1.schema.json, matching TypeScript and C# validators). Mechanics: explanation, parameter-level graph, numeric question, 2D construction, 3D wireframe/local rotation, proof practice and matching; the drawing and media blocks use the same registry. In a live room bounded drawing snapshots follow authorized shared/personal journal streams; solo drawing is not stored. Ending the room is terminal but does not erase the personal numeric attempt. Proof/matching are local instructional practice, not stored submissions or teacher-assessed marks; closing/reloading loses these notes. Approved legacy resources remain on the existing fixed allowlist and use the opaque sandbox=allow-scripts iframe/MessagePort broker, with no bearer credentials passed to the child. Arbitrary user HTML/JS is unsupported.

Use the existing classroom and workspace ACLs. The owner can manage workspace Studio records; an ordinary teacher manages authored Studio lessons and their delivery/history. Personal assignment follows existing class-access mode (legacy unrestricted versus restricted grant); native shared sessions require a current assigned-class grant for an ordinary teacher. The student scope is the actual recipient membership and pinned class/version, not a document ID supplied by the browser. A protected media reference is not a storage grant: the media block uses an existing PDF/PNG/JPEG with current file/class authorization and fixed content digest. Removing or revoking the file makes it unavailable; a pinned version does not keep a grant alive. Image preview and PDF download use authenticated content, not public S3 URLs.

Release checks: run the existing .github/workflows/sa10-studio.yml targeted PostgreSQL/HTTP/Hub and React tests on the exact candidate (including committed asset-manifest comparison). After merge verify the single main TAS deployment's source fingerprint, readiness/migrations, protected endpoint authorization and ordinary role-cabinet assets. Check the authenticated teacher path on that same site; exact deployment commit is unverified when the host only reports a matching source fingerprint. Publishing a lesson, assigning it to a pupil or writing results on the real site is a separate authorized operation; do not conflate CI fixtures, main publication and production functional acceptance. See [.ai/tasks.md](../.ai/tasks.md) for evidence.

Rollback is data-dependent. Do **not** down-migrate saved lessons/versions, attempts, session history or ended rooms; the Studio migrations deliberately guard destructive Down paths. A previous binary may report Healthy while unable to read an expanded schema-v1 block, enforce a later room lifecycle fence, or render newer journal events. Once any new action has persisted, retain a compatible reader/validator/API and prefer a forward fix. Keep the existing sole main deployment; isolated CI fixtures are not a second hosted stand.

## Test-attempt write API

`POST /api/v1/test-attempts` accepts a student session as `Authorization: Bearer <token>`. The JWT supplies `sub` (student UUID), `workspace_id`, and `membership_id`; it does **not** carry `program_id`. The server rechecks that these IDs still identify an active membership, workspace, student, and program, then derives the program from that membership. Identity fields, student names, and program IDs are not accepted in the request body.

Request JSON:

```json
{
  "eventId": "synthetic-event-001",
  "testId": "synthetic-test",
  "topic": "synthetic topic",
  "taskNumber": 1,
  "correct": 2,
  "total": 3,
  "percent": 66,
  "startedAt": "2026-01-15T10:00:00Z",
  "completedAt": "2026-01-15T10:00:30Z",
  "durationSeconds": 30,
  "schemaVersion": "1"
}
```

All fields are required. `eventId` and `testId` are at most 128 characters, `topic` 200, and `schemaVersion` 64. `taskNumber` is 1–1000, `correct` 0–10000, `total` 1–10000, `percent` 0–100, and `correct` cannot exceed `total`. Percent is the integer floor of `correct * 100 / total`. Timestamps must be present, completed must not precede started, elapsed time must be no more than one day, and completion may be no more than five minutes in the future. `durationSeconds` must be 0–86400 and equal the elapsed timestamp difference rounded to the nearest second (midpoints away from zero).

The API responds `201 Created` for a new attempt, `200 OK` with `duplicate: true` for an equivalent replay of the same `(workspace, eventId)`, and `409 Conflict` if that key is reused with different attempt data. Invalid input returns `400`; missing, invalid, expired, or no-longer-valid student identity returns `401`; an authenticated caller without the student role is rejected by authorization with `403`.

The response contains `attemptId`, `eventId`, `duplicate`, `createdAt`, and `monthlyBest` (`attemptId`, `percent`, `durationSeconds`, `completedAt`). Monthly grouping uses the completion timestamp's `Europe/Moscow` calendar month. Monthly best is scoped to workspace, current membership, test, and month, ordered by percent descending, duration ascending, completion timestamp ascending, then attempt UUID ascending.

For a local smoke request, use only fabricated values like the JSON above and an authorized local student token. This foundation has no seed path, so the example cannot create a real student or use production data. With a locally obtained test token, save the JSON as `/tmp/test-attempt.json`, then run:

```sh
curl -i http://localhost:8080/api/v1/test-attempts \
  -H "Authorization: Bearer $LOCAL_TEST_TOKEN" \
  -H 'Content-Type: application/json' \
  --data-binary @/tmp/test-attempt.json
```

Without a valid local student session, verify the safe rejection with the same synthetic payload and no bearer token; the result should be `401`. The endpoint and integration tests are implemented. An opt-in browser adapter now exists, but the exported default `platformApi` and production traffic still use the legacy Apps Script path; this is not a production cutover.

## Opt-in browser test-attempt adapter

`shared/interactive/v1/aspnet-api-client.js` maps the existing `submitTest`
payload aliases to the strict test-attempt contract. It strips student identity
fields from the ASP.NET request body, recomputes the integer-floor percentage,
preserves the historical completion instant, and repairs `startedAt` from
`completedAt - durationSeconds` when a legacy page measures active time instead
of wall-clock elapsed time.

`createAspNetTestAttemptApi()` and `createAspNetTestAttemptDataProvider()`
provide an explicit hybrid opt-in path: legacy URL, teacher verification and
student JSONP validation remain unchanged, while only test-attempt writes use
ASP.NET Core. The student code is exchanged lazily for a short-lived Bearer
session and the token is cached only in memory, separately per student code.
After reload the persistent outbox keeps the original payload and a later flush
obtains a new session before retrying the same `eventId` and completion time.

Exit delivery never uses `sendBeacon` for ASP.NET because it cannot attach the
Bearer header. If a usable in-memory session exists, the adapter performs an
authenticated `fetch(..., { keepalive: true })`; otherwise the payload remains
queued for the next normal flush.

No current production page selects the ASP.NET factory, so the default behavior
is unchanged. Before a future cutover, explicitly handle legacy queue entries
created before these payload changes that may lack `studentCode`, and decide how
to treat sessions ended with zero completed tasks because the new API requires
`total >= 1`. Do not silently synthesize a scored attempt for zero progress.

Browser verification for this opt-in bridge is 41/41 shared Node tests plus a
synthetic headless Chrome smoke test. No production endpoint, student record, or
production result write is used by those checks.

## Safe student-directory import

The importer reads only the exact `Ученики` sheet from a local XLSX file. It does not call Google APIs. Keep the workbook and program map outside the repository; the Docker build context also excludes `*.xlsx` and `program-map*.json` inputs. The program map has this synthetic shape:

```json
{
  "programs": [
    { "sourceId": "source-program-id", "code": "EGE_MATH", "displayName": "ЕГЭ математика" }
  ]
}
```

Start PostgreSQL and apply committed migrations first:

```sh
docker compose up --build -d db migrate
```

Run the default read-only dry-run by mounting an absolute directory outside the checkout. The command reports only aggregate counts and row number/field/category diagnostics:

```sh
IMPORT_INPUT_DIR=/absolute/path/to/private-import-inputs
docker compose --profile import run --rm \
  --volume "$IMPORT_INPUT_DIR:/imports:ro" \
  student-import \
  --xlsx /imports/students.xlsx \
  --program-map /imports/program-map.json \
  --workspace school-slug
```

Review the dry-run first. To write, repeat the same command with explicit `--apply` at the end. Apply validates the complete workbook before writes and commits workspace, programs, students, memberships, and the safe import journal in one transaction. Repeating the identical successful input is idempotent; existing divergence is a blocking conflict and missing snapshot rows are not deactivated.

## Homework API and safe import

`GET /api/v1/homework-assignments` and `POST /api/v1/homework-submissions` require the same short-lived student Bearer session. The server derives workspace, student, membership, and program from the token plus current database state; none of those identity fields are accepted from the submission body. A submission keeps the original `eventId` and completion timestamp, updates the latest matching assignment summary atomically, returns the original receipt for an exact replay, and returns `409` for a conflicting replay. Repeated assignments remain separate historical rows, and late results are retained with an explicit late status.

`Platform.HomeworkImport` reads only `ДЗ_Каталог` and `ДЗ_Назначения` from a local XLSX. Its default mode opens a read-only PostgreSQL transaction, reports only aggregate counts and row/field/category diagnostics, and performs no writes. Program IDs must be mapped explicitly; students must already exist through the student-directory import. Use the `homework-import` Compose service exactly like `student-import`, and add `--apply` only after a clean dry-run:

```sh
IMPORT_INPUT_DIR=/absolute/path/to/private-import-inputs
docker compose --profile import run --rm \
  --volume "$IMPORT_INPUT_DIR:/imports:ro" \
  homework-import \
  --xlsx /imports/homework.xlsx \
  --program-map /imports/program-map.json \
  --workspace school-slug
```

The importer preserves assignment snapshots, repeated assignments, historical submissions, deadlines, status, score, event/lesson references, and schema version. Apply is serializable, journaled, repeatable, and all-or-nothing. Real Google Sheets exports with Moscow `dd.MM.yyyy` dates are supported; incomplete source rows remain blocking diagnostics instead of being guessed or partially written.

Verification on 2026-10-06: API/PostgreSQL integration suite 43/43, student-import integration suite 13/13, shared browser tests 52/52, and headless Chrome smoke for `EGA/6/dz1.html`–`dz3.html` at desktop and mobile sizes passed. Production provider and production data were not switched or modified.

## Isolated backend startup smoke (P00-02)

Run `bash platform/scripts/backend-smoke.sh` from the repository root on a machine
with Docker Compose, OpenSSL, and curl. The script generates **independent,
throwaway secrets**, builds the API, starts its own PostgreSQL 17 database,
runs committed migrations, verifies `/health/live` and `/health/ready`,
and checks generic `401` responses for fabricated credentials and an
unauthenticated test-attempt write. It removes all its test containers and
volumes on exit and never uses real student data.

The GitHub workflow `.github/workflows/homework-import-integration.yml`
runs the integration tests followed by this startup smoke on an isolated
GitHub-hosted runner. A successful compile/restore alone is not proof that
startup or migrations work. The script does not verify any production or
staging deployment.

### SA-08: штатная подготовка отдельной базы на приватном стенде Timeweb

Команды доступны только на стенде LiveKit Pilot с его защищённым входом и проверкой сертификата частной базы. Они не запускаются автоматически, не включают звонки и не меняют базу приложения.

1. В консоли **тестового** контейнера проверьте, что `StagingPilotGate__Origin` совпадает с адресом защищённого стенда. Убедитесь, что пустая база `tas_video_pilot` и её отдельная роль `tas_video_runtime` уже созданы на том же тестовом кластере.
2. Если PostgreSQL управляется Timeweb и системный владелец недоступен, запустите `dotnet /app/Platform.Api.dll --sa08-check-call-store-setup`. Введите пароль существующего `gen_user` в скрытом запросе. Проверка только читает и различает `SA08_STORE_SETUP_CREATE_AVAILABLE` (есть право CREATE в базе звонков), `SA08_STORE_SETUP_CREATE_MISSING` (права нет), `SA08_STORE_SETUP_LOGIN_REJECTED` (вход не принят) и `SA08_STORE_SETUP_CONNECT_DENIED` (отказ в подключении). Если права нет, вопрос решается только для базы `tas_video_pilot`; не расширяйте права роли приложения.
3. Запустите `dotnet /app/Platform.Api.dll --sa08-provision-call-store`. Введите имя владельца **базы звонков** либо `gen_user` с подтверждённым правом CREATE в этой базе, затем его пароль в скрытом запросе. Не указывайте пароль в строке команды, чате или переменных стенда. Успех: `SA08_STORE_PROVISIONED`. Повторный запуск не меняет готовую схему.
4. Только в переменных тестового стенда добавьте `VideoCallPreview__StoreConnectionString`: тот же частный адрес и порт тестового кластера, отдельные `Database=tas_video_pilot` и `Username=tas_video_runtime`, её пароль и `SSL Mode=VerifyFull`. При необходимости пересоберите стенд, чтобы контейнер получил эту переменную. Не меняйте `Database__ConnectionString` или флаги включения.
5. Запустите `dotnet /app/Platform.Api.dll --sa08-verify-call-store` в той же консоли. `SA08_STORE_READY` означает, что отдельная роль подключилась по TLS и имеет нужные права на три таблицы. Проверка не утверждает, что у роли нет стандартного права `CONNECT` к другим базам кластера, и не меняет их права. Это не результат проверки LiveKit или реального звонка. Если команда отказалась выполнять действие, для диагностики передайте только строку статуса, без значений переменных и паролей.

Если в `Database__ConnectionString` **этого же тестового стенда** уже настроен `gen_user`, ручной ввод можно не использовать. Сначала `dotnet /app/Platform.Api.dll --sa08-check-call-store-setup-configured` (только чтение); после `SA08_STORE_SETUP_CREATE_AVAILABLE` запустите отдельно `dotnet /app/Platform.Api.dll --sa08-provision-call-store-configured`. Обе команды работают только на точном приватном стенде с закреплённым сертификатом, используют настроенный пароль внутри процесса и подключаются только к `tas_video_pilot`. `SA08_STORE_CONFIGURED_LOGIN_NOT_GEN_USER` означает, что этот путь недоступен: команды не меняют логин и не подбирают пароль. Отдельная роль приложения `tas_video_runtime` и её настройка не меняются.

Если проверка подключения вернула ошибку, передавайте только её код. Коды `RUNTIME_CONFIG_MISSING/MALFORMED/INVALID` различают незаданную переменную, неверный синтаксис строки и несовпадение обязательных параметров. `RUNTIME_LOGIN_REJECTED` означает отказ PostgreSQL во входе, `RUNTIME_CONNECT_DENIED` — отказ в праве подключения к базе, `RUNTIME_TLS_PIN_FAILED/TLS_REJECTED/TIMEOUT/TRANSPORT_FAILED` — соответствующую ошибку доверия, TLS или связи. `RUNTIME_SCHEMA_MISSING/SCHEMA_INVALID/ACL_INVALID` означают отсутствие ожидаемых таблиц, несоответствие схемы или прав. Команда всё проверяет только чтением и не меняет ни настройки, ни права.

Для первого тестового кабинета до включения видео используется отдельная одноразовая команда `dotnet /app/Platform.Api.dll --sa08-seed-synthetic-teacher`. Запускайте её **только на этом приватном стенде**. На один запуск укажите `Sa08SyntheticTeacherSeed__ExpectedAppDatabase` (точное имя уже работающей базы приложения на стенде, **не** `tas_video_pilot`) и `Sa08SyntheticTeacherSeed__Email` в формате `sa08-pilot-<32 строчные шестнадцатеричные цифры>@qa.invalid`. Передайте один новый пароль (24–128 печатных ASCII-символов) одной строкой через перенаправленный стандартный ввод; вводите его без эха, не в аргументах, логе, чате или постоянных переменных. Успех выводит только `workspace_id`. Команда не запускает веб-сервер, не применяет миграции, не включает видео и не создаёт комнату в LiveKit. После отдельного открытия закрытых кабинетов класс, приглашение, ученик и занятие создаются через обычные формы; рабочие аккаунты не используются.

#### Доска рядом со звонком: отдельная тестовая схема (только после согласованного пилота звонка)

Новая схема tas_board_video_sa08 размещается **в частной тестовой базе приложения**, не в tas_video_pilot и не в рабочей базе. Проверка прав урока и запись доски используют одну транзакцию. Флаги доски должны быть выключены. Требуется ровно один синтетический UUID в VideoCallPreview__WorkspaceAllowlist, созданный описанной выше командой для учителя qa.invalid, и отдельный владелец, чья роль не используется приложением.

- Сначала одноразово задайте Sa08BoardStore__ExpectedAppDatabase равным точному, уже проверенному имени **тестовой базы приложения**. Запустите в её тестовом контейнере `dotnet /app/Platform.Api.dll --sa08-verify-board-store`. Эта проверка только читает и не выводит имя пользователя или строку подключения. SA08_BOARD_RUNTIME_SEPARATE_SCHEMA_MISSING означает, что роль приложения отделена, а схема ещё отсутствует. SA08_BOARD_RUNTIME_NOT_SEPARATE означает, что роль не подтверждена отдельно от владельца/его полномочий. В этом случае ничего не создавайте и не меняйте текущую роль автоматически.
- До DDL выполните `dotnet /app/Platform.Api.dll --sa08-check-board-creator`. В защищённой консоли введите **отдельную от приложения** роль, которая уже может создавать схемы в этой тестовой БД и читать необходимые столбцы таблиц проверки рабочего пространства. Пароль скрыт. Владение всей БД не требуется. Проверка только читает и завершается статусом SA08_BOARD_CREATOR_READY_READ_ONLY. Если приложение работает под тем же логином, например gen_user, или может принять его роль, остановитесь: не меняйте текущие роли и права по этой инструкции.
- Только после диагностики и отдельного согласования выполните там же с тем же точным именем базы `dotnet /app/Platform.Api.dll --sa08-provision-board-store`. Та же проверка запускается повторно перед созданием схемы. Не передавайте пароль в аргументах, чат, постоянные переменные или журнал. Успех: SA08_BOARD_STORE_PROVISIONED. Команда не обновляет уже созданную схему, не трогает существующие таблицы и их права, не переключает ни один старый писатель и не создаёт комнату.
- Повторная `--sa08-verify-board-store` под текущей ролью приложения должна дать SA08_BOARD_STORE_READY. Она проверяет TLS, фиксированную схему, отдельную роль и её права, включая отсутствие права менять режим писателя. SA08_BOARD_RUNTIME_PRIVILEGES_REJECTED нельзя обходить более широкой ролью. Никаких прав на всю базу, старые схемы, публичного IP или новых услуг эти команды не требуют. Готовность схемы не означает включение или реальную проверку видеозвонка.

### SA-08 ordinary cabinet (production rollout)

The ordinary Timeweb cabinet is `https://arthur200014-testing-hosting-8c4e.twc1.net/board-pilot/cabinet/`. The staging-only configuration remains isolated. The production lane is off until all of these are provisioned and explicitly configured:

- `VideoCallPreview__Enabled=true`, `VideoCallPreview__ProductionEnabled=true`, `VideoCallPreview__CabinetOrigin` equal to the existing hosted board origin. No staging access password or pilot cookie is required in the ordinary cabinet.
- Exact approved `VideoCallPreview__WorkspaceAllowlist`, LiveKit host/API credentials, a dedicated runtime call-store connection with full TLS verification, a unique durable `VideoCallPreview__ObservedProviderDeploymentId` for the production room namespace, and `VideoCallPreview__OrdinaryCloseEnabled=true`.
- For hosting that terminates HTTPS at a proxy, `VideoCallPreview__ProductionTrustedProxyIpv4` must be the independently verified exact private ingress peer, not an arbitrary network or the proxy of another stand. Direct HTTPS needs no proxy setting.

Do not copy the staging gate, staging TLS pin, synthetic workspace, or an active staging deployment's credentials into production. Verify the approved database schema and least-privilege runtime grants, provider namespace availability, live teacher and student authorization, and successful start/join/close from the ordinary cabinets. Verify unauthorized users cannot access the call. Disabling the production-specific flag leaves the ordinary board and other classroom functions intact. A source change or successful build alone is not production acceptance.

### SA-09 legacy material-copy canary (historical transition only)

`Platform.MaterialCopy` wraps the official AWS .NET S3 SDK for the write path in the worker.
The ordinary API uses the same pinned SDK for authenticated GET only. A trusted worker supplies a matching workspace, an authorized
legacy file snapshot and its bytes. The copy service rejects deleted, unsupported, oversized or
corrupt sources before network I/O. It writes one create-only candidate under
`candidates/v1/{workspace}/{file}/{sha256}` and re-reads the private object to check its size and
SHA-256. A lost write acknowledgement may be retried: only a conditional 412 means the
candidate already exists, and it is reverified rather than replaced. Permission failures and
provider outages never fall back to another source or return a verified receipt.

The test fixture is disposable, loopback-only SeaweedFS 4.58; it uses randomly generated
fixture credentials and a private bucket. Its digest is pinned to the upstream release.
Run the same minimal check as CI from the repository root:

```sh
dotnet build platform/tests/Platform.MaterialCopy.Tests/Platform.MaterialCopy.Tests.csproj -c Release
bash platform/test-fixtures/sa09-private-s3-fixture.sh dotnet test \
  platform/tests/Platform.MaterialCopy.Tests/Platform.MaterialCopy.Tests.csproj -c Release --no-build
```

For legacy files with no primary object reference, a verified **candidate** is only a copy. The PostgreSQL original remains authoritative for those legacy files. The canary below does not govern new primary-only S3 uploads.

- Keep `Sa09MaterialReader__Enabled=false` by default. To canary one existing file on the primary deployment, set `Sa09MaterialReader__CanaryFileId` to that exact file, and set `Sa09MaterialReader__AccessKey` and `Sa09MaterialReader__SecretKey` via the deployment's secret fields to a **separate GetObject-only credential**, scoped to the approved bucket's candidate prefix. Never use public access, object redirects, List, PUT, Delete or broader credentials for this reader.
- The reader reuses the already approved `Sa09MaterialProducer__WorkspaceId`, `DeploymentId`, `ObjectEndpoint`, `Bucket` and `Region` tuple. It will prefer S3 only if there is one matching enabled database binding and the worker marked the exact workspace/file/size/digest job successful. The API does a fresh bounded authenticated GET with full byte-length and SHA-256 verification before returning any bytes. It never trusts a candidate key or provider ETag by itself.
- After verifying protected downloads for both roles with one safe file on the primary site, widen only within the approved workspace by removing the canary file constraint. For these legacy candidate copies only, setting `Sa09MaterialReader__Enabled=false` and restarting the app restores the PostgreSQL read path. Missing/corrupt candidates, provider timeouts, disabled binding and exhausted reader capacity can fall back to the existing PostgreSQL original without exposing a provider URL. This is not a fallback for primary-only uploads. Existing file permissions and headers remain in force. No real provider setup, deletion or rollout is implied by these instructions.


### SA-09 primary object storage and SA-11 homework attachments — recovery boundary

New opted-in primary library files are immutable objects under `primary/v1/{workspace}/{request}`; PostgreSQL stores the exact `TeacherFileAssets.PrimaryObjectKey`, size and SHA-256, not duplicate file bytes. Existing legacy files remain unchanged. Homework attachments use a separate immutable prefix `primary/v1/{workspace}/homework/{assignment}/{attachment}` and `NativeHomeworkSubmissionAttachments`. The same bound private S3 clients/limits are reused; neither path trusts client-provided object names or returns a public storage URL.

**Operational safety:** the legacy copy-reader flag above cannot recover primary-only bytes. `TeacherFileService.DownloadAsync` branches on `PrimaryObjectKey`; missing primary bytes fail safely, with no PostgreSQL original to use. To pause new uploads only after operator agreement, retain `Sa09PrimaryMaterial__Enabled=true` and the existing valid read credentials/binding, and use `Sa09PrimaryMaterial__WritesEnabled=false`. A disabled writer fails closed instead of silently writing duplicate PostgreSQL bytes; existing primary reads remain available with a valid reader. Do not disable the primary store itself, remove objects, switch credentials, or apply a downgrade to recover files.

The migration `20261221120000_PrimaryTeacherMaterialObjects` refuses to remove primary references when they exist; `20261224190000_NativeHomeworkSubmissionAttachments` similarly refuses downgrade with attachment history. Recovery requires compatible roll-forward and matching PostgreSQL metadata **and** object bytes at the intended recovery point. Preserve the exact `x-amz-meta-tas-upload-intent` metadata on sealed homework objects: the guarded reader verifies it in addition to the size and SHA-256 of bytes. A physical PostgreSQL backup alone is not a complete TAS backup after SA-09, and successful guarded file download/hash is not a restore rehearsal. See [R5 monitoring/recovery checklist](../docs/deployment/tas-monitoring-acceptance.md#4-дополнение-r5--действующий-tas-postgresql--private-s3-24122026). No operator infrastructure, versioning, retention, deletion or provider action is authorized by this document.
