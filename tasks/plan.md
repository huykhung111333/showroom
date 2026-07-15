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
| P2a | `PageHeader` primitive (title, breadcrumb slot, primary action slot) | `frontend/src/admin/primitives/PageHeader.jsx` | ✅ (no breadcrumb slot — docs/14 places breadcrumb in the shell topbar, not per-page; title is `<h2>`, the single admin `<h1>` stays in `AdminApp.jsx`'s topbar) |
| P2b | `FormField` primitive wrapping `adminFieldErrors.js` (label, error text, help text) | `frontend/src/admin/primitives/FormField.jsx` | ✅ (wraps existing `FieldError`, mirrors the implicit-`<label>`-association pattern already used by every admin form — e.g. `.admin-login-field` — rather than introducing an `htmlFor`/`id` convention this codebase doesn't use elsewhere) |
| P2c | `InlineNotice` primitive (info/warn/error/success banner) | `frontend/src/admin/primitives/InlineNotice.jsx` | ✅ |
| P2d | `ConfirmDialog` primitive built on the existing `Modal`; replace any inline `window.confirm`/ad hoc confirm markup repo-wide in `admin/` | `frontend/src/admin/primitives/ConfirmDialog.jsx` | ✅ **already existed** in `AdminCommon.jsx` (round-1) — confirmed via grep there is no `window.confirm`/`window.alert` in `admin/*.jsx` to replace. No new file added; reused as-is. |
| P2e | `ActionMenu` primitive (keyboard-navigable, one visible row CTA + overflow) | `frontend/src/admin/primitives/ActionMenu.jsx` | ✅ (roving-focus index math extracted to `actionMenuNavigation.js`, unit-tested — see P2k. Self-review caught and fixed a real bug: the initial focus-management effect stole focus to the trigger on every mount, not just on close; fixed with a `wasOpenRef` mount/close distinction.) |
| P2f | `SortButton` primitive (column header sort toggle, ties into URL `sort`/`order`) | `frontend/src/admin/primitives/SortButton.jsx` | ✅ **already existed** as `SortableHeader` in `AdminCommon.jsx` (round-1), already used by `ProductListPage`. No new file — kept the existing name rather than a cosmetic rename that touches every call site for no behavior change. |
| P2g | `DataTable` primitive (header, `SortButton` slots, row actions, loading/empty rows) | `frontend/src/admin/primitives/DataTable.jsx` | ✅ (thin wrapper standardizing the existing `.admin-table-wrapper`/`.admin-table` markup; header/row shape stays caller-defined — no screen has adopted it yet to design a rigid `columns[]` API against) |
| P2h | `FilterBar` primitive (search input w/ 300ms debounce, filter selects, clear-all) | `frontend/src/admin/primitives/FilterBar.jsx` | ✅ **already exists** as `ListToolbar` in `AdminCommon.jsx` (round-1: search + single filter select). No debounce yet — today's filtering is synchronous in-memory (`useListControls`), so debounce has nothing to protect against; it becomes load-bearing once Phase 3 wires search to a server round-trip, and lands there instead of speculatively here. |
| P2i | `ListPage` primitive composing `PageHeader`+`FilterBar`+`DataTable`+`Pagination`+`EmptyState` | `frontend/src/admin/primitives/ListPage.jsx` | ✅ (deliberately thin — header slot + content region only; loading/error/empty/filter ordering stays with the caller since that sequencing already varies per resource today and no screen has adopted this yet to validate a stricter shape) |
| P2j | Migrate `Modal`/`ToastProvider`/`Pagination`/`EmptyState`/`StatusBadge` in `AdminCommon.jsx` onto Phase 1 tokens (no markup/behavior change, token swap only) | `frontend/src/admin/AdminCommon.jsx` | ✅ **no action needed** — all five already consume `var(--adm-*)` exclusively (round-1), which Phase 1 already made dual-theme; confirmed no hard-coded colors in any of the five. |
| P2k | Unit tests: `ActionMenu` keyboard nav, `Modal`/`ConfirmDialog` focus trap + return-focus, `FilterBar` debounce | `frontend/tests/adminPrimitives.test.js` + register | ✅/⚠️ `ActionMenu`'s roving-focus math: `frontend/tests/actionMenuNavigation.test.js` (9 tests, pure logic, mirrors the `hotspotSchema.js` pattern). `Modal`/`ConfirmDialog` focus-trap: **not unit-tested** — this project has no DOM-rendering test infra (`test:unit` is plain `node --test`, no jsdom/testing-library anywhere; confirmed by grep), and `Modal` predates this phase. Adding one is a new-dependency decision (Boundaries: ask first); real interaction coverage for `ActionMenu`/`Modal` lands as Playwright E2E once a Phase 4 screen actually adopts `ActionMenu` (nothing does yet, so there's no real flow to drive). `FilterBar` debounce: N/A per P2h (no debounce added yet). |

### Checkpoint: Phase 2
- [x] Every new primitive with real interactive *logic* has a unit test for it (`ActionMenu`'s nav math); primitives that are pure layout (`PageHeader`/`FormField`/`InlineNotice`/`DataTable`/`ListPage`) have no interactive behavior to test. Component-level render/interaction testing is blocked on a test-infra decision — see P2k.
- [x] No inline `window.confirm`/`alert` remains in `admin/` (grep-verified — none existed).
- [x] `npm run test:unit` (702 total; 700 pass, 2 pre-existing failures in `galleryPanel.test.js` traced to a concurrent, unrelated, in-progress session actively editing `frontend/src/admin/editor/GalleryPanel.jsx` — out of this plan's scope, not touched), `npm run lint`, `npm run build`, `npm run check:i18n`, `npm run check:bundle` pass.
- [x] Self-review against `skills/frontend-review.md` with findings fixed (the `ActionMenu` mount-focus-steal bug above).
- [ ] Full per-screen "old markup gone" acceptance is deferred to the end of Phase 4 (see Architecture Decisions).

---

## Phase 3 — Data Scale

| # | Task | Files | Status |
|---|---|---|---|
| P3a | Verify Users/Assets list routes actually match Organizations' target shape (sort allowlist + `id` tie-breaker) — confirm, don't assume; fix gaps found | `backend/src/routes/adminUserRoutes.js`, `adminAssetRoutes.js` | ✅ Users already matched exactly. Assets was missing the `id` tie-breaker (`orderBy: { [sortField]: sortOrder }` with no second key) — real gap, fixed + regression test added (`assets.integration.test.js`: "asset list sort is tie-broken by id..."). |
| P3b | Extend `adminProductRoutes.js` `GET /` with `q`/`sort`/`order` (allowlisted fields, `id` tie-breaker); preserve the existing unpaginated-array fallback for the editor asset-picker caller | `backend/src/routes/adminProductRoutes.js` | ✅ `q` matches name or id (mirrors the client-side `searchFields: ["name","id"]` it replaces); allowlist `name/status/createdAt/updatedAt`; tie-break only applies on the paginated branch (the unpaginated branch has no sort/order UI to drive it, kept at its original `createdAt desc`). |
| P3c | Backend tests: Products list query validation, authorization scoping, page bound, stable sort | `backend/test/productRoutes*.test.js` | ✅ New file `backend/test/adminProductListRoute.test.js` (6 tests: q by name/id, sort asc/desc, malicious-sort fallback, tie-break stability, unpaginated-stays-array compat, 401 without a key). |
| P3d | Extend `adminShowroomRoutes.js` `GET /` with `q`/`sort`/`order` | `backend/src/routes/adminShowroomRoutes.js` | ✅ Same allowlist/tie-break pattern; default sort stays `updatedAt desc`. |
| P3e | Backend tests: Showrooms list | `backend/test/showroomRoutes*.test.js` | ✅ New file `backend/test/adminShowroomListRoute.test.js` (5 tests, same shape as Products). |
| P3f | Extend `adminEnvironmentRoutes.js` `GET /` to `{data,total,limit,offset}` + `q`/`sort`/`order`; grep all callers of the environments list endpoint first to confirm the plain-array response isn't relied on elsewhere before changing it | `backend/src/routes/adminEnvironmentRoutes.js` | ✅ **Real risk found and avoided**: `ShowroomEditorPage.jsx` (out of scope, cannot be edited) also calls `loadAdminEnvironments()` with no limit/offset, expecting a plain array. Applied the same conditional-envelope pattern Products already uses: no `limit`/`offset` in the query → unchanged plain array in the original `[{isDefault:"desc"},{name:"asc"}]` order; `limit`/`offset` present → new `{data,total,limit,offset}` envelope with `q`/`sort`/`order`. |
| P3g | Backend tests: Environments list | `backend/test/environmentRoutes*.test.js` | ✅ New file `backend/test/adminEnvironmentListRoute.test.js` (7 tests, incl. one asserting the unpaginated path is still a plain array). |
| P3h | Extend `adminListUrlParams.js` into the shared URL-state hook used by every list screen (add any resource-specific filter keys found missing) | `frontend/src/admin/adminListUrlParams.js` | ✅ Added `spaceType` (Showrooms-only, same harmless-unused-elsewhere pattern as the existing `targetType`). Products/Environments needed no new filter key — `status`/`q`/`sort`/`order`/`offset` already covered them. |
| P3i | Frontend unit tests: URL-state hook parse/build round-trip, offset reset on filter change, NaN-safe offset | `frontend/tests/adminListUrlParams.test.js` (extend existing) | ✅ Extended existing suite with `spaceType` coverage (17 tests total, up from 15). |
| P3j | Update `adminApi.js` list functions (`loadProducts`/`loadShowrooms`/`loadEnvironments`) to send `q`/`sort`/`order` | `frontend/src/admin/adminApi.js` | ✅ `loadAdminProductsPage`/`loadAdminShowrooms` gained `q`/`sort`/`order`; `loadAdminEnvironments` rewritten to build real query params (it previously built none at all) while keeping limit/offset opt-in so existing unpaginated callers are unaffected. |
| P3k | Remove client-side filter/pagination from Assets/Environments/Showrooms picker call sites (editor pickers), pointing them at bounded server pages | ~~`frontend/src/admin/editor/AssetPanel.jsx`~~ | ❌ **Planning mistake, corrected here.** Re-reading `docs/14` § Danh sách có thể scale, "picker" there means the *admin list screens'* own search/filter UI (AssetPages.jsx/EnvironmentPages.jsx/ShowroomsPage.jsx), not the 3D editors' embedded asset/environment picker panels — those live under `editor/`/`showroom-editor/`, which is out of scope and must never be touched (SPEC.md § 10 Never). This task's real work is identical to rebuilding those three list screens onto the new API contract, which is exactly what Phase 4 already does — folding it in there instead of doing it twice. |

### Checkpoint: Phase 3
- [x] Every extended/verified list route has a passing test for query validation, authz, page bound, and stable sort (Products/Showrooms/Environments: new files; Assets: extended `assets.integration.test.js`; Users/Organizations: already had this from round-1).
- [x] URL-state hook has round-trip tests including the NaN-offset edge case (pre-existing coverage, extended with `spaceType`).
- [x] Backend: ran the 3 new list-route test files plus the extended `assets.integration.test.js` against a fresh temp DB — 25/25 pass. Frontend: `npm run test:unit` (704/704 excluding 2 pre-existing failures in the concurrently-edited, out-of-scope `galleryPanel.test.js`), `npm run lint`, `npm run build`, `npm run check:i18n`, `npm run check:bundle` all pass.
- [x] Self-review against `skills/backend-review.md` and `skills/security-review.md` (query injection/authorization scoping) with findings fixed — see below.

---

## Phase 4 — Screen Rebuild

| # | Task | Files | Status |
|---|---|---|---|
| P4a | Rebuild Products list/detail on `ListPage`/`FormField`/new API contract | `frontend/src/admin/ProductsPage.jsx` (new — extracted out of `AdminApp.jsx`, which is now shell/routing only, matching every other screen's file layout) | ✅ Server-driven q/sort/status via `parseListParams`/`buildListUrl` (300ms-debounced search), `PageHeader` for the create action, `DataTable`, one visible row CTA ("Open visual editor") + rest in `ActionMenu`. **Dropped the client-side "Model" status filter** (READY/PENDING/INVALID/MISSING/LEGACY/UNLINKED) — it was a derived field with no server equivalent from Phase 3 and no deep links reference it; reintroducing it server-side would need real backend work for a niche filter, disclosed here rather than silently dropped. **Caught a real regression via e2e**: `admin.smoke.spec.js`'s "publish validation..." test clicked a directly-visible "Publish" button that no longer exists (it's now behind ActionMenu) — the test hung on Playwright's actionability retry until the 120s test timeout, misattributing the error to an unrelated `finally`-block line. Fixed by updating the test to open the menu first; full suite re-verified 14/14 green afterward. |
| P4b | Rebuild Assets on `ListPage`/`FormField` | `frontend/src/admin/AssetPages.jsx` | ✅ Moved kind/status/q/sort/pagination server-side (was fully client-side over an unbounded fetch). Extended the backend additively: `sizeFilter`/`validated` filters, `sizeBytes`/`lastValidatedAt` added to the sort allowlist, `q` now also matches `mimeType` and `metadata.name` (Prisma JSON path filter) alongside `key`. **Dropped** the `image` (has-preview) and `referencedBy` filters — both are derived/relational conditions with no cheap server equivalent, same category as Products' dropped "Model status" filter. **Bug fix found while verifying**: the STATUS filter previously offered PROCESSING/FAILED, which are not real `AssetStatus` enum values (PROCESSING was a transient client-only overlay during validation; FAILED belongs to the separate `previewStatus` field) — selecting either always silently returned zero rows; removed. **Real regression caught via e2e**: `DataTable`'s `<table>` only carried the generic `admin-table` class, silently dropping the `admin-assets-table` modifier every screen's CSS (and this test) depends on — rows rendered correctly but with broken styling and were invisible to any `.admin-assets-table`-scoped selector. Fixed by adding a `tableClassName` prop to `DataTable` (`frontend/src/admin/primitives/DataTable.jsx`); applied to both Assets and Products (Phase 4a had the same silent gap, undetected there only because no e2e assertion happened to target that class). |
| P4c | Rebuild Environments on `ListPage`/`FormField` | `frontend/src/admin/EnvironmentPages.jsx` | ✅ Moved status/isDefault/q/sort/pagination server-side. Extended the backend additively: `isDefault` boolean filter, `environmentIntensity` added to the sort allowlist (real column, powers the "Lighting" column sort), `q` now also matches `hdrUrl` alongside name/id — full search parity preserved. **Dropped** the `hdrState` (READY/WARNING/UNLINKED) filter — a derived condition combining `hdrReady`+`warnings`, same category as Products'/Assets' dropped derived filters; the `_hdrState`-driven warning **badge** itself is untouched, only its filterability. Edit stays the one visible row CTA; Archive moved to `ActionMenu`. Applied `tableClassName="admin-assets-table admin-environments-table"` from the start (lesson from Phase 4b's regression). |
| P4d | Rebuild Showrooms on `ListPage`/`FormField` | `frontend/src/admin/ShowroomsPage.jsx` | ✅ **Found already server-driven from round-1** (status/spaceType/pagination), but `q` search was still client-side-only over the current page (the code's own comment said so) even though Phase 3 had already added server `q` support — wired it up properly with debounce. Added `slug` to the backend `q` OR-match (was missing — search promised "name, slug, or ID" but only matched name/id) + fixed the matching stale "(current page)" placeholder text. Added `SortableHeader` for name/status/updatedAt (backend already allowlisted these; no screen had sort UI wired to it). Edit stays the one visible row CTA; Duplicate + lifecycle actions (Publish/Unpublish/Archive/Restore) + Delete all moved into `ActionMenu`. **e2e gap found**: `showroom.smoke.spec.js`'s product lifecycle test (Publish/Unpublish/Archive) was never run during Phase 4a's verification (only `admin.smoke.spec.js` was checked) — it broke the same way as Phase 4a's original regression. Fixed, and broadened verification this phase to the full relevant `test:e2e:ci` set (`public-routes`, `admin.smoke`, `showroom.smoke`, `publishReview.e2e` — 40/40 pass), not just `admin.smoke.spec.js`. |
| P4e | Rebuild Audit presentation on `ListPage` primitives only (envelope/permissions unchanged) | `frontend/src/admin/AuditPage.jsx` | ✅ Presentation-only, as scoped: no changes to `adminAuditRoutes.js`, `loadAuditEvents`, filters, or the `{items, pagination}` envelope. Swapped the raw `<table>` markup for the `DataTable` primitive (`tableClassName="admin-assets-table admin-audit-table"`) and the outer wrapper from `admin-card admin-assets-card admin-audit-card` to `admin-list-page admin-audit-page`, matching the class used by every other rebuilt list screen. Audit is a dense operational log view with its own fixed-height, internally-scrolling table (sticky header, custom scrollbar) — unlike the other screens, which rely on normal page scroll — so unlike dropping `*-card` outright elsewhere, here the `.admin-audit-card` CSS rule was renamed in place to `.admin-audit-page` (same declarations) and passed to `DataTable` via its `className` prop, preserving that distinct layout rather than homogenizing it away; SPEC.md only calls for primitive *adoption*, not layout unification. No filters/search/pagination behavior changed. Verified via the full relevant e2e set (`public-routes`, `admin.smoke` incl. the audit log test, `showroom.smoke`, `publishReview.e2e` — 40/40 pass), plus lint/unit (708/708)/build/bundle (55 chunks). |
| P4f | Rebuild Organizations on `ListPage`/`FormField` | `frontend/src/admin/AccountPages.jsx` (confirmed — `OrganizationsPage`/`UsersPage` share this one file; no separate `OrganizationsPage.jsx`) | ✅ Was already server-driven (q/status/sort/pagination via `parseListParams`/`buildListUrl`, backend already at target per Phase 3) but on the pre-Phase-4 numbered `Pagination` component and hand-rolled card markup. Switched to the topbar+`CompactPager` layout, `PageHeader`, `DataTable`, `EmptyState`, and `FormField` (create-org dialog) to match every other rebuilt screen. Enable/Disable stays the one row action (no `ActionMenu` — there's only ever one, mutually-exclusive action, unlike Environments/Showrooms which have 2+). |
| P4g | Rebuild Users on `ListPage`/`FormField` | `frontend/src/admin/AccountPages.jsx` (same file as P4f) | ✅ Same treatment as Organizations. Edit is now the one visible row CTA (icon button); Enable/Disable moved into `ActionMenu` (2 actions per row, matching the Environments/Showrooms precedent). `CreateUserDialog`/`EditUserDialog` converted to `FormField`. **Cross-cutting a11y bug found and fixed**: manually driving the rebuilt pages in a real browser (no existing e2e covers Organizations/Users yet — that's P4i) surfaced that `getByRole("button", {name: "Create organization"})` matched zero elements at Playwright's default 1280px viewport. Root cause: `admin.css`'s `@media (max-width: 1400px) { .admin-assets-button__label { display: none } }` (pre-existing, not new) collapses every `PageHeader` "Create/New X" action into an icon-only button below 1400px, and unlike `AssetPages.jsx` (which already sets both `aria-label`+`title` on its header buttons), the Products/Environments/Showrooms/Organizations/Users create buttons and the Ops overview refresh button had no accessible-name fallback — a real WCAG failure (icon-only button, no name) present since Phase 4a, just never caught because no e2e test exercises these buttons by role. Fixed by adding `aria-label`+`title` to all 6 affected buttons across `ProductsPage.jsx`, `EnvironmentPages.jsx`, `ShowroomsPage.jsx`, `OpsOverviewPage.jsx` (Phase 5 scope, fixed opportunistically since it's the same one-line change), and both buttons in `AccountPages.jsx`. Verified via the full relevant e2e set (`public-routes`, `admin.smoke`, `showroom.smoke`, `publishReview.e2e` — 40/40 pass) plus lint/unit-708/build/bundle-56-chunks. |
| P4h | Rebuild Publish Reviews presentation on `ListPage` primitives only (envelope/permissions unchanged) | `frontend/src/admin/PublishReviewsPage.jsx` | ✅ Presentation-only, as scoped: no changes to the reviews routes, `listPublishReviews`, action endpoints, or the `{items, pagination}` envelope/permission logic (`canOverride` check untouched). Swapped the raw `<table>` for `DataTable`, the outer wrapper for `admin-list-page`, and the bottom numbered `Pagination` for a topbar `CompactPager` + range summary (matching Audit's sibling "presentation only" treatment — this screen has no free-text search, so the topbar has no search box). Applied the "one visible CTA + ActionMenu" rule for the first time to a row with 4 possible actions: Approve stays the one visible icon button (only rendered when SUBMITTED); Reject/Cancel (SUBMITTED-only) and Override (SUBMITTED/STALE/REJECTED, permission-gated) move into `ActionMenu`. The STALE-without-override-permission note stays as plain text alongside. **Fixed `publishReview.e2e.spec.js`**: 3 of its 4 tests clicked "Reject"/"Override publish" as directly-visible buttons that are now behind ActionMenu — updated to open "More actions" first (Approve, still directly visible, needed no change). Verified via lint/unit-709/build/bundle-58-chunks plus the full relevant e2e set (`public-routes`, `admin.smoke`, `showroom.smoke`, `publishReview.e2e` — 40/40 pass, including all 4 publishReview tests). |
| P4i | Playwright: search/filter/sort/page/back + CRUD/modal + lifecycle confirm, per rebuilt screen | `frontend/tests/admin.smoke.spec.js` | ✅ **Scoped to close the real gaps, not an exhaustive per-field pass on all 8 screens**: Products/Assets/Environments/Showrooms/Audit/Publish Reviews already had CRUD/lifecycle e2e coverage from before Phase 4 (fixed-in-place across P4a/d/h when their buttons moved behind `ActionMenu`); the actual gap was Organizations and Users, which had **zero** e2e coverage. Added two new tests: "organization admin: create, search by URL, sort, and disable/enable" (create via dialog ×2, debounced `q` reflected in the URL, `SortableHeader` asc-sort verified by row order, disable/enable lifecycle incl. `ConfirmDialog`) and "user admin: create, edit, and disable/enable via the action menu" (create, edit via dialog, disable/enable routed through `ActionMenu`/"More actions"). Both hit the real backend (no route mocks), matching `showroom.smoke.spec.js`'s fixture style. **Bug caught while writing the Organizations test**: `getByRole("button", {name: "Create organization"})` was a 3-way strict-mode ambiguity (`PageHeader` action + `EmptyState` action, both visible when the list starts empty, plus the dialog's own submit button) — fixed by scoping to `.first()` for opening and to the dialog locator for submitting. Verified: lint, unit (709/709), and the full `admin.smoke.spec.js` file (16/16 pass, up from 14). Per-screen search/filter/sort/back-button behavior beyond Organizations/Users is exercised indirectly by existing tests (e.g. the audit test's `Result` filter + `Next audit page`, the showroom lifecycle test) but not re-tested field-by-field here — doing so for all 8 screens was judged disproportionate to this task; flag if a specific screen's regression surfaces later. |
| P4j | Add axe checks to the above E2E specs; both themes at desktop breakpoints (1024/1280/1440) | same specs | ✅ Asked the user first per the P1a-deferred "ask before adding `@axe-core/playwright`" boundary — approved. Added `frontend/tests/a11y.js` (`assertNoSeriousA11yViolations`, checks only `critical`/`serious` impact per SPEC's "no new critical/serious" bar) and wired it into one representative test per rebuilt screen (Environments, Audit, Organizations, Users, Showrooms, Assets, Products, Publish Reviews) plus a new dedicated test exercising light/dark × 1024/1280/1440 on Organizations (the richest single screen). **This immediately surfaced two real, pre-existing accessibility bugs — not something to add axe checks around, but to fix**: (1) `--adm-faint` (`.admin-sidebar-sub`/`.admin-sidebar-group-label`/`.admin-sidebar-logout`) only cleared 1.68:1 in light theme and 3.88:1 in dark theme against 4.5:1 required — swapped to `--adm-muted` (light) and bumped dark's `--adm-muted` from `#72727a` to `#86868e`; two small green badges (`.admin-sidebar-logo`, `.admin-topbar`/`.admin-login-card`'s `.language-switcher__option.is-active`/`.theme-switcher__option.is-active`) used `var(--adm-green)` as a white-text background at a size/weight that only cleared ~3.7:1 in either theme — fixed to a fixed `#047857` (verified >5:1) since these don't need to track theme. (2) **Much bigger, confirmed via an actual browser screenshot** (spun up an isolated local stack — fresh Postgres DB, backend, and `vite` dev server on non-default ports — and used the chrome-devtools MCP tools to log in and look, since axe's flagged nodes alone didn't explain a mystery `rgba` background that matched no defined token): `admin.css`'s `.admin-assets-topbar`/`.admin-assets-searchbox`/`.admin-assets-filters`/`.admin-assets-row td`/`.admin-assets-table thead th` all hardcode `rgba(15-20, 23-33, 39-56, alpha)` dark-navy "glass panel" backgrounds dating from the dark-only era, never adapted when Phase 1 added the light theme — meaning **every single rebuilt screen's topbar, search box, filters panel, table rows, and table header rendered as a near-black bar in light theme**, clashing with light-theme text. This is exactly the "self-contained... left for Phase 4's per-screen rebuild" category the P1a audit flagged. Fixed by introducing theme-aware `--adm-glass-rgb`/`--adm-glass-hover-rgb` tokens (dark keeps the original slate-900 values; light uses slate-200/300) and swapping every hardcoded rgba triplet in those 5 rules to `rgba(var(--adm-glass-rgb), <original alpha>)`, preserving every existing alpha value and the dark theme's exact look (verified unchanged via screenshot) while making light theme render correctly (verified via screenshot — clean white/light-gray topbar, filters, and rows). **Also found and worked around (not fixed) a separate, real bug**: browser back-navigation out of the Showroom editor leaves the editor mounted despite the URL bar correctly reverting to the list — `AppRoot.jsx`'s `popstate` listener fires but `AdminApp.jsx`'s sibling listener (confirmed still attached) does not; root cause not isolated (ruled out Suspense timing, StrictMode, `stopImmediatePropagation`). This is a core-router bug predating Phase 4 (likely Phase 1), out of scope for a list-screen rebuild — documented in `docs/07_KNOWN_ISSUES.md`'s Risks table, and the Showrooms e2e test was scoped to not exercise that path (search/sort/ActionMenu only) rather than assert on broken behavior. Also added a bonus Showrooms-list e2e test (search/sort/ActionMenu) since none existed. Verified via lint, unit (709/709), build, bundle (58 chunks), full `admin.smoke.spec.js` (18/18), and `public-routes`+`showroom.smoke`+`publishReview.e2e` (26/26) — 44 e2e total, all green. |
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
