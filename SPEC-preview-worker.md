# SPEC: Asset Preview Generation — Production-Ready Worker

**Date:** 2026-07-01  
**Status:** Shipped — implemented (`backend/scripts/previewWorker.js`,
`previewCleanup.js`, wired to `npm run preview:worker`/`preview:cleanup`);
see `docs/03_CURRENT_STATE.md` and `docs/07_KNOWN_ISSUES.md` for current
operational notes  
**Scope:** Infrastructure hardening only — no render quality changes, no new admin UI  

---

## 1. Objective

Make the existing asset preview generation pipeline reliably deployable in both local
development and production environments.

The rendering logic (Playwright + Three.js headless) is already complete and correct.
The gaps are entirely in infrastructure: a fragile dependency path, no recovery from
worker crashes, no graceful shutdown, and no deployment manifests.

**Target users:** Admin operators using `/admin/assets`. They interact with this
indirectly — preview thumbnails appear automatically in the asset table after a MODEL
or HDR asset reaches READY status.

**Success state:** An admin uploads a GLB or HDR file, it reaches READY, and within
~60 seconds a thumbnail appears in the asset table — with zero manual intervention,
both on local and on a production server.

---

## 2. Current State

### What exists and works

| Component | File | Status |
|---|---|---|
| Preview job queue (enqueue, claim, READY/FAILED) | `backend/src/lib/assetPreviewService.js` | ✅ Complete |
| Headless renderer (Playwright + Three.js) | `backend/src/lib/previewRenderer.js` | ✅ Complete |
| Worker polling loop | `backend/scripts/previewWorker.js` | ✅ Works locally |
| CLI backfill script | `backend/scripts/previewBackfill.js` | ✅ Complete |
| Orphan cleanup script | `backend/scripts/previewCleanup.js` | ✅ Complete |
| Admin UI (queue, regenerate, attach manual image) | `frontend/src/admin/AssetPages.jsx` | ✅ Complete |
| `npm run preview:worker` script | `backend/package.json` | ✅ Present |

### What is broken / missing

| Gap | Severity | Impact |
|---|---|---|
| Playwright imported from `../../../frontend/node_modules` | 🔴 Critical | Breaks when backend and frontend are deployed separately |
| No stale `PROCESSING` job recovery | 🔴 Critical | Worker crash → job stuck forever → thumbnail never appears |
| No `SIGTERM` handler | 🟠 High | Render/Docker restart during a render → job stuck `PROCESSING` |
| No deployment manifests (Render, Docker) | 🟠 High | Cannot deploy without manual configuration guesswork |
| Worker env vars undocumented in `.env.example` | 🟡 Medium | Operators don't know what to configure |

---

## 3. Requirements

### R1 — Playwright dependency (blocking)

- `playwright` and `playwright-core` are listed in `backend/package.json` under
  `dependencies` (not `devDependencies` — the worker runs in production).
- `backend/src/lib/previewRenderer.js` imports `{ chromium }` from `playwright`
  directly — no dynamic path construction, no reference to `frontend/node_modules`.
- `backend` can be installed and run on a machine with no `frontend` directory present.

### R2 — Stale job recovery (blocking)

- On every worker poll cycle, jobs that have been in `PROCESSING` status for longer
  than `2 × PREVIEW_RENDER_TIMEOUT_MS` are atomically reset to `PENDING`.
- Reset jobs receive `lastError: { code: "STALE_RESET", message: "..." }` so the
  cause is visible in the DB without querying logs.
- A reset is logged to stdout with a `[watchdog]` prefix.
- The threshold is configurable via `PREVIEW_STALE_THRESHOLD_MS` env var (default:
  `2 × PREVIEW_RENDER_TIMEOUT_MS`).

### R3 — Graceful SIGTERM shutdown (blocking)

- The worker handles `SIGTERM` (sent by Docker/Render on restart) without killing
  an in-flight render mid-job.
- On `SIGTERM`: set a flag that stops the poll loop after the current job finishes.
- If the worker is idle, it exits within one poll interval.
- Exit code `0` on clean shutdown.
- `process.exit()` is NOT called inside the signal handler — let the current job
  complete naturally.

### R4 — Local development works end-to-end

- After `npm install` + `npx playwright install chromium`, running
  `PREVIEW_WORKER_ONCE=1 npm run preview:worker` processes one queued job and exits
  cleanly.
- Local `.env.example` covers all worker variables with inline explanations.

