# Spec: Production Readiness Remediation

**Status:** Approved for local implementation — external actions require separate authorization
**Scope:** F01–F16 from the production-readiness review  
**System:** Showroom 3D product-showroom application

## 1. Objective

Bring Showroom from a production-oriented implementation with a green local
release gate to an evidence-backed production release for real customer and
operator traffic.

The remediation must:

- make database deployment safe and deterministic;
- close confirmed frontend and dependency security gaps;
- keep public catalog routes lightweight;
- prevent public list APIs from scaling with full 3D scene size;
- make browser-console regressions release-blocking;
- establish bounded health checks, one preview-worker owner, backup/restore
  evidence, monitoring, and incident ownership;
- keep CUSTOMER account features disabled until their security, recovery,
  privacy, E2E, and staged-rollout requirements are satisfied;
- create safe evolution paths for search, snapshot schemas, asset references,
  large editors, production content, and route metadata.

Success is not defined by code completion alone. A production GO requires
passing automated gates, staging evidence, provider verification, a restore
drill, monitoring delivery, and explicit human approval.

### 1.1. Document authority and lifecycle

This specification, `tasks/plan.md`, and `tasks/todo.md` have different
responsibilities and must not become parallel sources of truth:

| Document | Authoritative for | Must not contain |
| --- | --- | --- |
| `tasks/production-readiness-spec.md` | Requirements, boundaries, acceptance criteria, release gates | Execution status or completion diary |
| `tasks/plan.md` | Dependency order, implementation slices, likely files, verification checkpoints | New requirements not present in this spec |
| `tasks/todo.md` | Short current execution status | Detailed requirements, evidence, or historical narrative |

After this spec is approved, `tasks/plan.md` must be re-baselined rather than
maintained as a second independent scope:

1. preserve completed work that still provides valid evidence;
2. map every active plan task to one or more requirement IDs from this spec;
3. add a plan task for every release-blocking requirement not currently tracked;
4. close or replace overlapping tasks instead of tracking the same work twice;
5. keep completion state only in `tasks/todo.md`.

If these documents conflict, this spec controls **what must be true**, while the
approved plan controls **how and in what order it will be delivered**. A plan
may not weaken a requirement without first updating and re-approving this spec.

## 2. Users and stakeholders

- **Visitors:** browse public products and showrooms and open 3D viewers.
- **Customers:** use capability-gated account, profile, favorite, and history
  features.
- **Operators:** manage products, showrooms, assets, environments, users, and
  publish reviews through Admin.
- **Engineers:** build, test, deploy, observe, and recover the system.
- **Release owner:** makes the final GO/NO-GO decision.
- **Incident owner:** receives actionable alerts and coordinates recovery.

## 3. Assumptions

1. Vercel remains the frontend host, Render remains the backend/preview-worker
   host, PostgreSQL remains the database, and Cloudflare Worker/R2 remains the
   public-asset path unless a separately approved architecture decision changes
   them.
2. STAFF and CUSTOMER authentication continue to use opaque hashed sessions,
   httpOnly cookies, CSRF protection, and account-type isolation.
3. Asset identity remains a safe relative asset key; provider URLs are never
   persisted as database identity.
4. CUSTOMER account flags remain false until the account release gate in this
   spec passes.
5. Database migrations use an additive expand–migrate–contract strategy.
6. Provider configuration in the repository is intent, not proof of live state.
7. Existing unrelated worktree changes must be preserved.

## 4. Out of scope

- Replacing React, Express, Prisma, PostgreSQL, R2, Vercel, or Render.
- A full rewrite of the public site, Admin, Product Editor, or Showroom Editor.
- Migrating the SPA to SSR solely as part of the short-term SEO fixes.
- Enabling CUSTOMER account flags as an implicit side effect of implementation.
- Mutating production data, infrastructure, R2 objects, or provider settings
  without separate authorization.
- Removing legacy schema or snapshot fields in the same release that introduces
  their replacements.
- Suppressing third-party Three.js warnings by changing application shaders
  without a demonstrated functional defect.

## 5. Technology and project structure

