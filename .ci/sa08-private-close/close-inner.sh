#!/usr/bin/env bash
set -euo pipefail
umask 077
# Invocation is only under the reviewed outer hosted runner's freshly created
# lo-only namespace, DNS override media.tas.test -> 127.0.0.2, and exclusive
# 127.0.0.2:443 -> 127.0.0.2:24444 DNAT. No creation here of runner settings.
stage() { printf '%s\n' "$1" > "$WORK/phase"; }
stage PRIVATE_NAMESPACE
[[ $(id -u) -ne 0 && $(readlink /proc/self/ns/net) != "$PARENT_NETNS" ]]
[[ $(ip -j link show | jq -r '.[].ifname') == lo ]]
[[ $(ip -j -4 addr show lo | jq -r '.[].addr_info[] | .local + "/" + (.prefixlen|tostring)') == 127.0.0.1/8 ]]
[[ -z $(ip -4 route show default) && -z $(ip -6 route show default) ]]
[[ -z $(ip -j addr show | jq -r '.[].addr_info[] | select(.scope=="global") | .local') ]]
[[ $(getent --no-addrconfig -s files ahostsv4 media.tas.test | awk 'NR==1{print $1}') == 127.0.0.2 ]]
[[ $("$WORK/node/bin/node" -e 'require("node:dns").lookup("media.tas.test",{family:4,hints:0},(e,a)=>{if(e)process.exitCode=1;else process.stdout.write(a)})') == 127.0.0.2 ]]
for name in GITHUB_TOKEN ACTIONS_RUNTIME_TOKEN HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy NODE_OPTIONS NODE_USE_ENV_PROXY; do
  [[ -z ${!name:-} ]]
done
[[ "$EXPECTED_TREE" =~ ^[a-f0-9]{40}$ && $(git -C "$SOURCE" write-tree) == "$EXPECTED_TREE" ]]
git -C "$SOURCE" diff --quiet
[[ -z $(git -C "$SOURCE" ls-files --others --exclude-standard) ]]
[[ "$(stat -c '%a' "$WORK")" == 700 && -O "$WORK" && "$HOME" == "$WORK/home" ]]
pg=/usr/lib/postgresql/16/bin
dotnet="$WORK/dotnet/dotnet"
node="$WORK/node/bin/node"
project="$SOURCE/platform/tests/Platform.Api.IntegrationTests/Platform.Api.IntegrationTests.csproj"
driver="$SOURCE/platform/tests/Platform.Api.IntegrationTests/VideoConferencing/sa08-observed-livekit-close.cjs"
sdk="$SOURCE/platform/lesson-video-livekit-2-18-6.mjs"
pw="$WORK/driver/node_modules/playwright/index.js"
pg_started=false
live_pid= tls_pid=
stop_pid() {
  local pid=$1 signal=$2 status i
  [[ -n "$pid" ]] || return 0
  kill "-$signal" "$pid" 2>/dev/null || return 1
  for i in {1..60}; do kill -0 "$pid" 2>/dev/null || break; sleep .1; done
  if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" 2>/dev/null || :; return 1; fi
  status=0
  wait "$pid" || status=$?
  [[ "$status" == 0 || "$status" == 143 || "$status" == 130 ]]
}
cleanup() {
  local code=0
  stop_pid "$tls_pid" TERM || code=1; tls_pid=
  stop_pid "$live_pid" INT || code=1; live_pid=
  if $pg_started; then
    "$pg/pg_ctl" -D "$WORK/pgdata" -m fast -w -t 10 stop >"$WORK/pg-stop.private.log" 2>&1 || code=1
    pg_started=false
  fi
  rm -f -- "$WORK/livekit.yaml" "$WORK/pg-password" "$WORK/private-certs/"*.key
  return "$code"
}
trap 'cleanup || :' EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

