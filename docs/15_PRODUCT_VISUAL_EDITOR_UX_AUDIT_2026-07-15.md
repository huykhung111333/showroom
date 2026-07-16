# UX/UI Audit — Product Visual Editor

**Route:** `/admin/products/:id/editor`  
**Date:** 2026-07-15  
**Scope:** Product Visual Editor, not Showroom V2.

## Evidence and boundary

This is the consolidated audit from source, tests, the existing editor-shell fixture, the live local UI, and the UI/UX Pro Max review. No product content was saved, published, reverted, uploaded, or deleted.

Live verification:
- Logged in with the supplied account and opened the Product list.
- Confirmed multiple products marked as having a READY model.
- Opened the visual-editor action for two different READY-model products.
- Both `GET /api/admin/products/:id/editor` requests returned HTTP 500; the app rendered a sanitized **Internal server error** state with request IDs.

Consequently, canvas orbit, object selection, hotspot placement, undo/redo, resize, preview, and destructive-state behavior could not be honestly verified in the current runtime. Findings say **LIVE**, **CODE**, or **FIXTURE** to distinguish their evidence. Runtime repair is mandatory before closing this audit.

## 1. Executive verdict

The editor is a long configuration form around a 3D preview, not a professional visual-authoring environment. Its mental model is: “visit a setting page, edit fields, see the result in canvas.” A 3D editor instead needs persistent answers to: *what is selected; which tool is active; what scope will change; can this release?*

The immediate blocker is availability: the editor cannot load for tested READY-model products. After that, the largest UX problem is the absence of one coherent selection/tool/inspector model.

If only three changes are permitted:

1. Fix the editor-data 500, add regression coverage, and re-run all live workflows.
2. Replace mode-switched panels with a persistent inspector: **Selection / Product / Publish**.
3. Replace duplicated hotspot controls and two undo stacks with a single active-tool and global-history model.

## 2. Current UI model

- **Header:** Back, autosave, title, publish/model chips, Preview, Save, Publish, shortcut help.
- **Left rail:** icon-only Assets, View, Gallery, Variants, Hotspots, Intro. The chosen mode replaces the full left panel.
- **Center:** R3F canvas with floating toolbar.
- **Right panel:** Version, Publish checklist, Product info. It is entirely replaced by Hotspot Form when a hotspot is selected.
- **Preview:** an internal preview mode swaps the canvas and hides the right panel; header Preview separately opens a public-viewer tab.
- **State:** draft autosave; global draft history; separate hotspot history; hotspot placement/move/selection; variant preview; intro replay; camera state.

The design assumes users understand six icons, remember where features live, understand two histories, and can infer the difference between two previews. These are unsafe assumptions for a professional tool.

## 3. Top UX problems

### [CRITICAL] Editor unavailable for READY-model products

**Evidence:** LIVE. After successful sign-in, tested visual-editor routes for two READY-model products returned HTTP 500.

**Why it matters:** The core authoring task is impossible.

**User impact:** Operators cannot inspect or modify visual product content; the generic error only exposes a request ID.

**Root cause:** Runtime/API loading failure, not UI polish.

**Recommendation:** Treat as release-blocking. Diagnose via request IDs, add integration coverage for `/editor` with a representative READY asset, and add Retry plus safe recovery in the client error state.

**Magnitude:** SMALL–MEDIUM implementation; CRITICAL priority.

### [STRUCTURAL] Information architecture reflects components, not user tasks

**Evidence:** CODE. `EditorModeTabs.jsx` exposes Assets, View, Gallery, Variants, Hotspots, Intro; `ProductVisualEditorPage.jsx` replaces the entire left panel by mode.

**Why it matters:** View mixes HDR, floor, lights, camera, and public interaction behavior. Intro is a presentation behavior but has top-level weight equal to Assets. This is implementation taxonomy, not authoring taxonomy.

**User impact:** Repeated context switching and recall instead of recognition.

**Root cause:** Information architecture.

**Recommendation:** Organize by **Product, Appearance, Variants, Annotations, Media, Preview / Publish**. Put camera/view behavior under Experience or Presentation.

**Magnitude:** REDESIGN.

### [CRITICAL] Selecting a hotspot removes product and publish context

**Evidence:** CODE. `RightPanel.jsx` renders only `HotspotForm` when a hotspot is selected, displacing Version, PublishChecklist, and ProductInfo.

**Why it matters:** Selection should update an inspector; it should not hide product health and release context.

**User impact:** Users cannot see blockers or identity context while editing a hotspot.

**Root cause:** Panel architecture.

**Recommendation:** Persistent right inspector with **Selection / Product / Publish** tabs; compact release state remains pinned.

**Magnitude:** LARGE.

