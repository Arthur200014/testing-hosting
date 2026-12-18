#!/usr/bin/env bash
# One-shot verification of the private namespace envelope only; no application or media.
set -euo pipefail
umask 077
stage=PRECONDITIONS work= private= service= teacher= pupil=
finished=false; namespaces=(); hosts=()
# Preserve only the fixed receipt channel across Bash fatal function redirections.
exec {report_fd}>&1

owned_absent() {
  [[ -n "$service" ]] || return 0
  local remaining ns
  sudo -n ip netns list >"$work/netns-list" 2>>"$private" || return 1
  remaining=$(awk -v a="$teacher" -v b="$pupil" -v c="$service" '$1==a||$1==b||$1==c{print $1}' "$work/netns-list") || return 1
  [[ -z "$remaining" ]] || return 1
  for ns in "$service" "$teacher" "$pupil"; do
    [[ ! -e "/etc/netns/$ns" && ! -L "/etc/netns/$ns" ]] || return 1
  done
}

on_exit() {
  local code=$? rolled_back=true
  trap - EXIT
  if $finished; then exit "$code"; fi
  printf '{"status":"NETWORK_ADMISSION_FAIL","stage":"%s"}\n' "$stage" >&"$report_fd"
  if declare -F clean_owned >/dev/null; then
    clean_owned || rolled_back=false
    owned_absent || rolled_back=false
  fi
  if [[ -n "$work" ]]; then rm -rf -- "$work" >/dev/null 2>&1 || rolled_back=false; fi
  printf '{"status":"NETWORK_ADMISSION_CLEANUP","complete":%s}\n' "$rolled_back" >&"$report_fd"
  exit 1
}
trap on_exit EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

printf '{"status":"NETWORK_ADMISSION_START"}\n' >&"$report_fd"

[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/probe/sa08-turn-udp-20261218 ]]
repository=${GITHUB_REPOSITORY:-}
[[ ${repository,,} == arthur200014/testing-hosting && $(uname -m) == x86_64 && $(id -u) -ne 0 ]]
[[ ${GITHUB_RUN_ID:-} =~ ^[0-9]+$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[0-9]+$ && ${GITHUB_EVENT_NAME:-} == push ]]
[[ $# == 1 ]]
stage=MISSING_NFT; command -v nft >/dev/null
stage=MISSING_IP; command -v ip >/dev/null
stage=MISSING_JQ; command -v jq >/dev/null
stage=MISSING_SUDO; command -v sudo >/dev/null
stage=SCRATCH_SETUP
work=$(mktemp -d)
chmod 700 "$work"
private="$work/preflight.private.log"

stage=EXACT_SOURCE
(
  source_root=$(realpath -- "$1")
  control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
  [[ $(git -C "$source_root" rev-parse HEAD) == 8fe1bf6dbfc3fb79e9aff818386ab3cc70852c4b ]]
  [[ -z $(git -C "$source_root" status --porcelain) ]]
  (cd "$control"; sha256sum -c inputs.sha256)
) >"$private" 2>&1
stage=NONINTERACTIVE_PRIVILEGE
sudo -n true >>"$private" 2>&1

stage=PRIVATE_NETWORK_SETUP
control=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$control/network.sh"
private_setup >>"$private" 2>&1
[[ ${#namespaces[@]} == 3 && ${#hosts[@]} == 3 ]]

stage=OWNED_TEARDOWN
for ns in "$service" "$teacher" "$pupil"; do
  pids=$(sudo -n ip netns pids "$ns" 2>>"$private")
  [[ -z "$pids" ]]
done
clean_owned
owned_absent

stage=SCRATCH_CLEANUP
rm -rf -- "$work" >/dev/null 2>&1
work=
printf '{"status":"NETWORK_ADMISSION_PASS","namespaces":3,"isolatedClients":2,"cleanup":true}\n' >&"$report_fd"
finished=true
