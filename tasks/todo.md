# Active Todo

## Proposed daylight and cinematic lighting

Runtime implementation and local verification are complete. Deployment and
physical-device acceptance remain separately authorized operational work.
Production read-only audit on 2026-07-30 found 6 showrooms/11 snapshots, all
legacy with no explicit profile, no light/shadow budget violations and no
draft/published mismatch; no snapshot was changed.

- [x] DLT-0 Add forward-compatible readers, rollback tests, then enable the behavior-preserving snapshot-v3 writer.
- [x] DLT-1 Add opt-in pass-through shadows for transparent showroom materials.
- [x] DLT-2 Add sun targeting, bounded shadow controls and a window-daylight preset.
- [x] DLT-3 Add bounded point lights in a rollback-safe `localLights` collection.
- [x] DLT-4 Benchmark a disposable GTAO/bloom spike, then codify measured quality caps.
- [x] DLT-5 Add a lazy, disposable, demand-loop-safe composer and accurate metrics.
- [x] DLT-6 Prove editor/viewer parity, visual quality, bundle isolation and performance.
- [!] ASSET-1 Re-author this room's PBR, glass, AO and emissive materials outside runtime code. Local derivative v9 is authored, texture-preservation checked, Asset-validated and visually smoke-tested; approved R2 upload, draft cutover and publish remain external.

## Showroom ceiling lighting

- [x] LIGHT-A Protect legacy color with schema-v2 profiles and one shared runtime resolver.
- [x] LIGHT-B Add floor-plane projection, continuous placement, snap controls and ghost feedback.
- [x] LIGHT-C Preserve over-limit drafts, enforce render/publish budgets, and add the read-only audit.
- [~] LIGHT-D Complete visual baselines, physical-device benchmark and approved staging smoke.

Legend: `[ ]` pending · `[~]` in progress · `[x]` complete · `[!]` blocked by
approval or an external dependency. Detailed acceptance criteria are in
`tasks/plan.md`.

## Phase 0 — Baseline

- [x] B0 Record ownership of the current diff and create a clean integration baseline.
- [x] B0 Run `npm run release:verify` on the current local diff (green with disposable DB).

## Phase 1 — Local launch blockers

- [x] L1 Add `showroomThumbnails` protection to preview cleanup.
- [x] L1 Add dry-run and regression coverage for referenced Showroom thumbnail assets.
- [x] L2 Align Render R2 environment variable with runtime (`R2_ACCOUNT_ID`).
- [x] L2 Set Render routing health to `/api/ready`; reserve `/api/live` for external uptime monitoring.
- [x] L3 Move `prisma migrate deploy` into an explicit pre-deploy step ahead of `render.yaml`'s `startCommand` (DEP-002).
- [x] S1 Add enforced CSP (`frame-ancestors 'none'`), `X-Frame-Options`, and the remaining baseline headers to the frontend (SEC-001, SEC-002).
- [x] S2 Confirm `release:verify` audits backend/frontend/Worker production dependencies and fails on new high/critical advisories (SEC-003, SEC-004).
- [x] C1 Run full local release gate and review the corrected deployment diff.
- [x] C1 Gate 1 code items (L3, S1, S2) closed against the spec — local-only; live Render/Vercel config still needs deploy approval.

## Phase 2 — Showroom Editor closure

- [x] E1 Run functional/accessibility matrix at 1280×720 and 1440×900 (load, selection, keyboard, save/reload, controlled publish/public-view, thumbnail fallback and axe all verified against local dev data; zero unapproved production content touched).
- [x] E1 Capture screenshots and verify publish/public-view plus thumbnail fallback without changing unapproved content.
- [x] E2 Run Lighthouse Accessibility and inspect console/network.
- [x] E2 Classify remaining Three.js warnings as upstream/compiler diagnostics.
- [x] E3 Add publish-time duplicate/missing-ID rejection for placements and waypoints, a read-only audit script, and clone/duplicate regression tests (QUA-001).

## Phase 2b — Public API and performance gate

- [x] R1 Replace the public showroom list's reuse of `showroomInclude`/`serializeShowroom` with a dedicated card projection; add 200/500-placement payload tests (API-001, API-002).
- [x] R2 Add a deadline to `/api/ready` and `/api/health` dependency checks and exclude probe routes from `apiLimiter` (REL-001).
- [x] R3 Record a Network-tab trace confirming no `three-vendor` fetch on catalog routes before a viewer opens, then add a total initial-route budget to `check-bundle.js` (PERF-001, PERF-002). Found and fixed a real eager-load regression (Rollup was merging `three-vendor` into a shared chunk every public route loaded).

