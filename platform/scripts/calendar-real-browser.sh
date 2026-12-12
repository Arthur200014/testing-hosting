#!/usr/bin/env bash
# Disposable REAL API/PostgreSQL accounts; never point this runner at Timeweb.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
if [[ "${TAS_SCALE06_BUDGET:-0}" == 1 ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REPOSITORY:-}" == Arthur200014/testing-hosting && "${GITHUB_REF:-}" == refs/heads/tas/release-02-r2-07-board-navigation && "${GITHUB_WORKFLOW_REF:-}" == Arthur200014/testing-hosting/.github/workflows/r207-scale05-preflight.yml@refs/heads/tas/release-02-r2-07-board-navigation && "${GITHUB_RUN_ATTEMPT:-}" == 1 && "${TAS_SCALE05_PROFILE:-}" == scale06-40 && "${TAS_SCALE06_DIAGNOSTIC:-}" == 0 ]] || exit 1
fi

for tool in docker openssl python3 node curl; do command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }; done
if [[ "${TAS_R207_SCALE1000_FIXTURE:-false}" == true ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == Arthur200014/testing-hosting && "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/tas/release-02-r2-07-board-navigation && "${GITHUB_WORKFLOW_REF:-}" == Arthur200014/testing-hosting/.github/workflows/r207-scale05-preflight.yml@refs/heads/tas/release-02-r2-07-board-navigation && "${TAS_SCALE05_PROFILE:-}" == scale06-1000 && "${TAS_SCALE05_SERVER_ONLY:-0}" == 1 && "${TAS_BOARD_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 && "${TAS_R207_ADMISSION_TEST:-false}" == true && "${TAS_R207_SCALE_DIAGNOSTICS:-false}" == true ]] || exit 1
  # The existing 100/min fixture auth limit and 800ms login pacing are unchanged.
  # 1000 serial logins need >=13.3 minutes, longer than the default 10-minute JWT.
  # Use only the already supported 15-minute fixture JWT; board permits stay 120s.
  export JWT_LIFETIME_MINUTES=15
  fd_limit="$(ulimit -Sn)"
  [[ "$fd_limit" == unlimited || ( "$fd_limit" =~ ^[0-9]+$ && "$fd_limit" -ge 8192 ) ]] || { echo 'BLOCKED: insufficient runner file-descriptor budget' >&2; exit 1; }
  echo 'SCALE06 1000 isolated fixture selected; JWT lifetime 15min; FD budget verified'
fi
if [[ "${TAS_R207_PERMIT_CONTRACT_ONLY:-0}" == 1 ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == Arthur200014/testing-hosting && "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/tas/release-02-r2-07-board-navigation && "${GITHUB_WORKFLOW_REF:-}" == Arthur200014/testing-hosting/.github/workflows/r207-permit-concurrency-contract.yml@refs/heads/tas/release-02-r2-07-board-navigation && "${TAS_BOARD_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 && "${TAS_BOARD_PARALLEL_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT03_LOAD:-0}" == 1 && "${TAS_SCALE05_SERVER_ONLY:-0}" != 1 && "${TAS_R207_SCALE1000_FIXTURE:-false}" == false ]] || exit 1
fi
if [[ "${TAS_R207_RECOVERY_CONTRACT_ONLY:-0}" == 1 ]]; then
  recovery_ref=refs/heads/tas/release-02-r2-07-board-navigation
  if [[ "${GITHUB_REF:-}" == refs/heads/checks/r207-reader-contention-cbc3b24 ]]; then
    [[ "${TAS_R207_READER_CONTENTION:-0}" == 1 && "${GITHUB_RUN_ATTEMPT:-}" == 1 && "${TAS_R207_ADMISSION_TEST:-false}" == true && "${TAS_R207_SCALE_DIAGNOSTICS:-false}" == true && "${TAS_SIGNALR_RT03_LOAD:-0}" == 0 ]] || exit 1
    recovery_ref=refs/heads/checks/r207-reader-contention-cbc3b24
  fi
  [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == Arthur200014/testing-hosting && "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == "$recovery_ref" && "${GITHUB_WORKFLOW_REF:-}" == Arthur200014/testing-hosting/.github/workflows/r207-browser-recovery-contract.yml@"$recovery_ref" && "${TAS_BOARD_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 && "${TAS_BOARD_PARALLEL_TEST_ONLY:-0}" == 1 && "${TAS_R207_PERMIT_CONTRACT_ONLY:-0}" != 1 && "${TAS_SCALE05_SERVER_ONLY:-0}" != 1 && "${TAS_R207_SCALE1000_FIXTURE:-false}" == false ]] || exit 1
fi
if [[ "${TAS_R207_PERMIT_AB_ONLY:-0}" == 1 ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == Arthur200014/testing-hosting && "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/tas/release-02-r2-07-board-navigation && "${GITHUB_WORKFLOW_REF:-}" == Arthur200014/testing-hosting/.github/workflows/r207-permit-fanout-ab.yml@refs/heads/tas/release-02-r2-07-board-navigation && "${TAS_BOARD_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 && "${TAS_BOARD_PARALLEL_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT03_LOAD:-0}" == 1 && "${TAS_R207_PERMIT_CONTRACT_ONLY:-0}" != 1 && "${TAS_R207_RECOVERY_CONTRACT_ONLY:-0}" != 1 && "${TAS_SCALE05_SERVER_ONLY:-0}" != 1 && "${TAS_R207_SCALE1000_FIXTURE:-false}" == false ]] || exit 1
fi
if [[ "${TAS_R207_DRAWING_AB_ONLY:-0}" == 1 ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == Arthur200014/testing-hosting && "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/tas/release-02-r2-07-board-navigation && "${GITHUB_WORKFLOW_REF:-}" == Arthur200014/testing-hosting/.github/workflows/r207-permit-drawing-ab.yml@refs/heads/tas/release-02-r2-07-board-navigation && "${TAS_BOARD_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 && "${TAS_BOARD_PARALLEL_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT03_LOAD:-0}" == 1 && "${TAS_R207_PERMIT_AB_ONLY:-0}" != 1 && "${TAS_R207_PERMIT_CONTRACT_ONLY:-0}" != 1 && "${TAS_R207_RECOVERY_CONTRACT_ONLY:-0}" != 1 && "${TAS_SCALE05_SERVER_ONLY:-0}" != 1 && "${TAS_R207_SCALE1000_FIXTURE:-false}" == false ]] || exit 1
fi

task_dir="$(mktemp -d)"
project="tas-calendar-browser-${GITHUB_RUN_ID:-local}-$(openssl rand -hex 4)"
export POSTGRES_DB=calendar_browser_test POSTGRES_USER=calendar_browser_test
export POSTGRES_PASSWORD JWT_SIGNING_KEY STUDENT_CODE_PEPPER TAS_REAL_TEST_PASSWORD
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
JWT_SIGNING_KEY="$(openssl rand -base64 48)"
STUDENT_CODE_PEPPER="$(openssl rand -base64 48)"
TAS_REAL_TEST_PASSWORD="$(openssl rand -hex 24)"
export API_PORT=18081 CORS_ALLOWED_ORIGIN=http://127.0.0.1:8767
export TAS_REAL_COMPOSE_PROJECT="$project"
export TAS_REAL_API=http://127.0.0.1:18081 TAS_REAL_SITE=http://127.0.0.1:8767
compose=(docker compose --env-file .env.example -p "$project")
if [[ "${TAS_BOARD_TEST_ONLY:-0}" == 1 ]]; then
  export POSTGRES_DB=tas_board_test_api
  export TAS_BOARD_PERMIT_LIFETIME_SECONDS=12
  if [[ "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 ]]; then
    export POSTGRES_DB=platform_tests POSTGRES_USER=platform_tests
    export TAS_BOARD_PERMIT_LIFETIME_SECONDS=12
  fi
  # Only synthetic RT-03 accounts on this disposable loopback compose project.
  # Keep production/default login protection unchanged; this is not an auth load test.
  if [[ "${TAS_SIGNALR_RT03_LOAD:-0}" == 1 ]]; then
    [[ "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 && "$POSTGRES_DB" == platform_tests && "$POSTGRES_USER" == platform_tests ]] || exit 1
    export STUDENT_SESSION_RATE_LIMIT=100 STUDENT_SESSION_RATE_WINDOW_SECONDS=60
  fi
  if [[ "${TAS_BOARD_GROUP_TEST_ONLY:-0}" == 1 || "${TAS_BOARD_PARALLEL_TEST_ONLY:-0}" == 1 || "${TAS_BOARD_SOAK_GROUP_ONLY:-0}" == 1 ]]; then export TAS_BOARD_PERMIT_LIFETIME_SECONDS=120; fi
  export TAS_BOARD_SIGNING_KEY="$(openssl rand -base64 32)"
  export TAS_BOARD_SCENE_ROOT_KEY="$(openssl rand -base64 32)"
  export BOARD_TEST_DATABASE_URL="postgres://$POSTGRES_USER:$POSTGRES_PASSWORD@127.0.0.1:15439/$POSTGRES_DB"
  cat > "$task_dir/board.yaml" <<'YAML'
services:
  db:
    ports: ["127.0.0.1:15439:5432"]
  api:
    environment:
      ASPNETCORE_ENVIRONMENT: IntegrationTests
      BoardPrototype__Enabled: "true"
      BoardPrototype__PermitLifetimeSeconds: "${TAS_BOARD_PERMIT_LIFETIME_SECONDS}"
      BoardPrototype__SigningKey: ${TAS_BOARD_SIGNING_KEY}
      BoardPrototype__SceneRootKey: ${TAS_BOARD_SCENE_ROOT_KEY}
      Cors__AllowedOrigins__1: http://127.0.0.1:8768
YAML
  compose+=(-f compose.yaml -f "$task_dir/board.yaml")
  if [[ "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 ]]; then
    cat > "$task_dir/signalr.yaml" <<'YAML'
services:
  db:
    networks:
      default:
        aliases: [test-db]
  api:
    environment:
      Database__ConnectionString: Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password=${POSTGRES_PASSWORD}
      BoardSignalR__Enabled: "true"
      BoardSignalR__PreviewDiagnostics: "${TAS_R207_SCALE_DIAGNOSTICS:-false}"
      BoardSignalR__AdmissionTest: "${TAS_R207_ADMISSION_TEST:-false}"
      BoardSignalR__Scale1000Fixture: "${TAS_R207_SCALE1000_FIXTURE:-false}"
YAML
    compose+=(-f "$task_dir/signalr.yaml")
    if [[ "${TAS_SIGNALR_HOSTED_TEST_ONLY:-0}" == 1 ]]; then
      cat > "$task_dir/hosted-contract.yaml" <<'YAML'
services:
  api:
    environment:
      BoardSignalR__HostedContractTest: "true"
      BoardPrototype__HostedPilot: "true"
      BoardPrototype__HostedOrigin: http://127.0.0.1:18081
YAML
      compose+=(-f "$task_dir/hosted-contract.yaml")
    fi
  fi
fi
if [[ "${TAS_INTERACTIVE_TEST_ONLY:-0}" == 1 ]]; then
  [[ "${TAS_BOARD_TEST_ONLY:-0}" != 1 && "$POSTGRES_DB" == calendar_browser_test && "$POSTGRES_USER" == calendar_browser_test ]] || exit 1
  cat > "$task_dir/interactive.yaml" <<'YAML'
services:
  api:
    environment:
      ASPNETCORE_ENVIRONMENT: IntegrationTests
      InteractiveLessons__Enabled: "true"
      Cors__AllowedOrigins__1: http://127.0.0.1:18081
YAML
  compose+=(-f compose.yaml -f "$task_dir/interactive.yaml")
fi
site_pid=''
cleanup() {
  local code=$?
  [[ -z "$site_pid" ]] || kill "$site_pid" 2>/dev/null || true
  # Browser failure can still yield a successful server relay exit. Preserve
  # bounded, sanitized exception evidence before destroying disposable containers.
  if [[ "${GITHUB_ACTIONS:-}" == true && "${POSTGRES_DB:-}" == platform_tests ]] && { [[ "${TAS_R207_PERMIT_CONTRACT_ONLY:-0}" == 1 || "${TAS_R207_RECOVERY_CONTRACT_ONLY:-0}" == 1 || "${TAS_R207_PERMIT_AB_ONLY:-0}" == 1 || "${TAS_R207_DRAWING_AB_ONLY:-0}" == 1 ]] || [[ "${TAS_SCALE05_SERVER_ONLY:-0}" == 1 && ( "${TAS_SCALE05_PROFILE:-}" =~ ^scale06-(500|1000)$ || ( "${TAS_SCALE05_PROFILE:-}" == scale06-40 && "${TAS_SCALE06_BUDGET:-0}" == 1 ) ) ]]; }; then
    mkdir -p test-results
    local report=test-results/scale05-api-errors.json
    if timeout 90s "${compose[@]}" logs --no-color --no-log-prefix --timestamps --tail=all api 2>&1 | python3 platform/scripts/r207-scale-api-errors.py > "$report.tmp"; then
      mv "$report.tmp" "$report"
      python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); d["events"]=d["events"][:20]; print("SCALE06 correlated API failure evidence: "+json.dumps(d))' "$report" || true
    else
      rm -f "$report.tmp"
      printf '%s\n' '{"source":"structured-api-failures","collectionFailed":true}' > "$report"
      echo 'SCALE06 correlated API failure evidence unavailable'
    fi
  elif (( code != 0 )); then "${compose[@]}" logs --tail=25 api migrate || true; fi
  if [[ "${TAS_SCALE06_BUDGET:-0}" == 1 ]]; then
    mkdir -p test-results
    local cleaned=false remaining=''
    if "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 && remaining="$(docker ps -aq --filter "label=com.docker.compose.project=$project")" && [[ -z "$remaining" ]]; then cleaned=true; fi
    printf '{"complete":%s}\n' "$cleaned" > test-results/scale06-budget40-cleanup.json
    rm -rf "$task_dir"
    [[ "$cleaned" == true ]] || exit 1
  else
    "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
    rm -rf "$task_dir"
  fi
}
trap cleanup EXIT
"${compose[@]}" up --build -d db migrate api
ready=false
for attempt in {1..45}; do
  if curl --silent --fail --max-time 3 "$TAS_REAL_API/health/ready" >/dev/null; then ready=true; break; fi
  sleep 2
done
[[ "$ready" == true ]] || { echo 'Isolated API readiness failed' >&2; exit 1; }
# Existing privileged bootstrap creates only new accounts in these fresh workspaces.
for side in north south; do
  export TEACHER_BOOTSTRAP_WORKSPACE="tas-calendar-$side"
  export TEACHER_BOOTSTRAP_EMAIL="calendar-$side@example.invalid"
  export TEACHER_BOOTSTRAP_PASSWORD="$TAS_REAL_TEST_PASSWORD"
  "${compose[@]}" --profile admin run --rm teacher-bootstrap
done
# Programs have no create UI yet; all students/classes/rules/lessons below use HTTP APIs.
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt")
SELECT gen_random_uuid(),"Id",'TEST-MATH','Учебная математика',true,NOW()
FROM platform."Workspaces" WHERE "Slug" IN ('tas-calendar-north','tas-calendar-south');
SQL
if [[ "${TAS_RESTRICTED_BROWSER_ONLY:-0}" == 1 || "${TAS_RESTRICTED_REALTIME_ONLY:-0}" == 1 ]]; then
  if [[ "${TAS_RESTRICTED_REALTIME_ONLY:-0}" == 1 ]]; then
    [[ "$POSTGRES_DB" == platform_tests && "$POSTGRES_USER" == platform_tests && "${TAS_BOARD_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_HOSTED_TEST_ONLY:-0}" == 1 && "${TAS_RESTRICTED_BROWSER_ONLY:-0}" != 1 && "${TAS_INTERACTIVE_TEST_ONLY:-0}" != 1 ]] || exit 1
  else
    [[ "$POSTGRES_DB" == calendar_browser_test && "$POSTGRES_USER" == calendar_browser_test && "${TAS_BOARD_TEST_ONLY:-0}" != 1 && "${TAS_INTERACTIVE_TEST_ONLY:-0}" != 1 ]] || exit 1
  fi
  export TAS_RESTRICTED_WORKSPACE_ID="$("${compose[@]}" exec -T db psql -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c 'SELECT "Id" FROM platform."Workspaces" WHERE "Slug" = '\''tas-calendar-north'\''')"
  [[ "$TAS_RESTRICTED_WORKSPACE_ID" =~ ^[0-9a-f-]{36}$ ]] || exit 1
  "${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
INSERT INTO platform."WorkspaceMemberships" ("Id","WorkspaceId","TeacherUserId","Role","IsActive","CreatedAt")
SELECT gen_random_uuid(),w."Id",t."Id",'teacher',true,now()
FROM platform."Workspaces" w CROSS JOIN platform."TeacherUsers" t
WHERE w."Slug"='tas-calendar-north' AND t."Email"='calendar-south@example.invalid';
-- Exercise the durable mode, never the isolated environment override.
INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
SELECT w."Id",'restricted',1,m."Id",now()
FROM platform."Workspaces" w JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=w."Id"
WHERE w."Slug"='tas-calendar-north' AND m."Role"='owner' AND m."IsActive";
DO $mode_check$ BEGIN
  IF (SELECT count(*) FROM platform."WorkspaceAccessModes" WHERE mode='restricted') <> 1 THEN
    RAISE EXCEPTION 'Expected one restricted synthetic workspace';
  END IF;
END $mode_check$;
SQL
  cat > "$task_dir/restricted.yaml" <<'YAML'
services:
  api:
    environment:
      ASPNETCORE_ENVIRONMENT: IntegrationTests
      TeacherAssignments__ShadowEnabled: "false"
      TeacherAssignments__RestrictedTestWorkspaceId: ""
YAML
  if [[ "${TAS_RESTRICTED_REALTIME_ONLY:-0}" == 1 ]]; then
    cat >> "$task_dir/restricted.yaml" <<'YAML'
      InteractiveLessons__Enabled: "true"
      Cors__AllowedOrigins__2: http://127.0.0.1:18081
YAML
    compose+=(-f "$task_dir/restricted.yaml")
  else
    compose+=(-f compose.yaml -f "$task_dir/restricted.yaml")
  fi
  "${compose[@]}" up -d --no-deps --force-recreate api
  ready=false
  for attempt in {1..45}; do
    if curl --silent --fail --max-time 3 "$TAS_REAL_API/health/ready" >/dev/null; then ready=true; break; fi
    sleep 2
  done
  [[ "$ready" == true ]] || exit 1
fi
if [[ "${TAS_R207_PERMIT_CONTRACT_ONLY:-0}" == 1 ]]; then
  [[ "$POSTGRES_DB" == platform_tests && "$POSTGRES_USER" == platform_tests && "$TAS_BOARD_PERMIT_LIFETIME_SECONDS" == 120 ]] || exit 1
  env -u JWT_SIGNING_KEY -u STUDENT_CODE_PEPPER -u TAS_BOARD_SCENE_ROOT_KEY -u TAS_BOARD_SIGNING_KEY node platform/board-prototype/scale06-permit-contract.mjs
  exit 0
fi
if [[ "${TAS_R207_RECOVERY_CONTRACT_ONLY:-0}" == 1 ]]; then
  [[ "$POSTGRES_DB" == platform_tests && "$POSTGRES_USER" == platform_tests && "$TAS_BOARD_PERMIT_LIFETIME_SECONDS" == 120 ]] || exit 1
  env -u JWT_SIGNING_KEY -u STUDENT_CODE_PEPPER -u TAS_BOARD_SCENE_ROOT_KEY -u TAS_BOARD_SIGNING_KEY node platform/board-prototype/scale06-browser-recovery-contract.mjs
  exit 0
fi
if [[ "${TAS_R207_PERMIT_AB_ONLY:-0}" == 1 ]]; then
  [[ "$POSTGRES_DB" == platform_tests && "$POSTGRES_USER" == platform_tests && "$TAS_BOARD_PERMIT_LIFETIME_SECONDS" == 120 ]] || exit 1
  env -u JWT_SIGNING_KEY -u STUDENT_CODE_PEPPER -u TAS_BOARD_SCENE_ROOT_KEY -u TAS_BOARD_SIGNING_KEY node platform/board-prototype/scale06-permit-fanout-ab.mjs
  exit 0
fi
if [[ "${TAS_R207_DRAWING_AB_ONLY:-0}" == 1 ]]; then
  [[ "$POSTGRES_DB" == platform_tests && "$POSTGRES_USER" == platform_tests && "$TAS_BOARD_PERMIT_LIFETIME_SECONDS" == 120 ]] || exit 1
  env -u JWT_SIGNING_KEY -u STUDENT_CODE_PEPPER -u TAS_BOARD_SCENE_ROOT_KEY -u TAS_BOARD_SIGNING_KEY node platform/board-prototype/scale06-permit-drawing-ab.mjs
  exit 0
fi
if [[ "${TAS_SCALE05_SERVER_ONLY:-0}" == 1 ]]; then
  # Reuse the exact disposable startup/bootstrap; browser and DB credentials never share a runner.
  [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_EVENT_NAME:-}" == push && "${TAS_BOARD_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT02_TEST_ONLY:-0}" == 1 && "${TAS_SIGNALR_RT03_LOAD:-0}" == 1 && "$POSTGRES_DB" == platform_tests && "$POSTGRES_USER" == platform_tests ]] || exit 1
  env -u JWT_SIGNING_KEY -u STUDENT_CODE_PEPPER -u TAS_BOARD_SCENE_ROOT_KEY -u TAS_BOARD_SIGNING_KEY node platform/board-prototype/r207-scale05-network.mjs server
  exit 0
fi
if [[ "${TAS_BOARD_TEST_ONLY:-0}" == 1 || "${TAS_INTERACTIVE_TEST_ONLY:-0}" == 1 ]]; then
  env -u JWT_SIGNING_KEY -u STUDENT_CODE_PEPPER -u TAS_BOARD_SCENE_ROOT_KEY node platform/calendar-real-browser.mjs
  exit 0
fi
mkdir -p "$task_dir/site/platform"
for file in interactive-library.mjs interactive-session-client.mjs interactive-lesson-broker.mjs tas-collection.mjs tas-collection.css teacher-account-view.mjs teacher-class-stats.mjs teacher-class-stats.css tas-experience.mjs tas-experience.css tas-select.mjs tas-select.css tas-workspace.css teacher-result-journal.mjs teacher-calendar.css teacher-homework.css teacher-homework.mjs teacher-finance.css teacher-finance.mjs teacher-students.mjs teacher-students.css teacher-home.mjs teacher-home.css design-tokens.css ui-motion.mjs browser-session.mjs student.html student-cabinet-view.mjs material-file.mjs lesson-recordings.mjs student-card.mjs pupil-history.mjs pupil-feedback.mjs teacher.html teacher-report.mjs teacher-data.mjs teacher-library.mjs teacher-mutation.mjs teacher-calendar.mjs homework-deadline.mjs class-native-homework.mjs class-materials-ui.mjs lesson-materials-ui.mjs lesson-board-ui.mjs board-catalog-ui.mjs lesson-topics-ui.mjs class-program-ui.mjs meleto-fidelity.css cabinet.css; do
  cp "platform/$file" "$task_dir/site/platform/$file"
done
# Rewrite ONLY the disposable copy. Published source and production settings stay untouched.
python3 - "$task_dir/site/platform/teacher.html" <<'PY'
import sys
p=sys.argv[1]
s=open(p).read()
old="const API = 'https://arthur200014-testing-hosting-8c4e.twc1.net';"
assert s.count(old)==1
open(p,'w').write(s.replace(old,"const API = 'http://127.0.0.1:18081';"))
PY
python3 - "$task_dir/site/platform/student.html" <<'PYLOCAL'
import sys
p=sys.argv[1];s=open(p).read();old="https://arthur200014-testing-hosting-8c4e.twc1.net/api/v1/"
assert s.count(old)==1
open(p,'w').write(s.replace(old,'http://127.0.0.1:18081/api/v1/'))
PYLOCAL
python3 -m http.server 8767 --bind 127.0.0.1 --directory "$task_dir/site" > "$task_dir/site.log" 2>&1 &
site_pid=$!
for attempt in {1..15}; do
  if curl --silent --fail "$TAS_REAL_SITE/platform/teacher.html" >/dev/null; then break; fi
  sleep 1
done
if [[ "${TAS_RESTRICTED_BROWSER_ONLY:-0}" == 1 ]]; then
  env -u JWT_SIGNING_KEY -u STUDENT_CODE_PEPPER node platform/sa02-restricted-browser.mjs
else
  node platform/calendar-real-browser.mjs
fi
