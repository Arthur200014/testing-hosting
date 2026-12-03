-- RT-03 production metadata preflight. Run only from the authorized private
-- database console as the intended application DB role, then as operator.
-- READ ONLY. No DDL, no data rows, no credentials or user IDs.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '2s';

WITH expected(name) AS (VALUES ('board_heads'),('board_frames'),
    ('board_checkpoints'),('board_receipts'),('board_files'))
SELECT e.name, c.oid IS NOT NULL AS present,
    CASE WHEN c.oid IS NOT NULL THEN has_table_privilege(c.oid,'SELECT') END AS can_select,
    CASE WHEN c.oid IS NOT NULL THEN has_table_privilege(c.oid,'INSERT') END AS can_insert,
    CASE WHEN c.oid IS NOT NULL THEN has_table_privilege(c.oid,'UPDATE') END AS can_update,
    CASE WHEN c.oid IS NOT NULL THEN has_table_privilege(c.oid,'DELETE') END AS can_delete
FROM expected e
LEFT JOIN pg_class c ON c.relname=e.name AND c.relnamespace=to_regnamespace('tas_board_pilot')
ORDER BY e.name;

SELECT table_name,column_name,data_type,is_nullable
FROM information_schema.columns WHERE table_schema='tas_board_pilot'
AND table_name IN ('board_heads','board_frames','board_checkpoints','board_receipts','board_files','writer_fence')
ORDER BY table_name,ordinal_position;

SELECT c.relname AS table_name, con.contype AS constraint_type,
    pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid
WHERE c.relnamespace=to_regnamespace('tas_board_pilot')
AND c.relname IN ('board_heads','board_frames','board_checkpoints','board_receipts','board_files','writer_fence')
ORDER BY table_name,constraint_type,definition;

SELECT to_regclass('tas_board_pilot.writer_fence') IS NOT NULL AS fence_installed,
    has_schema_privilege('tas_board_pilot','USAGE') AS schema_usage,
    has_schema_privilege('tas_board_pilot','CREATE') AS schema_create;
-- Row-locking SELECT FOR SHARE requires UPDATE privilege on at least one
-- column. If fence is already installed, verify role ownership and grants
-- separately; grant only UPDATE(singleton) to the application, not mode/migrated.
-- Operator must own fence and old unfenced binaries must be stopped before DDL.
ROLLBACK;
