#!/usr/bin/env bash
# Local synthetic fixture only: no deployment, DB, container, account or load target.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
board=$(cd "$here/../../board-prototype" && pwd)
root=$(cd "$here/../../.." && pwd)
tmp=$(mktemp -d)
child=
cleanup(){
  if [[ -n "$child" ]];then kill "$child" 2>/dev/null || true;wait "$child" 2>/dev/null || true;fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
mkdir "$tmp/editor"
for mod in signalr-transport transient-preview room-route scene-client reconcile hosted-no-legacy;do
  cp "$board/editor/$mod.mjs" "$tmp/editor/"
done
cp "$here/page.html" "$here/browser.mjs" "$board/scale06-ink-evidence.mjs" "$board/../lesson-board-ui.mjs" "$tmp/"
cp "$board/node_modules/fractional-indexing/src/index.js" "$tmp/fractional.mjs"
ln -s "$board/node_modules" "$tmp/node_modules"
args=()
if [[ -f "$root/NuGet.Config" ]]; then args+=("-p:RestoreConfigFile=$root/NuGet.Config");fi
dotnet build "$here/Peer/Rotation.csproj" "${args[@]}" --artifacts-path "$tmp/build" -m:1 -p:UseSharedCompilation=false
cd "$tmp"
dotnet "$tmp/build/bin/Rotation/debug/Platform.Api.IntegrationTests.dll" > peer.log 2>&1 & child=$!
for _ in $(seq 1 100);do [[ -s endpoint ]] && break;sleep .1;done
[[ -s endpoint ]]
node browser.mjs
