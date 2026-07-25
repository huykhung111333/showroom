# Production Readiness Execution Plan

Authoritative requirements: `tasks/production-readiness-spec.md`.

This file defines implementation order, task boundaries, likely files, and
verification. `tasks/todo.md` is the only current status tracker. Historical
completion narratives do not belong in either file.

## Authority and scope

- The spec controls what must be true.
- This plan controls implementation order and verification checkpoints.
- The todo controls only current completion state.
- Existing non-spec work remains preserved in Git history and `docs/ROADMAP.md`.
- No external write, deploy, migration, provider change, account-flag change,
  production repair, or cleanup is authorized by this plan.

## Existing evidence carried forward

- A previous local `npm run release:verify` completed successfully, including 66
  Playwright tests. It must be rerun on the clean implementation baseline.
- Staging A1 previously demonstrated an isolated staging database, all five
  account flags false, STAFF session/CSRF behavior, public API readiness, and
  commit `71fafbba`. This is historical evidence only and must be revalidated
  before a future rollout.
- The public bundle trace found `use-sync-external-store` shared by
  `react-i18next` and the R3F/Zustand viewer stack; manual chunk ownership had
  created an eager `PublicWebsite` -> `three-vendor` edge. The shared package is
  now owned by `react-vendor`, and the build manifest gate protects the split.

## Decision ownership

The user is the temporary decision owner until a named operator is recorded.
Unresolved decisions block only the affected task:

| Decision | Blocks |
| --- | --- |
| RPO, RTO, backup retention, restore owner | G4-02 |
| Availability/API/viewer/queue SLOs and incident owner | G4-04, G4-05 |
| Transactional email provider | G3-02, G3-03 |
| Account export and closure policy | G3-04 |
| Retention periods | G4-03 |
| Supported browser/device matrix | G4-06 |
| Production preview-worker owner | G2-09 |
| Organic-search/SSR priority | G5-05 |

## Dependency graph

```text
G0 baseline
  ├─ G1 deployment/security
  │    ├─ G2 public performance/API/reliability
  │    │    ├─ G3 account readiness
  │    │    └─ G4 data/operations/scale
  │    └─ G4 provider/restore/monitoring
  └─ G5 maintainability/metadata

G0 → CP0 → G1 → CP1 → G2 → CP2
CP2 + account decisions → G3 → CP3
CP1 + provider decisions → G4 → CP4
CP2 → G5 → CP5
CP3 + CP4 + CP5 → final human GO/NO-GO
```

Tasks are sized so one focused implementation slice touches no more than five
files unless a later review explicitly splits or approves a larger scope.

## Gate 0 — Approved implementation baseline

### G0-01 — Approve and freeze the requirements

**Requirements:** Gate 0.

**Acceptance:**

- The user approves the spec as the requirements source of truth.
- Open decisions have an owner.
- No implementation weakens a requirement without updating the spec first.

**Verify:** spec status and authority sections are present.

**Files:** `tasks/production-readiness-spec.md`. **Scope:** XS.

### G0-02 — Re-baseline execution trackers

**Requirements:** Gate 0.

**Acceptance:**

- Every implementation task references spec requirement IDs.
- Plan, todo, and spec responsibilities do not overlap.
- Previous staging evidence is retained as evidence, not treated as current
  deployment truth.

**Verify:** compare the task matrix with the spec traceability table.

**Files:** `tasks/plan.md`, `tasks/todo.md`. **Scope:** S.

### G0-03 — Isolate the implementation worktree

**Requirements:** DEP-001.

**Acceptance:**

- `codex/production-readiness` has its own worktree.
- Existing account/admin changes remain on the original worktree.
- The implementation worktree has a clean Git status before code changes.

**Verify:** `git worktree list`, `git status --short`.

**Files:** Git metadata only. **Scope:** XS.

### G0-04 — Verify the clean baseline

**Requirements:** DEP-001.

**Acceptance:**

- The implementation worktree points at one immutable commit.
- The root release gate passes using a disposable local database.
- Generated build/test output remains ignored.

**Verify:** `npm run release:verify`.

**Dependencies:** G0-01 through G0-03. **Scope:** S.

### Checkpoint CP0

- Gate 0 tasks are complete.
- Worktree is clean.
- No runtime or provider mutation has occurred.

## Gate 1 — Deployment and security

