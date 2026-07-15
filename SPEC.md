# SPEC — Admin Console Big-Bang Redesign

Status: **Approved for implementation** · Owner: Showroom team · Created: 2026-07-15.

> Supersedes the previous `SPEC.md` (Hotspot Feature Rework, shipped 2026-07-11).
> That content is preserved in git history and is not lost.

This spec turns `docs/14_ADMIN_CONSOLE_REDESIGN_PLAN.md` (approved, source of
truth for scope/architecture decisions) into an implementable, phased task
list. Read `docs/14_ADMIN_CONSOLE_REDESIGN_PLAN.md` first — this document adds
the current-codebase grounding and phase-by-phase acceptance detail needed to
execute it; it does not restate every decision already made there.

Read alongside `docs/02_ARCHITECTURE.md`, `docs/03_CURRENT_STATE.md`,
`docs/05_DECISIONS.md`, and the review skills in `skills/`.

---

## 1. Objective

### 1.1 Problem

The Admin Console (everything under `/admin` except the 3D product/showroom
editors and viewer) has grown incrementally across the account-system,
publish-approval, and i18n efforts. A partial "round 1" pass
(`docs/13_ADMIN_UI_REDESIGN_PLAN.md`, Phases 0-4) already unified the modal
primitive, added `Pagination`/`EmptyState`/`StatusBadge`/`ToastProvider` to
`AdminCommon.jsx`, and — per the currently uncommitted working tree — started
a URL-state list contract (`adminListUrlParams.js`) and a Zod field-error
helper (`adminFieldErrors.js`) for Organizations/Users/Publish Reviews. But the
result is inconsistent: some lists (Organizations, Users, Assets) are
server-driven with `q`/`sort`/`order`/`limit`/`offset`; others (Products,
Showrooms) only support `status`/one other filter with a fixed sort order; and
Environments has no pagination or search at all (`GET /admin/environments`
returns a plain array). There is no dual-theme design token system (dark-only
per `docs/05_DECISIONS.md`), no desktop-only gate, and page-level component
patterns (list header, filter row, confirm dialogs) are duplicated per screen
rather than shared.

### 1.2 Goal

Ship a single, consistent, accessible **Showroom Operations Console**:
one shell, one navigation IA, one primitive component set, one list contract
(URL-state, server-driven search/sort/filter/page), light+dark themes, and
desktop-only responsive support (≥1024px) — as specified in
`docs/14_ADMIN_CONSOLE_REDESIGN_PLAN.md`. This is a **big-bang cutover**: no
shipping period with old and new admin UI mixed.

### 1.3 Target users

- **Org/system admins and editors** using `/admin` to manage products,
  showrooms, environments, assets, organizations, users, audit, and publish
  approvals.

### 1.4 Non-goals

Per `docs/14_ADMIN_CONSOLE_REDESIGN_PLAN.md` § Ngoài phạm vi: the 3D editors
(`ProductVisualEditorPage`, `ShowroomEditorPage`, `editor/`,
`showroom-editor/`, `viewer/`, `canvas/`), the public viewer, Prisma schema,
session/CSRF auth semantics, authorization/permission semantics, existing
mutation business contracts, bulk actions, saved views, and command palette.

---

## 2. Scope & Phasing

Each phase leaves the Admin Console in a working, gate-green state, but
because this is a big-bang redesign, phases 1-5 run on a **feature branch**
(not `main`) and the old admin UI stays live in the app until Phase 6
("Cutover") flips the switch. This differs from the Hotspot spec's
independently-shippable phases — see § 9 Rollout.

