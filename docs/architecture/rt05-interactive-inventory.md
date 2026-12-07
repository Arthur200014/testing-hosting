# RT-05 — предварительная инвентаризация интерактивов

База: `302a56484ac794f39b7c2bb04fc9d634744a9341`. Первый проход — список кандидатов по Git tree и точечное чтение трёх оставшихся материалов. Не является полной проверкой исходников всех файлов и не разрешает включение production writer.

**Актуальная очередь (решение владельца 08.12.2026): оставшиеся RT-05 материалы переносятся в SA-11 / R3-11-RT05, не в SA-07.** Пилоты и инвентаризация остаются действительными; перенос по одному, согласование writer changes и полный scope до релиза сохраняются. SA-07 теперь отдельно закрывает ядро и редактор досок. Предыдущие записи ниже — исторические свидетельства, а не разрешение начать перенос раньше SA-11.

## Объём

В каталогах EGA/1–18 194 HTML-файла, из них 53 имеют путь/имя `dz` по соглашению имён; 141 остальных включают теорию, игры, старые версии, тестовые страницы и 2 уже принятых пилота. Число оставшихся интерактивов с Firebase/GAS пока неизвестно. Не переносить домашки, резервные версии и служебные страницы автоматически. OGE и EGA/config требуют отдельной классификации при расширении scope.

| Раздел | Всего HTML | Имя/путь dz | Другие |
| --- | ---: | ---: | ---: |
| №1 | 17 | 4 | 13 |
| №2 | 10 | 2 | 8 |
| №3 | 18 | 5 | 13 |
| №4 | 2 | 1 | 1 |
| №5 | 8 | 4 | 4 |
| №6 | 13 | 3 | 10 |
| №7 | 12 | 3 | 9 |
| №8 | 10 | 3 | 7 |
| №9 | 10 | 3 | 7 |
| №10 | 11 | 3 | 8 |
| №11 | 11 | 3 | 8 |
| №12 | 10 | 3 | 7 |
| №13 | 18 | 4 | 14 |
| №14 | 1 | 0 | 1 |
| №15 | 29 | 8 | 21 |
| №16 | 11 | 4 | 7 |
| №17 | 2 | 0 | 2 |
| №18 | 1 | 0 | 1 |

## Проверенные исходники и предварительная очередь

| URL (сохранить) | Идентификатор / контракт | Legacy-зависимость и состояние | Целевой тест |
| --- | --- | --- | --- |
| [EGA/17/picture.html](../../EGA/17/picture.html) | ege-task17-geometry-freehand-v2 | RT-04 pilot, opt-in adapter accepted | CI 47202056847; не переносить повторно |
| [EGA/14/stereo-mini.html](../../EGA/14/stereo-mini.html) | ege-task14-stereo-mini-v1 | RT-04 pilot, opt-in adapter accepted | CI 47202056847; не переносить повторно |
| [EGA/17/formula.html](../../EGA/17/formula.html) | ege-task17-planimetry-kitchen-v1; fixed currentSession; round/player eventId | Прямой Firebase RTDB, GAS JSONP validation, GAS submitTest и локальный outbox; один/два ученика, очередь/ошибки/восстановление, листы/PDF | Пилот 1: реальный браузер, личный и совместный режимы, два ученика, turn privacy, reconnect, PDF, запрет Firebase/GAS в TAS, один receipt на попытку; standalone остаётся неизменным |
| [EGA/6/gaid.html](../../EGA/6/gaid.html) | ege06-diary-guide-equations-v20-semantic-board; schema 4; currentSession, max 2 | Firebase lifecycle и transport/session adapter, прямые операции state/strokes/pads/interactions/members/messages; хранение локального состояния; границы отправки результатов ещё проверяются | Пилот 2-кандидат: рабочие листы/семантическая доска, A/B и авторизация, восстановление, отсутствие двойного writer |
| [EGA/18/gaid.html](../../EGA/18/gaid.html) | fixed CURRENT room; окончательный material ID требуется сверить | Прямой Firebase и BroadcastChannel, GAS validation, непрерывные поля/графики, ink, local/session storage; отправка результатов ещё не проверена | Более поздний кандидат: графики/ползунки, bounded durable updates, reconnect и конфликт, изоляция |

