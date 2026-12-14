# Общий клиентский слой интерактивов

## Назначение

Сетевые и сервисные исправления интерактивов должны выполняться в общем
версионированном пакете, а содержание задания оставаться в его HTML.

## Текущая архитектура

Каноническая реализация находится в `shared/interactive/v1/` и не импортирует
код из `EGA/` или `OGA/`. Её можно подключать из EGA, OGA и новых
интерактивов одним из трёх публичных entry points. Внутренние transport/runtime
модули остаются деталями пакета; несовместимые схемы штрихов, курсоров,
presence и игровых событий передаются им как настройки и codecs.

Все 10 realtime-страниц задания №6 продолжают использовать прежние URL
модулей. Файлы `EGA/6/shared/v1/*.js` и `EGA/6/realtime-lifecycle.js` теперь
являются тонкими re-export-совместимостями и ведут к той же канонической
реализации, поэтому второй копии состояния или логики нет. Публичные URL,
игровые правила и Firebase namespaces не менялись.

`EGA/6/dz1.html`–`dz3.html` и все 11 домашних работ `EGA/7`–`EGA/10`
используют общий модуль авторизации, GAS transport и очереди результатов.
Страницы 7–10 импортируют канонический пакет напрямую, а EGA/6 сохраняет
совместимый re-export путь. Содержание домашних работ, payload,
draft/localStorage ключи, provisional login, retry и pagehide-семантика
остаются постраничными.

