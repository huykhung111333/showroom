# Localization / i18n Spec

Last consolidated: 2026-07-07.

This spec is organized around the six core areas of the project's
spec-driven-development convention: objective, commands, project structure,
code style, testing strategy, and boundaries. An "Implementation Phases"
section sequences delivery across those areas; it does not replace any of
the six.

## 1. Objective

### Purpose

This document defines the first localization pass for Showroom.

The initial supported languages are Vietnamese (`vi`) and English (`en`).
Vietnamese is the default language. Localization applies to UI/system text in
the frontend only. Operator-authored content remains unchanged and is never
automatically translated.

### Product Decisions

| Topic | Decision |
| --- | --- |
| Supported languages | `vi`, `en` |
| Default language | `vi` |
| URL locale prefixes | No |
| SEO metadata localization | No |
| Translation ownership | Developers maintain translation files in the repo |
| Public UI | In scope |
| Admin UI | In scope |
| Operator-authored content | Out of scope; display exactly as stored |
| Backend schema/API changes | Out of scope for the first pass |
| Runtime content translation service | Out of scope |
| Browser language detection | No; clean profiles always start in `vi` |
| RTL language support | Not applicable for first pass because `vi` and `en` are LTR |

### Goals

- Localize all visible frontend UI/system text for public and admin surfaces.
- Keep language selection client-side, simple, and reversible.
- Keep the implementation small and compatible with the current React/Vite
  codebase.
- Avoid any product-content translation behavior that could alter operator
  intent.
- Make missing or drifting translations easy to detect in CI/local checks.
- Preserve dense Admin ergonomics and 3D viewer overlay readability in both
  languages.

### Definition Of Done (Acceptance Criteria)

The feature is complete when:

- `vi` and `en` translation files exist for all planned namespaces.
- App defaults to Vietnamese on a clean browser profile.
- Language switcher works on public and admin surfaces.
- Language choice persists in `localStorage`.
- No route changes occur when switching language.
- `document.documentElement.lang` matches the selected language.
- User-visible dates, times, byte counts, numbers, percentages, and
  currency-like values format according to the selected application language.
- Public, viewer, Admin, Product Editor, and Showroom V2 Editor UI chrome are
  localized.
- Operator-authored content is not translated or transformed.
- Interpolated operator-authored content renders as literal text in translated
  UI and is covered by special-character tests.
- Switching language does not clear Product Visual Editor or Showroom V2 Editor
  draft, undo/redo, focus, or unsaved form state.
- `check:i18n` has a documented and tested plural-suffix rule.
- `npm run check:i18n`, `npm run lint`, `npm run test:unit`, and
  `npm run build` pass in `frontend/`.
- E2E coverage verifies at least one public route and one admin route language
  switch.
- Manual UI review finds no blocking overlap/truncation in the viewport matrix.
- Any backend freeform English errors that remain visible are wrapped with
  localized frontend-owned context and documented as a known limitation of the
  first pass.

## 2. Commands

Package script (`frontend/package.json`):

```json
{
  "check:i18n": "node scripts/check-i18n.js"
}
```

Run after meaningful implementation chunks:

```powershell
cd frontend
npm run check:i18n
npm run lint
npm run test:unit
npm run build
```

Run before considering the full i18n feature complete:

```powershell
cd frontend
npm run test:e2e:ci
npm run check:bundle
```

Once release verification has been updated to include i18n and the broader
repo is ready:

```powershell
npm run release:verify
```

Note: current project docs mention release verification may have unrelated
migration-readiness issues. If that remains true, report it separately and do
not claim a full release gate pass.

