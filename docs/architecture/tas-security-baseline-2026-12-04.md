# SA-00 / SA-01 — первичная инвентаризация безопасности TAS, 04.12.2026

Снимок исходников: [86c015b](https://github.com/Arthur200014/testing-hosting/commit/86c015b5140096a845b9d05b149e4d967491b53f), 899 элементов дерева. Статический анализ и проверка существующих CI-свидетельств, не пентест и не новая нагрузка. В production ничего не записывали. Границы и план: [architecture.md](../../.ai/architecture.md), [tasks.md](../../.ai/tasks.md), [rules.md](../../.ai/rules.md).

## SA-00: сверка релиза, частичная приёмка

| Проверка | Свидетельство | Статус |
|---|---|---|
| RT-05 dual launch и PostgreSQL/SignalR/Chromium | [47223151281](https://github.com/Arthur200014/testing-hosting/actions/runs/47223151281), [47223151061](https://github.com/Arthur200014/testing-hosting/actions/runs/47223151061), bd516e9 | PASS, исторический CI |
| Journal результатов | [47294031444](https://github.com/Arthur200014/testing-hosting/actions/runs/47294031444), f42e769 | PASS |
| Контекстный запуск из занятия и fixture | [47294813436](https://github.com/Arthur200014/testing-hosting/actions/runs/47294813436), b9d87c9; [47295256270](https://github.com/Arthur200014/testing-hosting/actions/runs/47295256270), 31fd5f1 | PASS |
| Публикация Pages | [47299280815](https://github.com/Arthur200014/testing-hosting/actions/runs/47299280815), 86c015b; [47296573581](https://github.com/Arthur200014/testing-hosting/actions/runs/47296573581), 9818a5b, job publication byte match | PASS; не подтверждает API revision |
| Timeweb read-only | [47296573577](https://github.com/Arthur200014/testing-hosting/actions/runs/47296573577), 9818a5b, job health | PASS: live/ready/migrations 200, anonymous students/preview 401, board/cabinet 200 |
| Native homework browser, основной job | [47296133722](https://github.com/Arthur200014/testing-hosting/actions/runs/47296133722), 9818a5b | FAIL: Playwright timeout при fill невидимого элемента, calendar-real-browser.mjs:1485. Отдельный publication PASS не закрывает этот FAIL; причина/регрессия ещё не установлена. |
| Authenticated live formula: флаг, catalog, create/join/return/result persistence на синтетическом workspace | Новый прямой read-only доступ через текущий инструмент недоступен; авторизованной тестовой сессии нет | NOT_RUN; не расширять rollout |

Существующая read-only проверка в platform/scripts/timeweb-readonly-check.py не проверяет интерактивный catalog, флаг или точный SHA работающего API. Владелец ранее сообщил о включении флага. Не считать production rollout доказанным. Исторический единичный TTFB (CI 04.12, 08:20 UTC): live 1775.6 мс, ready 3065.2 мс, migrations 854.1 мс, anonymous students 657.1 мс, board 663.7 мс, cabinet 646.7 мс. Это не p95, не baseline авторизованного кабинета и не диагноз БД.

## SA-01: карта границ и владельцев

| Граница / assets | Текущая реализация | Следующий контроль |
|---|---|---|
| Browser → API, аккаунты/сессии | Program.cs 95–215; IdentityAccess; StudentSessions; browser-session.mjs | Единая server-side session policy, токены/CSRF/origin, негативные тесты |
| Workspace → класс/ученик/урок | WorkspaceMembership, WorkspaceStudentMembership, TeacherClass/TeacherGroupClass, Lessons; EF + явные workspace predicates | Разрешения по назначению, composite FK, deny by default |
| Кабинет → домашки/результаты | Program.cs 1100–1330, Homework, TestAttempts, Students, historical import | Проверить object scope на каждой мутации и чтении, один writer, 80/20 |
| Финансовая история | Billing/TuitionLedgerEndpoints.cs, Subscriptions | Разделить доступ к финансам от teacher, сохранить журнал и идемпотентность |
| Файлы/записи | Classes/TeacherFileService.cs, Lessons/LessonRecordingService.cs, Program.cs 1033–1099 | Scope, metadata, size/quota, безопасная выдача, S3 позже |
| Board / independent boards | Boards/BoardPrototypeEndpoints.cs, ClassBoardAccess, IndependentBoardEndpoints, SignalRBoardHub, journal/legacy reader-writer | Scoped permits, owner vs editor/viewer, revocation/replay, old scene IDs |
| Interactive runtime | InteractiveEndpoints, InteractiveHub, InteractiveJournal, typed protocol; shared/interactive/v1; isolated iframe | Current class/participant auth, private stream, schema registry, one writer |
| Родитель | Classes/ClassRepresentativeService.cs + representative endpoints | Только приглашённый ученик/класс, ограниченный read scope, revoke |
| Postgres | PlatformDbContext (schema platform), EF migrations и raw parameterized SQL (interactive, billing, sessions, boards) | Runtime/migration roles, RLS feasibility, restore drill |
| Legacy / external | EGA/OGA, Firebase/GAS/Sheets, Call Lab, GitHub Pages | Отдельный trust boundary; не переносить остальные уроки, не раскрывать meeting links |
| Deploy / staging | compose.staging.yaml, CI filters, Timeweb and Pages | Подтвердить раздельные credentials/DB, restore и release gates |
| Future AI / Studio / Video | Целевые модули, не подтверждены как runtime | Threat model до реализации, scoped jobs/credentials, private assets |

Источники: [Program.cs](../../platform/src/Platform.Api/Program.cs), [PlatformDbContext](../../platform/src/Platform.Api/Persistence/PlatformDbContext.cs), [staging](../../compose.staging.yaml), [Call Lab](../../call-lab/README.md).

## Риски и приоритеты (не утверждение о доказанной утечке)

| ID | Приоритет | Кодовое свидетельство / наблюдение | Целевой тест и исправление |
|---|---|---|---|
| SEC-01 | P0 до командного SaaS | [ClassBoardAccess.cs:15–26](https://github.com/Arthur200014/testing-hosting/blob/86c015b5140096a845b9d05b149e4d967491b53f/platform/src/Platform.Api/Boards/ClassBoardAccess.cs#L15-L26), [WorkspaceMembership](../../platform/src/Platform.Api/IdentityAccess/WorkspaceMembership.cs), [TeacherClass](../../platform/src/Platform.Api/Classes/TeacherClass.cs), [TeacherGroupClass](../../platform/src/Platform.Api/Classes/TeacherGroupClass.cs): текущая teacher policy workspace-wide, модели не содержат назначения конкретного преподавателя. | Утвердить модель grants/assigned classes, сохранить owner и законные старые сценарии. Первый срез: класс/доска/interactive catalog/session/replay; два workspace и два teacher в одном workspace, grant/revoke, viewer, individual/group, старые ID; затем остальные endpoints. Не менять production права автоматически. |
| SEC-02 | P0 | [TeacherAuthentication.cs:185–207](https://github.com/Arthur200014/testing-hosting/blob/86c015b5140096a845b9d05b149e4d967491b53f/platform/src/Platform.Api/IdentityAccess/TeacherAuthentication.cs#L185-L207) проверяет живую teacher session. Student policy и lifecycle не симметричны: [Program.cs:125–130](https://github.com/Arthur200014/testing-hosting/blob/86c015b5140096a845b9d05b149e4d967491b53f/platform/src/Platform.Api/Program.cs#L125-L130), [BrowserSessions](../../platform/src/Platform.Api/IdentityAccess/BrowserSessions.cs), [StudentTokenIssuer](../../platform/src/Platform.Api/StudentSessions/StudentTokenIssuer.cs). | Проверить отзыв уже выданных credentials в isolated API и Hub; сохранить code login и совместимость legacy clients. План persisted student session identity/revocation и миграция без массового logout; отдельный PR. Существующий browser-session test проверяет восстановление cookie, не всю цепочку access. |
| SEC-03 | P0 до выдачи финансовых прав сотрудникам | [TuitionLedgerEndpoints.cs:17–48](https://github.com/Arthur200014/testing-hosting/blob/86c015b5140096a845b9d05b149e4d967491b53f/platform/src/Platform.Api/Billing/TuitionLedgerEndpoints.cs#L17-L48): teacher policy + workspace scoped ledger, отдельного finance permission нет. WorkspaceAccessEndpoints уже owner-only. | Согласовать finance.read/write отдельно, owner сохраняет доступ, teacher только явный grant, проверять read/list/payment/cancel, повтор запроса и отсутствие изменения истории. |
| SEC-04 | P1 defense in depth | EF composite tenant keys/FK и ручные predicates, также независимые Npgsql journal connections и raw SQL. RLS и реальные runtime grants не верифицированы. | Инвентаризировать schema/migrations/roles; isolated RLS pilot с FORCE где нужно, non-owner role, transaction-local context, no-context fail closed, pooled/raw/worker; проверить import/restore. Не вводить RLS до готовности. |
| SEC-05 | P1 | Разные resource authorization paths (ClassBoardAccess, lesson access, independent board owner, file/representative service); [TeacherFileService.cs:102–134](https://github.com/Arthur200014/testing-hosting/blob/86c015b5140096a845b9d05b149e4d967491b53f/platform/src/Platform.Api/Classes/TeacherFileService.cs#L102-L134), [BoardPrototypeEndpoints.cs:127–192](https://github.com/Arthur200014/testing-hosting/blob/86c015b5140096a845b9d05b149e4d967491b53f/platform/src/Platform.Api/Boards/BoardPrototypeEndpoints.cs#L127-L192). | Единый policy contract и проверка доступа к объекту во всех зависимых путях, tenant inactive/archived/revoke tests. Не удалять существующие ограничения. |
| SEC-06 | P1 | Program.cs 132–188: явный CORS, per-IP fixed-window limit; нет подтверждения фактического trusted-proxy setup и распределённого лимита; Hub quotas per connection. | Измерить реальные proxy headers и abuse controls на staging; identity/workspace aggregate budgets, reconnect storm, Origin, cookie mutation CSRF. Никакого доверия произвольным forwarded headers. |
| SEC-07 | P1 | TeacherFileService 33–76: 5 MiB/100 MiB, hash, transaction/advisory lock; storage bytea; teacher workspace scope, student class links. | Проверить scope, quota concurrency, filename/content signatures, download/inline policy; later S3 migration. Не объявлять отсутствие malware scan доказанным без deployment audit. |
| SEC-08 | P0 для конфиденциальных звонков, SA-08 | [Call Lab README](../../call-lab/README.md): экспериментальный workflow публикует meeting join URL в публичном Summary; документ предупреждает. | Запрет private calls через workflow, server-only create/join authorization, provider credentials/room lifecycle; LiveKit deployment и provider features NOT_RUN. Не менять Call Lab в текущем срезе. |
| SEC-09 | P0 для destructive changes | Timeweb health PASS не доказывает PITR, restore, RPO/RTO, grants; staging compose есть, реальные credentials/isolation не подтверждены. | Проверить настройки/backup retention с владельцем; изолированный restore drill, counts/relations/scenes/receipts/hash, зафиксировать RPO/RTO. |
| SEC-10 | P1 | Browser/Server logs и dependency supply chain требуют целевого аудита; CI failure logs содержат SQL structure, не доказано раскрытие реальных данных. | Redaction/secret/dependency scan, CSP, input limits, artifact retention, negative tests. Не публиковать реальные токены/данные. |

Ни один риск не является подтверждённым cross-tenant incident. SEC-01/03 — реальные ограничения текущей модели прав, а не нарушение ранее принятой workspace-wide policy. SEC-02 — статическое несоответствие lifecycle, интеграционное воспроизведение ещё NOT_RUN. Защита уже есть: composite FK, серверная фильтрация, короткоживущие JWT, teacher live session, hashed codes, HttpOnly cookie, parameterized SQL, transaction/receipt, private replay checks. Сохранять всё при рефакторинге.

## Предлагаемая матрица разрешений (на согласование перед миграцией)

| Resource/action | Owner | Teacher assigned | Teacher not assigned | Student | Representative |
|---|---|---|---|---|---|
| Team/grants/plan | Manage | No | No | No | No |
| Class/lesson roster, data, board, interactive | Workspace | Assigned class, granted actions | No | Own approved enrollment/participant | Limited own pupil read only, no board by default |
| Homework/results | Workspace | Assigned student/class, permitted grading | No | Own attempt/submission | Only separately approved read fields |
| Library | Workspace | Shared read + own/explicit edit | Shared read only | Explicit assigned material | No by default |
| Financial ledger | Workspace | Explicit finance grant only | Explicit grant only | No | No by default |
| Independent board | Owner policy as already defined | Own/explicit share | Own/explicit share | Scoped permit | No |
| Files, AI jobs, video | Same resource permission, never raw IDs | Same scoped grants | No unless explicit | Own/participant only | No by default |

Не менять историческую модель одним переключателем. Сначала additive assignment grants and shadow evaluation, owner/legacy workspace-wide teacher behaviour stays until explicit tenant opt-in and grant backfill verification; enforce on one slice, preserve 404/403 contract, no unintended cross-tenant disclosure. После пилота новые workspaces default restricted by approved policy. Для старых workspace владелец назначает права; без assignment не делать автоматическую выдачу широких финансовых прав. SaaS admin отдельно, не наследует доступ к private pupil content.

## Следующая конкретная операция

1. SA-00: узкий production smoke только на разрешённом synthetic workspace, без реальных учеников, с проверкой опубликованных bytes, catalog flag, launch/join/return/reload/результата; при недоступности оставить NOT_RUN. Диагностировать отдельно существующий FAIL native homework (line 1485) на синтетическом стенде, не запускать весь suite автоматически.
2. SA-01 продолжить: завершить endpoint/resource grant inventory и подтвердить runtime DB role/backup/PITR, staging separation, baseline authenticated API p95/query counts + realtime ack/replay на выделенном стенде; согласовать proposed role matrix. Не тестировать production реальными записями.
3. SA-02 first slice: только после согласования матрицы — characterization tests текущего доступа, additive grants migration и centralized class resource policy за флагом; тесты класса, доски и интерактивов, две независимые рабочие области и два преподавателя в одном workspace, owner/teacher/student/viewer/revoke, без изменения scoring, IDs, transport. Отдельно SEC-02 session lifecycle; не ломать legacy access clients.

Статусы SA-00 PARTIAL/BLOCKED (authorized live NOT_RUN); SA-01 IN_PROGRESS (static baseline готов, runtime evidence/role matrix/restore не закрыты). SA-02 NOT_STARTED. Код, production configuration, секреты и реальные данные не менялись.
