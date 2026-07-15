# Admin Console Big-Bang Redesign — Implementation Plan

Generated from `SPEC.md` (which reframes `docs/14_ADMIN_CONSOLE_REDESIGN_PLAN.md`
as an implementable spec). Created 2026-07-15.

> Supersedes the previous `tasks/plan.md` (i18n implementation, shipped
> 2026-07-11, all checkpoints PASSED). That content is preserved in git
> history (`git log -- tasks/plan.md`) and is not lost.

Legend: ✅ Done · 🔲 Remaining · ⚠️ Decision needed before proceeding

---

## Architecture Decisions

- **Phase 2 primitive-adoption acceptance is verified at the end of Phase 4,
  not Phase 2.** `SPEC.md` § 5.2 says "no screen still uses the pre-Phase-2
  modal/confirm/toast markup." Migrating every screen's markup once for
  primitives (Phase 2) and again for the new data contract (Phase 3/4) is
  double work. Phase 2 builds and unit-tests the primitive library plus
  migrates genuinely shared usage (e.g. any inline `confirm()`/`window.alert`
  call sites, global toast triggers). Each screen's full primitive adoption
  happens once, as part of its Phase 4 rebuild task. The grep-verification
  ("zero old-markup references") runs at the end of Phase 4.
- **Existing uncommitted working-tree changes are folded into Phase 1/2,
  not committed separately first** (user decision, 2026-07-15). Before P1a,
  the first task's commit will include whatever of the current diff is
  relevant; unrelated hunks are re-checked with `git diff` before staging,
  same discipline as the i18n plan's Phase 6 `git add -p` note.
- **`adminListUrlParams.js` and `adminFieldErrors.js` (already on disk,
  uncommitted) are reused, not rebuilt.** They already implement the parse/
  build URL-state contract and the Zod field-error reader that Phase 3/2
  need — confirmed by reading both files. Phase 3 extends
  `adminListUrlParams.js` (add `targetType`/whatever new filters each
  resource needs) rather than replacing it.
- **Branch:** continue on the current branch (`fix/source-audit-remediation`)
  unless the user says otherwise — this repo's convention (see i18n plan) is
  to keep one long-lived feature branch per major doc-tracked effort, not to
  cut a new one per phase.
