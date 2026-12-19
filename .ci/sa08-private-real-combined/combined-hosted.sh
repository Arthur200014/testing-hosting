#!/usr/bin/env bash
set -euo pipefail
umask 077
stage=PRECONDITIONS
ns_hosts=false
work=
ns=
ns_active=false
finished=false
cleanup_outer() {
  local rc=$?
  trap - EXIT
  if $ns_active; then
    sudo -n ip netns del "$ns" >/dev/null 2>&1 || rc=1
  fi
  if $ns_hosts; then
    sudo -n rm -f -- "/etc/netns/$ns/hosts" >/dev/null 2>&1 || rc=1
    sudo -n rmdir -- "/etc/netns/$ns" >/dev/null 2>&1 || rc=1
  fi
  if [[ -n "$work" ]]; then rm -rf -- "$work"; fi
  if ! $finished; then printf '{"status":"BLOCKED","stage":"%s"}\n' "$stage"; fi
  exit "$rc"
}
trap cleanup_outer EXIT

[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/probe/sa08-quality-live-layer-20261220 ]]
[[ ${GITHUB_REPOSITORY,,} == arthur200014/testing-hosting && $(uname -m) == x86_64 && $(id -u) -ne 0 ]]
[[ ${GITHUB_RUN_ID:-} =~ ^[0-9]+$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[0-9]+$ ]]
[[ -d /usr/lib/postgresql/16/bin && -x /usr/bin/certutil ]]
command -v nft >/dev/null
source_root=$(realpath -- "$1")
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
ns="sa08-real-combined-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
mkdir -p "$work"/{home,dotnet,node,nuget,driver,download} "$work/driver/node_modules/"{playwright,playwright-core}
chmod 700 "$work"
private="$work/download/private.log"

stage=EXACT_SOURCE
(
  [[ "$APP_COMMIT" =~ ^[0-9a-f]{40}$ ]]
  [[ $(git -C "$source_root" rev-parse HEAD) == "$APP_COMMIT" ]]
  [[ -z $(git -C "$source_root" status --porcelain --untracked-files=no) ]]
  [[ $(git -C "$control" rev-parse HEAD) == "$GITHUB_SHA" ]]
  grep -q 'tas-video-private-access' "$source_root/platform/src/Platform.Api/VideoConferencing/LessonVideoPreviewCabinet.cs"
  grep -q 'same-origin.*omit' "$source_root/platform/lesson-video-call.mjs"
  printf '%s  %s\n' 84a005b2ed5aed6ca96ca7b3e9f76ac1a81fb7a06ab34718e1d84c771eab119b "$source_root/platform/lesson-video-livekit-2-18-6.mjs" | sha256sum -c
) > "$private" 2>&1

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

stage=BUILD_PACKAGED_EDITOR
mkdir -p "$work/editor-source"
cp "$source_root/platform/lesson-board-ui.mjs" "$work/editor-source/"
cp -R "$source_root/platform/board-prototype" "$work/editor-source/"
(
  cd "$work/editor-source/board-prototype"
  env -i HOME="$work/home" PATH="$work/node/bin:/usr/local/bin:/usr/bin:/bin" npm ci --no-audit --no-fund
  env -i HOME="$work/home" PATH="$work/node/bin:/usr/local/bin:/usr/bin:/bin" npm run editor:build -- --mode hosted
  test -s editor/dist/index.html
) >"$private" 2>&1

stage=NETNS_CREATE
uid=$(id -u)
gid=$(id -g)
parent_namespace=$(readlink /proc/self/ns/net)
sudo -n ip netns add "$ns" > "$private" 2>&1
ns_active=true
sudo -n ip -n "$ns" link set lo up > "$private" 2>&1
sudo -n ip -n "$ns" addr add 10.97.0.2/32 dev lo scope host > "$private" 2>&1
# Use only the disposable network namespace's mounts and NAT table. Neither
# the runner host's /etc/hosts nor its privileged-port setting is modified.
stage=NETNS_HOSTS_PARENT
sudo -n mkdir -p -m 0755 -- /etc/netns > "$private" 2>&1
stage=NETNS_HOSTS_PRIVATE
sudo -n mkdir -m 0755 -- "/etc/netns/$ns" > "$private" 2>&1
ns_hosts=true
printf '127.0.0.1 localhost arthur200014-testing-hosting-stand-adfd.twc1.net\n127.0.0.2 media.tas.test\n::1 localhost ip6-localhost\n' |
  sudo -n tee "/etc/netns/$ns/hosts" > "$private" 2>&1
[[ $(sudo -n ip netns exec "$ns" readlink /proc/self/ns/net) != "$parent_namespace" ]]
stage=NETNS_LOCAL_NAT
sudo -n ip netns exec "$ns" nft -f - > "$private" 2>&1 <<'NAT'
table ip tas_product_private {
  chain output {
    type nat hook output priority dstnat; policy accept;
    ip daddr 127.0.0.1 tcp dport 443 dnat to 127.0.0.1:24443
    ip daddr 127.0.0.2 tcp dport 443 dnat to 127.0.0.2:24444
  }
}
NAT

