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

[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/probe/sa08-stock-ordinary-close-20261217 ]]
[[ ${GITHUB_REPOSITORY,,} == arthur200014/testing-hosting && $(uname -m) == x86_64 && $(id -u) -ne 0 ]]
[[ ${GITHUB_RUN_ID:-} =~ ^[0-9]+$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[0-9]+$ ]]
[[ -d /usr/lib/postgresql/16/bin && -x /usr/bin/certutil ]]
command -v nft >/dev/null
source_root=$(realpath -- "$1")
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
base=7449c152acd9a570632e651ded5487b09ad047e6
candidate_tree=516b56e6903039e56a692e55f50cbd520af8214b
work=$(mktemp -d)
ns="sa08-stock-close-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
mkdir -p "$work"/{home,dotnet,node,nuget,driver,download} "$work/driver/node_modules/"{playwright,playwright-core}
chmod 700 "$work"
private="$work/download/private.log"

stage=EXACT_SOURCE
(
  [[ $(git -C "$source_root" rev-parse HEAD) == "$base" ]]
  [[ -z $(git -C "$source_root" status --porcelain) ]]
  [[ $(git -C "$control" rev-parse HEAD) == "$GITHUB_SHA" ]]
  (
    cd "$control"
    sha256sum --check --strict <<'SA08_CONTROL_PINS'
2c41268e0fd24185443f80a6fe907e664b4e4e07e504e59359fcd3eeeddab2b8  candidate.patch
f06df076645685dd77b012462ae10675c2f32f842232c87f2a765039bc33cb33  backend.patch
08799110a76004e8c778ef4ea80339b80451605b292d4d4b40b9db38ed5c4e96  candidate.paths
058c5fa9e5bb8ee53e7a701d9a8d947396315d3e010b6446b93572491dadc655  candidate.blobs
82a67152fdeea077b93cfe17e217cd2af5652209df019307ea45b2aa624da23f  stock-close-inner.sh
11b7b8e20bda0e87f5787f00bda1ef1d24c27a82df7662113481c42b01eea663  summarize.py
59d825eaac4f4e9e487b7efa3e6e9664084bdfa7eddcf45e6eba4b1295ff6e80  ../sa08-product-real-media/product-browser.cjs
21cb56aace441b31dfec333d41b0038de278170b35e7615c12b6a11a5466b720  ../sa08-product-real-media/ordinary-close-observer.cjs
SA08_CONTROL_PINS
  )
  git -C "$source_root" apply --check --index --whitespace=error-all "$control/candidate.patch"
  git -C "$source_root" apply --index --whitespace=error-all "$control/candidate.patch"
  [[ $(git -C "$source_root" write-tree) == 40d5561916f97cec5eaa313e0d7d57f3c7ade989 ]]
  git -C "$source_root" apply --check --index --whitespace=error-all "$control/backend.patch"
  git -C "$source_root" apply --index --whitespace=error-all "$control/backend.patch"
  git -C "$source_root" diff --cached --check
  git -C "$source_root" diff --quiet
  git -C "$source_root" diff --cached --name-only > "$work/actual.paths"
  cmp -s "$control/candidate.paths" "$work/actual.paths"
  [[ $(wc -l < "$work/actual.paths") -eq 11 ]]
  [[ $(git -C "$source_root" write-tree) == "$candidate_tree" ]]
  mapfile -t exact_paths < "$work/actual.paths"
  git -C "$source_root" ls-tree -r "$candidate_tree" -- "${exact_paths[@]}" > "$work/actual.blobs"
  cmp -s "$control/candidate.blobs" "$work/actual.blobs"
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
project="$source_root/platform/tests/Platform.Api.IntegrationTests/Platform.Api.IntegrationTests.csproj"
env -i HOME="$work/home" PATH="/usr/local/bin:/usr/bin:/bin" DOTNET_ROOT="$work/dotnet" \
  DOTNET_CLI_HOME="$work/home" NUGET_PACKAGES="$work/nuget" DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 \
  "$work/dotnet/dotnet" restore "$project" --source https://api.nuget.org/v3/index.json > "$private" 2>&1

stage=NETNS_CREATE
uid=$(id -u)
gid=$(id -g)
parent_namespace=$(readlink /proc/self/ns/net)
sudo -n ip netns add "$ns" > "$private" 2>&1
ns_active=true
sudo -n ip -n "$ns" link set lo up > "$private" 2>&1
# Use only the disposable network namespace's mounts and NAT table. Neither
# the runner host's /etc/hosts nor its privileged-port setting is modified.
stage=NETNS_HOSTS_PARENT
sudo -n mkdir -p -m 0755 -- /etc/netns > "$private" 2>&1
stage=NETNS_HOSTS_PRIVATE
sudo -n mkdir -m 0755 -- "/etc/netns/$ns" > "$private" 2>&1
ns_hosts=true
printf '127.0.0.1 localhost video-preview.tas.test\n127.0.0.2 media.tas.test\n::1 localhost ip6-localhost\n' |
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
result=0
sudo -n ip netns exec "$ns" setpriv --reuid="$uid" --regid="$gid" --clear-groups --no-new-privs \
  env -i HOME="$work/home" PATH="$work/node/bin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" WORK="$work" \
  SOURCE="$source_root" CONTROL="$control" PARENT_NETNS="$parent_namespace" \
  timeout --signal=TERM --kill-after=15s 450s bash "$control/stock-close-inner.sh" > "$work/isolated-private.log" 2>&1 || result=$?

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
# This program emits only a new JSON object with fixed schema and validated counters.
finished=true
python3 "$control/summarize.py" "$work" "$result" YES 2>>"$private"
