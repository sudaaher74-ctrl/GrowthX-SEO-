#!/usr/bin/env bash
# systemd provides these non-secret release paths; secrets stay in the env file.
set -euo pipefail
: "${CRAWLER_RELEASE_RUNTIME:?Set the pinned runtime directory}"
: "${CRAWLER_CONTROL_SOURCE:?Set the committed operations source directory}"
: "${CLOUDFLARED_TUNNEL_NAME:?Retain the existing tunnel name}"
export DOCKER_HOST=unix:///var/run/docker.sock
export GROWTHX_PROJECT_DIR="$CRAWLER_CONTROL_SOURCE"
export COMPOSE_PROJECT_NAME=reigel-fresh
export COMPOSE_FILE="$CRAWLER_RELEASE_RUNTIME/compose.json"
export GROWTHX_COMPOSE_ENV_FILE=/srv/reigel-fresh/source/.env
export GROWTHX_WATCHDOG_LOG=/srv/reigel-fresh/runtime/watchdog.log
export GROWTHX_WATCHDOG_LOCK=/srv/reigel-fresh/runtime/watchdog.lock
export CLOUDFLARED_PATH=/usr/local/sbin/reigel-fresh-cloudflared
export CLOUDFLARED_CONFIG=/etc/cloudflared/config.yml
for attempt in $(seq 1 30); do
  if docker info >/dev/null 2>&1; then
    exec bash "$CRAWLER_CONTROL_SOURCE/scripts/crawler-watchdog.sh"
  fi
  sleep 2
done
exit 1