# Only the disposable namespace, its loopback, and the selected local media
# socket may be shaped. No VETH/default routes and no runner host changes.
command -v tc >/dev/null
shape_controller(){
  local raw port remote_port stats bytes packets drops i=0
  local stage=waiting
  while (( i < 3900 )); do
    ((i+=1))
    if [[ -f "$work/quality-request" ]]; then
      raw=$(<"$work/quality-request")
      rm -- "$work/quality-request"
      if [[ $stage == waiting && "$raw" =~ ^([0-9]{4,5}),([0-9]{4,5})$ ]]; then
        port=$((10#${BASH_REMATCH[1]}))
        remote_port=$((10#${BASH_REMATCH[2]}))
        if ! (( port >= 1024 && port <= 65535 && remote_port >= 1024 && remote_port <= 65535 && port != remote_port )); then return 1; fi
        if ! sudo -n ip netns exec "$ns" ss -H -uanp "sport = :$remote_port" | grep -q '"livekit-server",pid='; then
          printf '{"applied":false,"stage":"LIVEKIT_SOCKET_UNVERIFIED"}\n' >"$work/shape.quality-ack.tmp"
          mv -- "$work/shape.quality-ack.tmp" "$work/shape.quality-ack"
          return 1
        fi
        sudo -n ip netns exec "$ns" tc qdisc add dev lo root handle 1: prio bands 3 \
          priomap 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 || return 1
        sudo -n ip netns exec "$ns" tc qdisc add dev lo parent 1:1 handle 10: netem \
          limit 16 delay 35ms 8ms rate 240kbit || return 1
        sudo -n ip netns exec "$ns" tc filter add dev lo parent 1: protocol ip pref 1 u32 \
          match ip protocol 17 0xff \
          match ip sport "$port" 0xffff match ip dport "$remote_port" 0xffff flowid 1:1 || return 1
        printf '{"applied":true}\n' >"$work/shape.quality-ack.tmp"
        mv -- "$work/shape.quality-ack.tmp" "$work/shape.quality-ack"
        stage=shaping
      elif [[ $stage == shaping && "$raw" == clear ]]; then
        stats=$(sudo -n ip netns exec "$ns" tc -s -j qdisc show dev lo) || return 1
        bytes=$(jq -er '.[]|select(.handle=="10:" and .kind=="netem")|.bytes' <<<"$stats") || return 1
        packets=$(jq -er '.[]|select(.handle=="10:" and .kind=="netem")|.packets' <<<"$stats") || return 1
        drops=$(jq -er '.[]|select(.handle=="10:" and .kind=="netem")|.drops' <<<"$stats") || return 1
        [[ "$bytes" =~ ^[0-9]+$ && "$packets" =~ ^[0-9]+$ && "$drops" =~ ^[0-9]+$ ]] || return 1
        sudo -n ip netns exec "$ns" tc qdisc del dev lo root handle 1: || return 1
        printf '{"bytes":%s,"packets":%s,"drops":%s}\n' "$bytes" "$packets" "$drops" >"$work/clear.quality-ack.tmp"
        mv -- "$work/clear.quality-ack.tmp" "$work/clear.quality-ack"
        return 0
      else
        return 1
      fi
    fi
    sleep .1
  done
  return 1
}
shape_controller >"$work/quality-tc.private.log" 2>&1 & shape_pid=$!

result=0
sudo -n ip netns exec "$ns" setpriv --reuid="$uid" --regid="$gid" --clear-groups --no-new-privs \
  env -i HOME="$work/home" PATH="$work/node/bin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" WORK="$work" \
  SOURCE="$source_root" CONTROL="$control" PARENT_NETNS="$parent_namespace" APP_COMMIT="$APP_COMMIT" \
  timeout --signal=TERM --kill-after=15s 390s bash "$control/combined-inner.sh" > "$work/isolated-private.log" 2>&1 || result=$?

if (( result == 0 )); then
  wait "$shape_pid" || result=1
else
  kill "$shape_pid" 2>/dev/null || :
  wait "$shape_pid" || :
fi
stage=NAMESPACE_TEARDOWN
# Do not publish PASS while any process associated with this namespace remains.
remaining_pids=$(sudo -n ip netns pids "$ns" 2>"$private")
[[ -z "$remaining_pids" ]]
sudo -n ip netns del "$ns" > "$private" 2>&1
ns_active=false
sudo -n rm -- "/etc/netns/$ns/hosts" > "$private" 2>&1
sudo -n rmdir -- "/etc/netns/$ns" > "$private" 2>&1
ns_hosts=false
stage=EVIDENCE
# Report only numeric counters and fixed booleans. Never print raw logs.
if [[ $result != 0 ]]; then
  phase=$(cat "$work/phase" 2>/dev/null || true)
  [[ $phase =~ ^[A-Z0-9_]{3,48}$ ]] || phase=UNKNOWN
  printf '{"status":"BLOCKED","stage":"%s"}\n' "$phase"
  if [[ -s "$work/quality-baseline.partial.json" ]]; then
    jq -ec '{baselineCounters:{teacher:(.teacher|{renderedP50,decodedP50,audioPackets}),pupil:(.pupil|{renderedP50,decodedP50,audioPackets})}}' "$work/quality-baseline.partial.json"
  fi
  if [[ -s "$work/quality-live-partial.jsonl" ]]; then
    jq -ec '{partialLiveLayerObservation:.}' "$work/quality-live-partial.jsonl"
  fi
  finished=true
  exit 1
fi
[[ $(cat "$work/inner-cleanup") == COMPLETE ]]
evidence="$work/combined-browser-evidence.private.json"
jq -ec --arg app "$APP_COMMIT" '


  select(.schema==4 and .endedBoth and .shapedPathSame and .shaping.bytes>0 and .shaping.packets>0 and
    .baseline.teacher.renderedFpsP50>=8 and .baseline.pupil.renderedFpsP50>=8 and
    (.layerStates.lowStable.activeRids==["q"]) and (.shapedLow.pupil.wireRids==["q"]) and
    (.layerStates.highStable.activeRids==["f","h","q"]) and (.layerStates.stillSame.sameAudio and .layerStates.stillSame.sameVideo))
  | {status:"MEASURED_LIVE_LAYER", mode:"isolated_stock_tas_same_stream_240kbit_udp",source:$app,namespaceRemoved:true,
     wanNotTested:true, measurements:.}
' "$evidence"
finished=true
