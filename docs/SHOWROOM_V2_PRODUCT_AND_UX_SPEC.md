# Showroom V2 Product and UX Specification

**Status:** Proposed replacement specification  
**Date:** 2026-06-14  
**Scope:** Showroom V2 multi-product space, Admin Editor, and public Viewer  
**Supersedes for implementation detail:** `docs/SHOWROOM_V2_REQUIREMENTS.md`  
**Related documents:** `docs/SHOWROOM_V2_REQUIREMENTS.md`, `docs/SHOWROOM_V2_QA_REPORT.md`

---

## 1. Purpose

Showroom V2 is a visual authoring tool and public 3D experience for arranging
multiple products inside one explorable space.

The Admin Editor must feel like a focused, lightweight 3D scene editor. It is
not a conventional dashboard form with a canvas appended below it. An operator
must be able to understand the room, place products, manipulate them accurately,
preview the visitor experience, and publish without editing JSON or using API
tools.

The public Viewer must let a desktop visitor enter the configured room, walk
through it, identify interactive products, and open the existing V1 product
experience without losing their place in the V2 room.

This document defines the intended product behavior and UX contract in enough
detail to guide implementation, QA, and release decisions.

---

## 2. Current-State Problem

The current implementation is a technical prototype and is not an acceptable
baseline for the intended product.

Observed at `/admin/showrooms/:id/edit` on 2026-06-14:

- Editor-specific `.v2-*` layout styles are absent, so controls render like
  unstyled HTML inside the general Admin dashboard.
- The canvas is visually secondary instead of being the primary workspace.
- The initial camera is outside the procedural room and faces its exterior,
  making the room appear like a flat block.
- Product creation fails because the frontend sends `label` while the API
  requires `instanceLabel`.
- Product assets can return 404, leaving no usable product representation.
- TransformControls can remain attached to an object removed from the scene.
- No grid, spawn marker, scene hierarchy, room settings, onboarding, or clear
  interaction guidance exists.
- Major requirements such as overrides, working-copy editing, room dimensions,
  visitor preview, and thumbnail publishing are missing or incomplete.

The next implementation must treat the current V2 UI as replaceable prototype
code. Passing build or API tests is not sufficient evidence that the Editor is
usable.

---

## 3. Product Principles

### 3.1 Visual-first

The 3D viewport is the main product. Forms and panels support the viewport; they
must not displace it or make it difficult to see.

### 3.2 Safe authoring

Operators must be able to experiment without accidentally changing the live
showroom or silently losing placements.

### 3.3 Immediate feedback

Every action must visibly communicate one of:

- succeeded and persisted;
- changed locally and still needs saving;
- is processing;
- failed and can be retried.

### 3.4 Discoverable controls

Core operations must be available through visible controls. Keyboard shortcuts
improve speed but cannot be the only way to perform an operation.

### 3.5 Graceful degradation

A missing product asset must not make the editor unusable. It must render a
clearly labeled placeholder and expose the asset problem.

### 3.6 One coordinate contract

All systems use:

- meters for position and room dimensions;
- Y-up coordinates;
- radians in persisted API data;
- degrees in human-facing Editor inputs;
- positive scale values;
- room origin at floor center.

---

## 4. Users and Primary Jobs

### Operator

Primary jobs:

1. Create a room from a blank room or template.
2. Add and arrange multiple products.
3. Configure how each product behaves for visitors.
4. Define the visitor starting position.
5. Preview the exact visitor experience.
6. Save work without changing the live version.
7. Publish or update a showroom confidently.

The operator is not assumed to understand Three.js, JSON, model coordinates, or
database concepts.

### Visitor

Primary jobs:

1. Enter a showroom from a public listing or direct link.
2. Understand how to move.
3. Walk through the room without becoming disoriented.
4. Identify interactive products.
5. Open a product detail experience and return to the same room position.
6. Share the showroom.

---

## 5. Information Architecture

### Public routes

| Route | Purpose |
| --- | --- |
| `/showrooms` | Published showroom listing |
| `/showrooms/:id` | Public Viewer for `PUBLISHED` or direct-link `UNLISTED` |
| `/showrooms/:id?preview=<token>` | Exact preview of a valid working copy |
| `/showrooms/:id?embed=1` | Viewer without site chrome |
| `/showroom/:productId` | Existing standalone V1 product showroom |

### Admin routes