### R5 — Production deployment manifests

Two deployment targets must both have working, committed configurations.

**Render.com** (`render.yaml` at project root):
- Background Worker service for the preview worker (type `worker`, not `web`)
- Build command includes `npx playwright install --with-deps chromium`
- Plan set to `standard` with a comment: `# Minimum standard (2 GB). Starter (512 MB) will OOM.`
- All required env vars listed; secrets marked `sync: false`

**Docker** (`backend/Dockerfile.preview-worker` + `docker-compose.preview.yml` at project root):
- `Dockerfile.preview-worker` installs Linux Chromium system dependencies via apt,
  runs `npx playwright install chromium` during build
- `docker-compose.preview.yml` defines only the `preview-worker` service (the API
  server has its own existing compose config)

### R6 — Environment variable documentation

`backend/.env.example` includes a `# Preview Worker` section with all four variables:
`PREVIEW_WORKER_POLL_MS`, `PREVIEW_RENDER_TIMEOUT_MS`, `PREVIEW_STALE_THRESHOLD_MS`,
`PREVIEW_STORAGE_ORIGIN`, and the `PREVIEW_WORKER_ONCE` debug flag.

### R7 — Retry policy (explicit non-requirement)

Jobs that end in `FAILED` status are **not** retried automatically. An admin must
explicitly click "Regenerate preview" in the admin UI. Repeated failures indicate a
bad asset file, not a transient error.

---

## 4. Technical Design

### 4.1 Playwright dependency (after fix)

```
backend/package.json
  └─ playwright (^1.52.0)            ← moved from frontend/package.json
     └─ chromium binary              ← downloaded via npx playwright install

backend/src/lib/previewRenderer.js
  └─ import { chromium } from "playwright"    ← replaces dynamic path import
```

### 4.2 Stale job recovery algorithm

```
On each poll iteration, BEFORE claimNextPreviewJob():

  cutoff = now() - PREVIEW_STALE_THRESHOLD_MS

  prisma.assetPreviewJob.updateMany({
    where:  { status: "PROCESSING", startedAt: { lt: cutoff } },
    data:   { status: "PENDING", startedAt: null,
               lastError: { code: "STALE_RESET", message: "..." } },
  })
```

Uses `updateMany` — safe to run on multiple worker instances simultaneously if ever
scaled horizontally (both will race to reset, second wins a 0-row update).

### 4.3 Graceful shutdown state machine

```
shuttingDown = false

SIGTERM / SIGINT → shuttingDown = true

main loop:
  do {
    resetStaleJobs()
    handled = processOneJob()     ← up to JOB_TIMEOUT_MS
    if (!handled) sleep(POLL_INTERVAL_MS)
  } while (!shuttingDown && !RUN_ONCE)

  await prisma.$disconnect()
  process.exit(0)
```

### 4.4 Render.yaml structure (preview worker section)

```yaml
- type: worker
  name: showroom-preview-worker
  runtime: node
  plan: standard          # Minimum standard (2 GB). Starter (512 MB) will OOM.
  rootDir: backend
  buildCommand: npm ci && npx playwright install --with-deps chromium
  startCommand: node scripts/previewWorker.js
  envVars:
    - key: DATABASE_URL
      fromDatabase:
        name: showroom-db
        property: connectionString
    - key: STORAGE_PROVIDER
      value: r2
    - key: CLOUDFLARE_ACCOUNT_ID
      sync: false
    - key: R2_BUCKET_NAME
      sync: false
    - key: R2_ACCESS_KEY_ID
      sync: false
    - key: R2_SECRET_ACCESS_KEY
      sync: false
    - key: PUBLIC_STORAGE_BASE_URL
      sync: false
    - key: PREVIEW_RENDER_TIMEOUT_MS
      value: "45000"
    - key: PREVIEW_WORKER_POLL_MS
      value: "5000"
    - key: NODE_ENV
      value: production
```

### 4.5 Dockerfile.preview-worker structure

```dockerfile
FROM node:22-bookworm-slim

# Chromium system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
    libdbus-1-3 libexpat1 libxcb1 libxkbcommon0 libx11-6 \
    libxcomposite1 libxdamage1 libxext6 libxfixes3 libxrandr2 \
    libgbm1 libasound2 libpango-1.0-0 libcairo2 libatspi2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
RUN npx playwright install chromium
COPY . .

CMD ["node", "scripts/previewWorker.js"]
```