| Phase | Theme | Ships |
|------|-------|-------|
| **1** | Foundation | Dual-theme design tokens (surface/text/border/status/focus/elevation/spacing/radius/icon/z-index/motion), theme preference (`system\|light\|dark`, localStorage + OS default), desktop-only gate (<1024px guidance screen), accessibility baseline (focus rings, reduced motion), new admin shell + workflow-grouped navigation IA |
| **2** | Shared system | Complete primitive set (`PageHeader`, `ListPage`, `FilterBar`, `DataTable`, `SortButton`, `Pagination`, `EmptyState`, `StatusBadge`, `ActionMenu`, `Modal`, `ConfirmDialog`, `FormField`, `InlineNotice`, `Toast`); every screen migrated off ad hoc list/modal/toast markup onto these primitives |
| **3** | Data scale | Products/Showrooms/Environments list APIs extended to the `{ data, total, limit, offset }` contract with server `q`/`sort`/`order`/allowlisted filters and `id` tie-breaker; admin API client and URL-state list hook (`adminListUrlParams.js`) used by all list screens; backend tests for query validation/authorization/page bound/stable sort |
| **4** | Screen rebuild | Products, Assets, Environments, Showrooms, Audit, Organizations, Users, Publish Reviews rebuilt on the new shell/list/form primitives |
| **5** | Operations rebuild | `OpsOverviewPage` becomes a triage queue (pending publish approvals, failed/invalid assets, not-ready content, recent activity), each item linking to its action or a pre-filtered list |
| **6** | Cutover | Delete old admin CSS/component/list-pattern code; final i18n pass; full gate (lint, unit, backend tests, build, `check:i18n`, admin E2E incl. axe, visual regression, Lighthouse a11y) green; merge |

Phase 3 depends on Phase 1's shell existing (so rebuilt list pages have
somewhere to render); Phase 4 depends on Phases 2 and 3 (primitives + API
contract) for every screen it touches; Phase 5 depends on Phase 4's list
primitives (triage items link into rebuilt filtered lists); Phase 6 depends on
all prior phases being gate-green.

---

## 3. Architecture Grounding (current codebase, verified 2026-07-15)

### 3.1 Shell & routing

`frontend/src/admin/AdminApp.jsx` is the single admin shell: it resolves
`parseAdminRoute(pathname)` to a `route.kind`, gates on `me`/auth/forced
password change, renders a fixed sidebar (`NAV_ITEMS`, permission-filtered via
`visibleNavItems`) and topbar (`h1` page title, `ShortcutHelp`,
`LanguageSwitcher`), and switches over ~13 route kinds in `<main
className="admin-main">`. The 3D editors render outside this shell (own
`ToastProvider`, no sidebar/topbar). Phase 1's new shell replaces the
`admin-sidebar`/`admin-topbar` markup and `NAV_ITEMS` grouping in place; the
route table and the 3D-editor early-returns are unchanged (out of scope).

### 3.2 Existing primitives (`frontend/src/admin/AdminCommon.jsx`)

Already implemented: `useBodyScrollLock`, a portal `Modal`, `ToastProvider`/
`useToast` (capped at 4 visible toasts, `role="log"` `aria-live="polite"`),
`Pagination` (page-based, `aria-live` label), `EmptyState`, `StatusBadge`
(status→i18n-key/class map). Not yet componentized as shared primitives:
`PageHeader`, `ListPage`, `FilterBar`, `DataTable`, `SortButton`,
`ActionMenu`, `ConfirmDialog`, `FormField`, `InlineNotice`. A separate,
unrelated generic kit already exists at `frontend/src/components/ui/`
(`Button`, `Badge`, `IconButton`, `Tooltip`) — confirm during Phase 1 whether
Admin primitives should build on this kit or stay admin-scoped; do not
silently duplicate variant/size enums between the two.

### 3.3 List API contract — current state per resource

Target contract (`docs/14` § Danh sách có thể scale): `{ data, total, limit,
offset }`, backend whitelist query params, `id` tie-breaker on sort.