| Route | Purpose |
| --- | --- |
| `/admin/showrooms` | Manage all Showroom V2 records |
| `/admin/showrooms/new` | Create showroom and select room source |
| `/admin/showrooms/:id/edit` | Full-screen Showroom Editor |
| `/admin/room-templates` | Manage reusable room templates |

The Editor route must not render inside the normal wide Admin content layout.
It uses a dedicated full-screen application shell while retaining a clear route
back to the Admin showroom list.

---

## 6. Editor Workspace

### 6.1 Required layout

The desktop Editor occupies the full viewport:

```text
+--------------------------------------------------------------------------+
| Back | Showroom name | status/save state        Preview | Save | Publish |
+-------------+----------------------------------------------+-------------+
| Scene /     |                                              | Inspector   |
| Products    |               3D VIEWPORT                    |             |
|             |                                              | Transform   |
| hierarchy   |     floating transform toolbar               | Appearance  |
| and library |                                              | Behavior    |
|             |                                              | Room        |
+-------------+----------------------------------------------+-------------+
| Tool hints | selection summary | asset/errors | coordinates | zoom/status |
+--------------------------------------------------------------------------+
```

Minimum desktop viewport: `1280 x 720`.

- Top bar: 56-64 px.
- Left panel: resizable, default 280 px, acceptable range 240-380 px.
- Right Inspector: resizable, default 320 px, acceptable range 280-420 px.
- Bottom status bar: 28-36 px.
- Viewport consumes all remaining space.
- Panels may collapse to maximize the viewport.
- General Admin header and dashboard title do not appear inside the Editor.

### 6.2 Visual hierarchy

- Viewport background and panels must be visually distinct.
- Primary action: Save or Publish Draft, depending on lifecycle state.
- Destructive actions use a separate danger treatment.
- Active tool, selected object, dirty state, preview state, and asset failures
  must be visible without opening a menu.
- Controls use icons plus labels or tooltips. Single-letter unstyled buttons are
  not acceptable.

### 6.3 Initial editor state

When opening the Editor:

- Camera starts inside or above the room with the room center visible.
- A grid is visible on the floor.
- Room boundaries are readable.
- Empty rooms display an onboarding card:
  - "Add a product from the left panel."
  - "Right drag to orbit, middle drag to pan, wheel to zoom."
- Existing placements are framed automatically.
- If the showroom is published, a working copy is created or loaded before
  editing and a persistent banner states: `Editing draft - live version unchanged`.
- Asset failures are summarized but do not block editing other objects.

---

## 7. Editor Navigation and Camera

### 7.1 Edit camera

Default mode is orbit/free inspection:

- Right mouse drag: orbit.
- Middle mouse drag: pan.
- Wheel: zoom.
- `F`: frame selected object.
- `Home`: frame entire room and all placements.
- No WASD movement in normal Edit mode.
- Camera is not constrained by room collision.
- Near/far planes must support the configured room size without clipping.

The camera target starts at the room center or the center of all placements.
The initial camera must never be behind or outside an opaque wall while looking
at the wall exterior.

### 7.2 View helpers

Required:

- floor grid with configurable visual step;
- world-axis indicator;
- orientation gizmo or clear axis reference;
- selected-object outline or bounding box;
- room boundary visualization;
- optional wireframe/x-ray room mode when walls obstruct editing.

### 7.3 Preview camera

Preview mode switches to the exact public Viewer behavior:

- starts at configured spawn position and direction;
- uses WASD and mouse look;
- hides edit gizmos, grid, hierarchy, and Inspector;
- displays `Preview Mode` and `Back to Edit`;
- cannot modify or persist Editor data;
- restores the previous Editor camera when leaving preview.

---

## 8. Left Panel: Scene and Product Library

The left panel contains two tabs.

### 8.1 Scene tab

Displays a hierarchy/outliner:

```text
Room
Spawn Point
Products (4)
  Chair
  Chair (2)
  Display Table
  Decorative Plant [Background]
```

Required behavior:

- Clicking an item selects and frames it.
- Search filters placements by label or source product name.
- Visibility can be toggled locally for editing.
- Interactive/background status is visible.
- Missing asset status is visible.
- Duplicate, delete, and focus actions are available from a context menu.
- Ordering in the list does not imply rendering order.

### 8.2 Products tab

Product library requirements:

