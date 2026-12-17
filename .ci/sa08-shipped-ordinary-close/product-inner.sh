#!/usr/bin/env bash
set -euo pipefail
umask 077
stage() { printf '%s\n' "$1" > "$WORK/phase"; }
pg=/usr/lib/postgresql/16/bin
dotnet="$WORK/dotnet/dotnet"
node="$WORK/node/bin/node"
project="$SOURCE/platform/src/Platform.Api/Platform.Api.csproj"
suite="$CONTROL/product-browser.cjs"
pg_started=0
lk_pid= tls_pid= app_pid=
pg_port=27433
stop_pid() {
  local pid="$1" signal="${2:-TERM}" i
  [[ -n "$pid" ]] || return 0
  kill "-$signal" "$pid" 2>/dev/null || return 1
  for i in {1..60}; do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
  if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" 2>/dev/null || :; return 1; fi
  wait "$pid" || [[ $? == 143 || $? == 130 ]]
}
cleanup() {
  local ok=0
  stop_pid "$app_pid" || ok=1; app_pid=
  stop_pid "$tls_pid" || ok=1; tls_pid=
  stop_pid "$lk_pid" INT || ok=1; lk_pid=
  if [[ $pg_started == 1 ]]; then
    "$pg/pg_ctl" -D "$WORK/pgdata" -m fast -w -t 10 stop >"$WORK/pg-shutdown.private.log" 2>&1 || ok=1
    pg_started=0
  fi
  rm -f -- "$WORK/private-certs/"*.key "$WORK/private-certs/"*.pfx "$WORK/synthetic-fixture.json" "$WORK/livekit.yaml" "$WORK/pg-password"
  return "$ok"
}
trap 'cleanup || :' EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

stage NETWORK_IDENTITY
[[ $(id -u) -ne 0 && $(readlink /proc/self/ns/net) != "$PARENT_NETNS" ]]
[[ $(ip -j link show | jq -r '.[].ifname') == lo ]]
[[ $(ip -j -4 addr show lo | jq -r '.[].addr_info[] | .local + "/" + (.prefixlen|tostring)') == 127.0.0.1/8 ]]
stage NETWORK_ROUTES
[[ -z $(ip -4 route show default) && -z $(ip -6 route show default) ]]
[[ -z $(ip -j addr show | jq -r '.[].addr_info[] | select(.scope=="global") | .local') ]]
stage NETWORK_HOSTS
# glibc's default AI_ADDRCONFIG can discard IPv4 in an all-loopback namespace.
[[ $(getent --no-addrconfig -s files ahostsv4 video-preview.tas.test | awk 'NR==1{print $1}') == 127.0.0.1 ]]
[[ $(getent --no-addrconfig -s files ahostsv4 media.tas.test | awk 'NR==1{print $1}') == 127.0.0.2 ]]
stage NETWORK_PROCESS_RESOLVER
"$node" -e '
const {lookup}=require("node:dns/promises");
(async()=>{for(const [host,address] of [["video-preview.tas.test","127.0.0.1"],["media.tas.test","127.0.0.2"]]) {
 const r=await lookup(host,{family:4,hints:0}); if(r.address!==address) process.exitCode=1;
}})().catch(()=>{process.exitCode=1;});'
stage NETWORK_ENV
for forbidden in GITHUB_TOKEN ACTIONS_RUNTIME_TOKEN HTTPS_PROXY HTTP_PROXY ALL_PROXY https_proxy http_proxy all_proxy NODE_USE_ENV_PROXY NODE_OPTIONS; do
  [[ -z ${!forbidden:-} ]]
done
[[ $(git -C "$SOURCE" write-tree) == e0b078e838decafaa5268c0e5701c67a79b6152f ]]

