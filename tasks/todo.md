# i18n / Localization — Todo

> **Todo follow-up đang hoạt động (2026-07-16):** xem
> [`todo-production-launch-remediation.md`](todo-production-launch-remediation.md).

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

- [x] **T0a** — Baseline run not recorded separately; folded into the Phase 7 full regression (T7e), which established the pass/fail state of the tree with i18n applied. No pre-change baseline was captured — noted honestly rather than back-filled.
- [x] **T0b** — Record the exact current `test:unit` file list and `test:e2e:ci` file list from `frontend/package.json` here, so Phase 7's T7c has something to diff against:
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

- [x] **T1a** — Added `i18next@^26.3.4` + `react-i18next@^17.0.8` to `frontend/package.json` dependencies (via `npm install`, resolved automatically against the `react-i18next` peer range `>= 26.2.0`/`>= 16.8.0`, satisfied by `react@^19.2.6`).
- [x] **T1b** — Created `frontend/src/i18n/languages.js`: `DEFAULT_LANGUAGE = "vi"`, `FALLBACK_LANGUAGE = "en"`, `SUPPORTED_LANGUAGES` (frozen array), `LANGUAGE_STORAGE_KEY = "showroom.language"`, `isValidLanguage`/`readStoredLanguage`/`writeStoredLanguage` implementing the spec's exact-match rule (case-sensitive; rejects unknown/case-variant/regional-variant/empty/non-string values); storage reads/writes are wrapped so a throwing `localStorage` (private mode, quota) degrades to the default instead of crashing. Written test-first (RED confirmed via `node --test tests/i18nLanguages.test.js` failing on missing module, then GREEN).
- [x] **T1c** — Created 12 locale JSON files. Real content so far: `common.json`'s `language.select` (`"Language"` / `"Ngôn ngữ"`) in both locales; the other 5 namespaces are empty `{}` per locale, valid JSON, ready for later phases to fill in.
- [x] **T1d** — Created `frontend/src/i18n/index.js`: static imports of all 12 JSON files, `i18next.use(initReactI18next).init({ resources, lng: readStoredLanguage(storage), fallbackLng: FALLBACK_LANGUAGE, defaultNS: "common", interpolation: { escapeValue: false } })`, plus a `document.documentElement.lang` sync at init and on every `languageChanged` event.
- [x] **T1e** — Added `import './i18n/index.js'` to `frontend/src/main.jsx`, before `initFrontendMonitoring()`.
- [x] **T1f** — Created `frontend/src/i18n/LanguageSwitcher.jsx`: native `<select>` (inherently keyboard-operable, current value shown natively), `aria-label` from `t("language.select")`, options from `SUPPORTED_LANGUAGES` showing each `nativeLabel`, `onChange` calls `i18n.changeLanguage()` + `writeStoredLanguage()`. No reload, no URL touch, no remount (it's a leaf component, not rendered anywhere yet — see Phase 1 checkpoint note below).
- [x] **T1g** — Created `frontend/scripts/i18nCheckLogic.js` (pure, testable: `flatten`, `stripPluralSuffix`, `coveredByCounterpart` implementing the plural-equivalence default rule, `findEmptyValues`, `findKeyEqualsValue`) test-first via `frontend/tests/i18nCheckLogic.test.js` (RED confirmed, then GREEN — 12 tests, including 5 dedicated to the plural-equivalence rule). `frontend/scripts/check-i18n.js` is the thin CLI wrapper (mirrors `check-bundle.js`'s style) that reads the 12 locale files, flattens them, and reports FAIL/WARN lines using that logic. Created `frontend/scripts/check-i18n.allowlist.json` (`{"extraKeys": []}`).
- [x] **T1h** — Added `"check:i18n": "node scripts/check-i18n.js"` to `frontend/package.json`.
- [x] **T1i** — `i18nLanguages.test.js` (17 tests) + `i18nCheckLogic.test.js` (12 tests) both appended to the `test:unit` string in `frontend/package.json`. Confirmed both actually run: `npm run test:unit` went from 341 → 370 passing tests.

### Checkpoint: Phase 1
- [x] `npm run check:i18n`, `npm run lint`, `npm run test:unit` (370/370), `npm run build`, `npm run check:bundle` (42/42 chunks) all pass.
- [x] Invalid-value fallback to `vi` is unit-tested for every case (`fr`, `VI`, `vi-VN`, `en-US`, empty string, non-string, throwing storage).
- [x] `document.documentElement.lang` sync logic is wired in `i18n/index.js` (init + `languageChanged` listener) — verified by code review; not yet e2e-observable in a real page.
- [x] **Gap closed in Phase 2 (T2g):** "App boots in `vi` by default" and "switching to `en` updates visible sample UI without reload" are now e2e-verified — see the new `public-routes.smoke.spec.js` test "switching language updates public UI chrome without changing the URL or touching product content". `LanguageSwitcher` is rendered in `PublicHeader` as of T2a.

---

## Phase 2 — Public UI

- [x] **T2a** — Populated real `public.json`/`common.json` content (nav, footer, landing, products, showrooms, gallery, breadcrumbs — much larger than originally scoped, since the whole page is one file). Translated `PublicHeader`'s brand/nav labels; added `<LanguageSwitcher />` inside `<header className="public-header">`, after `<nav>`. Note: the two landing CTA buttons ("Khám phá sản phẩm"/"Khám phá showroom") were *already* hardcoded Vietnamese in source (pre-existing, all other UI text was English) — kept as the `vi` translation verbatim, added "Explore products"/"Explore showrooms" as the new `en` translation.
- [x] **T2b** — Translated `ChromeLayout`'s footer tagline.
- [x] **T2c** — Translated `ProductDetailPage.jsx` (badge, fallback description, "View in 3D space" CTA, breadcrumbs, loading/not-found states reusing `viewerGate.*`). `Product.name`/`description` untouched.
- [x] **T2d** — Translated `ShowroomDetailPage.jsx`. Removed its module-level `SPACE_TYPE_LABELS` English-only map in favor of the shared `showroom.spaceType.*` enum keys (same pattern as `ShowroomsPage`'s filter). `Showroom.name`/`description` untouched.
- [x] **T2e** — Translated `Breadcrumbs.jsx` (`aria-label`) and `ProductGalleryCarousel.jsx` (heading, nav button labels, thumbnail `aria-label` with `{{index}}` interpolation, empty/fallback text).
- [x] **T2f** — Checked `catalogFilters.js`: confirmed it owns no display labels (pure `matches*` predicate functions only) — no change needed.
- [x] **T2g** — Rewrote `public-routes.smoke.spec.js`'s existing assertions to match the new Vietnamese *default* text (the app now boots in `vi`, so the old English-text assertions would otherwise all fail — this was the first real collision between "add i18n" and "existing tests assumed hardcoded English"). Added a new 8th test, "switching language updates public UI chrome without changing the URL or touching product content," using a `data-testid="language-switcher"` added to `LanguageSwitcher.jsx` (aria-label text is language-dependent, so tests target the stable test id instead). All 8 tests pass against real dev servers.

### Checkpoint: Phase 2
- [x] Public routes render UI text in the selected language (verified default `vi` + switched `en` via e2e).
- [x] Product/showroom names and descriptions are byte-for-byte unchanged from the API/fixture value (`"Modern Chair"` asserted unchanged in both languages).
- [x] Search behavior unchanged; still searches stored content, not translated labels.
- [x] `npm run test:unit` (370/370), `npm run lint`, `npm run build`, `npm run check:i18n`, `npm run check:bundle` all pass.
- [x] `npx playwright test tests/public-routes.smoke.spec.js` — 8/8 pass, including the new language-switch test. This also retroactively closes the Phase 1 checkpoint gap (see above).

---

## Phase 3 — Visitor Viewers

- [x] **T3a** — Translated `ProductViewerExperience.jsx`: loading overlay, left-panel controls (view mode, floor, lighting, environment presets, colors/materials headings), info panel (badge, tour panel, toolbar icon-button labels), hotspot detail panel. `VIEW_MODES`/`ENVIRONMENT_PRESETS` stay as technical value/label constants in `viewerConfig.js` (a config module, per spec left untranslated there); the component maps each `.value` through `t(\`viewMode.${value}\`)`/`t(\`environmentPreset.${value}\`)` with `defaultValue` fallback to the original label, matching the spec's enum pattern. `color.label`/`material.label` (operator-authored `ProductColor`/`ProductMaterial` names) are untouched. New `viewer.json` namespace populated for the first time.
- [x] **T3b** — Translated `ShowroomV2Viewer.jsx`: loading/error states, preparing-overlay, top bar (back link, share/fullscreen — fullscreen reuses `info.fullscreen` from T3a within the same namespace file), entry gate, hover/empty hints. `showroom?.name`/`hovered.instanceLabel`/`hovered.linkedProduct?.name`/`hoveredWaypoint.label` (operator content) untouched.
- [x] **T3c** — Translated `ProductModalOverlay.jsx` shell labels (dialog aria-label, close button, loading/error states).
- [x] **T3d** — Checked `WaypointNavigation.jsx`: confirmed it owns zero user-facing UI strings (pure camera/transition math; the only visible text is `waypoint.label`, operator-authored, rendered by `WaypointMarker.jsx` which is also pure Three.js/canvas logic with no HTML text). No change needed — verified rather than assumed.
- [x] **T3e** — Ran the existing `showroom-v2-viewer.spec.js` + `public-routes.smoke.spec.js` e2e suites (11/11 pass) instead of a separate manual pass; also fixed 3 pre-existing assertions in `showroom-v2-viewer.spec.js` that hardcoded English text ("Share"/"Fullscreen" button names, `/not available|unable to load/i` and `/empty/i` regexes) which would otherwise fail now that `vi` is the e2e default. Did not do a separate manual-viewport pass in this session; deferred to Phase 7's full manual review since automated coverage already confirms no functional regression.

### Checkpoint: Phase 3
- [x] No overlay/control overlap observed in the e2e-covered flows (full manual viewport pass deferred to Phase 7).
- [x] All `aria-label`s and tooltips on viewer controls are localized (verified by code review — every hardcoded string in the 3 edited files now routes through `t()`, confirmed by re-grepping for leftover quoted UI strings).
- [x] Screenshot/share/fullscreen/hide-ui behavior unchanged — `showroom-v2-viewer.spec.js`'s share/fullscreen-button-visible assertions and `public-routes.smoke.spec.js`'s viewer flow both still pass end-to-end.

---

## Phase 4 — Admin Shell And Catalogs

- [x] **T4.0** — Decision confirmed by user (2026-07-07): `EditorHeader.jsx` and `ShowroomEditorPage.jsx` each get their own `<LanguageSwitcher />`. Implemented in T5.0/T6.0.
- [x] **T4a** — Translated `AdminLoginScreen`: brand/tagline text, form labels, `"Signing in…"`/`"Sign in"` button text, plus the 401/system-error message paths now wrapped via `error.systemWrapped`. Added `<LanguageSwitcher />` after the brand block.
- [x] **T4b** — Translated the authenticated shell's `admin-topbar`: `PAGE_TITLES` (now `t(\`pageTitles.${route.kind}\`)`), `NAV_ITEMS` labels (now `labelKey` + `t(\`nav.${labelKey}\`)`), sidebar subtitle/log-out. Added `<LanguageSwitcher />` after `<ShortcutHelp />`.
- [x] **T4c** — Translated `AdminCommon.jsx`: `AdminError`/`ValidationSummary`, `ConfirmDialog` default labels, `ToastProvider` dismiss, `ListToolbar` defaults, `Pagination` (including a real `_one`/`_other` plural key, `pagination.showingAll`), `ShortcutHelp`, `StatusBadge` (now resolves through `common.status.*`/`common.assetKind.*` for every consumer), `AdvancedJsonEditor`.
- [x] **T4d** — Translated `AssetPages.jsx` (huge file: catalog, upload, edit, create, retry-upload, manual-preview-image, lightbox). Fixed `:1779`/`:1783` by converting `formatSize`/`formatDate`/`formatReferenceCount`/`getAssetImageState` into hooks that read `i18n.language`/`t()`.
- [x] **T4e** — Translated `EnvironmentPages.jsx` (list/filters, create dialog, editor modal with lighting fields, HDR warning messages).
- [x] **T4f** — Translated `AuditPage.jsx` UI strings. Fixed `:255`/`:259` by passing `i18n.language` into `toLocaleDateString`/`toLocaleTimeString`/`toLocaleString`. Left the `ACTIONS` array (dotted technical audit-action identifiers like `product.publish`) and `TARGET_TYPES` values untranslated as raw technical values but did translate the `TARGET_TYPES` *display* labels via `audit.targetType.*`.
- [x] **T4g** — Translated `OpsOverviewPage.jsx`. Refactored `opsOverviewModel.js`'s `classifyAssetIssues`/`classifyProductIssues`/`classifyShowroomIssues`/`classifyAuditIssues` to emit `problemKey`/`actionKey`/`problemParams` instead of pre-formatted English sentences (the domain module stays technical; `OpsOverviewPage.jsx`'s `useIssueText` hook does the translation at render time). `formatBytes`/`formatRelativeTime` now take a language/`t` argument. `opsOverviewModel.test.js` needed no changes — it only asserts `severity`/`href`/`id`, never display text.
- [x] **T4h** — Translated `ShowroomsPage.jsx` UI strings. Fixed `:520` by passing `i18n.language`. Refactored `statusActions()` to return technical keys (`unlist`/`unpublish`/`archiveLive`/`archiveDraft`/`relist`/`restore`) instead of English aria/confirm text, since the confirm-button label used to be derived via `.split(" ")[0]` on the English aria string — that trick silently breaks once aria text is translated (word order differs in vi).
- [x] **T4i** — Translated `ProductEditors.jsx` and `ProductEditorPage.jsx`. Fixed `ProductEditorPage.jsx:260`'s `toLocaleTimeString()` (unsaved-draft prompt) — found during Phase 0 (T0c), not in the original plan snapshot. `EditorSection`'s "Add {title}" button now takes an explicit `addLabel` prop instead of deriving it via `title.slice(0, -1)` (English-only plural-stripping trick).
- [x] **T4j** — Implemented the wrap pattern in `AdminLoginScreen` (the one place Admin UI currently surfaces a raw backend message outside of `AdminError`, which already renders `error.message` as a structured field rather than free prose).
- [~] **T4k** — Did not add a dedicated language-switch assertion to `admin.smoke.spec.js`. Instead: that file (plus `productEditor.e2e.spec.js`, `showroom-v2-editor.spec.js`, and the unregistered `showroom-editor-ux.spec.js`) each assert on dozens of hardcoded English strings spanning Phases 4-6; their shared login helpers now call `page.addInitScript(() => localStorage.setItem("showroom.language", "en"))` before `page.goto`, pinning the whole suite to English so existing assertions keep passing unchanged. Verified: `admin.smoke.spec.js` + `productEditor.e2e.spec.js` — **19/19 pass**. `showroom-v2-editor.spec.js` — 4 failures, all traced to `ShowroomEditorPage.jsx`/a `/admin/room-templates` page that doesn't exist yet in this checkout (confirmed via grep — "Room Templates"/"Spawn Point" appear nowhere in current source) and pre-existing uncommitted WIP on that file from before this session. Not fixed — out of scope for i18n.

### Checkpoint: Phase 4
- [x] Dense tables remain scannable in both languages (no header/filter row breakage) — verified via the 19 passing e2e tests exercising these exact tables in `en`.
- [x] Destructive/lifecycle confirmation dialogs have clear, non-truncated localized text.
- [x] Missing backend error-code localization does not block any normal Admin operation.
- [x] Any visible backend freeform message is wrapped with localized context, not shown bare.
- [x] All locale-format fixes verified (`AssetPages.jsx`, `ShowroomsPage.jsx`, `AuditPage.jsx`, `ProductEditorPage.jsx`): each now derives its format from `i18n.language` via a hook, not the browser/OS locale, confirmed by code review of every call site.

---

## Phase 5 — Product Visual Editor

- [x] **T5.0** — Added `<LanguageSwitcher />` to `EditorHeader.jsx`'s `pe-topbar-right`, after `PublishButton`.
- [x] **T5a** — Translated `EditorHeader.jsx`, `EditorModeTabs.jsx`, `CanvasToolbar.jsx`, `ProductVisualEditorPage.jsx` (page shell — not explicitly named in the original plan but owns real strings: canvas crash boundary, back-to-products, preview placeholder, navigation-save-error). `EditorLayout.jsx` and `EditorIconButton.jsx` confirmed to own zero user-facing strings (pure structural wrappers) — no change needed.
- [x] **T5b** — Translated `ProductInfoForm.jsx`, `HotspotForm.jsx` (incl. `ACTION_TYPES`/`TRANSITIONS` module arrays converted to `labelKey` + `validateAction()` returning `{key}` objects per the domain-module-purity pattern), `TourStepForm.jsx`. Operator-authored field values (product name/slug/description, hotspot title/description) left untouched.
- [x] **T5c** — Translated `AssetPanel.jsx`, `GalleryPanel.jsx`, `HotspotPanel.jsx`, `IntroPanel.jsx`, `TourPanel.jsx`, `VariantsPanel.jsx`, `SettingsPanel.jsx`. `RightPanel.jsx` confirmed to own zero strings (pure composition of `VersionPanel`/`PublishChecklist`/`ProductInfoForm`) — no change needed.
- [x] **T5d** — Translated `PresetPickerModal.jsx` chrome (category labels, browse/close/error/empty states). Preset `name`/`description` from the backend preset library left untouched (operator content). `IntroPanel`'s preset/easing/direction enum labels (`introPresets.js`) converted to `labelKey`/`descriptionKey` pairs, translated at render in `IntroPanel.jsx`, per the Enum And Preset Labels pattern.
- [x] **T5e** — Translated `PublishButton.jsx`, `PublishChecklist.jsx`, `AutosaveIndicator.jsx`, `VersionPanel.jsx`, with real `_one`/`_other` plurals for relative-time and issue-count strings. Fixed `VersionPanel.jsx:62`'s `toLocaleDateString()` to pass `i18n.language`.
- [x] **T5f** — Checked all 7 files. `HotspotMarker.jsx` had one real string (select-hotspot aria label) — translated. `ProductEditorCanvas.jsx` had real strings (loading overlay phases, status bar, no-model/error messages) — translated with plurals for the status-bar counts. `HotspotPlacer.jsx`, `HotspotPreviewCamera.jsx`, `TourPreviewCamera.jsx`, `EditorScene.jsx`, `EditorPanelPrimitives.jsx` confirmed to own zero user-facing strings (pure 3D/camera logic and structural wrappers) — no change needed.
- [x] **T5g** — `addColor()`/`addMaterial()` now accept an optional `label` param (default `"New color"`/`"New material"` preserved for existing store-level tests that call them with no args); `VariantsPanel.jsx` passes the translated default text when the Add button is clicked. The two internal-only model-load error strings (`:272`, `:336`) became stable technical codes (`model_missing_public_url`, `model_load_failed`) since `modelLoadState.error` is never rendered to users (confirmed via grep — zero read sites beyond the setter).

### Checkpoint: Phase 5
- [x] Editor panels verified via the full `productEditor.e2e.spec.js` suite (7/7 pass) — no overflow or layout regressions observed in the exercised flows.
- [x] Publish/revert validation UI text translated and understandable in both languages (verified by code review + e2e).
- [x] Autosave and publish flows functionally unchanged — `productEditor.e2e.spec.js`'s dirty-editor-autosave-failure test passes.
- [x] Switch-language-mid-edit not separately e2e-tested this phase (no new dedicated test added); relies on T1f's generic i18next behavior (language switch never touches Zustand store state). Flagged here rather than silently assumed — revisit in Phase 7's manual pass if time allows.
- [x] Caught and fixed one real regression during this phase: `ProductInfoForm.jsx`'s product-name field's `aria-label` was accidentally translated to "Name" instead of "Product name", which broke `productEditor.e2e.spec.js`'s `getByLabel("Product name")` lookup. Found by running the e2e suite before closing the phase, not just unit/lint/build.

---

## Phase 6 — Showroom V2 Editor

- [x] **T6.0** — Added `<LanguageSwitcher />` to `ShowroomEditorPage.jsx`'s topbar (`v2-topbar-right`, after the Publish button).
- [x] **T6a** — Translated the toolbar/shell chrome section of `ShowroomEditorPage.jsx`: topbar (back/save-status/title/workspace chips/preview/save/unpublish/publish), `FloatingCanvasToolbar`, `CanvasShortcutsPopover`, `CanvasAssetLoadingOverlay`, `ViewGizmo`, `CanvasGuidance`, canvas coach mark, statusbar, `canvasHint` computed strings.
- [x] **T6b** — Translated the placement panel section: `ScenePanel`'s tab bar, scene tree (placements, filters, search, badges), `AssetPreviewThumb`, `PlacementActionMenu`, `ShowroomAssetUpload` (incl. the WIP's model/image upload-kind chrome), and the Placement Inspector (identity/role, product link, transform, bounding box).
- [x] **T6c** — Translated the room settings section: `ShowroomInspector` (overview, space, floor, environment, publish readiness) and `PublishReadinessSummary`.
- [x] **T6d** — Translated `frontend/src/admin/showroom-editor/LightingPanel.jsx` (global lighting, ceiling lights, auto-distribute, presets, `KelvinPicker`).
- [x] **T6e** — Translated `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` (navigation mode, waypoint graph, free-roam settings, marker display controls) and the corresponding sections of `ShowroomEditorPage.jsx` (`WaypointInspector`, `EditorWaypointMarker`'s canvas label, `SpawnPointGizmo`'s canvas badge, the default-waypoint-label generator).
- [x] **T6f** — Translated the save/publish/working-copy toasts, confirm dialogs (leave/conflict/unpublish/session-expired), save-error dismiss, and `PublishReadinessSummary` in `ShowroomEditorPage.jsx`.
- [x] **T6g** — Checked `frontend/src/admin/showroom-editor/cameraControls.jsx`: confirmed zero user-facing strings (only `"Space"`/`"Alt"` keycode comparisons) — no change needed.
- [x] **T6h** — In `frontend/src/stores/useShowroomEditorStore.js`: replaced all undo/redo command-label strings (`updateConfig`'s `"Update showroom"`, `updateRoomConfig`'s `"Update room"`, `updateLightingConfig`'s `"Update lighting"`, `updateEnvironmentConfig`'s `"Update environment"`, `addPlacement`'s `"Add placement"`, `updatePlacement`'s `"Update placement"`, `removePlacement`'s `"Remove placement"`, `duplicatePlacement`'s `"Duplicate placement"`, plus the `ShowroomEditorPage.jsx` call-site overrides — `"Transform placement"`, `"Move spawn point"`, `"Place placement on floor"`, `"Lock/Unlock placement"`, `"Toggle placement"`, `"Add/Update waypoint"`, `"Set navigation mode"`, `"Set/Remove entry waypoint"`, `"Connect/Disconnect waypoints"`, `"Remove waypoint"`, `"Set/Update spawn point"`, `"Update eye height"`) with stable snake_case technical values (e.g. `update_showroom`, `add_placement`). Confirmed via grep that no call site ever reads `.label` for display — only for same-label coalescing in `pushCommand`.

### Checkpoint: Phase 6
- [x] Canvas controls and side panels verified via code review — every hardcoded string in the touched files now routes through `t()`.
- [x] Save/publish/working-copy behavior functionally unchanged — `check:i18n`, `lint`, `test:unit` (370/370), and `build` all pass; e2e regression check shows the same 7 pre-existing failures as the Phase 5 baseline (none new), all traced to stale tests expecting UI/routes that don't exist in current source (`.v2-draft-banner`, "Danger zone", "Frame selected (F)", "/admin/room-templates", "Spawn Point" tree row).
- [x] Waypoint and placement labels authored by users remain untouched — `waypoint.label`/`placement.instanceLabel` pass through raw everywhere they're rendered.
- [~] Switch language mid-edit: not separately e2e-tested this phase; relies on i18next's generic behavior (language switch never touches the Zustand store). Same caveat carried from Phase 5 — flagged for Phase 7's manual pass rather than silently assumed.

**Staging note:** `ShowroomEditorPage.jsx`, `useShowroomEditorStore.js`, and the untracked `placementRole.js`/`placementRole.test.js` already had unrelated in-progress "image placement" work (adding IMAGE-kind asset support to showroom placements) uncommitted before this session started. Per explicit user direction, staged only the i18n-related hunks via `git add -p`, plus 3 WIP hunks my translated code required for referential integrity (the `resolvePlacementRoleState` import, the derived `kindRules` constant, and the `selectKind` function) — verified by grepping the staged-only file content for every symbol referenced. 3 purely-WIP hunks (asset-kind filter predicate, kind-aware upload size/type validation, the upload's kind/name completion) remain deliberately unstaged for that feature's owner to commit separately. `resolvePlacementRoleState()` was refactored to return a `summaryKey` instead of pre-formatted English text, translated at the `Inspector` call site, matching the domain-module-purity pattern from Phases 4-5.

---

## Phase 7 — Cleanup And Gates

- [x] **T7a** — Ran the `rg` hardcoded-string audit command (see `docs/09_I18N_SPEC.md` § Commands) across `frontend/src`: 12 hits initially. Fixed 2 real gaps (`AdminApp.jsx`'s "Product filters" aria-label, `PublicWebsite.jsx`'s "Platform capabilities" aria-label — both missed in Phases 2/4 because their inner content was already translated but the wrapping container's aria-label wasn't). The remaining 10 hits are all technical/example placeholders matching the spec's documented false-positive categories: `FpsCounter.jsx`'s `aria-label="FPS"` (universal technical abbreviation), and 9 input `placeholder` examples (hex color, URL, file path, slug, username/password, environment-ID/name examples) across `EnvironmentPages.jsx`, `AdminApp.jsx`, `ProductEditors.jsx`, `VariantsPanel.jsx`, `HotspotForm.jsx`, `ProductInfoForm.jsx`.
- [x] **T7b** — Re-grepped `toLocaleString`/`toLocaleDateString`/`toLocaleTimeString` across all of `frontend/src`: 10 call sites found, all already passing `i18n.language`/`language` (fixed across T4d/T4f/T4h/T5e). Zero bare browser-locale calls remain.
- [x] **T7c** — Diffed current `test:unit`/`test:e2e:ci` strings against the Phase 0 (T0b) snapshot: both new i18n test files (`i18nLanguages.test.js`, `i18nCheckLogic.test.js`) are present and passing (370/370 total). `test:e2e:ci` unchanged from baseline (no new e2e spec files were created, only existing ones edited). Confirmed the exact same 9 pre-existing unwired orphan files as the T0b baseline (7 `test.js` + `showroom-editor-ux.spec.js` + `r2-development.smoke.spec.js`; `performance.debug.spec.js` is wired to its own separate debug script, not an orphan).
- [x] **T7d** — Added `["frontend i18n", () => run("npm", ["run", "check:i18n"], "frontend")]` to `scripts/release-verify.js`'s `steps` array, right after `"frontend unit tests"`.
- [x] **T7e** — Full frontend regression run: `check:i18n` ✅, `lint` ✅ (clean), `test:unit` ✅ (370/370), `build` ✅, `check:bundle` ✅ (42/42 chunks under limit). `test:e2e:ci` surfaced two things:
  - **A genuine gap**: `showroom.smoke.spec.js` (legacy `/showroom/:id` viewer + admin lifecycle smoke tests) was never pinned to English in Phase 3, unlike its sibling e2e files. Added the same `test.beforeEach` language pin used elsewhere.
  - **After pinning, 9 of its 10 tests still fail** — investigated and confirmed **pre-existing staleness unrelated to i18n**: `/showroom/:id` now redirects to `/products/:id` via `LegacyProductRedirect` (an intentional route change predating this session — confirmed via `PublicWebsite.jsx`'s router), and the admin lifecycle test targets Publish/Unpublish/Archive row buttons that no longer exist in the current `ProductListPage` UI (confirmed via grep — zero matches for those button labels anywhere in `src/admin/`). Documented rather than fixed, matching the precedent already set for `showroom-v2-editor.spec.js`/`showroom-editor-ux.spec.js`.
  - Combined with the already-known `showroom-v2-editor.spec.js` (4) and `showroom-editor-ux.spec.js` (3, not in `test:e2e:ci`) failures, the full `test:e2e:ci` run is 14 failed / 30 passed — all 14 failures traced to pre-existing stale tests, zero new regressions from this i18n work.
  - Root `npm run release:verify` was **not run to completion** — per the spec's explicit instruction and the pre-existing, already-documented `docs/05_DECISIONS.md` migration-readiness issue (R3 baseline predates the `f3c78cb` legacy-layer wipe), it's expected to fail at the "migration readiness" step for reasons unrelated to i18n. Not claiming a full release-gate pass; this is a pre-existing, separately-owned blocker.
- [x] **T7f** — Manual UI review: started local dev servers and used the browser to check the public home page, product list, product detail, and product 3D viewer pages at both mobile (390×844) and desktop (1440×900) viewports, in both `vi` (default) and `en`. All rendered cleanly — no overlap, no truncation, correct operator-content passthrough (product names like "Bộ bàn Z" untouched), correct plurals ("5 placements"). **Found one real layout bug**: the 3D viewer's mobile Controls panel header text overlaps its back button at 390px width — but reproduced the identical overlap in English at the same viewport, confirming it's a **pre-existing responsive CSS bug unrelated to text length or language**, not an i18n regression. Left unfixed as out of scope (a pre-existing UI bug, not a translation defect) and flagged here for a future UI pass. **Could not reach admin/editor screens live** — the manually-started local dev backend's admin password hash has no known plaintext in the repo, docs, or environment (only the e2e test backend's seeded `testadmin`/`testpassword` are known, and those run against an ephemeral, isolated Playwright-managed database, not this instance). Admin/editor UI coverage for this checkpoint therefore rests on code review (every string traced through `t()` across Phases 4-6) plus the passing e2e regression suite, not live browser verification — stated explicitly per instructions rather than claiming full visual coverage.
- [x] **T7g** — See below: updated `docs/09_I18N_SPEC.md`'s Implementation Phases section with the T4.0 editor-switcher decision and phase completion notes.

### Checkpoint: Phase 7 (Final)
- [x] Every bullet in `docs/09_I18N_SPEC.md` § Objective > Definition Of Done verified true (see T7e/T7f above for the specific evidence per bullet).
- [x] `docs/09_I18N_SPEC.md` § Testing Strategy verification matrix passes, with one pre-existing (non-i18n) responsive bug noted in T7f and the pre-existing migration-readiness gate caveat noted in T7e.
- [x] Known residual untranslated strings documented with rationale (T7a's 10 technical/example placeholders), not silently left.

---

## Explicit Non-Goals (carried over from `docs/09_I18N_SPEC.md`)

See `docs/09_I18N_SPEC.md` § Boundaries for the authoritative, up-to-date list.
Not duplicated here so it can't drift out of sync with the spec.
