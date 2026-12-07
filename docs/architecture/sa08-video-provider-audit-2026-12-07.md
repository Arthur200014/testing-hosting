# SA-08 — аудит Call Lab и контрактов видеопровайдеров

Дата: 07.12.2026  
Проверенная база: `main` `40e375b620e3f7bfa9689de705bfa1510d7a5af0`  
Статус: **аудит завершён; провайдер не выбран; production-интеграции нет.**

## Краткий вывод

В репозитории есть три независимых эксперимента, но нет интегрированного TAS VideoConferencing:

1. Встроенный звонок Call Lab — отдельный 1:1 WebRTC через публичную сигнализацию PeerJS.
2. Создание встречи Telemost — ручной GitHub Actions workflow, который получает OAuth-токен из Secret и создаёт встречу через REST API.
3. `call-lab/server.js` — альтернативный экспериментальный Node.js proxy для создания встреч; README прямо говорит, что в GitHub-only варианте он не используется.

В `Platform.Api` нет модуля VideoConferencing, сущностей CallSession/CallParticipant, API endpoints, provider adapters или LiveKit SDK/deployment configuration. В проверенных Call Lab/Platform.Api файлах provider credentials не обнаружены; существующий Telemost workflow только ссылается на GitHub Secret `TELEMOST_TOKEN`, значение которого не читалось. Вызовов реального API и создания встреч при этом аудите не выполнялось.

**Ни Telemost, ни LiveKit не утверждается как выбранный основной или резервный провайдер.** Ранее записанное в архитектуре «Telemost основной / LiveKit резервный» было предварительной гипотезой; после проверки возможностей эту иерархию нужно считать снятой до отдельного решения.

## 1. Инвентаризация текущего Call Lab

### 1.1. PeerJS / WebRTC

Файл: `call-lab/index.html`.

- UI получает камеру и микрофон через `getUserMedia`; при отсутствии камеры допускает audio-only.
- Создаёт случайный peer ID с префиксом `clab-`, приглашённый входит по query-параметру `room`.
- Используется публичный PeerJS signaling server; в ICE-конфигурации заданы только публичные Google STUN-серверы. TURN не настроен.
- Сценарий рассчитан на двух участников и допускает только один удалённый видеопоток.
- Есть mute/camera toggle, завершение звонка и демонстрация экрана через замену видеотрека. Захват системного аудио при демонстрации экрана не реализован.
- Нет серверной проверки TAS workspace, членства в классе/уроке, роли, срока действия приглашения, отзыва участника или жизненного цикла комнаты. Сам по себе случайный peer ID не является авторизацией.
- Нет доказанной работы за сетями, где необходим TURN; интерфейс прямо предупреждает об этом.

Вывод: это полезный локальный UX/WebRTC эксперимент, но не provider adapter и не безопасная основа для приватных уроков.

### 1.2. Telemost GitHub Actions workflow

Файлы: `.github/workflows/telemost-create.yml`, `call-lab/README.md`.

- Workflow запускается вручную через `workflow_dispatch`.
- OAuth-токен берётся из GitHub Secret `TELEMOST_TOKEN`; workflow не передаёт его в frontend.
- Запрос создаёт конференцию через `POST /v1/telemost-api/conferences` с `waiting_room_level: PUBLIC`.
- После HTTP 201 `join_url` записывается в GitHub Actions Summary.
- Репозиторий публичный, поэтому Summary и ссылка встречи доступны посетителям публичного репозитория. README уже предупреждает не использовать этот вариант для конфиденциальных звонков.

**Риск:** `PUBLIC` отключает комнату ожидания и позволяет сразу присоединиться всем, у кого есть ссылка. Ссылка — фактически bearer-capability: её утечка раскрывает доступ к встрече. Публичный Actions Summary делает этот риск прямым, а не теоретическим.

Этот workflow нельзя использовать для реальных занятий или ученических данных. В рамках аудита workflow, Secrets и ссылки не менялись.