| Path | Responsibility |
| --- | --- |
| `frontend/` | React, Vite, React Three Fiber public UI, account, Admin, editors |
| `frontend/tests/` | Node unit tests and Playwright E2E/performance tests |
| `backend/` | Express API, auth, publishing, assets, preview orchestration |
| `backend/prisma/` | PostgreSQL schema and migrations |
| `backend/tests/` | Backend unit and integration coverage |
| `workers/asset-proxy/` | Public allowlisted R2 asset reads |
| `scripts/` | Root release, staging, and repository-safety checks |
| `docs/` | Four canonical product, operations, roadmap, and decision documents |
| `tasks/` | Active specification, plan, and execution checklist |

## 6. Canonical commands

### Full release verification

```powershell
npm run release:verify
```

### Backend

```powershell
cd backend
npm test
npm run prisma:generate
npm run prisma:migrate:deploy
npm audit --omit=dev
```

### Frontend

```powershell
cd frontend
npm run test:unit
npm run check:i18n
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci
npm run test:perf
```

### Asset Worker

```powershell
cd workers/asset-proxy
npm test
npm audit --omit=dev
```

### Approved external smoke

```powershell
npm run staging:read
npm run staging:account
npm run staging:write
```

`staging:write`, migrations, backfills, provider changes, production reads that
need credentials, and every production mutation require explicit authorization.

## 7. Engineering conventions

### Illustrative backend boundary

The identifiers in this example, including `publicShowroomQuerySchema` and
`listPublicShowroomCards`, are aspirational names used to demonstrate the
required boundary style. They are not claims that these symbols already exist
in the current codebase, and implementation should follow the closest existing
module naming pattern.

```javascript
const result = publicShowroomQuerySchema.safeParse(req.query);
if (!result.success) {
  return res.status(400).json({
    message: "Invalid showroom query.",
    requestId: req.id,
  });
}

const showrooms = await listPublicShowroomCards(result.data);
return res.json({ items: showrooms });
```

Required conventions:

- validate all untrusted input at the boundary;
- use dedicated list projections instead of reusing detail includes;
- keep errors sanitized and include the request ID;
- enforce authorization and tenant scope in the backend;
- use transactions for multi-record state changes;
- create safe relative asset keys and clean up Object URLs;
- preserve demand-loop behavior and explicit loading/error states in 3D routes;
- do not use array indexes to hide invalid or duplicate scene IDs;
- do not add abstractions when an existing module pattern is sufficient.

## 8. Functional and non-functional requirements

### DEP — Deployment and baseline

#### DEP-001 — Clean release baseline

- Every release candidate must identify one immutable Git commit.
- Verification must run from a clean checkout with no unclassified changes.
- The deployed commit must be identifiable for frontend, backend, and Worker.

#### DEP-002 — Pre-deploy database migration

Current evidence:

- `backend/package.json` defines `start` as
  `prisma migrate deploy && prisma generate && node src/server.js`;
- `render.yaml` builds with Prisma generation but starts the backend directly
  with `node src/server.js`;
- therefore the tracked Render path bypasses the migration-bearing `start`
  script and has no explicit pre-deploy migration step.

- The backend deployment must run `prisma migrate deploy` after build and before
  new code receives traffic.
- A failed migration must fail the deployment and leave the previous backend
  version serving traffic.
- Backend startup must not be the only mechanism responsible for production
  migrations.
- Migrations required by rolling deployments must remain compatible with the
  previous application version.

#### DEP-003 — Provider evidence

- Render, Vercel, PostgreSQL, R2, Worker domains, CORS, lifecycle, health-check
  paths, and environment-variable presence must be verified directly.
- No secret value may be copied into repository documentation or CI logs.

#### DEP-004 — Backup and restore

- Production backup retention, restore owner, recovery point objective, and
  recovery time objective must be recorded.
- A selected backup must be restored into a disposable database.
- Product, Showroom, Asset, draft, published snapshot, user, and audit records
  must reconcile after restore.

### SEC — Security and supply chain

#### SEC-001 — Frontend anti-framing

- All frontend routes, including `/admin`, must return an enforced CSP containing
  `frame-ancestors 'none'`.
- `X-Frame-Options: DENY` must be supplied as a compatibility fallback.
- CSP must permit only the API, asset, monitoring, image, font, and script
  sources required by the application.
- CSP must be exercised in report-only mode on staging before enforcement if the
  initial policy causes runtime violations.

#### SEC-002 — Baseline frontend headers

Frontend responses must include:

- `X-Content-Type-Options: nosniff`;
- an approved `Referrer-Policy`;
- an approved `Permissions-Policy`;
- existing provider HSTS behavior must not be weakened.

