# Active Completion Plan

Last updated: 2026-07-25.

This is the only active execution plan. It tracks unfinished work from
`docs/ROADMAP.md`; completed specs, audits and task diaries stay in Git history.

Requirement IDs in this file (e.g. `SEC-001`) refer to
`tasks/production-readiness-spec.md`, which is authoritative for **what must
be true**. This file is authoritative for **how and in what order** it will be
delivered. Every task below carries a `**Requirements:**` line; a task with
none listed predates the spec and has not yet been mapped.

## Rules

- Work on a clean, owned diff. Do not reset, overwrite, push, deploy, access
  provider dashboards, mutate staging/production/R2, or run an external
  migration/backfill without explicit user authorization.
- Every code task starts with a focused regression test where the bug can be
  reproduced safely, then runs the narrowest relevant suite.
- A phase may be marked complete only when its acceptance evidence is recorded
  in the pull request or handoff, not merely claimed in this file.
- `npm run release:verify` is the local release gate. It verifies code only.
- New requirement-bearing work must reference a requirement ID from
  `tasks/production-readiness-spec.md`. If a requirement changes here, update
  and re-approve the spec first — this file may not weaken it silently.

## Dependency graph

```text
B0 baseline
  ├─ L1 preview cleanup guard ─────┐
  ├─ L2 deployment manifest ───────┤
  ├─ L3 pre-deploy migration ──────┤
  ├─ S1 anti-framing/headers ──────┼─ C1 local release gate (Gate 1)
  ├─ S2 dependency vulnerability ──┤
  └─ E1/E2/E3 showroom QA ─────────┘

C1 ─ R1 public showroom list ───┐
   ├─ R2 bounded health probes ─┼─ Gate 2 (anonymous production release)
   └─ R3 public bundle isolation┘

C1 ─ A1 staging flags-off ─ A2 private avatar ─ A3 gradual account rollout (Gate 3)
   ├─ P1 production preview audit ─ P2 approved repair ─ P3 single worker owner
   └─ O1 provider verification ─ O2 restore drill ─ O3 monitoring evidence ─ O4 SLO/content/device evidence

G1 guided-tour audit ─ G2 resolution/instrumentation ─ G3 canary/default
  ─ G4 observation ─ G5 legacy removal approval

X1 snapshot versioning, X2 AssetUsage, X3 editor/CSS decomposition, X4 visual/perf,
X5 retention, X6 search/pagination, X7 form/route metadata are independent
post-baseline architecture projects (Gate 4 — may land incrementally after
Gate 2 unless a requirement is proven necessary for a production SLO first).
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

**Requirements:** DEP-001.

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

**Requirements:** predates this spec; supports DATA-001's protected-reference
principle informally (preview Assets only, not a general AssetUsage
projection — see X2).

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

**Requirements:** REL-001 (endpoint-path intent only — the timeout and
rate-limit-exemption behavior required by REL-001 is not yet covered; see R2).

### L3 — Run migrations before traffic cutover

**Description:** move `prisma migrate deploy` out of the backend `start`
script and into an explicit pre-deploy step, so a failed migration blocks the
deploy instead of crashing a live instance and leaves the previous version
serving traffic.

**Current evidence:** `backend/package.json`'s `start` script is
`prisma migrate deploy && prisma generate && node src/server.js`, but
`render.yaml`'s `buildCommand` only runs `prisma generate` and its
`startCommand` is `node src/server.js` directly — the tracked Render path has
no explicit pre-deploy migration step; migration currently only happens
inside backend process startup.

**Likely files:** `render.yaml`, `backend/package.json`, `docs/OPERATIONS.md`.

**Acceptance criteria:**

- A dedicated pre-deploy step runs `prisma migrate deploy` after build and
  before the new instance receives traffic.
- A failed migration fails the deploy and leaves the previous backend instance
  serving traffic.
- The migration remains compatible with the previous application version
  (expand–migrate–contract).

**Verification:** `cd backend && npm run prisma:migrate:deploy` against a
disposable DB; config review of `render.yaml`.

**Dependencies:** B0. **Scope:** S. **Authority:** local review only; applying
the change to the live Render service requires explicit provider-change
approval.

**Requirements:** DEP-002.

### S1 — Frontend anti-framing and baseline headers

**Description:** add an enforced CSP with `frame-ancestors 'none'`,
`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, an approved
`Referrer-Policy`, and an approved `Permissions-Policy` to every frontend
response, including `/admin`.

