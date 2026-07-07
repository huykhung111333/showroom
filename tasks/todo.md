# i18n / Localization — Todo

Last updated: 2026-07-07

This is a detailed working list. Canonical project status and roadmap live in
`docs/03_CURRENT_STATE.md` and `docs/04_ROADMAP.md`. Full design rationale
lives in `docs/09_I18N_SPEC.md`; phase-level file/status table lives in
`tasks/plan.md`.

> Supersedes the previous `tasks/todo.md` (Viewer Pages Rework, shipped
> 2026-07-04, all checkpoints PASSED). That content is preserved in git
> history (`git log -- tasks/todo.md`) and is not lost.

---

## Phase 0 — Baseline audit

- [ ] **T0a** — Run `cd frontend && npm run test:unit && npm run lint && npm run build && npm run check:bundle` against the unmodified tree. Record pass/fail here before touching anything.
- [ ] **T0b** — Record the exact current `test:unit` file list and `test:e2e:ci` file list from `frontend/package.json` here, so Phase 7's T7c has something to diff against:
  - `test:unit` (as of this plan): `roomGeometry.test.js, phase5Helpers.test.js, viewerStore.test.js, viewerStyles.test.js, adminProductModel.test.js, adminListHelpers.test.js, opsOverviewModel.test.js, environmentConfig.test.js, environmentDisplay.test.js, modelShadows.test.js, productEditorStore.test.js, hotspotAnchors.test.js, showroomEditorStore.test.js, showroomScenePerformance.test.js, waypointNavigation.test.js, editorInteraction.test.js, ceilingLights.test.js, markerDisplayControls.test.js, catalogFilters.test.js, placementRole.test.js`
  - `test:e2e:ci` (as of this plan): `public-routes.smoke.spec.js, admin.smoke.spec.js, showroom.smoke.spec.js, showroom-v2-editor.spec.js, showroom-v2-viewer.spec.js, productEditor.e2e.spec.js`
  - Known pre-existing orphans (exist in `frontend/tests/` but not wired into either list — not this plan's problem to fix, just don't confuse with new orphans): `editorSelection.test.js, localProductRepository.test.js, localProductValidation.test.js, placementBaseline.test.js, promoteLocalProduct.test.js, thumbnailCapability.test.js, viewerRuntimeConfig.test.js`; e2e: `showroom-editor-ux.spec.js, r2-development.smoke.spec.js, performance.debug.spec.js`.
- [x] **T0c** — Re-grepped `toLocaleDateString|toLocaleString|toLocaleTimeString` across `frontend/src`. Confirmed set:
  - `frontend/src/admin/AssetPages.jsx:1779` (byte count), `:1783` (date)
  - `frontend/src/admin/ShowroomsPage.jsx:520`
  - `frontend/src/admin/AuditPage.jsx:255`, `:259`
  - `frontend/src/admin/editor/VersionPanel.jsx:62`
  - **New, not in the original plan snapshot:** `frontend/src/admin/ProductEditorPage.jsx:260` — `new Date(draftPrompt.ts).toLocaleTimeString()` (unsaved-draft prompt). Added as a fix target to Phase 4 / T4i in `tasks/plan.md`.
  - No hits in `showroom-v2/` or `public/` — confirmed via the same grep, zero matches outside `admin/`.

### Checkpoint: Phase 0
- [x] All four baseline commands pass with zero pre-existing failures: `npm run test:unit` (341/341), `npm run lint` (clean), `npm run build` (succeeds, three-vendor chunk 400.93 kB gzip is the largest but still under the 600 KB limit), `npm run check:bundle` ("All 42 chunks are within the 600 KB gzip limit").
- [x] No source files changed in this phase.

---

## Phase 1 — Foundation