#### SEC-003 — Dependency vulnerability policy

- Production runtime dependencies must have no unapproved high or critical
  advisory.
- The GLTF/image processing dependency graph must not resolve to a vulnerable
  nested `sharp` version.
- Dependency upgrades affecting GLB processing must pass the representative
  model and texture corpus.
- Any temporary exception must state reachability, owner, mitigation, and
  expiry date.

#### SEC-004 — Audit release gate

- The root release gate must audit production dependencies for backend,
  frontend, and Worker.
- A new unapproved high or critical runtime advisory must fail the gate.
- Dev/build-only findings must be reported separately from reachable runtime
  findings.

### PERF — Frontend and API performance

#### PERF-001 — Public route bundle isolation

Current status is **partially implemented but not confirmed**:

- `frontend/src/public/PublicWebsite.jsx` already uses `lazy()` boundaries for
  `ProductViewerExperience` and `ShowroomV2Viewer`;
- the generated `three-vendor` chunk is approximately 1.34 MB raw and 401.57 KB
  gzip;
- `dist/index.html`'s `<link rel="modulepreload">` list does not include
  `three-vendor` — only `react-vendor` and the Rolldown runtime are preloaded
  on initial load;
- `three-vendor` does appear inside `PublicWebsite`'s own built chunk, but only
  as an entry in the dependency array Vite attaches to its dynamic
  `import("./ProductViewerExperience")` call; that array is read when the
  import actually executes (a viewer route mounts), not when `PublicWebsite`
  itself loads;
- static analysis of the build output is therefore consistent with the lazy
  boundary working as intended, but does not by itself prove that `/`,
  `/products`, or `/showrooms` never trigger a `three-vendor` network fetch —
  that requires an actual DevTools Network-tab trace of those routes with no
  viewer opened, which has not yet been recorded;
- independent of that question, `npm run check:bundle` passes because the
  current check only enforces a 600 KB gzip limit per chunk, not a total
  initial-route budget, so it would not catch a regression either way.

The requirement is therefore to: (1) record a Network-tab trace confirming no
`three-vendor` request on `/`, `/products`, `/products/:id` catalog state, and
`/showrooms` before opening a viewer, fixing any eager edge found; and
(2) add a total initial-route budget to the bundle check regardless of that
outcome, since the current gate cannot detect this class of regression.

- `/`, `/products`, `/products/:id`, `/showrooms`, and `/showrooms/:id` must not
  load `three`, `@react-three/fiber`, or `@react-three/drei` before a viewer is
  requested.
- Product Viewer and Showroom Viewer must have separate lazy route boundaries.
- Shared public-shell modules must not statically re-export viewer modules.

#### PERF-002 — Bundle budgets

- The bundle check must validate both individual chunks and total initial-route
  JavaScript.
- Initial public catalog JavaScript should target at most 250 KB gzip.
- Any budget increase requires measured evidence and explicit approval.

#### PERF-003 — Web performance targets

On the agreed synthetic profile:

- Fast 4G LCP must be at most 2.5 seconds.
- CLS must remain below 0.1.
- Slow 3G results must improve materially from the approximately 7-second
  baseline and must be recorded rather than silently omitted.
- No field-data claim may be made without actual field data.

#### API-001 — Lightweight public showroom list

- Public showroom list responses must use a dedicated card projection.
- List responses must not include placements, drafts, full published snapshots,
  linked model graphs, or other detail-only fields.
- List payload size must not increase with the number of placements in a
  showroom.
- The detail endpoint remains responsible for full published scene data.

#### API-002 — Payload budget

- A 12-item showroom-card response should remain below 50 KB of JSON for the
  representative fixture.
- Tests must include showrooms containing 200 and 500 placements.
- The list query must not introduce N+1 database access.

### QUA — Browser and data correctness

#### QUA-001 — Unique scene identities

- Placement, light, waypoint, hotspot, and other sibling scene collections must
  contain required, stable, unique IDs.
- Clone/duplicate actions must generate new IDs.
- Publish validation must reject duplicate IDs with a sanitized, actionable
  response.
- Existing production data must be audited read-only before any repair.

#### QUA-002 — Clean browser console

- Playwright must fail on unexpected `console.error`, page error, or core API
  5xx.