## Пилот 1 — формулы №17

Выбран предварительно, потому что RT-04 уже имеет кухонный turn protocol и обработчики приватных попыток, но `formula.html` — отдельный материал, не следует считать его принятым или подменять им `picture.html`. Исходник содержит автономный режим и прямые legacy login/session/result path. Сначала уточнить полный контракт карточек, вариантов, повторов ошибок, PDF и результата. Отдельно проверить существующий `jFlushResults` (запускается при загрузке, online и каждые 60 секунд), `jResult` (submitTest), JSONP validation и Firebase join/restore. В TAS iframe эти операции не должны запускаться даже при наличии старой очереди; standalone URL сохраняет прежний контракт. Не подключать материал к launch-ready catalog до реального теста. Результаты TAS первоначально отдельны от 80/20; отключение legacy записи и миграция исторических оценок требуют отдельного решения.

## Сверка RELEASE-02 / R2-06 (08.12.2026)

Read-only tree and source marker inspection at main `6892122674cb459b1fcd23d01b17d6433520796d`. Tree not truncated. Counts for EGA/1–18 are unchanged (194 HTML, 53 dz-named). Eight additional HTML in EGA: seven in config (formEGA, formOGA, manage, millioner, probnic, отчет, флэшбэк), and EGA/test.html; no HTML under a root OGE/ directory in this tree. This is path evidence, not proof of active usage or classification as interactive. Do not silently include administration, report, exam or questionnaire screens in RT-05 migration.

- Existing accepted `formula.html` pilot remains the baseline; no repeated transfer.
- `EGA/6/gaid.html`: confirmed stable app ID `ege06-diary-guide-equations-v20-semantic-board`; explicit imports of platform API, legacy JSONP auth, identity store, Firebase transport, session adapter, drawing transport, teacher cursor and lifecycle. Next candidate because existing boundaries can be reused. Need approved active material, validate standalone behavior, TAS launch identity, drawing/session parity and durable acknowledgements before any writer switch.
- `EGA/18/gaid.html`: source contains ID `ege-parameters-course-v3`, fixed CURRENT room, Firebase and BroadcastChannel paths, validateStudent marker, local/session storage and PDF markers. Confirm this ID as the active public contract before registering material; assess explicit field/graph event boundaries and standalone behavior separately. Do not automatically route all continuous updates into durable history.
- No literal submitTest or submitHomework in either candidate's inspected main HTML; this does not prove that dependencies or indirect handlers cannot write results. Before approving a migration trace the imported/local dependencies and actual browser receipt path. No external Firebase/GAS calls, secrets or real pupil records read for this checkpoint.

Owner decisions needed: confirm active pilot-2 candidate and whether material count includes non-realtime test/game pages; approve single writer per execution mode with standalone URL/ID, existing score/report semantics and existing attempts retained. No HTML, legacy writer, catalog or DB edits in this read-only checkpoint. R2-06 remains partial pending approved migration and actual acceptance.

## Дальнейшая классификация

Перед следующим пилотом подтвердить для каждого файла: public URL/стабильный app/test ID, назначение страницы, режимы, writer(s), auth, persistence, результат/отчёт, PDF/рисование, тесты. Для дубликатов определить активную версию, не менять ссылки. Не считать наличие файла доказательством использования.

### Перечень путей (по дереву; содержание большинства не проверено)

**№1**