### [STRUCTURAL] Two histories and duplicated undo make recovery ambiguous

**Evidence:** CODE. `CanvasToolbar.jsx` includes global Undo/Redo and hotspot Undo/Redo; `HotspotPanel.jsx` repeats hotspot Undo/Redo.

**Why it matters:** A desktop editor needs one clear answer to “what will Undo undo?” Same-looking controls for separate histories undermine trust.

**User impact:** Undoing the wrong change or avoiding experimentation.

**Root cause:** Interaction model.

**Recommendation:** One command history for every draft mutation; show the next action, e.g. “Undo: Move hotspot.” Use explicit Apply/Cancel for temporary edit sessions instead of a second history.

**Magnitude:** LARGE.

### [DISCOVERABILITY] Icon-only navigation is an avoidable memory test

**Evidence:** FIXTURE + CODE. The rail is icons only; labels are screen-reader-only. `View` uses an eye icon. It behaves as a mode switch but uses navigation semantics and `aria-current`.

**Why it matters:** Box, eye, palette, pin, and clapperboard do not adequately communicate this product’s authoring vocabulary. Hover is not a primary desktop discovery strategy.

**User impact:** New users probe icons; returning users memorize locations.

**Root cause:** Discoverability, terminology, semantic consistency.

**Recommendation:** Display labels at normal desktop widths; use a real tab pattern if panels remain exclusive; rename View to Appearance or Scene & Camera.

**Magnitude:** MEDIUM.

### [WORKFLOW] Hotspot placement exists twice instead of being one canvas tool

**Evidence:** CODE. Surface/floor placement and cancel exist in both `HotspotPanel.jsx` and `CanvasToolbar.jsx`.

**Why it matters:** Placement is active tool state, not a panel setting. Two entry points obscure the canonical control and active-state location.

**User impact:** Users start placement in one place and search elsewhere for status/cancel.

**Root cause:** Toolbar architecture.

**Recommendation:** One Add Annotation tool in a canvas tool strip; show a contextual bar: **Surface | Floor · Click to place · Esc Cancel**. Keep the panel for inventory and configuration.

**Magnitude:** MEDIUM.

### [WORKFLOW] Publishing diagnoses failures but does not recover them

**Evidence:** CODE + FIXTURE. `PublishChecklist.jsx` outputs error/warning text while fixes live in Assets, Product Info, and Gallery.

**Why it matters:** A release gate must route users to resolution; otherwise it causes a memory-driven scavenger hunt.

**User impact:** A slug/model/cover issue forces the user to remember the relevant panel.

**Root cause:** Workflow design.

**Recommendation:** Every checklist item opens and focuses the correcting surface: Select model, Edit slug, Choose catalog cover.

**Magnitude:** MEDIUM.

### [STRUCTURAL] Media mixes catalog cover and gallery default

**Evidence:** CODE. `GalleryPanel.jsx` has a thumbnail asset selector and gallery-item “set default image” action.

**Why it matters:** Catalog cover and gallery lead image may share an asset but are separate roles. “Default” is overloaded.

**User impact:** Operators cannot predict which public surface changes.

**Root cause:** Information architecture and terminology.

**Recommendation:** Explicit Media roles: **Catalog cover** and **Gallery**. Offer “Use as catalog cover” as an intentional cross-role action.

**Magnitude:** MEDIUM.

### [CONSISTENCY] Destructive actions have incompatible recovery behavior

**Evidence:** CODE. Hotspot/gallery/variant removal is immediate; Version revert uses browser `confirm()`; only hotspots have local undo.

**Why it matters:** High-consequence actions require one recovery contract.

**User impact:** Accidental deletion is risky and revert is abrupt.

**Root cause:** Error prevention and recovery.

**Recommendation:** Delete object → accessible Undo toast. Revert draft → custom modal explaining scope and loss of unsaved work.

**Magnitude:** MEDIUM.

### [VISUAL HIERARCHY] Chrome competes with the viewport

**Evidence:** FIXTURE. At 1280px the fixed left/right panels, header, toolbar, FPS badge, and status bar materially reduce canvas space.

**Why it matters:** Framing, material evaluation, and annotation require the viewport to be dominant.

**User impact:** The user works around chrome instead of with the model.

**Root cause:** Layout hierarchy.

**Recommendation:** Resizable/collapsible panels, Focus Canvas, and no persistent FPS unless deliberately enabled.

**Magnitude:** LARGE.

### [DISCOVERABILITY] Preview has two different meanings

**Evidence:** CODE. Header Preview opens a public-viewer tab; internal `preview` mode swaps the canvas/hides the inspector and is entered through hotspot navigation.

**Why it matters:** Preview should answer one question: “what will a visitor experience?” The current answer depends on entry point and draft/public provenance is unclear.

