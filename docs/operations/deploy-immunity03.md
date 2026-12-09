# Reigel Server Architecture, Deployment & Operations Guide

Last verified: 2026-12-09

---

## 1. System Overview (How the Servers Work Together)

Reigel runs across four connected pieces, all managed from your **Mac**:

1. **Frontend (`growthx-ai-seo`) — Vercel (`https://www.reigel.in`)**
   - Next.js 16 web application.
   - Auto-deploys whenever commits are pushed to `origin/main` on GitHub (`sudaaher74-ctrl/GrowthX-SEO-`).
   - Talks to the backend API at `https://api.reigel.in`.

2. **Primary Backend Server — `IMMUNITY03` (`100.127.45.54` on Tailscale)**
   - Windows machine running Docker Compose inside **WSL2 (`Ubuntu`)** at `/srv/reigel-fresh`.
   - Compose project name: `reigel-fresh`
   - Runs 4 containers:
     - `reigel-fresh-api-1`: NestJS API serving `https://api.reigel.in` (bound to `127.0.0.1:3000`, exposed via Cloudflare).
     - `reigel-fresh-worker-1`: BullMQ Crawler & AI Report worker.
     - `reigel-fresh-postgres-1`: PostgreSQL 15 database (`growthx_crawler`, volume `postgres_data`).
     - `reigel-fresh-redis-1`: Redis 7 queue & pub/sub (`noeviction`, volume `redis_data`).
   - Private secrets live only in `/srv/reigel-fresh/source/.env` (never committed to Git).

3. **Secondary Crawl Worker Node — `IMMUNITY09` (`100.119.212.11` on Tailscale)**
   - Windows machine running Docker Compose (`docker-compose-v2`) inside **WSL2 (`Ubuntu-24.04`)** at `/srv/reigel-worker`.
   - Compose project name: `reigel-worker`
   - Runs 1 container:
     - `reigel-worker-worker-1`: BullMQ Crawler & Playwright worker (`Job [2], Page Fetch [4], Page Render [2]`).
   - Connects over Tailscale to `IMMUNITY03`'s PostgreSQL (`100.127.45.54:5432`) and Redis (`100.127.45.54:6379`).
   - Uses `/srv/reigel-worker/source/docker-compose.yml` + `/srv/reigel-worker/compose.worker-remote.yml` + `/srv/reigel-worker/.env`.

4. **Control Machine — Your Mac**
   - Single place for code edits, local testing (`localhost:3000` / `localhost:3001`), Git pushes, health monitoring, log inspection, and deployments to both `IMMUNITY03` and `IMMUNITY09`.

---

## 2. Network & Security Design

- **Public Internet:**
  - `https://www.reigel.in` -> Vercel
  - `https://api.reigel.in` -> Cloudflare -> `IMMUNITY03` (`reigel-fresh-api-1`)
- **Private Tailscale Mesh:**
  - Mac (`~/.ssh/config` aliases `immunity03` and `immunity09`) connects via SSH (`immun@100.127.45.54` and `immun@100.119.212.11`) using `~/.ssh/id_ed25519_immunity09_v2`.
  - **Do not** use `admin`, `ubuntu`, or `root` for SSH.
- **Database & Redis Isolation:**
  - On `IMMUNITY03`, Windows `netsh interface portproxy` forwards `100.127.45.54:5432 -> 127.0.0.1:5432` and `100.127.45.54:6379 -> 127.0.0.1:6379`.
  - Windows Firewall rule `Reigel-Tailscale-PG-Redis` allows inbound TCP `5432,6379` **only** from `100.119.212.11` (`IMMUNITY09`). Neither port is exposed to the public internet.

---

## 3. Local-First Development Workflow (Test Before Deploying)

Always fix and test on your Mac first on branch `codex/remove-crawl-status-banners` (never push untested small commits to `main`):

1. **Local Databases:** Ensure local PostgreSQL (`localhost:5432`) and Redis (`localhost:6379`) are running.
2. **Sync local Prisma schema (if schema changed):**
   ```bash
   cd growthx-ai-crawler && npx prisma db push --skip-generate
   ```
3. **Start local stack:**
   - Backend API (`http://localhost:3001`):
     ```bash
     cd growthx-ai-crawler && npm run build && node dist/main.js
     ```
   - Crawler worker:
     ```bash
     cd growthx-ai-crawler && npm run start:crawler:dev
     ```
   - Frontend (`http://localhost:3000`, with `NEXT_PUBLIC_API_URL="http://localhost:3001"` in `growthx-ai-seo/.env.local`):
     ```bash
     cd growthx-ai-seo && npm run dev
     ```
4. **Run automated verification before promoting to `main`:**
   ```bash
   cd growthx-ai-crawler && npm run build && npx jest src/modules/audit-report/ src/modules/audit-v2/
   cd ../growthx-ai-seo && npm run typecheck && npm run build
   ```

---

## 4. Mac Management Commands (Day-to-Day Operations)

### Check Health & Status of Everything
```bash
./scripts/ops-status.sh
```
Prints `https://api.reigel.in/health` HTTP status, deployed Git commits, running Docker containers, and disk usage on both `IMMUNITY03` and `IMMUNITY09`.

### Deploy One Clean Batch to Production (`IMMUNITY03` + `IMMUNITY09`)
After pushing verified changes to `origin/main` (which also triggers Vercel for the frontend):
```bash
./scripts/deploy-all.sh
```
This automatically:
1. Pulls `origin/main` on `IMMUNITY03`, rebuilds/restarts `api` and `worker` (which runs `prisma migrate deploy` on boot), and prunes dangling Docker images (`docker image prune -f`).
2. Pulls `origin/main` on `IMMUNITY09`, rebuilds/restarts `reigel-worker-worker-1`, and prunes dangling Docker images.
3. Runs `./scripts/ops-status.sh` to confirm health.

### Inspect Logs from Mac
```bash
ssh immunity03 'wsl -d Ubuntu -- docker logs --tail 50 reigel-fresh-api-1'
ssh immunity03 'wsl -d Ubuntu -- docker logs --tail 50 reigel-fresh-worker-1'
ssh immunity09 'wsl -d Ubuntu-24.04 -u root -- docker logs --tail 50 reigel-worker-worker-1'
```

### Safe Disk Cleanup Rule
- `docker image prune -f` and `docker builder prune -f` are safe.
- **Never** run `docker system prune --volumes` (that would delete Postgres, Redis, or crawl snapshot volumes).

---

## 5. Troubleshooting Quick Reference

- **`502 Bad Gateway` right after a deploy:** `reigel-fresh-api-1` takes ~15–20 seconds to run `prisma migrate deploy` and boot NestJS. Wait 20 seconds and re-check `https://api.reigel.in/health`.
- **Old report data still visible after a fix:** Existing saved audit reports keep their stored snapshot in PostgreSQL until you click **Write a new report** or run a fresh crawl/audit.
- **TypeScript `dist/main.js` missing in Docker:** Never import `.ts` files from outside `growthx-ai-crawler/src/` (keep TypeScript modules inside `src/` so `nest build` emits `dist/main.js` and `dist/main-worker.js`).
- **If `IMMUNITY03` reboots on Windows:** Verify WSL2 `Ubuntu` and `netsh interface portproxy show v4tov4` are active if `IMMUNITY09` cannot reach Postgres/Redis.