stage VERSIONS
command -v certutil >/dev/null
export DOTNET_ROOT="$WORK/dotnet" DOTNET_CLI_HOME="$WORK/home" NUGET_PACKAGES="$WORK/nuget"
export DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 PLAYWRIGHT_BROWSERS_PATH="$WORK/browsers"
[[ $("$dotnet" --version) == 10.0.405 ]]
[[ $("$node" -v) == v24.24.0 ]]
"$pg/postgres" --version | grep -Eq '^postgres [(]PostgreSQL[)] 16[.]16([[:space:]]|$)'
"$WORK/livekit-server" --version | grep -Eq '(^|[^0-9])1[.]14[.]0([^0-9]|$)'
SA08_CHROMIUM=$("$node" -p 'require(process.argv[1]).chromium.executablePath()' "$WORK/driver/node_modules/playwright")
[[ -x "$SA08_CHROMIUM" ]]
version=$("$SA08_CHROMIUM" --version | grep -Eo '[0-9]+[.][0-9]+[.][0-9]+[.][0-9]+' | head -1)
[[ "$version" == 141.0.7390.37 ]]
export SA08_CHROMIUM
write_build="$WORK/app"
stage OFFLINE_BUILD
"$dotnet" publish "$project" -c Release --no-restore -m:1 -nodeReuse:false -p:UseSharedCompilation=false -o "$write_build" >"$WORK/build.private.log" 2>&1
mkdir "$write_build/board-cabinet"
cp "$SOURCE/platform/"{teacher.html,student.html} "$SOURCE/platform/"*.mjs "$SOURCE/platform/"*.css "$write_build/board-cabinet/"

stage PRIVATE_CA
mkdir -p "$WORK/private-certs" "$WORK/empty-trust-dir" "$HOME/.pki/nssdb"
test -O "$HOME/.pki/nssdb"
cd "$WORK/private-certs"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=TAS-SA08-one-run-root \
  -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign -keyout ca.key -out ca.crt >"$WORK/certs.private.log" 2>&1
issue() {
  local label="$1" subject="$2" san="$3"
  openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$subject" -keyout "$label.key" -out "$label.csr"
  printf 'subjectAltName=%s\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature,keyEncipherment\nbasicConstraints=critical,CA:FALSE\n' "$san" > "$label.ext"
  openssl x509 -req -in "$label.csr" -CA ca.crt -CAkey ca.key -CAcreateserial -days 1 -sha256 -extfile "$label.ext" -out "$label.crt"
}
{ issue app video-preview.tas.test DNS:video-preview.tas.test; issue media media.tas.test DNS:media.tas.test;
  issue pg 127.0.0.1 IP:127.0.0.1; } >>"$WORK/certs.private.log" 2>&1
export SSL_CERT_FILE="$WORK/private-certs/ca.crt" SSL_CERT_DIR="$WORK/empty-trust-dir"
export NODE_EXTRA_CA_CERTS="$SSL_CERT_FILE"
certutil -N -d "sql:$HOME/.pki/nssdb" --empty-password
certutil -A -d "sql:$HOME/.pki/nssdb" -n TAS-SA08-one-run-root -t 'C,,' -i "$SSL_CERT_FILE"
export PFX_PASS=$(openssl rand -hex 24)
openssl pkcs12 -export -inkey app.key -in app.crt -certfile ca.crt -out app.pfx -passout env:PFX_PASS
rm -- ca.key
cd "$SOURCE"

stage PG_TLS
export PGHOST=127.0.0.1 PGPORT="$pg_port" PGUSER=tas_local_admin
export PGPASSWORD=$(openssl rand -hex 24)
export PGSSLMODE=verify-full PGSSLROOTCERT="$SSL_CERT_FILE"
printf '%s\n' "$PGPASSWORD" > "$WORK/pg-password"
"$pg/initdb" -D "$WORK/pgdata" --auth-local=trust --auth-host=scram-sha-256 --pwfile="$WORK/pg-password" \
  --username="$PGUSER" --no-locale --encoding=UTF8 >"$WORK/pg-init.private.log" 2>&1
rm -- "$WORK/pg-password"
chmod 600 "$WORK/private-certs/pg.key"
# Deny plaintext even on 127/8 for this throwaway cluster.
cat >"$WORK/pgdata/pg_hba.conf" <<'AUTH'
local all all reject
hostssl all all 127.0.0.1/32 scram-sha-256
hostnossl all all 127.0.0.1/32 reject
AUTH
"$pg/pg_ctl" -D "$WORK/pgdata" -o "-h 127.0.0.1 -p $pg_port -k '' -c ssl=on -c ssl_cert_file=$WORK/private-certs/pg.crt -c ssl_key_file=$WORK/private-certs/pg.key" \
  -l "$WORK/pg.private.log" -w -t 10 start >"$WORK/pg-start.private.log" 2>&1