- Shows both `PUBLISHED` and `DRAFT` products, with clear status badges.
- Each item shows thumbnail or placeholder, name, status, and asset readiness.
- Search and status filters are available.
- Products without usable model assets are disabled with an explanation.
- Clicking `Add` places the product at:
  1. current placement cursor, if set;
  2. otherwise room center;
  3. otherwise spawn point projected to the floor.
- Adding a duplicate asks for confirmation.
- Duplicate instances receive a stable `instanceLabel`, such as `Chair (2)`.
- The placement is selected and framed after successful creation.
- The UI does not leave a temporary selected object after an API failure.

Future enhancement, not MVP blocker: drag product from library into viewport and
drop onto floor.

---

## 9. Selection and Transform Tools

### 9.1 Selection

- Click product mesh: select placement.
- Click empty viewport: clear selection.
- Clicking a background product in Editor still selects it.
- Selected object is clearly highlighted even when its model is missing.
- TransformControls only attach to an object currently mounted in the scene.

### 9.2 Transform toolbar

Visible floating toolbar:

- Select.
- Move (`T`).
- Rotate (`R`).
- Scale (`S`).
- Coordinate space: local/world.
- Snap toggle and snap value.
- Focus selected.
- Duplicate.
- Delete.

### 9.3 Transform behavior

- Gizmo dragging updates the local scene continuously.
- API persistence occurs only on explicit Save.
- Orbit controls disable during gizmo drag and always restore afterward.
- Position values use meters.
- Rotation inputs display degrees.
- Uniform scale can be locked.
- Scale must remain greater than zero.
- Reset buttons exist per transform group.
- `Escape` cancels the active drag and restores the pre-drag transform.

### 9.4 Snap

- Translation default: `0.25 m`.
- Rotation default: `15 degrees`.
- Scale default: `0.1`.
- Snap preference belongs to the Editor user, not showroom data.
- Grid visuals correspond to the active translation snap where practical.

### 9.5 Undo and redo

Required before Editor release:

- Undo: `Ctrl/Cmd + Z`.
- Redo: `Ctrl/Cmd + Shift + Z`.
- Covers add, delete, duplicate, transform, property changes, room config, and
  spawn-point changes.
- Undo/redo is local until Save.
- History resets after loading a different showroom or after successful Save.

---

## 10. Right Inspector

The Inspector changes according to selection.

### 10.1 No selection: Showroom settings

Sections:

#### General

- Name.
- Description.
- Status, read-only.
- Thumbnail preview and manual replacement.

#### Room

- Room source: blank or selected template.
- Width, depth, height in meters for blank rooms.
- Floor color and wall color.
- Intro animation toggle.
- Collision default.
- X-ray/wall visibility is an Editor preference, not published room data.

Changing dimensions changes room boundaries only. It does not automatically
move placements. Placements outside the room receive a warning.

#### Spawn point

- Position X/Y/Z.
- Direction or yaw/pitch.
- `Set from current camera`.
- `Select spawn marker`.
- `Reset to default`.
- Validation warning if outside the room.

#### Sharing and embed

- Preview link.
- Public link when available.
- Embed code.
- Embed-domain whitelist.

### 10.2 Product selected

Sections or tabs:

#### Transform

- Position X/Y/Z.
- Rotation X/Y/Z in degrees.
- Scale X/Y/Z and uniform-scale lock.
- Reset transform.

#### Identity

- Source product name and status.
- Instance label.
- Asset status.
- Open source product in Admin.

#### Behavior

- Interactive or background-only.
- Background products cannot be opened by visitors.

#### Product experience overrides

Each override has `Inherit` or `Override` state:

- default environment;
- default color;
- default material;
- hotspots visible;
- guided tour available;
- V1 modal intro animation.

Only options valid for the source product are offered. Invalid or removed
references show a warning and block publish.

#### Danger zone

- Remove placement.
- Removal requires confirmation.
- Undo remains available after removal until Save.

---

## 11. Space Types, Room, and Spawn Representation

### 11.0 Space type system

A showroom has exactly one `spaceType`. The type is stored in a dedicated field
and must not be inferred from the presence or absence of `roomTemplateId`.

| `spaceType` | Description | `roomTemplateId` rule |
|---|---|---|
| `INFINITE_STUDIO` | Visually open white studio, no walls | **Must be null** |
| `BOUNDED_ROOM` | Parametric room with floor and walls | **Must be null** |
| `TEMPLATE` | Architectural space from a GLB asset | **Required** |

Default for new showrooms: `INFINITE_STUDIO`.

**Migration backfill rule** (applied once, preserves existing data):

