#!/usr/bin/env bash
# Materialize the selected upstream skill without installing hooks or running its code.
set -euo pipefail

case "${1:-}" in
  impeccable)
    source_url=https://github.com/pbakaus/impeccable.git
    revision=e07e9f2b3eab54707a90a5d9c6af9feabfbf44ad
    skill_path=.agents/skills/impeccable
    ;;
  design-taste-frontend)
    source_url=https://github.com/Leonxlnx/taste-skill.git
    revision=952435f63acece7d2fcb4b4d3c1786c1c43603e0
    skill_path=skills/taste-skill
    ;;
  *)
    printf 'Usage: %s impeccable|design-taste-frontend\n' "$0" >&2
    exit 2
    ;;
esac

scratch_dir="$(mktemp -d "${TMPDIR:-/tmp}/tas-design-skill.XXXXXXXX")"
trap 'rm -rf -- "$scratch_dir"' EXIT
destination="$scratch_dir/skill"
mkdir -- "$destination"
git init --quiet --template= "$scratch_dir/source"
git -C "$scratch_dir/source" fetch --quiet --no-tags --depth=1 "$source_url" "$revision"
test "$(git -C "$scratch_dir/source" rev-parse FETCH_HEAD)" = "$revision"
git -C "$scratch_dir/source" archive "$revision:$skill_path" | tar -xf - -C "$destination"
git -C "$scratch_dir/source" show "$revision:LICENSE" > "$destination/LICENSE"
if [[ "$1" == impeccable ]]; then
  git -C "$scratch_dir/source" show "$revision:NOTICE.md" > "$destination/NOTICE.md"
fi
test -s "$destination/SKILL.md"
rm -rf -- "$scratch_dir/source"
trap - EXIT
printf '%s\n' "$destination"
