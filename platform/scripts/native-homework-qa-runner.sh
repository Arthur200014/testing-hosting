#!/usr/bin/env bash
# No production writes, production config, imported student data, or external test target.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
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
