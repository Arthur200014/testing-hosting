#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ ${GITHUB_REF:-} == refs/heads/probe/sa08-loopback-20261217 ]]
node_dir=$(dirname "$(command -v node)")
cd "$(dirname "$0")"
work=$(mktemp -d)
job_user=$(id -un)
namespace="sa08-media-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
test "$(uname -m)" = x86_64
added=
cleanup() {
  if [ "${added}" = yes ]; then sudo -n ip netns del "$namespace"; fi
  rm -rf "$work"
}
trap cleanup EXIT
sudo -n ip netns add "$namespace"
added=yes
sudo -n ip -n "$namespace" link set lo up
parent_namespace=$(readlink /proc/self/ns/net)
in_sys_net() {
  sudo -n ip netns exec "$namespace" runuser -u "$job_user" -- \
    env -i HOME="$work" PATH="$node_dir:/usr/local/bin:/usr/bin:/bin" "$@"
}
test "$(in_sys_net readlink /proc/self/ns/net)" != "$parent_namespace"
test "$(in_sys_net ip -j link show | jq -r '.[].ifname')" = lo
test -z "$(in_sys_net ip -4 route show)"
test -z "$(in_sys_net ip -6 route show default)"
in_sys_net ip -o link show lo
in_sys_net ip -o -4 addr show lo | grep -F '127.0.0.1/8'
echo 'Eligible loopback-only hosted runner confirmed.'
cp probe.cjs "$work/"
cd "$work"
curl -fsSL --proto '=https' --retry 1 --max-time 40 https://github.com/livekit/livekit/releases/download/v1.14.0/livekit_1.14.0_linux_amd64.tar.gz -o server.tgz
echo '9e1e8fccab70d0b5c0c9a507e94d0935fa8aead7aeef9bb4140a1127a1af793b  server.tgz' | sha256sum -c
tar xzf server.tgz livekit-server
curl -fsSL --proto '=https' --retry 1 --max-time 40 https://registry.npmjs.org/livekit-client/-/livekit-client-2.18.6.tgz -o client.tgz
test "$(openssl dgst -sha512 -binary client.tgz | openssl base64 -A)" = 'JTOSWkRrFC9KayPvasbnXpAmt+J/ILk5c8f3xUmjqazZk7j9QTyj0qhDHIgdyy/5KFqjqaRmtPu/InMB+WlkPA=='
tar xzf client.tgz package/dist/livekit-client.umd.js
npm install --ignore-scripts --no-audit --fund=false --save-exact playwright@1.56.1
export PLAYWRIGHT_BROWSERS_PATH="$work/browsers"
./node_modules/.bin/playwright install chromium
chromium=$(node -p "require('playwright').chromium.executablePath()")
test -x "$chromium"
./livekit-server --version
rc=0
in_sys_net env NODE_ENV=test LOCAL_CHROMIUM="$chromium" LIVEKIT_RTC_MODE=udp SA08_HOSTED_LOOPBACK=1 timeout 160s node probe.cjs > probe-private.log 2>&1 || rc=$?
python3 - "$rc" <<'EVIDENCE'
import json,sys
from pathlib import Path
f=Path('evidence.json')
d=json.loads(f.read_text()) if f.is_file() else {}
if int(sys.argv[1]) or d.get('status')!='PASS':
    e=d.get('error','')
    stage='BLOCKED_BEFORE_SIGNALING' if any(k in e for k in ('netlinkrib','signaling HTTP listener','LiveKit exited early')) else 'MEDIA_NOT_CONFIRMED'
    print(json.dumps({'status':stage,'exit':int(sys.argv[1]),'step':d.get('stage'),'errorCode':d.get('errorCode'),'chromium':d.get('chromium'),'lastObserved':d.get('lastObserved'),'connection':d.get('connectionEvidence')},ensure_ascii=False))
    raise SystemExit(1)
assert d.get('initial') and d.get('toggle',{}).get('framesResumed') is True and d.get('rejoin')
assert d.get('cleanExit')==['disconnected','disconnected'] and d.get('serverShutdown',{}).get('forced') is False
keys=('provider','sdk','chromium','scope','initial','toggle','rejoin','cleanExit','serverShutdown','status')
print(json.dumps({k:d[k] for k in keys},ensure_ascii=False))
EVIDENCE
