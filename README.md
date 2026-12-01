# testing-hosting

Рабочий репозиторий учебных интерактивов и развиваемой платформы **TEACHER AI STUDENT (TAS)**.

## Где что находится

- `EGA/`, `OGA/` — действующие страницы ЕГЭ и ОГЭ. Не переделывать без отдельной задачи.
- `shared/interactive/v1/` — общие интерактивные и realtime-компоненты.
- `platform/` — опубликованные кабинеты, ASP.NET Core API, миграции PostgreSQL и тесты.
- `compose.yaml` — локальная инфраструктура PostgreSQL/API.
- [`docs/architecture/`](docs/architecture/README.md) — действующая архитектура, миграция и архив.
- [`.ai/`](.ai/) — шесть рабочих документов платформы TAS.
- [`AGENTS.md`](AGENTS.md) — вход в инструкции для Codex.

## Продолжить работу над TAS

Начни с [правил](.ai/rules.md) и [текущих задач](.ai/tasks.md). Контекст разделён между [PRD](.ai/prd.md), [дизайном](.ai/design.md), [архитектурой](.ai/architecture.md) и [памятью проекта](.ai/memory.md).