Оставшиеся 17 домашних работ `EGA/1`–`EGA/5` и `EGA/11` также импортируют
`homework-transport.js` напрямую. Этот единственный модуль хранит GAS URL,
выполняет JSONP-проверку ученика, POST-отправку, проверку ответа и
keepalive-запрос при выходе. Только ответ `{ok:true,saved:true}` позволяет
убрать отправку из локальной очереди; при ошибке модуль показывает
предупреждение. В итоге все 31 страница первой части `EGA/1`–`EGA/11`
используют одну реализацию авторизации и отправки. Это охват октябрьского переноса. В ноябре и декабре также менялась отправка в [ЕГЭ №12](https://github.com/Arthur200014/testing-hosting/pull/126) и [ЕГЭ №15](https://github.com/Arthur200014/testing-hosting/pull/127). Подключение конкретного модуля уточняй по импортам страницы.

Техническая основа интерактивов состоит из трёх файлов в
`shared/interactive/v1/`:

- `platform-data.js` — API/auth/identity/result queues; браузер не обращается
  напрямую к будущей PostgreSQL.
- `platform-realtime.js` — provider-neutral realtime contract с относительными
  путями, транзакциями, подписками, presence, drawing, board и cursor.
- `interactive-runtime.js` — точка композиции без встроенного интерфейса.

`найди ошибку-1.html` и `найди ошибку-2.html` — первый pair-пилот этого API:
каждая страница имеет один shared-import и не вызывает Firebase SDK напрямую.
Их старый относительный import сохранён и разрешается через совместимый shim.

## Единое подключение механики и интерфейса

Для новых интерактивов с совместным уроком используйте
`createInteractiveLessonRuntime` из `shared/interactive/v1/interactive-lesson-runtime.js`.
Он объединяет существующее техническое ядро и общие элементы интерфейса.
Подключайте один визуальный экземпляр на HTML-документ:

- `data` и `realtime` сохраняют контракты прежнего `createInteractiveRuntime`.
- `ui` монтирует панель рисования, состояние участников и формы общего
  урока. Передайте цвет/шрифт в `theme`, тексты в `labels`, а действия
  (вход, создание/восстановление комнаты, рисование и другие команды) в
  `callbacks`. Обновляйте модель панели через `setSession`,
  `setStatus`, `setMembers` и `setTool`. `ui:false` оставит только
  технический слой. Отображение задания и его учебные правила остаются в HTML.
- `results` включается только явно. Задайте отдельный `queueKey` для
  материала и проверенного профиля, `toPayload(result, context)` с устойчивым `eventId` и
  при необходимости свой `submit(payload)`; иначе используется
  `data.submitResult` настроенного провайдера. Пользовательский провайдер
  возвращает подтверждение `{ok:true}` или настраивает `acceptsReceipt`.
  При смене владельца результата пересоздайте подключение с его ключом очереди.
  `results.submit` возвращает
  `saved` только после подтверждения, иначе `queued`. После входа вызовите
  `results.resume()`, если нужно восстановить очередь предыдущего сеанса;
  после включения очередь повторяется при возвращении сети. Ничего не
  отправляется просто от открытия HTML. Для задания без журнала укажите
  `results:false` (это значение по умолчанию).
- `dispose()` освобождает общие элементы и подписки в конце жизни страницы.

Первый пример интерфейсного подключения: [гайд №6](../../EGA/6/gaid.html).
Прямой URL, Firebase namespace `sharedGuides`, `currentSession`,
schema 4, локальный профиль и Apps Script для проверки ученика сохранены.
Гайд по-прежнему не отправляет результаты в таблицу; прежняя синхронизация
ответов и штрихов внутри урока остаётся. Перенос в PostgreSQL/SignalR,
смена прав и подключение остальных интерактивов не входят в этот шаг.

## Принятые решения и границы

- `platform-api.js` — точка выбора серверного API. Сейчас она использует
  `legacy-api-client.js` с действующим Google Apps Script для проверки
  ученика и записи результата. При переходе к ASP.NET Core контракт API
  меняется здесь; прямого доступа браузера к PostgreSQL нет.
- `realtime-lifecycle.js` и `firebase-transport.js` — подключение, операции и подписки RTDB относительно текущего
  занятия. `session-runtime.js` и `realtime-session-adapter.js` управляют
  подписками и восстановлением присутствия после переподключения.
- Для локальной проверки новый пакет принимает
  `globalThis.__INTERACTIVE_RTDB_EMULATOR__`; прежний
  `globalThis.__EGA6_RTDB_EMULATOR__` сохранён как совместимый fallback.
- `platform-realtime.js` определяет контракт provider/transport. Текущий
  `firebaseRealtimeProvider` реализует его через `firebase-transport.js`;
  будущий `SignalRProvider` должен сохранить относительные операции, snapshot и
  transaction contract, поэтому игровым страницам не требуется смена API.
- `identity-store.js` сохраняет прежние ключи и поддерживает постраничные
  codecs. `realtime-auth.js` унифицирует безопасный JSONP lifecycle.
- `realtime-result-queue.js` поддерживает как вложенную очередь
  `{payload, playerKey}`, так и плоскую legacy-очередь `correct.html`;
  формирование payload остаётся у конкретной игры.
- `drawing-transport.js`, `shared-board.js` и `teacher-cursor.js` принимают
  настраиваемые пути, anchors и codecs, сохраняя разные realtime-контракты.
  Для совместного рисования общий слой поддерживает отправку обновлений штриха
  с интервалом 32 мс по умолчанию, покадровое воспроизведение и SVG-слой.
  [Исходник](../../shared/interactive/v1/drawing-transport.js) · [PR #125](https://github.com/Arthur200014/testing-hosting/pull/125)
- `homework-transport.js` — единственная реализация GAS URL,
  JSONP/auth-транспорта, строгого подтверждения `submitHomework` и адаптеров
  legacy-очередей для всех домашних `EGA/1`–`EGA/11`.

## Важные инварианты

- Firebase остаётся realtime-транспортом, Google Apps Script — действующим
  API результатов и проверки кода. В исходном pair-пилоте UI, содержание задач и GAS не менялись.
- Завершающая транзакция игры в пилоте использует `applyLocally:false`:
  отправка результата начинается после подтверждения `finished` сервером,
  чтобы запись `submissions` не прервала локальную транзакцию.
- При высокой задержке кнопка «Далее» ждёт ответ RTDB; это сознательный
  компромисс для корректного завершения игры.
- Несовместимое изменение контрактов общих модулей требует новой версии пути.
- Новый интерактив должен импортировать публичный entry point непосредственно
  из `shared/interactive/v1/`; старые пути `EGA/6` предназначены только для
  обратной совместимости.

## Проверено

2026-10-05: общий rollout — 15/15 тестов и загрузка всех 10 realtime-страниц.
Публичный фасад — 21/21 тест, две страницы HTTP 200 без `pageerror`; на локальном
RTDB в двух Chromium contexts проверены teacher/student join, JSONP identity,
presence, cursor, stroke, игровая транзакция и offline/reconnect. Production
RTDB/GAS заблокированы в браузерных тестах.

2026-10-05: после переноса канонической реализации в репозиторный пакет прошли
24/24 модульных теста, включая проверку всех старых re-export-путей и отсутствия
обратных импортов из общего пакета в `EGA/` или `OGA/`.

2026-10-07: домашние работы EGA №7–10 переведены на канонический homework
transport с GAS/Google Sheets по умолчанию. Общий suite прошёл 53/53, а все
11 страниц — desktop/mobile smoke (22/22) с локально подменёнными GAS-ответами,
без production-запросов и `pageerror`.

2026-10-07: оставшиеся 17 страниц EGA №1–5 и №11 подключены напрямую к тому же
`homework-transport.js`; отдельный классический GAS-шлюз удалён. Все 31
страница первой части прошли browser smoke на 1280×900 и 390×844, общий suite
— 63/63. Сценарий HTML HTTP 200 → сохранение очереди → подтверждённый повтор
также пройден локально.

## Связанная задача

[shared-ega6-rollout.md](https://github.com/Arthur200014/testing-hosting/blob/058474fe55c20a968eb7492edac8ca7cbf3d2f0a/.ai/tasks/shared-ega6-rollout.md), [ega6-public-runtime-facade.md](https://github.com/Arthur200014/testing-hosting/blob/058474fe55c20a968eb7492edac8ca7cbf3d2f0a/.ai/tasks/ega6-public-runtime-facade.md),
[shared-interactive-package.md](https://github.com/Arthur200014/testing-hosting/blob/058474fe55c20a968eb7492edac8ca7cbf3d2f0a/.ai/tasks/shared-interactive-package.md), [ege-homework-gas-rollout.md](https://github.com/Arthur200014/testing-hosting/blob/058474fe55c20a968eb7492edac8ca7cbf3d2f0a/.ai/tasks/ege-homework-gas-rollout.md).
