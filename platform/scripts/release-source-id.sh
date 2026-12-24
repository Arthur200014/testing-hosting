#!/usr/bin/env bash
# Run from platform/ or its exact build-context copy. Hash paths and bytes,
# not timestamps or runtime environment. Keep selection aligned with Dockerfile.
set -euo pipefail
export LC_ALL=C
cd "$(dirname "${BASH_SOURCE[0]}")/.."
{
  printf '%s\0' Dockerfile .dockerignore Directory.Build.props scripts/runtime-entrypoint.sh scripts/release-source-id.sh teacher.html student.html
  printf '%s\0' frontend/package.json frontend/package-lock.json frontend/tsconfig.json frontend/vite.config.mjs frontend/react-cabinets-build.mjs contracts/teacher-read.generated.ts test-fixtures/sa08-call-store.sql test-fixtures/sa08-stage-board-schema.sql
  # These root test-only patterns also apply in .dockerignore.
  find . -maxdepth 1 -type f ! -name '*-browser.mjs' ! -name '*.test.mjs' \( -name '*.mjs' -o -name '*.css' \) -printf '%f\0'
  find src board-prototype frontend/src frontend/ocr-assets \( -type d \( -name bin -o -name obj -o -name node_modules -o -name dist -o -name .git -o -name TestResults \) -prune \) -o \( -type f ! -name '.env*' ! -name '*.xlsx' ! -name 'program-map*.json' -print0 \)
} | sort -zu | xargs -0 sha256sum | sha256sum | cut -d ' ' -f1
