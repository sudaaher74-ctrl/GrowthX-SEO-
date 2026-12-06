#!/usr/bin/env bash
set -euo pipefail

ROOT="/home/reigel/reliability-staging-20261206"
cd "$ROOT"
source ./.env.stage

if docker container inspect reigel-reliability-stage-worker >/dev/null 2>&1; then
  echo "refusing to replace an existing staging worker" >&2
  exit 1
fi
for name in reigel-reliability-stage-db reigel-reliability-stage-redis reigel-reliability-stage-fixture reigel-reliability-stage-api; do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$name")"
  [[ "$status" == healthy ]] || { echo "prerequisite $name is not healthy ($status)" >&2; exit 1; }
done

DATABASE_URL="postgresql://reigel_stage:${STAGING_DB_PASSWORD}@db:5432/reigel_staging?schema=public"
DIRECT_URL="$DATABASE_URL"
REDIS_URL="redis://:${STAGING_REDIS_PASSWORD}@reigel-reliability-stage-redis:6379/0"
[[ "$DATABASE_URL" == postgresql://reigel_stage:*@db:5432/reigel_staging\?schema=public ]]
[[ "$REDIS_URL" == redis://:*@reigel-reliability-stage-redis:6379/0 ]]
! grep -Eqi 'api\.reigel\.in|growthx_crawler|production' <<<"$DATABASE_URL $REDIS_URL"
docker exec reigel-reliability-stage-api node /app/scripts/staging-preflight.cjs

echo "PASS: worker env guard — DB=db/reigel_staging, Redis=reigel-reliability-stage-redis/authenticated, production endpoints absent."

docker run -d --name reigel-reliability-stage-worker --label reigel.stage=imm09-16ae975 \
  --network reigel-reliability-stage-net --restart unless-stopped \
  --mount source=reigel-reliability-stage-snapshots,target=/app/storage/snapshots \
  --env NODE_ENV=production --env PORT=3000 \
  --env "DATABASE_URL=$DATABASE_URL" --env "DIRECT_URL=$DIRECT_URL" --env "REDIS_URL=$REDIS_URL" \
  --env "ENCRYPTION_KEY=$STAGING_ENCRYPTION_KEY" --env "JWT_SECRET=$STAGING_JWT_SECRET" \
  --env SCHEDULER_ENABLED=false --env WORKER_MODE=true --env DISABLE_WORKERS=false \
  --env STORAGE_PROVIDER=local --env LOCAL_STORAGE_PATH=/app/storage/snapshots \
  --env STORE_HTML_IN_DB=false --env CRAWL_SPLIT_RENDER_QUEUE=false \
  --env CRAWLER_JOB_CONCURRENCY=1 --env CRAWLER_WORKER_CONCURRENCY=1 \
  --env MAX_RENDER_CONCURRENCY=1 --env MAX_PLAYWRIGHT_CONCURRENCY=1 \
  --env PAGE_FETCH_LOCK_MS=10000 --env HTTP_TIMEOUT_MS=120000 \
  --env SSRF_ALLOWED_HOSTS=stage-fixture --env ALLOW_PRIVATE_CRAWL_TARGETS=false \
  --env ALLOW_UNVERIFIED_DOMAINS=true --env CORS_ALLOWED_ORIGINS=http://localhost \
  reigel-reliability-stage-crawler:local node dist/main-worker.js >/dev/null

echo "PASS: isolated staging worker started with no published ports."