- Existing showroom with `roomTemplateId IS NOT NULL` → `TEMPLATE`
- Existing showroom with `roomTemplateId IS NULL` → `BOUNDED_ROOM`

**Validation rules enforced at API level:**

- `spaceType = INFINITE_STUDIO` or `BOUNDED_ROOM`: reject any request that
  sets `roomTemplateId`.
- `spaceType = TEMPLATE`: reject if no valid `roomTemplateId` is provided.
- Changing `spaceType` from `TEMPLATE` to another type must clear
  `roomTemplateId` atomically; the API does not do this silently — the client
  must send `roomTemplateId: null` explicitly.

**HDR Environment is not a space type.** `HDR` assets such as
`brown_photostudio_01_2k.hdr` provide lighting and optional 360° background.
They are independent of space type and must never appear in Room Template lists.

### 11.1 Infinite Studio

The Infinite Studio provides a visually open white space for free product
arrangement.

Implementation requirements:

- Floor is a large but technically finite plane (minimum radius 200 m).
- Camera must never see the floor edge during normal editing or viewing.
- Background color: white (`#ffffff`) or a very light neutral gradient.
- White fog blends the horizon (`fogDistance` default: 80 m).
- Studio-soft lighting: high-diffuse ambient plus soft fill lights. No harsh
  directional shadows that create a "room corner" look.
- Contact shadow or soft shadow to ground products visually.
- No walls. No ceiling. No visible boundaries.
- Logical bounds prevent precision issues and limit visitor drift:
  - `workspaceRadius` (default 100 m) — product placement boundary in Editor.
  - `visitorRadius` (default 50 m) — WASD movement boundary in Viewer.
- Floor grid is visible **in the Editor only**; hidden in the public Viewer.
- Editor initial camera: `[0, 3, 8]` — inside the space, eye level, clear floor.

`roomConfig` fields for `INFINITE_STUDIO`:

```json
{
  "workspaceRadius": 100,
  "visitorRadius": 50,
  "floorColor": "#f7f7f7",
  "backgroundColor": "#ffffff",
  "fogDistance": 80,
  "spawnPoint": { "position": [0, 1.7, 8], "direction": [0, 0, -1] }
}
```

Validation limits: `workspaceRadius` 10–500; `visitorRadius` 5–200;
`fogDistance` 10–500. Infinite or NaN values are rejected.

### 11.2 Bounded Room

The bounded room uses a floor center as origin, has readable interior lighting,
and uses parametric walls:

- shows dimensions accurately in meters;
- opens or hides obstructing walls during editing;
- has no ceiling by default;
- must not appear as a solid exterior box in the initial camera view.

Editor initial camera: `[0, 8, 9]` — elevated, inside front wall.

### 11.3 Room Template (TEMPLATE space type)

- Uses a READY MODEL asset.
- Displays a loading placeholder while loading.
- Displays a labeled error placeholder if loading fails.
- Provides configurable scale/origin metadata if the asset does not use the
  expected meter/Y-up convention.
- Template asset failure blocks publish but does not block opening the Editor.

### 11.4 Spawn marker

The spawn point is a dedicated scene object:

- visually distinct from products;
- shows position and facing direction;
- selectable from viewport or Scene hierarchy;
- movable with transform controls;
- constrained to valid room bounds when collision mode requires it;
- hidden in the public Viewer.

Default spawn:

- position: `[0, 1.7, depth / 2 - 2]`;
- direction: toward room center;
- used only when no explicit spawn point exists.

---

## 12. Save, Draft, and Publish Model

### 12.1 Core rule

Editing a published or unlisted showroom must never mutate its live data before
the operator explicitly publishes the working copy.

### 12.2 Lifecycle states

```text
DRAFT -> PUBLISHED <-> UNLISTED -> ARCHIVED
```

- `DRAFT`: Admin-only, editable directly.
- `PUBLISHED`: listed publicly.
- `UNLISTED`: accessible by direct link, excluded from listing.
- `ARCHIVED`: unavailable publicly.

### 12.3 Working copy

When opening a `PUBLISHED` or `UNLISTED` showroom:

- load existing working copy if present;
- otherwise create one automatically;
- all edits and Save operations update the working copy;
- live data remains unchanged;
- preview token returns the working-copy snapshot even when live status is
  `PUBLISHED`;
- `Publish Draft` atomically replaces live fields and placements;
- `Discard Draft` requires confirmation and reloads live data.

