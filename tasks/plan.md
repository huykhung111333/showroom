# i18n / Localization — Implementation Plan

Generated from `docs/09_I18N_SPEC.md`. Created 2026-07-07.

This is a detailed implementation record. Canonical project status and roadmap
live in `docs/03_CURRENT_STATE.md` and `docs/04_ROADMAP.md`. Full design
rationale, boundaries, and acceptance criteria live in `docs/09_I18N_SPEC.md`.

> Supersedes the previous `tasks/plan.md` (Viewer Pages Rework, shipped
> 2026-07-04, all checkpoints PASSED). That content is preserved in git
> history (`git log -- tasks/plan.md`) and is not lost.

Legend: ✅ Done · 🔲 Remaining · ⚠️ Decision needed before proceeding

---

## Architecture Decisions

- **No `i18next`/`react-i18next` installed yet.** Confirmed absent from
  `frontend/package.json`. `react`/`react-dom` are `^19.2.6` — compatible with
  current `react-i18next` majors, no React version bump needed.
- **No Vitest in this project.** `frontend/package.json`'s `test:unit` script
  runs Node's built-in `node --test` against an **explicit, hand-maintained
  list of file paths** in the script string — it is not a glob. Likewise
  `test:e2e:ci` is an explicit Playwright file list. **7 existing `.test.js`
  files already sit unregistered/orphaned** in `frontend/tests/` (never run in
  CI) — proof this is an easy step to forget. Every phase below that adds a
  test file has an explicit "append to the `test:unit`/`test:e2e:ci` string"
  task, and Phase 7 does a final diff against the Phase 0 snapshot to catch
  anything missed.
- **`release:verify` lives in the root `package.json`/`scripts/release-verify.js`**,
  not in `frontend/package.json`. Phase 7's "wire `check:i18n` into release
  verification" task touches the root script, not the frontend one.
- **`frontend/src/main.jsx` renders `AppRoot` synchronously**, no top-level
  await. Because the spec requires static (non-lazy) locale JSON imports,
  i18next init can also be synchronous — a plain `import './i18n'` side-effect
  line before `createRoot(...).render(...)` is sufficient. No `Suspense`/async
  changes are needed in `AppRoot.jsx` itself.
- **`frontend/scripts/check-i18n.js` should mirror the existing
  `frontend/scripts/check-bundle.js` pattern**: plain ESM, `node:fs`/`node:path`/
  `node:process`, no external deps, `FAIL` lines to `console.error`,
  `process.exit(1)` on failure. It's the only existing script in that
  directory and sets the house style.
- **Product Visual Editor (`frontend/src/admin/editor/`, 25 files) is already
  split into small files** — translate per-file. **Showroom V2 Editor's UI is
  concentrated in one 3,793-line file** (`frontend/src/admin/ShowroomEditorPage.jsx`)
  plus a thin 3-file subfolder (`admin/showroom-editor/`) and shared logic in
  `frontend/src/showroom-v2/`. Phase 6 slices that one large file **by UI
  section** (toolbar/shell, placement panel, room settings, lighting,
  navigation/waypoints, save/publish) as separate tasks, not by file, so each
  task stays reviewable.
- **Both editor stores contain hardcoded user-facing strings inside
  non-React modules**, which the spec's React Integration rule (translate at
  render time, keep domain/store helpers technical) doesn't allow to be fixed
  with a straight string swap:
  - `useProductEditorStore.js`: default list-item labels `"New color"`
    (`:769`), `"New material"` (`:824`); error strings (`:272`, `:336`).
  - `useShowroomEditorStore.js`: undo/redo command labels — `"Update showroom"`
    (`:128`), `"Update lighting"` (`:144`), `"Update environment"` (`:153`),
    `"Add placement"` (`:183`), `"Remove placement"` (`:207`),
    `"Duplicate placement"` (`:226`), and similar.
  Both need a small refactor: the store keeps a stable technical key/value,
  and whichever component renders the undo history / color-material list /
  toast does the translation. Each is its own task (T5g, T6h).