pg_started=1
local_password=$(openssl rand -hex 24)
media_db_password=$(openssl rand -hex 24)
observer_db_password=$(openssl rand -hex 24)
{
  printf "CREATE ROLE tas_product_app LOGIN PASSWORD '%s';\n" "$local_password"
  printf "CREATE ROLE tas_product_calls LOGIN PASSWORD '%s';\n" "$media_db_password"
  printf "CREATE ROLE tas_product_observer LOGIN PASSWORD '%s';\n" "$observer_db_password"
  printf '%s\n' 'CREATE DATABASE tas_product_app OWNER tas_product_app;' 'CREATE DATABASE tas_product_calls;'
  printf '%s\n' 'REVOKE ALL ON DATABASE tas_product_app FROM PUBLIC;' 'REVOKE ALL ON DATABASE tas_product_calls FROM PUBLIC;'
  printf '%s\n' 'GRANT CONNECT ON DATABASE tas_product_calls TO tas_product_calls, tas_product_observer;'
} | "$pg/psql" -X -q -v ON_ERROR_STOP=1 -d postgres >"$WORK/roles.private.log" 2>&1
"$pg/psql" -X -q -v ON_ERROR_STOP=1 -d tas_product_calls -f "$SOURCE/platform/test-fixtures/sa08-call-store.sql" >"$WORK/schema.private.log" 2>&1
"$pg/psql" -X -q -v ON_ERROR_STOP=1 -d tas_product_calls >"$WORK/grants.private.log" 2>&1 <<'GRANTS'
GRANT USAGE ON SCHEMA tas_video_sa08 TO tas_product_calls;
GRANT SELECT, INSERT, UPDATE ON tas_video_sa08.call_sessions, tas_video_sa08.call_participants TO tas_product_calls;
GRANT SELECT ON tas_video_sa08.call_revocations TO tas_product_calls;
GRANT USAGE ON SCHEMA tas_video_sa08 TO tas_product_observer;
GRANT SELECT ON tas_video_sa08.call_sessions, tas_video_sa08.call_participants TO tas_product_observer;
GRANTS
[[ $("$pg/psql" -XAt -v ON_ERROR_STOP=1 -d postgres -c 'SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()') == t ]]
export Database__ConnectionString="Host=127.0.0.1;Port=$pg_port;Database=tas_product_app;Username=tas_product_app;Password=$local_password;Ssl Mode=VerifyFull;Root Certificate=$SSL_CERT_FILE"
export VideoCallPreview__StoreConnectionString="Host=127.0.0.1;Port=$pg_port;Database=tas_product_calls;Username=tas_product_calls;Password=$media_db_password;Ssl Mode=VerifyFull;Root Certificate=$SSL_CERT_FILE"
export Jwt__Issuer=tas-one-run-product Jwt__Audience=tas-one-run-product Jwt__LifetimeMinutes=10
export Jwt__SigningKey=$(openssl rand -base64 36) StudentCodes__Pepper=$(openssl rand -base64 36)
export Cors__AllowedOrigins__0=https://video-preview.tas.test StudentSessions__RateLimitPermitLimit=100 StudentSessions__RateLimitWindowSeconds=60
export Kestrel__Certificates__Default__Path="$WORK/private-certs/app.pfx" Kestrel__Certificates__Default__Password="$PFX_PASS"
export ASPNETCORE_ENVIRONMENT=Staging DOTNET_ENVIRONMENT=Staging ASPNETCORE_URLS=https://127.0.0.1:24443