### 12.4 Dirty and save states

The top bar always shows one state:

- `Saved`;
- `Unsaved changes`;
- `Saving...`;
- `Save failed - Retry`;
- `Publishing...`;
- `Publish failed`.

Navigation away with unsaved changes requires confirmation.

### 12.5 Persistence strategy

The frontend must use one canonical property name: `instanceLabel`.

Saving should persist one complete, validated working snapshot or an equivalent
transactional batch. It must not partially save metadata while silently failing
placements.

Publishing a draft must be transactional:

1. validate complete snapshot and asset references;
2. replace placements;
3. update showroom fields and status;
4. update thumbnail when supplied;
5. delete working copy;
6. record audit event.

Any failure rolls back the complete publish.

### 12.6 Publish validation

Publishing is blocked when:

- room template asset is missing or not READY;
- any placement references a missing product;
- any placement model asset is missing or not READY;
- transform contains non-finite numbers or non-positive scale;
- overrides reference invalid product config;
- spawn point is invalid;
- room dimensions are invalid;
- draft snapshot is incomplete.

The UI presents a grouped, actionable validation list and focuses the relevant
object when possible.

---

## 13. Public Viewer

### 13.1 Entry

- Desktop-only for initial release.
- Mobile/coarse-pointer devices show a clear unsupported message and do not
  initialize the heavy 3D scene.
- Viewer loads room and products with a progress state.
- Asset failures are reported with retry where possible.
- Intro animation runs once only when enabled.
- Camera begins at the exact configured spawn position and direction.

### 13.2 Movement

- Click viewport to enter pointer lock.
- WASD moves.
- Mouse controls look direction.
- Escape exits pointer lock.
- HUD clearly explains controls before first pointer lock.
- Collision toggle persists as a visitor preference.
- Collision ON prevents leaving room boundaries and respects available
  collision geometry.

### 13.3 Product interaction

- Interactive products highlight on hover.
- Tooltip shows instance label, falling back to product name.
- Background products do not highlight or receive click behavior.
- Clicking an interactive product:
  - exits pointer lock;
  - opens V1 product modal;
  - applies configured overrides;
  - keeps V2 canvas mounted;
  - preserves V2 camera position.
- Closing modal restores pointer lock when browser permissions allow; otherwise
  displays a clear `Click to continue exploring` prompt.

### 13.4 Empty and degraded states

- A deliberately empty showroom displays an explanatory state instead of an
  unexplained blank room.
- Failed product assets render a visible placeholder without crashing the room.
- A failed room asset displays an error state and blocks entry.

### 13.5 Share and embed

- Share copies the canonical showroom URL without camera coordinates.
- Copy success and failure provide visible feedback.
- Embed mode hides public site chrome.
- Embed whitelist is enforced by backend policy and documented behavior.
- Dynamic title, description, and thumbnail metadata are available for sharing.

---

## 14. Error Handling and Recovery

### 14.1 Editor errors

Errors appear near their scope:

- product-add failure: toast plus product item status;
- asset failure: object placeholder plus Inspector warning;
- save failure: persistent top-bar state and retry;
- publish validation: modal or side panel with actionable list;
- API authentication failure: return to Admin-key flow without losing local
  edits where feasible.

Raw `Invalid request body` is not sufficient user feedback. Validation errors
must identify the invalid field.

### 14.2 Optimistic actions

Optimistic UI is allowed only when rollback is reliable.

For placement creation:

1. render a temporary placeholder;
2. create placement through API;
3. replace temporary ID with persisted record;
4. attach TransformControls only after persisted object is mounted;
5. remove temporary placement and show error if API fails.

### 14.3 Asset errors

Every missing or invalid asset must expose:

- affected product/template;
- requested asset key or safe identifier;
- readiness status;
- retry or source-product action.

The Editor must never silently replace a failed real model with an unlabeled
wireframe that could be mistaken for valid content.

---

## 15. Data and API Contract

### 15.1 Canonical placement shape

```json
{
  "id": "placement-id",
  "showroomId": "showroom-id",
  "productId": "product-id",
  "instanceLabel": "Chair (2)",
  "position": [0, 0, 0],
  "rotation": [0, 0, 0],
  "scale": [1, 1, 1],
  "isInteractive": true,
  "overrides": {
    "environmentId": null,
    "colorId": null,
    "materialId": null,
    "hotspotsVisible": true,
    "tourAvailable": true,
    "introAnimation": true
  }
}
```