| Task | Requirements | Deliverable and acceptance | Likely files | Verification | Depends | Scope |
| --- | --- | --- | --- | --- | --- | --- |
| G1-01 Migration command split | DEP-002 | Separate server startup from migration; local scripts retain explicit migration entry point | `backend/package.json`, backend script test | backend focused test | CP0 | S |
| G1-02 Render pre-deploy migration | DEP-002 | Tracked Render config migrates before start; failure blocks new deployment | `render.yaml`, config test, `docs/OPERATIONS.md` | config test; release gate | G1-01 | M |
| G1-03 Frontend anti-framing | SEC-001 | CSP `frame-ancestors 'none'` and XFO DENY apply to every route | `frontend/vercel.json`, header test | build; header assertions | CP0 | S |
| G1-04 Baseline frontend headers | SEC-002 | nosniff, referrer, permissions policy added without weakening HSTS | `frontend/vercel.json`, header test | build; header assertions | G1-03 | S |
| G1-05 Dependency reachability inventory | SEC-003 | Runtime/dev advisories classified with owner and expiry for exceptions | package manifests/locks, audit report test fixture | three package audits | CP0 | M |
| G1-06 GLTF dependency remediation | SEC-003 | Reachable high/critical removed; representative GLB corpus unchanged | `backend/package.json`, lockfile, GLB tests | backend tests; runtime audit | G1-05 | M |
| G1-07 Release audit gate | SEC-004 | Root gate blocks new unapproved runtime high/critical advisories | `scripts/release-verify.js`, audit helper/test | helper test; release gate | G1-05 | M |

### Checkpoint CP1

- Migration failure blocks deployment.
- Frontend headers pass automated assertions.
- Runtime high/critical dependencies are absent or explicitly approved.
- Root release gate passes.

## Gate 2 — Public performance, API, and reliability

| Task | Requirements | Deliverable and acceptance | Likely files | Verification | Depends | Scope |
| --- | --- | --- | --- | --- | --- | --- |
| G2-01 Trace public Three.js edge | PERF-001 | Identify the exact static/shared edge causing `PublicWebsite` to depend on `three-vendor`; add failing regression first | Vite config, bundle test | build dependency assertion | CP1 | M |
| G2-02 Remove public Three.js edge | PERF-001 | Catalog/list/detail routes do not request Three/R3F/Drei before viewer entry | affected shared module, route module, E2E test | build; public-route E2E | G2-01 | M |
| G2-03 Initial-route budget | PERF-002 | Bundle gate measures route dependency totals and enforces approved budget | bundle checker, checker tests, package script | `npm run check:bundle` | G2-02 | M |
| G2-04 Performance evidence | PERF-003 | Record Fast 4G/Slow 3G LCP and CLS against agreed profiles | performance spec/test, operations doc | `npm run test:perf`; browser trace | G2-03 | M |
| G2-05 Showroom card projection | API-001 | List query/serializer returns only card fields and never scene placements/drafts | route, service, response schema, backend test | backend focused tests | CP1 | M |
| G2-06 Showroom payload budget | API-002 | 12 cards remain below 50 KB with 200/500-placement fixtures; no N+1 | backend payload/perf test, fixture helper | backend focused tests | G2-05 | S |
| G2-07 Scene identity validation | QUA-001 | Required unique IDs; clone generates new ID; publish rejects duplicates | normalizer, publish validator, client helper, tests | frontend/backend focused tests | CP1 | M |
| G2-08 Clean-console gate | QUA-002 | Unexpected console error, page error, or core 5xx fails Playwright | Playwright helper/config, smoke test | intentional failure fixture; E2E CI | G2-07 | M |
| G2-09 Bounded health probes | REL-001 | probes bypass user quota; dependency checks timeout and sanitize 503 | `backend/src/server.js`, health helper/test | backend focused tests | CP1 | M |
| G2-10 Preview-worker ownership | REL-002 | one normal production consumer; manual recovery path remains idempotent | `render.yaml`, workflow, worker config/test, operations doc | config review; worker tests | decision | M |

### Checkpoint CP2

- Public non-viewer routes do not load Three.js.
- Public list payload is independent of placement count.
- Browser tests are clean-console enforced.
- Health probes are bounded and quota-independent.
- Exactly one preview worker is designated for normal production consumption.

## Gate 3 — CUSTOMER account readiness

| Task | Requirements | Deliverable and acceptance | Likely files | Verification | Depends | Scope |
| --- | --- | --- | --- | --- | --- | --- |
| G3-01 Account E2E in CI | ACC-001 | Flag-off, auth, CSRF, profile/library and account-type isolation run in CI | frontend package script, account E2E, fixtures | `npm run test:e2e:ci` | CP2 | M |
| G3-02 Email verification backend | ACC-002 | hashed one-use expiring tokens, anti-enumeration, rate limit, audit | Prisma schema/migration, route/service, tests | backend focused tests | email decision | M |
| G3-03 Password recovery | ACC-003 | secure reset token and successful reset revokes sessions | auth service/route, validation, tests | backend focused tests | G3-02 | M |
| G3-04 Privacy contract | ACC-004 | export/closure behavior and retained-audit policy defined and tested | profile service/route, tests, canonical docs | backend tests; policy review | privacy decision | M |
| G3-05 Flag dependency rollout | ACC-005 | registration → profile → avatar → library → history with rollback window | feature config, staging smoke, operations doc | staging account smoke | G3-01 through G3-04 | M |

### Checkpoint CP3

- Account E2E is part of the root gate.
- Verification, recovery, and privacy contracts are complete.
- All flags remain off until separately approved staging and production windows.

## Gate 4 — Data, scale, and operations