stage PINNED_VERSIONS
export DOTNET_ROOT="$WORK/dotnet" DOTNET_CLI_HOME="$HOME" NUGET_PACKAGES="$WORK/nuget"
export DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 PLAYWRIGHT_BROWSERS_PATH="$WORK/browsers"
[[ $("$dotnet" --version) == 10.0.405 && $("$node" -v) == v24.24.0 ]]
"$pg/postgres" --version | grep -Eq '^postgres [(]PostgreSQL[)] 16[.]16([[:space:]]|$)'
"$WORK/livekit-server" --version | grep -Eq '(^|[^0-9])1[.]14[.]0([^0-9]|$)'
chromium=$("$node" -p 'require(process.argv[1]).chromium.executablePath()' "$pw")
[[ $("$chromium" --version | grep -Eo '[0-9]+[.][0-9]+[.][0-9]+[.][0-9]+' | head -1) == 141.0.7390.37 ]]
printf '%s  %s\n' 84a005b2ed5aed6ca96ca7b3e9f76ac1a81fb7a06ab34718e1d84c771eab119b "$sdk" | sha256sum --status -c
stage BUILD_OFFLINE
"$dotnet" build "$project" -c Release --no-restore -m:1 -nodeReuse:false -p:UseSharedCompilation=false >"$WORK/build.private.log" 2>&1

stage TLS_TRUST
mkdir -p "$WORK/private-certs" "$WORK/empty-trust" "$HOME/.pki/nssdb"
cd "$WORK/private-certs"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=TAS-SA08-close-one-run   -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign -keyout ca.key -out ca.crt >"$WORK/certs.private.log" 2>&1
issue() {
  local entry=$1 subject=$2 san=$3
  openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$subject" -keyout "$entry.key" -out "$entry.csr"
  printf 'subjectAltName=%s\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature,keyEncipherment\nbasicConstraints=critical,CA:FALSE\n' "$san" >"$entry.ext"
  openssl x509 -req -in "$entry.csr" -CA ca.crt -CAkey ca.key -CAcreateserial -days 1 -sha256 -extfile "$entry.ext" -out "$entry.crt"
}
{ issue media media.tas.test DNS:media.tas.test; issue pg 127.0.0.1 IP:127.0.0.1; } >>"$WORK/certs.private.log" 2>&1
rm -- ca.key
export SSL_CERT_FILE="$WORK/private-certs/ca.crt" SSL_CERT_DIR="$WORK/empty-trust"
certutil -N -d "sql:$HOME/.pki/nssdb" --empty-password
certutil -A -d "sql:$HOME/.pki/nssdb" -n TAS-SA08-close-one-run -t 'C,,' -i "$SSL_CERT_FILE"

stage POSTGRES_TLS
export PGHOST=127.0.0.1 PGPORT=27433 PGUSER=tas_sa08 PGPASSWORD=$(openssl rand -hex 24)
export PGSSLMODE=verify-full PGSSLROOTCERT="$SSL_CERT_FILE"
printf '%s\n' "$PGPASSWORD" >"$WORK/pg-password"
"$pg/initdb" -D "$WORK/pgdata" --auth-local=trust --auth-host=scram-sha-256 --pwfile="$WORK/pg-password"   --username="$PGUSER" --no-locale --encoding=UTF8 >"$WORK/pg-init.private.log" 2>&1
rm -- "$WORK/pg-password"
cat >"$WORK/pgdata/pg_hba.conf" <<'HBA'
local all all reject
hostssl all all 127.0.0.1/32 scram-sha-256
hostnossl all all 127.0.0.1/32 reject
HBA
"$pg/pg_ctl" -D "$WORK/pgdata" -o "-h 127.0.0.1 -p $PGPORT -k '' -c ssl=on -c ssl_cert_file=$WORK/private-certs/pg.crt -c ssl_key_file=$WORK/private-certs/pg.key"   -l "$WORK/pg.private.log" -w -t 10 start >"$WORK/pg-start.private.log" 2>&1
pg_started=true
"$pg/psql" -X -q -v ON_ERROR_STOP=1 -d postgres -c 'CREATE DATABASE tas_sa08_disposable_close' >"$WORK/db.private.log" 2>&1
"$pg/psql" -X -q -v ON_ERROR_STOP=1 -d tas_sa08_disposable_close -f "$SOURCE/platform/test-fixtures/sa08-call-store.sql" >>"$WORK/db.private.log" 2>&1
[[ $("$pg/psql" -XAt -v ON_ERROR_STOP=1 -d postgres -c 'SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()') == t ]]
db="Host=127.0.0.1;Port=$PGPORT;Database=tas_sa08_disposable_close;Username=$PGUSER;Password=$PGPASSWORD;Ssl Mode=VerifyFull;Root Certificate=$SSL_CERT_FILE"

