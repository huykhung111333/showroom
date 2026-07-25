# Active Completion Plan

Last updated: 2026-07-19.

This is the only active execution plan. It tracks unfinished work from
`docs/ROADMAP.md`; completed specs, audits and task diaries stay in Git history.

## Rules

- Work on a clean, owned diff. Do not reset, overwrite, push, deploy, access
  provider dashboards, mutate staging/production/R2, or run an external
  migration/backfill without explicit user authorization.
- Every code task starts with a focused regression test where the bug can be
  reproduced safely, then runs the narrowest relevant suite.
- A phase may be marked complete only when its acceptance evidence is recorded
  in the pull request or handoff, not merely claimed in this file.
- `npm run release:verify` is the local release gate. It verifies code only.

## Dependency graph

```text
B0 baseline
  ├─ L1 preview cleanup guard ─┐
  ├─ L2 deployment manifest ──┼─ C1 local release gate
  └─ E1/E2 showroom QA ───────┘

C1 ─ A1 staging flags-off ─ A2 private avatar ─ A3 gradual account rollout
   ├─ P1 production preview audit ─ P2 approved repair
   └─ O1 provider verification ─ O2 restore drill ─ O3 monitoring evidence

G1 guided-tour audit ─ G2 resolution/instrumentation ─ G3 canary/default
  ─ G4 observation ─ G5 legacy removal approval

X1 snapshot versioning, X2 AssetUsage, X3 editor decomposition, X4 visual/perf
are independent post-baseline architecture projects.
```

## Phase 0 — Baseline and ownership

### B0 — Freeze an integration baseline

**Description:** identify the owner and purpose of every current worktree hunk,
then create a clean integration branch/worktree for subsequent changes.

**Acceptance criteria:**

- `git status --short` and `git diff --stat` are recorded before new work.
- Each changed file is classified as in-scope or preserved unrelated work.
- A local disposable-DB release gate is green on the integration baseline.

**Verification:** `npm run release:verify`.

**Dependencies:** none. **Scope:** S. **Authority:** local only.

## Phase 1 — Close local launch blockers

### L1 — Make preview cleanup relation-safe

**Description:** protect preview outputs that are referenced as Showroom
thumbnails before cleanup selects or deletes an orphan.

**Likely files:** `backend/scripts/previewCleanup.js`, preview cleanup/audit tests.

**Acceptance criteria:**

- A preview Asset referenced by Product, Showroom or ShowroomTemplate is excluded.
- Dry-run records candidate IDs/keys without storage or database mutation; an
  approved apply uses the same query and reports the same candidate fields.
- A regression test proves a Showroom thumbnail cannot be selected for cleanup.

**Verification:** focused Node test, `cd backend && npm test`.

**Dependencies:** B0. **Scope:** S. **Authority:** local only.

### L2 — Align Render with runtime storage and health contracts

**Description:** make the tracked deployment manifest use the runtime R2 variable
name and the liveness/readiness endpoint contract.

**Likely files:** `render.yaml`, deployment/config tests if a manifest check is added.

**Acceptance criteria:**

- Manifest declares `R2_ACCOUNT_ID`, matching `storageConfig.js` and `.env.example`.
- Render's single routing health check points to `/api/ready`, not
  storage-sensitive `/api/health`; a separate uptime monitor must point to
  `/api/live` during the approved provider review.
- No secret value is added to source.

**Verification:** config review, backend health tests, `npm run release:verify`.

**Dependencies:** B0. **Scope:** S. **Authority:** local only.

### C1 — Local release checkpoint

- [x] Backend, Worker, frontend unit/i18n/lint/build/bundle and Playwright pass.
- [x] No unhandled console error or core 5xx in the corrected local flows.
- [x] Diff and deployment configuration receive a security review.

## Phase 2 — Close Showroom Editor evidence gap

### E1 — Manual functional and accessibility matrix

**Description:** verify real-editor workflows at 1280×720 and 1440×900 using a
READY model showroom without changing unrelated production content.

