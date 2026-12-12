#!/usr/bin/env bash
# Reversible, strictly loopback regression. Uses an already installed .NET 10 SDK,
# project NuGet packages, Playwright and its Chromium (or TAS_TEST_CHROMIUM_BINARY).
# No real accounts, production URL, DB, Docker or load test.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(git -C "$here" rev-parse --show-toplevel)"
mode=fixed
if [[ "${1:-}" = --compare-baseline ]]; then mode=old;shift; fi
if [[ "$#" -eq 0 ]]; then
  if [[ "$mode" = old ]]; then set -- slow; else set -- slow happy freeze silent deny retire dead fence late; fi
fi
tmp="$(mktemp -d)"
child=
cleanup(){ if [[ -n "$child" ]]; then kill "$child" 2>/dev/null || true;wait "$child" 2>/dev/null || true;fi; rm -rf -- "$tmp"; }
trap cleanup EXIT
mkdir -p "$tmp/$mode/editor"
for mod in signalr-transport transient-preview room-route;do
  file="platform/board-prototype/editor/$mod.mjs"
  if [[ "$mode" = old ]];then
    git -C "$root" show "9d3ae2b8edd018d78249b66ef719a5120f28eee8:$file" > "$tmp/$mode/editor/$mod.mjs"
  else cp "$root/$file" "$tmp/$mode/editor/$mod.mjs";fi
done
cp "$here/page.html" "$here/browser.mjs" "$tmp/"
ln -s "$root/platform/board-prototype/node_modules" "$tmp/node_modules"
project="$here/Peer/Probe.csproj"
dotnet build "$project" --artifacts-path "$tmp/build" -m:1 -p:UseSharedCompilation=false
dll="$tmp/build/bin/Probe/debug/Platform.Api.IntegrationTests.dll"
[[ -s "$dll" ]]
cd "$tmp"
dotnet "$dll" > peer.log 2>&1 & child=$!
for _ in $(seq 1 100);do [[ -s endpoint ]] && break;sleep .1;done
[[ -s endpoint ]]
node browser.mjs "$mode" "$@"
