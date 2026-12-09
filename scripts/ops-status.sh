#!/usr/bin/env bash
set -euo pipefail

echo "=== Production API Health (https://api.reigel.in/health) ==="
curl -sS -m 8 -w "\nHTTP %{http_code}\n" https://api.reigel.in/health || echo "API health check failed"

echo ""
echo "=== IMMUNITY03 (100.127.45.54 — Primary API + DB + Redis + Worker) ==="
ssh -o BatchMode=yes -o ConnectTimeout=5 immunity03 'wsl -d Ubuntu -- bash -lc "cd /srv/reigel-fresh/source && echo \"Commit: \$(git log -1 --oneline)\" && docker ps --format \"table {{.Names}}\t{{.Status}}\" && df -h / | tail -n 1"' || echo "IMMUNITY03 unreachable"

echo ""
echo "=== IMMUNITY09 (100.119.212.11 — Crawl Worker Node) ==="
ssh -o BatchMode=yes -o ConnectTimeout=5 immunity09 'wsl -d Ubuntu-24.04 -u root -- bash -lc "if [ -d /srv/reigel-worker/source ]; then cd /srv/reigel-worker/source && echo \"Commit: \$(git log -1 --oneline)\"; fi && docker ps --format \"table {{.Names}}\t{{.Status}}\" && df -h / | tail -n 1"' || echo "IMMUNITY09 unreachable"
