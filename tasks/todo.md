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
- [ ] L3 Move `prisma migrate deploy` into an explicit pre-deploy step ahead of `render.yaml`'s `startCommand` (DEP-002).
- [ ] S1 Add enforced CSP (`frame-ancestors 'none'`), `X-Frame-Options`, and the remaining baseline headers to the frontend (SEC-001, SEC-002).
- [ ] S2 Confirm `release:verify` audits backend/frontend/Worker production dependencies and fails on new high/critical advisories (SEC-003, SEC-004).
- [x] C1 Run full local release gate and review the corrected deployment diff.
- [!] C1 Gate 1 needs L3, S1, S2 closed before it can be called clean against the spec.

## Phase 2 — Showroom Editor closure

- [x] E1 Run functional/accessibility matrix at 1280×720 and 1440×900 (load, selection, keyboard, save/reload, controlled publish/public-view, thumbnail fallback and axe all verified against local dev data; zero unapproved production content touched).
- [x] E1 Capture screenshots and verify publish/public-view plus thumbnail fallback without changing unapproved content.
- [x] E2 Run Lighthouse Accessibility and inspect console/network.
- [x] E2 Classify remaining Three.js warnings as upstream/compiler diagnostics.
- [ ] E3 Audit production scene collections read-only for duplicate IDs; add publish-time duplicate rejection and a clone/duplicate regression test (QUA-001).

## Phase 2b — Public API and performance gate

- [ ] R1 Replace the public showroom list's reuse of `showroomInclude`/`serializeShowroom` with a dedicated card projection; add 200/500-placement payload tests (API-001, API-002).
- [ ] R2 Add a deadline to `/api/ready` and `/api/health` dependency checks and exclude probe routes from `apiLimiter` (REL-001).
- [ ] R3 Record a Network-tab trace confirming no `three-vendor` fetch on catalog routes before a viewer opens, then add a total initial-route budget to `check-bundle.js` (PERF-001, PERF-002).

## Phase 3 — CUSTOMER Account staging

- [x] A1 Obtain approval to deploy staging with five account flags explicitly false.
- [x] A1 Verify STAFF regression and disabled capability contract.
- [!] A2 Obtain approval for staging avatar write/read/delete smoke.
- [ ] A2 Verify private avatar storage, cleanup and STAFF/CUSTOMER isolation.
- [ ] Scope ACC-002 (email verification) and ACC-003 (password reset) as their own vertical slices — no plan task exists yet; required before `registration` can be trusted at Gate 3 if either flow ships at launch.
- [ ] Scope ACC-004 (privacy/export/account closure) as its own vertical slice — no plan task exists yet; required before `history`/`library` retain data long enough to matter.
- [!] A3 Obtain rollout approval for each account flag.
- [ ] A3 Enable registration → profile → avatar → library → history with a monitoring window per step.

## Phase 4 — Preview and operations

- [!] P1 Obtain a production database/read context for the full read-only preview audit; the local audit and cleanup dry-run found zero candidates.
- [ ] P1 Record production preview audit findings and exact repair candidates.
- [!] P2 Await P1 findings and a backup/reference inventory before any production repair.
- [ ] P3 Confirm single preview-worker owner, make claim/output writes idempotent, expose queue depth and oldest-job age (REL-002).
- [~] O1 Verify provider domains, CORS, lifecycle, ownership, SLO and device matrix (Render/R2/Worker partially verified; Vercel, PostgreSQL retention and owner decisions remain).
- [!] O2 Obtain infrastructure approval for backup/restore drill.
- [ ] O2 Restore to disposable DB and reconcile core content records.
- [!] O3 Configure or provide access to Sentry/uptime alert destinations; Render currently has no `SENTRY_*` variables and no routing health path configured.
- [ ] O4 Get explicit sign-off on initial SLOs (OPS-001); inventory public demo/test content read-only with dry-run (OPS-003); record Chrome/Edge/real-iOS/real-Android/integrated-GPU/50-200-500-placement evidence (OPS-004).

## Phase 5 — Guided Tour migration (deferred by owner)

- [ ] G1 Re-audit local/staging legacy-tour inventory.
- [ ] G1 Resolve or exempt every class-C/D record.
- [ ] G2 Instrument new/adapter/legacy runtime-path counts.
- [ ] G2 Canary approved products across required device/input/load scenarios.
- [!] G3 Obtain product approval before default switch and legacy removal proposal.
- [ ] G3 Observe zero legacy usage before planning reversible removal.

## Phase 6 — Separate architecture projects (deferred by owner)

- [ ] X1 Plan and implement snapshot schemaVersion/normalization as a vertical slice (DATA-002).
- [ ] X2 Plan and implement AssetUsage projection as a vertical slice (DATA-001).
- [ ] X3 Decompose Showroom Editor without behavior changes; fold in CSS-ownership separation (MAINT-001, MAINT-002).
- [ ] X4 Establish device-backed performance and visual-regression evidence (PERF-002, PERF-003).
- [ ] X5 Define and implement bounded-batch retention cleanup with dry-run and metrics (DATA-003).
- [ ] X6 Move large public catalogs to cursor pagination with a unique tie-breaker (SCALE-001).
- [ ] X7 Add stable form id/name/label/autocomplete and route metadata/Open Graph tags (META-001, META-002).

## Final gate

Gates are cumulative — see `tasks/plan.md`'s Final release checkpoint.

- [x] Gate 1 code items from before this spec (C1) are green; L3/S1/S2 remain.
- [ ] Gate 1 fully closed (L3, S1, S2 added).
- [ ] Gate 2 closed (R1, R2, R3, E3, O4).
- [ ] Gate 3 closed (A1–A3 plus newly-scoped ACC-002/003/004 slices).
- [ ] Gate 4 items (X1–X7) delivered incrementally, tracked but not blocking.
- [ ] Approved staging/production evidence is recorded.
- [ ] Human owner makes GO/NO-GO.