- Known third-party warnings may be allowlisted only by an exact and documented
  pattern.
- An allowlist entry must not hide React key warnings or application exceptions.

#### REL-001 — Bounded health probes

- `/api/live` must report process liveness without external dependencies.
- `/api/ready` must report database readiness.
- `/api/health` may provide sanitized operator dependency detail.
- Probe routes must not consume the normal API rate-limit quota.
- Every external dependency check must have a deadline and return 503 on
  readiness failure instead of hanging.

#### REL-002 — Preview-worker ownership

- Exactly one deployment must be the normal production preview-job consumer.
- If low-latency continuous processing remains required, the Render worker is
  the preferred owner and GitHub Actions is manual audit/recovery only.
- Claiming, lease expiry, retry count, and output writes must remain idempotent.
- Queue depth and oldest-job age must be observable.

### ACC — CUSTOMER account rollout

#### ACC-001 — Account E2E release coverage

The CI E2E gate must cover:

- capabilities with all flags false;
- registration and login when enabled;
- session cookie and CSRF enforcement;
- logout and session revocation;
- profile and avatar authorization;
- favorites and history;
- STAFF/CUSTOMER isolation;
- disabled-feature behavior.

#### ACC-002 — Email verification

- Verification tokens must be random, single-use, expiring, and stored hashed.
- Responses must not reveal whether an email is registered.
- Verification resend must be rate-limited and audited.

#### ACC-003 — Password reset and recovery

- Password-reset tokens must meet the verification-token controls.
- Successful reset must revoke existing sessions.
- Expired, replayed, and invalid tokens must be rejected.
- Recovery events must be audited without logging token values.

#### ACC-004 — Privacy and account closure

- Data export scope and format must be defined.
- Account closure must define anonymization, soft deletion, hard deletion, and
  retained-audit behavior.
- Shared or referenced assets must not be deleted solely because one account is
  closed.

#### ACC-005 — Staged enablement

Flags must be enabled in this order:

1. registration;
2. profile;
3. avatar;
4. library;
5. history.

Each flag requires staging smoke, monitoring evidence, a rollback window, and
human approval before the next flag.

### DATA — Data lifecycle and scale

#### DATA-001 — Asset usage projection

- Asset usage must be represented by a queryable projection or equivalent
  relation-safe mechanism.
- Backfill must be idempotent and support dry-run.
- Reconciliation must compare the projection with Product, Showroom,
  ShowroomTemplate, Environment, draft, and published references.
- Asset deletion must remain blocked while any protected use exists.

#### DATA-002 — Snapshot schema version

- Newly written Product and Showroom snapshots must contain `schemaVersion`.
- Readers must normalize the current and previous supported versions.
- Writers must emit only the current version.
- Snapshot migration must be idempotent, dry-runnable, and backed up before
  production apply.

#### DATA-003 — Retention

Explicit retention must be defined for:

- expired sessions;
- login attempts;
- audit events;
- preview jobs and outputs;
- temporary uploads/captures;
- soft-deleted records.

Cleanup must run in bounded batches and expose dry-run results and metrics.

#### SCALE-001 — Search and pagination

- Public query limits and offsets must be bounded.
- Large catalogs must use stable cursor pagination.
- Cursor ordering must include a unique tie-breaker.
- Contains search may use a PostgreSQL trigram index when justified by measured
  query plans.
- Pagination must not duplicate or omit items during concurrent publishing.

### OPS — Monitoring and production content

#### OPS-001 — Service-level objectives

Initial SLOs must be approved for:

- frontend availability;
- API availability;
- API p95 latency;
- successful 3D viewer load rate;
- preview queue age.

#### OPS-002 — Monitoring and alert delivery

- Uptime checks must run every few minutes for frontend, `/api/live`,
  `/api/ready`, Worker health, and a canary public asset.
- Sentry or equivalent alerts must cover new regressions and error-rate spikes.
- Alerts must identify an accountable owner and link to a runbook.
- A game-day must prove delivery for a database outage, asset outage, and broken
  frontend deployment.

#### OPS-003 — Production content quality

- Public demo/test records must be inventoried as keep, rename, unpublish, or
  remove candidates.
- Production cleanup must support dry-run and an exact approved candidate list.
- Publish validation must require an acceptable name, public thumbnail, and
  valid model/scene dependencies.
- Production cleanup must not be performed by direct ad hoc SQL.

