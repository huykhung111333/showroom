# Viewer Pages Rework — Todo

Last updated: 2026-07-04

This is a detailed working list. Canonical project status and roadmap live in
`docs/03_CURRENT_STATE.md` and `docs/04_ROADMAP.md`. Full design rationale
lives in `SPEC.md`; phase-level file/status table lives in `tasks/plan.md`.

> Supersedes the previous `tasks/todo.md` (Guided Waypoints, shipped
> 2026-06-29). That content is preserved in git history
> (`git log -- tasks/todo.md`) and is not lost.

---

## Phase 0 — Baseline audit

- [x] **T0** — Ran `public-routes.smoke.spec.js`, `showroom.smoke.spec.js`,
  `showroom-v2-viewer.spec.js` against the current working tree. Findings:
  - `public-routes.smoke.spec.js:27` ("catalog leads directly to the 3D
    showroom") — FAIL. Expects final URL `/showroom/chair`, actual is
    `/products/chair` (catalog card already links to `/products/:id`
    today). Test's expectation is stale; in-scope, fixed by T1.
  - `public-routes.smoke.spec.js:34` ("legacy showroom URL redirects...") —
    FAIL. `/?product=chair&color=...` does not rewrite at all today (URL
    stays unchanged); confirms `docs/02_ARCHITECTURE.md`'s documented
    `/?product=<id>` → `/showroom/<id>` rewrite does not exist in code.
    In-scope, fixed by T1c (opportunistic fix).
  - `showroom-v2-viewer.spec.js:76` ("published showroom loads and shows
    enter hint...") — FAIL, but **not** a routing/DOM issue: the test's
    setup step (`POST .../publish` via admin API) itself returns
    `{"message":"Route not found"}` (404) before the page is ever loaded.
    Root cause is unrelated in-progress backend work already sitting
    uncommitted in this tree (`backend/src/routes/adminShowroomRoutes.js`,
    `backend/src/lib/showroomService.js`, `backend/src/server.js`, all
    modified by the separate "showroom editor hardening" work). **Out of
    scope for this feature** — do not attempt to fix; this test's e2e
    verification will stay unreliable until that unrelated backend work is
    resolved by its owner. Flagged, not fixed, by this plan.
  - `showroom.smoke.spec.js` — 8 of 9 tests FAIL for reasons unrelated to
    routing: error-message text mismatches ("Product not found" vs.
    "Product service is unavailable"/"This product configuration is
    unavailable"), a missing "Customize product" button, and an Admin
    lifecycle status ("Archived") not appearing in the row. None of these
    are caused by this feature and none are fixed by this plan — pre-existing
    test debt, unrelated to viewer routing. Left as-is.
  `frontend/tests/public-routes.smoke.spec.js`, `frontend/tests/showroom.smoke.spec.js`, `frontend/tests/showroom-v2-viewer.spec.js`

---

## Phase 1 — Routing foundation

- [x] **T1a** — Added `react-router` `^7.18.1` to `frontend/package.json`
  (not `^7.x`/8.x latest: react-router 8 requires `react >= 19.2.7`, this
  project pins `react ^19.2.6` — 7.18.1 only requires `react >= 18`, no
  React bump needed).

- [x] **T1b** — Rewrote `frontend/src/public/PublicWebsite.jsx` to wrap
  `<BrowserRouter>`/`<Routes>` inline (kept in one file for this
  foundation task; component extraction is T3). Route table reproduces
  today's behavior exactly, via a pathless `ChromeLayout` route (header +
  `<Outlet/>` + footer) for `/`, `/products`, `/showrooms`, `*`, plus two
  sibling full-bleed routes (no chrome, body-scroll-locked
  `ViewerShell`) for `/products/:id` and `/showrooms/:id`. Replaced
  `parsePublicRoute`/`handleInternalNavigation` with `<Link>`/`<NavLink>`/
  `useParams`/`useSearchParams` throughout. Preserved the existing
  key-remount trick (`key={`${id}-${previewToken}`}`) so switching products
  discards stale state exactly as before.

- [x] **T1c** — `IndexRoute` reads `?product=` via `useSearchParams` and
  redirects to `/products/<id>?<remaining params, product removed>`
  (opportunistic fix — this was documented in `docs/02_ARCHITECTURE.md` but
  never implemented). `LegacyProductRedirect` turns `/showroom/:id` into a
  real `<Navigate replace>` to `/products/:id`, preserving `location.search`.

- [x] **T1d** — Verified: no public→admin client-side link exists (grepped
  `frontend/src/public/**` for `href="/admin"`/`navigate("/admin")` — zero
  matches). `frontend/src/AppRoot.jsx` has zero diff (`git status --porcelain`
  shows nothing for that file) — confirmed untouched.

- [x] **T1e** — Fixed the two stale tests in
  `public-routes.smoke.spec.js` (real selector `.public-product-viewer`
  instead of nonexistent `main.showroom-app`; real redirect destinations
  `/products/chair` instead of `/showroom/chair`) and added a third test
  covering the legacy `/showroom/:id` redirect explicitly. Left
  `showroom.smoke.spec.js` untouched — its 8 failures are unrelated to
  routing (see T0 notes) and out of scope.

- [x] **T1f** — `npm run build && npm run check:bundle`: public chunk
  (`PublicWebsite-*.js`) is 75.28 kB / 24.25 kB gzip; `check:bundle` reports
  "All 43 chunks are within the 600 KB gzip limit."

### Checkpoint A — PASSED
- [x] `npm run test:unit` (301/301 pass), `npm run lint` (clean), `npm run build`, `npm run check:bundle` all pass.
- [x] `npx playwright test tests/public-routes.smoke.spec.js` — 5/5 pass.
- [x] `npx playwright test tests/showroom-v2-viewer.spec.js` — same single
  pre-existing failure as T0's baseline (unrelated backend WIP 404 on
  publish), no new failures introduced by this routing change.
- [x] Manual click-paths confirmed via the passing e2e specs above (Home→Products→card→viewer now lands on `/products/:id` directly; `/showroom/:id` and `/?product=:id` both redirect correctly).

---

## Phase 2 — Shared component extraction

- [x] **T3a** — Promoted inline `Breadcrumbs` to `frontend/src/public/components/Breadcrumbs.jsx` (verbatim markup/props, now imports `Link` from `react-router` directly).
  `frontend/src/public/PublicWebsite.jsx`

- [x] **T3b** — Relocated `ProductGalleryCarousel` to `frontend/src/public/components/ProductGalleryCarousel.jsx` (verbatim), imported back into `ProductViewerExperience.jsx`.
  `frontend/src/viewer/ProductViewerExperience.jsx`

### Checkpoint (Phase 2) — PASSED
- [x] No visual diff (pure relocation, markup untouched); `npm run build`, `npm run test:unit` (301/301) pass, lint clean.
- [x] `npx playwright test tests/public-routes.smoke.spec.js` — 5/5 pass (exercises the relocated Breadcrumbs on the Products page).

---

## Phase 3 — Product Detail vertical slice

- [ ] **T4a** — New Product Detail page at `/products/:id`: breadcrumb,
  gallery (shared component), name, description, status badge, CTA "Xem
  trong không gian 3D" → `/products/:id/view`. Uses `fetchPublishedProduct`.
  `frontend/src/public/publicApi.js:15-26`
  _Depends on T3a, T3b_

- [ ] **T4b** — Move 3D viewer route to `/products/:id/view`; add back-link
  to `/products/:id` (not `/products`).
  `frontend/src/public/PublicRoutes.jsx`, `frontend/src/viewer/ProductViewerExperience.jsx`
  _Depends on T4a_

- [ ] **T4c** — Trim redundant gallery/description block in `ViewerInfoPanel`.
  `frontend/src/viewer/ProductViewerExperience.jsx:606-612`
  _Depends on T4b_

- [ ] **T4d** — New `pd-*` CSS classes for Detail markup; leave dead
  `.product-detail`/`.product-grid` (index.css:2177,2329,2575) alone.
  `frontend/src/index.css`
  _Depends on T4a_

- [ ] **T4e** — Update/extend e2e: Catalog→Detail (assert no `<Canvas>`
  mount, no `/config` network call)→CTA→Viewer→back-link. Register any new
  spec file in `frontend/package.json`.
  `frontend/tests/public-routes.smoke.spec.js`, `frontend/package.json`
  _Depends on T4b, T4c_

- [ ] **T6a** — Fix Admin product preview link:
  `/products/:id?preview=...` → `/products/:id/view?preview=...`.
  `frontend/src/admin/editor/ProductVisualEditorPage.jsx:87-91`
  _Depends on T4b_

### Checkpoint B
- [ ] `/products/:id` renders with zero `<Canvas>`/`/config` call (network-asserted in e2e).
- [ ] `/products/:id/view` 3D functionality unchanged (hotspots, tour, variants, screenshot, fullscreen, share).
- [ ] Admin product preview-tab still opens directly into live 3D preview.
- [ ] New test file(s) registered in `frontend/package.json`.

---

## Phase 4 — Showroom Detail vertical slice

- [ ] **T5a** — New Showroom Detail page at `/showrooms/:id`: description,
  spaceType, placement count, product list from `placements[].linkedProduct`
  (each linking to `/products/:id`), CTA "Vào showroom" → `/showrooms/:id/enter`.
  `frontend/src/public/publicApi.js:38-41`
  _Depends on T3a_

- [ ] **T5b** — Move 3D viewer route to `/showrooms/:id/enter`; add
  back-link to `/showrooms/:id` (not `/showrooms`).
  `frontend/src/public/PublicRoutes.jsx`, `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`
  _Depends on T5a_

- [ ] **T5c** — Trim `.v2-entry-gate` text (drop name/description, now on
  Detail) but keep a minimal click-to-begin affordance for non-guided
  showrooms (pointer-lock requires a user gesture). Investigate
  `isGuidedWaypointsMode` path and decide/implement whether guided-waypoints
  showrooms can skip the gate entirely.
  `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx:294-302,137-154`
  _Depends on T5b_

- [ ] **T5d** — New `sd-*` CSS classes for Detail markup.
  `frontend/src/index.css`
  _Depends on T5a_

- [ ] **T5e** — Update e2e: Catalog→Detail (no canvas)→product-list
  cross-link→CTA→`/enter`→back-link; cover both guided and non-guided
  showrooms. Register any new spec file.
  `frontend/tests/showroom-v2-viewer.spec.js`, `frontend/tests/showroom.smoke.spec.js`, `frontend/package.json`
  _Depends on T5b, T5c_

- [ ] **T6b** — Fix Admin showroom preview link:
  `/showrooms/:id?preview=...` → `/showrooms/:id/enter?preview=...`.
  `frontend/src/admin/ShowroomEditorPage.jsx:562-564`
  _Depends on T5b_

### Checkpoint C
- [ ] `/showrooms/:id` renders with zero `<Canvas>` mount.
- [ ] `/showrooms/:id/enter` 3D functionality unchanged (FPS movement, pointer-lock, product modal, guided waypoints).
- [ ] Product-list links go to `/products/:id` (Detail), not `/products/:id/view`.
- [ ] Guided-waypoints click-gate decision implemented and documented in-code.
- [ ] Admin showroom preview-tab still opens directly into live 3D preview.

---

## Phase 5 — Catalog search/filter

- [ ] **T7a** — Product Catalog client-side search (name+description
  substring), extracted as pure `matchesProductQuery` function, `?q=`
  URL-reflected, read from URL on mount.
  `frontend/src/public/PublicWebsite.jsx`
  _Depends on T1b (independent of T4/T5)_

- [ ] **T7b** — Unit tests for T7a's filter function; register in
  `frontend/package.json`'s `test:unit`.

- [ ] **T8a** — Showroom Catalog client-side search + `spaceType` filter,
  `?q=`/`?type=` URL-reflected, read from URL on mount.
  `frontend/src/public/PublicWebsite.jsx`
  _Depends on T1b (independent of T4/T5)_

- [ ] **T8b** — Unit tests for T8a's filter function(s); register in
  `frontend/package.json`'s `test:unit`.

### Checkpoint D
- [ ] Zero new `fetch` calls per keystroke while typing (network-asserted).
- [ ] `/products?q=...` and `/showrooms?q=...&type=...` pre-filter on direct load.
- [ ] Back-button after search preserves filtered URL/state.
- [ ] New unit test files registered and passing.

---

## Phase 6 — Home redesign

- [ ] **T9a** — Two CTAs ("Khám phá sản phẩm" → `/products`, "Khám phá
  showroom" → `/showrooms`) replacing the single existing CTA.
  `frontend/src/public/PublicWebsite.jsx`
  _Depends on T4a, T5a_

- [ ] **T9b** — Hero search input, submits to `/products?q=<value>`.
  `frontend/src/public/PublicWebsite.jsx`
  _Depends on T7a_

- [ ] **T9c** — New featured-showrooms preview rail mirroring
  `ProductsPreview` (lines 189-228).
  `frontend/src/public/PublicWebsite.jsx`
  _Depends on T5a_

- [ ] **T9d** — Update landing-page e2e assertions for the new CTA/rail layout.
  `frontend/tests/public-routes.smoke.spec.js`
  _Depends on T9a, T9b, T9c_

### Checkpoint E
- [ ] Both CTAs present, correctly targeted.
- [ ] Hero search submit lands on `/products?q=...` pre-filtered.
- [ ] Showrooms rail renders (loading/empty/error states), links to `/showrooms/:id`.
- [ ] Every `SPEC.md` acceptance-criteria bullet individually verifiable except the final regression pass.

---

## Phase 7 — Full regression gate

- [ ] **T11a** — Re-verify every new test file is registered in
  `frontend/package.json`'s script lists.

- [ ] **T11b** — Run full `npm run test:unit && npm run lint && npm run
  build && npm run check:bundle && npm run test:e2e:ci`.

- [ ] **T11c** — Update `docs/02_ARCHITECTURE.md`'s public route list to
  match the shipped route table.
  `docs/02_ARCHITECTURE.md`

- [ ] **T11d** — Full manual click-path across every `SPEC.md`
  acceptance-criteria bullet.

### Checkpoint (Final)
- [ ] All commands in T11b exit 0.
- [ ] Every `SPEC.md` "Acceptance Criteria" checkbox verified true.
- [ ] `docs/02_ARCHITECTURE.md` route list matches shipped routes.