### 1.3. Альтернативный Node.js proxy

Файл: `call-lab/server.js`; запуск описан в `call-lab/start-local.sh`.

- Сервер хранит `TELEMOST_TOKEN` только в environment и проверяет `ADMIN_PIN` через constant-time comparison.
- Есть CORS allowlist и ограничение 20 запросов в минуту на IP, но это не аутентификация пользователя TAS и не workspace authorization.
- Запрос без заголовка Origin допускается; следовательно, CORS нельзя считать защитой endpoint.
- PIN общий для сервера, не привязан к teacher identity, workspace, уроку или роли. Нет короткоживущего join credential для конкретного участника.
- Rate-limit хранится в process-local Map; это не распределённый лимит и записи по уникальным IP не имеют общего bounded cleanup.
- Endpoint создаёт ту же встречу с `waiting_room_level: PUBLIC`; нет durable CallSession, idempotency key, participant list/revoke, reconciliation или надёжного end-room lifecycle.
- `/api/health` публично сообщает булев признак готовности Telemost credentials.

Вывод: эксперимент не подключён к TAS и не должен переноситься в Platform.Api как есть. Одной замены Node.js на C# недостаточно — сначала нужны tenant-scoped session model и серверная авторизация.

## 2. Сравнение возможностей по публичным контрактам

Сверены публичные API-документы Yandex Telemost и LiveKit на 07.12.2026. «Не найдено» означает, что capability не подтверждена просмотренными публичными API reference; это не утверждение о невозможности через закрытые функции продукта.

| Возможность | Яндекс Телемост REST API | LiveKit |
|---|---|---|
| Создать встречу/комнату | Да: `POST conferences`, возвращает `id` и `join_url` | Да: RoomService `CreateRoom`; комната также может создаваться при первом join, если включён auto-create |
| Ссылка/credential участника | Общая `join_url`; отдельный подписанный credential на participant/role в просмотренном API не найден | Да: подписанный JWT с room, opaque identity, expiry и video grants |
| Ожидание/допуск | `PUBLIC`, `ORGANIZATION`, `ADMINS`; PUBLIC отключает waiting room | Admission строится на серверной выдаче room-scoped token и настройках комнаты; это не тот же API-контракт, что Telemost waiting room |
| Роли и publish/subscribe | Есть cohosts (до 30), но отдельные per-participant publish/subscribe grants в просмотренном REST API не найдены | Да: `roomJoin`, `roomAdmin`, `canPublish`, `canSubscribe`, `canPublishSources` и другие grants |
| Список/отзыв участника | API list/remove participant в просмотренной конференционной reference не найден | Да: List/Get/RemoveParticipant, UpdateParticipant, UpdateSubscriptions |
| Завершение комнаты | Delete/end conference endpoint в просмотренной reference не найден | Да: DeleteRoom принудительно отключает участников |
| Запись | Автооблачная запись, если она доступна организатору и включена для организации; настройка может применяться к следующему использованию ссылки | Egress API; требуется отдельная настройка хранения и прав |
| Трансляция | Опциональный `live_stream` с `watch_url` и уровнем доступа | Ingress/Egress |
| Чат/данные | Отдельный Chat API: чтение/поиск; документация указывает, что через него нельзя создавать чаты, управлять участниками, отправлять/изменять сообщения | Room data messages и серверный `SendData` |
| События/health | GET conference info даёт состояние/параметры встречи; отдельный provider health/webhook lifecycle для TAS не подтверждён | Webhooks для room/participant/track/egress/ingress; health и события требуют собственной проверки |
| Media path | Внешняя инфраструктура и клиент Telemost; TAS не управляет медиапотоком через просмотренный REST API | Browser ↔ LiveKit SFU; медиапоток не должен идти через ASP.NET API или SignalR |
| .NET backend | Обычный HTTP REST adapter; официальный .NET SDK в просмотренной документации не указан | Есть community .NET SDK, но он не входит в официальный список SDK LiveKit; оценка пакета/поддержки/безопасности обязательна до adoption |

