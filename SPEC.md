# SPEC: Viewer Pages Rework — Home Redesign, Split Detail Pages, Catalog Search

**Version:** 1.0
**Date:** 2026-07-04
**Status:** Shipped — implemented and verified, see Acceptance Criteria below
(one carried-through gap: Showroom-side e2e checks blocked by unrelated,
already-uncommitted backend WIP, not by this spec's changes)

> Supersedes the previous `SPEC.md` (Guided Waypoints Navigation Mode, shipped
> 2026-06-29 per `docs/05_DECISIONS.md`). That content is preserved in git
> history (`git show 8bea0b7:SPEC.md`) and is not lost.

---

## Objective

Rework the public-facing (visitor) pages of the Showroom platform:

1. **Redesign the Home/Landing page** (`/`) — today it only funnels visitors
   toward Products; Showrooms (an equally core feature) has no presence on
   Home at all.
2. **Split "detail" content out of the 3D experience** for both Products and
   Showrooms. Today, visiting `/products/:id` or `/showrooms/:id` immediately
   mounts a full WebGL canvas and downloads the GLB/HDR — there is no
   lightweight page a visitor (or a crawler, or a low-power/mobile device)
   can land on first.
3. **Add client-side search/filter** to the `/products` and `/showrooms`
   catalog listing pages.

**Target users:** anonymous Visitors on the public site
(`frontend/src/public/PublicWebsite.jsx` today). Admin/operator UX
(`frontend/src/admin/**`) is out of scope except for two mechanical link
updates called out explicitly below (see "Admin preview links").

**MVP success criterion:** a visitor can go Home → browse/search a catalog →
land on a Detail page with real content (no WebGL yet) → deliberately choose
to enter the 3D experience, for both Products and Showrooms. Existing V1/V2
3D viewer functionality (orbit/FPS controls, hotspots, tours, variants,
guided waypoints) is unchanged — only the "what loads before the canvas
mounts" boundary moves.

**Explicitly confirmed scope (from prior analysis discussion):**

- UI redesign work in this pass is Home/Landing only. Product/Showroom Catalog
  pages get new behavior (search) but not a visual overhaul. The V1/V2 3D
  canvas internals (`ProductViewerExperience`, `ShowroomV2Viewer`) are reused
  as-is, minus the specific trims noted below.
- Detail pages are a new addition, not a redesign of something that exists.
- Search/filter is **client-side only**, filtering data already fetched by the
  existing listing calls. No backend/API changes in this spec.
- Routing will adopt **`react-router`** (new dependency) instead of extending
  the current hand-rolled regex router, scoped to the public site subtree only.

---

## Background: Existing Code That Must Be Reused

| Asset | Location | Used by |
|---|---|---|
| `fetchPublishedProduct` | `frontend/src/public/publicApi.js:15-26` | **Already exists, currently called by nothing.** This is the lightweight single-product fetch (name, description, gallery, status) — exactly what Product Detail needs. No backend change required. |
| `fetchPublishedProductConfig` | `frontend/src/public/publicApi.js:28-36` | Full 3D config (hotspots, tour, variants, camera). Keep using this, but only from the `/products/:id/view` route, not Detail. |
| `fetchPublishedShowroom` | `frontend/src/public/publicApi.js:38-41` | Already returns `placements[].linkedProduct` — enough for Showroom Detail's product list. Reused by both Detail and the `/enter` viewer route (see open question on double-fetch). |
| `fetchPublishedProducts` / `fetchPublishedShowrooms` | `frontend/src/public/publicApi.js:7-13,43-46` | Catalog listing calls, reused as-is; search/filter is applied client-side on top of their results. |
| `serializeProduct` (base fields incl. `gallery`) | `backend/src/lib/productLifecycle.js:14-40` | Confirms the base `/products/:id` response already carries `gallery` — Detail page has no missing-field gap to fill. |
| `ProductViewerExperience` | `frontend/src/viewer/ProductViewerExperience.jsx` | Reused unmodified at `/products/:id/view`, except: the description/gallery block in `ViewerInfoPanel` (`ProductGalleryCarousel`, lines 671-716, rendered at lines 606-612) becomes redundant with Detail page content and should be trimmed or condensed there. |
| `ShowroomV2Viewer` entry gate | `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx:294-302` | The `.v2-entry-gate` block currently shows name/description/CTA before entering. Detail page now owns that content — **but this block cannot simply be deleted**: `PointerLockControls`/`requestPointerLock()` require a user gesture, so a minimal "click to begin" affordance must remain in the viewer route itself (see Page Specs below). |
| `Breadcrumbs` | `frontend/src/public/PublicWebsite.jsx:410-430` | Currently a private inline function. Promote to a small shared component reused by Product Detail and Showroom Detail. |
| `Badge`, `IconButton` | `frontend/src/components/ui/*` | Reused for Detail page badges/actions, consistent with existing catalog card styling. |
| `handleInternalNavigation` / `parsePublicRoute` | `frontend/src/public/PublicWebsite.jsx:466-485` | Replaced within the public subtree by `react-router`'s `<Link>`/`<Routes>` (see below). Not reused as-is. |
| `parseRoute` (admin vs public split) | `frontend/src/AppRoot.jsx:42-48` | **Unchanged.** Stays a plain `pathname.startsWith("/admin")` check outside any router. |
| `parseAdminRoute` | `frontend/src/admin/AdminApp.jsx:656-675` | **Unchanged, untouched.** Admin keeps its own separate hand-rolled routing; this spec does not migrate it. |

**Explicitly NOT touched:** `AdminApp.jsx` internal routing, the Showroom V2
editor, the Product Visual Editor, Guided Waypoints navigation logic, and any
backend route/schema.

---

## Routing Architecture

Add `react-router` (`^7.x`) to `frontend/package.json`, scoped to the public
site only:

- `frontend/src/AppRoot.jsx` keeps its current plain-string admin/public
  split (lines 42-48) unchanged — `react-router` never sees `/admin/*`.
- Inside the public branch, wrap the tree in `<BrowserRouter>` and declare
  routes with `<Routes>`/`<Route>` in `PublicWebsite.jsx` (or a new
  `frontend/src/public/PublicRoutes.jsx` it delegates to), replacing
  `parsePublicRoute`/`handleInternalNavigation`.
- `<Link>`/`useNavigate()` replace the manual `pushState` +
  `window.dispatchEvent(new Event("app:navigate"))` pattern for in-page
  public navigation.

**Boundary/risk to flag, not silently work around:** `AppRoot.jsx` currently
listens for both `popstate` and the custom `app:navigate` event to decide
whether to re-render the admin/public split. `react-router`'s own
`pushState` calls do **not** fire `popstate` (browsers never do that) or the
custom event. In today's app this transition only matters if a public page
links to `/admin` or vice versa via client-side navigation — which does not
currently happen (Admin is reached via full page loads / direct URL entry).
Confirm this assumption holds before relying on it; if any public→admin
in-app link is later added, it must use a full `<a href>` (not
client-side nav) or `AppRoot` needs its own listener update.

---

## Route Table (Public Site)

| Path | Page | Primary data fetch | Status |
|---|---|---|---|
| `/` | Home/Landing (redesigned) | `fetchPublishedProducts` (featured), `fetchPublishedShowrooms` (featured — **new** usage on Home) | Redesign |
| `/products` | Product Catalog | `fetchPublishedProducts` | + client search |
| `/products/:id` | **Product Detail (new)** | `fetchPublishedProduct` | New |
| `/products/:id/view` | Product 3D Viewer | `fetchPublishedProductConfig` | Existing `ProductViewerExperience`, content trimmed |
| `/showroom/:id` | Legacy alias | — | Redirect to `/products/:id`, preserving query string (existing behavior, must not regress) |
| `/showrooms` | Showroom Catalog | `fetchPublishedShowrooms` | + client search/filter |
| `/showrooms/:id` | **Showroom Detail (new)** | `fetchPublishedShowroom` | New |
| `/showrooms/:id/enter` | Showroom 3D Viewer | `fetchPublishedShowroom` | Existing `ShowroomV2Viewer`, entry-gate trimmed |
| `*` | Not Found | — | Unchanged |

### `?preview=<token>` handling

Admin editors currently generate preview links that point straight at what
is *today* the 3D route:

- `frontend/src/admin/editor/ProductVisualEditorPage.jsx:87-91` builds
  `/products/:id?preview=<token>` and opens it in a new tab (`openPreviewTab`).
- `frontend/src/admin/ShowroomEditorPage.jsx:562-564` builds
  `/showrooms/:slug?preview=<token>` the same way.

After this change, those paths land on the new **Detail** pages instead of
the 3D viewer, breaking the operator's "open tab → see live 3D preview"
workflow. One required, mechanical (non-visual) fix, touching Admin files —
calling this out explicitly since Admin is otherwise out of scope:

- Update those two link builders to point at `/products/:id/view?preview=...`
  and `/showrooms/:id/enter?preview=...` respectively, so the operator's
  "open preview tab" experience is unchanged (still lands directly in the
  live 3D preview with the draft config).

**Decision:** Detail pages do **not** need any special handling for
`?preview=<token>`. The token is only ever generated by these two Admin
call sites, and both will point straight at the `/view`/`/enter` routes —
Detail never receives one in practice. This also means `fetchPublishedProduct`
does not need a preview-aware variant, and no backend route needs to accept
`?preview=` on the lightweight `GET /products/:id` endpoint (it already only
does so on `/products/:id/config`, which Detail never calls). A visitor who
manually strips `/view` or `/enter` off a preview link and hits
`/products/:id?preview=...`/`/showrooms/:id?preview=...` directly simply gets
the normal Detail page behavior (404 "Product not found" if the record isn't
published) — this is acceptable and not a regression, since nothing today
guarantees an unpublished record has a public Detail page.

*(Considered and rejected: making Detail preview-aware — showing draft
content with a "Preview mode" banner and a continue-to-3D CTA. Rejected
because it requires the base `/products/:id` route to newly accept
`?preview=`, which crosses the "no backend changes" boundary for a benefit
that doesn't materialize today — nothing currently needs to preview the
Detail page's own layout for a draft record. Revisit only if a real
operator need for that shows up.)*

---

## Page Specs

### Home / Landing (`/`) — redesign

- Hero: **two** primary CTAs — "Khám phá sản phẩm" (`/products`) and "Khám phá
  showroom" (`/showrooms`) — replacing today's single CTA.
- Hero includes a compact search input; submitting navigates to
  `/products?q=<value>` (Product Catalog owns the actual filtering).
- Two featured-preview rails: products (existing `ProductsPreview`, reused)
  and **showrooms (new)** — a small preview rail using
  `fetchPublishedShowrooms` data, mirroring the product rail's card style.
- Keep the feature grid (`FeatureCard` x4). The separate "value proposition"
  bullet section may be merged into the feature grid to avoid duplicate
  messaging — implementer's call, not a hard requirement.

### Product Catalog (`/products`) — search added

- Existing grid (`ProductState`) unchanged.
- Add a text input filtering the already-fetched `products` array by
  case-insensitive substring match on `name` and `description`. No new
  network request. Reflect the query in the URL (`?q=`) so it's shareable/
  back-button-safe, since routing now goes through `react-router`.

### Product Detail (`/products/:id`) — new

- Breadcrumb: Home > Products > `{name}` (shared `Breadcrumbs` component).
- Gallery (reuse `ProductGalleryCarousel` markup, extracted to a shared
  location so both Detail and the 3D viewer's info panel can use it without
  duplication), name, description, status badge.
- Primary CTA: "Xem trong không gian 3D" → `/products/:id/view`.
- Loading/error states follow the existing `PublicStatus`/skeleton
  conventions already used on the Catalog page.
- No `?preview=<token>` handling needed here (see "`?preview=<token>`
  handling" above) — Admin never links here with a token attached.

### Product 3D Viewer (`/products/:id/view`)

- Same `ProductViewerExperience`, same `mode="public"` behavior, same
  hotspot/tour/variant/screenshot/fullscreen/share feature set — **no
  functional change**.
- Trim: the gallery/description block inside `ViewerInfoPanel` (currently
  lines 606-612, `ProductGalleryCarousel` lines 671-716) is now redundant
  with Detail page content. Either remove it from the info panel or reduce it
  to the product name/badge only — implementer's call on which reads better,
  but do not leave two full descriptions.
- Add a back-link to `/products/:id` (Detail), not just to `/products`
  (Catalog), so "back" returns to the page the visitor came from.

### Showroom Catalog (`/showrooms`) — search/filter added

- Existing grid (`ShowroomsPage` body) unchanged.
- Add a text input (name/description substring) plus a `spaceType` filter
  (`INFINITE_STUDIO` / `BOUNDED_ROOM` / `TEMPLATE`), both client-side over the
  already-fetched `showrooms` array. Reflect in URL (`?q=`, `?type=`).

### Showroom Detail (`/showrooms/:id`) — new

- Description, `spaceType`, placement count.
- Product list: derived from `placements[].linkedProduct` (already present in
  `fetchPublishedShowroom`'s response — no new field needed), each entry
  linking to that product's own `/products/:id` Detail page.
- Primary CTA: "Vào showroom" → `/showrooms/:id/enter`.
- No `?preview=<token>` handling needed here, same reasoning as Product
  Detail.

### Showroom 3D Viewer (`/showrooms/:id/enter`)

- Same `ShowroomV2Viewer`, same FPS/guided-waypoints/pointer-lock/modal
  behavior — **no functional change**.
- Trim: the `.v2-entry-gate` block (`ShowroomV2Viewer.jsx:294-302`) drops its
  name/description text (now on Detail) but **keeps a minimal "Click to
  begin" affordance**, because `requestPointerLock()` requires a user
  gesture and cannot fire on route mount alone. Guided-waypoints showrooms
  (no pointer lock) may be able to drop the click-gate entirely and enter
  directly — confirm during implementation.
- Back-link goes to `/showrooms/:id` (Detail), not just `/showrooms`
  (Catalog).

---

## Commands

No new command surface; existing project commands apply (`CLAUDE.md`):

```powershell
cd frontend
npm ci
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci
```

`npm run check:bundle` matters more than usual here: `react-router` is a new
dependency added to the public bundle. Confirm it lands in its own
lazy-loaded chunk (the public site is already lazy-loaded from `AppRoot.jsx`)
and doesn't blow the existing gzip chunk-size gate referenced in
`docs/03_CURRENT_STATE.md`.

---

## Code Style

- Follow existing conventions: function components, no class components, no
  comments except non-obvious WHY (see `ShowroomV2Viewer.jsx`'s existing
  comments for the house style — e.g. the pointer-lock-requires-gesture
  reasoning, the corner-hint-vs-3D-tooltip flicker note).
- New page-level CSS classes should follow the existing prefix convention:
  `public-*` for shared/catalog chrome (already established), a new
  `pd-*` prefix for Product Detail-specific markup, `sd-*` for Showroom
  Detail-specific markup — mirroring how `pv-*` (V1 viewer) and `v2-*` (V2
  viewer) are already scoped today.
- Do not introduce a CSS-in-JS or styling library; the project uses a single
  global `frontend/src/index.css`.

---

## Testing Strategy

- **Unit** (`npm run test:unit`): new tests for the client-side search/filter
  logic (product/showroom name+description matching, `spaceType` filter) as
  pure functions if extracted, or component tests if inline.
- **Playwright e2e** (`frontend/tests/`):
  - `public-routes.smoke.spec.js` **is currently stale relative to the code
    on this branch** — it asserts a `main.showroom-app` element and a
    `ShowroomBootstrap.jsx` module chunk that do not exist in
    `PublicWebsite.jsx`/`ProductViewerExperience.jsx` today, and asserts a
    `/?product=chair&color=...` → `/showroom/chair?...` redirect that
    `parsePublicRoute` does not currently implement. This must be
    investigated and fixed as part of this work regardless of the new pages,
    since this spec rewrites the exact routes the test exercises — do not
    silently paper over its assertions to make them pass without confirming
    which behavior (test or app) is actually correct.
  - Update `public-routes.smoke.spec.js` and `showroom.smoke.spec.js` for the
    new two-step navigation (Catalog → Detail → Viewer) and new route paths.
  - Add new specs for: Product Detail page rendering + CTA navigation,
    Showroom Detail page rendering + product-list links, catalog search
    filtering, legacy `/showroom/:id` redirect still working, and preview
    token forwarding from Detail to `/view`/`/enter`.
  - `showroom-v2-viewer.spec.js` needs updating wherever it currently drives
    straight to `/showrooms/:id` expecting the entry gate; it now needs to
    navigate through Detail first, or target `/showrooms/:id/enter` directly.

---

## Boundaries

**Always:**
- Keep `ProductViewerExperience` and `ShowroomV2Viewer` 3D functionality
  behavior-identical; only trim now-duplicated description content and the
  entry-gate text.
- Preserve the legacy `/showroom/:id` redirect and `?preview=` support
  end-to-end (Admin link → Detail → Viewer).
- Keep search/filter fully client-side; no backend/API changes.
- Follow existing `docs/` update rule: if this work changes public routes in
  a way `docs/02_ARCHITECTURE.md`'s route list depends on, update that doc
  alongside the code, not as an afterthought.

**Ask first:**
- Any change beyond the two named preview-link call sites in `frontend/src/admin/**`.
- Any change to backend routes, Prisma schema, or asset storage.
- Removing/replacing `ProductGalleryCarousel` or `Breadcrumbs` in a way that
  changes their current visual output, beyond relocating them to a shared file.

**Never:**
- Add a CSS framework, state-management library, or second router library.
- Introduce a server-side search/filter endpoint in this pass.
- Touch Guided Waypoints navigation logic, the Product Visual Editor, or any
  `/admin/*` page beyond the two preview-link fixes.
- Commit secrets or placeholder credentials.

---

## Acceptance Criteria

- [x] `/` shows two CTAs (Products, Showrooms) and a working search box that
      navigates to `/products?q=...`. (e2e-verified)
- [x] `/` shows a featured-showrooms rail in addition to the existing
      featured-products rail. (e2e-verified)
- [x] `/products` filters its card grid client-side as the user types, with
      no new network request per keystroke. (e2e-verified) `/showrooms` has
      the identical implementation (code-reviewed, unit-tested) but is
      **not e2e-verified** - see gap note below.
- [x] `/products/:id` renders name/description/gallery/status without
      mounting a `<Canvas>` or fetching the model config, and its CTA
      navigates to `/products/:id/view`. (e2e-verified)
- [x] `/showrooms/:id` renders name/description/product list without
      mounting a `<Canvas>`, and its CTA navigates to `/showrooms/:id/enter`.
      (code-reviewed only - see gap note below)
- [x] `/products/:id/view` and `/showrooms/:id/enter` retain all current 3D
      viewer functionality (variants, hotspots, tour, screenshot, fullscreen,
      share, pointer-lock/FPS movement, guided waypoints). Verified by code
      review: only description/gallery content and the entry-gate text were
      touched, no interaction logic changed.
- [x] `/showroom/:id` still redirects to `/products/:id` preserving query
      params. (e2e-verified)
- [x] Admin's preview-link generators point at `/view` / `/enter` and still
      open directly into the live 3D preview with no operator-visible change.
      Turned out to be **three** call sites, not two: the originally-named
      `ProductVisualEditorPage.jsx` (keyboard-shortcut path) and
      `ShowroomEditorPage.jsx`, plus `EditorHeader.jsx`'s own separate
      `openPreview()` - the actual visible "Preview" button in the Product
      Editor's top bar, initially (and wrongly) logged as unused dead code
      during T6b, then found live and fixed as a follow-up. All three are
      now e2e-verified except the Showroom one - see gap note below.
- [x] Detail pages have no special-case logic for `?preview=`; hitting a
      Detail route with a stray `?preview=` token behaves like a normal
      unpublished-record 404, which is expected, not a bug. (verified by
      reading the final diff - no such logic was added)
- [x] `npm run check:bundle` still passes after adding `react-router`.
      ("All 43 chunks are within the 600 KB gzip limit.")
- [x] `public-routes.smoke.spec.js` reconciled and green (7/7), along with
      new/updated specs for Detail pages and search.

**Gap carried through the whole plan, not new:** every Showroom-side item
above that isn't e2e-verified is blocked by the same cause found in this
plan's T0 baseline audit and reconfirmed at T5/T8/T11: showroom publish is
currently broken in this working tree by unrelated, already-uncommitted
backend WIP (`adminShowroomRoutes.js`/`showroomService.js`/`server.js`),
which the existing e2e fixtures depend on to seed a published showroom.
Re-run `showroom-v2-viewer.spec.js`/`showroom-v2-editor.spec.js` once that
work lands elsewhere to close this gap - no code change on this feature's
side is expected to be needed.

---

## Open Questions (resolve before or during `/plan`)

| Question | Notes |
|---|---|
| Does `/showrooms/:id` (Detail) and `/showrooms/:id/enter` (Viewer) each independently call `fetchPublishedShowroom`, or should the fetch be lifted to a shared parent route/loader to avoid two JSON requests when a visitor clicks straight through? | No lighter "showroom summary" endpoint exists today (unlike Products' `fetchPublishedProduct`). Double-fetch is cheap (JSON only, no assets) but worth a deliberate choice, e.g. via a `react-router` layout route with a shared loader. |
| Should Guided Waypoints showrooms skip the pointer-lock click-gate entirely on `/enter` since they don't use `PointerLockControls`? | Flagged in the Showroom Viewer page spec above; confirm during implementation by checking `isGuidedWaypointsMode` branch in `ShowroomV2Viewer.jsx:137-154`. |
| Exact wording/copy for the new Home showroom rail and both Detail pages. | Content/copy not specified here; implementer or a follow-up design pass should fill this in. |
| Should `/products?q=` and `/showrooms?q=`/`?type=` search state persist across a Detail→back navigation (i.e., does the user's filter survive)? | `react-router`'s history naturally preserves the URL including query params on back-navigation; just confirm the catalog page re-reads `?q=` from the URL on mount rather than only on user input. |
