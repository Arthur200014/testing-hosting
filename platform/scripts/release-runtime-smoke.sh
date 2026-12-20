#!/usr/bin/env bash
# Exact runtime image, isolated PostgreSQL, no live credentials or restore.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
project="tas-release-${GITHUB_RUN_ID:-local}-$(openssl rand -hex 4)"
export POSTGRES_DB=platform_tests POSTGRES_USER=platform_tests API_PORT=18081
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
export JWT_SIGNING_KEY="$(openssl rand -base64 48)"
export STUDENT_CODE_PEPPER="$(openssl rand -base64 48)"
export TAS_RELEASE_BOARD_KEY="$(openssl rand -base64 32)"
export TAS_RELEASE_SCENE_KEY="$(openssl rand -base64 32)"
export TAS_BUILD_COMMIT="$(git rev-parse HEAD)"
expected="$(bash platform/scripts/release-source-id.sh)"
temp="$(mktemp -d)"
cat > "$temp/compose.yaml" <<'YAML'
services:
  db:
    networks:
      default:
        aliases: [test-db]
  migrate:
    build:
      args:
        TAS_BUILD_COMMIT: ${TAS_BUILD_COMMIT}
  api:
    build:
      args:
        TAS_BUILD_COMMIT: ${TAS_BUILD_COMMIT}
    environment:
      ASPNETCORE_ENVIRONMENT: IntegrationTests
      Database__ConnectionString: Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password=${POSTGRES_PASSWORD}
      BoardPrototype__Enabled: "true"
      BoardPrototype__HostedPilot: "true"
      BoardPrototype__HostedOrigin: http://127.0.0.1:18081
      BoardPrototype__SigningKey: ${TAS_RELEASE_BOARD_KEY}
      BoardPrototype__SceneRootKey: ${TAS_RELEASE_SCENE_KEY}
      BoardSignalR__Enabled: "true"
      BoardSignalR__HostedContractTest: "true"
      Cors__AllowedOrigins__1: http://127.0.0.1:18081
YAML
compose=(docker compose --env-file .env.example -p "$project" -f compose.yaml -f "$temp/compose.yaml")
cleanup() {
  code=$?
  if (( code != 0 )); then "${compose[@]}" logs --tail=35 api migrate || true; fi
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$temp"
}
trap cleanup EXIT
"${compose[@]}" up --build -d db migrate api
for attempt in {1..45}; do
  if curl --silent --fail --max-time 3 http://127.0.0.1:18081/health/ready >/dev/null; then break; fi
  sleep 2
done
python3 platform/scripts/verify-release.py --origin http://127.0.0.1:18081 --isolated-hosted-contract --commit "$TAS_BUILD_COMMIT" --source "$expected"
"${compose[@]}" exec -T api sh -ec 'test ! -w /app/tas-release.json'

# Do not ship the checkout-only browser harnesses or test modules as cabinet assets.
"${compose[@]}" exec -T api sh -ec '
  cd /app/board-cabinet
  for fixture in *-browser.mjs *.test.mjs; do
    if [ -e "$fixture" ] || [ -L "$fixture" ]; then
      printf "Unexpected checkout-only cabinet asset: %s\n" "$fixture" >&2
      exit 1
    fi
  done
  for module in browser-session.mjs lesson-board-ui.mjs teacher-calendar.mjs lesson-video-livekit-2-18-6.mjs; do
    test -s "$module"
  done
'
printf 'Cabinet image excludes checkout-only browser harnesses and test modules.\n'

# Release HTML remains default-off but the guarded module is present in the image.
readonly cabinet_origin=http://127.0.0.1:18081/board-pilot/cabinet
curl --silent --show-error --fail --max-time 5 "$cabinet_origin/sa06-agenda-bundle.mjs" -o "$temp/sa06-agenda-bundle.mjs"
test -s "$temp/sa06-agenda-bundle.mjs"
bundle_sha="$(sha256sum "$temp/sa06-agenda-bundle.mjs" | cut -d ' ' -f1)"
packaged_sha="$("${compose[@]}" exec -T api sha256sum /app/board-cabinet/sa06-agenda-bundle.mjs | cut -d ' ' -f1)"
[[ "$bundle_sha" == "$packaged_sha" ]]