### 2.1. Telemost: подтверждённые возможности и ограничения

Публичная conference reference документирует три основных операции: создание, просмотр и изменение конференции. Создание поддерживает waiting room, cohosts, параметры трансляции, автоконспектирование и автоматическую облачную запись. В PATCH документированы изменения параметров встречи, трансляции и списка cohosts.

Важные ограничения для TAS:

- `join_url` — общая ссылка, а не отдельный короткоживущий credential, ограниченный workspace, participant и ролью.
- `PUBLIC` означает отсутствие комнаты ожидания; для частного занятия это небезопасное значение по умолчанию.
- `ORGANIZATION` и `ADMINS` дают уровни допуска, но не заменяют TAS authorization и не задают granular publish/subscribe права ученика/преподавателя.
- В просмотренной публичной conference reference не обнаружены операции list/remove participant и delete/end conference. До получения документированного подтверждения нельзя обещать отзыв доступа или закрытие комнаты из TAS.
- Запись и автоконспектирование зависят от организационных настроек и прав; включать их автоматически нельзя.

Документация об аккаунтах содержит расхождение: обзор API требует аккаунт на домене организации в Яндекс 360 для бизнеса, тогда как страница создания упоминает возможность создать обычную публичную встречу с личным Яндекс ID. Ранее полученный владельцем ответ поддержки Яндекса также указывал, что API видеовстреч доступен только в рамках Яндекс 360 для бизнеса и требует доменного аккаунта для каждого преподавателя. Поэтому фактический доступ нужно подтвердить на предназначенном бизнес-аккаунте до любого adapter work; личный `@yandex.ru` нельзя считать поддержанным вариантом.

Предварительный вывод: Telemost может быть ограниченным внешним meeting-link provider, но его нельзя считать эквивалентом provider с полноценным participant lifecycle и scoped join credentials без дополнительных подтверждений от Яндекса.

### 2.2. LiveKit: подтверждённые возможности и security caveats

Публичные документы LiveKit описывают:

- JWT access tokens, подписанные API secret, с room, participant identity, expiry и video grants.
- RoomService: create/list/delete room; list/get/remove participants; update permissions/subscriptions; send data.
- Webhooks для room, participant, track, egress и ingress событий.
- Egress для записи/стриминга и Ingress для внешних потоков.

Критические детали безопасности:

1. Не помещать реальные имена, email и другие PII в room name или participant identity; использовать opaque IDs.
2. Не полагаться на defaults: документация указывает, что пропущенные `canPublish`, `canSubscribe` и `canPublishData` разрешения могут быть выданы по умолчанию. Запрещённые возможности нужно выставлять явно в `false`; источники публикации ограничивать через `canPublishSources`.
3. Participant token должен иметь только `roomJoin` и нужные media grants. `roomCreate`, `roomAdmin`, `roomRecord` и прочие административные права не выдавать ученику или обычному преподавателю.
4. Удаление участника и отзыв токена отличаются между LiveKit Cloud и self-hosted: Cloud поддерживает token revocation, но cutoff сохраняется 10 минут после RemoveParticipant/UpdateParticipant; затем неистёкший token может снова приниматься. Self-hosted удаление участника само по себе не инвалидирует ранее выданный token. LiveKit автоматически обновляет токены уже подключённых клиентов; expiry не отключает активное соединение. Короткий TTL сам по себе не является механизмом немедленного отключения.
5. Нужно отключить auto-create: по умолчанию join несуществующей комнаты создаёт её, поэтому старый токен может повторно открыть удалённую комнату. Для LiveKit Cloud это настройка проекта «Automatically create rooms on participant join»; для self-hosted — `room.auto_create: false`. После отключения участники могут входить только в заранее созданные комнаты. Нужны контролируемое создание комнаты, уникальный room ID на generation и закрытие старой generation. После RemoveParticipant не выдавать участнику новый токен, пока его доступ не восстановлен отдельной авторизацией.
6. Webhook signature validation, защита от replay, idempotency и повторная проверка текущего workspace/participant нужны на стороне TAS; событие провайдера не должно самостоятельно выдавать права.

