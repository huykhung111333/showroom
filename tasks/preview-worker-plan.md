# Plan: Asset Preview Generation — Production-Ready Worker

**Spec:** `SPEC-preview-worker.md`
**Generated:** 2026-07-01
**Total tasks:** 7

## Dependency order

T1 (Playwright dep) → T2 (stale recovery) → T3 (graceful shutdown) → T4 (env docs) → T5 (render.yaml) → T6 (Docker) → T7 (docs)

T1 must come first — T2/T3 both modify previewWorker.js and are easier to verify once
Playwright is a direct backend dep. T4–T6 are independent. T7 depends on T5+T6 existing.

## Tasks

### T1 — Move Playwright to backend/package.json
Files: backend/package.json, backend/src/lib/previewRenderer.js
- Add playwright ^1.52.0 to dependencies
- Replace dynamic path import with: import { chromium } from "playwright"
- Remove PLAYWRIGHT_ENTRY, FRONTEND_ROOT, THREE_ROOT constants
- Do NOT touch frontend/package.json or rendering HTML

### T2 — Stale job recovery
Files: backend/scripts/previewWorker.js
- Read PREVIEW_STALE_THRESHOLD_MS (default: 2 * JOB_TIMEOUT_MS)
- Add resetStaleProcessingJobs() using updateMany (atomic, safe for horizontal scale)
- Call before claimNextPreviewJob() each poll cycle
- Reset to PENDING (not FAILED), set lastError.code = "STALE_RESET"
- Log with [watchdog] prefix

### T3 — Graceful SIGTERM shutdown
Files: backend/scripts/previewWorker.js
- Add shuttingDown = false at module scope
- Register SIGTERM + SIGINT handlers → set flag, log intent
- Change loop: while (!RUN_ONCE && !shuttingDown)
- After loop: log "Preview worker stopped." then prisma.$disconnect()
- Never call process.exit() inside signal handler

### T4 — Environment variable documentation
Files: backend/.env.example
- Add # ── Preview Worker section
- Document: PREVIEW_WORKER_POLL_MS, PREVIEW_RENDER_TIMEOUT_MS,
  PREVIEW_STALE_THRESHOLD_MS (commented out), PREVIEW_STORAGE_ORIGIN, PREVIEW_WORKER_ONCE
- Each var has comment with purpose and valid range

### T5 — Render.com deployment manifest
Files: render.yaml (project root, create or update)
- Add showroom-preview-worker Background Worker service
- type: worker, plan: standard with 2GB comment
- buildCommand includes npx playwright install --with-deps chromium
- All secrets use sync: false

### T6 — Docker deployment files
Files: backend/Dockerfile.preview-worker, docker-compose.preview.yml (project root)
- Dockerfile: node:22-bookworm-slim + apt Chromium deps + npm ci --omit=dev + playwright install
- docker-compose.preview.yml: single preview-worker service, env_file, restart: unless-stopped

### T7 — Update deployment documentation
Files: docs/06_DEPLOYMENT.md, docs/07_KNOWN_ISSUES.md
- 06: update/add Step 6 with playwright install command, render.yaml reference, Dockerfile reference
- 07: update Chromium entry with inline verification command
