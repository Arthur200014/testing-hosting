#!/usr/bin/env bash
# No production writes, production config, imported student data, or external test target.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
# Explicit local mode is for an already running, owner-authorized disposable
# PostgreSQL cluster. It creates and destroys a new random database; it never
# reuses a user's database or pretends to be a GitHub Actions runner.
run_local() {
  [[ "${GITHUB_ACTIONS:-}" != true ]] || { echo 'Do not combine local and CI modes' >&2; return 1; }
  [[ "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" =~ ^[0-9]{4,5}$ && "$PGPORT" -ge 1024 && "$PGPORT" -le 65535 ]]
  [[ "${PGUSER:-}" =~ ^[A-Za-z0-9_]+$ && "${PGPASSWORD:-}" =~ ^[A-Za-z0-9_-]{16,128}$ ]]
  [[ "${TAS_QA_LOCAL_PGDATA:-}" =~ ^/tmp/tas-[A-Za-z0-9._/-]+$ && "${TAS_QA_LOCAL_PGBIN:-}" =~ ^/tmp/tas-[A-Za-z0-9._/-]+$ ]]
  export TAS_QA_LOCAL_PGDATA="$(realpath -e "$TAS_QA_LOCAL_PGDATA")"
  pgbin="$(realpath -e "$TAS_QA_LOCAL_PGBIN")"
  [[ "$TAS_QA_LOCAL_PGDATA" == /tmp/tas-* && "$pgbin" == /tmp/tas-* && -O "$TAS_QA_LOCAL_PGDATA" && "$(cat "$TAS_QA_LOCAL_PGDATA/PG_VERSION")" == 17 ]]
  export TAS_QA_LOCAL_PSQL="$pgbin/psql"
  for f in psql createdb dropdb; do [[ -x "$pgbin/$f" ]]; done
  local pg_identity
  pg_identity="$("$TAS_QA_LOCAL_PSQL" -X -d postgres -At -v ON_ERROR_STOP=1 -c "SELECT current_setting('data_directory') || '|' || host(inet_server_addr()) || '|' || inet_server_port() || '|' || (current_setting('server_version_num')::int/10000)")"
  [[ "$pg_identity" == "$TAS_QA_LOCAL_PGDATA|127.0.0.1|$PGPORT|17" ]] || { echo 'Local disposable cluster identity refused' >&2; return 1; }
  [[ "${TAS_SCREENSHOT_DIR:-}" == /tmp/tas-* ]] || { echo 'Set an explicit synthetic artifact directory in /tmp/tas-*' >&2; return 1; }
  local dotnet dll
  dotnet="$(realpath -e "${TAS_QA_LOCAL_DOTNET:-$(command -v dotnet)}")"
  dll="$(realpath -e "${TAS_QA_LOCAL_API_DLL:-platform/src/Platform.Api/bin/Release/net10.0/Platform.Api.dll}")"
  [[ -x "$dotnet" && -f "$dll" && ( "$dll" == "$PWD/"* || "$dll" == /tmp/tas-* ) ]]
  export TAS_REAL_API=http://127.0.0.1:18081
  if curl --silent --output /dev/null --max-time 1 "$TAS_REAL_API/health/ready"; then echo 'Local fixture API port already occupied' >&2; return 1; fi
  db=tas_homework_qa_$(openssl rand -hex 6)
  work="$(mktemp -d /tmp/tas-homework-qa-runner.XXXXXX)"
  api_pid=""
  db_created=false
  cleanup_local() {
    local rc=$? clean=true
    trap - EXIT
    if [[ -n "$api_pid" ]]; then kill "$api_pid" 2>/dev/null || true; wait "$api_pid" 2>/dev/null || true; fi
    if [[ "$db_created" == true ]]; then
      "$pgbin/dropdb" --maintenance-db=postgres --if-exists --force "$db" >/dev/null 2>&1 || clean=false
      [[ "$("$TAS_QA_LOCAL_PSQL" -X -d postgres -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_database WHERE datname='$db'")" == 0 ]] || clean=false
    fi
    rm -rf "$work"
    [[ "$clean" == true ]] || { echo "Disposable local DB cleanup failed" >&2; exit 1; }
    exit "$rc"
  }
  trap cleanup_local EXIT
  "$pgbin/createdb" --maintenance-db=postgres "$db"
  db_created=true
  export POSTGRES_DB="$db" POSTGRES_USER="$PGUSER" PGDATABASE="$db"
  [[ "$("$TAS_QA_LOCAL_PSQL" -X -At -v ON_ERROR_STOP=1 -c "SELECT current_database() || '|' || (SELECT count(*) FROM information_schema.tables WHERE table_schema='platform')")" == "$db|0" ]]
  export TAS_REAL_TEST_PASSWORD="$(openssl rand -hex 24)"
  local jwt="$(openssl rand -base64 48)" pepper="$(openssl rand -base64 48)"
  local board_key="$(openssl rand -base64 32)" board_scene_key="$(openssl rand -base64 32)"
  local conn="Host=127.0.0.1;Port=$PGPORT;Database=$db;Username=$PGUSER;Password=$PGPASSWORD"
  local -a api_env=(env -i "PATH=$PATH" "HOME=$work" "DOTNET_ROOT=$(dirname "$dotnet")" "DOTNET_CLI_HOME=$work" "XDG_CACHE_HOME=$work" "XDG_CONFIG_HOME=$work" "TMPDIR=$work"
    "ASPNETCORE_ENVIRONMENT=IntegrationTests" "ASPNETCORE_URLS=$TAS_REAL_API" "ASPNETCORE_CONTENTROOT=$(dirname "$dll")"
    "Database__ConnectionString=$conn" "Jwt__Issuer=tas-homework-local" "Jwt__Audience=tas-homework-local"
    "Jwt__SigningKey=$jwt" "Jwt__LifetimeMinutes=10" "StudentCodes__Pepper=$pepper"
    "Cors__AllowedOrigins__0=$TAS_REAL_API" "StudentSessions__RateLimitPermitLimit=5" "StudentSessions__RateLimitWindowSeconds=60"
    "BoardPrototype__Enabled=true" "BoardPrototype__SigningKey=$board_key" "BoardPrototype__SceneRootKey=$board_scene_key" "BoardPrototype__PermitLifetimeSeconds=120"
    "BoardPrototype__HostedPilot=false" "BoardSignalR__Enabled=false" "BoardSignalR__HostedContractTest=false")
  "${api_env[@]}" "$dotnet" "$dll" --migrate >"$work/migrate.log" 2>&1 || { echo 'Isolated local migration failed' >&2; return 1; }
  for side in north south; do
    "${api_env[@]}" "TeacherBootstrap__Workspace=tas-homework-qa-$side" "TeacherBootstrap__Email=homework-qa-$side@example.invalid" "TeacherBootstrap__Password=$TAS_REAL_TEST_PASSWORD" "$dotnet" "$dll" --bootstrap-teacher >"$work/bootstrap.log" 2>&1 || { echo 'Synthetic local teacher bootstrap failed' >&2; return 1; }
  done
  "$TAS_QA_LOCAL_PSQL" -X -v ON_ERROR_STOP=1 <<'SQL_LOCAL'
INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt")
SELECT gen_random_uuid(),"Id",'QA-MATH','QA Математика',true,NOW()
FROM platform."Workspaces" WHERE "Slug" IN ('tas-homework-qa-north','tas-homework-qa-south');
SQL_LOCAL
  "$TAS_QA_LOCAL_PSQL" -X -v ON_ERROR_STOP=1 < platform/test-fixtures/native-homework-qa-bank.sql
  "${api_env[@]}" "$dotnet" "$dll" >"$work/api.log" 2>&1 &
  api_pid=$!
  local ready=false
  for attempt in {1..60}; do
    kill -0 "$api_pid" 2>/dev/null || { echo 'Local isolated API exited' >&2; return 1; }
    if curl --silent --fail --max-time 2 "$TAS_REAL_API/health/ready" >/dev/null; then ready=true; break; fi
    sleep 1
  done
  [[ "$ready" == true ]]
  echo 'LOCAL synthetic PostgreSQL and actual ASP.NET API ready; canonical candidate static assets served in test browser; hosted admission and live Impeccable are not asserted by local mode'
  local -a node_env=(env -i "PATH=$PATH" "HOME=${HOME:-$work}" "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}"
    "PGHOST=$PGHOST" "PGPORT=$PGPORT" "PGUSER=$PGUSER" "PGPASSWORD=$PGPASSWORD" "PGDATABASE=$db"
    "POSTGRES_DB=$db" "POSTGRES_USER=$PGUSER" "TAS_QA_LOCAL_DISPOSABLE=1" "TAS_QA_LOCAL_PGDATA=$TAS_QA_LOCAL_PGDATA"
    "TAS_QA_LOCAL_PSQL=$TAS_QA_LOCAL_PSQL" "TAS_REAL_API=$TAS_REAL_API" "TAS_REAL_TEST_PASSWORD=$TAS_REAL_TEST_PASSWORD"
    "TAS_SCREENSHOT_DIR=$TAS_SCREENSHOT_DIR" "TAS_NATIVE_HOMEWORK_DESIGN_AUDIT=${TAS_NATIVE_HOMEWORK_DESIGN_AUDIT:-1}")
  for v in TAS_PLAYWRIGHT TAS_CHROMIUM PLAYWRIGHT_BROWSERS_PATH; do
    if [[ -n "${!v:-}" ]]; then node_env+=("$v=${!v}"); fi
  done
  "${node_env[@]}" node platform/frontend/native-homework-real-e2e.mjs
}
if [[ "${TAS_QA_LOCAL_DISPOSABLE:-0}" == 1 ]]; then
  run_local
  exit 0
fi
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == Arthur200014/testing-hosting ]] ||
  { echo 'Native homework E2E is restricted to disposable GitHub CI'; exit 1; }
