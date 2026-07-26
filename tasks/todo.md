# Active Todo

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
- [!] A2 Obtain approval for staging avatar write/read/delete smoke.
- [ ] A2 Verify private avatar storage, cleanup and STAFF/CUSTOMER isolation.
- [x] ACC-002 (email verification) and ACC-003 (password reset) implemented as vertical slices: `AccountToken` model, `EMAIL_PROVIDER=log` adapter (real provider still an open decision), enumeration-safe register/resend/forgot-password, session revocation on reset. Verified with 17 new/rewritten backend tests plus a full manual browser pass (register → verify → login → forgot-password → reset → login) that found and fixed 2 real bugs (React StrictMode double-consuming a single-use token; rate limiters reading `req.validatedBody` before `validateBody` ran, 500ing every real, non-test request).
- [x] ACC-004 (privacy/export/account closure) implemented: `GET /api/profile/export` (own data only, no security internals), `POST /api/profile/close` (password re-confirmation, purges favorites/history/avatar, anonymizes the User row instead of hard-deleting it, revokes every session, keeps the audit trail's point-in-time snapshot intact). Wired into `PrivacyPage.jsx`'s two previously-"Planned" placeholders. Verified with 4 new backend integration tests plus a full manual browser pass (export download, wrong-password rejection, successful closure, confirmed session fully revoked afterward).
- [!] A3 Obtain rollout approval for each account flag.
- [ ] A3 Enable registration → profile → avatar → library → history with a monitoring window per step.

## Phase 4 — Preview and operations

- [x] P1 Obtain a production database/read context for the full read-only preview audit; the local audit and cleanup dry-run found zero candidates. Closed 2026-07-26 — release owner granted production read access.
- [x] P1 Record production preview audit findings and exact repair candidates. Closed 2026-07-26: ran `preview:audit` against live production (read-only) — `{"audited": 0, "findings": []}`, zero findings, matching the earlier local dry-run. Saved to `docs/production-preview-audit-2026-07-26.txt`.
- [x] P2 Await P1 findings and a backup/reference inventory before any production repair. P1 found zero findings, so there is nothing for P2 to repair — closed as a no-op, not skipped.
- [ ] P3 Confirm single preview-worker owner, make claim/output writes idempotent, expose queue depth and oldest-job age (REL-002).
- [~] O1 Verify provider domains, CORS, lifecycle, ownership, SLO and device matrix (Render/R2/Worker partially verified; Vercel, PostgreSQL retention and owner decisions remain).
- [x] O2 Obtain infrastructure approval for backup/restore drill. Closed 2026-07-26 — release owner granted approval.
- [x] O2 Restore to disposable DB and reconcile core content records. Closed 2026-07-26: `pg_dump` from live production (via a disposable `postgres:17` Docker container — this environment has no `pg_dump`/`psql` installed) restored into a fresh disposable local database; row counts reconciled exactly against production (Product 24/24, Showroom 8/8, Asset 73/73, User 1/1, Organization 0/0). Dump file and disposable DB deleted after verification. See `docs/OPERATIONS.md`.
- [!] O3 Blocked 2026-07-26: needs a real Sentry account/project (and an uptime-monitor destination) — this is a third-party account signup this environment cannot create on the user's behalf, unlike everything else in this Gate 2/O4 batch which only needed credentials/approval the user could grant directly. Render currently has no `SENTRY_*` variables configured (confirmed via the Render API's env-vars listing) and no routing health path configured for a separate uptime monitor.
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
      Resume OPS-004 only when device access is available.

## Phase 5 — Guided Tour migration (deferred by owner)

- [ ] G1 Re-audit local/staging legacy-tour inventory.
- [ ] G1 Resolve or exempt every class-C/D record.
- [ ] G2 Instrument new/adapter/legacy runtime-path counts.
- [ ] G2 Canary approved products across required device/input/load scenarios.
- [!] G3 Obtain product approval before default switch and legacy removal proposal.
- [ ] G3 Observe zero legacy usage before planning reversible removal.

