# Задачи TAS

Здесь ведутся активная задача, одна ближайшая проверяемая операция и отложенные решения. Готовые релизы и решения переходят в [memory.md](memory.md).

## Активная очередь и ближайшая операция (04.12.2026)

**Решение владельца: утвердить гибридную целевую архитектуру, затем исправлять поэтапно с сохранением существующего поведения.** Сейчас только документация; implementation NOT_STARTED. Следующая операция SA-00: сверить публикацию уже слитого пилота «Кухня формул» и фактическую конфигурацию на выделенном синтетическом workspace (если доступно и согласовано), не переносить другие интерактивы и не менять production flags самостоятельно. Затем SA-01 — инвентаризация и security baseline, первым кодовым срезом — единая проверка доступа к назначенному классу/ресурсу после согласования матрицы прав. Не начинать React, S3, AI, LiveKit одновременно. Ни один этап не считается DONE без указанного свидетельства.

## План архитектурного развития SA (обязательный порядок и gates)

| ID / приоритет | Что и как делать | Целевая приёмка / переход |
|---|---|---|
| SA-00 P0 | Закрыть текущий RT-05 pilot release: PR #162–164, legacy direct/TAS launch, результаты, карточка занятия. Сверить latest main, CI, опубликованную версию и флаг; не повторять старые тесты без изменения. | Git evidence + узкий live smoke при наличии доступа, синтетика; если недоступен — NOT_RUN и не расширять rollout. |
| SA-01 P0 | Инвентаризировать реальные endpoints, hubs, DB schemas, файлы, grants, cookie/token flow, call-lab, workflows, legacy writers. Карта модулей/зависимостей, threat model, приоритеты P0/P1/P2, матрица ролей и назначений; замер baseline API/DB/realtime и подтверждение backup/PITR/RPO/RTO. | Список воспроизводимых рисков с path/line и целевыми тестами, отдельное согласование изменений прав и production settings. Не считать потенциальный риск доказанной утечкой. |
| SA-02 P0 | Security foundation по одному resource: policy/tenant context, owner/teacher/student/representative и назначенные классы, единый session revoke, API+Hub+file+job permissions; затем оценить RLS с отдельной runtime role, migration role, transaction-local scope. CSP, secret/dependency checks, rate limits, audit. | Two-workspace negative tests, чужой ресурс, viewer, revoked token/connection, concurrent role change, raw SQL и pooled connection для RLS; совместимость прежних законных сценариев. RLS не включать глобально без staged proof. |
| SA-03 P0 | Safe release foundation: staging изолирована, selective CI path/dependency matrix, restore drill на отдельной БД, telemetry/correlation, health/readiness, canary flags, контрактная совместимость, rollback/roll-forward policy. | Restore с проверкой counts/relations/receipts/scene/hash; целевые smoke и rollback совместимой версии; доказать отсутствие записи в production. Никакого полного load suite для docs/UI. |
| SA-04 P1 | Backend modularization: из Program.cs вынести один набор read-only endpoints и DI (например programs), затем классы/ученики/расписание, homework/results, billing, boards, interactive/video/AI boundaries. EF config по модулям, API OpenAPI/TS contract, error mapping; не менять БД при простом переносе. | Контракт snapshot/diff, unit/integration по перенесённому модулю и его реальным зависимостям, старые URLs/status codes/payload и authorization без изменений. Один PR/срез. |
| SA-05 P1 | Performance: baseline cold/warm requests, p95/DB pool/locks/query count; календарь по диапазону, dashboard/library read models и pagination, индекс только по explain на staging; не включать Redis наугад. | До/после одинакового профиля, data parity, timezone/empty/multi-page, не скрывать регрессии. |
| SA-06 P1 | Frontend strangler: подготовить Vite/React/TS strict, shared tokens/API client; пилот read-only → ученики → календарь/классы → ДЗ → библиотека/результаты/финансы → student/representative. TanStack Query после пилота; старые URL, feature flag, no redesign. | Typecheck/build, targeted browser + visual/mobile/focus, session restore, deep links, existing actions/commit/reload, old/new API compatibility. Только зависимые экраны; удалять legacy после parity. |
| SA-07 P1 | Realtime/Interactive Core: вынести предметные проверки из Hub в registry validators, версии событий, private/shared streams, snapshot/replay, quotas, retry/revoke; замер polling, push revision notification только если улучшает нагрузку. RT-05 перенос остальных материалов — по одному и только после отдельного решения владельца. | Пилот formula parity, старый URL и IDs, one writer, no leaks, reconnect/ack retry; нагрузка только при изменении transport/query/limits. Не возвращать Socket.IO. |
| SA-08 P1 | Video module: аудит Call Lab, capability matrix Телемост и LiveKit, C# adapters + CallSession/participants/generation, scoped join credentials; сначала provider stub, затем отдельно LiveKit staging и Telemost contract, manual failover, затем health automation при подтверждении. | Две роли в синтетической комнате, wrong tenant/role/expiry, no duplicate, provider outage, reconnect с неизменными lesson/board/attempt IDs; не обещать бесшовность. Production и расходы отдельно. |
| SA-09 P1 | Object storage & queue: abstraction, приватный S3 с метаданными/checksum, phased copy/verify, retention; durable PostgreSQL job/outbox, .NET worker process, leases/fencing, retry/cancel/DLQ, limits and observability. Подключать только при необходимости и согласовании. | Изолированные fixtures, wrong tenant, size/type/hash, failed upload/recovery, duplicate job/worker crash/lease expiry, API/realtime не блокируется. |
| SA-10 P1 | RT-06 / TAS Studio: JSON Schema и registry, 2–3 компонента theory/math/graph/question, editor+renderer, immutable publish, versioned assignment/session/attempt, SDK; legacy iframe sandbox. Затем 2D/3D, drawing, proof/game/media. | Draft/preview/publish/reopen, old attempt неизменна, shared/personal, invalid schema/unsafe HTML/cross-tenant, teacher preview, математические fixtures. |
| SA-11 P1 | AI Gateway + homework grading MVP: provider abstraction/mocks, versioned prompt/rubric, usage/budgets, deterministic numeric validator, OCR/LLM structured evidence, teacher review, immutable provenance. Отдельный AI worker; SymPy только по необходимости в sandbox. | Golden set по типам задач, ошибки OCR/неоднозначность, injection, quota/cost/retry, исправление учителем; no automatic final grade без согласованного quality threshold. Проверка ПДн/провайдера до реальных работ. |
| SA-12 P2 | RT-07 AI Studio: generate schema document, validation, draft, preview, teacher approval, publication, analytics; никаких arbitrary JS и автоматической публикации. | Schema/math/authorization/injection tests, versioned generated artifact, reproducible provenance, cost limits, учебные результаты не меняются без правил. |
| SA-13 P2 | Media recording/exports, reminders и SaaS admin: consent/recording status, LiveKit Egress or supported provider, private storage/retention, audited support roles, plan/usage/feature flags. | Privacy/ACL/retry, explicit consent, deletion/retention, failed egress; no hidden support access. |
| SA-14 P2 | Измеренное масштабирование: API/worker/media separately, DB tuning, multi-instance state/rate limits/SignalR, Redis/Valkey/backplane/replicas только по bottleneck. Нагрузочный профиль реальных одновременных уроков/видео/AI, стоимость. | Зафиксировать hardware/profile/p95/p99, zero cross-tenant leak/lost confirmed writes, queue lag, network/CPU/DB. 100/500/1000 concurrent profiles по необходимости; 10k registered target не обещание. |