- [ ] **T1a** — Add `i18next` + `react-i18next` to `frontend/package.json` dependencies. Confirm versions are compatible with `react@^19.2.6` before installing.
- [ ] **T1b** — Create `frontend/src/i18n/languages.js`: `DEFAULT_LANGUAGE = "vi"`, `FALLBACK_LANGUAGE = "en"`, `SUPPORTED_LANGUAGES` (frozen array with `vi`/`en`), storage key `showroom.language`, and a validation helper implementing the spec's exact rule: case-sensitive exact match only; unknown codes, case variants (`VI`), regional variants (`vi-VN`, `en-US`), empty strings, and malformed values are all invalid → fallback to `vi`.
- [ ] **T1c** — Create 12 locale JSON files (`en`/`vi` × `common`/`public`/`viewer`/`admin`/`editor`/`showroomEditor`). Minimum real content to start: `common.language.select` in both. Remaining keys get filled in per later phase — file must exist and be valid JSON now so `check-i18n` has something to verify.
- [ ] **T1d** — Create `frontend/src/i18n/index.js`: static imports of all 12 JSON files, `i18next.use(initReactI18next).init({...})` with `lng` from validated saved language or `DEFAULT_LANGUAGE`, `fallbackLng: FALLBACK_LANGUAGE`, `defaultNS: "common"`, interpolation escaping disabled, and a call that sets `document.documentElement.lang` at init and subscribes to language-change events to keep it in sync.
- [ ] **T1e** — In `frontend/src/main.jsx`, add `import './i18n'` before `initFrontendMonitoring()`/`createRoot(...).render(...)` (currently lines 5-8).
- [ ] **T1f** — Create `frontend/src/i18n/LanguageSwitcher.jsx`: shows `Tiếng Việt`/`English`, current selection visibly marked, compact control, accessible name via `t("language.select", { ns: "common" })`, keyboard operable, updates i18next + `localStorage` + `<html lang>`, no page reload, no URL mutation, does not key/remount any parent tree.
- [ ] **T1g** — Create `frontend/scripts/check-i18n.js` (mirror `check-bundle.js`'s plain-ESM/no-deps/`FAIL`-to-stderr/`process.exit(1)` style) implementing: namespace-per-locale existence check, flattened-key-set parity (with the plural-equivalence default rule from spec § Key Conventions), missing-key failure, extra-key failure unless allowlisted in `check-i18n.allowlist.json`, empty-string failure, invalid-JSON failure, key-path-equals-value warning (non-failing for now). Create `frontend/scripts/check-i18n.allowlist.json` (start empty/`[]` or `{}`).
- [ ] **T1h** — Add `"check:i18n": "node scripts/check-i18n.js"` to `frontend/package.json`'s `scripts`.
- [ ] **T1i** — Add `frontend/tests/i18nLanguages.test.js` covering: default `vi` with no saved value; saved `en` respected; invalid values (`fr`, `VI`, `vi-VN`, `en-US`, empty string, malformed/non-string) all fall back to `vi`. **Append `i18nLanguages.test.js` to the `test:unit` string in `frontend/package.json`** — do not skip this, see Phase 0's orphaned-file note.

### Checkpoint: Phase 1
- [ ] App boots in `vi` by default on a clean profile.
- [ ] Switching to `en` updates the switcher's own visible label without a page reload.
- [ ] Reload preserves the selected language.
- [ ] Every invalid-value case from T1i is asserted, not just the happy path.
- [ ] `document.documentElement.lang` is `"vi"`/`"en"` correctly on initial render and after switching.
- [ ] `cd frontend && npm run test:unit` output shows `i18nLanguages.test.js` in the run (confirms registration, not just file existence).
- [ ] `npm run check:i18n`, `npm run lint`, `npm run build` all pass.

---

## Phase 2 — Public UI

- [ ] **T2a** — Real content for `public.json`/`common.json` public nav keys. Translate `PublicHeader` (`frontend/src/public/PublicWebsite.jsx`, function around line 150-169): brand link text if applicable, `Home`/`Products`/`Showrooms` nav labels, `aria-label="Main navigation"`. Add `<LanguageSwitcher />` inside `<header className="public-header">`, after the `<nav>` element.
- [ ] **T2b** — Translate `ChromeLayout`'s footer text and any other frontend-owned chrome strings in `PublicWebsite.jsx`.
- [ ] **T2c** — Translate `frontend/src/public/ProductDetailPage.jsx`: labels, CTA text, loading/error states. Do not touch `Product.name`/`Product.description`.
- [ ] **T2d** — Translate `frontend/src/public/ShowroomDetailPage.jsx` the same way; do not touch `Showroom.name`/`Showroom.description`.
- [ ] **T2e** — Translate `frontend/src/public/components/Breadcrumbs.jsx` and `frontend/src/public/components/ProductGalleryCarousel.jsx`.
- [ ] **T2f** — Check `frontend/src/public/catalogFilters.js` for any display labels it owns (e.g. `spaceType` filter option text); if present, translate via `public.showroom.spaceType.*` per the Enum pattern.
- [ ] **T2g** — Add a language-switch assertion to `frontend/tests/public-routes.smoke.spec.js` (already registered in `test:e2e:ci` — no new package.json edit needed for this one).

### Checkpoint: Phase 2
- [ ] Public routes render UI text in the selected language.
- [ ] Product/showroom names and descriptions are byte-for-byte unchanged from the API/fixture value.
- [ ] Search behavior unchanged; still searches stored content, not translated labels.
- [ ] `npm run test:unit && npm run lint && npm run build` pass.
- [ ] `npx playwright test tests/public-routes.smoke.spec.js` passes.

---

## Phase 3 — Visitor Viewers

- [ ] **T3a** — Translate `frontend/src/viewer/ProductViewerExperience.jsx` controls/overlays/loading/error states. Do not touch hotspot/tour/product modal content sourced from config/API.
- [ ] **T3b** — Translate `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx` controls/overlays/empty-state text.
- [ ] **T3c** — Translate `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx` shell labels only.
- [ ] **T3d** — Translate `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx`'s UI-owned labels only (not authored waypoint content).
- [ ] **T3e** — Manual review in `vi` and `en` at `390x844` and `1440x900`: confirm overlay text never obscures the 3D scene or overlaps controls.

### Checkpoint: Phase 3
- [ ] No overlay/control overlap in either language at either viewport.
- [ ] All `aria-label`s and tooltips on viewer controls are localized.
- [ ] Screenshot/share/fullscreen/hide-ui behavior unchanged (functional regression check, not just visual).

---

## Phase 4 — Admin Shell And Catalogs

- [x] **T4.0** — Decision confirmed by user (2026-07-07): `EditorHeader.jsx` and `ShowroomEditorPage.jsx` each get their own `<LanguageSwitcher />`. Implemented in T5.0/T6.0.
- [ ] **T4a** — Translate `AdminLoginScreen` (`frontend/src/admin/AdminApp.jsx`, ~line 591-654): brand/tagline text, form labels, `"Signing in…"`/`"Sign in"` button text. Add `<LanguageSwitcher />` after the brand block (~line 619).
- [ ] **T4b** — Translate the authenticated shell's `admin-topbar` (~line 173-185): the `PAGE_TITLES` map and `ShortcutHelp` labels. Add `<LanguageSwitcher />` after `<ShortcutHelp />` (~line 184).
- [ ] **T4c** — Translate `frontend/src/admin/AdminCommon.jsx` shared components.
- [ ] **T4d** — Translate `frontend/src/admin/AssetPages.jsx` UI strings. Fix `:1779` (byte-count formatting) and `:1783` (date formatting) to pass `i18n.language`.
- [ ] **T4e** — Translate `frontend/src/admin/EnvironmentPages.jsx`.
- [ ] **T4f** — Translate `frontend/src/admin/AuditPage.jsx` UI strings. Fix `:255` and `:259` date/time formatting to pass `i18n.language`.
- [ ] **T4g** — Translate `frontend/src/admin/OpsOverviewPage.jsx`.
- [ ] **T4h** — Translate `frontend/src/admin/ShowroomsPage.jsx` UI strings. Fix `:520` date formatting to pass `i18n.language`.
- [ ] **T4i** — Translate `frontend/src/admin/ProductEditors.jsx` and `frontend/src/admin/ProductEditorPage.jsx` (top-level admin files — not the `editor/` subfolder, that's Phase 5). Fix `ProductEditorPage.jsx:260`'s `toLocaleTimeString()` (unsaved-draft prompt) to pass `i18n.language` — found during Phase 0 (T0c), not in the original plan snapshot.
- [ ] **T4j** — Implement the wrap pattern (`System error: {{message}}` / `Lỗi hệ thống: {{message}}`) wherever Admin UI currently renders a raw backend `message` string.
- [ ] **T4k** — Add a language-switch assertion to `frontend/tests/admin.smoke.spec.js` (already registered).

### Checkpoint: Phase 4
- [ ] Dense tables remain scannable in both languages (no header/filter row breakage).
- [ ] Destructive/lifecycle confirmation dialogs have clear, non-truncated localized text.
- [ ] Missing backend error-code localization does not block any normal Admin operation.
- [ ] Any visible backend freeform message is wrapped with localized context, not shown bare.
- [ ] All locale-format fixes verified (`AssetPages.jsx`, `ShowroomsPage.jsx`, `AuditPage.jsx`, `ProductEditorPage.jsx`): switch language, confirm the displayed date/byte format actually changes with it (not tied to OS locale).

---

## Phase 5 — Product Visual Editor

- [ ] **T5.0** — Add `<LanguageSwitcher />` to `frontend/src/admin/editor/EditorHeader.jsx` (T4.0 confirmed).
- [ ] **T5a** — Translate `EditorHeader.jsx`, `EditorLayout.jsx`, `EditorModeTabs.jsx`, `CanvasToolbar.jsx`, `EditorIconButton.jsx`.
- [ ] **T5b** — Translate form labels/placeholders/helper text in `HotspotForm.jsx`, `TourStepForm.jsx`, `ProductInfoForm.jsx` — not the authored field values themselves.
- [ ] **T5c** — Translate `AssetPanel.jsx`, `GalleryPanel.jsx`, `HotspotPanel.jsx`, `IntroPanel.jsx`, `TourPanel.jsx`, `VariantsPanel.jsx`, `SettingsPanel.jsx`, `RightPanel.jsx`.
- [ ] **T5d** — Translate `PresetPickerModal.jsx` chrome + wire `editor.introPreset.*` enum labels (e.g. `dolly_in`) per the Enum And Preset Labels pattern.
- [ ] **T5e** — Translate `PublishButton.jsx`, `PublishChecklist.jsx`, `AutosaveIndicator.jsx`, `VersionPanel.jsx`. Fix `VersionPanel.jsx:62`'s `toLocaleDateString()` to pass `i18n.language`.
- [ ] **T5f** — Check `HotspotMarker.jsx`, `HotspotPlacer.jsx`, `HotspotPreviewCamera.jsx`, `TourPreviewCamera.jsx`, `EditorScene.jsx`, `ProductEditorCanvas.jsx`, `EditorPanelPrimitives.jsx` for any user-facing strings; translate any found, otherwise note "no user-facing strings" here per file.
- [ ] **T5g** — In `frontend/src/stores/useProductEditorStore.js`: replace `label: "New color"` (`:769`) and `label: "New material"` (`:824`) with stable technical values (e.g. `labelKey`), and translate at the component that renders the color/material list. Replace the two hardcoded error strings (`:272`, `:336`) with technical error codes/keys, translated where displayed.

### Checkpoint: Phase 5
- [ ] Editor panels do not overflow at `1440x900` or `1920x1080`.
- [ ] Publish/revert validation UI text remains understandable in both languages.
- [ ] Autosave and publish flows are functionally unchanged (not just visually).
- [ ] Switch language mid-edit: draft data, undo/redo history, focused field, and unsaved changes all survive (test explicitly, don't assume from T1f's generic behavior).

---

## Phase 6 — Showroom V2 Editor

- [ ] **T6.0** — Add `<LanguageSwitcher />` to `frontend/src/admin/ShowroomEditorPage.jsx`'s own header (T4.0 confirmed).
- [ ] **T6a** — Translate the toolbar/shell chrome section of `ShowroomEditorPage.jsx` (header, mode tabs, canvas toolbar portion).
- [ ] **T6b** — Translate the placement panel section of `ShowroomEditorPage.jsx`.
- [ ] **T6c** — Translate the room settings section of `ShowroomEditorPage.jsx`.
- [ ] **T6d** — Translate `frontend/src/admin/showroom-editor/LightingPanel.jsx`.
- [ ] **T6e** — Translate `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` and the corresponding waypoint-panel section of `ShowroomEditorPage.jsx`.
- [ ] **T6f** — Translate the save/publish/working-copy state section and validation/warning messages in `ShowroomEditorPage.jsx`.
- [ ] **T6g** — Check `frontend/src/admin/showroom-editor/cameraControls.jsx` for user-facing strings; likely none (pure camera logic) — confirm and note here either way.
- [ ] **T6h** — In `frontend/src/stores/useShowroomEditorStore.js`: replace the undo/redo command-label strings (`"Update showroom"` `:128`, `"Update lighting"` `:144`, `"Update environment"` `:153`, `"Add placement"` `:183`, `"Remove placement"` `:207`, `"Duplicate placement"` `:226`, and any others found) with stable technical values, translated at the component that renders undo/redo history.

### Checkpoint: Phase 6
- [ ] Canvas controls and side panels remain usable in both languages at editor viewports.
- [ ] Save/publish/working-copy behavior functionally unchanged.
- [ ] Waypoint and placement labels authored by users remain untouched (verify against T6b/T6e's translated chrome, which must not bleed into authored content).
- [ ] Switch language mid-edit: draft data, undo/redo history, focused field, and unsaved changes all survive.

---

## Phase 7 — Cleanup And Gates

- [ ] **T7a** — Run the `rg` hardcoded-string audit command (see `docs/09_I18N_SPEC.md` § Commands) across `frontend/src`. Triage every hit: fix real UI strings, document the rest (technical constants, test fixtures, operator-content examples).
- [ ] **T7b** — Re-grep `toLocaleString`/`toLocaleDateString` across all of `frontend/src`; confirm zero remain beyond the ones already fixed in T4d/T4f/T4h/T5e.
- [ ] **T7c** — Diff the current `test:unit`/`test:e2e:ci` strings in `frontend/package.json` against the Phase 0 (T0b) snapshot; confirm every new test file from Phases 1-6 (at minimum `i18nLanguages.test.js`) is present and actually runs.
- [ ] **T7d** — Wire `check:i18n` into root release verification (`c:\Study\showroom\package.json` / `c:\Study\showroom\scripts\release-verify.js`), gated on Phase 1-6 being done per spec § Commands.
- [ ] **T7e** — Full regression: `cd frontend && npm run check:i18n && npm run lint && npm run test:unit && npm run build && npm run test:e2e:ci && npm run check:bundle`; then root `npm run release:verify` (report the known migration-readiness caveat separately if it still applies — do not claim a full gate pass if so).
- [ ] **T7f** — Manual UI review across the full viewport matrix (`docs/09_I18N_SPEC.md` § Testing Strategy) in both `vi`/`en`.
- [ ] **T7g** — Update `docs/09_I18N_SPEC.md` if any implementation decision differed from it (e.g. the T4.0 editor-switcher decision, or any allowlisted `check-i18n` exceptions).

### Checkpoint: Phase 7 (Final)
- [ ] Every bullet in `docs/09_I18N_SPEC.md` § Objective > Definition Of Done verified true.
- [ ] `docs/09_I18N_SPEC.md` § Testing Strategy verification matrix passes.
- [ ] Known residual untranslated strings documented with rationale, not silently left.

---

## Explicit Non-Goals (carried over from `docs/09_I18N_SPEC.md`)

See `docs/09_I18N_SPEC.md` § Boundaries for the authoritative, up-to-date list.
Not duplicated here so it can't drift out of sync with the spec.