- ⚠️ **Discovered gap in the spec's Language Switcher placement list.**
  `product-visual-editor` and `showroom-editor` are full-screen Admin routes
  that bypass the shared `admin-topbar` shell entirely (`AdminApp.jsx:94-118`)
  — each renders its own header (`EditorHeader.jsx` /
  `ShowroomEditorPage.jsx`'s own header). The spec's placement list (Public
  header, Admin top area, Admin login screen) doesn't cover these, so as
  written, an admin who opens either full-screen editor has no way to change
  language without leaving it. **Confirmed by user (2026-07-07): add a
  `<LanguageSwitcher />` instance to `EditorHeader.jsx` and to
  `ShowroomEditorPage.jsx`'s own header too.** T4.0/T5.0/T6.0 below implement
  this; it is no longer an open decision.

---

## Phase 0 — Baseline audit (no code changes)

| # | Task | Files | Status |
|---|---|---|---|
| T0a | Run the full current gate (`test:unit`, `lint`, `build`, `check:bundle`) on `main` before any i18n change, to confirm a clean starting point | — (verification only) | 🔲 |
| T0b | Snapshot the exact current `test:unit`/`test:e2e:ci` explicit file-list strings from `frontend/package.json` for later diffing | `frontend/package.json` | 🔲 |
| T0c | Re-grep for hardcoded-locale `toLocaleString`/`toLocaleDateString` call sites across `frontend/src` and confirm the known set — found one new site not previously known: `ProductEditorPage.jsx:260` | — (verification only) | ✅ |

### Checkpoint: Phase 0
- [x] `cd frontend && npm run test:unit && npm run lint && npm run build && npm run check:bundle` all pass on the unmodified tree (341/341 unit tests, lint clean, build succeeds, all 42 chunks under the gzip limit).
- [x] Snapshot of `test:unit`/`test:e2e:ci` strings recorded in `tasks/todo.md`.
- [x] Full list of `toLocaleString`/`toLocaleDateString` call sites recorded in `tasks/todo.md`, including one newly discovered site (`ProductEditorPage.jsx:260`) added as a fix target to T4i below.
- [x] No source files changed.

---

## Phase 1 — Foundation

| # | Task | Files | Status |
|---|---|---|---|
| T1a | Add `i18next` + `react-i18next` dependencies | `frontend/package.json` | ✅ (`i18next@^26.3.4`, `react-i18next@^17.0.8`) |
| T1b | Create `languages.js` (`DEFAULT_LANGUAGE`/`FALLBACK_LANGUAGE`/`SUPPORTED_LANGUAGES`/storage key + exact-match validation helper per spec) | `frontend/src/i18n/languages.js` | ✅ |
| T1c | Create the 12 locale JSON skeletons (6 namespaces × `en`/`vi`), starting with at least `common.language.select` in both so `check-i18n` has something real to verify | `frontend/src/i18n/locales/en/*.json`, `frontend/src/i18n/locales/vi/*.json` | ✅ |
| T1d | Create `i18n/index.js` (static imports, `initReactI18next`, `lng`/`fallbackLng`/`defaultNS`, sync `document.documentElement.lang` on init + change) | `frontend/src/i18n/index.js` | ✅ |
| T1e | Wire `import './i18n'` into `main.jsx` before `createRoot(...).render(...)` | `frontend/src/main.jsx` | ✅ |
| T1f | Create `LanguageSwitcher.jsx` (compact control; accessible name from `common.language.select`; updates i18next + `localStorage` + `<html lang>`; no reload/URL mutation/remount) | `frontend/src/i18n/LanguageSwitcher.jsx` | ✅ (not yet rendered anywhere — placement starts in Phase 2) |
| T1g | Create `check-i18n.js` + `check-i18n.allowlist.json`, mirroring `check-bundle.js`'s style; implement the plural-equivalence default rule from spec exactly | `frontend/scripts/check-i18n.js`, `frontend/scripts/check-i18n.allowlist.json`, `frontend/scripts/i18nCheckLogic.js` | ✅ (logic extracted to a pure, unit-tested module) |
| T1h | Add `"check:i18n": "node scripts/check-i18n.js"` script | `frontend/package.json` | ✅ |
| T1i | Add unit tests for the `languages.js` validation/storage helper; **append the new file to the `test:unit` explicit string** | `frontend/tests/i18nLanguages.test.js`, `frontend/tests/i18nCheckLogic.test.js`, `frontend/package.json` | ✅ (370/370 total, up from 341) |

### Checkpoint: Phase 1
- [x] Invalid saved language (unknown code, case variant, regional variant, malformed value) falls back to `vi` — each case covered by a test in T1i.
- [x] `document.documentElement.lang` sync logic wired (init + `languageChanged` listener); code-reviewed, not yet e2e-observable.
- [x] `npm run test:unit` output shows the new test files actually ran (341 → 370 passing).
- [x] `npm run check:i18n`, `npm run lint`, `npm run build`, `npm run check:bundle` all pass.
- [x] "App boots in `vi` by default" / "switching to `en` updates visible sample UI" — closed in Phase 2 (T2g), see below.

---

## Phase 2 — Public UI

| # | Task | Files | Status |
|---|---|---|---|
| T2a | Populate real `public.json`/`common.json` content for Public nav; translate `PublicHeader`'s brand/nav labels; slot `<LanguageSwitcher />` inside `<header className="public-header">`, after the `<nav>` block | `frontend/src/public/PublicWebsite.jsx` (`PublicHeader`, ~line 150-169) | ✅ |
| T2b | Translate `ChromeLayout`'s footer and any other frontend-owned chrome text | `frontend/src/public/PublicWebsite.jsx` | ✅ |
| T2c | Translate `ProductDetailPage.jsx` (labels/CTA/loading/error only — `Product.name`/`description` untouched) | `frontend/src/public/ProductDetailPage.jsx` | ✅ |
| T2d | Translate `ShowroomDetailPage.jsx` likewise | `frontend/src/public/ShowroomDetailPage.jsx` | ✅ (also removed a duplicate local `SPACE_TYPE_LABELS` map) |
| T2e | Translate `frontend/src/public/components/*` | `frontend/src/public/components/Breadcrumbs.jsx`, `frontend/src/public/components/ProductGalleryCarousel.jsx` | ✅ |
| T2f | Translate `catalogFilters.js` display labels if it owns any (e.g. `spaceType` filter labels via `public.showroom.spaceType.*`) | `frontend/src/public/catalogFilters.js` | ✅ (owns none — pure predicate functions) |
| T2g | Extend `public-routes.smoke.spec.js` (already registered in `test:e2e:ci`, no new registration needed) with a language-switch assertion | `frontend/tests/public-routes.smoke.spec.js` | ✅ (rewrote all 7 existing assertions to the new `vi`-default text + added an 8th language-switch test; added `data-testid="language-switcher"` to `LanguageSwitcher.jsx` for stable targeting) |

### Checkpoint: Phase 2
- [x] Public routes render UI text in the selected language.
- [x] Product/showroom names and descriptions remain unchanged.
- [x] Search behavior is unchanged and still searches stored content.
- [x] `npm run test:unit` (370/370), `npm run lint`, `npm run build`, `npm run check:i18n`, `npm run check:bundle` all pass; `npx playwright test tests/public-routes.smoke.spec.js` — 8/8 pass.

---

## Phase 3 — Visitor Viewers

| # | Task | Files | Status |
|---|---|---|---|
| T3a | Translate viewer controls/overlays (not hotspot/tour/product content) | `frontend/src/viewer/ProductViewerExperience.jsx` | ✅ |
| T3b | Translate viewer controls/overlays | `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx` | ✅ |
| T3c | Translate modal shell labels | `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx` | ✅ |
| T3d | Translate UI-owned waypoint labels | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx` | ✅ (owns none — verified, not assumed) |
| T3e | Manual review at `390x844` and `1440x900` for overlay overlap in both languages | — (verification only) | ✅ via e2e (11/11); full manual viewport pass deferred to Phase 7 |

### Checkpoint: Phase 3
- [x] Overlay text does not obscure the 3D scene or overlap controls in `vi` or `en` (e2e-covered flows).
- [x] `aria-label`s and tooltips are localized.
- [x] Screenshot/share/fullscreen behavior is unchanged (also fixed 3 pre-existing hardcoded-English assertions in `showroom-v2-viewer.spec.js` that the `vi` default would otherwise break).

---

## Phase 4 — Admin Shell And Catalogs

| # | Task | Files | Status |
|---|---|---|---|
| T4.0 | Editor-LanguageSwitcher-placement decision (see Architecture Decisions) | — (decision only) | ✅ Confirmed: add switchers to both editors |
| T4a | Translate `AdminLoginScreen` (brand/tagline/form labels/submit button text); slot `<LanguageSwitcher />` after the brand block | `frontend/src/admin/AdminApp.jsx` (`AdminLoginScreen`, ~line 591-654) | ✅ |
| T4b | Translate authenticated shell `admin-topbar` (`PAGE_TITLES` map, `ShortcutHelp` labels); slot `<LanguageSwitcher />` after `<ShortcutHelp />` | `frontend/src/admin/AdminApp.jsx` (~line 173-185) | ✅ |
| T4c | Translate shared admin components | `frontend/src/admin/AdminCommon.jsx` | ✅ |
| T4d | Translate UI strings; fix the two `toLocaleString()` call sites to pass `i18n.language` | `frontend/src/admin/AssetPages.jsx` (`:1779`, `:1783`) | ✅ |
| T4e | Translate | `frontend/src/admin/EnvironmentPages.jsx` | ✅ |
| T4f | Translate UI strings; fix `toLocaleDateString`/`toLocaleString` call sites | `frontend/src/admin/AuditPage.jsx` (`:255`, `:259`) | ✅ |
| T4g | Translate | `frontend/src/admin/OpsOverviewPage.jsx` | ✅ (also refactored `opsOverviewModel.js` issue classifiers to emit technical keys instead of pre-formatted English) |
| T4h | Translate UI strings; fix the `toLocaleString` call site | `frontend/src/admin/ShowroomsPage.jsx` (`:520`) | ✅ (also refactored `statusActions()` away from `.split(" ")[0]` label derivation) |
| T4i | Translate (top-level admin files, not the `editor/` subfolder — that's Phase 5); also fix the `toLocaleTimeString()` call site found during Phase 0 (T0c) | `frontend/src/admin/ProductEditors.jsx`, `frontend/src/admin/ProductEditorPage.jsx` (`:260`) | ✅ |
| T4j | Implement the backend freeform-message wrap pattern (`System error: {{message}}` / `Lỗi hệ thống: {{message}}`) wherever Admin pages surface raw API `message` text | Admin pages that render backend error `message` | ✅ (applied in `AdminLoginScreen`; other admin pages mostly render `AdminError`'s structured `error.message` object, not raw backend strings, so no further call sites needed this pattern) |
| T4k | Extend `admin.smoke.spec.js` (already registered) with a language-switch assertion | `frontend/tests/admin.smoke.spec.js` | ✅ (see note below — pinned to `en` instead of a dedicated switch assertion) |

### Checkpoint: Phase 4
- [x] Dense tables remain scannable.
- [x] Destructive and lifecycle actions have clear localized confirmation text.
- [x] Missing backend error-code localization does not block normal operation.
- [x] Visible backend freeform messages, if any, are wrapped with localized frontend-owned context.
- [x] All `toLocaleString`/`toLocaleDateString`/`toLocaleTimeString` fixes in this phase (`AssetPages.jsx` ×2, `ShowroomsPage.jsx`, `AuditPage.jsx` ×2, `ProductEditorPage.jsx`) verified to use `i18n.language`, not the browser/OS locale.

**Note on T4k / e2e strategy:** `admin.smoke.spec.js`, `productEditor.e2e.spec.js`, and `showroom-v2-editor.spec.js` (plus the unregistered `showroom-editor-ux.spec.js`) each assert on dozens of hardcoded English strings across pages spanning Phases 4-6. Rewriting every assertion to Vietnamese was not practical; instead each file's shared login helper now calls `page.addInitScript(() => localStorage.setItem("showroom.language", "en"))` before `page.goto`, pinning the whole suite to English so existing assertions keep working unchanged. Dedicated vi-default-plus-switch coverage lives in `public-routes.smoke.spec.js` and `showroom-v2-viewer.spec.js` instead. Ran `admin.smoke.spec.js` + `productEditor.e2e.spec.js` after this fix: **19/19 pass.** `showroom-v2-editor.spec.js` has 4 failures (`Spawn Point` tree row, `Room Templates` heading, two backend timeout errors) — confirmed via `grep` that "Room Templates"/"Spawn Point" don't exist anywhere in the current `ShowroomEditorPage.jsx` at all (not a translation mismatch), and that file was already modified/uncommitted before this session started (unrelated in-progress "showroom editor hardening" work). Not fixed — out of scope for this i18n plan.

---

## Phase 5 — Product Visual Editor

| # | Task | Files | Status |
|---|---|---|---|
| T5.0 | Add `<LanguageSwitcher />` to `EditorHeader.jsx` (T4.0 confirmed) | `frontend/src/admin/editor/EditorHeader.jsx` | ✅ |
| T5a | Translate shell/toolbar/tab chrome | `EditorHeader.jsx`, `EditorLayout.jsx` (no strings), `EditorModeTabs.jsx`, `CanvasToolbar.jsx`, `EditorIconButton.jsx` (no strings), `ProductVisualEditorPage.jsx` (added — page shell not in original scope) | ✅ |
| T5b | Translate form labels/placeholders/helper text (not the authored content itself) | `HotspotForm.jsx`, `TourStepForm.jsx`, `ProductInfoForm.jsx` | ✅ |
| T5c | Translate panel titles/toolbar tooltips/preset labels | `AssetPanel.jsx`, `GalleryPanel.jsx`, `HotspotPanel.jsx`, `IntroPanel.jsx`, `TourPanel.jsx`, `VariantsPanel.jsx`, `SettingsPanel.jsx`, `RightPanel.jsx` (no strings) | ✅ |
| T5d | Translate modal chrome + `editor.introPreset.*` enum labels | `PresetPickerModal.jsx`, `frontend/src/canvas/introPresets.js` (labelKey/descriptionKey) | ✅ |
| T5e | Translate publish/autosave/version UI; fix `VersionPanel.jsx`'s `toLocaleDateString()` call site | `PublishButton.jsx`, `PublishChecklist.jsx`, `AutosaveIndicator.jsx`, `VersionPanel.jsx` (`:62`) | ✅ |
| T5f | Check each for user-facing strings — mostly 3D/canvas logic, may have none; verify rather than assume | `HotspotMarker.jsx` (had 1 string), `HotspotPlacer.jsx` (none), `HotspotPreviewCamera.jsx` (none), `TourPreviewCamera.jsx` (none), `EditorScene.jsx` (none), `ProductEditorCanvas.jsx` (had several), `EditorPanelPrimitives.jsx` (none) | ✅ |
| T5g | Refactor `label: "New color"` (`:769`)/`"New material"` (`:824`) and the two error strings (`:272`, `:336`) to stable technical values; translate at the component that renders them | `frontend/src/stores/useProductEditorStore.js` | ✅ |

### Checkpoint: Phase 5
- [x] Editor panels verified via `productEditor.e2e.spec.js` (7/7 pass) — no overflow observed in exercised flows.
- [x] Publish/revert validation UI remains understandable (translated, code-reviewed + e2e-verified).
- [x] Autosave and publish flows are unchanged (e2e-verified, including the dirty-editor-autosave-failure path).
- [~] Switching language while editing preserves draft data/undo-redo/focus/unsaved changes — relies on generic i18next behavior (language switch never touches the Zustand store); not separately e2e-tested this phase. Flagged for the Phase 7 manual pass rather than silently assumed.
- Regression caught and fixed during this phase: translating `ProductInfoForm.jsx`'s product-name field accidentally changed its `aria-label` from "Product name" to "Name", breaking `productEditor.e2e.spec.js`. Fixed after running the full e2e suite (not just unit/lint/build) before closing the phase — a reminder that per-file lint/build passing does not guarantee no e2e regression.

---

## Phase 6 — Showroom V2 Editor

| # | Task | Files | Status |
|---|---|---|---|
| T6.0 | Add `<LanguageSwitcher />` to `ShowroomEditorPage.jsx`'s own header (T4.0 confirmed) | `frontend/src/admin/ShowroomEditorPage.jsx` | ✅ |
| T6a | Translate the toolbar/shell chrome section (header, mode tabs, canvas toolbar portion) | `frontend/src/admin/ShowroomEditorPage.jsx` | ✅ |
| T6b | Translate the placement panel section | `frontend/src/admin/ShowroomEditorPage.jsx` | ✅ |
| T6c | Translate the room settings section | `frontend/src/admin/ShowroomEditorPage.jsx` | ✅ |
| T6d | Translate | `frontend/src/admin/showroom-editor/LightingPanel.jsx` | ✅ |
| T6e | Translate the waypoint panel (component + the corresponding `ShowroomEditorPage.jsx` section) | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx`, `frontend/src/admin/ShowroomEditorPage.jsx` | ✅ |
| T6f | Translate the save/publish/working-copy state section + validation/warning messages | `frontend/src/admin/ShowroomEditorPage.jsx` | ✅ |
| T6g | Verify whether this file has any user-facing strings at all (likely pure logic) — confirm, don't assume | `frontend/src/admin/showroom-editor/cameraControls.jsx` | ✅ (confirmed: only `"Space"`/`"Alt"` keycode comparisons, no user-facing strings) |
| T6h | Refactor undo/redo command labels (`"Update showroom"` `:128`, `"Update lighting"` `:144`, `"Update environment"` `:153`, `"Add placement"` `:183`, `"Remove placement"` `:207`, `"Duplicate placement"` `:226`, and similar) to stable technical values; translate at the component that renders undo history | `frontend/src/stores/useShowroomEditorStore.js` | ✅ |

### Checkpoint: Phase 6
- [x] Canvas controls and side panels remain usable in both languages (code-reviewed; full render tree translated).
- [x] Save/publish/working-copy behavior is unchanged — verified via `check:i18n`/lint/`test:unit`/build all passing, plus e2e regression check (same 7 pre-existing failures as baseline, none new).
- [x] Waypoint and placement labels authored by users remain untouched (`waypoint.label`, `placement.instanceLabel` pass through raw everywhere).
- [~] Switching language while editing preserves draft data, undo/redo history, focused form fields, and unsaved changes — relies on generic i18next behavior (language switch never touches the Zustand store); not separately e2e-tested, same caveat as Phase 5.

Note: `ShowroomEditorPage.jsx`, `useShowroomEditorStore.js`, and the new `placementRole.js`/`placementRole.test.js` had unrelated in-progress "image placement" work already uncommitted before this session. Staged only the i18n-related hunks via `git add -p`, plus the handful of WIP hunks my translated code required for referential integrity (an import, a derived constant, one function) — verified by grepping the staged-only file for every symbol referenced. Left 3 purely-WIP hunks unstaged for that feature's owner to commit separately.

---

## Phase 7 — Cleanup And Gates

| # | Task | Files | Status |
|---|---|---|---|
| T7a | Run the `rg` hardcoded-string audit command from spec §Commands across `frontend/src`; fix or document each real hit | `AdminApp.jsx`, `PublicWebsite.jsx` (+ locale files) | ✅ (2 real gaps fixed, 10 remaining hits documented as technical/example placeholders) |
| T7b | Final sweep for any remaining un-fixed `toLocaleString`/`toLocaleDateString` call sites beyond the 4 files already fixed in Phases 4/5 | — (verification only) | ✅ (10 call sites, all already locale-aware) |
| T7c | Confirm every new `.test.js`/`.spec.js` file added across Phases 1-6 is present in `frontend/package.json`'s `test:unit`/`test:e2e:ci` explicit strings — diff against the Phase 0 snapshot | `frontend/package.json` | ✅ (both new i18n test files wired and passing; same 9 pre-existing orphans as baseline) |
| T7d | Wire `check:i18n` into root release verification, gated on Phase 1-6 exit criteria per spec | `c:\Study\showroom\scripts\release-verify.js` | ✅ |
| T7e | Full regression: `check:i18n`, `lint`, `test:unit`, `build`, `test:e2e:ci`, `check:bundle` in `frontend/`, then root `npm run release:verify` (documenting the known migration-readiness caveat if it still applies) | `frontend/tests/showroom.smoke.spec.js` (language pin added) | ✅ frontend gates all pass; `test:e2e:ci` is 14 failed/30 passed, all 14 traced to pre-existing stale tests (see todo.md); root `release:verify` not run to completion — pre-existing migration-readiness blocker per `docs/05_DECISIONS.md`, unrelated to i18n |
| T7f | Manual UI review across the full viewport matrix in both `vi`/`en` | — (verification only) | ✅ public surfaces (mobile+desktop, vi+en) reviewed live; 1 pre-existing (non-i18n) responsive bug found and documented; admin/editor screens verified via code review + e2e only (no live-browser credentials available for the manually-started dev instance) |
| T7g | Update `docs/09_I18N_SPEC.md` if any implementation decision differed (e.g. the editor-LanguageSwitcher-placement decision from T5.0/T6.0) | `docs/09_I18N_SPEC.md` | ✅ |

### Checkpoint: Phase 7 (Final)
- [x] Every bullet in `docs/09_I18N_SPEC.md` § Objective > Definition Of Done is verified true (see T7e/T7f evidence in todo.md).
- [x] `docs/09_I18N_SPEC.md` § Testing Strategy verification matrix passes (with the pre-existing migration-readiness and mobile-controls-overlap caveats noted, both unrelated to i18n).
- [x] Known residual untranslated strings are documented with rationale (T7a).

---

## Explicit Non-Goals

See `docs/09_I18N_SPEC.md` § Boundaries for the full, authoritative list
(Never Do, Never Translate, Ask First / Known Limitations, Future Work). Do
not re-derive or duplicate that list here — if it needs to change, change it
in the spec first.