stage LIVEKIT_PRIVATE_TLS
key="sa08_$(openssl rand -hex 12)"; secret=$(openssl rand -hex 32)
cat >"$WORK/livekit.yaml" <<MEDIA
port: 27880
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
  $key: "$secret"
MEDIA
env -i HOME="$HOME" PATH="$PATH" "$WORK/livekit-server" --config "$WORK/livekit.yaml" >"$WORK/livekit.private.log" 2>&1 &
live_pid=$!
env -i HOME="$HOME" PATH="$PATH" WORK="$WORK" "$node" "$CONTROL/close-tls-reverse.cjs" >"$WORK/reverse.private.log" 2>&1 &
tls_pid=$!
ready=false
for attempt in {1..48}; do
  kill -0 "$live_pid" "$tls_pid"
  if curl -fsS --noproxy '*' --max-time 1 --cacert "$SSL_CERT_FILE" 'https://media.tas.test/' >/dev/null 2>&1; then
    ready=true; break
  fi
  sleep .25
done
$ready

stage AUTHENTICATED_CLOSE
[[ ! -e "$WORK/ordinary-close-evidence.json" && ! -L "$WORK/ordinary-close-evidence.json" ]]
[[ ! -e "$WORK/close-phase" && ! -L "$WORK/close-phase" ]]
mkdir "$WORK/results"
cd "$SOURCE"
env -i HOME="$HOME" PATH="$PATH" DOTNET_ROOT="$DOTNET_ROOT" DOTNET_CLI_HOME="$DOTNET_CLI_HOME" NUGET_PACKAGES="$NUGET_PACKAGES" \
  DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 PLAYWRIGHT_BROWSERS_PATH="$PLAYWRIGHT_BROWSERS_PATH" \
  SSL_CERT_FILE="$SSL_CERT_FILE" SSL_CERT_DIR="$SSL_CERT_DIR" \
  TEST_DATABASE_CONNECTION_STRING="$db" TAS_SA08_ISOLATED_POSTGRES="$db" \
  TAS_SA08_REAL_OBSERVED_CLOSE=1 TAS_SA08_PRIVATE_OBSERVED_CLOSE_STAND=1 TAS_SA08_CLOSE_PARENT_NETNS="$PARENT_NETNS" \
  TAS_SA08_CLOSE_MEDIA_KEY="$key" TAS_SA08_CLOSE_MEDIA_SECRET="$secret" \
  TAS_SA08_NODE="$node" TAS_SA08_CHROMIUM="$chromium" TAS_SA08_PLAYWRIGHT_MODULE="$pw" \
  TAS_SA08_CLOSE_PHASE_FILE="$WORK/close-phase" \
  TAS_SA08_CLOSE_BROWSER_DRIVER="$driver" TAS_SA08_CLOSE_SDK="$sdk" TAS_SA08_CLOSE_EVIDENCE_FILE="$WORK/ordinary-close-evidence.json" \
  "$dotnet" test "$project" -c Release --no-build --no-restore \
  --filter 'FullyQualifiedName=TestingHosting.Platform.IntegrationTests.TeacherSessionTests.VideoCallsOrdinaryCloseDisconnectsTwoAuthorizedLiveKitBrowsers' \
  --results-directory "$WORK/results" --logger 'trx;LogFileName=ordinary-close.trx' >"$WORK/test.private.log" 2>&1
stage RESULT_PERMISSIONS
chmod 600 "$WORK/results/ordinary-close.trx"

stage TEARDOWN
cleanup
printf '%s\n' COMPLETE >"$WORK/inner-cleanup"
stage COMPLETE
