#!/usr/bin/env bash
set -euo pipefail
umask 077
stage() { printf '%s\n' "$1" > "$WORK/phase"; }
pg=/usr/lib/postgresql/16/bin
dotnet="$WORK/dotnet/dotnet"
node="$WORK/node/bin/node"
project="$SOURCE/platform/src/Platform.Api/Platform.Api.csproj"
suite="$CONTROL/combined-browser.cjs"
origin="https://arthur200014-testing-hosting-stand-adfd.twc1.net"
pg_host=10.97.0.2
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
  rm -f -- "$WORK/private-certs/"*.key "$WORK/private-certs/"*.pfx "$WORK/synthetic-fixture.json" "$WORK/livekit.yaml" "$WORK/pg-password" "$WORK/pilot-secret"
  return "$ok"
}
trap 'cleanup || :' EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

stage NETWORK_IDENTITY
[[ $(id -u) -ne 0 && $(readlink /proc/self/ns/net) != "$PARENT_NETNS" ]]
[[ $(ip -j link show | jq -r '.[].ifname') == lo ]]
[[ $(ip -j -4 addr show lo | jq -r '.[].addr_info[] | .local + "/" + (.prefixlen|tostring)' | sort) == $'10.97.0.2/32\n127.0.0.1/8' ]]
stage NETWORK_ROUTES
[[ -z $(ip -4 route show default) && -z $(ip -6 route show default) ]]
[[ -z $(ip -j addr show | jq -r '.[].addr_info[] | select(.scope=="global") | .local') ]]
stage NETWORK_HOSTS
[[ $(getent --no-addrconfig -s files ahostsv4 arthur200014-testing-hosting-stand-adfd.twc1.net | awk 'NR==1{print $1}') == 127.0.0.1 ]]
[[ $(getent --no-addrconfig -s files ahostsv4 media.tas.test | awk 'NR==1{print $1}') == 127.0.0.2 ]]
stage NETWORK_PROCESS_RESOLVER
"$node" -e '
const {lookup}=require("node:dns/promises");
(async()=>{for(const [host,address] of [["arthur200014-testing-hosting-stand-adfd.twc1.net","127.0.0.1"],["media.tas.test","127.0.0.2"]]){
 const r=await lookup(host,{family:4,hints:0}); if(r.address!==address) process.exitCode=1;
}})().catch(()=>{process.exitCode=1;});'
stage NETWORK_ENV
for forbidden in GITHUB_TOKEN ACTIONS_RUNTIME_TOKEN HTTPS_PROXY HTTP_PROXY ALL_PROXY https_proxy http_proxy all_proxy NODE_USE_ENV_PROXY NODE_OPTIONS; do
  [[ -z ${!forbidden:-} ]]
done
[[ $(git -C "$SOURCE" rev-parse HEAD) == "$APP_COMMIT" && -z $(git -C "$SOURCE" status --porcelain --untracked-files=no) ]];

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
mkdir -p "$write_build/board-cabinet/board-prototype/editor"
cp -R "$WORK/editor-source/board-prototype/editor/dist" "$write_build/board-cabinet/board-prototype/editor/"
test -s "$write_build/board-cabinet/board-prototype/editor/dist/index.html"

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
{ issue app arthur200014-testing-hosting-stand-adfd.twc1.net DNS:arthur200014-testing-hosting-stand-adfd.twc1.net;
  issue media media.tas.test DNS:media.tas.test;
  openssl req -x509 -nodes -newkey rsa:2048 -days 1 -subj /CN=pg.sa08.test \
    -addext "subjectAltName=DNS:pg.sa08.test,IP:$pg_host" \
    -addext 'basicConstraints=critical,CA:TRUE' -addext 'extendedKeyUsage=serverAuth' \
    -keyout pg.key -out pg.crt; } >>"$WORK/certs.private.log" 2>&1
