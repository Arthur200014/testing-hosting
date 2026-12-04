-- Read-only role/schema metadata. Run privately as intended API DB role,
-- then separately as operator. No table data, identifiers of users or secrets.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '2s';
SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
FROM pg_roles WHERE rolname=current_user;
SELECT n.nspname AS schema_name, count(*) AS tables,
       count(*) FILTER (WHERE c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)) AS owned_tables,
       count(*) FILTER (WHERE c.relrowsecurity) AS rls_enabled,
       count(*) FILTER (WHERE c.relforcerowsecurity) AS rls_forced,
       count(*) FILTER (WHERE has_table_privilege(c.oid,'SELECT')) AS readable,
       count(*) FILTER (WHERE has_table_privilege(c.oid,'INSERT')) AS insertable,
       count(*) FILTER (WHERE has_table_privilege(c.oid,'UPDATE')) AS updatable,
       count(*) FILTER (WHERE has_table_privilege(c.oid,'DELETE')) AS deletable
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('platform','tas_board_pilot') AND c.relkind IN ('r','p')
GROUP BY n.nspname ORDER BY n.nspname;
SELECT nspname, has_schema_privilege(oid,'USAGE') AS usage,
       has_schema_privilege(oid,'CREATE') AS can_create
FROM pg_namespace WHERE nspname IN ('platform','tas_board_pilot');
ROLLBACK;