| Resource | Route file | Current state |
|---|---|---|
| Organizations | `adminOrganizationRoutes.js` | **Already at target.** `parsePagination`, allowlisted `SORT_FIELDS`, `q` via `OR contains`, `orderBy: [{sortField}, {id:"asc"}]`, returns `{data,total,limit,offset}`. |
| Users | `adminUserRoutes.js` | Already at target per `loadUsers()` client helper (`organizationId,role,status,q,sort,order,limit,offset`) — verify server side matches Organizations' pattern exactly during Phase 3 (do not assume; confirm sort allowlist + tie-breaker exist). |
| Assets | `adminAssetRoutes.js` | Partial: server `q`/`kind`/`status`/`tags` filtering exists; verify sort/tie-breaker parity with target during Phase 3. |
| Products | `adminProductRoutes.js` | **Needs extension.** Only `status`/`assetId` filters, fixed `orderBy: {createdAt:"desc"}`, no `q`, no `sort`. Pagination is conditional on the caller passing `limit`/`offset` (falls back to a plain unpaginated array for the editor's asset-picker caller — preserve that backward-compat path, it's used outside the admin list screen). |
| Showrooms | `adminShowroomRoutes.js` | **Needs extension.** Only `status`/`spaceType` filters, fixed `orderBy: {updatedAt:"desc"}`, no `q`, no `sort`. |
| Environments | `adminEnvironmentRoutes.js` | **Needs the most work.** No pagination, no filtering, returns a plain array ordered `[{isDefault:"desc"},{name:"asc"}]`. Must become `{data,total,limit,offset}` while keeping `isDefault` sorting first as the default (or an explicit `sort=isDefault` option) since the viewer/editor pickers may rely on defaults surfacing first — check callers before changing default order. |
| Audit | `adminAuditRoutes.js` | Intentionally different envelope: `{ items, pagination: {limit,offset,total,nextOffset} }`, strict allowlist query validator, permission-scoped `where`. Per `docs/14` § Danh sách có thể scale, Audit and Publish Reviews **keep their existing response semantics and permission logic** — they adopt the shared *frontend* list primitive (`ListPage`/`FilterBar`/`DataTable`/`Pagination`), not the `{data,total,limit,offset}` envelope. Do not change this route's response shape. |
| Publish Reviews | (confirm route file in Phase 3) | Same rule as Audit: frontend primitive adoption only, no business/permission semantics change. |

### 3.4 Theming

`docs/05_DECISIONS.md` currently documents a deliberate **dark-only** admin
decision from the round-1 redesign. Phase 1 supersedes that specific decision
with dual-theme per `docs/14` (this is an explicit, approved reversal — record
it as a new dated entry in `docs/05_DECISIONS.md`, don't silently overwrite
the old entry).

### 3.5 i18n

All Admin strings already route through `react-i18next` (`admin`/`common`
namespaces, `en`/`vi`). New primitives and rebuilt screens must follow the
same convention; run `npm run check:i18n` every phase.

---

## 4. Commands

```powershell
# Full release gate (run before declaring any phase done)
npm run release:verify

# Backend
cd backend
npm ci
npm run prisma:generate
npm test

# Frontend
cd frontend
npm ci
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run check:i18n
npm run test:e2e:ci
```

---

## 5. Detailed Feature Spec

### 5.1 Phase 1 — Foundation

- Design tokens: semantic CSS custom properties for surface/text/border/
  status/focus/elevation/spacing/radius/icon, plus z-index and motion scales,
  each mapped per theme (`:root[data-admin-theme="light"]` /
  `[data-admin-theme="dark"]`, resolved from `system` via
  `prefers-color-scheme` when no explicit override is stored). No
  hard-coded color/spacing literals in any new or touched admin CSS.
- Theme preference: `system|light|dark`, stored in `localStorage`
  (separate key from the existing i18n `showroom.language` key), applied
  before first paint to avoid a flash of the wrong theme, switchable from the
  topbar.
- Desktop gate: below 1024px, render a full-screen "use a larger screen"
  guidance state instead of any admin route content (including login).
- Accessibility baseline: visible focus ring token used consistently,
  `prefers-reduced-motion` fallback for all new motion, `admin-main`
  lands focus appropriately on route change (confirm current behavior first).
- Shell/nav: rebuild `admin-sidebar`/`admin-topbar` markup on the new tokens
  with the four workflow groups from `docs/14` (Công việc / Nội dung / Thư
  viện / Quản trị); keep `visibleNavItems`/permission-filtering logic as-is.

**Acceptance:** theme switch persists across reload and reflects OS default
when unset; <1024px shows the gate screen on every admin route including
login; axe reports no new critical/serious violations on the shell; existing
`admin.smoke.spec.js` navigation assertions pass against the new shell
(update selectors, not behavior).

### 5.2 Phase 2 — Shared system

Componentize the primitives listed in § 3.2/docs/14 § Design system, moving
existing logic (`Modal`, `ToastProvider`, `Pagination`, `EmptyState`,
`StatusBadge`) to the new token set and adding the missing ones
(`PageHeader`, `ListPage`, `FilterBar`, `DataTable`, `SortButton`,
`ActionMenu`, `ConfirmDialog`, `FormField`, `InlineNotice`). Replace every
screen's bespoke modal/confirm/toast/list-header markup with these
primitives — this phase does **not** yet touch list API calls (that's Phase
3); it's a like-for-like UI substitution against existing data-fetching.