**User impact:** Uncertainty over whether the user is reviewing draft, public state, or annotation navigation.

**Root cause:** Workflow/state ambiguity.

**Recommendation:** One draft Preview workspace with an explicit Draft badge; separate secondary action, **Open published public viewer**.

**Magnitude:** LARGE.

### [DISCOVERABILITY] Keyboard workflow is below desktop-editor expectations

**Evidence:** CODE. The page handles Save, H, V, P, Escape but not global Undo/Redo. Gallery/hotspot/variant reorder uses HTML drag with no visible keyboard alternative.

**Why it matters:** Keyboard is a core productivity channel and an accessibility requirement.

**User impact:** Slow repeated work; inaccessible reorder; shortcuts remain hidden knowledge.

**Root cause:** Interaction/accessibility design.

**Recommendation:** Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z, visible shortcuts, command palette, and keyboard Move up/down/reorder.

**Magnitude:** MEDIUM.

## 4. Panel-by-panel audit

| Panel | Current purpose | Decision |
|---|---|---|
| Assets | Model upload, library, assignment | Keep capability; current model should be compact. Put search/preview/upload/assign inside a Replace model drawer/modal. |
| View | Environment, floor, lighting, camera, public view mode | Split: **Appearance** and **Experience**. |
| Gallery | Thumbnail, image library, upload, gallery order/metadata | Merge into Media manager with explicit cover and gallery roles. |
| Variants | Color/material variants, targets, preview/default | Keep; move target selection toward canvas/model-tree context. |
| Hotspot list | Navigation, placement, list/reorder | Keep inventory/layers; remove placement duplication and local history. |
| Hotspot form | Content, marker, action, media, visibility, focus, transitions, anchor | Too broad. Keep Content/Action/Appearance visible; collapse Visibility/Camera/Anchor as Advanced. |
| Intro | Enable, presets, fine tuning | Move below Presentation/Experience; preset-first, advanced collapsed. |
| Product Info | Name, slug, CTA, specs | Move from secondary sidebar to Product workspace/inspector. |
| Version | Published timestamp and revert | Keep, but move into Publish history/drawer. |
| Publish Checklist | Errors/warnings | Keep, but make every item actionable. |
| Preview placeholder | Explains internal preview | Remove; use real preview-state controls and explicit Exit preview. |

## 5. Toolbar audit

Current toolbar mixes global history, viewport controls, hotspot tool state, intro playback, and variant preview reset.

Problems:
- global and local undo look alike;
- hotspot placement is duplicated;
- mode-specific actions appear/disappear without persistent explanation;
- intro/variant configuration commands are incorrectly treated as canvas tools.

Proposed architecture:
- **Header:** Back, title, save state, Preview, Publish.
- **Canvas tool strip:** Select; Add Annotation.
- **Viewport controls:** Reset camera; Grid; Focus Canvas.
- **Context bar:** only when a tool is active, with explicit instruction/options/cancel.
- **History:** one global history and standard shortcuts.
- **Inspector-local commands:** replay intro/reset variant preview live in their owning sections.

## 6. Workflow audit

| Goal | Current flow | Friction | Proposed flow |
|---|---|---|---|
| Setup product | Assets → Product Info → Gallery → Checklist | Five contexts; passive errors | Setup checklist: Model → Identity → Cover → Appearance → Publish |
| Edit appearance | Find View → HDR/floor/light/camera | Scene art direction mixed with visitor behavior | Appearance workspace; Experience subpanel |
| Add annotation | Hotspots → place from panel/toolbar → canvas → right panel replaced | Duplicate tool entry; context loss | Add Annotation tool → contextual bar → canvas → Selection inspector |
| Reposition/order | List Move + canvas; drag to reorder; local undo | Hidden mode, drag-only, separate history | Select/move tool; keyboard/explicit reorder; one history |
| Create variant | Variant panel → abstract target chips → canvas | Target detached from geometry | Select material/mesh in canvas/tree → create/configure variant |
| Curate media | Thumbnail asset selector + gallery default | Roles ambiguous | Media asset → assign Catalog cover and/or Gallery |
| Validate preview | Header public tab or internal preview mode | Two preview definitions | One Draft Preview workspace; explicit public-viewer action |
| Publish/recover | Read checklist → hunt → publish; mixed delete behavior | No guided correction | Actionable drawer; Undo toast; clear revert modal |

## 7. Function placement matrix