The frontend must not introduce a separate `label` property.

### 15.2 Canonical room config

The set of valid fields in `roomConfig` depends on `spaceType`.

**`INFINITE_STUDIO`** config:

```json
{
  "workspaceRadius": 100,
  "visitorRadius": 50,
  "floorColor": "#f7f7f7",
  "backgroundColor": "#ffffff",
  "fogDistance": 80,
  "spawnPoint": { "position": [0, 1.7, 8], "direction": [0, 0, -1] }
}
```

Validation: `workspaceRadius` 10–500; `visitorRadius` 5–200; `fogDistance` 10–500.

**`BOUNDED_ROOM`** config:

```json
{
  "width": 20,
  "depth": 20,
  "height": 5,
  "floorColor": "#e0e0e0",
  "wallColor": "#ffffff",
  "spawnPoint": {
    "position": [0, 1.7, 8],
    "direction": [0, 0, -1]
  },
  "introAnimation": true,
  "collisionDefault": true,
  "embedDomainWhitelist": []
}
```

**`TEMPLATE`** config: same as `BOUNDED_ROOM` (dimensions are informational; actual
geometry comes from the GLB asset).

Backend validation and frontend capabilities must support the same fields.

### 15.3 API behavior requirements

- Public preview token is checked before returning live published data.
- `UNLISTED` remains accessible through direct URL but excluded from listing.
- Draft PATCH operations preserve unspecified snapshot fields.
- Admin showroom responses include complete working-copy data required by the
  Editor.
- API validation errors include field-level details.
- All lifecycle and publish operations create audit events.
- Asset deletion protection includes room templates and showroom thumbnails.

---

## 16. Accessibility and Input

- All visible controls are keyboard reachable.
- Icon-only controls have accessible names and tooltips.
- Focus indicators are visible.
- Color is not the only indicator of status.
- Confirmation dialogs identify the affected showroom or placement.
- Editor keyboard shortcuts do not fire while typing in inputs.
- Minimum interactive target size: 36 x 36 px.
- Text and controls meet WCAG AA contrast where practical.

Showroom V2 Viewer remains desktop-only for the first release, but Admin listing
and management pages remain usable on tablet. The Editor may show a minimum
viewport warning below `1280 x 720`.

---

## 17. Performance Requirements

### Editor

- Shell and controls become interactive within 2 seconds on local development
  after API response.
- Canvas remains responsive while assets load.
- Loading one failed product does not block other placements.
- Product models are cached and cloned without duplicating immutable geometry
  and textures unnecessarily.
- Target: 30 FPS minimum during editing on supported hardware.

### Viewer

- Target initial transferred assets for a typical showroom: below 25 MB.
- Individual product GLB target: below 10 MB.
- HDR target: below 8 MB.
- Target: 45 FPS median and 30 FPS minimum on supported desktop hardware.
- Large assets must produce visible progress and actionable failure states.

The application must not be considered release-ready while canonical R2 assets
return 404.

---

## 18. Supported Environment

Initial supported matrix:

- Latest stable Chrome and Edge on desktop.
- Windows and macOS.
- WebGL2-capable GPU.
- Minimum viewport: `1280 x 720`.

Explicitly unsupported for initial V2 Viewer:

- mobile phones;
- touch-only navigation;
- browsers without pointer lock or WebGL2.

The unsupported state must be intentional and clearly communicated.

---

## 19. Acceptance Scenarios

### Scenario A: Create and publish a blank showroom

1. Operator creates showroom with name and blank room.
2. Editor opens full-screen with readable room and grid.
3. Operator changes room dimensions.
4. Operator adds two products.
5. Products render or show clearly labeled asset errors.
6. Operator moves, rotates, and scales both products.
7. Operator sets spawn point from current camera.
8. Operator previews using FPS controls.
9. Operator saves.
10. Operator publishes.
11. Public listing shows the showroom.
12. Public Viewer opens at configured spawn point with correct placements.

### Scenario B: Edit live showroom safely

1. Operator opens a published showroom.
2. Editor states that a working copy is being edited.
3. Operator moves and deletes placements.
4. Save updates only the working copy.
5. Public live URL remains unchanged.
6. Preview token displays working-copy data.
7. Publish Draft atomically replaces live data.
8. Refresh shows the published result with no lost placements.

### Scenario C: Recover from failure