Hardcoded string audit (review aid, not a blocking gate — see
[Testing Strategy](#5-testing-strategy)):

```powershell
cd frontend
rg -n "\>([A-Za-z][^<{]{2,})\<|aria-label=\"|placeholder=\"|title=\"" src -g "*.jsx" -g "*.js"
```

Add `frontend npm run check:i18n` to root release verification only after
Phase 1 through Phase 6 pass their exit criteria and the check has no
allowlisted temporary drift.

## 3. Project Structure

### Dependencies

Use:

- `i18next`
- `react-i18next`

Reason:

- Mature React integration.
- Small enough for the current needs.
- Supports namespaces, interpolation, fallback languages, and testable resource
  objects.
- Does not require routing changes.

Avoid introducing a larger localization framework unless future requirements
add routing, server rendering, or locale-aware content delivery.

### Source Structure

Add the following frontend structure:

```text
frontend/src/i18n/
  index.js
  languages.js
  keys.js                    optional; only if useful for shared constants
  locales/
    en/
      common.json
      public.json
      viewer.json
      admin.json
      editor.json
      showroomEditor.json
    vi/
      common.json
      public.json
      viewer.json
      admin.json
      editor.json
      showroomEditor.json
```

Add a verification script and its allowlist:

```text
frontend/scripts/check-i18n.js
frontend/scripts/check-i18n.allowlist.json
```

### Namespace Plan

Use namespaces to keep files maintainable:

| Namespace | Owns |
| --- | --- |
| `common` | Generic actions, language names, shared statuses, generic errors |
| `public` | Public website, catalog, product detail, showroom detail |
| `viewer` | Product viewer and Showroom V2 visitor viewer |
| `admin` | Admin shell, dashboards, catalog pages, auth, audit, assets, environments, showrooms |
| `editor` | Product Visual Editor |
| `showroomEditor` | Showroom V2 editor |

Start with these namespaces. Add a new namespace only when a file becomes too
large to maintain or a module has a clearly separate ownership boundary.

## 4. Code Style

### Language Configuration

`frontend/src/i18n/languages.js` should define one source of truth:

```js
export const DEFAULT_LANGUAGE = "vi";
export const FALLBACK_LANGUAGE = "en";

export const SUPPORTED_LANGUAGES = Object.freeze([
  { code: "vi", label: "Tieng Viet", nativeLabel: "Tiếng Việt" },
  { code: "en", label: "English", nativeLabel: "English" },
]);
```

Runtime behavior:

- Initial language is `localStorage` value when valid.
- If no valid saved language exists, use `vi`.
- Fallback language is `en`.
- A valid saved language is an exact case-sensitive match against
  `SUPPORTED_LANGUAGES[*].code`.
- Invalid saved values must be ignored. This includes empty strings, malformed
  serialized values, unknown codes such as `fr`, case variants such as `VI`,
  and regional variants such as `vi-VN` or `en-US`.
- Language changes are saved to `localStorage`.
- Do not inspect `navigator.language`; the first-pass product decision is that
  a clean browser profile starts in Vietnamese even on an English OS/browser.
- Do not infer language from route because localized routes are out of scope.

Recommended storage key:

```text
showroom.language
```

### Locale-Aware Formatting

Any user-visible date, time, number, byte count, percentage, or currency-like
value must be formatted with the selected application language, not the
browser/OS locale.

Rules:

- Use `Intl.DateTimeFormat(i18n.language, options)`,
  `Intl.NumberFormat(i18n.language, options)`, or pass `i18n.language` into
  `toLocaleString` / `toLocaleDateString`.
- Do not call `toLocaleString()` or `toLocaleDateString()` without an explicit
  locale for user-visible UI.
- Keep stored timestamps, API payloads, and technical values unchanged; only
  the rendered display format changes.
- Audit existing call sites in Admin and editor surfaces during cleanup,
  especially `AuditPage`, `AssetPages`, `ShowroomsPage`, and `VersionPanel`.

### i18n Initialization

`frontend/src/i18n/index.js` should:

- Import all locale JSON resources statically.
- Initialize i18next once before React renders.
- Use `initReactI18next`.
- Set `lng` from the validated saved language or `DEFAULT_LANGUAGE`.
- Set `fallbackLng` to `FALLBACK_LANGUAGE`.
- Set `defaultNS` to `common`.
- Keep interpolation escaping disabled because React escapes rendered strings.
- Update `document.documentElement.lang` to the active language at startup and
  after every successful language change.
- Export the initialized instance and helper functions for tests if needed.

Do not lazy-load translation JSON in the first pass. Static imports keep the
implementation simpler and easier to verify. Translation files are expected to
be small relative to 3D/editor chunks.

### React Integration

Initialize i18n from `frontend/src/main.jsx` before rendering `AppRoot`.

Preferred component usage:

```jsx
const { t } = useTranslation("public");

return <button>{t("catalog.search.clear")}</button>;
```

Do not build sentences by concatenating multiple translated fragments or by
placing dynamic values between separate `t()` calls. Translate the full
sentence and use named interpolation:

```jsx
// Good
t("products.deleteConfirm", { name: product.name })

// Bad
t("products.deletePrefix") + product.name + t("products.deleteSuffix")
```

Operator-authored values interpolated into translated strings must be rendered
as plain React text. Do not use `dangerouslySetInnerHTML` for translated
strings. This rule applies to every field listed in
[Never Translate](#never-translate), including product/showroom/asset/
environment names, template names, placement labels, product info fields,
hotspot copy, tour copy, and similar operator-authored values. Do not use
`<Trans>` or rich HTML interpolation around these values unless the
implementation proves they cannot be interpreted as markup and tests cover
special characters such as `{{`, `<`, and `>`.

For shared UI components, use either:

- Explicit translated labels passed from parent, or
- `useTranslation("common")` when the component owns generic UI labels.

Avoid calling `t()` in non-React utility modules unless the utility is purely
presentation-facing. Domain/config helpers should return stable technical
values and let components translate labels at render time.

### Language Switcher

Add one reusable component:

```text
frontend/src/i18n/LanguageSwitcher.jsx
```

Placement:

- Public shell/header in `frontend/src/public/PublicWebsite.jsx`.
- Admin top area in `frontend/src/admin/AdminApp.jsx`.
- Admin login screen. If login is part of the authenticated shell, document that
  no separate placement is needed.

Behavior:

- Shows `Tiếng Việt` and `English`.
- Current language is visibly selected.
- Uses a compact control suitable for dense Admin UI.
- Updates i18next language and `localStorage`.
- Updates `<html lang>` to the selected language.
- Does not reload the page.
- Does not mutate URL.
- Must not key/remount the application, route tree, or editor trees by
  language. Changing language must preserve draft state, undo/redo state,
  focused inputs, and in-progress form edits.

Accessibility:

- Has an accessible name such as translated `common.language.select`.
- Keyboard operable.
- Current value exposed via native select or ARIA-compatible segmented control.

### Key Conventions

Use stable semantic keys, not English text as keys.

Good:

```json
{
  "catalog": {
    "searchPlaceholder": "Search products"
  }
}
```

Bad:

```json
{
  "Search products": "Search products"
}
```

Rules:

- Use lower camelCase for key segments.
- Group by feature and UI location.
- Prefer stable business/UI concepts over current phrasing.
- Do not include dynamic IDs or enum raw values in key paths except for
  intentional enum maps.
- Keep interpolation named and explicit.

Interpolation example:

```json
{
  "summary": "{{count}} products"
}
```

Pluralization:

- Use i18next plural forms only where the UI truly needs singular/plural.
- Vietnamese often does not need separate plural text, but keys should still
  exist in both locales if English needs them.
- Default rule: if English requires i18next plural suffixes such as `_one` and
  `_other`, Vietnamese should usually define one base key without plural
  suffix, and `check-i18n.js` should treat that base Vietnamese key as
  equivalent to the English plural group.
- If a Vietnamese string truly needs separate forms, it may define matching
  plural suffix keys deliberately.
- The plural-equivalence rule must be encoded in `check-i18n.js`, documented in
  that script, and covered by tests; it must not be left to per-feature
  interpretation.

### Enum And Preset Labels

Keep technical enum values unchanged. Translate only their display labels.

Namespace rule:

- Put labels in `common` only when the same enum or preset is rendered by
  multiple ownership areas.
- Put labels in the owning feature namespace when the enum or preset is used by
  one surface only, for example `public`, `editor`, or `showroomEditor`.
- If a label moves from feature-specific to shared usage, move the translation
  key deliberately and update all call sites in the same change.

Examples:

```text
common.status.DRAFT
common.status.PUBLISHED
common.status.UNLISTED
common.assetKind.MODEL
common.assetKind.HDR
public.showroom.spaceType.INFINITE_STUDIO
editor.introPreset.dolly_in
showroomEditor.navigation.mode.free_roam
```

Implementation pattern:

```jsx
const label = t(`status.${status}`, { ns: "common", defaultValue: status });
```

For user-facing surfaces, missing enum labels should be treated as a bug and
caught by `check:i18n`. `defaultValue` is acceptable as a defensive runtime
fallback, not as the verification strategy.

### Terminology Glossary

Use these Vietnamese terms consistently unless product owners revise them:

| English | Vietnamese |
| --- | --- |
| Product | Sản phẩm |
| Showroom | Showroom |
| Space | Không gian |
| Viewer | Trình xem |
| Admin | Quản trị |
| Asset | Tài nguyên |
| Environment | Môi trường |
| Draft | Bản nháp |
| Published | Đã xuất bản |
| Unlisted | Không niêm yết |
| Archived | Đã lưu trữ |
| Publish | Xuất bản |
| Unpublish | Gỡ xuất bản |
| Archive | Lưu trữ |
| Restore | Khôi phục |
| Placement | Vị trí đặt |
| Room shell | Vỏ phòng |
| Hotspot | Điểm nhấn |
| Tour | Chuyến tham quan |
| Waypoint | Điểm dẫn |
| Upload | Tải lên |
| Preview | Xem trước |
| Thumbnail | Ảnh đại diện |
| Slug | Slug |

Guidelines:

- Keep `Showroom`, `Admin`, `Asset`, and `Slug` as technical/product terms
  where shorter labels help dense UI.
- Prefer concise Vietnamese labels in buttons and table headers.
- Use longer explanatory Vietnamese only in helper text, empty states, and
  confirmation dialogs.
- Keep Admin copy direct and task-focused. Avoid casual phrasing in destructive
  or lifecycle actions.
- Public copy may be slightly more helpful, but should still avoid marketing
  tone in functional controls.
- Prefer omitting personal pronouns in Vietnamese UI copy when the sentence is
  clear without them. If a pronoun is needed, use one style consistently within
  the same surface.
- Add enum and preset display labels such as infinite studio, dolly in, and
  free roam to the glossary before translating them across multiple surfaces.

### UI Risk Controls

Vietnamese and English strings have different lengths. The implementation must
verify layout safety in both languages.

High-risk areas:

- Admin editor toolbars and tab rows.
- Dense Admin catalog filters, table headers, row actions, modal footers.
- Product Visual Editor side panels.
- Showroom V2 editor side panels and floating canvas controls.
- Product viewer and Showroom V2 viewer overlays.
- Buttons with icons plus text.
- Confirmation dialogs for publish, unpublish, archive, delete, restore.
- Tooltip and `aria-label` text on icon-only controls.

Controls:

- Prefer short labels for constrained controls.
- Do not widen fixed toolbars unexpectedly.
- Allow wrapping only in containers designed for multi-line text.
- Use `min-width: 0`, sensible `max-width`, ellipsis, or compact labels where
  needed.
- Do not hide critical action words behind truncation in destructive dialogs.
- Test at desktop Admin widths and common public/mobile widths.

### Backend Message Presentation

No backend change is required for the first pass. Backend responses may
continue to contain English error messages. Frontend can translate known
frontend-owned states.

For backend validation responses:

- If the API returns stable error `code` values, frontend may map those codes
  to localized strings.
- If the API only returns freeform `message`, display the message as-is for the
  first pass.
- When displaying an untranslated backend freeform message inside localized UI,
  wrap it with localized frontend-owned context such as
  `System error: {{message}}` / `Lỗi hệ thống: {{message}}` so the user can
  distinguish API output from missing UI translation.

See [Boundaries](#6-boundaries) for what the first pass must not do to the
backend contract itself.

## 5. Testing Strategy

Verification must cover static translation integrity, runtime language
behavior, and layout risk.

### Static Checks

`npm run check:i18n` in `frontend/` must:

- Load all locale JSON files.
- Verify every namespace exists in both `vi` and `en`.
- Verify both locales have the same flattened key set per namespace.
- Handle plural suffixes according to the explicit rule chosen in
  [Key Conventions](#key-conventions). If exceptions are allowed, the
  exception format must be documented in `check-i18n.js` and covered by tests.
- Fail on missing keys.
- Fail on extra keys unless explicitly allowlisted in
  `frontend/scripts/check-i18n.allowlist.json`.
- Fail on empty string values.
- Fail on invalid JSON.
- Warn, but do not fail, on values equal to the key path during the first pass.
  Revisit this warning after Phase 7 and either promote it to a failure or
  document why it remains warning-only.

### Automated Tests

Add or update frontend tests for:

- Default language is `vi` when no saved language exists.
- Saved `en` preference is respected.
- Invalid saved language falls back to `vi`.
- Invalid saved language coverage includes `fr`, `VI`, `vi-VN`, empty string,
  malformed serialized values, and non-string values.
- Language switch writes `showroom.language`.
- Language switch updates `document.documentElement.lang`.
- Language switch does not remount editor state or clear draft/undo/focus in
  Product Visual Editor and Showroom V2 Editor.
- User-visible dates, times, byte counts, numbers, percentages, and
  currency-like values format according to `i18n.language`.
- Interpolated values from the [Never Translate](#never-translate) list
  containing `{{`, `<`, and `>` render as literal text in confirmation dialogs.
- Backend freeform messages render with localized frontend-owned context and do
  not break modal/form layout.
- Pluralized keys with `{{count}}` behave correctly for `0`, `1`, and many in
  both supported languages.
- Representative enum label mapping works for both languages.

### Playwright Coverage

- Public home/catalog route starts in Vietnamese by default.
- Switching to English changes UI chrome without changing URL.
- Reload preserves English.
- Product/showroom content text remains exactly as returned by fixture/API.
- Admin login/shell exposes switcher and translated navigation.
- One public route and one admin route verify that switching language does not
  change the URL and does not transform operator-authored content.
- Destructive/lifecycle confirmation buttons remain readable at `390x844`.

### Gate Sequencing

Run the commands in [Commands](#2-commands) in this order:

1. `check:i18n`, `lint`, `test:unit`, `build` after meaningful implementation
   chunks.
2. `test:e2e:ci`, `check:bundle` before considering the full i18n feature
   complete.
3. `release:verify` once release verification includes i18n and the broader
   repo is ready — see the migration-readiness caveat in
   [Commands](#2-commands).

### Manual UI Review

Manual review is required because many risks are layout/visual rather than
logic-only.

Review in both `vi` and `en`:

- Public home/catalog/detail at desktop and mobile widths.
- Product viewer overlay and controls.
- Showroom V2 viewer overlay and waypoint controls.
- Admin login and shell navigation.
- Admin assets, environments, audit, products, showrooms pages.
- Product Visual Editor main panels and publish checklist.
- Showroom V2 editor side panels, toolbar, placement controls, lighting, and
  waypoint panels.

Minimum viewport matrix:

| Surface | Viewports |
| --- | --- |
| Public pages | 390x844, 768x1024, 1440x900 |
| Visitor viewers | 390x844, 1440x900 |
| Admin pages | 1280x800, 1440x900 |
| Editors | 1440x900, 1920x1080 |

Manual review checklist:

- No text overlaps adjacent controls.
- No button label truncates critical action words.
- No table header or filter row breaks the page shell.
- No modal footer wraps into unusable layout.
- No viewer overlay blocks core 3D interaction.
- Tooltips and icon button accessible labels match selected language.
- Destructive/lifecycle confirmation text remains explicit.
- Product/showroom/operator-authored content remains unchanged.

Automated visual regression is not required for the first implementation chunk,
but Phase 7 should add lightweight Playwright screenshot or layout assertions
for the highest-risk stable surfaces if those tests are reliable in CI. If
deferred, document the reason and keep the manual viewport matrix as the
release gate.

### Hardcoded String Audit

See the `rg` command in [Commands](#2-commands). This is not a perfect gate
because JSX, comments, technical constants, and operator-authored placeholders
can create false positives. It is a review aid.

Expected result:

- Remaining hardcoded strings are technical constants, non-user-facing strings,
  test fixtures, or deliberately untranslated operator-content examples.
- Any meaningful UI string left hardcoded is either fixed or documented.

## 6. Boundaries

### Never Do

- Do not translate data entered by operators, including product/showroom names,
  descriptions, hotspot copy, tour copy, asset names, template names, placement
  labels, environment names, or uploaded file metadata.
- Do not add per-locale database columns or translation tables in the first
  pass.
- Do not add `/vi/...` or `/en/...` routes.
- Do not add localized Open Graph, Twitter, canonical, or `hreflang` metadata.
- Do not add machine translation, AI translation, or browser auto-translation
  integration.
- Do not redesign Admin layouts for mobile as part of i18n.
- Do not add locale request headers as a backend dependency.
- Do not add locale query parameters to public/admin API requests.
- Do not change Prisma schema for this pass.
- Do not change draft or published config shapes for content translation.
- Do not change backend error contracts solely for this i18n pass unless a
  specific frontend flow requires a stable code and tests are updated.

### Never Translate

Display these values exactly as returned from the API or stored in frontend
state:

- `Product.name`, `Product.description`, `Product.slug`.
- `Showroom.name`, `Showroom.description`, `Showroom.slug`.
- `Asset.name`, `Asset.description`, `Asset.key`, filenames, storage keys.
- `Environment.name`.
- `ShowroomTemplate.name`.
- `Hotspot.title`, `Hotspot.description`.
- `TourStep.title`, `TourStep.description`.
- `ProductColor.name`, `ProductMaterial.name`.
- `placement.instanceLabel`.
- Product info fields under `productInfo`, including CTA labels and specs.
- Any draft/published config field intended to be authored by an operator.

If a value can be edited by an operator or comes from persisted business data,
it must not pass through translation lookup.

Accessibility refinement: when the original language of operator-authored
content is known in a future data model, render that content with an
appropriate nested `lang` attribute. The first pass does not add
content-language fields, so this is best-effort only and must not change
stored content.

### Translate (allowed scope)

Translate frontend-owned UI/system text:

- Navigation, menus, tabs, buttons, tooltips, icon `aria-label`s.
- Loading, empty, and error states created by frontend code.
- Form labels, placeholders, helper text, confirmation dialogs.
- Table headers, filter labels, sort labels, pagination labels.
- Status labels, enum labels, preset labels, and validation messages rendered
  by frontend code.
- Viewer controls, overlay controls, screenshot/share/fullscreen labels,
  waypoint navigation labels, product modal shell labels.
- Admin editor panel titles, toolbar labels, action names, warnings, and
  non-content affordance text.

### Ask First / Known Limitations After First Pass

These are accepted gaps, not silently-fixed items. Confirm with product
owners before changing this behavior:

- Backend freeform error messages may remain English unless frontend maps a
  stable error code.
- Shared links do not encode language; recipients see their saved language or
  the default Vietnamese language.
- SEO/social metadata is not localized.
- Product/showroom content remains in the language entered by operators.
- Admin mobile layout remains outside current product support.

### Future Work (Ask First Before Starting)

Only consider these after the first pass is stable, and confirm scope with
product owners first:

- Localized routes and SEO metadata.
- Backend-supported localized error codes.
- Operator-managed content translations.
- Per-account or per-operator language preference after real account support.
- Translation import/export workflow for non-developer translators.

## Implementation Phases

### Phase 1 - Foundation

Files:

- `frontend/package.json`
- `frontend/src/main.jsx`
- `frontend/src/i18n/index.js`
- `frontend/src/i18n/languages.js`
- `frontend/src/i18n/LanguageSwitcher.jsx`
- `frontend/src/i18n/locales/en/*.json`
- `frontend/src/i18n/locales/vi/*.json`
- `frontend/scripts/check-i18n.js`
- `frontend/scripts/check-i18n.allowlist.json`

Work:

- Add dependencies.
- Initialize i18n.
- Add language switcher.
- Add base translation files.
- Add `check:i18n` script.
- Add tests for language validation/storage helper if helper logic is nontrivial.

Exit criteria:

- App boots in `vi` by default.
- Switching to `en` updates visible sample UI without reload.
- Reload preserves selected language.
- Invalid saved language falls back to `vi`.
- `document.documentElement.lang` is correct on initial render and after
  switching language.
- Invalid saved values are tested for unknown codes, case variants, regional
  variants, and malformed values.
- `npm run check:i18n` passes.

### Phase 2 - Public UI

Files likely affected:

- `frontend/src/public/PublicWebsite.jsx`
- `frontend/src/public/ProductDetailPage.jsx`
- `frontend/src/public/ShowroomDetailPage.jsx`
- `frontend/src/public/components/*`
- `frontend/src/public/catalogFilters.js` if it owns display labels

Work:

- Translate public navigation, catalog controls, empty states, breadcrumbs,
  cards, detail pages, CTA text, loading/error states.
- Keep product/showroom content untouched.

Exit criteria:

- Public routes render UI text in selected language.
- Product/showroom names and descriptions remain unchanged.
- Search behavior is unchanged and still searches stored content.

### Phase 3 - Visitor Viewers

Files likely affected:

- `frontend/src/viewer/ProductViewerExperience.jsx`
- `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`
- `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`
- `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx`
- Viewer-specific helper files that currently expose display labels

Work:

- Translate viewer controls, loading/error overlays, empty showroom state,
  share/screenshot/fullscreen/hide-ui labels, waypoint labels owned by UI.
- Do not translate hotspot/tour/product modal content from config/API.

Exit criteria:

- Overlay text does not obscure the 3D scene or overlap controls in `vi` or
  `en`.
- `aria-label`s and tooltips are localized.
- Screenshot/share/fullscreen behavior is unchanged.

### Phase 4 - Admin Shell And Catalogs

Files likely affected:

- `frontend/src/admin/AdminApp.jsx`
- `frontend/src/admin/AdminCommon.jsx`
- `frontend/src/admin/AssetPages.jsx`
- `frontend/src/admin/EnvironmentPages.jsx`
- `frontend/src/admin/AuditPage.jsx`
- `frontend/src/admin/OpsOverviewPage.jsx`
- `frontend/src/admin/ShowroomsPage.jsx`
- `frontend/src/admin/ProductEditors.jsx`
- `frontend/src/admin/ProductEditorPage.jsx`

Work:

- Translate Admin navigation, login, dashboard summaries, filters, tables,
  modals, action labels, confirmation copy, frontend-owned errors.
- Keep asset/product/showroom/environment/operator-authored names unchanged.

Exit criteria:

- Dense tables remain scannable.
- Destructive and lifecycle actions have clear localized confirmation text.
- Missing backend error-code localization does not block normal operation.
- Visible backend freeform messages, if any, are displayed with localized
  frontend-owned context.
- Date/time/number formatting follows the selected app language.

### Phase 5 - Product Visual Editor

Files likely affected:

- `frontend/src/admin/editor/*`
- `frontend/src/stores/useProductEditorStore.js` only if it owns UI messages

Work:

- Translate panel titles, form labels, placeholders, helper text, toolbar
  tooltips, publish checklist UI, preset labels, status indicators.
- Keep authored product fields, hotspot copy, tour copy, CTA labels, specs,
  color names, and material names unchanged.

Exit criteria:

- Editor panels do not overflow at target desktop widths.
- Publish/revert validation UI remains understandable.
- Autosave and publish flows are unchanged.
- Switching language while editing preserves draft data, undo/redo history,
  focused form fields, and unsaved changes.

### Phase 6 - Showroom V2 Editor

Files likely affected:

- `frontend/src/admin/ShowroomEditorPage.jsx`
- `frontend/src/admin/showroom-editor/*`
- `frontend/src/stores/useShowroomEditorStore.js` only if it owns UI messages

Work:

- Translate editor shell, toolbar, placement panel, room settings, lighting,
  navigation/waypoint panels, save/publish states, validation/warnings.
- Keep showroom content and placement labels unchanged.

Exit criteria:

- Canvas controls and side panels remain usable in both languages.
- Save/publish/working-copy behavior is unchanged.
- Waypoint and placement labels authored by users remain untouched.
- Switching language while editing preserves draft data, undo/redo history,
  focused form fields, and unsaved changes.

### Phase 7 - Cleanup And Gates

Work:

- Remove leftover hardcoded UI strings where practical.
- Add focused tests around language persistence and key parity.
- Audit `toLocaleString` / `toLocaleDateString` call sites and route
  user-visible formatting through the selected app language.
- Add e2e assertions for representative public/admin language switching.
- Add `check:i18n` to release verification once Phase 1 through Phase 6 pass
  their exit criteria and the check has no allowlisted temporary drift.
- Update docs if any implementation decision differs from this spec.

Exit criteria:

- Verification matrix in [Testing Strategy](#5-testing-strategy) passes.
- Known residual untranslated strings are documented with rationale.

## Implementation Notes

Recorded during the actual Phase 1-7 build, per Phase 7's "update docs if any
implementation decision differs from this spec" instruction. Full detail
lives in `tasks/plan.md`/`tasks/todo.md`; this section captures decisions
future spec readers need, not a rebuild of those working documents.

- **Editor `LanguageSwitcher` placement**: the Product Visual Editor
  (`EditorHeader.jsx`) and the Showroom V2 Editor (`ShowroomEditorPage.jsx`'s
  topbar) each got their own `<LanguageSwitcher />` instance, separate from
  the shared Admin topbar's instance. Both editors are full-screen views that
  bypass the Admin shell chrome, so without this an operator had no way to
  change language while inside either editor without leaving it first.
- **Domain module purity pattern**: several non-React modules that used to
  return pre-formatted English strings (`opsOverviewModel.js`'s issue
  classifiers, `HotspotForm.jsx`'s `validateAction()`, `introPresets.js`'s
  preset/easing/direction tables, `placementRole.js`'s
  `resolvePlacementRoleState()`, undo/redo command labels in both editor
  Zustand stores) were refactored to return technical keys instead
  (`problemKey`/`summaryKey`/`labelKey`/snake_case command values), with
  translation happening only at the React component that renders them. This
  keeps domain/store logic free of `t()` calls and testable without an
  i18next provider.
- **Undo/redo command labels are never displayed**: confirmed via grep before
  refactoring `useProductEditorStore.js`/`useShowroomEditorStore.js` that
  their command-label strings (e.g. `"Update showroom"`, `"Add placement"`)
  are only ever compared to each other for same-label undo-coalescing, never
  rendered in any UI. They became stable snake_case technical values
  (`update_showroom`, `add_placement`) rather than translated strings.
- **Known pre-existing, non-i18n issues surfaced during Phase 7's regression
  pass** (not fixed, as they predate and are unrelated to this feature):
  - `docs/05_DECISIONS.md`'s already-documented `release:verify`
    migration-readiness gate failure.
  - Several e2e specs (`showroom-v2-editor.spec.js`,
    `showroom-editor-ux.spec.js`, `showroom.smoke.spec.js`) assert against
    routes/UI that no longer exist in current source (a removed
    `/admin/room-templates` page, a removed "Spawn Point" tree row, a
    `/showroom/:id` route that now redirects via `LegacyProductRedirect`,
    and removed Publish/Unpublish/Archive product-list row buttons).
  - The 3D product viewer's mobile Controls panel header overlaps its back
    button at 390px width in both `vi` and `en` — a pre-existing responsive
    CSS bug, not a translation-length regression.