export SSL_CERT_FILE="$WORK/private-certs/ca.crt" SSL_CERT_DIR="$WORK/empty-trust-dir"
export NODE_EXTRA_CA_CERTS="$SSL_CERT_FILE"
certutil -N -d "sql:$HOME/.pki/nssdb" --empty-password
certutil -A -d "sql:$HOME/.pki/nssdb" -n TAS-SA08-one-run-root -t 'C,,' -i "$SSL_CERT_FILE"
# Verify the generated leaf, not a bypass, before browser starts.
openssl verify -CAfile "$SSL_CERT_FILE" -purpose sslserver -verify_hostname \
  arthur200014-testing-hosting-stand-adfd.twc1.net "$WORK/private-certs/app.crt" >>"$WORK/certs.private.log" 2>&1
certutil -L -d "sql:$HOME/.pki/nssdb" -n TAS-SA08-one-run-root >"$WORK/nss-root.private.log" 2>&1
export PFX_PASS=$(openssl rand -hex 24)
openssl pkcs12 -export -inkey app.key -in app.crt -certfile ca.crt -out app.pfx -passout env:PFX_PASS
rm -- ca.key
cd "$SOURCE"

stage PG_TLS
export PGHOST="$pg_host" PGPORT="$pg_port" PGUSER=tas_local_admin
export PGPASSWORD=$(openssl rand -hex 24)
export PGSSLMODE=verify-full PGSSLROOTCERT="$WORK/private-certs/pg.crt"
printf '%s\n' "$PGPASSWORD" > "$WORK/pg-password"
"$pg/initdb" -D "$WORK/pgdata" --auth-local=trust --auth-host=scram-sha-256 --pwfile="$WORK/pg-password" \
  --username="$PGUSER" --no-locale --encoding=UTF8 >"$WORK/pg-init.private.log" 2>&1
rm -- "$WORK/pg-password"
chmod 600 "$WORK/private-certs/pg.key"
# Deny plaintext even on 127/8 for this throwaway cluster.
cat >"$WORK/pgdata/pg_hba.conf" <<'AUTH'
local all all reject
hostssl all all 10.97.0.2/32 scram-sha-256
hostnossl all all 10.97.0.2/32 reject
AUTH
"$pg/pg_ctl" -D "$WORK/pgdata" -o "-h $pg_host -p $pg_port -k '' -c ssl=on -c ssl_cert_file=$WORK/private-certs/pg.crt -c ssl_key_file=$WORK/private-certs/pg.key" \
  -l "$WORK/pg.private.log" -w -t 10 start >"$WORK/pg-start.private.log" 2>&1
