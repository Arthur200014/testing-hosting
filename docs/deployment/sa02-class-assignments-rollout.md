# SA-02 — безопасная подготовка миграции назначений преподавателей

Статус: runbook для согласованной матрицы прав; stack #175–#184 — изолированные drafts, не production release. [Актуальные свидетельства и оставшиеся границы](../architecture/sa02-restricted-pilot-evidence-2026-12-04.md). Следовать [плану grants](../architecture/tas-class-grants-plan.md), [rules](../../.ai/rules.md) и [managed migrations](timeweb-managed-migrations.md). Никаких действий с живой БД в тестовом CI, не переносить production snapshot в GitHub Actions или на рабочий компьютер без отдельного защищённого процесса.

**Актуализация 05.12.2026:** владелец подтвердил, что hosted TAS — предрелизный стенд с тестовыми данными, и разрешил немедленное слияние проверенного кода. #217, #221, #222 и #223 уже merged; штатный автодеплой и health 200 наблюдались, точная ревизия контейнера не доказана. Описанные ниже инфраструктурные gates обязательны перед запуском с пользовательскими данными, но не блокируют обычное слияние проверенных предрелизных изменений. Не активировать restricted автоматически; тестовый CI по-прежнему изолирован. Исторический ручной migration workflow не подменяет текущий runtime-entrypoint и фактическую проверку миграций.

## До миграции (gate)

