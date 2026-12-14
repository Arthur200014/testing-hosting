#!/usr/bin/env bash
# Browser half of the isolated SCALE-05 profile. Never receives DB or JWT signing credentials.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
if [[ "${TAS_SCALE06_BUDGET:-0}" == 1 ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REPOSITORY:-}" == Arthur200014/testing-hosting && "${GITHUB_REF:-}" == refs/heads/tas/release-02-r2-07-board-navigation && "${GITHUB_WORKFLOW_REF:-}" == Arthur200014/testing-hosting/.github/workflows/r207-scale05-preflight.yml@refs/heads/tas/release-02-r2-07-board-navigation && "${GITHUB_RUN_ATTEMPT:-}" == 1 && "${TAS_SCALE05_PROFILE:-}" == scale06-40 && "${TAS_SCALE06_DIAGNOSTIC:-}" == 0 ]] || exit 1
fi

[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/tas/release-02-r2-07-board-navigation ]] || exit 1
[[ "${TAS_SCALE05_PROFILE:-}" =~ ^(smoke|21|40|scale06-40|scale06-100|scale06-500|scale06-1000)$ ]] || exit 1
if [[ "$TAS_SCALE05_PROFILE" == scale06-1000 ]]; then
  fd_limit="$(ulimit -Sn)"
  [[ "$fd_limit" == unlimited || ( "$fd_limit" =~ ^[0-9]+$ && "$fd_limit" -ge 8192 ) ]] || { echo 'BLOCKED: insufficient runner file-descriptor budget' >&2; exit 1; }
fi
export TAS_SCALE05_SPLIT=1 TAS_REAL_API=http://127.0.0.1:18081 TAS_REAL_SITE=http://127.0.0.1:8767
export TAS_BOARD_TEST_ONLY=1 TAS_SIGNALR_RT02_TEST_ONLY=1 TAS_SIGNALR_RT03_LOAD=1 TAS_R207_PREVIEW_LOAD=1 TAS_R207_SCALE_DIAGNOSTICS=true
export TAS_BOARD_SOAK_GROUP_ONLY=0 TAS_BOARD_PARALLEL_TEST_ONLY=0
if [[ "$TAS_SCALE05_PROFILE" == 40 || "$TAS_SCALE05_PROFILE" == scale06-40 || "$TAS_SCALE05_PROFILE" == scale06-100 || "$TAS_SCALE05_PROFILE" == scale06-500 || "$TAS_SCALE05_PROFILE" == scale06-1000 ]]; then export TAS_BOARD_PARALLEL_TEST_ONLY=1; else export TAS_BOARD_SOAK_GROUP_ONLY=1; fi
unset POSTGRES_PASSWORD BOARD_TEST_DATABASE_URL JWT_SIGNING_KEY STUDENT_CODE_PEPPER TAS_BOARD_SCENE_ROOT_KEY TAS_BOARD_SIGNING_KEY
key="${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}-${TAS_SCALE05_PROFILE}"
[[ "$key" =~ ^[0-9]+-[0-9]+-(smoke|21|40|scale06-40|scale06-100|scale06-500|scale06-1000)$ ]] || exit 1
base="$TAS_REAL_API/__tas_scale05"
relay=''
ready=0
cleanup() {
  local rc=$?
  trap - EXIT
  if [[ "$ready" == 1 ]]; then
    curl --silent --fail --max-time 8 "$base/done/$key" >/dev/null || true
  fi
  if [[ -n "$relay" ]]; then kill "$relay" 2>/dev/null || true; wait "$relay" 2>/dev/null || true; fi
  unset TAS_REAL_TEST_PASSWORD
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
node platform/board-prototype/r207-scale05-network.mjs browser &
relay=$!
fixture=''
for ((i=0;i<240;i++)); do
  kill -0 "$relay" 2>/dev/null || { echo 'BLOCKED: private relay stopped' >&2; exit 1; }
  if fixture="$(curl --silent --fail --max-time 3 "$base/fixture/$key")"; then ready=1; break; fi
  sleep 3
done
[[ "$ready" == 1 ]] || { echo 'BLOCKED: isolated API fixture unavailable' >&2; exit 1; }
# Parse only the two expected fields; never echo the JSON, password, or token.
read -r TAS_REAL_TEST_PASSWORD TAS_REAL_COMPOSE_PROJECT < <(node -e '
let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{
const x=JSON.parse(s);if(!/^[a-f0-9]{48}$/.test(x.password)||!/^tas-calendar-browser-[a-zA-Z0-9-]+$/.test(x.project)||x.run!==process.argv[1])process.exit(1);
process.stdout.write(x.password+" "+x.project+"\n");
});' "$key" <<< "$fixture")
unset fixture
export TAS_REAL_TEST_PASSWORD TAS_REAL_COMPOSE_PROJECT
[[ "$TAS_REAL_TEST_PASSWORD" =~ ^[a-f0-9]{48}$ && "$TAS_REAL_COMPOSE_PROJECT" =~ ^tas-calendar-browser-[a-zA-Z0-9-]+$ ]] || exit 1
curl --silent --fail --max-time 10 "$TAS_REAL_API/health/ready" >/dev/null
echo 'PASS: remote isolated API readiness and synthetic fixture received'
if [[ "$TAS_SCALE05_PROFILE" == scale06-40 || "$TAS_SCALE05_PROFILE" == scale06-100 || "$TAS_SCALE05_PROFILE" == scale06-500 || "$TAS_SCALE05_PROFILE" == scale06-1000 ]]; then
  node platform/board-prototype/r207-scale06-first.mjs
else
  node platform/calendar-real-browser.mjs
fi
