#!/bin/bash
# Run as root in IMMUNITY09 WSL, held open by its Windows startup task.
set -euo pipefail
root=${1:-/etc/reigel-worker}
source "$root/host.conf"
exec 9>"$root/supervisor.lock"
flock -n 9 || exit 0
mkdir -p "$SNAPSHOT_HOST_PATH"
cleanup() {
  docker stop -t 30 reigel-extra-worker >/dev/null 2>&1 || true
  mountpoint -q "$SNAPSHOT_HOST_PATH" && fusermount3 -uz "$SNAPSHOT_HOST_PATH" || true
  test -z "${tunnel_pid:-}" || kill "$tunnel_pid" 2>/dev/null || true
}
trap 'cleanup; exit 0' TERM INT
trap cleanup EXIT
while true; do
  cleanup
  systemctl start docker
  ssh -NT -p 2222 -i "$root/id_ed25519" \
    -o BatchMode=yes -o StrictHostKeyChecking=yes \
    -o UserKnownHostsFile="$root/known_hosts" -o ExitOnForwardFailure=yes \
    -o ServerAliveInterval=5 -o ServerAliveCountMax=3 \
    -L 127.0.0.1:15432:127.0.0.1:5432 \
    -L 127.0.0.1:16379:127.0.0.1:6379 "worker@$PRIMARY_ADDRESS" &
  tunnel_pid=$!
  sleep 2
  if ! kill -0 "$tunnel_pid" 2>/dev/null; then sleep 10; continue; fi
  if ! sshfs -p 2222 -o IdentityFile="$root/id_ed25519" \
      -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$root/known_hosts" \
      -o allow_other,default_permissions,uid=1000,gid=1000,reconnect,ServerAliveInterval=5,ServerAliveCountMax=3 \
      "worker@$PRIMARY_ADDRESS:/app/storage/snapshots" "$SNAPSHOT_HOST_PATH"; then
    sleep 10; continue
  fi
  # --mount fails when the source does not exist. StorageService also checks
  # the remote sentinel at startup and on each operation, preventing local fallback.
  args=(--network host --env-file "$root/worker.env"
    --mount "type=bind,source=$SNAPSHOT_HOST_PATH,target=/app/storage/snapshots"
    --memory 3g --cpus 2 --pids-limit 256 --cap-drop ALL
    --security-opt no-new-privileges --user 1000:1000 --entrypoint node)
  if ! timeout 45 docker run --rm "${args[@]}" "$WORKER_IMAGE" scripts/worker-readiness.cjs; then
    sleep 10; continue
  fi
  docker rm -f reigel-extra-worker >/dev/null 2>&1 || true
  docker run -d --name reigel-extra-worker "${args[@]}" "$WORKER_IMAGE" dist/main-worker.js
  while kill -0 "$tunnel_pid" 2>/dev/null; do
    sleep 15
    if ! mountpoint -q "$SNAPSHOT_HOST_PATH" || \
       ! timeout 10 grep -qxF "$SNAPSHOT_MOUNT_ID" "$SNAPSHOT_HOST_PATH/.reigel-volume-id" || \
       ! test "$(docker inspect -f '{{.State.Running}}' reigel-extra-worker)" = true; then break; fi
  done
  sleep 5
done