pg_started=1
local_password=$(openssl rand -hex 24)
owner_password=$(openssl rand -hex 24)
media_db_password=$(openssl rand -hex 24)
{
  printf "CREATE ROLE gen_user LOGIN PASSWORD '%s';\n" "$owner_password"
  printf "CREATE ROLE tas_product_runtime LOGIN PASSWORD '%s';\n" "$local_password"
  printf "CREATE ROLE tas_video_runtime LOGIN PASSWORD '%s';\n" "$media_db_password"
  printf '%s\n' 'CREATE DATABASE tas_product_app OWNER gen_user;' 'CREATE DATABASE tas_video_pilot;'
  printf '%s\n' 'REVOKE ALL ON DATABASE tas_product_app FROM PUBLIC;' 'REVOKE ALL ON DATABASE tas_video_pilot FROM PUBLIC;'
  printf '%s\n' 'GRANT CONNECT ON DATABASE tas_product_app TO tas_product_runtime;'
  printf '%s\n' 'GRANT CONNECT ON DATABASE tas_video_pilot TO tas_video_runtime;'
} | "$pg/psql" -X -q -v ON_ERROR_STOP=1 -d postgres >"$WORK/roles.private.log" 2>&1
"$pg/psql" -X -q -v ON_ERROR_STOP=1 -d tas_video_pilot -f "$SOURCE/platform/test-fixtures/sa08-call-store.sql" >"$WORK/schema.private.log" 2>&1
"$pg/psql" -X -q -v ON_ERROR_STOP=1 -d tas_video_pilot >"$WORK/grants.private.log" 2>&1 <<'GRANTS'
GRANT USAGE ON SCHEMA tas_video_sa08 TO tas_video_runtime;
GRANT SELECT, INSERT, UPDATE ON tas_video_sa08.call_sessions, tas_video_sa08.call_participants TO tas_video_runtime;
GRANT SELECT ON tas_video_sa08.call_revocations TO tas_video_runtime;
GRANTS
[[ $("$pg/psql" -XAt -v ON_ERROR_STOP=1 -d postgres -c 'SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()') == t ]]
pg_pin=$(openssl x509 -in "$PGSSLROOTCERT" -outform DER | sha256sum | cut -d' ' -f1)
owner_connection="Host=$pg_host;Port=$pg_port;Database=tas_product_app;Username=gen_user;Password=$owner_password;Ssl Mode=VerifyFull"
export Database__ConnectionString="Host=$pg_host;Port=$pg_port;Database=tas_product_app;Username=tas_product_runtime;Password=$local_password;Ssl Mode=VerifyFull"
export VideoCallPreview__StoreConnectionString="Host=$pg_host;Port=$pg_port;Database=tas_video_pilot;Username=tas_video_runtime;Password=$media_db_password;Ssl Mode=VerifyFull"
export Jwt__Issuer=tas-one-run-product Jwt__Audience=tas-one-run-product Jwt__LifetimeMinutes=10
export Jwt__SigningKey=$(openssl rand -base64 36) StudentCodes__Pepper=$(openssl rand -base64 36)
export Cors__AllowedOrigins__0="$origin" StudentSessions__RateLimitPermitLimit=100 StudentSessions__RateLimitWindowSeconds=60
stage PILOT_SECRET
openssl rand -hex 32 > "$WORK/pilot-secret"
gate_secret=$(<"$WORK/pilot-secret")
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
    StagingPilotGate__Enabled=true StagingPilotGate__Origin="$origin" StagingPilotGate__AccessSecret="$gate_secret"
    StagingDatabaseTls__Host="$pg_host" StagingDatabaseTls__ServerName=pg.sa08.test StagingDatabaseTls__CertificateSha256="$pg_pin"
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
      BoardPrototype__Enabled=true BoardPrototype__StagingVideoPilot=true BoardPrototype__StagingWorkspaceId="$workspace"
      BoardPrototype__SigningKey="$board_signing" BoardPrototype__SceneRootKey="$board_scene"
      BoardSignalR__HostedEnabled=false)
  fi
  exec env -i "${vars[@]}" "$dotnet" Platform.Api.dll "$@"
}
clean_node() {
  local mode="$1"; shift
  # Never inherit Postgres roles/passwords, TAS signing material, media server
  # keys or TLS PFX password into seed/Chromium/reverse processes.
  if [[ "$mode" == browser ]]; then
    exec env -i HOME="$HOME" PATH="$clean_path" WORK="$WORK" SSL_CERT_FILE="$SSL_CERT_FILE"       SSL_CERT_DIR="$SSL_CERT_DIR" PLAYWRIGHT_BROWSERS_PATH="$PLAYWRIGHT_BROWSERS_PATH" SA08_CHROMIUM="$SA08_CHROMIUM" TAS_SA08_REAL_COMBINED=1 "$node" "$suite" "$mode" "$@"
  fi
  if [[ "$mode" == seed ]]; then
    exec env -i HOME="$HOME" PATH="$clean_path" WORK="$WORK" SSL_CERT_FILE="$SSL_CERT_FILE" SSL_CERT_DIR="$SSL_CERT_DIR" TAS_SA08_REAL_COMBINED=1 "$node" "$suite" "$mode" "$@"
  fi
  [[ "$mode" == tls-reverse ]] || return 2
  exec env -i HOME="$HOME" PATH="$clean_path" WORK="$WORK" "$node" "$suite" "$mode" "$@"
}
stage APP_MIGRATE
(Database__ConnectionString="$owner_connection" launch_app --migrate) >"$WORK/migrations.private.log" 2>&1
PGUSER=gen_user PGPASSWORD="$owner_password" "$pg/psql" -X -q -v ON_ERROR_STOP=1 -d tas_product_app > "$WORK/app-grants.private.log" 2>&1 <<'GRANTS'
GRANT USAGE ON SCHEMA platform TO tas_product_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA platform TO tas_product_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA platform TO tas_product_runtime;
GRANT SELECT ON TABLE public."__EFMigrationsHistory" TO tas_product_runtime;
GRANTS
ready_uri() {
  local uri="$1" i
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
ready_uri "$origin/health/live"
(clean_node seed) >"$WORK/seed.private.log" 2>&1
workspace=$(jq -er '.workspaceId' "$WORK/synthetic-fixture.json")
lesson=$(jq -er '.lessonId' "$WORK/synthetic-fixture.json")
[[ "$workspace" =~ ^[a-f0-9-]{36}$ && "$lesson" =~ ^[a-f0-9-]{36}$ ]]
stop_pid "$app_pid"; app_pid=
stage BOARD_SCHEMA
{
  printf 'BEGIN;\n'
  printf "SELECT set_config('tas.sa08_board_database','tas_product_app',true), set_config('tas.sa08_board_runtime','tas_product_runtime',true), set_config('tas.sa08_board_workspace','%s',true);\n" "$workspace"
  cat "$SOURCE/platform/test-fixtures/sa08-stage-board-schema.sql"
  printf '\nCOMMIT;\n'
} | PGUSER=gen_user PGPASSWORD="$owner_password" "$pg/psql" -X -q -v ON_ERROR_STOP=1 -d tas_product_app >"$WORK/board-schema.private.log" 2>&1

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
ready_uri 'https://media.tas.test/'

stage APP_ON_BOOT
export VideoCallPreview__Enabled=true VideoCallPreview__StagingMediaVerified=true VideoCallPreview__PrivateCabinetVerified=true
export VideoCallPreview__CabinetOrigin="$origin" VideoCallPreview__WorkspaceAllowlist="$workspace"
export VideoCallPreview__LiveKitHost=media.tas.test VideoCallPreview__LiveKitApiKey="$key" VideoCallPreview__LiveKitApiSecret="$secret"
export VideoCallPreview__ObservedProviderDeploymentId=$("$node" -p 'require("node:crypto").randomUUID()')
export VideoCallPreview__OrdinaryCloseEnabled=true
board_signing=$(openssl rand -base64 32)
board_scene=$(openssl rand -base64 32)
launch_app >"$WORK/app-on.private.log" 2>&1 & app_pid=$!
ready_uri "$origin/health/ready"

stage COMBINED_STOCK_BROWSER
(clean_node browser) >"$WORK/combined-browser.private.log" 2>&1
stage PROVE_DURABLE_METHODS
[[ -s "$WORK/combined-browser-evidence.private.json" ]]
board="lesson-${lesson//-/}"
workspace_key="${workspace//-/}"
head=$("$pg/psql" -XAtq -v ON_ERROR_STOP=1 -d tas_product_app -c "SELECT revision FROM tas_board_video_sa08.board_heads WHERE workspace='$workspace_key' AND board='$board'")
[[ "$head" == 3 ]]
ended=$("$pg/psql" -XAtq -v ON_ERROR_STOP=1 -d tas_video_pilot -c "SELECT count(*) FROM tas_video_sa08.call_sessions WHERE workspace_id='$workspace' AND lesson_id='$lesson' AND state=4 AND ended_at IS NOT NULL")
[[ "$ended" == 1 ]]

stage SHUTDOWN
cleanup
printf '%s\n' COMPLETE >"$WORK/inner-cleanup"
stage COMPLETE