| Task | Requirements | Deliverable and acceptance | Likely files | Verification | Depends | Scope |
| --- | --- | --- | --- | --- | --- | --- |
| G4-01 Provider inventory | DEP-003 | domains, CORS, lifecycle, env presence, health paths verified directly | operations doc, read-only script/checklist | approved provider read | owner/access | S |
| G4-02 Restore drill | DEP-004 | backup restored to disposable DB; core records reconcile; RPO/RTO recorded | restore/reconcile script, operations doc | disposable restore smoke | RPO/RTO decision | M |
| G4-03 Retention jobs | DATA-003 | approved retention and bounded dry-run/apply cleanup per data class | cleanup service/script, tests, operations doc | focused tests; dry-run | retention decision | M |
| G4-04 SLO definitions | OPS-001 | availability, latency, viewer success and queue age targets approved | `docs/DECISIONS.md`, operations doc | human review | SLO decision | S |
| G4-05 Monitoring delivery | OPS-002 | frequent uptime and regression alerts reach named owner with runbook | health workflow/config, operations doc, test script | alert game-day | G4-04 | M |
| G4-06 Content/device release matrix | OPS-003, OPS-004 | approved cleanup candidates and physical-device/50–500 placement evidence | audit script/test, performance test, operations doc | dry-run; browser/device matrix | device decision | M |
| G4-07 AssetUsage schema slice | DATA-001 | relation-safe projection added without changing delete guard yet | Prisma schema/migration, projection service, tests | backend tests; migration verify | CP1 | M |
| G4-08 AssetUsage backfill/cutover | DATA-001 | idempotent backfill/reconciliation; guarded delete uses projection after parity | backfill script, asset service, tests, operations doc | dry-run; backend tests | G4-07 | M |
| G4-09 Snapshot version readers | DATA-002 | Product/Showroom readers normalize current and previous versions | normalizers, tests | frontend/backend focused tests | CP1 | M |
| G4-10 Snapshot writer/migration | DATA-002 | writers emit current version; migration is idempotent and dry-runnable | writer services, migration script, tests, operations doc | round-trip tests; dry-run | G4-09 | M |
| G4-11 Cursor contract | SCALE-001 | bounded offset and stable cursor with unique tie-breaker | query schema/service, route, tests | backend pagination tests | G2-05 | M |
| G4-12 Search index evidence | SCALE-001 | measured query plan justifies and verifies any trigram/composite index | Prisma migration, query benchmark/test | `EXPLAIN ANALYZE`; migration verify | G4-11 | S |

### Checkpoint CP4

- Provider, restore, retention, monitoring, and incident evidence is current.
- Asset and snapshot migrations are additive and reversible at application level.
- Pagination meets the approved scale target.

## Gate 5 — Maintainability and metadata

| Task | Requirements | Deliverable and acceptance | Likely files | Verification | Depends | Scope |
| --- | --- | --- | --- | --- | --- | --- |
| G5-01 Editor characterization | MAINT-001 | tests freeze current inspector/tree/save/input behavior before extraction | editor unit/E2E tests | focused tests | CP2 | M |
| G5-02 Editor capability extraction | MAINT-001 | extract one capability per commit with no behavior/API change | editor page, extracted module, tests | focused tests; E2E | G5-01 | M |
| G5-03 CSS ownership slices | MAINT-002 | split one existing surface at a time while preserving tokens/viewports | source CSS, target CSS, style tests | lint; build; screenshots | CP2 | M |
| G5-04 Form semantics | META-001 | stable id/name/label/autocomplete; no serious axe finding | form components, tests | unit/E2E axe | CP2 | M |
| G5-05 Route metadata | META-002 | title, description, canonical and safe OG data per public route | metadata helper, public routes, tests | unit/E2E DOM assertions | SEO decision | M |

### Checkpoint CP5

- Editor refactors retain behavior and performance.
- CSS ownership is clearer without a broad redesign.
- Forms and public route metadata meet their acceptance criteria.

## Final release checkpoint

- CP0 through all in-scope approved checkpoints are complete.
- `npm run release:verify` passes from a clean release commit.
- Staging smoke and rollback evidence are current.
- Provider state is verified rather than inferred.
- No unapproved production mutation occurred.
- A human release owner makes the final GO/NO-GO decision.

## Risks

| Risk | Mitigation |
| --- | --- |
| Migration breaks rolling deploy | Expand–migrate–contract and old-to-new disposable DB test |
| CSP blocks assets | Staging report-only phase before enforcement |
| GLTF dependency upgrade changes output | Representative model/texture corpus |
| Bundle split breaks viewer | Route E2E and explicit loading/error tests |
| API projection removes a used field | Field inventory and contract test before cutover |
| Console gate becomes noisy | Exact, narrow, documented third-party allowlist |
| Account recovery leaks identity | Generic responses, hashing, expiry, rate limits |
| Projection/backfill misses asset use | Dual-read reconciliation before delete cutover |
| Large editor refactor changes behavior | Characterization tests and one-capability commits |
| Production cleanup removes valid data | Backup, dry-run, exact candidates, bounded apply |
