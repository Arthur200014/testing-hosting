# SA-02 — проект границ разрешений преподавателей (SEC-01/03/05)

Статус: базовая матрица утверждена владельцем 04.12.2026, не включена в production. Детали минимальных полей, дополнительных операций и отдельного finance grant уточнять только при расширении сверх утверждённого доступа. Legacy workspace не переключать автоматически. Основа: [security baseline](tas-security-baseline-2026-12-04.md), [architecture](../../.ai/architecture.md), [ClassResourceAccess](../../platform/src/Platform.Api/IdentityAccess/ClassResourceAccess.cs), [WorkspaceAccessEndpoints](../../platform/src/Platform.Api/IdentityAccess/WorkspaceAccessEndpoints.cs). Снимок runtime-кода после PR #168: 4b4fc3c. Не считать создание отдельных ролей полным ограничением доступа, пока все пути чтения и записи не покрыты.

**Актуализация 05.12.2026:** интегрированный #217 и cookie CSRF #221 уже в main, isolated coverage остаётся доказательством только synthetic policy. Следующий функциональный срез — постоянный workspace mode с совместимым legacy default, без автоматического переключения; shadow отдельно. Инфраструктурная production-приёмка остаётся отдельной от предрелизного merge по решению владельца. Текущий handoff — [tasks.md](../../.ai/tasks.md).

## Целевые разрешения

| Действие | Владелец workspace | Преподаватель с назначением | Преподаватель без назначения |
|---|---|---|---|
| Управлять командой, назначениями, правами | Да | Нет | Нет |
| Просматривать конкретный класс, расписание, список участников | Да | Да, только назначенный класс | Нет |
| Проводить урок, работать с доской/интерактивом | Да | Да, в назначенном классе | Нет |
| Выдавать ДЗ, проверять ответы, смотреть результаты | Да | Только работы в разрешённом учебном контексте | Нет |
| Видеть глобальную историю ученика, контакты, заметки | Да | Не автоматически; отдельно определить минимальные поля/контекст | Нет |
| Создать/архивировать класс, изменить состав, пригласить ученика | Да | Только отдельное разрешение; по умолчанию нет | Нет |
| Общая библиотека | Да | Чтение общих материалов; изменение своих или явно разрешённых | Чтение общих материалов |
| Финансовый журнал, оплата, возврат, абонементы | Да | Только отдельное finance.read/finance.write | Только отдельное finance.read/finance.write |
| Независимые доски | Существующая owner/share policy | Собственные или явный share | Собственные или явный share |

Ученик сохраняет только собственную активную membership, approved enrollment, participant/permit и private stream. Представитель — отдельный ограниченный scope; не наследует преподавательские права. SaaS admin не получает неявное чтение частных материалов. Владелец не превращается в универсального администратора чужих workspace.

## Модель хранения (проект, миграцию не применять)

- WorkspaceAccessMode: legacy (поведение текущих workspace), restricted (явные grants, deny by default). Отдельно режим shadow для сравнения решений, не являющийся enforcement; переключать только owner-authorized operation после проверки полного покрытия, не глобальным env flag.
- Два relation sets для индивидуального/группового назначения (или единая таблица с двумя nullable FK и exactly-one check). Обязательные workspace+membership FK и workspace+class FK, уникальность действующего grant по классу/преподавателю, никакого полиморфного ID без FK. Ссылаться на WorkspaceMembership, не глобальный TeacherUser. Роль teacher и активность проверяются при выдаче и при каждом использовании. Owner bypass только после текущей workspace/session проверки.
- Минимальный grant: учебный класс, teacher membership, разрешённая операция/набор permissions, creator membership, revision, created/revoked timestamps; изменение/отзыв атомарно с audit record, scoped idempotency key. Не превращать grant в долговечный capability-токен. При отзыве membership не оживлять старые grants автоматически после приглашения; явное решение владельца.
- Отдельные finance grants и управление ими. Не выводить доступ к оплате из доступа к ученику/уроку. Сохранить суммы, ledger, receipts и финансовую историю.
- Ограниченный SQL query scope используется и при списках, и при отдельных объектах; не загружать весь workspace с фильтрацией в браузере. В mutation транзакционно проверить актуальный grant/владельца, чтобы параллельный отзыв не разрешил новую запись. Договориться о блокировках/линеаризации с revoke; ранее подтверждённые операции не стирать.