| Function | Current location | Frequency | Context | Problem | Recommended location |
|---|---|---:|---|---|---|
| Assign/replace model | Assets | Medium | Setup | Buried in icon rail | Setup checklist + Replace model drawer |
| Name/slug | Right sidebar | High | Identity | Detached from setup/validation | Product inspector |
| Publish blockers | Right sidebar | High near release | Global | Passive text | Pinned summary + Publish drawer |
| Undo/redo | Canvas + Hotspots | High | Global | Multiple histories | One global history |
| Add hotspot | Panel + toolbar | High | Canvas tool | Duplicate | Tool strip/context bar |
| Hotspot properties | Right after selection | High | Object | Replaces global context | Selection inspector |
| HDR/floor/lights | View | Medium | Appearance | Mixed with interaction | Appearance |
| Camera/public view | View | Medium | Experience | Wrong grouping | Experience |
| Intro | Top-level tab | Low/medium | Presentation | Too much navigation priority | Presentation section |
| Catalog cover | Gallery | Medium | Catalog output | Confused with gallery default | Media role assignment |
| Grid/reset camera | Canvas toolbar | High | Viewport | Correct category | Viewport-control group |
| Preview | Header + hidden mode | Medium | Validate output | Two mental models | One Preview workspace |
| Revert | Version panel | Low/high consequence | Release recovery | Isolated + browser confirm | Publish history |
| Shortcut help | Header dialog | Low | Productivity | Reactive discovery only | Command palette + adjacent hints |

## 8. Redesign proposal

```text
┌ Back · Product title · Saved                         Preview · Publish ┐
├ Tools ┬──────────────────────── 3D viewport ─────────────────┬ Inspector ┤
│ Select│  active-tool context bar                              │ Selection │
│ + Pin │                                                       │ Product   │
│       │                                                       │ Publish   │
│       ├──────── status: selected object · tool · history ────┤           │
└───────┴───────────────────────────────────────────────────────┴───────────┘
```

- Keep full-screen desktop workspace, but make panels resizable/collapsible.
- Make the canvas dominant; add Focus Canvas.
- Inspector tabs:
  - **Selection:** contextual selected-object fields.
  - **Product:** identity, Appearance, Variants, Annotations, Media, Presentation.
  - **Publish:** validation, release state, version/revert/history.
- Use explicit tools only for Select and Add Annotation. Selection drives inspector; it never removes global status.
- Default-visible controls are frequent/outcome-oriented. Visibility conditions, camera transitions, anchors, raw diagnostics, and intro fine tuning become Advanced.
- One Preview workspace represents current draft; published viewer is a deliberately secondary destination.

Blender, Unity, Unreal, Figma, and Spline differ visually but converge on persistent canvas, explicit active tool, and selection-aware inspector. They solve the same dependency this product has: every edit needs stable object identity and tool state. Copy that interaction philosophy, not their UI skin.

## 9. Priority plan

### DO NOW
1. Fix the editor-data 500 and add READY-model route regression coverage.
2. Make checklist issues actionable.
3. Add visible rail labels; rename View.
4. Remove duplicate hotspot placement and expose active tool text.
5. Consolidate history or explicitly label scope and remove duplicate hotspot undo.
6. Standardize delete → Undo and replace browser confirm for revert.
7. Add global Undo/Redo shortcuts and keyboard reorder alternatives.

### NEXT
1. Build Selection / Product / Publish inspector.
2. Split Appearance from Experience.
3. Redesign Media roles.
4. Move Intro under Presentation.
5. Add resizable/collapsible panels and Focus Canvas.
6. Unify preview.

### LATER
1. Command palette.
2. Canvas/model-tree material targeting.
3. Publish diff/history.
4. React/R3F profiling after functional workflow repair.
5. Test contrast, focus order, reduced motion, and narrow desktop widths in runtime.

## 10. Things not to change

- **The full-screen canvas-plus-panels foundation:** correct for a desktop editor; only panel responsibility and sizing are wrong.
- **Live visual feedback:** essential for appearance, variants, annotations, and intro authoring.
- **Autosave plus explicit Save:** a sensible pair if status/recovery stay clear.
- **Errors versus warnings in the publish checklist:** the capability is right; its recovery path is not.
- **Annotation inventory, ordering, and click counts:** good product depth; it needs stronger relation to selection, tools, and history.

## Appendix — UI/UX Pro Max cross-check

The UI/UX Pro Max skill was explicitly re-run for a dense professional 3D configurator and for desktop-editor toolbar/inspector/keyboard patterns. Its relevant acceptance criteria are:

- all icon controls have accessible names, visible focus, and predictable order;
- no essential action relies on hover or drag alone;
- errors expose an immediate recovery path;
- dark-mode contrast and active/disabled states are tested, not assumed;
- status is not communicated by color alone;
- transitions are brief, non-blocking, and motion-reduced when requested;
- keyboard supports all productive editor actions;
- React/R3F performance work follows profiling rather than guesswork.

These are redesign acceptance criteria, not cosmetic polish.