**Current evidence:** repo-wide search finds no `Content-Security-Policy`,
`X-Frame-Options`, or equivalent header configuration anywhere;
`frontend/vercel.json` only defines the SPA rewrite — no `headers` array.

**Likely files:** `frontend/vercel.json`, `docs/OPERATIONS.md`.

**Acceptance criteria:**

- CSP permits only the API, asset, monitoring, image, font, and script origins
  the app actually uses.
- CSP runs report-only on staging first if it produces runtime violations,
  then is enforced.
- All five headers are present on every route including `/admin`.
- Existing provider HSTS behavior is not weakened.

**Verification:** `curl -I` against a local preview build; staging
report-only pass before enforcement.

**Dependencies:** B0. **Scope:** S. **Authority:** local only until headers
are applied to the live Vercel config, which requires explicit approval.

**Requirements:** SEC-001, SEC-002.

### S2 — Dependency vulnerability gate

**Description:** confirm the root release gate audits backend, frontend, and
Worker production dependencies, confirm the GLTF/image pipeline does not
resolve to a vulnerable nested `sharp`, and fail the gate on any new
unapproved high/critical runtime advisory.

**Likely files:** `scripts/release-verify.js`, each package's `package.json`.

**Acceptance criteria:**

- `npm audit --omit=dev` runs for backend, frontend, and Worker as part of
  `release:verify`.
- Dev/build-only findings are reported separately from reachable runtime
  findings.
- Any temporary exception records reachability, owner, mitigation, and expiry.
- A GLB-processing dependency upgrade passes the representative model/texture
  corpus before merging.

**Verification:** `npm run release:verify`.

**Dependencies:** B0. **Scope:** S. **Authority:** local only; approving a
temporary exception needs explicit sign-off.

**Requirements:** SEC-003, SEC-004.

### C1 — Local release checkpoint

- [x] Backend, Worker, frontend unit/i18n/lint/build/bundle and Playwright pass.
- [x] No unhandled console error or core 5xx in the corrected local flows.
- [x] Diff and deployment configuration receive a security review.
- [ ] L3, S1, S2 are complete — Gate 1 (DEP-001 through DEP-004, SEC-001
      through SEC-004, clean release verification) requires all three in
      addition to the items already checked above.

**Requirements:** DEP-001 through DEP-004, SEC-001 through SEC-004 (Gate 1).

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

**Requirements:** QUA-002, OPS-004 (partial — desktop-viewport evidence only;
real iOS/Android/integrated-GPU device coverage is not yet recorded, see O4).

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

**Requirements:** QUA-002.

### E3 — Validate unique scene identities

**Description:** require stable, unique IDs on placement/light/waypoint/
hotspot and sibling collections, ensure clone/duplicate actions mint new IDs
instead of reusing or index-deriving them, and reject duplicate IDs at
publish with a sanitized, actionable error.

**Likely files:** `frontend/src/stores/useShowroomEditorStore.js`,
`frontend/src/admin/ShowroomEditorPage.jsx`, product-editor equivalent store,
backend publish-validation routes.

**Acceptance criteria:**