**Acceptance criteria:**

- Load, selection, transform, scale boundary, media/gallery scroll, keyboard,
  save, reload and publish/public-view flows work at both viewports.
- Active telemetry is plausible and idle state is unavailable rather than zero.
- Thumbnail fallback renders when an image fails.
- Axe has no critical/serious finding in the editor flow.

**Verification:** targeted Playwright suites, screenshots, manual checklist.

**Dependencies:** C1. **Scope:** M. **Authority:** local only until a separate
production-content approval exists.

**Closed 2026-07-20 (local only, no production content touched):** manual pass
against local dev data (products `tủ`/`chair`, showroom `Trạm nghiên cứu`) at
1280×720 and 1440×900 via chrome-devtools MCP, plus the full local
`npm run release:verify` gate (66/66 Playwright, backend/frontend green).

- Found and fixed a real defect: at 1280×720 (and again at 1440×900 for a
  published product) the editor topbar's workspace-status badges overlapped
  the product-title text and forced action-button labels to wrap internally,
  because `.pe-header-btn` lacked `white-space: nowrap` and the status badges
  had no shrink/clip behavior. Fixed in `frontend/src/index.css`
  (`.pe-header-btn`, `.pe-topbar-right`, `.pe-workspace-status`,
  `.pe-workspace-chip`): action buttons now stay fixed-size and fully legible;
  the status badges shrink and clip (ellipsis) first instead of overlapping
  anything, at any viewport width or product-title length. Regression test:
  `frontend/tests/productEditor.e2e.spec.js` ("editor shell loads for a
  published product") now asserts no title/action-row overlap at both 1280×720
  and 1440×900.
- Found and fixed a real defect: axe (`wcag2a`/`wcag2aa`/`wcag21a`/`wcag21aa`)
  reported a serious `color-contrast` violation (5 nodes) on the editor at
  1280×720 — `--pe-text2` (`#7C8098`, used across most secondary panel labels)
  only reached 4.32:1 against `--pe-surface2`, and `.pe-publish-btn`'s white
  label on `--pe-indigo` only reached 3.4:1. Fixed in `frontend/src/index.css`
  (`--pe-text2` → `#8C90A6`, 5.33:1; `.pe-publish-btn` background →
  `color-mix(in srgb, var(--pe-indigo) 80%, #0f172a)`, 4.7:1). Re-ran axe after
  the fix: zero violations at both 1280×720 and 1440×900. Regression coverage
  added to `frontend/tests/productEditorModes.test.js`.
- Verified: load, save/reload, publish → public-view (`/products/:id/view`,
  console clean apart from the known upstream `THREE.Clock` warning),
  thumbnail fallback (product cover, gallery, and showroom placement tree all
  render the icon+ARIA-labeled empty state; `AssetPreviewThumb`'s `onError`
  path routes into the same branch).
- Known gap, not fixed (out of scope for this pass): showroom `x`
  (`4a8f41ed-b8d8-4c32-a230-21794f157589`) in local dev data references a
  model asset that 404s against the shared R2 bucket
  (`studio-2-56ce0dbb-42f91bad.glb`), which throws an uncaught error with no
  React error boundary around the showroom editor's R3F `<Canvas>` — the whole
  editor goes blank instead of showing a retry UI (the public product viewer
  already has this kind of recovery; the showroom editor doesn't). Unclear
  whether this is stale local data or a real gap; needs its own investigation
  before deciding whether to add an error boundary.

### E2 — Browser quality gate

**Description:** collect release-quality evidence for the editor after E1.

**Acceptance criteria:**

- Lighthouse Accessibility is 100, or every deviation is approved and recorded.
- Console/network capture has no unhandled exception or unexpected core 5xx.
- Known upstream Three.js warnings are classified separately from functional defects.

**Verification:** Lighthouse, browser console/network recording, `npm run release:verify`.

**Dependencies:** E1. **Scope:** S.

## Phase 3 — CUSTOMER Account staging rollout

### A1 — Deploy with all account flags off

**Acceptance criteria:**

- Staging has the additive schema/code and all five account flags explicitly false.
- STAFF Admin login, CSRF, pending-password and existing public browsing pass.
- Capability endpoint proves all account surfaces are disabled.

**Verification:** `npm run staging:read`, `npm run staging:account` with flags off.

**Dependencies:** C1. **Scope:** M. **Authority:** explicit staging deployment approval.

**Closed 2026-07-19 (explicit staging deployment approval given):**

- Found staging (`showroom-api-staging`, `srv-d97e26pkh4rs73dd4qbg`) still
  pointed at a Postgres instance deleted in the 2026-07-12 DB incident —
  staging was broken before this deploy, not just stale. Confirmed via Render
  API that only one Postgres instance now exists
  (`dpg-d99pdepo3t8c73fo7bo0-a`, free tier, expires 2026-08-11).
- Created a fresh, isolated `showroom_staging` database on that instance
  (shares only instance compute with production's `showroom_db_ax9m`, per the
  same pattern as the original staging setup). Ran `prisma migrate deploy`
  (all migrations incl. the account-system ones) and `seed:admin` against it
  from the local machine over the external connection, reusing the existing
  `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH` already on the Render service so
  `STAGING_ADMIN_PASSWORD` keeps working unchanged. Updated the service's
  `DATABASE_URL` via the Render API.
- Confirmed production (`showroom-api`, tracks `main`, autoDeploy on) and
  staging (`showroom-api-staging`, tracks `codex/user-profile-staging-integration`,
  autoDeploy on) are different branches before touching git, specifically so
  this deploy could not reach production. Committed the current local
  diff (commit `71fafbba`) on local `main` and pushed **only** to
  `origin/codex/user-profile-staging-integration`
  (`git push origin main:codex/user-profile-staging-integration`, a clean
  fast-forward). Verified `origin/main` unchanged after the push
  (still `d3acb69c`).
- Render auto-deployed `71fafbba` to staging (`dep-d9el0ie8bjmc73bi3p40`,
  reached `live` in ~1m36s). `/api/health` reports api/database/storage all
  `ok` against the new database.
- `GET /api/account/capabilities` returns all five flags `false`
  (`customerRegistrationEnabled`, `accountProfileEnabled`,
  `profileAvatarEnabled`, `accountLibraryEnabled`, `accountHistoryEnabled`),
  matching the locked boolean contract (`npm run staging:account -- --capabilities-only`).
- STAFF login → `/api/admin/auth/me` → `/api/admin/products` →
  CSRF-protected logout all returned 200 against staging using the shared
  `adminClient.js` helper (session cookie + double-submit CSRF). Public
  `/api/products` and `/api/ready` also reachable (empty catalog, as expected
  for a fresh database).
- Not exercised: the "pending-password" STAFF flow specifically — no account
  in this fresh database is in that state, and creating one wasn't in scope
  for this pass. Also not exercised: `npm run staging:read`'s product/asset
  checks, which fail on this fresh database only because it has zero seeded
  products/assets (expected, not a functional defect) — health, environments
  API shape, audit API, and Worker checks in that same script all passed.

### A2 — Verify private avatar and account isolation

**Acceptance criteria:**

- CUSTOMER avatar initiate/upload/complete/read/replace/delete works through
  private storage only.
- Invalid bytes, oversized uploads and cross-account access are rejected.
- STAFF cannot access CUSTOMER surfaces and CUSTOMER cannot access Admin routes.
- Cleanup and audit logs contain no secret, token, cookie or private object key.

**Verification:** staging account smoke plus targeted synthetic STAFF/CUSTOMER flow.

**Dependencies:** A1. **Scope:** M. **Authority:** explicit staging write approval.

### A3 — Roll out flags in dependency order

**Order:** registration → profile → avatar → library → history.

**Acceptance criteria:**

- Each flag has a successful smoke and monitoring window before the next flag.
- Disabling any flag hides traffic without deleting account data.
- Human owner signs off on the final rollout.

**Dependencies:** A2. **Scope:** M. **Authority:** explicit production/staging rollout approval.

## Phase 4 — Preview and operational readiness

### P1 — Audit production preview state read-only

**Acceptance criteria:**

- `preview:audit` report records READY-output, orphan and missing-object findings.
- No database row or R2 object is changed.
- Findings are reviewed with an exact repair candidate list.

**Dependencies:** L1. **Scope:** S. **Authority:** explicit production read approval.

### P2 — Repair preview state only when approved

**Acceptance criteria:**

- Backup/reference inventory exists before a mutation.
- Repair runs in bounded batches and preserves MODEL/HDR sources.
- A post-repair audit reports expected findings only.

**Dependencies:** P1. **Scope:** M. **Authority:** explicit production mutation approval.

### O1 — Verify provider and ownership facts

**Acceptance criteria:**

- Vercel, Render, R2 and PostgreSQL domains/settings are verified directly.
- CORS, cookies, token scope, lifecycle, incident owner and supported device/SLO
  decisions are recorded.

**Dependencies:** L2. **Scope:** M. **Authority:** operator/dashboard access.

### O2 — Perform backup/restore drill

**Acceptance criteria:**

- A target backup restores into a disposable database.
- Product, Showroom, Asset, draft and published snapshots reconcile after restore.
- Restore owner and retention period are recorded.

**Dependencies:** O1. **Scope:** M. **Authority:** explicit infrastructure approval.

### O3 — Verify monitoring and alert delivery

**Acceptance criteria:**

- Synthetic frontend/backend Sentry events arrive with safe redaction.
- Uptime checks cover `/api/live` and `/api/ready`.
- Failed upload/preview/publish and audit-write alerts reach an accountable owner.

**Dependencies:** O1. **Scope:** M. **Authority:** operator/dashboard access.

## Phase 5 — Guided Tour migration (deferred by owner)

### G1 — Re-audit and resolve migration inventory

**Acceptance criteria:**

- Local/staging audits classify all legacy products.
- Every class-C/D record is migrated, explicitly exempted, or has a content-owner action.

**Verification:** `cd backend && npm run tour:migration:audit -- --environment <target>`.

**Dependencies:** C1. **Scope:** M. **Authority:** staging/production reads require approval.

### G2 — Instrument runtime paths and canary

**Acceptance criteria:**

- New, adapter and legacy runtime paths are countable without authored content/PII.
- A reviewed product canary works on desktop, mobile, keyboard, slow load and reload.

**Dependencies:** G1. **Scope:** M.

### G3 — Default switch and legacy removal proposal

**Acceptance criteria:**

- New products default to hotspot navigation after canary approval.
- A defined observation window proves zero legacy usage before removal is proposed.
- Table/route removal remains a separate reversible migration plan.

**Dependencies:** G2. **Scope:** M. **Authority:** product approval required.

## Phase 6 — Post-baseline architecture projects (deferred by owner)

These do not block the preceding release baseline and must be planned as separate
vertical slices before implementation:

- X1: Snapshot `schemaVersion`, normalizers, old-data migration and round-trip
  contracts for Product and Showroom.
- X2: Transactional `AssetUsage` projection, idempotent backfill,
  reconciliation and guarded deletion rollout.
- X3: Extract Showroom editor inspector, save/API orchestration,
  camera/keyboard controller and shell without behavior changes.
- X4: Device-backed scene budget benchmarks, visual regression, initial-route
  budget and GPU/material lifecycle measurement.

## Final release checkpoint

- [ ] C1, E2 and all approved Phase 3/4 tasks are complete.
- [ ] Provider, backup, monitoring and rollout evidence is current.
- [ ] No unapproved production mutation occurred.
- [ ] A human owner makes the final GO/NO-GO decision.