#### OPS-004 — Device and scene matrix

Release evidence must include:

- Chrome and Edge desktop;
- Safari on a real supported iOS device;
- Chrome on a real mid-range Android device;
- an accepted integrated-GPU desktop;
- representative 50-, 200-, and 500-placement scenes;
- interrupted asset loading and WebGL context-loss behavior.

### MAINT — Maintainability and metadata

#### MAINT-001 — Showroom Editor decomposition

- Refactoring must proceed by capability with characterization tests.
- Inspector, scene tree, save/publish orchestration, and camera/input ownership
  should be extracted independently.
- Extraction commits must not intentionally change behavior or public API
  contracts.
- Array-index keys and new general-purpose abstractions are prohibited as
  shortcuts.

#### MAINT-002 — CSS ownership

- CSS should be separated by existing public, account, Admin, Product Editor,
  and Showroom Editor boundaries.
- Shared tokens may remain centralized.
- CSS extraction must not change the supported viewport behavior.

#### META-001 — Form semantics

- Interactive form fields must have stable `id`, `name`, associated label, and
  appropriate `autocomplete` values.
- Axe must report no critical or serious violation in the covered flows.

#### META-002 — Route metadata

- Public list and detail routes must set a route-specific title, description,
  canonical URL, and approved Open Graph metadata.
- Authored content used in metadata must be sanitized.
- A separate architecture decision is required before adopting SSR or
  prerendering.

## 9. Testing strategy

### Unit tests

- Query validation, serializer field whitelists, cursor encoding, snapshot
  normalizers, duplicate-ID validation, token expiry/replay, and bundle-budget
  calculations.

### Backend integration tests

- Migration from an older disposable schema.
- Public list projection and payload behavior.
- Health timeout and dependency failure.
- Session revocation, CSRF, account-type isolation, retention cleanup, and
  AssetUsage reconciliation.

### Frontend integration tests

- Lazy viewer boundaries.
- Account capability behavior.
- Metadata and form semantics.
- Editor clone/ID behavior.
- Loading, error, retry, and Object URL cleanup.

### E2E tests

- Public routes without Three.js downloads.
- Product and Showroom viewers.
- Admin CRUD/editor flows.
- Clean-console enforcement.
- Complete CUSTOMER account capability matrix.
- Accessibility at supported desktop viewports.

### Performance tests

- Initial-route transfer size.
- Fast 4G and Slow 3G LCP/CLS.
- 50/200/500-placement scenes.
- Integrated-GPU and real-device viewer behavior.
- API response size and query plan on representative datasets.

### Operational verification

- Provider configuration review.
- Restore drill.
- Alert-delivery game-day.
- Read-only production data and asset audits.
- Staging smoke before any production rollout.

## 10. Release gates

### Gate 0 — Specification approval

- This spec is reviewed and approved.
- Open decisions have owners.
- Implementation tasks reference requirement IDs from this spec.

### Gate 1 — Release candidate allowed

Required:

- DEP-001 through DEP-004;
- SEC-001 through SEC-004;
- clean full release verification.

### Gate 2 — Anonymous production release allowed

Required:

- PERF-001 through PERF-003;
- API-001 and API-002;
- QUA-001 and QUA-002;
- REL-001 and REL-002;
- OPS-001 through OPS-004.

### Gate 3 — CUSTOMER account rollout allowed

Required:

- ACC-001 through ACC-005;
- monitoring and incident ownership;
- staged capability smoke and explicit human approval.

### Gate 4 — Production maturity

DATA, SCALE, MAINT, and META requirements may be delivered incrementally after
Gate 2 unless measurement shows one is required to meet a production SLO.

## 11. Common Definition of Done

Every implementation slice must:

- have a regression test for the behavior it changes;
- pass focused tests before the full release gate;
- preserve sanitized errors, request IDs, authorization, tenant scope, audit,
  and storage contracts;
- introduce no unexpected browser console error or core 5xx;
- stay within relevant bundle, payload, and performance budgets;
- document changed architecture, deployment, auth, storage, API, or operational
  contracts in the appropriate canonical document;
- include a rollback or disable path;
- preserve unrelated worktree changes;
- produce staging evidence before production;
- avoid claiming provider or production state without direct verification.

## 12. Boundaries

### Always

