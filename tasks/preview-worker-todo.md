# Preview Worker — Todo

Spec: SPEC-preview-worker.md | Plan: tasks/preview-worker-plan.md

- [ ] T1 — Move Playwright to backend/package.json + fix static import in previewRenderer.js
- [ ] T2 — Stale job recovery (resetStaleProcessingJobs + PREVIEW_STALE_THRESHOLD_MS)
- [ ] T3 — Graceful SIGTERM/SIGINT shutdown (shuttingDown flag, loop guard, clean exit)
- [ ] T4 — .env.example Preview Worker section (5 vars with comments)
- [ ] T5 — render.yaml Background Worker service (showroom-preview-worker)
- [ ] T6 — Docker files (Dockerfile.preview-worker + docker-compose.preview.yml)
- [ ] T7 — Docs update (06_DEPLOYMENT.md + 07_KNOWN_ISSUES.md)