clean_path="$WORK/node/bin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
launch_app() {
  cd "$write_build"
  local mode=${VideoCallPreview__Enabled:-false}
  local vars=(
    HOME="$HOME" PATH="$clean_path" DOTNET_ROOT="$DOTNET_ROOT" DOTNET_CLI_HOME="$DOTNET_CLI_HOME"
    DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 SSL_CERT_FILE="$SSL_CERT_FILE" SSL_CERT_DIR="$SSL_CERT_DIR"
    ASPNETCORE_ENVIRONMENT="$ASPNETCORE_ENVIRONMENT" DOTNET_ENVIRONMENT="$DOTNET_ENVIRONMENT" ASPNETCORE_URLS="$ASPNETCORE_URLS"
    Database__ConnectionString="$Database__ConnectionString" Jwt__Issuer="$Jwt__Issuer" Jwt__Audience="$Jwt__Audience"
    Jwt__LifetimeMinutes="$Jwt__LifetimeMinutes" Jwt__SigningKey="$Jwt__SigningKey" StudentCodes__Pepper="$StudentCodes__Pepper"
    Cors__AllowedOrigins__0="$Cors__AllowedOrigins__0" StudentSessions__RateLimitPermitLimit="$StudentSessions__RateLimitPermitLimit"
    StudentSessions__RateLimitWindowSeconds="$StudentSessions__RateLimitWindowSeconds"
    Kestrel__Certificates__Default__Path="$Kestrel__Certificates__Default__Path"
    Kestrel__Certificates__Default__Password="$Kestrel__Certificates__Default__Password" VideoCallPreview__Enabled="$mode"
  )
  if [[ "$mode" == true ]]; then
    vars+=(VideoCallPreview__StagingMediaVerified="$VideoCallPreview__StagingMediaVerified"
      VideoCallPreview__PrivateCabinetVerified="$VideoCallPreview__PrivateCabinetVerified"
      VideoCallPreview__CabinetOrigin="$VideoCallPreview__CabinetOrigin"
      VideoCallPreview__WorkspaceAllowlist="$VideoCallPreview__WorkspaceAllowlist"
      VideoCallPreview__LiveKitHost="$VideoCallPreview__LiveKitHost"
      VideoCallPreview__LiveKitApiKey="$VideoCallPreview__LiveKitApiKey"
      VideoCallPreview__LiveKitApiSecret="$VideoCallPreview__LiveKitApiSecret"
      VideoCallPreview__StoreConnectionString="$VideoCallPreview__StoreConnectionString"
      VideoCallPreview__ObservedProviderDeploymentId="$VideoCallPreview__ObservedProviderDeploymentId"
      VideoCallPreview__OrdinaryCloseEnabled="$VideoCallPreview__OrdinaryCloseEnabled"
      BoardPrototype__Enabled=true BoardPrototype__StagingWorkspaceId="$workspace"
      BoardPrototype__SigningKey="$board_signing" BoardPrototype__SceneRootKey="$board_scene"
      HostedSignalRBoard__Enabled=false)
  fi
  exec env -i "${vars[@]}" "$dotnet" Platform.Api.dll "$@"
}
clean_node() {
  local mode="$1"; shift
  # Never inherit Postgres roles/passwords, TAS signing material, media server
  # keys or TLS PFX password into seed/Chromium/reverse processes.
  if [[ "$mode" == browser ]]; then
    exec env -i HOME="$HOME" PATH="$clean_path" WORK="$WORK" SSL_CERT_FILE="$SSL_CERT_FILE"       SSL_CERT_DIR="$SSL_CERT_DIR" PLAYWRIGHT_BROWSERS_PATH="$PLAYWRIGHT_BROWSERS_PATH" SA08_CHROMIUM="$SA08_CHROMIUM"       "$node" "$suite" "$mode" "$@"
  fi
  if [[ "$mode" == seed ]]; then
    exec env -i HOME="$HOME" PATH="$clean_path" WORK="$WORK" SSL_CERT_FILE="$SSL_CERT_FILE" SSL_CERT_DIR="$SSL_CERT_DIR"       "$node" "$suite" "$mode" "$@"
  fi
  [[ "$mode" == tls-reverse ]] || return 2
  exec env -i HOME="$HOME" PATH="$clean_path" WORK="$WORK" "$node" "$suite" "$mode" "$@"
}
stage APP_MIGRATE
(launch_app --migrate) >"$WORK/migrations.private.log" 2>&1
ready_uri() {
  local uri="$1" port="$2" host="$3" i
  for i in {1..50}; do
    if curl -fSs --noproxy '*' --max-time 2 --cacert "$SSL_CERT_FILE" "$uri" >"$WORK/https-private.log" 2>&1; then
      return 0
    fi
    sleep .25
  done
  return 1
}

stage APP_OFF_BOOT
export VideoCallPreview__Enabled=false
launch_app >"$WORK/app-off.private.log" 2>&1 & app_pid=$!
ready_uri 'https://video-preview.tas.test/health/live' "$app_pid" video-preview.tas.test
[[ $(curl --noproxy '*' -sS --max-time 5 --cacert "$SSL_CERT_FILE" -o "$WORK/off-response.private.log" -w '%{http_code}' \
  'https://video-preview.tas.test/video-pilot/cabinet/teacher.html') == 404 ]]
