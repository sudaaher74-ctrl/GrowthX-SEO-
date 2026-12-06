#!/bin/sh
set -eu
# All listeners below are inside this unpublished staging container.
: "${STAGING_MOUNT_ID:?expected staging volume marker required}"
: "${STAGING_DB_TARGET:?isolated PostgreSQL target required}"
: "${STAGING_REDIS_TARGET:?isolated Redis target required}"
ssh -fNT -p 2222 -i /run/worker-key/id_ed25519 \
  -o BatchMode=yes -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile=/run/worker-key/known_hosts \
  -o ExitOnForwardFailure=yes -o ServerAliveInterval=5 -o ServerAliveCountMax=3 \
  -L "127.0.0.1:25432:${STAGING_DB_TARGET}:5432" \
  -L "127.0.0.1:26379:${STAGING_REDIS_TARGET}:6379" worker@snapshot-store
sshfs -p 2222 -o IdentityFile=/run/worker-key/id_ed25519 \
  -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/run/worker-key/known_hosts \
  -o allow_other,default_permissions,uid=1000,gid=1000,reconnect,ServerAliveInterval=5,ServerAliveCountMax=3 \
  worker@snapshot-store:/app/storage/snapshots /app/storage/snapshots
mountpoint -q /app/storage/snapshots
test "$(cat /app/storage/snapshots/.reigel-stage-volume)" = "$STAGING_MOUNT_ID"
# Node receives no elevated capabilities or SSH key access.
setpriv --reuid=1000 --regid=1000 --init-groups --bounding-set=-all node /app/scripts/staging-preflight.cjs
exec setpriv --reuid=1000 --regid=1000 --init-groups --bounding-set=-all node dist/main-worker.js
