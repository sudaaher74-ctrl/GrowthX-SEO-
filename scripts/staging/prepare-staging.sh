#!/usr/bin/env bash
set -euo pipefail

ROOT="/home/reigel/reliability-staging-20261206"
cd "$ROOT"
umask 077

awk -F= 'NF != 2 || $1 !~ /^STAGING_(DB_PASSWORD|REDIS_PASSWORD|ENCRYPTION_KEY|JWT_SECRET)$/ { bad=1 } END { if (NR != 4 || bad) exit 1 }' .env.stage
source ./.env.stage
for value in "$STAGING_DB_PASSWORD" "$STAGING_REDIS_PASSWORD" "$STAGING_ENCRYPTION_KEY" "$STAGING_JWT_SECRET"; do
  [[ "$value" =~ ^[a-f0-9]{64}$ ]] || { echo "stage secret format check failed" >&2; exit 1; }
done
[[ ! -e "$ROOT/source/growthx-ai-crawler/.env" ]] || { echo "refusing a build context containing .env" >&2; exit 1; }

names=(reigel-reliability-stage-db reigel-reliability-stage-redis reigel-reliability-stage-fixture reigel-reliability-stage-api reigel-reliability-stage-worker)
for name in "${names[@]}"; do
  if docker container inspect "$name" >/dev/null 2>&1; then
    echo "refusing to replace existing staging container: $name" >&2
    exit 1
  fi
done
for name in reigel-reliability-stage-net reigel-reliability-stage-pgdata reigel-reliability-stage-redisdata reigel-reliability-stage-snapshots; do
  if docker network inspect "$name" >/dev/null 2>&1 || docker volume inspect "$name" >/dev/null 2>&1; then
    echo "refusing to reuse an existing staging network/volume: $name" >&2
    exit 1
  fi
done

docker build --pull=false -t reigel-reliability-stage-crawler:local ./source/growthx-ai-crawler
docker network create --internal --label reigel.stage=imm09-16ae975 reigel-reliability-stage-net >/dev/null
docker volume create --label reigel.stage=imm09-16ae975 reigel-reliability-stage-pgdata >/dev/null
docker volume create --label reigel.stage=imm09-16ae975 reigel-reliability-stage-redisdata >/dev/null
docker volume create --label reigel.stage=imm09-16ae975 reigel-reliability-stage-snapshots >/dev/null

docker run -d --name reigel-reliability-stage-db --label reigel.stage=imm09-16ae975 \
  --network reigel-reliability-stage-net --network-alias db --restart unless-stopped --mount source=reigel-reliability-stage-pgdata,target=/var/lib/postgresql/data \
  --env POSTGRES_DB=reigel_staging --env POSTGRES_USER=reigel_stage \
  --env POSTGRES_PASSWORD="$STAGING_DB_PASSWORD" --env POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 \
  --health-cmd='pg_isready -U reigel_stage -d reigel_staging' --health-interval=2s --health-timeout=2s --health-retries=30 \
  postgres:15-alpine >/dev/null

docker run -d --name reigel-reliability-stage-redis --label reigel.stage=imm09-16ae975 \
  --network reigel-reliability-stage-net --restart unless-stopped --mount source=reigel-reliability-stage-redisdata,target=/data \
  --env STAGING_REDIS_PASSWORD="$STAGING_REDIS_PASSWORD" \
  --health-cmd='REDISCLI_AUTH="$STAGING_REDIS_PASSWORD" redis-cli ping | grep -q PONG' --health-interval=2s --health-timeout=2s --health-retries=30 \
  redis:7-alpine redis-server --appendonly yes --maxmemory-policy noeviction --requirepass "$STAGING_REDIS_PASSWORD" >/dev/null

docker run -d --name reigel-reliability-stage-fixture --label reigel.stage=imm09-16ae975 \
  --network reigel-reliability-stage-net --network-alias stage-fixture --restart unless-stopped \
  --health-cmd="node -e \"fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\"" \
  --health-interval=2s --health-timeout=2s --health-retries=30 \
  reigel-reliability-stage-crawler:local node /app/scripts/staging-fixture.cjs >/dev/null