- `EGA/1/correct12.html`
- `EGA/1/correct35.html`
- `EGA/1/correct67.html`
- `EGA/1/correct89.html`
- `EGA/1/dz1.html`
- `EGA/1/dz2.html`
- `EGA/1/dz3.html`
- `EGA/1/dz4.html`
- `EGA/1/formula.html`
- `EGA/1/gaid.html`
- `EGA/1/mix.html`
- `EGA/1/prototipe.html`
- `EGA/1/theory.html`
- `EGA/1/собери79.html`
- `EGA/1/собрать13.html`
- `EGA/1/собрать46.html`
- `EGA/1/флэшбэк2.html`

**№2**

- `EGA/2/correct.html`
- `EGA/2/dz.html`
- `EGA/2/dz2.html`
- `EGA/2/firebase-test.html`
- `EGA/2/for.html`
- `EGA/2/formula.html`
- `EGA/2/gaid.html`
- `EGA/2/mix.html`
- `EGA/2/prototip.html`
- `EGA/2/флэшбэк5.html`

**№3**

- `EGA/3/correct1.html`
- `EGA/3/correct2.html`
- `EGA/3/dz1.html`
- `EGA/3/dz2.html`
- `EGA/3/dz3.html`
- `EGA/3/dz4.html`
- `EGA/3/dz5.html`
- `EGA/3/for.html`
- `EGA/3/gaid.html`
- `EGA/3/mix.html`
- `EGA/3/выбрать13.html`
- `EGA/3/найдиошибку46.html`
- `EGA/3/найдиошибку78.html`
- `EGA/3/собрать12.html`
- `EGA/3/собрать34.html`
- `EGA/3/собрать56.html`
- `EGA/3/собрать78.html`
- `EGA/3/флэшбэк1.html`

**№4**

- `EGA/4/dz.html`
- `EGA/4/gaid.html`

**№5**

- `EGA/5/dz1.html`
- `EGA/5/dz1_v3.html`
- `EGA/5/dz2.html`
- `EGA/5/dz2_v3.html`
- `EGA/5/gaid.html`
- `EGA/5/mix.html`
- `EGA/5/найди.html`
- `EGA/5/флэшбэк12.html`

**№6**

- `EGA/6/correct.html`
- `EGA/6/dz1.html`
- `EGA/6/dz2.html`
- `EGA/6/dz3.html`
- `EGA/6/formula.html`
- `EGA/6/gaid.html`
- `EGA/6/mix.html`
- `EGA/6/найди ошибку-1.html`
- `EGA/6/найди ошибку-2.html`
- `EGA/6/триг-теория.html`
- `EGA/6/триг-уравнения-практика.html`
- `EGA/6/что не так-1.html`
- `EGA/6/что не так-2.html`

**№7**

- `EGA/7/correct.html`
- `EGA/7/dz1.html`
- `EGA/7/dz2.html`
- `EGA/7/dz3.html`
- `EGA/7/gaid.html`
- `EGA/7/mix.html`
- `EGA/7/двойной.html`
- `EGA/7/лог-теория.html`
- `EGA/7/лог-формулы.html`
- `EGA/7/микс-степ-кор.html`
- `EGA/7/привидение.html`
- `EGA/7/триг-теория-прак.html`

**№8**

- `EGA/8/dz1.html`
- `EGA/8/dz2.html`
- `EGA/8/dz3.html`
- `EGA/8/gaid-pair-v10-trig-compact.html`
- `EGA/8/gaid-pair-v6-safari.html`
- `EGA/8/gaid-pair-v7-latex.html`
- `EGA/8/gaid-pair-v8-solutions-trig-mix.html`
- `EGA/8/gaid-pair-v9-partners-petals.html`
- `EGA/8/gaid.html`
- `EGA/8/mix.html`

**№9**

- `EGA/9/correct.html`
- `EGA/9/dz1.html`
- `EGA/9/dz2.html`
- `EGA/9/dz3.html`
- `EGA/9/gaid.html`
- `EGA/9/mix.html`
- `EGA/9/prot.html`
- `EGA/9/алгебра.html`
- `EGA/9/найди ошибку.html`
- `EGA/9/флэшбэк6.html`

