# Reigel Deployment & Local-First Runbook (`IMMUNITY03` + Vercel)

Last verified: 2026-12-09

## 1. Environments & Source of Truth

- **GitHub `main`** (`sudaaher74-ctrl/GrowthX-SEO-`) is the single source of truth for production.
- **Working branch:** `codex/remove-crawl-status-banners` — develop and verify all fixes locally before merging/cherry-picking into `main`.
- **Frontend (`growthx-ai-seo`):** Hosted on **Vercel** (`https://www.reigel.in`), auto-deploys from `origin/main`.
- **`IMMUNITY03` (`100.127.45.54` — Primary):** Runs `api` (`https://api.reigel.in`), `postgres`, `redis`, and `worker-1` inside WSL2 `Ubuntu` (`/srv/reigel-fresh`).
- **`IMMUNITY09` (`100.119.212.11` — Crawl Worker Node):** Runs an additional `worker` container inside WSL2 `Ubuntu-24.04` (`/srv/reigel-worker`), connected to `IMMUNITY03`'s PostgreSQL (`5432`) and Redis (`6379`) over Tailscale (`100.127.45.54`, firewalled to `100.119.212.11`).

---

## 2. Local-First Development Workflow (Test Before Deploying)

Avoid pushing small incremental commits to `main` or rebuilding Docker repeatedly on the server. Fix and test everything locally first:

1. **Prerequisites running locally:** PostgreSQL (`localhost:5432`) and Redis (`localhost:6379`).
2. **Sync local DB schema if needed:**
   ```bash
   cd growthx-ai-crawler && npx prisma db push --skip-generate
   ```
3. **Run local backend + worker + frontend:**
   - Backend build & API (`http://localhost:3001`):
     ```bash
     cd growthx-ai-crawler && npm run build && node dist/src/main
     ```
   - Crawler worker (BullMQ):
     ```bash
     cd growthx-ai-crawler && npm run start:crawler:dev
     ```
   - Frontend (`http://localhost:3000`, with `NEXT_PUBLIC_API_URL="http://localhost:3001"` in `growthx-ai-seo/.env.local`):
     ```bash
     cd growthx-ai-seo && npm run dev
     ```
4. **Run automated checks before promoting to `main`:**
   ```bash
   cd growthx-ai-crawler && npm run build && npx jest src/modules/audit-report/ src/modules/audit-v2/
   cd ../growthx-ai-seo && npm run typecheck && npm run build
   ```

---

## 3. `IMMUNITY03` Server Details (SSH + WSL2)

- **Tailscale IP:** `100.127.45.54`
- **Windows SSH user:** `immun` (use `immun@100.127.45.54` with `~/.ssh/id_ed25519_immunity09_v2`).
  - **Do not** use `admin`, `ubuntu`, or `root` for SSH.
- **WSL2 Distro:** `Ubuntu` (`wsl -d Ubuntu -- bash -lc "..."`)
- **Paths inside WSL `Ubuntu`:**
  - Repo checkout: `/srv/reigel-fresh/source` (`main` branch)
  - Private env file (never commit): `/srv/reigel-fresh/source/.env`
  - Runtime & watchdog files: `/srv/reigel-fresh/runtime` (`compose.loopback.yml`, `start-watchdog`, logs)
- **Docker Compose Project:** `reigel-fresh`
  - Containers: `reigel-fresh-api-1`, `reigel-fresh-worker-1`, `reigel-fresh-postgres-1`, `reigel-fresh-redis-1`

---

## 4. Production Deploy Procedure (One Clean Batch)

1. **Push verified changes to `main`** (Vercel deploys the frontend automatically).
2. **Deploy `api` and `worker` on `IMMUNITY03`:**
   ```bash
   ssh -o BatchMode=yes -o ConnectTimeout=5 -i ~/.ssh/id_ed25519_immunity09_v2 immun@100.127.45.54 \
     'wsl -d Ubuntu -- bash -lc "set -e; cd /srv/reigel-fresh/source && git pull origin main && git log -1 --oneline && docker compose -p reigel-fresh -f /srv/reigel-fresh/source/docker-compose.yml -f /srv/reigel-fresh/runtime/compose.loopback.yml --env-file /srv/reigel-fresh/source/.env up -d --build api worker && docker image prune -f && docker ps --format \"table {{.Names}}\t{{.Status}}\""'
   ```
   - `docker-entrypoint.sh` automatically runs `prisma migrate deploy` on boot.
   - `docker image prune -f` removes dangling old build layers without touching volumes. **Never** run `docker system prune --volumes` (which could delete database/snapshot volumes).
3. **Verify production health:**
   ```bash
   curl -sS -i https://api.reigel.in/health
   ```
   Confirm `HTTP/2 200` and check that `reigel-fresh-api-1` and `reigel-fresh-worker-1` are `Up`.
