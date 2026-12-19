#!/usr/bin/env bash
# Run a command against a fresh loopback-only S3 fixture and clean up exactly this fixture.
set -euo pipefail
test "$#" -gt 0
umask 077
fixture="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/tas-s3.XXXXXX")"
pid=
cleanup() {
  trap - EXIT
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf -- "$fixture"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$fixture/data" "$fixture/s"

# Official SeaweedFS 4.58 linux/amd64 release; verified against the release asset digest.
if [[ -n "${SA09_S3_FIXTURE_ARCHIVE:-}" ]]; then
  cp -- "$SA09_S3_FIXTURE_ARCHIVE" "$fixture/weed.tar.gz"
else
  curl --proto '=https' -fLsS --retry 2 --max-time 120 \
    https://github.com/seaweedfs/seaweedfs/releases/download/4.58/linux_amd64.tar.gz \
    -o "$fixture/weed.tar.gz"
fi
(
  cd "$fixture"
  printf '%s  weed.tar.gz\n' 3cb3b788cd8fee3405599af32ac06a47f19d9087b4beed57239befe765f2b7d7 | sha256sum --check
  tar -xzf weed.tar.gz weed
  rm weed.tar.gz
)

export SA09_S3_FIXTURE_BUCKET="tas-sa09-$(openssl rand -hex 8)"
export SA09_S3_FIXTURE_ACCESS_KEY="tas-sa09-$(openssl rand -hex 10)"
export SA09_S3_FIXTURE_SECRET_KEY="$(openssl rand -hex 24)"
export SA09_S3_FIXTURE_URL=http://127.0.0.1:18333
(
  cd "$fixture"
  export AWS_ACCESS_KEY_ID="$SA09_S3_FIXTURE_ACCESS_KEY" AWS_SECRET_ACCESS_KEY="$SA09_S3_FIXTURE_SECRET_KEY"
  exec ./weed -logtostderr=true mini -dir=./data -grpc.localSocketDir=./s \
    -ip=127.0.0.1 -ip.bind=127.0.0.1 -bucket="$SA09_S3_FIXTURE_BUCKET" \
    -master.port=19333 -filer.port=18888 -volume.port=19340 -s3.port=18333 \
    -s3.port.iceberg=0 -s3.port.lance=0 -webdav=false -admin.ui=false \
    -master.volumeSizeLimitMB=64 -volume.max=4
) > "$fixture/server.log" 2>&1 &
pid=$!

ready=0
for unused in $(seq 1 80); do
  kill -0 "$pid" 2>/dev/null || break
  status="$(curl -sS -o /dev/null --max-time 1 -w '%{http_code}' \
    "$SA09_S3_FIXTURE_URL/$SA09_S3_FIXTURE_BUCKET" 2>/dev/null || true)"
  if [[ "$status" == 403 ]]; then ready=1; break; fi
  sleep 0.3
done
if [[ "$ready" != 1 ]]; then
  # The logs and disposable identities are not exported.
  if grep -qi 'permission denied\|operation not permitted' "$fixture/server.log"; then
    echo 'SA09_S3_FIXTURE_PERMISSIONS_UNAVAILABLE'
  else
    echo 'SA09_S3_FIXTURE_NOT_READY'
  fi
  exit 1
fi

"$@"
