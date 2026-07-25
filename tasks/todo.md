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
- [x] C1 Run full local release gate and review the corrected deployment diff.

## Phase 2 — Showroom Editor closure

- [x] E1 Run functional/accessibility matrix at 1280×720 and 1440×900 (load, selection, keyboard, save/reload, controlled publish/public-view, thumbnail fallback and axe all verified against local dev data; zero unapproved production content touched).
- [x] E1 Capture screenshots and verify publish/public-view plus thumbnail fallback without changing unapproved content.
- [x] E2 Run Lighthouse Accessibility and inspect console/network.
- [x] E2 Classify remaining Three.js warnings as upstream/compiler diagnostics.

## Phase 3 — CUSTOMER Account staging

- [x] A1 Obtain approval to deploy staging with five account flags explicitly false.
- [x] A1 Verify STAFF regression and disabled capability contract.
- [!] A2 Obtain approval for staging avatar write/read/delete smoke.
- [ ] A2 Verify private avatar storage, cleanup and STAFF/CUSTOMER isolation.
- [!] A3 Obtain rollout approval for each account flag.
- [ ] A3 Enable registration → profile → avatar → library → history with a monitoring window per step.

## Phase 4 — Preview and operations

- [!] P1 Obtain a production database/read context for the full read-only preview audit; the local audit and cleanup dry-run found zero candidates.
- [ ] P1 Record production preview audit findings and exact repair candidates.
- [!] P2 Await P1 findings and a backup/reference inventory before any production repair.
- [~] O1 Verify provider domains, CORS, lifecycle, ownership, SLO and device matrix (Render/R2/Worker partially verified; Vercel, PostgreSQL retention and owner decisions remain).
- [!] O2 Obtain infrastructure approval for backup/restore drill.
- [ ] O2 Restore to disposable DB and reconcile core content records.
- [!] O3 Configure or provide access to Sentry/uptime alert destinations; Render currently has no `SENTRY_*` variables and no routing health path configured.

## Phase 5 — Guided Tour migration (deferred by owner)

- [ ] G1 Re-audit local/staging legacy-tour inventory.
- [ ] G1 Resolve or exempt every class-C/D record.
- [ ] G2 Instrument new/adapter/legacy runtime-path counts.
- [ ] G2 Canary approved products across required device/input/load scenarios.
- [!] G3 Obtain product approval before default switch and legacy removal proposal.
- [ ] G3 Observe zero legacy usage before planning reversible removal.

## Phase 6 — Separate architecture projects (deferred by owner)

- [ ] X1 Plan and implement snapshot schemaVersion/normalization as a vertical slice.
- [ ] X2 Plan and implement AssetUsage projection as a vertical slice.
- [ ] X3 Decompose Showroom Editor without behavior changes.
- [ ] X4 Establish device-backed performance and visual-regression evidence.

## Final gate

- [x] Local release gate is green.
- [ ] Approved staging/production evidence is recorded.
- [ ] Human owner makes GO/NO-GO.
