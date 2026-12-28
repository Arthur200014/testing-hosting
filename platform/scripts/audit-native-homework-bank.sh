#!/bin/sh
# No fallback database or workspace. Supply an authorized local/staging snapshot.
set -eu
: "${TAS_AUDIT_DB:?Set TAS_AUDIT_DB to an explicit snapshot/staging database name}"
: "${TAS_AUDIT_WORKSPACE:?Set TAS_AUDIT_WORKSPACE to the workspace UUID}"
# Use libpq PGHOST/PGPORT/PGUSER/PGSERVICE and .pgpass for connections.
# Reject connection strings (including passwords) in the command argument.
case "$TAS_AUDIT_DB" in
  *[!A-Za-z0-9_.-]*|-*|'' ) echo 'TAS_AUDIT_DB must be a database name, not a DSN.' >&2; exit 2 ;;
esac
case "$TAS_AUDIT_WORKSPACE" in
  *[!0-9A-Fa-f-]* ) echo 'TAS_AUDIT_WORKSPACE must be a UUID.' >&2; exit 2 ;;
esac
dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec psql -X --quiet --no-password --dbname="$TAS_AUDIT_DB" \
  --set=ON_ERROR_STOP=1 --set=workspace_id="$TAS_AUDIT_WORKSPACE" \
  --pset=pager=off --csv --file="$dir/native-homework-bank-coverage.sql"
