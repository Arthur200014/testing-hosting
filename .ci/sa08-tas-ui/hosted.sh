#!/usr/bin/env bash
set -euo pipefail
umask 077
stage=PRECONDITIONS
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
  if [[ -n "$work" ]]; then rm -rf -- "$work"; fi
  if ! $finished; then printf '{"status":"BLOCKED","stage":"%s"}\n' "$stage"; fi
  exit "$rc"
}
trap cleanup_outer EXIT

[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/probe/sa08-tas-ui-20261217 ]]
[[ ${GITHUB_REPOSITORY,,} == arthur200014/testing-hosting && $(uname -m) == x86_64 && $(id -u) -ne 0 ]]
[[ ${GITHUB_RUN_ID:-} =~ ^[0-9]+$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[0-9]+$ ]]
[[ -d /usr/lib/postgresql/16/bin ]]
source_root=$(realpath -- "$1")
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
base=fc90fb427cca115b22f5d806e4d54b2e40b0dcae
candidate_tree=e0e849b3482910a24ed563790e1d3ce89e45a60a
work=$(mktemp -d)
ns="sa08-ui-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
mkdir -p "$work"/{home,dotnet,node,nuget,client,driver,download} "$work/driver/node_modules/"{playwright,playwright-core}
chmod 700 "$work"
private="$work/download/private.log"

stage=EXACT_SOURCE
(
  [[ $(git -C "$source_root" rev-parse HEAD) == "$base" ]]
  [[ -z $(git -C "$source_root" status --porcelain) ]]
  printf '%s  %s\n' c246a70335714b01c65181572aa2b011e373d030828e5c32caaf30a0cd7471ba "$control/candidate.patch" | sha256sum -c
  printf '%s  %s\n' f04456dfd688d9817873a6f92faf2f7188e88479ce7bc483d8c897218e5d68eb "$control/ui-probe.cjs" | sha256sum -c
  printf '%s  %s\n' 49c6b7a3511c0c2660064847ddb1151a89cb5b204b9cf18e302216556d6e6f5c "$control/summarize-ui.py" | sha256sum -c
  if grep -Ev '^platform/(src/Platform[.]Api/VideoConferencing/|tests/Platform[.]Api[.]IntegrationTests/|test-fixtures/)[-A-Za-z0-9._/]+$' "$control/candidate.paths"; then exit 1; fi
  git -C "$source_root" apply --check --index --whitespace=error-all "$control/candidate.patch"
  git -C "$source_root" apply --index --whitespace=error-all "$control/candidate.patch"
  git -C "$source_root" diff --cached --check
  git -C "$source_root" diff --cached --name-only > "$work/actual.paths"
  cmp -s "$control/candidate.paths" "$work/actual.paths"
  [[ $(wc -l < "$work/actual.paths") -eq 23 ]]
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
  download https://registry.npmjs.org/livekit-client/-/livekit-client-2.18.6.tgz client.tgz
  verify512 client.tgz 'JTOSWkRrFC9KayPvasbnXpAmt+J/ILk5c8f3xUmjqazZk7j9QTyj0qhDHIgdyy/5KFqjqaRmtPu/InMB+WlkPA=='
  tar xzf client.tgz -C "$work/client" --strip-components=2 package/dist/livekit-client.umd.js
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

stage=NETWORK_NAMESPACE
uid=$(id -u)
gid=$(id -g)
parent_namespace=$(readlink /proc/self/ns/net)
sudo -n ip netns add "$ns" > "$private" 2>&1
ns_active=true
sudo -n ip -n "$ns" link set lo up > "$private" 2>&1
result=0
sudo -n ip netns exec "$ns" setpriv --reuid="$uid" --regid="$gid" --clear-groups --no-new-privs \
  env -i HOME="$work/home" PATH="$work/node/bin:/usr/local/bin:/usr/bin:/bin" WORK="$work" \
  SOURCE="$source_root" CONTROL="$control" PARENT_NETNS="$parent_namespace" \
  timeout --signal=TERM --kill-after=12s 360s bash "$control/isolated.sh" > "$work/isolated-private.log" 2>&1 || result=$?

stage=NAMESPACE_TEARDOWN
sudo -n ip netns pids "$ns" > "$work/namespace-pids" 2> "$private"
sudo -n ip netns del "$ns" > "$private" 2>&1
ns_active=false
sudo -n ip netns list > "$work/namespace-list" 2> "$private"
[[ -z $(awk -v label="$ns" '$1 == label { print $1 }' "$work/namespace-list") ]]
if [[ ! -s "$work/namespace-pids" && -f "$work/inner-cleanup" && $(<"$work/inner-cleanup") == BOTH_STOPPED ]]; then
  printf '%s\n' '{"liveKitStopped":true,"postgresStopped":true,"namespaceRemoved":true}' > "$work/cleanup.json"
fi
stage=EVIDENCE
# Only a fixed-schema summary and verified counters, never raw logs/URLs/tokens/TRX.
finished=true
python3 "$control/summarize-ui.py" "$work" "$result"
