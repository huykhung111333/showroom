# Known Issues And Documentation Migration Report

Last consolidated: 2026-07-09.

## Scene complexity budget (T20)

The Showroom editor computes live scene metrics from `gl.info.render`
(draw calls, triangles, textures) plus placement count and classifies them
`Normal | Heavy | Critical` via `classifySceneHealth` (`SCENE_BUDGET` in
`frontend/src/showroom-v2/scenePerformance.js`). This surfaces an **advisory**
scene-health chip in the editor.

The thresholds in `SCENE_BUDGET` are **provisional engineering estimates, not
yet benchmark-backed**, so the signal is advisory only and never hard-blocks
publish (per the plan rule: do not block content on a single metric without
evidence). To turn them into evidence-backed limits:

1. Capture `renderer.info.render` (calls/triangles) and
   `renderer.info.memory` (geometries/textures) on representative light,
   medium, and heavy scenes.
2. Measure on the accepted target-device matrix (decision #12): mid-range
   mobile visitor (≥4 GB RAM, WebGL2, ~390×844) for the public viewer;
   4-core/8 GB/integrated-GPU/1920×1080 for the admin editor. Test the two
   latest stable Chrome/Edge and Safari.
3. Record FPS / interaction latency at each metric level, set `heavy` at the
   first sign of sustained degradation and `critical` where the experience is
   no longer acceptable, and note the rationale next to `SCENE_BUDGET`.
4. Only after evidence exists, consider promoting `critical` from advisory to a
   publish warning (still not a hard block unless a specific metric is proven
   to break the target devices).

Additional metrics worth adding once the harness exists: texture dimensions,
estimated GPU memory, and shader/program count.

## Unresolved Knowledge Gaps

Manual input required:

- Production/staging frontend, backend, and asset domains are not fully
  confirmed from provider dashboards.
- Render service plan, database configuration, persistent disk policy, and
  health-check settings require operator confirmation.
- Vercel production branch and env vars require operator confirmation.
- Cloudflare R2 CORS, lifecycle, custom-domain, bucket contents, and scoped
  token policy require operator confirmation.
- PostgreSQL backup retention, point-in-time recovery, and restore owner are
  not documented as verified.
- Sentry/alert destinations and incident ownership are not confirmed.
- Expected traffic, performance SLOs, and supported browser/device matrix are
  unknown.
- Role model, revocation, and per-operator audit attribution are now
  implemented (`docs/08_ACCOUNT_SYSTEM_SPEC.md`); a production SSO/identity
  provider and MFA requirements remain unknown/undecided.
- Mobile-specific Admin UX is intentionally deferred; current operator screens
  are optimized for desktop/web admin use.
- Source asset backup and version retention location is unknown.
- Manual V2 editor QA items listed in `04_ROADMAP.md` still require human
  validation.

## Product And Technical Risks

| Risk | Status |
| --- | --- |
| Large GLB/HDR assets can dominate load time | Real production assets must be measured and optimized |
| SPA social metadata requires JS | SSR/edge rendering needed for non-JS crawler support |
| Admin auth lacks MFA/SSO | Session-cookie auth with real accounts, org-scoped roles, revocation, and audit attribution is implemented and in production (`docs/08_ACCOUNT_SYSTEM_SPEC.md`); MFA/SSO/email invite-reset remain future work |
| Legacy asset key columns remain | Keep until Asset rollout is production-proven |
| READY thumbnail orphan cleanup is manual | Add reporting before automatic deletion |
| Generated preview images can become orphaned after regenerate/delete flows | Use `npm run preview:cleanup` until automated retention is expanded |
| Preview rendering depends on headless Chromium + WebGL availability | Run `PREVIEW_WORKER_ONCE=1 npm run preview:worker` after each host change to verify; minimum 2 GB RAM required (see `docs/06_DEPLOYMENT.md → Preview Worker Setup`) |
| `frontend/src/index.css` still carries ~1200 dead lines from two earlier "public landing/toolbar" design generations (a dark theme circa lines 1683-2900, superseded by the current light editorial `--public-*` token system) | Confirmed dead via rendered screenshot (current build matches the editorial system, not the old dark one), but safely deleting requires a page-by-page visual regression pass across every public route/state that this repo doesn't have tooling for yet — deferred rather than removed blind. `.admin-*` rules were already split out into `frontend/src/admin/admin.css` (safe, verified via build output). |
| `.pe-*` (product editor) and `.v2-*` (showroom v2) CSS selectors are shared between Admin editor pages and the public 3D viewer/showroom-v2 viewer components, so they still ship in the base public bundle | Splitting them requires a per-selector cross-reference audit, not a prefix-based move — deferred until visual-regression tooling exists |
| Visual WebGL regression coverage is limited | Add stable screenshots/traces where possible |
| Dense Admin catalog UI has limited visual regression coverage | Add screenshots for assets, environments, audit, and modal scroll states |
| R2/public asset state is external | Must be verified before relying on R2-only delivery |
| New hotspot-config fields must be added to `responseValidation.js`'s whitelist or they are silently dropped before reaching visitors | Found and fixed for `layerId`/`visibilityRule` 2026-07-11; see `docs/03_CURRENT_STATE.md` § Current Risks and `docs/05_DECISIONS.md` |
| Browser back-navigation anywhere inside the admin app can leave the previous route's DOM mounted while the URL bar has already reverted | Found 2026-07-15 while adding Phase 4i/j E2E coverage (`frontend/tests/admin.smoke.spec.js`); confirmed **not** editor-specific 2026-07-15 during Phase 5 — the same symptom reproduced going from the Assets list back to the Ops Overview (no 3D editor, no heavy Suspense branch involved), via a Playwright DOM dump showing the Assets list's row markup still rendered after `page.goBack()` supposedly returned to `/admin`. `AppRoot.jsx` and `AdminApp.jsx` each register their own `popstate` listener on `window`; on the original (editor) repro, `AppRoot`'s listener fired and updated its state correctly, but `AdminApp`'s sibling listener — confirmed still attached via console instrumentation, never removed beforehand — simply never ran, so `AdminApp`'s internal `location`/`route` state (and therefore which page component is mounted) never updated, even though `window.location` itself was correct. Root cause not yet isolated (ruled out for the editor case: Suspense/lazy-load timing, StrictMode double-invoke, an `event.stopImmediatePropagation()` call — none of `AdminApp.jsx`/`AppRoot.jsx`/the editor pages call that); not yet re-instrumented for the plain list-to-list case, but the symptom matches. Worked around in E2E tests by using `page.goto(url)` instead of `page.goBack()`/`page.goForward()` for any post-navigation assertion in the admin app. Needs a dedicated fix in `AdminApp.jsx`'s popstate handling (or a shared single-router refactor merging `AppRoot`'s and `AdminApp`'s two independent `popstate` listeners) before relying on browser back/forward anywhere in the admin app. |

## Duplicate And Conflicting Information Found

Resolved during consolidation:

- Multiple AI context files repeated project summary, architecture, routes,
  asset strategy, deployment commands, and roadmap.
- Older reports said Admin used `x-admin-api-key`; code now uses JWT except in
  tests.
- Older reports said rate limiting was missing; code now has API/Admin limits.
- Older Worker docs described private-prefix blocking; code now uses allowed
  prefixes.
- Older specs listed preview-token expiry as missing; code now has expiry and
  rotation.
- Historical V2 QA reports contained defects that were later fixed but still
  appeared alarming when read in isolation.
- Older Admin UX task lists described missing shared filters, pagination, and
  status badges; current assets/environments/audit screens now use dense
  catalog-style patterns, though visual regression coverage is still limited.
- `SPEC.md` and `tasks/` still contain historical implementation detail and can
  drift from the canonical `docs/` status.
- `.claude/` contained generic skills/prompts that duplicated review guidance
  and obscured the project-specific bootstrap path.

## Single Source Of Truth Structure

Kept as canonical:

```text
docs/
  01_PROJECT_CONTEXT.md
  02_ARCHITECTURE.md
  03_CURRENT_STATE.md
  04_ROADMAP.md
  05_DECISIONS.md
  06_DEPLOYMENT.md
  07_KNOWN_ISSUES.md

skills/
  frontend-review.md
  backend-review.md
  r3f-review.md
  deployment-review.md
  security-review.md
```

## Documentation Inventory And Disposition

| Path | Purpose / main topics | Unique or duplicate | Disposition |
| --- | --- | --- | --- |
| `CLAUDE.md` | AI bootstrap instructions | Unique entrypoint | Kept and updated |
| `README.md` | Human repository overview | Duplicate of docs but useful for humans | Kept and shortened |
| `SPEC.md` | Product Visual Editor specification | Historical implementation input | Kept; non-canonical |
| `docs/AI_ENTRYPOINT.md` | AI read order and current priorities | Duplicated `CLAUDE.md` and new docs | Deleted after merge |
| `docs/AI_PROJECT_CONTEXT.md` | Product context, stack, roadmap, gaps | Merged into `01`, `04`, `07` | Deleted after merge |
| `docs/AI_ARCHITECTURE.md` | Architecture and flows | Merged into `02` | Deleted after merge |
| `docs/AI_DECISIONS.md` | Decision log | Merged into `05` | Deleted after merge |
| `docs/AI_AGENT_RULES.md` | Agent operating rules | Merged into `CLAUDE.md` and skills | Deleted after merge |
| `docs/AI_TODO.md` | Completed/in-progress/deferred items | Merged into `03`, `04`, `07` | Deleted after merge |
| `docs/API_REFERENCE.md` | API tables and behavior | Merged into `02` | Deleted after merge |
| `docs/DATABASE.md` | Schema overview and migration history | Merged into `02`, `03`, `07` | Deleted after merge |
| `docs/ASSETS.md` | Asset inventory, validation, pipeline | Merged into `02`, `04`, `06`, `07` | Deleted after merge |
| `docs/AUDIT_LOG.md` | Audit event coverage and limits | Merged into `02`, `03`, `07` | Deleted after merge |
| `docs/DEPLOYMENT.md` | Deployment/env/rollback/R2 notes | Merged into `06` with JWT corrections | Deleted after merge |
| `docs/OPERATIONS.md` | Runbook summary | Merged into `06`, `07` | Deleted after merge |
| `docs/R2_PRODUCTION_SETUP.md` | R2 setup checklist | Merged into `06` | Deleted after merge |
| `docs/STAGING_VALIDATION.md` | Smoke commands | Merged into `06` with JWT corrections | Deleted after merge |
| `docs/LOCAL_DEV_RESOURCES.md` | Ignored local asset drop-zone map | Merged into `04`, `07` | Deleted after merge |
| `docs/ADMIN_DASHBOARD.md` | Admin routes/features/gaps | Merged into `01`, `02`, `03`, `04` | Deleted after merge |
| `docs/SHOWROOM_DOMAIN_KNOWLEDGE.md` | Domain model and business rules | Merged into `01`, `02`, `05` | Deleted after merge |
| `docs/SHOWROOM_V2_PRODUCT_AND_UX_SPEC.md` | V2 product/UX contract | Merged into `01`, `02`, `04`, `05` | Deleted after merge |
| `docs/SHOWROOM_V2_IMPLEMENTATION_STATUS.md` | Phase completion evidence | Merged into `03`, `04`, `07` | Deleted after merge |
| `docs/SHOWROOM_EDITOR_UX_IMPLEMENTATION_SPEC.md` | Editor UX audit and phased plan | Merged into `04`, `05`, skills | Deleted after merge |
| `docs/SHOWROOM_V2_REQUIREMENTS.md` | Older V2 requirements | Superseded by V2 product spec and current docs | Deleted |
| `docs/SHOWROOM_V2_QA_REPORT.md` | Historical V2 QA defects | Many fixed/superseded | Deleted after extracting unresolved risks |
| `docs/CURRENT_STATE_REPORT.md` | Historical audit snapshot | Conflicted with current code | Deleted after extracting still-valid risks |
| `docs/PROJECT_AUDIT_REPORT.md` | Older project audit | Duplicate/historical | Deleted |
| `docs/project-overview.txt` | Older project overview | Duplicate | Deleted |
| `docs/DOCS_AUDIT_REPORT.md` | Prior docs audit | Superseded by this report | Deleted |
| `docs/DOCUMENTATION_OPTIMIZATION_REPORT.md` | Prior docs optimization | Superseded by this report | Deleted |
| `docs/asset-pipeline.md` | Asset pipeline notes | Merged into `02`, `06` | Deleted |
| `docs/asset-optimization.md` | Asset optimization notes | Merged into `04`, `07` | Deleted |
| `docs/PERFORMANCE_BASELINE.md` | Historical performance baseline | Merged as risk; needs remeasurement | Deleted |
| `docs/PRODUCTION_ROLLOUT.md` | Rollout plan | Merged into `06` | Deleted |
| `docs/production-next-steps.md` | Next steps | Merged into `04` | Deleted |
| `docs/RELEASE_CHECKLIST.md` | Release checklist | Merged into `06` | Deleted |
| `docs/RELEASE_READINESS.md` | Release readiness | Merged into `03`, `07` | Deleted |
| `docs/deploy-staging.md` | Staging deploy notes | Merged into `06` | Deleted |
| `docs/runbook-backup-restore.md` | Backup/restore runbook | Merged high-level into `06`; detailed ownership unknown | Deleted |
| `docs/runbook-credential-rotation.md` | Credential rotation | Merged high-level into `06`, `07` | Deleted |
| `docs/runbook-monitoring-alerts.md` | Monitoring/alerts | Merged as gap into `04`, `07` | Deleted |
| `docs/archive/*` | Archived duplicates of prior docs | Dead duplicate content | Deleted |
| `docs/showroom-v2-editor-actual.png` | Historical editor screenshot | Non-canonical visual evidence | Deleted |
| `docs/showroom-v2-editor-after-add.png` | Historical editor screenshot | Non-canonical visual evidence | Deleted |
| `tasks/SHOWROOM_V2_PLAN.md` | Completed V2 implementation plan | Duplicated current state | Deleted |
| `tasks/plan.md` | Product Visual Editor implementation plan | Historical detail; partly active | Kept; non-canonical |
| `tasks/todo.md` | Product Visual Editor task status | Detailed working status | Kept; non-canonical |
| `tasks/spec-phase2-3.md` | Admin UX spec | Merged into `04` | Deleted |
| `tasks/plan-phase2-3.md` | Admin UX plan | Merged into `04` | Deleted |
| `tasks/todo-phase2-3.md` | Admin UX task list | Merged into `04` | Deleted |
| `tasks/plan-stabilise.md` | Stabilisation plan | Merged into `03`, `05` | Deleted |
| `tasks/todo-stabilise.md` | Stabilisation completion list | Merged into `03`, `05` | Deleted |
| `.claude/agents/*.md` | Generic Claude agent personas | Replaced by root `skills/*.md` | Deleted |
| `.claude/commands/*.md` | Generic slash-command prompts | Not part of new bootstrap surface | Deleted |
| `.claude/references/*.md` | Generic checklists | Merged into root skills where relevant | Deleted |
| `.claude/skills/**/SKILL.md` and references | Generic agent-skills library | Duplicative, not project-specific | Deleted |
| `workers/asset-proxy/README.md` | Component README for Worker users | Unique local component help | Kept and updated |
| `backend/scripts/r3-baseline-migrations.txt` | Migration baseline support note | Script support artifact, not project knowledge base | Kept |
| `local-storages-for-dev/**/README.md` | Ignored local asset staging guidance | Local-only, untracked | Left untouched |

## Files Kept

- `CLAUDE.md`
- `README.md`
- `docs/01_PROJECT_CONTEXT.md`
- `docs/02_ARCHITECTURE.md`
- `docs/03_CURRENT_STATE.md`
- `docs/04_ROADMAP.md`
- `docs/05_DECISIONS.md`
- `docs/06_DEPLOYMENT.md`
- `docs/07_KNOWN_ISSUES.md`
- `skills/frontend-review.md`
- `skills/backend-review.md`
- `skills/r3f-review.md`
- `skills/deployment-review.md`
- `skills/security-review.md`
- `workers/asset-proxy/README.md`
- `backend/scripts/r3-baseline-migrations.txt`
- `SPEC.md`
- `tasks/plan.md`
- `tasks/todo.md`
- Untracked local resource README files under `local-storages-for-dev/`

## Files Deleted

Tracked stale documentation files listed above with disposition `Deleted` were
removed during the earlier consolidation. The three non-canonical Product
Visual Editor files listed under Files Kept remain for implementation history.