for tool in docker openssl curl node; do command -v "$tool" >/dev/null; done
task_dir="$(mktemp -d)"
project="tas-homework-qa-${GITHUB_RUN_ID}-$(openssl rand -hex 4)"
export POSTGRES_DB=platform_tests POSTGRES_USER=platform_tests
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
export JWT_SIGNING_KEY="$(openssl rand -base64 48)"
export STUDENT_CODE_PEPPER="$(openssl rand -base64 48)"
export TAS_REAL_TEST_PASSWORD="$(openssl rand -hex 24)"
export TAS_BOARD_SIGNING_KEY="$(openssl rand -base64 32)"
export TAS_BOARD_SCENE_ROOT_KEY="$(openssl rand -base64 32)"
export API_PORT=18081 CORS_ALLOWED_ORIGIN=http://127.0.0.1:18081
export TAS_REAL_API=http://127.0.0.1:18081
export TAS_REAL_COMPOSE_PROJECT="$project"
cat > "$task_dir/override.yaml" <<'YAML'
services:
  db:
    networks:
      default:
        aliases: [test-db]
  api:
    environment:
      ASPNETCORE_ENVIRONMENT: IntegrationTests
      Database__ConnectionString: Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password=${POSTGRES_PASSWORD}
      BoardPrototype__Enabled: "true"
      BoardPrototype__HostedPilot: "true"
      BoardPrototype__HostedOrigin: http://127.0.0.1:18081
      BoardPrototype__SigningKey: ${TAS_BOARD_SIGNING_KEY}
      BoardPrototype__SceneRootKey: ${TAS_BOARD_SCENE_ROOT_KEY}
      BoardSignalR__Enabled: "true"
      BoardSignalR__HostedContractTest: "true"