1. Operator adds a product whose asset is missing.
2. Editor displays a labeled placeholder and asset warning.
3. Save or publish validation identifies the exact failing placement.
4. Operator removes or repairs the product.
5. Save and publish can be retried without redoing unrelated work.

### Scenario D: Product modal round trip

1. Visitor enters a published V2 showroom.
2. Visitor walks to an interactive product.
3. Hover shows correct instance label.
4. Click opens V1 modal with configured overrides.
5. Closing modal returns to the same V2 camera position.
6. Visitor can resume exploration without a page reload.

---

## 20. Required Test Coverage

### Backend integration tests

Required before release:

- showroom create/read/update/delete;
- placement create/update/delete with canonical `instanceLabel`;
- duplicate instance labeling behavior;
- lifecycle transitions and invalid transitions;
- published/unlisted/archived public access;
- draft creation and partial snapshot update;
- preview token for published showroom;
- atomic draft publish preserving placements;
- publish rollback on invalid placement or asset;
- room template create/delete protections;
- asset deletion protection for all V2 references;
- field-level validation errors;
- audit events for lifecycle mutations.

### Frontend automated tests

- Editor shell layout and dedicated route.
- Add placement success and API failure rollback.
- Selection and Inspector synchronization.
- Property edits mark dirty state.
- Save success/failure states.
- Unsaved navigation guard.
- Working-copy banner and publish-draft flow.
- Empty-room onboarding.
- Asset-error placeholder.
- Public listing and Viewer route.
- Product modal open/close state preservation.
- Unsupported mobile state.

### Browser QA

Browser QA must use a real Chromium browser with Console and Network inspection.
Required checks:

- orbit/pan/zoom;
- gizmo move/rotate/scale;
- frame selected and frame all;
- grid and room readability;
- spawn marker editing;
- preview FPS movement and pointer lock;
- modal round trip;
- refresh after Save;
- preview link behavior;
- asset 404 handling;
- no new console errors during normal workflows.

Build, lint, and tests passing do not replace browser QA.

---

## 21. Definition of Done

Showroom V2 Editor is done only when all of the following are true:

- The Editor uses the dedicated full-screen workspace defined here.
- An operator can complete Scenario A without API tools or JSON editing.
- Published showroom editing uses a safe working copy.
- Preview displays the working copy exactly.
- Product add, transform, delete, undo, save, and publish work reliably.
- Room dimensions and spawn point are editable visually.
- Per-product behavior and overrides are configurable.
- Missing assets produce actionable UI rather than broken or ambiguous scenes.
- Canonical R2 product and room assets return successful responses.
- Backend V2 integration tests exist and pass.
- Frontend lint, build, Playwright, backend tests, and Worker tests pass.
- Browser QA verifies the primary scenarios with clean Console and expected
  Network responses.
- No Critical or High V2 QA defects remain open.

---

## 22. Implementation Strategy

The current prototype should be replaced incrementally behind the existing
routes and data models.

### Phase 1: Stabilize contracts and data safety

- Fix draft snapshot loss and preview-token ordering.
- Standardize `instanceLabel`.
- Add Showroom V2 backend integration tests.
- Make local/CI seed and release verification reliable.
- Restore canonical asset availability.

### Phase 2: Replace Editor shell + Space Type system

- Add dedicated full-screen route shell.
- Implement complete `.v2-*` design system and responsive layout.
- Correct initial camera and room interior rendering.
- Add grid, orientation helper, empty-room onboarding, and status bar.
- Implement `ShowroomSpaceType` enum in Prisma (`INFINITE_STUDIO | BOUNDED_ROOM | TEMPLATE`).
- Add database migration with backfill (has `roomTemplateId` → `TEMPLATE`; no
  `roomTemplateId` → `BOUNDED_ROOM`; new default: `INFINITE_STUDIO`).
- Enforce spaceType/roomTemplateId cross-field validation at the API level.
- Include `spaceType` in all admin serialization and snapshot data.
- Render `InfiniteStudio` for `INFINITE_STUDIO` showrooms: large white floor,
  white fog, contact shadows, studio lighting, no walls.
- Grid is shown in Editor mode only; hidden in public Viewer.

### Phase 3: Core authoring workflow

- Implement scene hierarchy and improved product library.
- Stabilize selection and TransformControls lifecycle.
- Add Inspector, duplicate confirmation, delete confirmation, and undo/redo.
- Persist complete snapshots safely.

### Phase 4: Room, spawn, and preview