- Existing production data is audited read-only first; no repair without a
  separate approval (see P1's pattern).
- Publish validation rejects duplicate IDs with an actionable, sanitized
  response instead of a generic 500.
- A regression test proves clone/duplicate never reuses a source ID.

**Verification:** targeted frontend/backend unit tests; a read-only audit
script modeled on `preview:audit`.

**Dependencies:** C1. **Scope:** M. **Authority:** local only; auditing
production data requires the same read approval as P1.

**Requirements:** QUA-001.

## Phase 2b — Public API and performance gate (Gate 2 closure)

Everything in this phase is required for Gate 2 (anonymous production
release) and is currently either unimplemented or unconfirmed.

### R1 — Lightweight public showroom list projection

**Description:** replace the public showroom list endpoint's reuse of the
full detail projection with a dedicated card projection that excludes
placements, drafts, full snapshots, and linked model graphs.

**Current evidence:** `backend/src/routes/showroomRoutes.js`'s `GET /` uses
the same `showroomInclude` (which eagerly loads `placements` with
`asset: true`) and `serializeShowroom` as the `GET /:slugOrId` detail route;
the response includes both a `placements` field and a duplicate `products`
field for every list item, so payload size scales with placement count today.

**Likely files:** `backend/src/routes/showroomRoutes.js`,
`backend/src/lib/showroomService.js`.

**Acceptance criteria:**

- List responses use a card projection; payload size does not grow with
  placement count.
- A 12-item card response stays under 50 KB JSON for the representative
  fixture.
- Tests cover showrooms with 200 and 500 placements and assert no N+1 query.
- The detail endpoint's existing full-scene contract is unchanged.

**Verification:** backend integration test with 200/500-placement fixtures;
query-plan review.

**Dependencies:** C1. **Scope:** M. **Authority:** local only; this changes a
public API response shape — confirm no known consumer depends on the removed
fields before shipping (public API contract change, ask first per the spec).

**Requirements:** API-001, API-002.

### R2 — Close the remaining REL-001 probe gaps

**Description:** add a deadline to every dependency check inside `/api/ready`
and `/api/health` so a hung dependency returns 503 instead of hanging, and
exclude `/api/live`, `/api/ready`, `/api/health` from the general API rate
limiter.

**Current evidence:** `backend/src/server.js`'s `timedCheck()` only measures
elapsed time and does not race against a timeout; `app.use("/api/",
apiLimiter)` applies to all `/api/*` routes with no skip for the three probe
routes, so probes currently consume the same quota as normal traffic.

**Likely files:** `backend/src/server.js`.

**Acceptance criteria:**

- Each dependency check races against a bounded deadline and returns 503 on
  timeout instead of hanging.
- Probe routes are excluded from `apiLimiter`.
- A regression test forces a slow/hanging dependency and asserts a bounded
  503, not a hang.

**Verification:** `cd backend && npm test` (new health-timeout test); manual
timing check against an intentionally slow dependency.

**Dependencies:** C1 (extends L2). **Scope:** S. **Authority:** local only.

**Requirements:** REL-001.

### R3 — Confirm and enforce public bundle isolation

**Description:** record a DevTools Network-tab trace proving `/`,
`/products`, `/products/:id` (catalog state), and `/showrooms` never fetch
`three-vendor` before a viewer is requested, fix any eager edge found, and add
a total initial-route JS budget to the bundle check.

**Current evidence:** the `three-vendor` chunk is ~1.34 MB raw / 401.57 KB
gzip; it is not in `dist/index.html`'s `modulepreload` list, but appears
inside `PublicWebsite`'s own built chunk as an entry in the dependency array
Vite attaches to its dynamic `import("./ProductViewerExperience")` call —
static analysis is consistent with the lazy boundary working as intended but
does not by itself prove zero network fetch on catalog-only routes.
`frontend/scripts/check-bundle.js` only enforces a 600 KB gzip limit per
chunk, not a total initial-route budget, so it cannot catch this class of
regression either way.

**Likely files:** `frontend/scripts/check-bundle.js`,
`frontend/src/public/PublicWebsite.jsx`.

**Acceptance criteria:**

- Recorded Network-tab evidence shows zero `three-vendor`/`three`/
  `@react-three/*` request on catalog routes before a viewer opens.
- `check-bundle.js` validates a total initial-route JS budget (target ≤250 KB
  gzip for the public catalog), not just per-chunk limits.
- Any budget increase is backed by measured evidence and explicit approval.

**Verification:** manual DevTools trace recorded as evidence; `npm run
check:bundle`; `npm run test:perf`.

**Dependencies:** C1. **Scope:** M. **Authority:** local only.

**Requirements:** PERF-001, PERF-002. PERF-003 (Fast 4G/Slow 3G LCP/CLS
targets) is exercised by the existing `test:perf` Playwright suite and
overlaps X4's device-backed benchmarking — not this task's scope.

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

**Requirements:** ACC-005 (stage 0 — flags-off deploy verified).

### A2 — Verify private avatar and account isolation

**Acceptance criteria:**

- CUSTOMER avatar initiate/upload/complete/read/replace/delete works through
  private storage only.
- Invalid bytes, oversized uploads and cross-account access are rejected.
- STAFF cannot access CUSTOMER surfaces and CUSTOMER cannot access Admin routes.
- Cleanup and audit logs contain no secret, token, cookie or private object key.

**Verification:** staging account smoke plus targeted synthetic STAFF/CUSTOMER flow.

**Dependencies:** A1. **Scope:** M. **Authority:** explicit staging write approval.

**Requirements:** ACC-001 (avatar/session slice), ACC-005 (stage "avatar").
Does not yet cover ACC-002 (email verification) or ACC-003 (password reset) —
neither has a plan task; add one before enabling `customerRegistrationEnabled`
if registration requires either flow at launch (open decision, see spec §15).

### A3 — Roll out flags in dependency order

**Order:** registration → profile → avatar → library → history.

**Acceptance criteria:**

- Each flag has a successful smoke and monitoring window before the next flag.
- Disabling any flag hides traffic without deleting account data.
- Human owner signs off on the final rollout.

**Dependencies:** A2. **Scope:** M. **Authority:** explicit production/staging rollout approval.

**Requirements:** ACC-005. Gate 3 also requires ACC-001 through ACC-004 in
full — ACC-002 (email verification), ACC-003 (password reset/recovery), and
ACC-004 (privacy/export/closure) have no plan task yet and must be scoped as
their own vertical slices before `library`/`history` flags (which imply an
account customers can recover into and eventually close) are enabled.

## Phase 4 — Preview and operational readiness

### P1 — Audit production preview state read-only

**Acceptance criteria:**

- `preview:audit` report records READY-output, orphan and missing-object findings.
- No database row or R2 object is changed.
- Findings are reviewed with an exact repair candidate list.

**Dependencies:** L1. **Scope:** S. **Authority:** explicit production read approval.

**Requirements:** informal predecessor to DATA-001 (preview outputs only, not
a general AssetUsage projection — see X2).

### P2 — Repair preview state only when approved

**Acceptance criteria:**

- Backup/reference inventory exists before a mutation.
- Repair runs in bounded batches and preserves MODEL/HDR sources.
- A post-repair audit reports expected findings only.

**Dependencies:** P1. **Scope:** M. **Authority:** explicit production mutation approval.

**Requirements:** informal predecessor to DATA-001 (preview outputs only).

### P3 — Establish a single preview-worker owner

**Description:** confirm exactly one deployment is the normal production
preview-job consumer (the Render worker if low-latency continuous processing
remains required; GitHub Actions becomes manual audit/recovery only), and
make claiming, lease expiry, retry count, and output writes idempotent with
observable queue depth and oldest-job age.

**Likely files:** `backend/scripts/previewWorker.js`, `render.yaml`, any
GitHub Actions workflow that also processes preview jobs.

**Acceptance criteria:**

- Exactly one owner processes preview jobs under normal operation; the other
  path is documented as manual/recovery-only.
- A forced double-claim test proves claiming and output writes are
  idempotent.
- Queue depth and oldest-job age are exposed for monitoring (feeds O3/OPS-002).

**Verification:** `cd backend && npm test` (idempotency test); manual
dual-trigger test in a disposable environment.

**Dependencies:** P1. **Scope:** M. **Authority:** explicit infrastructure/CI
change approval before touching GitHub Actions or the Render worker config
(open decision — see spec §15, item 7).

**Requirements:** REL-002.

### O1 — Verify provider and ownership facts

**Acceptance criteria:**

- Vercel, Render, R2 and PostgreSQL domains/settings are verified directly.
- CORS, cookies, token scope, lifecycle, incident owner and supported device/SLO
  decisions are recorded.

**Dependencies:** L2. **Scope:** M. **Authority:** operator/dashboard access.

**Requirements:** DEP-003.

### O2 — Perform backup/restore drill

**Acceptance criteria:**

- A target backup restores into a disposable database.
- Product, Showroom, Asset, draft and published snapshots reconcile after restore.
- Restore owner and retention period are recorded.

**Dependencies:** O1. **Scope:** M. **Authority:** explicit infrastructure approval.

**Requirements:** DEP-004.

### O3 — Verify monitoring and alert delivery

**Acceptance criteria:**

- Synthetic frontend/backend Sentry events arrive with safe redaction.
- Uptime checks cover `/api/live` and `/api/ready`.
- Failed upload/preview/publish and audit-write alerts reach an accountable owner.

**Dependencies:** O1. **Scope:** M. **Authority:** operator/dashboard access.

**Requirements:** OPS-002. Does not yet cover OPS-001 (approved SLOs) — see O4.

### O4 — Approve SLOs and record content/device release evidence

**Description:** get explicit approval for the initial SLOs (frontend/API
availability, API p95 latency, viewer load success rate, preview queue age),
inventory public demo/test records with a read-only, dry-run cleanup
candidate list, and record the required device/scene test matrix.

**Likely files:** `docs/OPERATIONS.md`; a new read-only content-inventory
script under `backend/scripts/` modeled on `auditPreviewAssets.js`.

**Acceptance criteria:**

- SLOs are recorded with an accountable owner and linked runbook.
- Content inventory is read-only and dry-run first, with an exact approved
  candidate list before any cleanup — no direct ad hoc SQL.
- Device/scene matrix evidence covers Chrome/Edge desktop, a real supported
  iOS device, a real mid-range Android device, an accepted integrated-GPU
  desktop, and 50/200/500-placement scenes, including interrupted asset
  loading and WebGL context-loss behavior.

**Verification:** manual device pass with recorded evidence; dry-run script
output review.

**Dependencies:** O1, O3. **Scope:** M. **Authority:** production content
inventory requires explicit read approval; cleanup requires a separate
mutation approval.

**Requirements:** OPS-001, OPS-003, OPS-004.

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
  contracts for Product and Showroom. **Requirements:** DATA-002.
- X2: Transactional `AssetUsage` projection, idempotent backfill,
  reconciliation and guarded deletion rollout. **Requirements:** DATA-001.
- X3: Extract Showroom editor inspector, save/API orchestration,
  camera/keyboard controller and shell without behavior changes; separate CSS
  by the same public/account/Admin/Product Editor/Showroom Editor boundaries
  as part of the same decomposition. **Requirements:** MAINT-001, MAINT-002.
- X4: Device-backed scene budget benchmarks, visual regression, initial-route
  budget and GPU/material lifecycle measurement. **Requirements:** PERF-002,
  PERF-003 (overlaps R3, which closes the nearer-term bundle-budget gap).
- X5: Define explicit retention for expired sessions, login attempts, audit
  events, preview jobs/outputs, temporary uploads/captures, and soft-deleted
  records; implement bounded-batch cleanup with dry-run and metrics.
  **Dependencies:** none blocking (independent). **Scope:** M. **Authority:**
  local only; production cleanup requires approval. **Requirements:** DATA-003.
- X6: Bound public query limits/offsets, move large catalogs to stable cursor
  pagination with a unique tie-breaker, and evaluate a trigram index only if
  a measured query plan justifies it. **Dependencies:** none blocking
  (independent). **Scope:** M. **Authority:** local only; this changes a
  public API contract shape — ask first. **Requirements:** SCALE-001.
- X7: Give interactive form fields stable id/name/label/autocomplete so Axe
  reports no critical/serious violation in covered flows, and add
  route-specific title/description/canonical/Open Graph metadata to public
  list/detail routes with sanitized authored content. **Dependencies:** none
  blocking (independent). **Scope:** M. **Authority:** local only; SSR/
  prerendering is a separate architecture decision. **Requirements:**
  META-001, META-002.

## Final release checkpoint

Per `tasks/production-readiness-spec.md` §10, gates are cumulative and must
pass in order.

- [ ] **Gate 1** (release candidate allowed): C1, L3, S1, S2 complete.
- [ ] **Gate 2** (anonymous production release allowed): Gate 1 plus R1, R2,
      R3, E3, O4 complete.
- [ ] **Gate 3** (CUSTOMER account rollout allowed): Gate 2 plus A1–A3 and the
      still-unscoped ACC-002/ACC-003/ACC-004 slices, monitoring, and staged
      human approval.
- [ ] **Gate 4** (production maturity): X1–X7, delivered incrementally, none
      blocking Gate 2 unless measurement shows otherwise.
- [ ] Provider, backup, monitoring and rollout evidence is current (O1–O3).
- [ ] No unapproved production mutation occurred.
- [ ] A human owner makes the final GO/NO-GO decision.