- **Environments' default sort order** (`[{isDefault:"desc"},{name:"asc"}]`)
  is preserved as the *default* when Phase 3 adds `sort`/`order` params —
  additive, not replacing. P3f includes a grep for other callers
  (product/showroom editors' environment pickers) before assuming this is
  safe to leave as default.

---

## Phase 1 — Foundation

| # | Task | Files | Status |
|---|---|---|---|
| P1a | Audit current `admin.css` for hard-coded colors/spacing to migrate to tokens (verification only, list recorded here) | — | ✅ (~40 hex literals found; 15 were genuinely theme-breaking — plain light text/surface colors assuming a dark background — and fixed to `var(--adm-text)`/`var(--adm-muted)`/`var(--adm-blue)`/`var(--adm-card-2)`; the rest are self-contained colored badges/buttons (bg+fg paired, e.g. green button + white text) that work unchanged in both themes and are left for Phase 4's per-screen rebuild) |
| P1b | Create `theme.js`: `system\|light\|dark` resolution, `prefers-color-scheme` default, `localStorage` key (distinct from i18n's `showroom.language`), pre-paint `data-admin-theme` application | `frontend/src/admin/theme.js` | ✅ |
| P1c | Add dual-theme design tokens to `admin.css` (surface/text/border/status/focus/elevation/spacing/radius/icon/z-index/motion), `[data-admin-theme="light"\|"dark"]` | `frontend/src/admin/admin.css` | ✅ (tokens actually live in `index.css` under the admin design-system section, not `admin.css` itself — `admin.css` only *consumes* `--adm-*`; kept them there rather than relocating, to match where round-1 already put them) |
| P1d | Theme switcher control in topbar, wired to `theme.js` | `frontend/src/admin/AdminApp.jsx` | ✅ (`ThemeSwitcher.jsx`, mirrors `LanguageSwitcher.jsx`'s pattern) |
| P1e | Desktop-only gate (<1024px full-screen guidance), applied before the auth/login gate too | `frontend/src/admin/AdminApp.jsx` (or a new `DesktopGate.jsx`) | ✅ (`AdminDesktopGate`, checked before the auth/login early-returns) |
| P1f | Rebuild sidebar/topbar markup on new tokens with the four workflow groups (Công việc/Nội dung/Thư viện/Quản trị); keep `visibleNavItems`/`NAV_ITEMS` permission logic unchanged | `frontend/src/admin/AdminApp.jsx` | ✅ |
| P1g | Accessibility baseline: focus-ring token applied consistently, `prefers-reduced-motion` fallback, confirm/fix focus landing on route change | `frontend/src/admin/admin.css`, `AdminApp.jsx` | ✅ (reduced-motion: `--adm-motion`/`--adm-motion-fast` zeroed + the two remaining translate/opacity keyframe animations (`admin-toast-in`, plus the pre-existing modal one) explicitly disabled; focus landing: `<main>` gets `tabIndex=-1` + a ref-based `.focus()` on every `routeKey` change, outline suppressed since it's a programmatic, not keyboard, focus move) |
| P1h | Unit tests: theme resolution/override/storage/invalid-value fallback | `frontend/tests/adminTheme.test.js` + register in `test:unit` | ✅ (19 tests) |
| P1i | Update `admin.smoke.spec.js` selectors for the new shell; add a theme-switch + desktop-gate assertion | `frontend/tests/admin.smoke.spec.js` | ✅ (no existing selectors referenced sidebar/topbar structure, so nothing needed updating; added 2 new tests) |
| P1j | Add a dated entry to `docs/05_DECISIONS.md`: dual-theme supersedes the prior dark-only decision | `docs/05_DECISIONS.md` | ✅ |

### Checkpoint: Phase 1
- [x] Theme switch persists across reload; reflects OS default when no override stored; each case covered by a P1h test.
- [x] <1024px shows the gate screen on every admin route, including the login screen (verified: login form absent under the gate).
- [~] Automated axe coverage is **deferred to Phase 4** (P4j), not added here — `@axe-core/playwright` isn't a dependency yet and adding it is a new-dependency decision (Boundaries: ask first); bundling that one ask with Phase 4's screen work (which needs it across every rebuilt screen anyway) beats a piecemeal Phase 1 install. Phase 1's accessibility acceptance is met via the token/focus/motion work above plus this self-review, not automated axe.
- [x] `npm run test:unit` (691/691), `npm run lint`, `npm run build`, `npm run check:i18n`, `npm run check:bundle` pass; `admin.smoke.spec.js` passes against the new shell (14/14, incl. the 2 new tests).
- [x] Self-review against `skills/frontend-review.md` (a11y/tokens/motion focus) with findings fixed — see below.

---

## Phase 2 — Shared System

| # | Task | Files | Status |
|---|---|---|---|
| P2a | `PageHeader` primitive (title, breadcrumb slot, primary action slot) | `frontend/src/admin/primitives/PageHeader.jsx` | 🔲 |
| P2b | `FormField` primitive wrapping `adminFieldErrors.js` (label, error text, help text) | `frontend/src/admin/primitives/FormField.jsx` | 🔲 |
| P2c | `InlineNotice` primitive (info/warn/error/success banner) | `frontend/src/admin/primitives/InlineNotice.jsx` | 🔲 |
| P2d | `ConfirmDialog` primitive built on the existing `Modal`; replace any inline `window.confirm`/ad hoc confirm markup repo-wide in `admin/` | `frontend/src/admin/primitives/ConfirmDialog.jsx` | 🔲 |
| P2e | `ActionMenu` primitive (keyboard-navigable, one visible row CTA + overflow) | `frontend/src/admin/primitives/ActionMenu.jsx` | 🔲 |
| P2f | `SortButton` primitive (column header sort toggle, ties into URL `sort`/`order`) | `frontend/src/admin/primitives/SortButton.jsx` | 🔲 |
| P2g | `DataTable` primitive (header, `SortButton` slots, row actions, loading/empty rows) | `frontend/src/admin/primitives/DataTable.jsx` | 🔲 |
| P2h | `FilterBar` primitive (search input w/ 300ms debounce, filter selects, clear-all) | `frontend/src/admin/primitives/FilterBar.jsx` | 🔲 |
| P2i | `ListPage` primitive composing `PageHeader`+`FilterBar`+`DataTable`+`Pagination`+`EmptyState` | `frontend/src/admin/primitives/ListPage.jsx` | 🔲 |
| P2j | Migrate `Modal`/`ToastProvider`/`Pagination`/`EmptyState`/`StatusBadge` in `AdminCommon.jsx` onto Phase 1 tokens (no markup/behavior change, token swap only) | `frontend/src/admin/AdminCommon.jsx` | 🔲 |
| P2k | Unit tests: `ActionMenu` keyboard nav, `Modal`/`ConfirmDialog` focus trap + return-focus, `FilterBar` debounce | `frontend/tests/adminPrimitives.test.js` + register | 🔲 |

### Checkpoint: Phase 2
- [ ] Every new primitive has a unit test for its interactive behavior (not just render).
- [ ] No inline `window.confirm`/`alert` remains in `admin/` (grep-verified).
- [ ] `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:i18n` pass.
- [ ] Self-review against `skills/frontend-review.md` with findings fixed.
- [ ] Full per-screen "old markup gone" acceptance is deferred to the end of Phase 4 (see Architecture Decisions).

---

## Phase 3 — Data Scale

| # | Task | Files | Status |
|---|---|---|---|
| P3a | Verify Users/Assets list routes actually match Organizations' target shape (sort allowlist + `id` tie-breaker) — confirm, don't assume; fix gaps found | `backend/src/routes/adminUserRoutes.js`, `adminAssetRoutes.js` | 🔲 |
| P3b | Extend `adminProductRoutes.js` `GET /` with `q`/`sort`/`order` (allowlisted fields, `id` tie-breaker); preserve the existing unpaginated-array fallback for the editor asset-picker caller | `backend/src/routes/adminProductRoutes.js` | 🔲 |
| P3c | Backend tests: Products list query validation, authorization scoping, page bound, stable sort | `backend/test/productRoutes*.test.js` | 🔲 |
| P3d | Extend `adminShowroomRoutes.js` `GET /` with `q`/`sort`/`order` | `backend/src/routes/adminShowroomRoutes.js` | 🔲 |
| P3e | Backend tests: Showrooms list | `backend/test/showroomRoutes*.test.js` | 🔲 |
| P3f | Extend `adminEnvironmentRoutes.js` `GET /` to `{data,total,limit,offset}` + `q`/`sort`/`order`; grep all callers of the environments list endpoint first to confirm the plain-array response isn't relied on elsewhere before changing it | `backend/src/routes/adminEnvironmentRoutes.js` | 🔲 |
| P3g | Backend tests: Environments list | `backend/test/environmentRoutes*.test.js` | 🔲 |
| P3h | Extend `adminListUrlParams.js` into the shared URL-state hook used by every list screen (add any resource-specific filter keys found missing) | `frontend/src/admin/adminListUrlParams.js` | 🔲 |
| P3i | Frontend unit tests: URL-state hook parse/build round-trip, offset reset on filter change, NaN-safe offset | `frontend/tests/adminListUrlParams.test.js` (extend existing) | 🔲 |
| P3j | Update `adminApi.js` list functions (`loadProducts`/`loadShowrooms`/`loadEnvironments`) to send `q`/`sort`/`order` | `frontend/src/admin/adminApi.js` | 🔲 |
| P3k | Remove client-side filter/pagination from Assets/Environments/Showrooms picker call sites (editor pickers), pointing them at bounded server pages | `frontend/src/admin/editor/AssetPanel.jsx` and equivalents (confirm exact files during implementation) | 🔲 |

### Checkpoint: Phase 3
- [ ] Every extended/verified list route has a passing test for query validation, authz, page bound, and stable sort.
- [ ] URL-state hook has round-trip tests including the NaN-offset edge case.
- [ ] `npm test` (backend), `npm run test:unit` (frontend), `npm run lint`, `npm run build` pass.
- [ ] Self-review against `skills/backend-review.md` and `skills/security-review.md` (query injection/authorization scoping) with findings fixed.

---

## Phase 4 — Screen Rebuild

| # | Task | Files | Status |
|---|---|---|---|
| P4a | Rebuild Products list/detail on `ListPage`/`FormField`/new API contract | `frontend/src/admin/ProductEditors.jsx` (list portion) | 🔲 |
| P4b | Rebuild Assets on `ListPage`/`FormField` | `frontend/src/admin/AssetPages.jsx` | 🔲 |
| P4c | Rebuild Environments on `ListPage`/`FormField` | `frontend/src/admin/EnvironmentPages.jsx` | 🔲 |
| P4d | Rebuild Showrooms on `ListPage`/`FormField` | `frontend/src/admin/ShowroomsPage.jsx` | 🔲 |
| P4e | Rebuild Audit presentation on `ListPage` primitives only (envelope/permissions unchanged) | `frontend/src/admin/AuditPage.jsx` | 🔲 |
| P4f | Rebuild Organizations on `ListPage`/`FormField` | `frontend/src/admin/OrganizationsPage.jsx` (confirm filename) | 🔲 |
| P4g | Rebuild Users on `ListPage`/`FormField` | `frontend/src/admin/UsersPage.jsx` (confirm filename) | 🔲 |
| P4h | Rebuild Publish Reviews presentation on `ListPage` primitives only (envelope/permissions unchanged) | `frontend/src/admin/PublishReviewsPage.jsx` | 🔲 |
| P4i | Playwright: search/filter/sort/page/back + CRUD/modal + lifecycle confirm, per rebuilt screen | `frontend/tests/admin.smoke.spec.js` + new specs as needed | 🔲 |
| P4j | Add axe checks to the above E2E specs; both themes at desktop breakpoints (1024/1280/1440) | same specs | 🔲 |
| P4k | Grep-verify no screen references pre-Phase-2 modal/confirm/toast/list markup (closes the Phase 2 acceptance deferred here) | — (verification only) | 🔲 |

### Checkpoint: Phase 4
- [ ] Every rebuilt screen: one hierarchy, one primary CTA, empty/no-result/error/no-permission states with a recovery action.
- [ ] E2E: search/filter/sort/page/back state restores correctly on every rebuilt list; axe clean (no new critical/serious).
- [ ] Both themes verified visually at 1024/1280/1440px for every rebuilt screen.
- [ ] `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:i18n`, `npm run test:e2e:ci` pass.
- [ ] Self-review against `skills/frontend-review.md` with findings fixed.

---

## Phase 5 — Operations Rebuild

| # | Task | Files | Status |
|---|---|---|---|
| P5a | Define the triage data sources (pending approvals, failed/invalid assets, not-ready content, recent activity) and how each maps to a Phase 4 filtered list URL | `frontend/src/admin/OpsOverviewPage.jsx`, `opsOverviewModel.js` | 🔲 |
| P5b | Rebuild `OpsOverviewPage` UI on the new primitives with deep links | `frontend/src/admin/OpsOverviewPage.jsx` | 🔲 |
| P5c | Playwright: each triage item navigates to the correct pre-filtered list/action | `frontend/tests/admin.smoke.spec.js` or new spec | 🔲 |

### Checkpoint: Phase 5
- [ ] Every triage item is actionable (direct action or correctly filtered list link); no dead-end summaries.
- [ ] E2E coverage for each triage-to-list link.
- [ ] Full frontend gate passes.
- [ ] Self-review against `skills/frontend-review.md` with findings fixed.

---

## Phase 6 — Cutover

| # | Task | Files | Status |
|---|---|---|---|
| P6a | Grep-verify zero references to pre-redesign admin CSS classes/components, then delete them | `frontend/src/admin/admin.css` and removed component files | 🔲 |
| P6b | Final i18n sweep: `check:i18n`, hardcoded-string audit | — | 🔲 |
| P6c | Full gate: `npm run lint`, `npm run test:unit`, backend `npm test`, `npm run build`, `npm run check:i18n`, `npm run check:bundle`, `npm run test:e2e:ci` (incl. axe), visual regression at 1024/1280/1440px × light/dark, Lighthouse accessibility desktop, then root `npm run release:verify` | — | 🔲 |
| P6d | Update `docs/03_CURRENT_STATE.md` to reflect the shipped Admin Console redesign | `docs/03_CURRENT_STATE.md` | 🔲 |
| P6e | Merge | — | 🔲 |

### Checkpoint: Phase 6 (Final)
- [ ] `npm run release:verify` green.
- [ ] No dead CSS/components left (manual/grep audit).
- [ ] Visual QA sign-off at all three breakpoints, both themes.
- [ ] `docs/03_CURRENT_STATE.md` reflects the new Admin Console.

---

## Explicit Non-Goals

See `SPEC.md` § 1.4 / `docs/14_ADMIN_CONSOLE_REDESIGN_PLAN.md` § Ngoài phạm vi
for the authoritative list (3D editors, viewer, schema, auth semantics, bulk
actions, saved views, command palette). Do not re-derive or duplicate that
list here — if it needs to change, change it in the spec first.
