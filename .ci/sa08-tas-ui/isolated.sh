#!/usr/bin/env bash
set -euo pipefail
umask 077
stage() { printf '%s\n' "$1" > "$WORK/phase"; }
pg=/usr/lib/postgresql/16/bin
dotnet="$WORK/dotnet/dotnet"
node="$WORK/node/bin/node"
project="$SOURCE/platform/tests/Platform.Api.IntegrationTests/Platform.Api.IntegrationTests.csproj"
pg_started=false
live_pid=
postgres_port=27433
live_port=27880
stop_processes() {
  local ok=true i
  if [[ -n "$live_pid" ]]; then
    kill -INT "$live_pid" 2>/dev/null || ok=false
    for i in {1..40}; do
      kill -0 "$live_pid" 2>/dev/null || break
      sleep 0.1
    done
    if kill -0 "$live_pid" 2>/dev/null; then
      kill -KILL "$live_pid" 2>/dev/null || :
      ok=false
    fi
    wait "$live_pid" || ok=false
    live_pid=
  fi
  if $pg_started; then
    if "$pg/pg_ctl" -D "$WORK/pgdata" -m fast -w -t 10 stop; then
      pg_started=false
    else
      "$pg/pg_ctl" -D "$WORK/pgdata" -m immediate -w -t 5 stop || :
      ok=false
    fi
  fi
  rm -f -- "$WORK/livekit.yaml" "$WORK/pg-password"
  $ok
}
trap 'stop_processes || :' EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

stage NETWORK_BOUNDARY
[[ $(id -u) -ne 0 && $(readlink /proc/self/ns/net) != "$PARENT_NETNS" ]]
[[ $(ip -j link show | jq -r '.[].ifname') == lo ]]
[[ $(ip -j -4 addr show lo | jq -r '.[].addr_info[] | .local + "/" + (.prefixlen|tostring)') == 127.0.0.1/8 ]]
[[ -z $(ip -4 route show default) && -z $(ip -6 route show default) ]]
[[ -z $(ip -j addr show | jq -r '.[].addr_info[] | select(.scope=="global") | .local') ]]
[[ -z ${GITHUB_TOKEN:-} && -z ${ACTIONS_RUNTIME_TOKEN:-} ]]

stage VERSIONS
export DOTNET_ROOT="$WORK/dotnet" DOTNET_CLI_HOME="$WORK/home" NUGET_PACKAGES="$WORK/nuget"
export DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 PLAYWRIGHT_BROWSERS_PATH="$WORK/browsers"
[[ $("$dotnet" --version) == 10.0.405 ]]
[[ $("$node" -v) == v24.24.0 ]]
"$pg/postgres" --version | grep -Eq '^postgres [(]PostgreSQL[)] 16[.]16([[:space:]]|$)'
"$WORK/livekit-server" --version | grep -Eq '(^|[^0-9])1[.]14[.]0([^0-9]|$)'
chromium=$("$node" -p 'require(process.argv[1]).chromium.executablePath()' "$WORK/driver/node_modules/playwright")
[[ -x "$chromium" ]]
chromium_version=$("$chromium" --version | grep -Eo '[0-9]+[.][0-9]+[.][0-9]+[.][0-9]+' | head -1)
[[ $chromium_version == 141.0.7390.37 ]]
printf '%s\n' "$chromium_version" > "$WORK/chromium-version"

stage BUILD_OFFLINE
cd "$SOURCE"
"$dotnet" build "$project" -c Release --no-restore -m:1 -nodeReuse:false -p:UseSharedCompilation=false > "$WORK/build-private.log" 2>&1

stage POSTGRES_START
export PGHOST=127.0.0.1 PGPORT="$postgres_port" PGUSER=tas_sa08
export PGPASSWORD=$(openssl rand -hex 24)
printf '%s\n' "$PGPASSWORD" > "$WORK/pg-password"
"$pg/initdb" -D "$WORK/pgdata" --auth-local=trust --auth-host=scram-sha-256 --pwfile="$WORK/pg-password" \
  --username="$PGUSER" --no-locale --encoding=UTF8 >/dev/null
