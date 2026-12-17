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

[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/probe/sa08-product-real-media-20261217 ]]
[[ ${GITHUB_REPOSITORY,,} == arthur200014/testing-hosting && $(uname -m) == x86_64 && $(id -u) -ne 0 ]]
[[ ${GITHUB_RUN_ID:-} =~ ^[0-9]+$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[0-9]+$ ]]
[[ -d /usr/lib/postgresql/16/bin && -x /usr/bin/certutil ]]
command -v nft >/dev/null
source_root=$(realpath -- "$1")
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
base=fc90fb427cca115b22f5d806e4d54b2e40b0dcae
candidate_tree=6be979d709d8e87eb78e5b18a8d85450a2403fb4
work=$(mktemp -d)
ns="sa08-product-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
mkdir -p "$work"/{home,dotnet,node,nuget,driver,download} "$work/driver/node_modules/"{playwright,playwright-core}
chmod 700 "$work"
private="$work/download/private.log"

stage=EXACT_SOURCE
(
  [[ $(git -C "$source_root" rev-parse HEAD) == "$base" ]]
  [[ -z $(git -C "$source_root" status --porcelain) ]]
  printf '%s  %s\n' 1918ed12ecec03d54df74cbd1420336a3104a145c23e118bc034ca2bb438a0b1 "$control/candidate.patch" | sha256sum -c
  git -C "$source_root" apply --check --index --whitespace=error-all "$control/candidate.patch"
  git -C "$source_root" apply --index --whitespace=error-all "$control/candidate.patch"
  git -C "$source_root" diff --cached --check
  git -C "$source_root" diff --cached --name-only > "$work/actual.paths"
  cmp -s "$control/candidate.paths" "$work/actual.paths"
  [[ $(wc -l < "$work/actual.paths") -eq 32 ]]
  [[ $(git -C "$source_root" write-tree) == "$candidate_tree" ]]
  git -C "$source_root" ls-tree -r "$candidate_tree" -- $(cat "$work/actual.paths") > "$work/actual.blobs"
  cmp -s "$control/candidate.blobs" "$work/actual.blobs"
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
  timeout --signal=TERM --kill-after=15s 390s bash "$control/product-inner.sh" > "$work/isolated-private.log" 2>&1 || result=$?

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
python3 "$control/summarize.py" "$work" "$result"