---

## 5. Implementation Plan

Seven independent tasks, ordered by dependency. Each task is mergeable on its own.

---

### Task 1 — Move Playwright to backend/package.json

**Why first:** All other tasks depend on Playwright being a direct backend dependency.

**Files modified:**
- `backend/package.json` — add `"playwright": "^1.52.0"` to `dependencies`
- `backend/src/lib/previewRenderer.js` — replace dynamic import block with
  `import { chromium } from "playwright"`; remove `PLAYWRIGHT_ENTRY`, `FRONTEND_ROOT`,
  and `THREE_ROOT` path constants that are no longer needed

**Acceptance criteria:**
- `cd backend && npm install` completes without error
- `npx playwright install chromium` downloads correctly inside `backend/`
- `node -e "import('playwright').then(({chromium})=>chromium.launch().then(b=>{console.log('OK');b.close()}))"` prints `OK`
- No file in `backend/` contains a path string referencing `frontend/node_modules`
- `PREVIEW_WORKER_ONCE=1 node scripts/previewWorker.js` processes one job (if one exists in DB)

**Do not:**
- Remove Playwright from `frontend/package.json` (it may still be needed for E2E tests)
- Modify any rendering logic in `previewRenderer.js` beyond the import change
- Change the HTML render page content

---

### Task 2 — Stale job recovery

**Files modified:**
- `backend/scripts/previewWorker.js`

**Changes:**
1. Read `PREVIEW_STALE_THRESHOLD_MS` from env (default: `2 × JOB_TIMEOUT_MS`)
2. Add `resetStaleProcessingJobs()` function (see section 4.2)
3. Call it at the start of each poll iteration, before `claimNextPreviewJob()`

**Acceptance criteria:**
- Manually set a job to `PROCESSING` with `startedAt = '2020-01-01'` in the DB
- Start worker — within the first poll cycle the job is reset to `PENDING`
- Log line contains `[watchdog] Reset 1 stale PROCESSING job(s)`
- Worker then claims and processes the reset job normally
- A job reset by watchdog has `lastError.code === "STALE_RESET"` in the DB

**Do not:**
- Reset jobs to `FAILED` — only `PENDING`
- Change `markPreviewJobFailed` — FAILED jobs stay FAILED permanently

---

### Task 3 — Graceful SIGTERM shutdown

**Files modified:**
- `backend/scripts/previewWorker.js`

**Changes:**
1. Add `let shuttingDown = false` at module scope
2. Register `process.on("SIGTERM", ...)` and `process.on("SIGINT", ...)` handlers that
   set `shuttingDown = true` and log the intent
3. Change the `do...while (!RUN_ONCE)` loop condition to
   `do...while (!RUN_ONCE && !shuttingDown)`
4. After the loop, log "Preview worker stopped." then `await prisma.$disconnect()`

**Acceptance criteria:**
- Start worker (`node scripts/previewWorker.js`), send `kill -SIGTERM <pid>` while idle
  → worker logs "SIGTERM received", exits code 0 within `POLL_INTERVAL_MS + 1s`
- Send `SIGTERM` while a job is actively rendering → worker finishes the current job,
  logs "shutting down", then exits code 0
- No job is left in `PROCESSING` status in the DB after the worker exits under SIGTERM
- `docker stop <container>` (which sends SIGTERM) results in exit code 0 in logs

**Do not:**
- Call `process.exit()` inside the signal handler
- Add a hard-kill timeout — keep it simple, trust `JOB_TIMEOUT_MS`

---

### Task 4 — Environment variable documentation

**Files modified:**
- `backend/.env.example`

**Changes:** Add a `# ── Preview Worker` section after the existing storage section.

```env
# ── Preview Worker ────────────────────────────────────────────────────────
# Run the worker in a separate process: npm run preview:worker
# Requires: npx playwright install chromium  (once per machine/container)

# How often the worker polls for new jobs (milliseconds). Lower = more
# responsive; higher = less DB load. Recommended: 3000–10000.
PREVIEW_WORKER_POLL_MS=3000

# Maximum time (ms) allowed for a single render. Chromium launch + Three.js
# load + screenshot typically takes 5–20 s for small assets, up to 45 s for
# large GLBs on low-end hardware.
PREVIEW_RENDER_TIMEOUT_MS=45000

# Jobs stuck in PROCESSING longer than this are reset to PENDING by the
# watchdog. Defaults to 2 × PREVIEW_RENDER_TIMEOUT_MS. Only set explicitly
# if you need a different value.
# PREVIEW_STALE_THRESHOLD_MS=90000

# Base URL the worker uses to load asset files into headless Chromium.
# Local:      http://localhost:4000  (or wherever your backend runs)
# Production: your PUBLIC_STORAGE_BASE_URL (CDN / R2 public domain)
PREVIEW_STORAGE_ORIGIN=http://localhost:4000

# Set to "1" to process exactly one job and exit. Useful for smoke-testing
# and CI verification.
# PREVIEW_WORKER_ONCE=1
```