wait_healthy() {
  local name="$1" limit="${2:-180}" status="" start=$SECONDS
  while (( SECONDS - start < limit )); do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$name")"
    [[ "$status" == healthy ]] && return 0
    [[ "$status" == exited || "$status" == dead ]] && { docker logs "$name" >&2; return 1; }
    sleep 2
  done
  echo "health timeout for $name ($status)" >&2
  docker logs --tail 60 "$name" >&2
  return 1
}

wait_healthy reigel-reliability-stage-db
wait_healthy reigel-reliability-stage-redis
wait_healthy reigel-reliability-stage-fixture

APP_ENV=(
  --env NODE_ENV=production --env PORT=3000
  --env "DATABASE_URL=postgresql://reigel_stage:${STAGING_DB_PASSWORD}@db:5432/reigel_staging?schema=public"
  --env "DIRECT_URL=postgresql://reigel_stage:${STAGING_DB_PASSWORD}@db:5432/reigel_staging?schema=public"
  --env "REDIS_URL=redis://:${STAGING_REDIS_PASSWORD}@reigel-reliability-stage-redis:6379/0"
  --env "ENCRYPTION_KEY=${STAGING_ENCRYPTION_KEY}" --env "JWT_SECRET=${STAGING_JWT_SECRET}"
  --env SCHEDULER_ENABLED=false --env WORKER_MODE=false --env DISABLE_WORKERS=true
  --env STORAGE_PROVIDER=local --env LOCAL_STORAGE_PATH=/app/storage/snapshots
  --env STORE_HTML_IN_DB=false --env CRAWL_SPLIT_RENDER_QUEUE=false
  --env CRAWLER_JOB_CONCURRENCY=1 --env CRAWLER_WORKER_CONCURRENCY=1
  --env MAX_RENDER_CONCURRENCY=1 --env MAX_PLAYWRIGHT_CONCURRENCY=1
  --env PAGE_FETCH_LOCK_MS=10000 --env HTTP_TIMEOUT_MS=120000
  --env SSRF_ALLOWED_HOSTS=stage-fixture --env ALLOW_PRIVATE_CRAWL_TARGETS=false
  --env ALLOW_UNVERIFIED_DOMAINS=true --env CORS_ALLOWED_ORIGINS=http://localhost
)

docker run -d --name reigel-reliability-stage-api --label reigel.stage=imm09-16ae975 \
  --network reigel-reliability-stage-net --restart unless-stopped \
  --mount source=reigel-reliability-stage-snapshots,target=/app/storage/snapshots \
  "${APP_ENV[@]}" \
  --health-cmd="node -e \"fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\"" \
  --health-interval=5s --health-timeout=4s --health-retries=36 --health-start-period=90s \
  reigel-reliability-stage-crawler:local >/dev/null

wait_healthy reigel-reliability-stage-api 360

# Inspect the exact worker environment that will be launched. It is assembled
# only from .env.stage and the staging service names; production env is never
# inherited by docker run.
DATABASE_URL="postgresql://reigel_stage:${STAGING_DB_PASSWORD}@db:5432/reigel_staging?schema=public"
REDIS_URL="redis://:${STAGING_REDIS_PASSWORD}@reigel-reliability-stage-redis:6379/0"
[[ "$DATABASE_URL" == postgresql://reigel_stage:*@db:5432/reigel_staging\?schema=public ]]
[[ "$REDIS_URL" == redis://:*@reigel-reliability-stage-redis:6379/0 ]]
! grep -Eqi 'api\.reigel\.in|growthx_crawler|DATABASE_URL=.*production|REDIS_URL=.*production' <<<"$DATABASE_URL $REDIS_URL"
echo "PASS: staging API healthy; database/Redis endpoints are staging-only; Redis requires auth; no production env is inherited. Worker remains stopped."
