#!/usr/bin/env bash
# Reversible, strictly loopback regression. Uses an already installed .NET 10 SDK,
# project NuGet packages, Playwright and its Chromium (or TAS_TEST_CHROMIUM_BINARY).
# No real accounts, production URL, DB, Docker or load test.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(git -C "$here" rev-parse --show-toplevel)"
mode=fixed
cursorBase=false
if [[ "${1:-}" = --compare-baseline ]]; then mode=old;shift; fi
if [[ "${1:-}" = --compare-admission-baseline ]]; then cursorBase=true;shift;fi
if [[ "$cursorBase" = true && "$#" -eq 0 ]];then set -- contention;fi
if [[ "$#" -eq 0 ]]; then
  if [[ "$mode" = old ]]; then set -- slow; else set -- slow happy freeze silent deny retire dead fence late contention queued-denial; fi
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
if [[ "$cursorBase" = true ]];then
  # The old arm compiles the actual reference API, never a switch in the product.
  baseline=cf9e4efd5e5b32a1b5ea59cdbc7324093f5bab9a
  mkdir -p "$tmp/reference/platform/tests/preview-receiver-browser"
  mkdir -p "$tmp/reference/platform/src/Platform.Api"
  git -C "$root" show "$baseline:platform/Directory.Build.props" > "$tmp/reference/platform/Directory.Build.props"
  git -C "$root" archive "$baseline:platform/src/Platform.Api" | tar -xf - -C "$tmp/reference/platform/src/Platform.Api"
  cp -R "$here/Peer" "$tmp/reference/platform/tests/preview-receiver-browser/"
  project="$tmp/reference/platform/tests/preview-receiver-browser/Peer/Probe.csproj"
fi
restoreArgs=()
if [[ -f "$root/NuGet.Config" ]]; then restoreArgs+=("-p:RestoreConfigFile=$root/NuGet.Config");fi
dotnet build "$project" "${restoreArgs[@]}" -p:ProbeBaselineAdmission="$cursorBase" --artifacts-path "$tmp/build" -m:1 -p:UseSharedCompilation=false
dll="$tmp/build/bin/Probe/debug/Platform.Api.IntegrationTests.dll"
[[ -s "$dll" ]]
cd "$tmp"
dotnet "$dll" > peer.log 2>&1 & child=$!
for _ in $(seq 1 100);do [[ -s endpoint ]] && break;sleep .1;done
[[ -s endpoint ]]
TAS_PROBE_BASELINE_ADMISSION="$cursorBase" node browser.mjs "$mode" "$@"