**Acceptance criteria:**
- Every env var read in `previewWorker.js` and `previewRenderer.js` has a
  corresponding entry in `.env.example`
- Each entry has a comment explaining its purpose and valid range
- Secrets are never given example values (left as placeholder or commented out)

---

### Task 5 — Render.com deployment manifest

**Files modified/created:**
- `render.yaml` (project root) — add the `preview-worker` Background Worker service
  alongside the existing API Web Service definition

If `render.yaml` does not yet exist, create it with both services. If it exists, add
only the new `worker` block without modifying existing services.

**Acceptance criteria:**
- `render.yaml` parses as valid YAML (no syntax errors)
- Service type is `worker` (not `web`) — this is a Render Background Worker, no HTTP port
- `buildCommand` includes `npx playwright install --with-deps chromium`
- `plan: standard` has inline comment about 2 GB minimum
- All secret env vars use `sync: false` — no actual values committed
- Existing API service block is unchanged

**Do not:**
- Commit any actual Cloudflare keys, DB URLs, or tokens

---

### Task 6 — Docker deployment files

**Files created:**
- `backend/Dockerfile.preview-worker`
- `docker-compose.preview.yml` (project root)

**Dockerfile.preview-worker** installs Linux Chromium system dependencies via apt,
then runs `npm ci --omit=dev` and `npx playwright install chromium`.

**docker-compose.preview.yml** defines the `preview-worker` service only:
```yaml
version: "3.9"
services:
  preview-worker:
    build:
      context: ./backend
      dockerfile: Dockerfile.preview-worker
    env_file: ./backend/.env
    environment:
      - NODE_ENV=production
    restart: unless-stopped
```

**Acceptance criteria:**
- `docker build -f backend/Dockerfile.preview-worker ./backend` completes
- Inside the built image, `node -e "import('playwright').then(({chromium})=>chromium.launch().then(b=>{console.log('OK');b.close()}))"` prints `OK`
- Worker container starts and logs "Preview worker starting" when `DATABASE_URL` is set
- `docker stop <container>` results in clean exit code 0

---

### Task 7 — Update deployment documentation

**Files modified:**
- `docs/06_DEPLOYMENT.md` — update Step 6 (start preview worker) with:
  1. Required `npx playwright install chromium` step
  2. Render.com: point to `render.yaml`, note Standard plan requirement
  3. Docker: point to `Dockerfile.preview-worker` and `docker-compose.preview.yml`
  4. Reference to `.env.example` Preview Worker section
- `docs/07_KNOWN_ISSUES.md` — update the Chromium entry to reference the
  acceptance checklist in this spec (or inline the verification command)

**Acceptance criteria:**
- A developer following `docs/06_DEPLOYMENT.md` from scratch can deploy the worker
  without reading any source code
- The Known Issues entry links to a concrete verification command, not just a warning

---

## 6. Testing Strategy

Automated tests for the worker process are out of scope. Mocking Playwright/Chromium
adds fragile test infrastructure without meaningful coverage.

Acceptance is verified via manual checklist at the end of each task.

### Full integration smoke test (local)

```bash
# 1. Install (once per machine)
cd backend
npm install
npx playwright install chromium

# 2. Ensure at least one READY MODEL or HDR asset exists in the DB
#    Upload via /admin/assets → validate

# 3. Process one job
PREVIEW_WORKER_ONCE=1 node scripts/previewWorker.js

# Expected:
#   Preview worker starting (poll=3000ms timeout=45000ms)
#   Preview ready for models/<key>.glb -> public/previews/models/<id>.png
#   Preview worker stopped.
#   Exit: 0

# 4. Verify thumbnail in admin UI
#    Open /admin/assets — the row for that asset now shows a thumbnail image

# 5. Test stale recovery (requires psql access)
#    psql> UPDATE "AssetPreviewJob" SET status='PROCESSING', "startedAt"='2020-01-01'
#          WHERE status='READY' LIMIT 1;
#    Start worker → should log: [watchdog] Reset 1 stale PROCESSING job(s)

# 6. Test graceful shutdown
#    Start: node scripts/previewWorker.js
#    While rendering: kill -SIGTERM <pid>
#    Expect: finishes current job, logs shutdown, exits 0
```