YAML
compose=(docker compose --env-file .env.example -p "$project" -f compose.yaml -f "$task_dir/override.yaml")
cleanup() {
  local rc=$?
  # Only synthetic container diagnostics; no secrets or payloads are printed.
  if (( rc != 0 )); then "${compose[@]}" ps || true; fi
  local cleaned=true
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || cleaned=false
  [[ -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project")" ]] || cleaned=false
  rm -rf "$task_dir"
  trap - EXIT
  [[ "$cleaned" == true ]] || { echo "Disposable fixture cleanup failed" >&2; exit 1; }
  exit "$rc"
}
trap cleanup EXIT
"${compose[@]}" up --build -d db migrate api
ready=false
for attempt in {1..60}; do
  if curl --silent --fail --max-time 3 "$TAS_REAL_API/health/ready" >/dev/null; then ready=true; break; fi
  sleep 2
done
[[ "$ready" == true ]]
for side in north south; do
  export TEACHER_BOOTSTRAP_WORKSPACE=tas-homework-qa-$side
  export TEACHER_BOOTSTRAP_EMAIL=homework-qa-$side@example.invalid
  export TEACHER_BOOTSTRAP_PASSWORD="$TAS_REAL_TEST_PASSWORD"
  "${compose[@]}" --profile admin run --rm teacher-bootstrap
done
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt")
SELECT gen_random_uuid(),"Id",'QA-MATH','QA Математика',true,NOW()
FROM platform."Workspaces" WHERE "Slug" IN ('tas-homework-qa-north','tas-homework-qa-south');
SQL
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" < platform/test-fixtures/native-homework-qa-bank.sql
env -u JWT_SIGNING_KEY -u STUDENT_CODE_PEPPER -u TAS_BOARD_SIGNING_KEY -u TAS_BOARD_SCENE_ROOT_KEY -u POSTGRES_PASSWORD node platform/frontend/native-homework-real-e2e.mjs
