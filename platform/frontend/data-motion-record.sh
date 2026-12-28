#!/bin/sh
# Record the exact manifest-pinned cabinet using the real read-only browser fixture.
# Usage: sh data-motion-record.sh /absolute/path/react-cabinets-dist /absolute/path/evidence
set -eu
[ "$#" -eq 2 ] || { echo 'Usage: data-motion-record.sh react-cabinets-dist evidence-dir' >&2; exit 64; }
dist=$(cd "$1" && pwd -P)
[ "$(basename "$dist")" = react-cabinets-dist ] && [ -f "$dist/react-cabinets.manifest.json" ] || { echo 'Exact manifest directory required' >&2; exit 64; }
mkdir -p "$2"
out=$(cd "$2" && pwd -P)
cd "$(dirname "$dist")"
TAS_DATA_VIDEO_DIR="$out" TAS_DATA_LOCAL_LABEL=1 node data-motion-real-browser.mjs