В официальном перечне LiveKit server SDK .NET не указан. Существуют community NuGet/GitHub проекты для .NET Server API и RTC; это не равно официальной поддержке LiveKit. Ничего из этого в репозиторий не добавлялось.

## 3. Требования к TAS provider-neutral контракту

Независимо от будущего выбора, источником истины должен быть TAS, а не провайдер:

- `CallSession`: opaque ID, WorkspaceId, ClassId/LessonId, state, provider key, provider room ID, generation, idempotency key, timestamps.
- `CallParticipant`: opaque participant ID, WorkspaceId/CallSessionId, TAS user or student membership ID, validated role, provider identity, joined/removed timestamps, credential expiry.
- Workspace и роль определяются по проверенной TAS session + membership + назначению класса/урока. Не принимать `workspaceId`, `roomId`, `role` или provider grants как доверенные данные из браузера.
- Join credential выдаётся только после повторной проверки активной CallSession и актуального доступа к уроку/классу. Секреты и join URL не попадают в логи, analytics, URL общего назначения или публичные CI artifacts.
- `generation` увеличивается при смене provider room. В каждый момент допустима одна активная generation; create/retry должен быть идемпотентен и не создавать вторую комнату.
- Переключение сначала ручное. Автоматический failover и обещание seamless migration запрещены до доказанной проверки состояния, отзыва старого участника/room и повторного подключения.
- Идентификаторы урока, доски, попытки и прогресса не меняются при reconnect/failover.
- Recording — отдельная опция с явным согласием, индикацией, retention/deletion policy и приватным storage; по умолчанию выключено.

Не следует заставлять Telemost и LiveKit реализовывать одинаковые capabilities фиктивно. Контракт должен явно описывать capability matrix и поддерживать отсутствие операций у ограниченного provider. Если provider не умеет безопасно выдать scoped join или отозвать участника, его adapter должен честно объявить это ограничение, а сценарий TAS — не обещать неподдерживаемое поведение.

## 4. Следующий безопасный шаг

Следующий implementation slice: provider-neutral C# domain contracts для CallSession/CallParticipant/generation и test-only FakeVideoProvider с целевыми contract tests. Без реального provider SDK, credentials, API calls, DB migration, endpoint exposure, feature flags, deployment или cost commitment.

Минимальные тесты этого среза:

- две роли в синтетической комнате;
- отказ для чужого workspace, неподходящей роли и истёкшего join credential;
- повтор create с тем же idempotency key не создаёт вторую комнату;
- provider outage переводит CallSession в контролируемое состояние;
- reconnect/failover увеличивает generation, но сохраняет lesson/board/attempt IDs;
- старый generation не может повторно подключиться или стать активным после переключения.

Реальные Telemost и LiveKit adapters, LiveKit staging/SFU/TURN, Telemost credentials, коммерческие условия и любые затраты — отдельные решения владельца. Они не входят в этот audit.

## 5. Что не выполнялось

- Не создавались реальные встречи и не использовались Telemost OAuth credentials.
- Не читались и не менялись GitHub Secrets.
- Не устанавливались LiveKit SDK, Docker images или media infrastructure.
- Не менялись Timeweb, рабочая БД, feature flags, существующие HTML-домашки и публикация GitHub Pages.
- Не выполнялись сетевые/TURN, media quality, recording, cost или нагрузочные проверки.
- Этот документ — аудит кода и публичных контрактов, а не доказательство production readiness.


## 6. Источники и границы проверки

### Код репозитория

- `call-lab/README.md`, `call-lab/index.html`, `call-lab/server.js`
- `.github/workflows/telemost-create.yml`
- `platform/src/Platform.Api/Program.cs` и дерево `platform/src/Platform.Api` на проверенном SHA
- `.ai/architecture.md`, `.ai/rules.md`, `.ai/tasks.md`