## Phase 6 — Separate architecture projects (deferred by owner)

- [x] X1 Plan and implement snapshot schemaVersion/normalization as a vertical slice (DATA-002). Closed 2026-07-26 — local evidence only; see `tasks/plan.md` Phase 6.
- [x] X2 Plan and implement AssetUsage projection as a vertical slice (DATA-001). Closed 2026-07-26 (backfill/reconciliation only — local evidence; see `tasks/plan.md` Phase 6). Transactional live-write sync and switching deletion-blocking to read from the projection are explicitly deferred follow-ups; `assertAssetCanBeDeleted` still uses its own always-fresh live scan, unchanged.
- [~] X3 Decompose Showroom Editor without behavior changes; fold in CSS-ownership separation (MAINT-001, MAINT-002). 2026-07-26: camera/keyboard controller found already extracted (corrected earlier assumption); 2 new E2E characterization tests added (draft-revision-conflict, session-expiry); save/API orchestration (saveDraft/publish/submitForReview/changeStatus/reloadLatestDraft/keepMyChanges/handleSessionExpired, ~200 lines) extracted into `showroom-editor/useShowroomDraftController.js` with explicit user authorization — verified via the characterization tests + full editor/publishReview E2E + clean lint (found and fixed both a real TDZ ordering bug and 8 newly-surfaced pre-existing lint findings elsewhere in the file). Still open: capture-promotion coupling untangling, shell/layout extraction, inspector composition, CSS-ownership separation. See `tasks/plan.md` Phase 6.
- [ ] X4 Establish device-backed performance and visual-regression evidence (PERF-002, PERF-003).
- [x] X5 Define and implement bounded-batch retention cleanup with dry-run and metrics (DATA-003). Closed 2026-07-26 — local evidence only; see `tasks/plan.md` Phase 6.
- [x] X6 Move large public catalogs to cursor pagination with a unique tie-breaker (SCALE-001). Closed 2026-07-26 — local evidence only, additive API change; see `tasks/plan.md` Phase 6 for detail. `placements-desc` sort still uses bounded offset (no keyset for a relation-count aggregate).
- [x] X7 Add stable form id/name/label/autocomplete and route metadata/Open Graph tags (META-001, META-002). Closed 2026-07-25 — local evidence only; see `tasks/plan.md` Phase 6 for detail. Found/fixed a real reset-password stale-CSRF-cookie bug along the way.

## Final gate

Gates are cumulative — see `tasks/plan.md`'s Final release checkpoint.

- [x] Gate 1 code items from before this spec (C1) are green; L3/S1/S2 remain.
- [x] Gate 1 fully closed (L3, S1, S2 added) — local evidence only; deploying
      `render.yaml`'s `preDeployCommand` and `frontend/vercel.json`'s headers
      to live Render/Vercel needs explicit deploy approval.
- [~] Gate 2 code items closed (R1, R2, R3, E3); O4 partially closed — SLO
      sign-off and real-device (iOS/Android/integrated-GPU) evidence remain
      and require the release owner.
- [~] Gate 3 code items closed (ACC-002/003/004 implemented, local evidence
      only). A2 (avatar isolation) and A3 (staged rollout) still need
      explicit staging approval; monitoring and final human sign-off remain.
- [~] Gate 4 items (X1–X7) delivered incrementally, tracked but not blocking.
      X7 closed 2026-07-25; X1, X2, X5, X6 closed 2026-07-26 (local evidence
      only). X3 partially done — save/API orchestration extracted with
      characterization-test coverage; capture-promotion coupling,
      shell/layout, inspector composition, and CSS-ownership separation
      remain. X4 blocked on device access, same as O4.
- [ ] Approved staging/production evidence is recorded.
- [ ] Human owner makes GO/NO-GO.