- Владелец подтвердил еженедельные backup 04.12.2026. Получить в приватном Timeweb фактическое время последней успешной копии, retention, PITR availability, backup scope (включая platform и tas_board_pilot), зафиксировать требуемые RPO/RTO. На момент записи actual production restore NOT_RUN. При weekly-only риск потери до 7 дней даже при успешной копии; рекомендуется daily/PITR.
- Выполнить [read-only metadata](../../platform/deploy/sa01-db-role-readonly.sql) через уже авторизованный приватный SQL клиент, сначала API role, затем migration operator. В чат/issue передавать только булевы/агрегаты, не DB URL/password, не имена клиентов. Не открывать внешний PostgreSQL порт, не добавлять публичный endpoint для SQL или --migrate.
- Проверить восстановление последней production backup на отдельной приватной БД с отдельными credentials, без доступа из production API/worker; сохранить отчёт counts, FK, migration history, receipts, hashes/scene storage. Не публиковать реальные данные. Измерить restore duration, отметить время snapshot и фактическую доступность PITR. Synthetic restore PASS (#171) и isolated RLS/pool probe PASS (#182, merged a755453) не заменяют это.
- Подтвердить актуальные /health/live, /health/ready, /health/migrations и отсутствие невыясненных failures. Целевые tests всей интегрированной stack на точном head должны быть PASS, legacy schema compatibility и migration lock timing на staging (не на production write workload).
- Оценить размер WorkspaceMemberships и наличие конфликтующих транзакций через read-only metadata ниже. Добавляемый unique constraint на (WorkspaceId,Id) блокирует DDL/может задержать запись, хотя Id уже уникален. Окно и lock timeout согласовать по измерениям. Не запускать длительные DDL во время урока.

```sql
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '2s';
SELECT to_regclass('platform."TeacherClassAssignments"') IS NOT NULL AS assignments_present,
       to_regclass('platform."TeacherFinanceGrants"') IS NOT NULL AS finance_grants_present,
       to_regclass('platform."TeacherMaterialShares"') IS NOT NULL AS material_shares_present;
SELECT EXISTS (SELECT 1 FROM public."__EFMigrationsHistory"
 WHERE "MigrationId"='20261203220000_InteractiveEventArchive') AS prior_migration_present,
 EXISTS (SELECT 1 FROM public."__EFMigrationsHistory"
 WHERE "MigrationId"='20261204150000_TeacherClassAssignments') AS assignments_migration_present,
 EXISTS (SELECT 1 FROM public."__EFMigrationsHistory"
 WHERE "MigrationId"='20261204160000_TeacherFinanceGrants') AS finance_migration_present,
 EXISTS (SELECT 1 FROM public."__EFMigrationsHistory"
 WHERE "MigrationId"='20261204170000_TeacherMaterialShares') AS material_shares_migration_present;
SELECT pg_total_relation_size('platform."WorkspaceMemberships"'::regclass) AS membership_bytes;
SELECT count(*) FILTER (WHERE granted) AS granted_locks,
       count(*) FILTER (WHERE NOT granted) AS waiting_locks
FROM pg_locks WHERE relation='platform."WorkspaceMemberships"'::regclass;
ROLLBACK;
```

Query above is a proposed operator preflight, not executed on production. No mutations/DDL. If migration and table presence disagree, stop and diagnose, do not repair EF history manually.

## Additive release (after gate and owner-controlled window)

1. Freeze exact tested branch commit, check current main delta, migration plan, backups and private role. Build the matching API image; apply additive migration once via approved migration service/console. For the actual hosted migration path follow the current runtime entrypoint and managed migration runbook; verify the exact deployed revision and migration status. Do not use local seed/reset. Before any live grant exists the table is empty. Existing owner/teacher rights and all educational/finance records remain unchanged.
2. Run health and targeted safe synthetic tenant flow after deployment. Confirm membership revoke works with or without additive table (new binary supports pre-migration legacy revoke), no other schema differences, no unexpected errors/locks. Keep TeacherAssignments__ShadowEnabled off in production; the shadow path is isolated, while owner grant endpoints are available in persisted restricted mode. RestrictedTestWorkspaceId is an IntegrationTests-only harness, not a public restriction switch. No live assignment, finance grant or material-share writes before compatible integrated rollout and actual owner authorization. If the code and migration are deployed separately, keep new assignments inaccessible until migration confirmed.
3. Rehearse on isolated staging: owner create/list/revoke, assigned vs unassigned shadow list, foreign workspace, concurrent duplicate and idempotent retry, membership revocation/reinvite, actual board/interactive dependencies. Confirm shadow never changes legacy reads/writes. Do not copy real data to shared/public test runners.
4. Continue implementing scope across schedule/lesson, pupil/history, homework/results, files/library/representative, finance and direct resource paths. Verify all boundaries in the [coverage plan](../architecture/tas-class-grants-plan.md). Persistent mode and consumer enforcement are merged and verified in isolated CI (#222–#223); owner-controlled activation with a confirmed grant manifest and quiescence/transition fencing is still required. Separate approval before enabling any production restriction.

## Roll-forward and incident handling

- If DDL fails before commit, verify PostgreSQL transactional rollback and migration history. Stop and diagnose; no repeated blindly applied migration, no force push, no manual deletion of rows.
- If new API has an error, compatible prior binary can use legacy schema + additive table; do not call Down after assignments exist (migration refuses to erase history). Avoid rollback to a binary that could revoke/reinvite a teacher without revoking existing assignment grants once actual grants are in use. At that later stage choose pause/roll-forward or explicit reconciliation/fencing, not silent rollback.
- Never restore production snapshot over live writes as a routine rollback. Recovery with lost writes needs separately approved incident procedure and preservation of already confirmed results/receipts/scenes. Keep assignment revocation history.
- Evidence: exact SHA, CI run(s), operator preflight result, snapshot/restore time and successful health/canary. Do not mark SA-01/SA-02 DONE until their gates are met.

## Current exact-head acceptance

- #222 merged `1e372515757c5d7ad7a246c7baec64acc3643414`: additive persistent WorkspaceAccessModes with tenant FK, legacy default, revision/actor audit, irreversible nonempty Down; [47521123761](https://github.com/Arthur200014/testing-hosting/actions/runs/47521123761) 4/4 PASS.
- #223 exact `66f1f3c62c1979a53468fa9af4dcc45d33ea513f`, merged `79c531aa03837227e70a5669426da6aa1b47da5a`: all 16 workflow runs SUCCESS; optional board group/soak jobs skipped by scope. [HTTP 47522916432](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916432) 42/42, [restricted cabinet 47522916337](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916337) 20 checkpoints, [hosted realtime 47522916358](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916358) 30 checkpoints PASS using persisted mode, not the test override. [Import 47522916378](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916378), [inventory 47522916395](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916395), [board 47522916386](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916386), [RT-04 47522916415](https://github.com/Arthur200014/testing-hosting/actions/runs/47522916415) SUCCESS. Unified async mode decision across HTTP/owner grants, SignalR/board/interactive, raw transactional writers, credentials and UI restore; no stale mode cache. Five legacy importers explicitly deny restricted workspaces (dry-run/apply); restricted import is not implemented. Existing workspaces default legacy; synthetic test override remains isolated. No live activation, mode-changing endpoint, or latest deployment verification. Mode assumed stable during runtime; online change is unsafe until in-flight write fencing is implemented and tested.

**Следующая проверяемая операция SA-02:** owner-controlled activation with explicit confirmed class/finance/material grant manifest, no silent default change, owner rescue, and proof that in-flight legacy HTTP/SQL/realtime writes and previously issued permits cannot cross the transition. A maintenance-only transition with verified exclusive admission/quiescence is acceptable if tested; do not add an online toggle or execute live SQL without those guarantees. Verify legacy parity and two workspace isolation across the transition, and merge tested code immediately per owner decision. SA-02 IN_PROGRESS; SA-03 only after functional closure. Private backup/PITR/restore/roles and actual deployment remain unverified prerelease gates.