- Add room settings and room-template management.
- Add visual spawn marker and set-from-camera.
- Implement exact public Viewer preview inside Editor.

### Phase 5: Overrides and publishing

- Add per-product overrides.
- Implement validation summary, working-copy controls, thumbnail capture, and
  transactional publish.

Implementation status as of 2026-06-14: Phase 5 is complete and release-closed.
Runtime overrides, spawn-based stable automatic capture, broader publish
validation, showroom lifecycle audit events, and the working-copy E2E contract
are implemented and verified. See `SHOWROOM_V2_IMPLEMENTATION_STATUS.md` for
the closeout record and remaining operational follow-ups.
See `SHOWROOM_V2_IMPLEMENTATION_STATUS.md` for the authoritative status.

### Phase 6: Public Viewer and release hardening

- Complete collision, pointer-lock restoration, modal round trip, sharing, and
  embed behavior.
- Add browser QA and performance verification.

Do not begin visual polish by layering styles over the existing dashboard
layout. The dedicated Editor shell and data-safety fixes are prerequisites.

---

## 23. Non-Goals for Initial Release

The following are explicitly deferred unless separately approved:

- collaborative multi-user editing;
- real-time autosave;
- arbitrary mesh editing;
- material editing on room templates;
- physics simulation;
- advanced product-to-product collision;
- mobile V2 Viewer controls;
- animation timeline;
- scripting or plugin system;
- importing complete scenes from DCC tools with editable hierarchy;
- version history beyond one live version and one working copy.

---

## 24. Approved Product Decisions

The product owner approved the following decisions on 2026-06-14. These are
binding implementation constraints unless a later decision explicitly
supersedes them.

| # | Decision | Approved direction |
| --- | --- | --- |
| 1 | Three.js Editor reuse strategy | Clone selected UX and interaction patterns; do not fork or embed the complete Three.js Editor application |
| 2 | Editor product scope | Build a showroom-specific authoring tool, not a general-purpose 3D editor |
| 3 | Initial release scope | Include hierarchy, product library, selection, transform tools, Inspector, duplicate/delete, undo/redo, snap, camera framing, space types, spawn point, preview, draft/publish, overrides, environment selection, and thumbnail workflow |
| 4 | Default space type | New showrooms default to `INFINITE_STUDIO` |
| 5 | Bounded room support | Continue supporting `BOUNDED_ROOM`, but prioritize `INFINITE_STUDIO` experience and polish |
| 6 | Existing showroom migration | Existing records with `roomTemplateId` migrate to `TEMPLATE`; existing records without it migrate to `BOUNDED_ROOM` to preserve current visual behavior |
| 7 | DRAFT source products | May be placed in the Editor, but block showroom publish until every source product is publishable/published and assets are READY |
| 8 | Multi-select and grouping | Deferred from initial release; MVP supports one selected placement at a time |
| 9 | Undo and redo | Required for initial Editor release |
| 10 | Save contract | Save a complete validated working snapshot; do not treat granular placement writes as the canonical save model |
| 11 | Public Viewer navigation | FPS is the default Viewer mode |
| 12 | Three.js Editor visual similarity | Follow its workspace layout and proven interactions while using Showroom-specific controls, typography, colors, icons, and branding |

### Three.js Editor reuse boundary

The implementation may adapt ideas or MIT-licensed source for:

- full-screen workspace layout;
- scene hierarchy behavior;
- viewport navigation;
- infinite grid and orientation helpers;
- transform-control lifecycle;
- command-based undo/redo;
- selection highlighting;
- camera framing;
- keyboard shortcuts.

The implementation must not adopt as initial-release scope:

- general geometry editing;
- full material editor;
- script editor;
- animation timeline;
- general-purpose scene JSON as the source of truth;
- Three.js logos or product branding.

Showroom draft snapshots remain the canonical source of truth. `THREE.Scene` is
a render representation, not the persisted business model.

---

## 25. Remaining Product Decisions

These require explicit owner decisions before final release:

| Decision | Proposed default |
| --- | --- |
| Is `UNLISTED` accessible by direct public URL? | Yes |
| Should duplicate placement confirmation be optional? | Always confirm initially |
| Should Editor support tablet? | Management pages yes; 3D Editor desktop only |
| Should custom room templates define collision meshes? | Optional metadata; room bounds fallback |
| Should public Viewer restore pointer lock automatically after modal? | Attempt restore, then show click-to-continue prompt |