## Карта rollout: места, которые должны использовать единый scope

Номера строк относятся к Program.cs в 4b4fc3c; при реализации сверять актуальный SHA. Это карта потребителей, не утверждение о наличии доказанной утечки в прежнем workspace-wide режиме.

| Граница | Код/маршруты | Условие restricted |
|---|---|---|
| Классы и группы | Program.cs 317–433, 736–846; TeacherClassService, TeacherGroupService, invitations | Scoped list/read/mutation, отдельно create/archive/roster/invite permissions |
| Расписание и уроки | Program.cs 491–571, 923–998; TeacherLessonService/Correction/History, period preview/plan | Проверить class link и всех участников, в том числе старые lesson-only записи; не отдавать чужое расписание/данные через summary |
| Карточка ученика и история | Program.cs 309–316, 866–922, 1129–1154; directory/editor/feedback/history | Membership видна через разрешённый контекст, агрегаты и глобальная история не обходят scope; create/edit/archive отдельные права |
| ДЗ, тесты, пробники | Program.cs 1100–1286; NativeHomeworkService, TeacherHomeworkReader, TeacherResultsReader | Фильтры catalog/list/detail/grade/assign/exports, групповые мутации по каждому ресурсу; неопределённые legacy attempts не раскрывать без политики владельца |
| Доска | ClassResourceAccess + BoardPrototypeEndpoints (class и lesson permits), SignalRBoardHub, independent share | Текущая проверка на join/read/write/replay, выдача и отзыв permit, lesson route не может обойти class grant; independent board не смешивать с class board |
| Интерактивы | InteractiveEndpoints, InteractiveHub, practice history | Та же class scope для create/list/session/roster/results/replay/submit и feed, private streams остаются изолированными |
| Файлы, библиотека, записи, темы | Program.cs 573–735, 1024–1098; TeacherFileService, TeacherMaterialManagement, LessonRecordingService | Проверить material ownership/share и класс/урок; прямой file/content и recording/source не обходят список; shared assets отдельно |
| Представители/объявления | Program.cs 453–490, 1036–1056; ClassRepresentativeService, ClassAnnouncementService | Приглашение/управление только явный grant, родительские токены отдельно; передача класса не выдаёт чужие контакты |
| Финансы | Program.cs 999–1023, Billing/TuitionLedgerEndpoints.cs | Owner или отдельно утверждённые finance.read/write; повтор платежа/отмена и аудит |
| Команда | WorkspaceAccessEndpoints | Owner-only; запрет self-escalation, cross-tenant assignment и выдачи владельца |

## Очерёдность безопасной реализации

1. Базовая матрица и сохранение действующих аккаунтов утверждены 04.12.2026. Владелец сообщил о weekly backup; подтвердить private DB role, restore/PITR, retention и необходимые права миграции. Не начинать additive schema в production до этого. Допустима реализация в изолированной ветке/БД.
2. Создать additive schema и owner-only assignment API в изолированной БД. Existing workspace остаётся legacy. Проверить composite FK, роль, idempotency, конкурентный revoke, запрет escalation и отсутствие изменения данных класса/уроков.
3. Shadow-evaluation на одной синтетической области: списки классов + class/lesson board + Interactive API/Hub. Сравнить legacy vs proposed decisions, не логировать имена/работы/токены. Нельзя объявить workspace restricted, пока параллельные API открыты.
4. Перенести последовательно schedule/lesson → pupil/history → homework/results → file/recording/representative → finance. Каждый срез имеет список read/write endpoints, общую resource policy, проверки list/detail/mutations, mixed resource batch, two workspace/two teacher and revoke. Не включать глобальный RLS и не менять scoring/IDs.
5. Проверить цельный restricted synthetic workspace, включая прямые API, board permits/connected hubs, legacy lesson routes, search/report/aggregate и файл по прямому ID. Owner visibility parity; denied user получает безопасный 404/403 согласно старому контракту. Только затем canary opt-in с подтверждённым списком grants и owner rescue. Старые workspace не переключать автоматически. Новые workspace restricted-by-default лишь после подтверждённого rollout.
6. RLS — отдельная defense-in-depth стадия после runtime/migration-role audit: transaction-local tenant context, non-owner role without BYPASSRLS, pooled/raw SQL/worker tests, rollback/restore. До этого основной барьер — application policy + composite FK.