(clean_node seed) >"$WORK/seed.private.log" 2>&1
workspace=$(jq -er '.workspaceId' "$WORK/synthetic-fixture.json")
lesson=$(jq -er '.lessonId' "$WORK/synthetic-fixture.json")
[[ "$workspace" =~ ^[a-f0-9-]{36}$ && "$lesson" =~ ^[a-f0-9-]{36}$ ]]
# Baseline with all close flags absent: even a structurally valid endpoint POST is not routed.
[[ $(curl --noproxy '*' -sS --max-time 5 --cacert "$SSL_CERT_FILE" -o "$WORK/off-end.private.log" -w '%{http_code}' \
  --json '{"sessionId":"65000000-0000-4000-8000-000000000011","expectedGeneration":1}' \
  "https://video-preview.tas.test/api/v1/teacher/lessons/$lesson/video-call/end") == 404 ]]
stop_pid "$app_pid"; app_pid=

stage MEDIA_LOCAL
key="sa08_$(openssl rand -hex 12)"; secret=$(openssl rand -hex 32)
cat >"$WORK/livekit.yaml" <<MEDIA
port: 27880
bind_addresses: ["127.0.0.1"]
prometheus:
  port: 27889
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
env -i HOME="$HOME" PATH="$clean_path" "$WORK/livekit-server" --config "$WORK/livekit.yaml" >"$WORK/livekit.private.log" 2>&1 & lk_pid=$!
clean_node tls-reverse >"$WORK/tls-reverse.private.log" 2>&1 & tls_pid=$!
ready_uri 'https://media.tas.test/' "$tls_pid" media.tas.test

stage APP_ON_BOOT
export VideoCallPreview__Enabled=true VideoCallPreview__StagingMediaVerified=true VideoCallPreview__PrivateCabinetVerified=true
export VideoCallPreview__CabinetOrigin=https://video-preview.tas.test VideoCallPreview__WorkspaceAllowlist="$workspace"
export VideoCallPreview__LiveKitHost=media.tas.test VideoCallPreview__LiveKitApiKey="$key" VideoCallPreview__LiveKitApiSecret="$secret"
export VideoCallPreview__ObservedProviderDeploymentId=$("$node" -p 'require("node:crypto").randomUUID()')
export VideoCallPreview__OrdinaryCloseEnabled=true
board_signing=$(openssl rand -base64 32)
board_scene=$(openssl rand -base64 32)
launch_app >"$WORK/app-on.private.log" 2>&1 & app_pid=$!
ready_uri 'https://video-preview.tas.test/video-pilot/cabinet/teacher.html' "$app_pid" video-preview.tas.test
grep -q 'tas-video-call-preview' "$WORK/https-private.log"

stage SHIPPED_SUPERVISOR
env -i HOME="$HOME" PATH="$clean_path" WORK="$WORK" PARENT_NETNS="$PARENT_NETNS" \
  SSL_CERT_FILE="$SSL_CERT_FILE" SSL_CERT_DIR="$SSL_CERT_DIR" \
  PLAYWRIGHT_BROWSERS_PATH="$PLAYWRIGHT_BROWSERS_PATH" SA08_CHROMIUM="$SA08_CHROMIUM" \
  SA08_PSQL="$pg/psql" TAS_SA08_OBSERVER_PASSWORD="$observer_db_password" \
  TAS_SA08_MEDIA_KEY="$key" TAS_SA08_MEDIA_SECRET="$secret" \
  TAS_SA08_OBSERVED_DEPLOYMENT="$VideoCallPreview__ObservedProviderDeploymentId" \
  TAS_SA08_SHIPPED_ORDINARY_CLOSE=1 "$node" "$CONTROL/shipped-supervisor.cjs" >"$WORK/shipped-supervisor.private.log" 2>&1
stage RESULT_PERMISSIONS
[[ -s "$WORK/shipped-close-browser.private.json" && -s "$WORK/shipped-close-server.private.json" ]]

stage SHUTDOWN
cleanup
printf '%s\n' COMPLETE >"$WORK/inner-cleanup"
stage COMPLETE
