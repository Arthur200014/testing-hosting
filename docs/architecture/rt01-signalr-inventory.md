# RT-01 — инвентаризация и изолированный вертикальный срез

База main: 5973d9792ea49273d699e8cdda43123435e80732. Статус: изолированный CI 47114398581 (`8d0d53b`) BUILD PASS, 5/5 тестов PASS. Production не изменён. RT-02 начат, отдельная схема fixture `tas_board_rt02_test` только для тестов; legacy checkpoint/tail/files read + append, включая Node-compatible digest, идемпотентность скомпактированных кадров, проверку ссылок и атомарный seq. CI 47115418385 BUILD PASS, 5/6 PASS; fixture scope GUID исправлен, повторный CI обязателен. Запись checkpoint/files пока не реализована.

| Контур | Актуальные файлы и контракт |
|---|---|
| Timeweb | platform/Dockerfile; Boards/HostedBoardPilot.cs: Node relay 127.0.0.1:18448, YARP /board-pilot/cabinet, /board, /socket.io, приватный relay header; production флаги без изменений. |
| Доступ | Boards/BoardPrototypeEndpoints.cs; ClassBoardAccess.cs; IndependentBoardEndpoints.cs; IndependentBoardSharing.cs. Подписанный permit 5–120 секунд, workspace/board/user/role, проверка живой авторизации, lesson/class/grant. Доска класса имеет стабильный class-kind-GUID ID. |
| Ключи | HMAC-SHA256 tas-board-scene:v1 + workspace + board, keyVersion=1; AES-GCM client, IV 12 bytes; checkpoint AAD со scope/base. Серверное доверие, не E2EE. |
| Socket.IO | board-prototype/transport.mjs, room.mjs, access.mjs: submit, replay, replay:cancel, file:put/get, checkpoint; live access до/после операции; ожидание replay и sweep. |
| Хранение | board-prototype/postgres.mjs: tas_board_pilot board_heads/frames/checkpoints/receipts/files, row lock, ordered seq, exact retry/digest, atomic COMMIT, checkpoint + tail, file refs. 10k frames, 32MiB, 256KiB frame, 2MiB checkpoint. |
| Клиент | editor/scene-client.mjs: permit renewal, offline queue, retry with same messageId, replay ordered seq, AES-GCM, attachment restore; editor/reconcile.mjs: versions, tombstones, deterministic index repair; main.jsx: Excalidraw UI. |
| Проверки | TeacherSessionTests.BoardPrototype.cs, board-prototype/*test.mjs, api-browser*, group-browser, parallel-browser, scripts/calendar-real-browser.sh; historical baseline only. |

RT-01: Hub /hubs/board-rt01 (WebSocket, flag BoardSignalR:Enabled default off, only IntegrationTests + disposable platform_tests DB/role/host); signed permit argument, shared server access predicate, bound scope, Join/Leave/Submit/Replay, bounded page (8), operation GUID + actor, commit before ack, repeatable-read replay, 30 invocations/sec per connection. No direct group broadcast (pull after current access check avoids leaking to revoked listeners). No production route, no legacy scene read/write; isolated schema tas_board_rt01_test. This is a protocol slice, not legacy-compatible storage: no file refs/checkpoint, no scene conversion, no SDK/editor switch, no cursor/presence, no automatic reconnect or idle sweep yet. RT-02 requires compatibility/fencing and actual editor tests; RT-03 load, backup/rollback and separate approval.

Targeted CI: rt01-signalr.yml — real teacher/student login, separate workspaces, signed permits, WebSocket JSON hub protocol, commit/retry/conflict, replay on fresh host, revoked membership, disabled flag, legacy permit regression. No browser/load claim. Process termination/DB restart, simultaneous edits and all legacy file/checkpoint/reconciliation tests remain gates. No production config or data changes.
