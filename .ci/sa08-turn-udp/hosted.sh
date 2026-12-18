#!/usr/bin/env bash
set -euo pipefail
umask 077
stage=PRECONDITIONS work= service_pid= report_fd=1
finished=false; namespaces=(); hosts=()
on_exit() {
  local code=$?
  trap - EXIT
  if [[ -n "$service_pid" ]]; then kill -TERM "$service_pid" >/dev/null 2>&1 || :; fi
  if declare -F clean_owned >/dev/null; then clean_owned || code=1; fi
  if [[ -n "$service_pid" ]]; then wait "$service_pid" || :; fi
  # A cleanup error must not suppress the original bounded failure phase.
  if [[ -n "$work" ]]; then rm -rf -- "$work" >/dev/null 2>&1 || code=1; fi
  if ! $finished; then printf '{"status":"NOT_CONFIRMED","stage":"%s"}\n' "$stage" >&"$report_fd"; fi
  exit "$code"
}
trap on_exit EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/probe/sa08-turn-udp-20261218 ]]
[[ ${GITHUB_REPOSITORY,,} == arthur200014/testing-hosting && $(uname -m) == x86_64 && $(id -u) -ne 0 ]]
[[ ${GITHUB_RUN_ID:-} =~ ^[0-9]+$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[0-9]+$ && ${GITHUB_EVENT_NAME:-} == push ]]
[[ -d /usr/lib/postgresql/16/bin && -x /usr/bin/certutil ]]
for tool in nft ip jq sudo setpriv openssl; do command -v "$tool" >/dev/null; done
source_root=$(realpath -- "$1")
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
mkdir -p "$work"/{home,dotnet,node,nuget,driver,download} "$work/driver/node_modules/"{playwright,playwright-core}
chmod 700 "$work"
private="$work/download/private.log"
stage=EXACT_SOURCE
(
  [[ $(git -C "$source_root" rev-parse HEAD) == 8fe1bf6dbfc3fb79e9aff818386ab3cc70852c4b ]]
  [[ -z $(git -C "$source_root" status --porcelain) ]]
  printf '%s  %s\n' 84a005b2ed5aed6ca96ca7b3e9f76ac1a81fb7a06ab34718e1d84c771eab119b \
    "$source_root/platform/lesson-video-livekit-2-18-6.mjs" | sha256sum -c
  (cd "$control"; sha256sum -c inputs.sha256)
) >"$private" 2>&1
stage=PRIVATE_NETWORK_SETUP
source "$control/network.sh"
# Bash may invoke EXIT before unwinding a function redirect on a fatal expansion.
exec {report_fd}>&1
private_setup >"$private" 2>&1
exec {report_fd}>&-
report_fd=1
printf '{"status":"MILESTONE","stage":"PRIVATE_NETWORK_READY"}\n'
download() {
  curl -fsSL --proto '=https' --retry 1 --max-time 100 "$1" -o "$2"
}
verify512() {
  [[ "$(openssl dgst -sha512 -binary "$1" | openssl base64 -A)" == "$2" ]]
}
stage=PINNED_DOWNLOADS
(
  cd "$work/download"
  download https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-linux-x64.tar.gz dotnet.tgz
  printf '%s  %s\n' 04194d97c08e371b9a91fa0617ad23dc6b228d3f7c776201c01af1433d569f95f3f30c88c6617c3bbc70f54eb8b4c4333a8b02bdb3ec80fb684dce54e2a37da5 dotnet.tgz | sha512sum -c
  tar xzf dotnet.tgz -C "$work/dotnet"
  download https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz node.txz
  printf '%s  %s\n' e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17 node.txz | sha256sum -c
  tar xJf node.txz -C "$work/node" --strip-components=1
  download https://github.com/livekit/livekit/releases/download/v1.14.0/livekit_1.14.0_linux_amd64.tar.gz server.tgz
  printf '%s  %s\n' 9e1e8fccab70d0b5c0c9a507e94d0935fa8aead7aeef9bb4140a1127a1af793b server.tgz | sha256sum -c
  tar xzf server.tgz -C "$work" livekit-server
  download https://registry.npmjs.org/playwright/-/playwright-1.56.1.tgz playwright.tgz
  verify512 playwright.tgz 'aFi5B0WovBHTEvpM3DzXTUaeN6eN0qWnTkKx4NQaH4Wvcmc153PdaY2UBdSYKaGYw+UyWXSVyxDUg5DoPEttjw=='
  tar xzf playwright.tgz -C "$work/driver/node_modules/playwright" --strip-components=1
  download https://registry.npmjs.org/playwright-core/-/playwright-core-1.56.1.tgz playwright-core.tgz
  verify512 playwright-core.tgz 'hutraynyn31F+Bifme+Ps9Vq59hKuUCz7H1kDOcBs+2oGguKkWTU50bBWrtz34OUWmIwpBTWDxaRPXrIXkgvmQ=='
  tar xzf playwright-core.tgz -C "$work/driver/node_modules/playwright-core" --strip-components=1
) > "$private" 2>&1