### Публичная документация провайдеров

- [Яндекс Телемост — обзор API и требования к аккаунту](https://yandex.ru/dev/yandex-360/telemost/ru/)
- [Яндекс Телемост — создание видеовстречи](https://yandex.ru/dev/yandex-360/telemost/ru/conferences/conference-create)
- [Яндекс Телемост — просмотр параметров встречи](https://yandex.ru/dev/yandex-360/telemost/ru/conferences/conference-read)
- [Яндекс Телемост — изменение параметров встречи](https://yandex.ru/dev/yandex-360/telemost/ru/conferences/conference-update)
- [LiveKit — access tokens and grants](https://docs.livekit.io/frontends/reference/tokens-grants/)
- [LiveKit — RoomService API](https://docs.livekit.io/reference/other/roomservice-api/)
- [LiveKit — room management and automatic room creation](https://docs.livekit.io/intro/basics/rooms-participants-tracks/rooms/)
- [LiveKit — webhooks](https://docs.livekit.io/reference/api/projects/webhooks/)
- [LiveKit — official SDK reference](https://docs.livekit.io/reference/)
- [Community LiveKit .NET SDK repository](https://github.com/pabloFuente/livekit-server-sdk-dotnet)
- [Community LiveKit .NET server package](https://www.nuget.org/packages/Livekit.Server.Sdk.Dotnet/)

Проверялись публичные документы и исходники, а не работающие учётные записи, приватные тарифы, реальные встречи, сетевой маршрут или media quality. Документация провайдера может измениться; перед adapter implementation нужно повторно сверить конкретные endpoints, account entitlement и revocation semantics.


## 7. Contract implementation checkpoint — 07.12.2026

A provider-neutral C# contract slice has been implemented on the separate branch `feature/sa08-video-contracts`, rebased independently onto main without the browser-harness safety PR #275. No provider was selected and no provider SDK was added.

Implemented in this slice:

- `IVideoProvider` room creation contract with a workspace-scoped idempotency key requirement.
- Optional capability contracts for scoped join credentials, participant revocation, room termination and health checks.
- `CallSession`, `CallParticipant`, workspace-derived `CallActor`, create/join/generation requests and storage/access-policy interfaces.
- `CallSessionCoordinator`: teacher-only creation, workspace-scoped lookup, access-policy enforcement, short-lived (maximum ten-minute) scoped credentials, token redaction/non-persistence, idempotent create, reconnect identity stability and manual generation rollover.
- Generation rollover uses an atomic compare-and-swap store contract. The session remains Provisioning until the previous room is terminated; failure moves it to Degraded and blocks joins. A retry with the same expected generation returns the already-active generation.
- Test-only `FakeVideoProvider`; no concrete LiveKit or Telemost adapter.

Targeted GitHub Actions run [47720845365](https://github.com/Arthur200014/testing-hosting/actions/runs/47720845365) passed: `scope=video`, PostgreSQL integration skipped, 15/15 `VideoProviderContractTests` passed, gate passed.

Not included: DI registration, runtime endpoint, persistence implementation, database migration, feature flags, provider credentials/SDK, deployment or cost assumptions. The next contract slice is participant revocation and explicit session termination. Owner approval on 07.12.2026 permits PR #276 alone to merge into main after successful targeted checks; native Timeweb auto-deploy is acceptable. PR #275 remains excluded. No real provider or infrastructure change is authorized.

Additional targeted verification on the earlier stacked head `340559f8b03849923543038756e82b53e2218a8c`: [47796752203](https://github.com/Arthur200014/testing-hosting/actions/runs/47796752203) 20/20 passed, including synthetic token invalidation, participant removal, overlapping rollover, in-flight stale join rejection and independent room idempotency keys. These are fake-provider semantics, not proof for a real adapter. The detached head must pass its own CI before merge.