## Критерий для дальнейшего решения

Не вводить ограниченный доступ только в ClassResourceAccess: через другие ресурсы это даст неполную защиту. Сначала существующая совместимая foundation (#168), затем grants в shadow, затем end-to-end rollout. При недоступности инфраструктурных сведений готовить только изолированные ветки. SEC-02 persistent student session — отдельный срез (#172), не заменяет grants.

## Первый implementation slice

[PR #175](https://github.com/Arthur200014/testing-hosting/pull/175) draft: one assignment history relation with exactly-one class FK, composite tenant keys, active unique indexes, immutable create request ID and revoked metadata; fixed teacher educational grant, no finance privilege. Owner-only API mapped only in isolated IntegrationTests/Staging with explicit flag; list shadow method not wired to live consumers. Team revoke transaction shares existing lock and revokes grants; prior schema without table remains compatible. [Production gate/runbook](../deployment/sa02-class-assignments-rollout.md). Initial target tests PASS on 7163667, later added DB FK/race/pre-migration tests, exact latest CI must pass before acceptance. No restricted mode, no automatic change to existing accounts.

## Актуальное состояние реализации

[Изолированный restricted pilot и точные CI](sa02-restricted-pilot-evidence-2026-12-04.md) заменяют первоначальный статус выше. Drafts до #184, #182 tests-only merged. Фактический restricted enforcement только в IntegrationTests и только для одного точного синтетического workspace; не production mode. Закрытые неохваченные routes не считаются реализованными. Финансы explicit workspace-wide, shared read не даёт edit. Перечень оставшихся потребителей и production gate — в evidence.

## Актуализация после #222–#223 (05.12.2026)

- #222 merged `1e372515757c5d7ad7a246c7baec64acc3643414`: additive persistent WorkspaceAccessModes with tenant FK, legacy default, revision/actor audit, irreversible nonempty Down; [47521123761](https://github.com/Arthur200014/testing-hosting/actions/runs/47521123761) 4/4 PASS.
- #223 exact `66f1f3c62c1979a53468fa9af4dcc45d33ea513f`, merged `79c531aa03837227e70a5669426da6aa1b47da5a`: all 16 workflow runs SUCCESS; optional board group/soak jobs skipped by scope. [HTTP 47522916432](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916432) 42/42, [restricted cabinet 47522916337](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916337) 20 checkpoints, [hosted realtime 47522916358](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916358) 30 checkpoints PASS using persisted mode, not the test override. [Import 47522916378](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916378), [inventory 47522916395](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916395), [board 47522916386](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916386), [RT-04 47522916415](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916415) SUCCESS. Unified async mode decision across HTTP/owner grants, SignalR/board/interactive, raw transactional writers, credentials and UI restore; no stale mode cache. Five legacy importers explicitly deny restricted workspaces (dry-run/apply); restricted import is not implemented. Existing workspaces default legacy; synthetic test override remains isolated. No live activation, mode-changing endpoint, or latest deployment verification. Mode assumed stable during runtime; online change is unsafe until in-flight write fencing is implemented and tested.

**Следующая проверяемая операция SA-02:** owner-controlled activation with explicit confirmed class/finance/material grant manifest, no silent default change, owner rescue, and proof that in-flight legacy HTTP/SQL/realtime writes and previously issued permits cannot cross the transition. A maintenance-only transition with verified exclusive admission/quiescence is acceptable if tested; do not add an online toggle or execute live SQL without those guarantees. Verify legacy parity and two workspace isolation across the transition, and merge tested code immediately per owner decision. SA-02 IN_PROGRESS; SA-03 only after functional closure. Private backup/PITR/restore/roles and actual deployment remain unverified prerelease gates.