stage=DEPENDENCIES
env -i HOME="$work/home" PATH="$work/node/bin:/usr/local/bin:/usr/bin:/bin" PLAYWRIGHT_BROWSERS_PATH="$work/browsers" \
  "$work/node/bin/node" "$work/driver/node_modules/playwright/cli.js" install chromium > "$private" 2>&1
project="$source_root/platform/src/Platform.Api/Platform.Api.csproj"
env -i HOME="$work/home" PATH="/usr/local/bin:/usr/bin:/bin" DOTNET_ROOT="$work/dotnet" \
  DOTNET_CLI_HOME="$work/home" NUGET_PACKAGES="$work/nuget" DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 \
  "$work/dotnet/dotnet" restore "$project" --source https://api.nuget.org/v3/index.json > "$private" 2>&1

stage=SERVICE_START
sudo -n ip netns exec "$service" setpriv --reuid="$uid" --regid="$gid" --clear-groups --no-new-privs \
  env -i HOME="$work/home" PATH="$work/node/bin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" WORK="$work" \
    SOURCE="$source_root" CONTROL="$control" PARENT_NETNS="$parent_namespace" SERVICE_NETNS="$sn" \
  timeout --signal=TERM --kill-after=12s 450s bash "$control/service.sh" >"$work/service.private.log" 2>&1 & service_pid=$!
ready=false
for attempt in {1..400}; do
  kill -0 "$service_pid"
  if [[ -f "$work/service-ready" && $(<"$work/service-ready") == READY ]]; then ready=true; break; fi
  sleep .5
done
$ready
chromium=$(<"$work/chromium-path")
[[ "$chromium" == "$work/browsers/"* && -x "$chromium" ]]
stage=AUTHENTICATED_TURN_BROWSERS
if ! env -i PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin WORK="$work" CONTROL="$control" \
  SA08_CHROMIUM="$chromium" SA08_PRIVATE_TURN_PROBE=1 HOST_NETNS="$parent_namespace" SERVICE_NETNS="$sn" \
  timeout --signal=TERM --kill-after=12s 145s "$work/node/bin/node" "$control/coordinate.cjs" "$teacher" "$pupil" "$tn" "$pn" \
  >"$work/coordinate.private.log" 2>&1; then
  observed=
  if [[ -f "$work/turn-worker-phase" && ! -L "$work/turn-worker-phase" ]]; then
    read -r observed < "$work/turn-worker-phase" || :
  fi
  case "$observed" in
    TEACHER_JOIN|PUPIL_JOIN|SELECTED_RELAY_AND_MEDIA|CLEAN_BROWSER_WORKERS) stage="$observed";;
  esac
  exit 1
fi
printf '%s\n' DONE > "$work/workers-done"
stage=TEARDOWN
wait "$service_pid"; service_pid=
[[ -f "$work/service-cleanup" && $(<"$work/service-cleanup") == COMPLETE ]]
for ns in "$service" "$teacher" "$pupil"; do
   [[ -z $(sudo -n ip netns pids "$ns") ]]
done
clean_owned
sudo -n ip netns list >"$work/netns-list"
! awk -v a="$teacher" -v b="$pupil" -v c="$service" '$1==a||$1==b||$1==c{ seen=1 } END{exit !seen}' "$work/netns-list"
stage=SAFE_EVIDENCE
safe=$(python3 "$control/summarize.py" "$work/turn-tls.private.json")
stage=SCRATCH_CLEANUP
rm -rf -- "$work" >/dev/null 2>&1
work=
finished=true
printf '%s\n' "$safe"