**№10**

- `EGA/10/dz1.html`
- `EGA/10/dz2.html`
- `EGA/10/dz3.html`
- `EGA/10/gaid.html`
- `EGA/10/mix.html`
- `EGA/10/верно15.html`
- `EGA/10/верно69.html`
- `EGA/10/найди14.html`
- `EGA/10/найди59.html`
- `EGA/10/способ47.html`
- `EGA/10/флэшбэк7.html`

**№11**

- `EGA/11/correct.html`
- `EGA/11/dz1.html`
- `EGA/11/dz2.html`
- `EGA/11/dz3.html`
- `EGA/11/gaid.html`
- `EGA/11/mix.html`
- `EGA/11/лишнеевсе.html`
- `EGA/11/отработка1.html`
- `EGA/11/отработка2.html`
- `EGA/11/сбор.html`
- `EGA/11/флэшбэк10.html`

**№12**

- `EGA/12/dz1.html`
- `EGA/12/dz2.html`
- `EGA/12/dz3.html`
- `EGA/12/formula.html`
- `EGA/12/gaid.html`
- `EGA/12/mix.html`
- `EGA/12/выбрать утверждение.html`
- `EGA/12/найди ошибку.html`
- `EGA/12/флэшбэк.html`
- `EGA/12/флэшбэк11.html`

**№13**

- `EGA/13/correct1.html`
- `EGA/13/correct2.html`
- `EGA/13/dz1.html`
- `EGA/13/dz2.html`
- `EGA/13/dz3.html`
- `EGA/13/dzb.html`
- `EGA/13/for.html`
- `EGA/13/gaid-v8-backup.html`
- `EGA/13/gaid.html`
- `EGA/13/mix.html`
- `EGA/13/викторина.html`
- `EGA/13/огр.html`
- `EGA/13/отработка13.html`
- `EGA/13/отработка46.html`
- `EGA/13/отработка79.html`
- `EGA/13/приведение.html`
- `EGA/13/пунктб.html`
- `EGA/13/уравнения.html`

**№14**

- `EGA/14/stereo-mini.html`

**№15**

- `EGA/15/3шагал.html`
- `EGA/15/3шагап.html`
- `EGA/15/correctall.html`
- `EGA/15/correctlog.html`
- `EGA/15/correctpok.html`
- `EGA/15/dz/dz1.html`
- `EGA/15/dz/dz2.html`
- `EGA/15/dz/dz3.html`
- `EGA/15/dz/dz4.html`
- `EGA/15/dz/dz5.html`
- `EGA/15/dz/dz6.html`
- `EGA/15/dz/dzbez.html`
- `EGA/15/dz/dzogr.html`
- `EGA/15/gaid1.html`
- `EGA/15/gaid2.html`
- `EGA/15/interval.html`
- `EGA/15/obr.html`
- `EGA/15/ogr.html`
- `EGA/15/perehod.html`
- `EGA/15/sob.html`
- `EGA/15/svoi.html`
- `EGA/15/найдилог1.html`
- `EGA/15/найдилог2.html`
- `EGA/15/найдипок1.html`
- `EGA/15/найдипок2.html`
- `EGA/15/собратьл1.html`
- `EGA/15/собратьл2.html`
- `EGA/15/собратьп1.html`
- `EGA/15/собратьп2.html`

**№16**

- `EGA/16/correct.html`
- `EGA/16/dz1.html`
- `EGA/16/dz2.html`
- `EGA/16/dz3.html`
- `EGA/16/dz4.html`
- `EGA/16/gaid.html`
- `EGA/16/mix.html`
- `EGA/16/prot.html`
- `EGA/16/найди1.html`
- `EGA/16/найди2.html`
- `EGA/16/способрешения.html`

**№17**

- `EGA/17/formula.html`
- `EGA/17/picture.html`

**№18**

- `EGA/18/gaid.html`