Внутри каждого этапа: fresh main → diff/impact map → одна задача с критериями → тесты затронутого компонента + прямые зависимости → review → релевантный CI → merge → при необходимости live/canary → evidence в memory и следующий шаг здесь. Если блокер, не переходить к следующему рискованному этапу; фиксировать FAIL/NOT_RUN, не скрывать. Независимые низкорисковые работы допустимы только без пересечения с активным срезом. Порядок зависит от gates, не от количества проведённых тестов; решение о расходах, внешнем AI, переключении writers и деструктивных миграциях отдельно.

## Состояние RT и предшествующие релизы

- **Последний релиз** — единое создание класса, PR #154 (`7605e9b`); целевой Chromium/Impeccable PASS, live проверяется.
- **Последний релиз realtime** — PR #157, `ef85d4a` (RT-04, opt-in), слит в main. RT-01/02/03 DONE; RT-03 cleanup PR #156 (`beb4392`), [live 47180288445](https://github.com/Arthur200014/testing-hosting/actions/runs/47180288445) PASS.
- **RT-04** — DONE (реализация и изолированная приёмка, не production rollout). [RT-04 47202056847](https://github.com/Arthur200014/testing-hosting/actions/runs/47202056847), [board regression 47202056878](https://github.com/Arthur200014/testing-hosting/actions/runs/47202056878), [hosted-only 47202057012](https://github.com/Arthur200014/testing-hosting/actions/runs/47202057012) PASS на `8b1cba3`. PostgreSQL + реальные HTML/Chromium, запуск из библиотеки и назначение, три режима, приватная работа и просмотр, совместная «Кухня», восстановление и отзыв доступа, lossless archive до 65536 ревизий при 16 MiB. Production flag OFF; публичная приёмка интерактивов и включение отдельно по согласованию владельца. Post-merge проверка опубликованной среды ещё не подтверждена.
- **Ограничение RT-05** — пилот одного интерактива; инвентаризация остальных допустима, перенос по одному только после отдельного решения владельца. Не менять существующие URL/ID, записи и отчёт 80/20; не включать новый writer до отдельного согласования.
- **Пилот RT-05** — только `EGA/17/formula.html`, PR #162 слит в main (`ef2991c`): [двойной запуск](https://github.com/Arthur200014/testing-hosting/actions/runs/47223151281), [PostgreSQL/SignalR/Chromium](https://github.com/Arthur200014/testing-hosting/actions/runs/47223151061) PASS. Прямая ссылка — Firebase/GAS/Sheets; TAS — PostgreSQL/SignalR без fallback/двойной записи. 04.12 владелец сообщил, что включил `InteractiveLessons__Enabled=true` на Timeweb; фактическая опубликованная конфигурация не подтверждена. Другие интерактивы не переносить до отдельного решения.
- **Журнал практики** — PR #163 (`f17a3ae`) слит: [CI](https://github.com/Arthur200014/testing-hosting/actions/runs/47294031444) PASS. Завершённые раунды в разделе «Результаты», без второго writer и изменения 80/20; 50 последних сессий, дата их создания.
- **PR #164 (`9818a5b`) слит**: контекстный запуск «Кухни формул» из карточки занятия и возврат, выбор утверждённых участников, класс как scope сессии (без новой session→lesson FK). [Целевой Chromium/SignalR/PG CI](https://github.com/Arthur200014/testing-hosting/actions/runs/47294813436) PASS на `b9d87c9`; [rerun fixture CI](https://github.com/Arthur200014/testing-hosting/actions/runs/47295256270) PASS на `31fd5f1`. Production не подтверждён. Следующая операция SA-00 выше.

### Исторические RT ID и связь с SA (RT-06/07 после соответствующих gates SA)

| ID | Задача | Критерий перехода |
|---|---|---|
| RT-01 P0 | Инвентаризация, C# SignalR Core на изолированном стенде | Реальные синтетические сессии, доступ, события, durable save/replay |
| RT-02 P0 | Перенос транспорта Excalidraw | Полная функциональная совместимость, старые сцены/ссылки/ключи/файлы, reconnect и конфликты |
| RT-03 P0 | Приёмка, нагрузка, план безопасного переключения | 21/40 профили, изоляция, восстановление, сравнение baseline, backup/restore через SignalR и один writer (без обратного переключения); production-переход согласовать отдельно |
| RT-04 | SDK интерактивов + библиотека уроков | Пилоты планиметрия №17 и стереометрия №14, три режима, авторизация, сохранение PostgreSQL, ссылки/назначения |
| RT-05 | Поэтапный перенос остальных интерактивов с Firebase/GAS | Сверка каждого сценария и отсутствие двойной записи; старые URL и IDs сохранены |
| RT-06 | Конструктор уроков внутри TAS | Компоненты, черновики, preview, публикация, версии, синхронизация |
| RT-07 | AI-конструктор и аналитика | Генерация типизированных компонентов с проверкой преподавателем; аналитика без изменения отчёта 80/20 |

Подробные технические критерии, ограничения и порядок — в [architecture.md](architecture.md). Не переключать production без отдельного согласования, не удалять действующий relay до подтверждения нового транспорта и не начинать RT-04–07 вместо P0. После подтверждённого перехода Socket.IO удаляется без периода отката на него.

## Отложено

| Тема | Условие возврата |
|---|---|
| Переключение оставшейся записи из GAS/Sheets в PostgreSQL | Отдельное решение владельца. Сверить записи после импорта, подтвердить график и срок хранения резервных копий, определить один источник записи и план отката по каждому сценарию. [Аудит](../docs/architecture/gas-postgres-migration-audit.md) |
| Оптимизация календаря и загрузки кабинета | Возобновить по SA-05 после baseline и security/release foundation; чтение уроков за видимый диапазон. |
| Включение Redis/Valkey | По решению владельца платный Valkey отложен. Текущий режим чтения — PostgreSQL. [Настройка кэша](../docs/architecture/tas-cabinet-cache.md) |


UX-аудит от 02.12.2026 закрыт на уровне реализации и проверок; PR #136 слит в `main` (`81eade7`). Результат перенесён в [memory.md](memory.md). Штатный автодеплой не требует ожидания.

Дизайн-система и emil-design-eng: PR #137 слит (`2a7de42`), целевой браузер и обычные синтетические сценарии PASS. Точная сверка авторизованного SecRep остаётся отдельной возможной задачей при доступе, не блокером; текущий дизайн основан на прежних замерах.

Мобильный кабинет: PR #138 слит (`a2aa2c1`), целевой touch/Chromium и обычные синтетические сценарии PASS. Реальные устройства и Safari отдельно не проверены.

Главная преподавателя по двум скриншотам владельца: PR #139 слит (`3d46661`), целевой Chromium PASS. Не считать остальные экраны совпадающими без отдельных скриншотов. Отсутствующие функции визуально представлены, но отключены; доходы без данных не выдумываются.