**Acceptance:** no screen still uses the pre-Phase-2 modal/confirm/toast
markup (grep-verified); one row max one visible CTA with the rest in
`ActionMenu`; archive/delete always confirm via `ConfirmDialog`; unit tests
for `ActionMenu` keyboard nav and `Modal` focus trap/return-focus.

### 5.3 Phase 3 — Data scale

Extend Products/Showrooms/Environments per § 3.3 to the `{data,total,limit,
offset}` contract (additive query params only, per `docs/14` § Rủi ro: no
schema/mutation-contract changes). Verify Users/Assets already match the
target shape exactly (sort allowlist + `id` tie-breaker) rather than assuming.
Build/extend `adminListUrlParams.js` into the shared URL-state hook used by
every list screen (`q`, filters, `sort`, `order`, `limit`, `offset`; 300ms
search debounce; back/refresh/share-link restore state). Update
`adminApi.js` list functions to match. Remove client-side filtering/pagination
from Assets/Environments/Showrooms callers.

**Acceptance:** backend tests per extended route for query validation,
authorization scoping, page-size bound, and stable sort (repeated
values don't reshuffle across pages); frontend unit tests for the URL-state
hook (parse/build round-trip, offset reset on filter change, NaN-safe
offset).

### 5.4 Phase 4 — Screen rebuild

Rebuild Products, Assets, Environments, Showrooms, Audit, Organizations,
Users, Publish Reviews on `PageHeader`/`ListPage`/`FilterBar`/`DataTable`/
`FormField`, using the Phase 3 API contract for search/sort/filter/page.
Audit and Publish Reviews keep their existing response envelope and
permission/business logic (§ 3.3) — only the presentation layer changes.
Native `<select>` for small enums; searchable combobox only for large/remote
resources (asset, organization, HDR) per `docs/14`.

**Acceptance:** each screen has one clear hierarchy, one primary CTA, and
empty/no-result/error/no-permission states with a recovery action; Playwright
coverage per screen for CRUD/modal, lifecycle confirm, search/filter/sort/
page/back, both themes at desktop breakpoints; axe added to E2E with no new
critical/serious violations.

### 5.5 Phase 5 — Operations rebuild

Rebuild `OpsOverviewPage` as a triage queue: pending publish approvals,
failed/invalid assets, not-ready content, recent activity — each item links
to its action or the corresponding pre-filtered Phase 4 list (reuse the
Phase 3 URL-state contract to deep-link filters, e.g. `?status=INVALID`).

**Acceptance:** every triage item is actionable (direct action or filtered
list link, no dead-end summaries); Playwright coverage for the queue linking
correctly into each target list with the right filter applied.

### 5.6 Phase 6 — Cutover

Delete the pre-redesign admin CSS classes/components/list patterns that
Phase 2-5 replaced (grep-verified zero remaining references before deletion).
Final i18n sweep. Full gate green: `npm run lint`, `npm run test:unit`,
backend `npm test`, `npm run build`, `npm run check:i18n`, admin E2E
(including axe), visual regression at 1024/1280/1440px × light/dark, and
Lighthouse accessibility (desktop). Merge — this is the only phase that
changes what ships to users; all prior phases live on the feature branch.

**Acceptance:** `npm run release:verify` green; no dead CSS/components left
(a follow-up unused-export/class audit, not a new automated gate); visual QA
sign-off at all three breakpoints in both themes.

---

## 6. Project Structure (indicative, not exhaustive)

```
frontend/src/admin/
  admin.css                        # token-based rewrite, old rules removed in Phase 6
  AdminApp.jsx                      # shell/nav markup rebuilt (Phase 1), route table unchanged
  AdminCommon.jsx                   # primitives migrated/extended (Phase 1-2)
  adminListUrlParams.js             # extended into the shared URL-state hook (Phase 3)
  adminFieldErrors.js               # reused as-is unless a screen rebuild needs more
  adminApi.js                       # list functions updated to the extended contract (Phase 3)
  theme.js                          # NEW — theme resolution/storage (Phase 1)
  primitives/                       # NEW — PageHeader, ListPage, FilterBar, DataTable,
                                     #   SortButton, ActionMenu, ConfirmDialog, FormField,
                                     #   InlineNotice (Phase 2; exact file layout is an
                                     #   implementation choice, not a spec requirement)
  ProductEditors.jsx, AssetPages.jsx, EnvironmentPages.jsx, ShowroomsPage.jsx,
  AuditPage.jsx, OrganizationsPage.jsx(?), UsersPage.jsx(?), PublishReviewsPage.jsx,
  OpsOverviewPage.jsx               # rebuilt Phase 4-5 on the new primitives

backend/src/routes/
  adminProductRoutes.js, adminShowroomRoutes.js, adminEnvironmentRoutes.js
                                     # extended query support, additive only (Phase 3)
backend/test/
  productRoutes*.test.js, showroomRoutes*.test.js, environmentRoutes*.test.js
                                     # new query/authorization/pagination coverage (Phase 3)

docs/05_DECISIONS.md                # new dated entry: dual-theme supersedes dark-only
docs/03_CURRENT_STATE.md            # updated once Phase 6 cuts over
```

---

## 7. Code Style

- React 19 function components, ESM, match existing admin patterns.
- No new runtime dependency without asking first (per Boundaries).
- Every new user-facing string via `react-i18next`, `admin`/`common`
  namespaces, both `en` and `vi`.
- Follow `skills/frontend-review.md`, `skills/backend-review.md`,
  `skills/security-review.md` for every phase's self-review pass.
- No abstraction beyond primitives used by ≥3 screens (per `docs/14` § Rủi ro).

---

## 8. Testing Strategy

- **Backend:** query validation, authorization, page bound, stable sort,
  URL-to-result mapping for every extended/verified list route (Phase 3).
- **Frontend unit:** theme resolution/override, URL-state list hook,
  `ActionMenu`, `Modal` focus/dirty guard (Phases 1-3).
- **Playwright:** login, navigation, CRUD/modal, lifecycle confirm,
  search/filter/sort/page/back, account context, both themes at desktop
  breakpoints (Phase 4-5); axe added to E2E, no new critical/serious
  violations.
- **Definition of done per phase:** new tests green, existing suites green,
  `npm run release:verify` green, self-review pass against the relevant
  `skills/*.md` file(s) with findings fixed before moving to the next phase.

---

## 9. Rollout

Phases 1-5 land as ordinary incremental commits on the current feature branch
(`fix/source-audit-remediation` or a dedicated follow-on branch — confirm
before Phase 1's first commit if the existing branch should keep accumulating
this work or a new branch should be cut). The pre-redesign admin UI keeps
serving traffic until Phase 6, which is the single cutover point: delete old
code, run the full gate, and merge. No feature flag — the existing branch/PR
review process is the gate (per `docs/14`, big-bang means no dual UI in
production, not no branch isolation during development).

---

## 10. Boundaries

**Always**
- Keep list API changes additive (new query params only); never change
  existing mutation contracts, schema, or auth/permission semantics.
- Keep Audit/Publish Reviews' existing response envelope and business logic;
  only their presentation layer changes.
- Update `docs/` (`03_CURRENT_STATE.md`, `05_DECISIONS.md`) when architecture
  or a prior decision changes; keep this SPEC in sync with material
  deviations, same convention as the superseded Hotspot SPEC.
- Run `npm run release:verify` before declaring any phase done.
- Both `en` and `vi` i18n strings for every new label.

**Ask first**
- Any new runtime dependency.
- Whether to build new Admin primitives on top of the existing
  `frontend/src/components/ui/` kit or keep them admin-scoped (§ 3.2).
- Which branch carries Phases 1-5 if it differs from continuing on
  `fix/source-audit-remediation`.
- Changing Environments' default sort order in a way that could affect
  existing pickers/callers outside the admin list screen (§ 3.3).

**Never**
- Commit secrets; use placeholders / Windows env vars.
- Reintroduce the `x-admin-api-key` path outside tests.
- Reintroduce duplicate historical docs or generic agent prompts.
- Ship a phase with a red release gate or broken existing tests.
- Touch `ProductVisualEditorPage`, `ShowroomEditorPage`, `editor/`,
  `showroom-editor/`, `viewer/`, `canvas/`, or the public viewer.