rm -f -- "$WORK/pg-password"
"$pg/pg_ctl" -D "$WORK/pgdata" -o "-h 127.0.0.1 -p $postgres_port -k ''" -l "$WORK/pg-private.log" -w -t 10 start
pg_started=true
"$pg/psql" -X -v ON_ERROR_STOP=1 -d postgres -c 'CREATE DATABASE tas_sa08_disposable'
"$pg/psql" -X -v ON_ERROR_STOP=1 -d tas_sa08_disposable -f "$SOURCE/platform/test-fixtures/sa08-call-store.sql"
[[ $("$pg/psql" -XAt -v ON_ERROR_STOP=1 -d postgres -c 'SHOW listen_addresses') == 127.0.0.1 ]]
export TAS_SA08_ISOLATED_POSTGRES="Host=127.0.0.1;Port=$postgres_port;Database=tas_sa08_disposable;Username=$PGUSER;Password=$PGPASSWORD;SSL Mode=Disable"
export TEST_DATABASE_CONNECTION_STRING="$TAS_SA08_ISOLATED_POSTGRES"

stage LIVEKIT_START
export TAS_SA08_LIVEKIT_SYNTHETIC_KEY="sa08_$(openssl rand -hex 12)"
export TAS_SA08_LIVEKIT_SYNTHETIC_SECRET=$(openssl rand -hex 32)
cat > "$WORK/livekit.yaml" <<CONFIG
port: $live_port
bind_addresses: ["127.0.0.1"]
rtc:
  tcp_port: 0
  udp_port: 27882
  enable_loopback_candidate: true
  use_external_ip: false
  node_ip: "127.0.0.1"
  interfaces:
    includes: ["lo"]
room:
  auto_create: false
keys:
  $TAS_SA08_LIVEKIT_SYNTHETIC_KEY: "$TAS_SA08_LIVEKIT_SYNTHETIC_SECRET"
CONFIG
"$WORK/livekit-server" --config "$WORK/livekit.yaml" > "$WORK/livekit-private.log" 2>&1 &
live_pid=$!
available=false
for attempt in {1..40}; do
  kill -0 "$live_pid"
  if curl -fsS --noproxy '*' --max-time 1 "http://127.0.0.1:$live_port/" >/dev/null 2>&1; then
    available=true
    break
  fi
  sleep 0.2
done
$available

stage AUTHENTICATED_TAS_UI
export TAS_SA08_REAL_LOOPBACK_LIVEKIT=1 TAS_SA08_LIVEKIT_PRIVATE_STAND=1 TAS_SA08_LIVEKIT_PORT="$live_port"
export TAS_SA08_NODE="$node" TAS_SA08_CHROMIUM="$chromium"
export TAS_SA08_PLAYWRIGHT_MODULE="$WORK/driver/node_modules/playwright/index.js"
export TAS_SA08_LIVEKIT_SDK="$WORK/client/livekit-client.umd.js"
export TAS_SA08_REAL_LOOPBACK_LIVEKIT_UI=1
export TAS_SA08_LIVEKIT_UI_PROBE="$CONTROL/ui-probe.cjs"
export TAS_SA08_LIVEKIT_UI_RECEIPT="$WORK/ui-evidence.json"
export TAS_SA08_LIVEKIT_UI_FAILURE="$WORK/ui-failure.json"
[[ ! -e "$TAS_SA08_LIVEKIT_UI_RECEIPT" && ! -L "$TAS_SA08_LIVEKIT_UI_RECEIPT" ]]
[[ ! -e "$TAS_SA08_LIVEKIT_UI_FAILURE" && ! -L "$TAS_SA08_LIVEKIT_UI_FAILURE" ]]
"$dotnet" test "$project" -c Release --no-build --no-restore \
  --filter 'FullyQualifiedName=TestingHosting.Platform.IntegrationTests.TeacherSessionTests.VideoCallsUseLessonControlsInTwoTasLiveKitBrowsers' \
  --results-directory "$WORK/results" --logger 'trx;LogFileName=authenticated-ui.trx' > "$WORK/test-private.log" 2>&1

chmod 600 "$WORK/results/authenticated-ui.trx"

stage SHUTDOWN
# The C# fixture's independently-cancelled DeleteRoom already succeeded if its
# exact test passed. Also stop both isolated local processes before evidence.
[[ -n "$live_pid" && "$pg_started" == true ]]
stop_processes
[[ -z "$live_pid" && "$pg_started" == false ]]
printf '%s\n' BOTH_STOPPED > "$WORK/inner-cleanup"
stage COMPLETE