## Phase 3 — CUSTOMER Account staging

- [x] A1 Obtain approval to deploy staging with five account flags explicitly false.
- [x] A1 Verify STAFF regression and disabled capability contract.
- [x] A2 Obtain approval for staging avatar write/read/delete smoke. Closed 2026-07-26 — release owner granted staging write approval.
- [x] A2 Verify private avatar storage, cleanup and STAFF/CUSTOMER isolation. Closed 2026-07-26: real end-to-end smoke script against live staging (repointed staging to `main` first — it was still tracking a stale pre-ACC-002 branch), 14/14 checks passing. Found and fixed 2 real bugs along the way: STAFF could reach the entire CUSTOMER `/api/profile/*` surface (`server.js` wired `requireSession` instead of `requireCustomer`), and `avatarUrl` was hardcoded `null` on login/`/me` (`buildCustomerAccountPayload` never read `UserProfile.avatarKey`). Both fixed at root cause, given regression tests, deployed to production and staging (`2ad39f3`, `fa4133b`), verified live. Not separately re-exercised: invalid-bytes/oversized-upload rejection specifics (covered elsewhere by `avatarImage.js` unit tests) and raw audit-log row content. Staging flags reverted to baseline (`false`) after the smoke run. See `tasks/plan.md` A2.
- [x] ACC-002 (email verification) and ACC-003 (password reset) implemented as vertical slices: `AccountToken` model, `EMAIL_PROVIDER=log` adapter, enumeration-safe register/resend/forgot-password, session revocation on reset. Verified with 17 new/rewritten backend tests plus a full manual browser pass (register → verify → login → forgot-password → reset → login) that found and fixed 2 real bugs (React StrictMode double-consuming a single-use token; rate limiters reading `req.validatedBody` before `validateBody` ran, 500ing every real, non-test request).
- [x] Real email provider (Resend) wired 2026-07-26: release owner provided a Resend API key; `EMAIL_PROVIDER=resend` set on Render production+staging. No verified domain yet — sandbox `onboarding@resend.dev` only delivers to the Resend account's own email, confirmed live via a real 403. Found and fixed a real crash bug this surfaced: every account email send (register/resend-verification/forgot-password) was directly awaited with no error handling, so a real provider throwing 500'd the whole request — the `log` adapter's always-succeeds behavior had hidden this the entire time. Fixed with a best-effort wrapper + `captureBackgroundException` reporting; regression test added. Also fixed `FRONTEND_BASE_URL` being unset on production (emailed links pointed at `localhost:5173`). See `docs/OPERATIONS.md`.
- [x] ACC-004 (privacy/export/account closure) implemented: `GET /api/profile/export` (own data only, no security internals), `POST /api/profile/close` (password re-confirmation, purges favorites/history/avatar, anonymizes the User row instead of hard-deleting it, revokes every session, keeps the audit trail's point-in-time snapshot intact). Wired into `PrivacyPage.jsx`'s two previously-"Planned" placeholders. Verified with 4 new backend integration tests plus a full manual browser pass (export download, wrong-password rejection, successful closure, confirmed session fully revoked afterward).
- [x] A3 Obtain rollout approval for each account flag. Closed 2026-07-26 — release owner explicitly authorized executing the rollout directly.
- [x] A3 Enable registration → profile → avatar → library → history with a monitoring window per step. Closed 2026-07-26 — all 5 flags live on production, each verified with a real functional smoke test (register/login/profile/avatar-upload-initiate/favorites/recently-viewed) plus a health check between steps. Found and fixed 2 real bugs along the way (email-send crash, missing FRONTEND_BASE_URL) — see the Resend entry above. Staging deliberately left at its A1 baseline (all false). See `tasks/plan.md` A3.

## Phase 4 — Preview and operations

- [x] P1 Obtain a production database/read context for the full read-only preview audit; the local audit and cleanup dry-run found zero candidates. Closed 2026-07-26 — release owner granted production read access.
- [x] P1 Record production preview audit findings and exact repair candidates. Closed 2026-07-26: ran `preview:audit` against live production (read-only) — `{"audited": 0, "findings": []}`, zero findings, matching the earlier local dry-run. Saved to `docs/production-preview-audit-2026-07-26.txt`.
- [x] P2 Await P1 findings and a backup/reference inventory before any production repair. P1 found zero findings, so there is nothing for P2 to repair — closed as a no-op, not skipped.
- [x] P3 Confirm single preview-worker owner, make claim/output writes idempotent, expose queue depth and oldest-job age (REL-002). Closed 2026-07-26 — no infra change needed (the `render.yaml` worker was never provisioned; GH Actions' hourly cron is already the sole consumer). Found and fixed a real idempotency gap: completion writes weren't guarded against a stale-watchdog-reset job's late result clobbering a fresher one. `npm run preview:queue:report` exposes queue depth/oldest-job age. See `tasks/plan.md` P3 and `docs/OPERATIONS.md`.
- [~] O1 Verify provider domains, CORS, lifecycle, ownership, SLO and device matrix. Vercel project/domain/live headers, Render service/database settings, and R2 CORS/lifecycle/Worker headers were verified read-only on 2026-07-30. Render production has configuration drift: no health path or pre-deploy migration despite the tracked Blueprint. The database is on `free`, so provider PITR/logical exports are unavailable. Applying Render settings, choosing recurring backup/paid plan and naming an incident owner remain. Device-matrix work overlaps O4/X4.
- [x] O2 Obtain infrastructure approval for backup/restore drill. Closed 2026-07-26 — release owner granted approval.
- [x] O2 Restore to disposable DB and reconcile core content records. Closed 2026-07-26: `pg_dump` from live production (via a disposable `postgres:17` Docker container — this environment has no `pg_dump`/`psql` installed) restored into a fresh disposable local database; row counts reconciled exactly against production (Product 24/24, Showroom 8/8, Asset 73/73, User 1/1, Organization 0/0). Dump file and disposable DB deleted after verification. See `docs/OPERATIONS.md`.
- [~] O3 Error monitoring live 2026-07-26: release owner created the Sentry account/project (the one part that needed a third-party signup) and provided backend + frontend DSNs. `SENTRY_DSN`/`SENTRY_ENVIRONMENT` set on Render production and staging (both redeployed, `/api/health` ok); `VITE_SENTRY_DSN` set on Vercel production+preview (redeployed, confirmed aliased to the live domain). See `docs/OPERATIONS.md` OPS-002/O3. Still open: no uptime-monitor destination configured, and no live error has been deliberately watched landing in the Sentry dashboard end-to-end (the capture wiring itself is unit-tested). **Acknowledged by release owner 2026-07-27 — deferred to a later session.** Needs: pick an uptime-monitor service (UptimeRobot/Better Uptime/Pingdom/etc. — a tool + possibly a paid-plan choice only the owner can make) covering `/api/live` and `/api/ready`; decide whether to deliberately trigger a real production 5xx to confirm end-to-end Sentry delivery; name who receives upload/preview/publish/audit-write failure alerts.
- [~] O4 Resumed 2026-07-26 (release owner un-paused, granted production
      access). OPS-001 (SLOs) approved — see `docs/OPERATIONS.md`.
      OPS-003 (content inventory) run against live production
      (`npm run content:audit --environment production`) — 24 products + 8
      showrooms audited, 29 unpublish candidates found (mostly `[DEMO]`
      pilot content); findings saved to
      `docs/production-content-audit-2026-07-26.json`, no repair action
      taken (a separate, later decision — see `docs/OPERATIONS.md`).
      OPS-004 (device matrix) remains blocked: real iOS/Android devices and
      an integrated-GPU desktop are not available in this environment.
      Resume OPS-004 only when device access is available. **Acknowledged
      by release owner 2026-07-27 — deferred to a later session.** Needs
      physical device access (real iOS device, real mid-range Android
      device, an accepted integrated-GPU desktop) or a device lab; not
      something the owner can approve their way past — it needs the
      hardware itself.

## Phase 5 — Guided Tour migration (deferred by owner)

- [x] G1 Re-audit local/staging legacy-tour inventory. Closed 2026-07-26 — ran against local (18 snapshots), staging (0, fresh DB), and production (46, `--allow-production-read`). Found and fixed a real audit-tool bug along the way: it didn't recognize `hotspotNavigation.enabled: true` as already-migrated, so every product that had already switched to hotspot nav kept showing up as needing action just because of dead leftover legacy-step data. Added classification `M`, matching the migration tool's own already-migrated check. See `tasks/plan.md` G1.
- [x] G1 Resolve or exempt every class-C/D record. Closed 2026-07-26 — production and staging: 0 remaining after the audit fix. Local: 1 dev-fixture product explicitly exempted (zero hotspots to migrate an orphan tour step onto; local-only test data, not a call to make on someone else's content). See `tasks/plan.md` G1.
- [x] G2 Instrument new/adapter/legacy runtime-path counts. Closed 2026-07-26 — count-only `TourRuntimeModeCount` table + `POST /api/products/:id/runtime-mode` + `npm run tour:runtime-mode:report`, mirroring the existing hotspot-click-analytics pattern. Verified by backend tests and a real E2E network assertion. See `tasks/plan.md` G2.
- [x] G2 Canary approved products across required device/input/load scenarios. Automated-emulation canary added 2026-07-26 (Playwright: keyboard nav, mobile viewport, slow load, reload) — real device coverage remains blocked on device access, same as OPS-004/X4, but the release owner explicitly approved this automated-emulation canary as sufficient ("duyệt") 2026-07-26.
- [x] G3 Obtain product approval before default switch and legacy removal proposal. Default-switch code shipped 2026-07-26 (new products default to `hotspotNavigation.enabled: true`, existing products unaffected); release owner approved 2026-07-26.
- [~] G3 Observe zero legacy usage before planning reversible removal. Interim production report on 2026-07-30, four days after counters went live: `new=1`, `legacy-adapter=0`, `legacy=0`. This is encouraging but only one observed runtime event, so it is not yet strong enough to justify removing the fallback. Re-run after a release-owner-approved minimum window/sample threshold, then write the separate reversible removal migration.

## Phase 6 — Separate architecture projects (deferred by owner)

- [x] X1 Plan and implement snapshot schemaVersion/normalization as a vertical slice (DATA-002). Closed 2026-07-26 — local evidence only; see `tasks/plan.md` Phase 6.
- [x] X2 Plan and implement AssetUsage projection as a vertical slice (DATA-001). Closed 2026-07-26 (backfill/reconciliation only — local evidence; see `tasks/plan.md` Phase 6). Transactional live-write sync and switching deletion-blocking to read from the projection are explicitly deferred follow-ups; `assertAssetCanBeDeleted` still uses its own always-fresh live scan, unchanged.
- [x] X3 Decompose Showroom Editor without behavior changes; fold in CSS-ownership separation (MAINT-001, MAINT-002). 2026-07-26: camera/keyboard controller found already extracted (corrected earlier assumption); 2 new E2E characterization tests added (draft-revision-conflict, session-expiry); save/API orchestration (saveDraft/publish/submitForReview/changeStatus/reloadLatestDraft/keepMyChanges/handleSessionExpired, ~200 lines) extracted into `showroom-editor/useShowroomDraftController.js` with explicit user authorization — verified via the characterization tests + full editor/publishReview E2E + clean lint (found and fixed both a real TDZ ordering bug and 8 newly-surfaced pre-existing lint findings elsewhere in the file). Capture-promotion coupling untangled 2026-07-26: wrote a new E2E characterization test first (found along the way that `STORAGE_PROVIDER=local` can never exercise a successful upload — `directUpload: false` — so the test characterizes the real local-environment failure/retry/save-blocked path instead), then extracted into `showroom-editor/useLocalCapturePromotion.js` — verified via that test + full `showroom-v2-editor.spec.js` (6/6) + full frontend unit (797/797) + full `test:e2e:ci` (71/71) + clean lint. Shell/layout extracted 2026-07-26 as 3 independently-verified pieces (`EditorDialogs.jsx`, `PromotionBanner.jsx`, `EditorTopbar.jsx`). Inspector composition also completed 2026-07-26 — every remaining in-file sub-component moved to its own module in 5 verified batches (InspectorFields+canvasGeometryUtils, CanvasBridges, CanvasToolbarOverlays, ScenePanel+MediaGalleryInspector+MediaAssetWidgets, Inspector+ShowroomInspector+LightInspector+WaypointInspector). Found and fixed a real regression along the way: a source-text test (`markerDisplayControls.test.js`) still read the old file location for `EditorWaypointMarker`, caught by a full `release:verify` run, not lint. `ShowroomEditorPage.jsx`: 4,681 → 1,650 lines (~65% reduction) across the whole X3 pass. CSS-ownership separation closed 2026-07-26: `index.css` (17,010 lines, eagerly loaded on every page) was split with a brace-depth-aware Node script that classified every top-level rule by class prefix and routed `.pe-*` into `admin/editor/productEditor.css` and `.v2-*` into `showroom-v2/showroomV2.css`, preserving cascade order within each bucket and auto-detecting/leaving alone 15 mixed-prefix selector groups (e.g. the shared `.pv-hotspot-pin, .pe-hotspot-pin` rule) that legitimately serve both the public viewer and the admin editor. Wired via plain CSS imports in `ProductVisualEditorPage.jsx` and (both) `ShowroomV2Viewer.jsx`/`ShowroomEditorPage.jsx`. Real, measured win via the existing PERF-002 bundle gate: initial public-catalog route 225.2 KB → 199.0 KB gzip (CSS portion 46.4 KB → 20.2 KB), budget headroom 24.8 KB → 51.0 KB. Found and fixed 5 more source-text-test regressions this same way (`viewerStyles.test.js`, `galleryPanel.test.js`, `productEditorModes.test.js`, `hotspotPanel.test.js`, `hotspotPlacement.test.js` — each repointed to read the split file alongside `index.css`), caught by a full `release:verify` run, not lint. **X3 fully closed.** Verified: clean lint every batch, 71/71 editor/UX/publish-review/admin/public E2E, live dev-build visual spot-check via chrome-devtools (public landing + a real showroom viewer, whose v2-styled error state confirmed the split CSS loads correctly), and 3 full `release:verify` passes total across the whole X3 arc (797/797 unit, 71/71 E2E each time). See `tasks/plan.md` Phase 6.
- [ ] X4 Establish device-backed performance and visual-regression evidence (PERF-002, PERF-003). **Acknowledged by release owner 2026-07-27 — deferred to a later session.** Same physical-device blocker as O4 above; explicitly rejected substituting Chrome-desktop/CI evidence for this (see `tasks/plan.md` Phase 6, X4) — needs real hardware, not owner approval.
- [x] X5 Define and implement bounded-batch retention cleanup with dry-run and metrics (DATA-003). Closed 2026-07-26 — local evidence only; see `tasks/plan.md` Phase 6.
- [x] X6 Move large public catalogs to cursor pagination with a unique tie-breaker (SCALE-001). Closed 2026-07-26 — local evidence only, additive API change; see `tasks/plan.md` Phase 6 for detail. `placements-desc` sort still uses bounded offset (no keyset for a relation-count aggregate).
- [x] X7 Add stable form id/name/label/autocomplete and route metadata/Open Graph tags (META-001, META-002). Closed 2026-07-25 — local evidence only; see `tasks/plan.md` Phase 6 for detail. Found/fixed a real reset-password stale-CSRF-cookie bug along the way.
- [x] Separate project (not X-numbered, never tracked here before): Product Scene Lifecycle rewrite. Owner reprioritized 2026-07-26 to start ahead of this file's own X4/GO-NO-GO closure. Full T1–T7 implemented and closed 2026-07-27 — one shared lifecycle controller for Product Editor + every Product Viewer mode, generation/attempt-scoped retry, in-place recovery UX, no F5 required. Found and fixed 3 real bugs invisible to fake-timer unit tests, only caught by live E2E runs (StrictMode permanently wedging the controller, an infinite re-render loop from a non-idempotent reducer, and a retry-after-timeout reusing THREE.FileLoader's stuck in-flight request). Verified with a full `release:verify` pass (backend 637, frontend 797+172, 73 E2E). See `tasks/product-scene-lifecycle-architecture-plan.md`.

## Final gate

Gates are cumulative — see `tasks/plan.md`'s Final release checkpoint.

- [x] Gate 1 code items from before this spec (C1) are green; L3/S1/S2 remain.
- [x] Gate 1 fully closed (L3, S1, S2 added) — local evidence only; deploying
      `render.yaml`'s `preDeployCommand` and `frontend/vercel.json`'s headers
      to live Render/Vercel needs explicit deploy approval. Read-only provider
      verification on 2026-07-30 confirmed Vercel headers are live but Render
      still has no health-check path or pre-deploy migration command.
- [~] Gate 2 code items closed (R1, R2, R3, E3); O4 partially closed — SLO
      sign-off and real-device (iOS/Android/integrated-GPU) evidence remain
      and require the release owner. O3 (error monitoring) is now live —
      see above — but no uptime-monitor destination exists yet.
- [x] Gate 3 fully closed 2026-07-26: ACC-002/003/004 implemented, A2
      (avatar isolation) and A3 (staged rollout, all 5 flags live on
      production) both closed with real evidence — see above. Real email
      provider (Resend) wired, with 2 real bugs found and fixed along the
      way.
- [~] Gate 4 items (X1–X7) delivered incrementally, tracked but not blocking.
      X7 closed 2026-07-25; X1, X2, X3, X5, X6 closed 2026-07-26 (local
      evidence only). X3 fully done — save/API orchestration,
      capture-promotion coupling, shell/layout, inspector composition, and
      CSS-ownership separation all extracted/split with test coverage. X4
      blocked on device access, same as O4.
- [ ] Approved staging/production evidence is recorded. **Acknowledged by release owner 2026-07-27 — deferred to a later session**, pending O1/O3/O4 closure above.
- [ ] Human owner makes GO/NO-GO. **Acknowledged by release owner 2026-07-27 — deferred to a later session.** This is a business-risk decision only the release owner can make; ask for a status recap of all gates when ready to decide.