### Production verification checklist

```bash
# After deploying worker service (Render or Docker):

# 1. Confirm Chromium works
node -e "
const { chromium } = await import('playwright');
const b = await chromium.launch({ headless: true });
await b.close();
console.log('Chromium OK');
"

# 2. Trigger backfill from admin UI
#    /admin/assets → "Generate missing previews"
#    Toast shows "Queued N preview job(s)"

# 3. Wait ~60 seconds, refresh /admin/assets
#    At least one MODEL/HDR row shows a thumbnail

# 4. Check worker logs show "Preview ready for ..." lines

# 5. Restart worker service (Render: manual deploy; Docker: docker restart)
#    Confirm no job stuck in PROCESSING after restart
```

---

## 7. Project Structure — Files Changed

```
backend/
├── package.json                     MODIFIED — add playwright, playwright-core to dependencies
├── .env.example                     MODIFIED — add # Preview Worker section
├── Dockerfile.preview-worker        NEW
├── src/lib/
│   └── previewRenderer.js           MODIFIED — static playwright import, remove path constants
└── scripts/
    └── previewWorker.js             MODIFIED — stale recovery, SIGTERM handler, graceful exit

docker-compose.preview.yml           NEW (project root)
render.yaml                          NEW or MODIFIED (project root) — add worker service

docs/
├── 06_DEPLOYMENT.md                 MODIFIED — worker deployment steps updated
└── 07_KNOWN_ISSUES.md               MODIFIED — Chromium entry updated with verification command
```

**Files NOT changed:**
- `frontend/package.json` — Playwright may still be there for E2E tests; leave it
- `backend/src/lib/assetPreviewService.js` — job queue logic is correct as-is
- `frontend/src/admin/AssetPages.jsx` — admin UI is complete
- `backend/src/routes/adminAssetRoutes.js` — API endpoints are complete
- Render HTML page content in `previewRenderer.js` (beyond the import fix)
- `backend/scripts/previewBackfill.js`, `previewCleanup.js` — no changes needed

---

## 8. Code Style

Follow existing `backend/` conventions throughout:
- ESM (`import`/`export`), Node.js 22
- `async`/`await` throughout — no callback-style Prisma usage
- Error objects passed to `markPreviewJobFailed` must go through `sanitizePreviewError()`
- Worker logs use plain `console.log` / `console.warn` / `console.error` — no library
- Env vars are read at module load time (`const X = Number(process.env.X ?? "3000")`),
  not inside functions
- New functions in `previewWorker.js` follow the existing `camelCase` naming and
  accept an optional `client = prisma` parameter for testability

---

## 9. Boundaries

### Always do
- Keep all threshold/interval values configurable via env vars with sensible defaults
- Use `updateMany` for stale reset (safe with horizontal scaling)
- Respect the `RUN_ONCE` flag in the shutdown condition
- Test the `PREVIEW_WORKER_ONCE=1` path manually before marking any task done

### Ask first
- Any change to the render HTML page in `previewRenderer.js` (camera, lighting, resolution)
- Adding concurrency (multiple jobs in parallel) — this changes the stale recovery logic
- Changing `AssetPreviewJob` Prisma schema
- Targeting a Render Starter plan (512 MB) — Chromium will OOM; needs explicit sign-off

### Never do
- Auto-retry FAILED jobs — explicit product decision, FAILED is terminal
- Commit credentials or presigned URLs to `render.yaml` or any Docker file
- Call `process.exit()` inside a SIGTERM handler before the current job finishes
- Remove `PREVIEW_WORKER_ONCE` — needed for debugging and CI verification

---

## 10. Open Questions

None. All design decisions resolved in prior analysis session:

| Decision | Resolution |
|---|---|
| Playwright location | `backend/package.json` dependencies |
| Retry policy | FAILED is terminal; admin retries manually via "Regenerate preview" |
| Admin UI changes | None — existing buttons are sufficient |
| Test strategy | Manual checklist; no automated worker tests |
| Production platform | Spec covers both Render.com and Docker |