- Validate untrusted input.
- Use safe relative asset keys.
- Run targeted tests and the appropriate release gate.
- Use additive, backward-compatible database migrations.
- Keep account capabilities disabled until their gate passes.
- Redact credentials, tokens, cookies, private keys, and private object paths.

### Ask first

- Any database schema or migration applied outside a disposable local database.
- Adding or replacing a runtime dependency.
- Changing CI, Render, Vercel, R2, Sentry, domain, or alert configuration.
- Production/staging deploys, writes, backfills, repair, or cleanup.
- Enabling any CUSTOMER capability flag.
- Changing a public API contract.
- Introducing SSR/prerendering or changing the hosting architecture.

### Never

- Commit secrets or real credentials.
- Store public asset URLs as database identity.
- Use the test-only API-key auth path in staging or production.
- Repair production data without backup, dry-run, and approved candidates.
- Drop data during an emergency application rollback.
- silence failing tests, React key errors, or application exceptions with broad
  allowlists.
- infer production readiness only from a green local gate.

## 13. Requirement traceability

| Finding | Requirements | Existing plan relationship |
| --- | --- | --- |
| F01 | DEP-002 | Not directly tracked; L2 is adjacent but does not cover migration execution |
| F02 | DEP-001, DEP-003, DEP-004 | B0, O1, O2 |
| F03 | SEC-003, SEC-004 | Not currently tracked |
| F04 | SEC-001, SEC-002 | Not currently tracked |
| F05 | PERF-001, PERF-002, PERF-003 | X4 partially covers budgets; lazy dependency edge is not tracked |
| F06 | API-001, API-002 | Not currently tracked |
| F07 | QUA-001, QUA-002 | E2 partially covers console evidence, not identity validation |
| F08 | ACC-001 through ACC-005 | A1–A3 partially cover staged rollout |
| F09 | REL-001 | L2 covers endpoint intent, not timeout/rate-limit behavior |
| F10 | REL-002 | P1/P2 cover preview data, not worker deployment ownership |
| F11 | SCALE-001 | Not currently tracked |
| F12 | DATA-001 through DATA-003 | X1 and X2 cover versioning/usage; retention is untracked |
| F13 | MAINT-001, MAINT-002 | X3 partially covers editor decomposition |
| F14 | OPS-003, OPS-004 | E1/E2/X4 partially cover device QA; content cleanup is untracked |
| F15 | OPS-001, OPS-002 | O3 |
| F16 | META-001, META-002 | Not currently tracked |

The existing plan labels are retained only as a migration map. They do not mark
a requirement complete unless their recorded evidence satisfies this spec's
acceptance criteria.

## 14. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Migration blocks deployment | High | Test old-to-new migration; keep previous code serving |
| CSP blocks assets or Sentry | High | Staging report-only pass before enforcement |
| Dependency upgrade changes GLB output | High | Representative model/texture corpus and output comparison |
| Bundle split breaks viewer loading | Medium | Route-level E2E and loading/error regression tests |
| API projection removes a used field | Medium | Field inventory and contract tests before switching |
| Console gate is noisy | Medium | Exact, expiring allowlist for proven third-party warnings |
| Account recovery leaks identity | High | Generic responses, token hashing, rate limits, audit |
| AssetUsage backfill misses references | High | Dual-read reconciliation before delete guard cutover |
| Cursor rollout breaks existing clients | Medium | Compatibility window and stable unique ordering |
| Editor refactor changes behavior | High | Characterization tests and small capability extractions |
| Production cleanup removes valid content | High | Read-only inventory, backup, dry-run, bounded apply |
| Monitoring exists but no one responds | High | Named owner, escalation path, and alert game-day |

## 15. Open decisions

1. What RPO and RTO are commercially acceptable?
2. Which person or team owns production deploy, restore, security incident, and
   uptime response?
3. Which transactional email provider will support verification and recovery?
4. What account export and closure policy is required?
5. Which browser/device matrix is contractually supported?
6. What public API p95 latency and viewer success-rate SLOs are acceptable?
7. Is Render continuous preview processing required, or is bounded scheduled
   processing sufficient?
8. Is organic-search indexing important enough to justify a future
   prerender/SSR architecture project?
9. What retention periods apply to audit events, login attempts, expired
   sessions, preview jobs, and deleted accounts?

Implementation must not begin for a requirement whose open decision materially
changes its security, data, or provider contract.
