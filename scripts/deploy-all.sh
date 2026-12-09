#!/usr/bin/env bash
set -euo pipefail

echo "=== 1. Deploying primary stack on IMMUNITY03 ==="
ssh -o BatchMode=yes -o ConnectTimeout=8 immunity03 'wsl -d Ubuntu -- bash -lc "set -e; cd /srv/reigel-fresh/source && git pull origin main && git log -1 --oneline && docker compose -p reigel-fresh -f /srv/reigel-fresh/source/docker-compose.yml -f /srv/reigel-fresh/runtime/compose.loopback.yml --env-file /srv/reigel-fresh/source/.env up -d --build api worker && docker image prune -f"'

echo ""
echo "=== 2. Deploying worker node on IMMUNITY09 ==="
ssh -o BatchMode=yes -o ConnectTimeout=8 immunity09 'wsl -d Ubuntu-24.04 -u root -- bash -lc "set -e; if [ -d /srv/reigel-worker/source ]; then cd /srv/reigel-worker/source && git pull origin main && git log -1 --oneline && docker compose -p reigel-worker -f /srv/reigel-worker/source/docker-compose.yml -f /srv/reigel-worker/compose.worker-remote.yml --env-file /srv/reigel-worker/.env up -d --build worker && docker image prune -f; else echo \"IMMUNITY09 worker not initialized yet\"; fi"'

echo ""
echo "=== 3. Checking status & health ==="
"$(dirname "$0")/ops-status.sh"
