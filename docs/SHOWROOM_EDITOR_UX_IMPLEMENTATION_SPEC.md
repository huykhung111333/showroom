# Showroom Editor UX Implementation Spec

**Screen:** `/admin/showrooms/:id/edit`  
**Status:** Proposed implementation spec, based on codebase review on 2026-06-15  
**Constraint:** This document does not assume every requested UX idea should ship unchanged.

## 1. Executive Summary

The current Showroom Editor is a functional Phase 3-5 authoring tool with a sound core:

- A dedicated full-screen editor route and three-column layout.
- A Zustand command model with dirty state, undo, redo, and complete-snapshot save.
- A working-copy flow for published/unlisted showrooms.
- Backend validation and transactional replacement of database-backed showroom snapshots.
- R2 direct-upload support for assets and thumbnail capture.
- Existing Playwright and backend integration coverage for core editor, spawn, room settings, draft, publish, and thumbnail contracts.

The editor is not yet ready for a broad local-product workflow without additional persistence and orchestration. The highest-risk gaps are:

1. Local files have no current state model, durable browser storage, upload orchestration, or protection against snapshot references to unsaved products.
2. Selection is represented by two independent fields and treats "nothing selected" as the room inspector, while the Scene tree's Room row is not selectable.
3. Destructive actions still use native `window.confirm`; the editor is outside the existing `ToastProvider`.
4. Placement baseline/reset and lock semantics do not exist.
5. The scene renders two grids for bounded rooms in editor mode, a likely contributor to grid flicker.
6. Orbit zoom has no explicit limits.
7. Thumbnail error text assumes `directUpload=false` means the provider is not R2, which is false for read-only R2.
8. The backend supports publishing a working copy, but the toolbar hides Publish unless the live showroom status is `DRAFT`.

### Recommended direction

**Fix now**

- Normalize selection into an explicit state machine.
- Replace native dialogs with the existing `ConfirmDialog` pattern, extended for editor use.
- Make errors dismissible and actionable.
- Fix thumbnail capability messaging.
- Expose Publish Changes for valid working copies.
- Remove the duplicate bounded-room grid and add camera zoom limits.
- Add remove-all, reset-to-session-baseline, interactive styling, lock, scroll/focus states, and undo/redo coverage.
- Change Infinite Studio fallback defaults to workspace `50m`, visitor `25m` without a database migration.

**Build next**

- Local/unsaved product ingestion backed by IndexedDB.
- Idempotent asset-to-product promotion workflow and save preflight.
- Snap-to-floor and transform-end floor clamping.

**Defer**

- Persisted manual placement ordering.
- Sort by GLB size/weight.
- Full physics/collision between products.
- Automatic background upload before the user chooses to save/add to library.
- Cross-device recovery of local products.

## 2. Current Architecture

### 2.1 Component hierarchy

```text
AdminApp
└── ShowroomEditorPage
    ├── ProductPanel
    │   ├── Scene tab: Room, Spawn Point, placements
    │   └── Products tab: server product catalog
    ├── EditorCanvas
    │   ├── EditorToolbar
    │   ├── Canvas
    │   │   └── EditorScene
    │   │       ├── ShowroomV2Scene
    │   │       │   ├── room/studio/template
    │   │       │   ├── SpawnMarker
    │   │       │   └── PlacedProduct[]
    │   │       ├── SceneControls / TransformControls
    │   │       └── EditorHelpers grid
    │   └── preview overlays
    ├── status bar
    └── PropertyPanel
        ├── Showroom Inspector
        ├── Spawn Inspector
        └── Placement Inspector
```

Evidence:

- The route renders the editor outside the normal admin shell: `frontend/src/admin/AdminApp.jsx:77-81`.
- `ShowroomEditorPage` composes the left panel, canvas, status bar, and inspector: `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx:414-529`.
- `PropertyPanel` branches on `selectedSpawn`, then placement, then nothing selected: `frontend/src/showroom-v2/editor/PropertyPanel.jsx:532-632`.

### 2.2 Zustand state and command model

Current authoring state:

- `showroom`
- `placements`
- `productCatalog`
- `selectedPlacementId`
- `selectedSpawn`
- `hiddenPlacementIds`
- toolbar/editor preferences
- `isDirty`, `hasDraft`, `undoStack`, `redoStack`

All showroom, room config, spawn, placement, and transform mutations use `runCommand`, which stores before/after authoring snapshots. Save clears undo/redo.

Limitations:

- `authoringState()` includes showroom, placements, and selected placement, but not `selectedSpawn`, local products, locks, or placement baselines.
- `clearSelection()` means "show showroom inspector"; there is no explicit Room selection.
- Each numeric input change can create a command, so sliders and high-frequency edits can create large histories.
- Full `structuredClone` of all placements per command will become expensive near the backend maximum of 500 placements.

Evidence: `frontend/src/stores/showroomV2EditorStore.js:7-31`, `:70-110`, `:118-200`.

### 2.3 API and database contracts

Primary editor APIs:

| Method/path | Current role |
|---|---|
| `GET /api/admin/showrooms/:id` | Load live showroom and optional draft snapshot |
| `PUT /api/admin/showrooms/:id/snapshot` | Save complete validated snapshot |
| `POST /api/admin/showrooms/:id/draft` | Create working copy for published/unlisted showroom |
| `DELETE /api/admin/showrooms/:id/draft` | Discard working copy |
| `POST /api/admin/showrooms/:id/draft/publish` | Publish working copy |
| `POST /api/admin/showrooms/:id/validate-publish` | Validate current live/draft content |
| `GET /api/admin/uploads/capabilities` | Provider, direct upload support, and limits |
| `POST /api/admin/uploads` | Create staged asset upload |
| `POST /api/admin/uploads/:assetId/complete` | Validate and promote staged object |
| `POST /api/products/with-config` | Create Product and nested config |

Database:

- `Showroom` stores live metadata and JSON `roomConfig`.
- `ShowroomProduct` stores persisted placements.
- `ShowroomDraft.snapshot` stores the complete working copy as JSON.
- `Product` references a MODEL `Asset`.
- `Asset` stores validation/upload state.

Snapshot placement fields are currently limited to:

`productId`, `instanceLabel`, `position`, `rotation`, `scale`, `isInteractive`, `overrides`.

There is no persisted lock, manual order, reset baseline, local product, or model dimensions field.

Evidence: `backend/prisma/schema.prisma`, `backend/src/validation/showroomSchemas.js:141-203`.

### 2.4 Snapshot, draft, and publish workflow

```mermaid
flowchart TD
    A[Open editor] --> B{Showroom status}
    B -->|DRAFT| C[Hydrate live showroom + placements]
    B -->|PUBLISHED or UNLISTED, no draft| D[POST create working copy]
    D --> E[Reload and hydrate draft snapshot]
    B -->|Existing draft| E
    C --> F[Edit in Zustand]
    E --> F
    F --> G[PUT complete snapshot]
    G -->|DRAFT| H[DB transaction: replace placements + showroom fields]
    G -->|Published/Unlisted| I[Update ShowroomDraft.snapshot]
    I --> J[Validate and publish draft]
    J --> K[DB transaction: replace live data + delete draft]
```

The existing workflow is appropriate and should remain authoritative. New local products must be promoted to server Products before `PUT snapshot`; snapshot save must never contain a temporary/local product ID.

Frontend lifecycle gap: `handlePublish()` correctly chooses `publishShowroomDraft()` when `hasDraft=true`, but `EditorToolbar` renders Publish only when `showroom.status === "DRAFT"`. Published/unlisted working copies therefore have no visible publish action even though the backend route exists.

### 2.5 Product placement model

Placements use a local editor ID while editing, but serialization omits that ID. On draft hydration, IDs are regenerated from array index and product ID. This means editor-only state keyed by placement ID cannot survive reload unless a stable placement identifier is added to the snapshot contract.

Recommendation:

- Do not add stable placement IDs solely for lock/sort in the first delivery.
- Keep lock, sort, and reset baseline editor-session-only.
- Revisit a stable `placementKey` only if persisted lock/manual order/collaboration becomes a confirmed product need.

### 2.6 Asset upload and thumbnail capture

Thumbnail capture:

1. Temporarily moves the editor camera to spawn.
2. Renders two frames.
3. Captures PNG.
4. Calls upload capabilities.
5. Creates an IMAGE Asset and presigned upload.
6. Completes/validates upload.
7. Saves a complete showroom snapshot with `thumbnailAssetId`.

The upload pipeline is intentionally saga-like. R2 and PostgreSQL are not in one transaction; a completed Asset may remain orphaned if subsequent snapshot save fails.

Current capability bug:

- `provider` may equal `r2` while `directUpload=false` when R2 is configured read-only.
- The editor error says upload "requires R2 storage (current: r2)", which is internally contradictory.

Evidence: `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx:309-377`, `backend/src/lib/uploadService.js:7-14`, `backend/src/lib/storageProviders/publicR2StorageProvider.js`.

### 2.7 Existing tests

Existing coverage includes:

- Backend integration: showroom CRUD, placements, complete snapshots, working copies, publish validation, room config validation.
- Frontend unit: room geometry/movement defaults and thumbnail spawn pose.
- Playwright: add/select/transform/undo/redo/duplicate/delete/save/reload; spawn editing; room settings; preview; draft discard; publish validation.

Important gaps:

- No focused unit tests for `showroomV2EditorStore`.
- No tests for selection Room state, remove-all, reset baseline, lock, local files, sort, grid flicker, zoom limits, dismissible errors, or thumbnail capability-message branches.
- Thumbnail capture orchestration has no direct integration test.

## 3. Findings

| ID | Issue | Classification | Severity | Evidence from code | Recommendation |
|---|---|---|---|---|---|
| A1 | Showroom name/status hierarchy is weak | UX improvement | Medium | Toolbar title is 13px/max 200px; status only reflects live lifecycle | Make name primary, show lifecycle + Working Copy + Unsaved separately, ellipsis with tooltip |
| B1 | Room is not selectable; "none" implicitly means showroom | UX debt | High | Room row has no handler; store has placement/spawn booleans only | Introduce explicit selection union; empty canvas selects Room |
| B2 | Spawn marker/input capability is partial | UX improvement / feature | Medium | Marker exists; position/yaw and walk speed exist; no look speed | Keep simple marker; add height input and camera look sensitivity only if viewer supports it |
| B3 | Remove-all missing | Feature | Medium | Only per-placement remove command exists | Add one undoable command and ConfirmDialog with count |
| B4 | Interactive state is text-only and low-salience | Accessibility/UX | Medium | Tree shows small "Interactive"/"Background" text | Add icon + badge + tooltip; never color-only |
| B5 | Duplicate uses native confirm | UX bug | Medium | `window.confirm` in add/duplicate handlers | Use shared editor ConfirmDialog; keep Ctrl+D quick duplicate optional |
| B6 | Reset only resets transform, always visible, no confirm | Feature/UX debt | Medium | Placement inspector resets fixed transform only | Reset all editable placement fields to session baseline; session-only skip-confirm |
| B7 | Scrolling exists but is not fully designed | UX improvement | Low | Lists/inspector use `overflow-y:auto`; no sticky headers/custom focus style | Keep native scroll behavior, style scrollbar progressively, sticky inspector/title/actions |
| B8 | Placement sorting missing | Feature | Low | Server order is `createdAt asc`; panel filters only | Add editor-only display sort: added/name/interactive/locked; defer manual persisted order |
| B9 | Action states are incomplete | Accessibility/technical debt | High | Shared button has hover/disabled, limited focus-visible/active/loading | Define shared state tokens and loading semantics |
| C1-C4 | No local product architecture | New feature | Critical | ProductPanel only accepts server catalog; snapshot requires existing product IDs | Add IndexedDB-backed "Imported files" and promotion saga before save |
| D1 | Bounded room has two overlapping editor grids | Likely bug | High | `BlankRoom` renders Grid and `EditorHelpers` renders Grid at same Y offset | In editor render only helper grid; viewer may render decorative grid |
| D2 | Orbit zoom unbounded | UX bug | Medium | OrbitControls has no `minDistance`/`maxDistance` | Compute limits from room/workspace and clamp focus result |
| D3 | Infinite defaults are 100/50, not 50/25 | Product change | Medium | `INFINITE_STUDIO_DEFAULTS` | Change fallback constants; no DB migration; explicit existing values remain |
| D4 | Products can pass below floor | Feature/UX bug | High | Transform writes arbitrary Y; no bounds/clamp | Add snap-to-floor and transform-end clamp using Box3; allow explicit override later only if needed |
| E1 | Lock placement missing | Feature | Medium | No field/state/action | Session-only lock first; allow select/inspect/delete, block transform/edit |
| E2-E3 | Inspector scroll works but density/sticky behavior is weak | UX improvement | Medium | Scroll wrapper exists; every section expanded | Sticky title, collapsible sections, compact two-column fields |
| F1 | Editor errors cannot be dismissed | UX bug | High | `saveError` persists until next operation; editor is outside ToastProvider | Add editor notification center with dismiss/retry/request ID |
| F2 | Thumbnail capability error is contradictory | Bug | High | Message checks `directUpload`, but interpolates only provider | Branch on provider + capability/reason; add regression test |
| W1 | Working copy cannot be published from editor toolbar | Bug | Critical | Publish handler supports draft publish, but button renders only for live status `DRAFT` | Show `Publish changes` when `hasDraft=true`; retain backend validation |
| P1 | Undo snapshots clone all placements for every edit | Performance debt | Medium | `runCommand` clones complete authoring state | Coalesce continuous edits; cap history; consider command deltas later |
| P2 | Placement maximum is 500 but list/scene are not virtualized | Performance debt | Medium | Snapshot schema max 500; all rows/models render | Add performance gate; virtualize list only when measured; defer scene LOD/instancing |

## 4. Proposed UX

### 4.1 Topbar

- Left: Back action, showroom name as the primary heading, tooltip with full name.
- Name behavior: single-line ellipsis; max width responds to viewport; edit remains in Room/Showroom Inspector, not inline in phase 1.
- Status chips:
  - Lifecycle: `Draft`, `Published`, `Unlisted`, or `Archived`.
  - `Working copy` when `hasDraft=true`.
  - `Unsaved` when `isDirty=true`; otherwise `Saved`.
- Do not label a published showroom with a working copy as merely `Draft`; distinguish live lifecycle from edit target.
- Primary action is `Publish` for a first-time DRAFT and `Publish changes` for a working copy.

### 4.2 Selection state machine

Use one discriminated state:

```js
selection: { type: "room" }
  | { type: "spawn" }
  | { type: "placement", id: string }
```

Do not retain a separate "none" state in normal editor mode. Empty-canvas click, Escape, deleted selected placement, initial load, and Room-row click all select Room.

```mermaid
stateDiagram-v2
    [*] --> Room
    Room --> Spawn: click spawn row/marker
    Room --> Placement: click placement row/model
    Spawn --> Room: click empty canvas / Escape / Room
    Spawn --> Placement: click placement
    Placement --> Room: click empty canvas / Escape / delete selected / Room
    Placement --> Spawn: click spawn
```

Room selection opens showroom/room settings. Spawn selection opens spawn inspector. Placement selection opens placement inspector.

### 4.3 Spawn Point

Recommendation: keep the current lightweight marker, refined into a camera/standing-position marker. Do not use a human model.

Reasons:

- A human model adds asset loading, scale ambiguity, visual obstruction, and unnecessary draw cost.
- A capsule communicates collision volume but not look direction.
- A camera icon alone communicates direction but not standing height.
- Current ring/pole/arrow is cheap and editor-specific; refine its visual hierarchy and hit target.

Settings:

| Field | Default | Min | Max | Unit | Persistence |
|---|---:|---:|---:|---|---|
| Eye height / spawn Y | 1.7 | 0.5 | 3.0 | m | `roomConfig.spawnPoint.position[1]` |
| Walk speed | 5 | 1 | 20 | m/s | existing `roomConfig.walkSpeed` |
| Look sensitivity | 1.0 | 0.25 | 3.0 | multiplier | new optional `roomConfig.lookSensitivity` |

Ship look sensitivity only when both preview and public viewer consume the same helper. Do not add a separate "rotation speed" that applies only to one surface.

### 4.4 Scene tree actions

- Products heading has a compact overflow/action button containing:
  - Remove all products.
  - Sort.
- Remove all opens `ConfirmDialog` with exact count and explains that Undo remains available until save.
- Interactive placements show a pointer/click icon plus `Interactive` badge and tooltip.
- Locked placements show a lock icon and disabled transform affordance.
- Reset icon appears only when placement differs from its baseline.
- Duplicate from button/menu uses confirmation. `Ctrl/Cmd+D` remains quick duplicate and should show a toast with Undo affordance; this preserves expert speed.

### 4.5 Reset semantics

"Default" means the placement baseline established when:

- A placement is newly added: its initial generated state.
- A placement is loaded/hydrated: its state at editor-session load or immediately after save.
- A duplicate is created: the duplicate's initial offset state.

Compare all editable placement fields:

- `instanceLabel`
- `position`
- `rotation`
- `scale`
- `isInteractive`
- `overrides`

Lock and visibility are editor-only and excluded.

The "Do not ask again this editing session" preference belongs in Zustand/in-memory state. Do not use `localStorage`; the preference is destructive-action context, not a durable user preference.

### 4.6 Products tab and local products

Use labels:

- **Product library**: products already on the server.
- **Imported files**: browser-local, unsaved GLB files.

Use IndexedDB, not memory-only, localStorage, or automatic temporary server upload:

- Memory-only loses large files on reload/crash.
- `localStorage` is too small and blocks the main thread.
- Temporary server upload creates privacy, cleanup, and ownership complexity before user intent.
- IndexedDB supports Blob persistence and reload recovery on the same browser/profile.

Local product state:

```mermaid
stateDiagram-v2
    [*] --> Validating
    Validating --> ReadyLocal: valid GLB
    Validating --> Failed: invalid type/size/GLB
    ReadyLocal --> Uploading: Save to library / showroom save preflight
    Uploading --> AssetReady: upload complete + asset READY
    Uploading --> Failed: upload error
    AssetReady --> CreatingProduct
    CreatingProduct --> Saved: Product created
    CreatingProduct --> Failed: create error
    Failed --> Uploading: retry with known asset state
    Saved --> [*]
```

Each local product record should include:

```js
{
  localId,
  fileName,
  displayName,
  blob,
  sizeBytes,
  fingerprint, // SHA-256 preferred
  objectUrl,
  status,
  error,
  assetId,
  assetKey,
  productId,
  createdAt
}
```

Object URL lifecycle:

- Create only while the record is active in memory.
- Revoke on record deletion, replacement, editor teardown, or after switching all placements to resolved server URLs.
- On reload, recreate Object URLs from IndexedDB Blobs.

Validation:

- Accept `.glb` only.
- Enforce server-advertised `maxBytesByKind.MODEL`.
- Check GLB magic/version/declared length client-side before scene load.
- Server Asset validation remains authoritative.

### 4.7 Save showroom with local products

```mermaid
flowchart TD
    A[User clicks Save] --> B[Find local products referenced by placements]
    B -->|None| G[PUT showroom snapshot]
    B --> C[Promote each referenced local product with bounded concurrency]
    C --> D{All promoted?}
    D -->|No| E[Block snapshot save; mark failures; show summary + Retry]
    D -->|Yes| F[Atomically replace local product refs in editor placements]
    F --> G
    G --> H{Snapshot saved?}
    H -->|Yes| I[Mark saved; keep promoted products in library]
    H -->|No| J[Keep promoted products and dirty showroom; Retry snapshot only]
```

Partial success policy:

- Successful Asset/Product promotions remain successful and must not be rolled back.
- Failed local products remain in IndexedDB with retry metadata.
- Snapshot save is blocked until every referenced local product has a server `productId`.
- If all products promote but showroom save fails, do not recreate products on retry; retry only snapshot save.
- Unreferenced local products do not block showroom save.

### 4.8 Workspace and transform behavior

- Render one grid layer per surface/mode.
- Orbit zoom:
  - bounded/template: min `0.25m`, max `max(width, depth, height) * 4`.
  - infinite studio: min `0.25m`, max `workspaceRadius * 2`.
  - frame selected/all clamps computed distance to the same limits.
- Floor behavior:
  - Add explicit **Snap to floor**.
  - On transform end, clamp only when the world-space bounding-box minimum Y is below zero.
  - Preserve valid above-floor placement.
  - Show warning and skip automatic clamp if bounding box is empty/non-finite.
  - Do not add a general "allow below floor" override in the first delivery.

### 4.9 Inspector

- Title is sticky.
- Sections use existing collapsible-section interaction patterns.
- Placement defaults: Transform and Behavior open; Overrides and Danger zone collapsed.
- Show short fields in two columns where touch targets remain at least 32px and labels stay explicit.
- Locked placement remains selectable and deletable, but transform and editable fields are disabled until unlocked.

### 4.10 Notifications and errors

Mount `ToastProvider` around the full-screen editor or provide an equivalent editor notification provider.

Use:

- Toast for success and recoverable short-lived feedback.
- Persistent inline/banner error for failed save/publish/upload.
- Every persistent error has Dismiss.
- Retry appears when the operation is safely retryable.
- Request ID remains visible.
- Do not auto-dismiss critical save/publish errors.

Thumbnail error branches:

- `provider=r2`, `directUpload=false`: "R2 is configured read-only. Enable R2 write credentials or choose an existing READY image."
- non-R2 provider, `directUpload=false`: "Direct browser upload is unavailable for the current storage provider. Choose an existing READY image."
- upload request failure: show backend message and request ID.

## 5. Data Model Changes

### 5.1 Recommended first-delivery changes

Add to `roomConfig`:

```js
lookSensitivity?: number // 0.25-3.0, default 1.0
```

Only add this field if preview and public viewer implement it together.

No Prisma column is required because `roomConfig` is JSON, but all Zod variants, shared helpers, preview, viewer, tests, and docs must change together.

### 5.2 Browser-only editor data

Store in Zustand/session memory:

- `selection`
- `lockedPlacementIds`
- `placementBaselines`
- `placementSort`
- `skipResetConfirmation`
- notification state

Store in IndexedDB:

- Imported GLB Blob and metadata.
- Promotion progress (`assetId`, `assetKey`, `productId`, retry state).

Do not include local-product records or object URLs in undo snapshots.

### 5.3 Defaults and backward compatibility

Change Infinite Studio fallback defaults:

- `workspaceRadius`: `100` to `50`
- `visitorRadius`: `50` to `25`

No data migration is recommended:

- Existing showrooms with explicit values remain unchanged.
- Existing showrooms without values receive the new fallback.
- This is a product-visible behavior change and must be release-noted.

### 5.4 Deferred persisted fields

Do not add these in phase 1:

- `ShowroomProduct.locked`
- `ShowroomProduct.sortOrder`
- `ShowroomProduct.resetBaseline`
- stable placement key

Persist lock or manual order only after Product confirms viewer/editor cross-session semantics.

## 6. API Changes

### 6.1 Reuse existing upload APIs

#### `GET /api/admin/uploads/capabilities`

Recommended response extension:

```json
{
  "provider": "r2",
  "directUpload": false,
  "directUploadReason": "R2_READ_ONLY",
  "maxBytesByKind": { "MODEL": 104857600 }
}
```

Errors: none expected beyond auth/server failure.  
Idempotency: read-only.

#### `POST /api/admin/uploads`

Reuse current request. For retries, pass existing `assetId`; the current service already permits retry only for matching INVALID/MISSING uploads.

Error cases:

- invalid storage key/type/size
- key conflict
- provider does not support direct upload
- retry asset mismatch/not retryable

Idempotency:

- Client persists returned `assetId`.
- Retry uses that `assetId`; never blindly creates a new Asset after an ambiguous failure.

#### `POST /api/admin/uploads/:assetId/complete`

Current endpoint is already idempotent for `COMPLETED`.

### 6.2 Product promotion API

Preferred minimal implementation: reuse `POST /api/products/with-config` with:

```json
{
  "id": "generated-slug-or-client-provided-id",
  "name": "Imported product",
  "description": null,
  "modelUrl": "public/products/<product-id>/model/original.glb",
  "defaultColorId": null,
  "defaultMaterialId": null,
  "colors": [],
  "materials": [],
  "hotspots": [],
  "tourSteps": []
}
```

Minimum required fields: `id`, `name`, `modelUrl`, and empty config arrays.

Recommended backend enhancement:

- Accept `Idempotency-Key` for product creation, persisted in a small idempotency record or resolved by deterministic product ID.
- Return existing matching Product for the same key/payload.
- Return `409` for same key with different payload.

Do not automatically publish imported products. Create them as `DRAFT`; showroom can save a draft/working copy referencing them, but publish validation continues to block until Products are published. This matches current lifecycle rules.

### 6.3 Snapshot API

#### `PUT /api/admin/showrooms/:id/snapshot`

No request change required for phase 1.

Client precondition:

- Every serialized placement has a server `productId`.
- No `local-*` or browser-only identifier may be sent.

Backend hardening:

- Keep the existing missing-product reference check.
- Optionally reject a reserved local-ID prefix with a clearer error, though missing-product validation already protects persistence.

Idempotency:

- Complete snapshot replacement is naturally repeatable for equivalent payloads.
- Consider optimistic concurrency/versioning later; it is outside this delivery.

### 6.4 Optional future orchestration endpoint

Do not build a combined "upload GLB + create Product + save showroom" endpoint now. It would be long-running, storage-coupled, and duplicate existing APIs. Add it only if client-side saga reliability proves insufficient.

## 7. Frontend Changes

### 7.1 Existing components to modify

| Component/module | Changes |
|---|---|
| `ShowroomEditorPage` | Confirm state, notification provider, local promotion/save preflight, capability-specific errors |
| `showroomV2EditorStore` | Explicit selection, remove-all, lock, baselines/reset, local product state references, coalesced commands/history cap |
| `ProductPanel` | Selectable Room, product actions, interactive/lock/reset styling, sort UI, split library/imported files, drop zone |
| `PropertyPanel` | Lock, reset affordance, compact/collapsible sections, spawn height/look sensitivity, floor actions |
| `EditorCanvas` | Respect lock, camera limits, clamp/snap-to-floor, room selection on miss |
| `ShowroomV2Scene` | One grid per mode; marker refinement; local object URLs |
| `AdminCommon` | Extend ConfirmDialog payload/focus handling; reusable dismissible error notification |
| `roomGeometry` | New 50/25 fallback defaults; camera-limit helpers; optional look sensitivity helper |

### 7.2 New frontend modules

- `editor/localProductRepository.js`: IndexedDB CRUD and recovery.
- `editor/localProductValidation.js`: extension/size/GLB header validation and fingerprint.
- `editor/promoteLocalProduct.js`: resumable upload/create saga.
- `editor/placementBaseline.js`: normalized comparable placement fields.
- `editor/editorNotifications.jsx`: persistent dismiss/retry notifications if AdminCommon is not extended.

### 7.3 Resource cleanup

- Revoke every Object URL on delete/replacement/unmount.
- Abort in-flight validation/upload on explicit cancel.
- Preserve IndexedDB Blob on transient failure.
- Do not remove successful promotion metadata until all in-memory placements are remapped.

### 7.4 Performance

- Limit upload/promotion concurrency to 2.
- Coalesce slider/transform edits into one undo command per gesture.
- Cap undo history at 50 commands initially.
- Memoize sorted/filtered placement rows.
- Set a performance acceptance gate at 200 placements; backend max remains 500.
- Do not virtualize until profiling confirms the left list is the bottleneck; virtualization can complicate keyboard focus.

### 7.5 Accessibility

- Replace `role="button"` Room/Spawn rows with actual buttons or implement full Space/Enter semantics and focus-visible styles.
- Confirm dialog must trap focus, have an accessible name/description, close on Escape, and restore focus.
- Interactive and lock states use icon + text, not color alone.
- Tooltips must not be the only source of information.
- Loading buttons expose disabled state and visible loading text.
- Sticky content must not cover focused fields.

## 8. Acceptance Criteria

### Selection and Room

- Given the editor opens, when no placement/spawn is selected, then Room is highlighted and Showroom Inspector is visible.
- Given a placement or spawn is selected, when the user clicks empty canvas, Room row, or presses Escape, then selection becomes Room.
- Given the selected placement is deleted, then selection becomes Room.

### Destructive actions and undo

- Given N placements exist, when Remove all is opened, then the modal states that exactly N placements will be removed.
- Given Remove all is confirmed, then one undo command removes all placements.
- Given the user presses Undo before save, then all removed placements and prior selection-compatible state are restored.
- Given save succeeds, then undo history is cleared as it is today.

### Reset

- Given a placement equals its baseline, then reset action is not emphasized.
- Given any comparable placement field differs, then reset action is available.
- Given reset is confirmed, then all comparable fields return to baseline in one undoable command.
- Given "do not ask again this editing session" is checked, then later resets in the same editor mount skip confirmation and a page reload restores confirmation.

### Local products

- Given a valid GLB within the advertised MODEL size limit is dropped, then it appears under Imported files and can be placed without a server Product.
- Given the editor rerenders or switches tabs, then the imported product and placements remain.
- Given the page reloads in the same browser/profile, then IndexedDB-backed imported files are offered for recovery and Object URLs are recreated.
- Given an invalid/oversized GLB is dropped, then it is not loaded into the scene and an actionable error is shown.
- Given referenced local products exist when Save is clicked, then all are promoted before snapshot save.
- Given any referenced local product promotion fails, then snapshot save is not called.
- Given some promotions succeed and another fails, then successful Products are reused on Retry and are not duplicated.
- Given all promotions succeed but snapshot save fails, then Retry calls snapshot save without re-uploading/recreating Products.

### Draft/publish

- Given a published showroom is edited, then local-product promotion and snapshot save update only the working copy.
- Given a published/unlisted showroom has a working copy, then the toolbar shows `Publish changes`.
- Given `Publish changes` is activated, then the editor saves dirty changes, validates the working copy, calls the draft-publish endpoint, and preserves the live version if validation fails.
- Given a draft references a DRAFT imported Product, then Save succeeds but publish validation clearly blocks publish until the Product is published.
- Given a snapshot request, then no placement contains a local-only product ID.

### Grid, zoom, floor

- Given a bounded room in editor mode, then exactly one visible grid is rendered.
- Given the room has no placements, then the grid remains visible during orbit, pan, zoom, selection, and rerender.
- Given zoom input exceeds configured limits, then camera distance is clamped without becoming stuck.
- Given a model's world bounding box moves below floor, when transform ends, then its minimum Y is clamped to zero in one undoable transform command.
- Given a malformed/empty bounding box, then the editor warns and does not move the product unexpectedly.

### Errors and accessibility

- Given a save/upload error, then the user can dismiss it.
- Given an error has a request ID, then it is displayed.
- Given a retry-safe error, then Retry repeats only the failed operation.
- Given keyboard navigation, then all editor actions expose visible focus and are operable without a pointer.

### Thumbnail capability regression

- Given capabilities return `{provider:"r2", directUpload:false, directUploadReason:"R2_READ_ONLY"}`, then the message says R2 is read-only and recommends enabling write credentials or choosing an existing image.
- Then the message must not say that R2 storage is required while also saying current storage is R2.

## 9. Test Plan

### Unit

- Store selection transitions and invariants.
- Remove-all, reset baseline comparison, lock guards, undo/redo, and history cap/coalescing.
- Placement baseline normalization.
- GLB header/size validation.
- IndexedDB repository and Object URL cleanup with mocked URL APIs.
- Promotion saga retry/partial-success behavior.
- Camera limit helpers, new 50/25 defaults, floor-clamp math.
- Capability-to-error-message mapping.

### Integration

- Upload retry with existing `assetId`.
- Product creation idempotency/deterministic ID conflict behavior.
- Snapshot rejects missing/local product IDs.
- Optional `lookSensitivity` validation and round trip.
- Publish continues to reject DRAFT imported Products.
- R2 read-only capability response includes reason.

### Playwright E2E

- Room selection via row, empty canvas, Escape, and delete-selected.
- ConfirmDialog flows for duplicate/remove/remove-all/reset/discard/publish.
- Remove-all Undo/Redo and save.
- Lock prevents transform and editable inspector changes, but allows select/unlock/delete.
- Imported GLB drop, scene placement, reload recovery, promotion, save, and retry after injected failure.
- Sidebar/inspector scroll and keyboard focus on laptop viewport.
- Dismissible error with request ID.
- Thumbnail read-only R2 message regression.

### Performance

Scenarios at 50, 200, and 500 placements:

- Editor initial render.
- Search/sort list response.
- Selection and inspector change.
- Transform end and undo.
- Remove-all and undo.

Targets for 200 placements on reference laptop:

- Selection feedback under 100ms.
- Sort/filter under 150ms.
- Transform remains visually responsive.
- No unbounded memory growth after repeated local file add/remove.

### Manual QA

- Real GLBs with centered, offset, negative, and empty bounds.
- Long showroom/product/instance names.
- R2 writable, R2 read-only, and local provider capability branches.
- Small laptop height, browser zoom 200%, keyboard-only usage, screen reader dialog naming.
- Reload/crash during each local product promotion stage.

## 10. Delivery Plan

### Phase 0: Bugs and interaction foundation

**Scope:** Explicit Room selection, ConfirmDialog replacement, dismissible errors, button focus/active/loading states, working-copy Publish Changes action, grid fix, thumbnail capability message.  
**Dependencies:** Existing AdminCommon patterns.  
**Risk:** Low-medium; touches common editor interactions.  
**Definition of Done:** Native dialogs removed from Showroom Editor; focused E2E and regression tests pass.

### Phase 1: Placement safety and sidebar/inspector UX

**Scope:** Remove-all, reset baseline, interactive styling, session lock, sort display, compact/collapsible inspector, sticky scroll behavior, zoom limits, 50/25 defaults.  
**Dependencies:** Phase 0 selection/dialog foundation.  
**Risk:** Medium; store command semantics and UI state.  
**Definition of Done:** All actions are keyboard-accessible, undoable where applicable, and covered by store/E2E tests.

### Phase 2: Floor safety

**Scope:** Snap-to-floor, transform-end below-floor clamp, malformed-bound warnings.  
**Dependencies:** Reliable object registration and Box3 access.  
**Risk:** Medium-high due to unusual GLB origins/bounds.  
**Definition of Done:** Real-model QA matrix and math/unit/E2E coverage pass.

### Phase 3: Imported files foundation

**Scope:** Drag/drop, IndexedDB, GLB validation, Object URL lifecycle, local placements, recovery UX.  
**Dependencies:** Storage capabilities and local product state design.  
**Risk:** High; browser storage quotas and large binary lifecycle.  
**Definition of Done:** Files survive rerender/tab/reload recovery without accidental loss; cleanup tests pass.

### Phase 4: Promotion and save orchestration

**Scope:** Save-to-library modal, upload/create saga, idempotency, save preflight, partial success/retry.  
**Dependencies:** Phase 3; backend idempotency decision.  
**Risk:** High; cross-system partial failure.  
**Definition of Done:** Fault-injection tests prove no duplicate Product creation and no snapshot references unsaved products.

### Phase 5: Performance hardening

**Scope:** Command coalescing/history cap, profiling at 200/500 placements, list virtualization only if needed.  
**Dependencies:** Final feature behavior.  
**Risk:** Medium.  
**Definition of Done:** Performance targets and memory cleanup checks pass.

## 11. Open Questions

Only these decisions require Product Owner confirmation:

1. Should changing Infinite Studio fallback defaults from `100/50` to `50/25` affect existing showrooms that never explicitly stored radii?
2. May a showroom draft/working copy save while referencing a newly created but still DRAFT Product? Recommendation: yes; publish remains blocked.
3. Is same-browser reload recovery sufficient for imported files, or is cross-device recovery a requirement? Recommendation: same-browser only.
4. Should `Ctrl/Cmd+D` remain an unconfirmed expert shortcut while button/menu duplicate asks for confirmation? Recommendation: yes.
5. Is camera look sensitivity a real visitor requirement? If not, do not add it.
6. Do any supported use cases intentionally place products below the floor? Recommendation: no for this delivery.

## 12. Out of Scope

- Persisted lock state.
- Persisted sort/manual order.
- Sort by model weight or physical dimensions without trustworthy metadata.
- Full undo history persistence across reload/save.
- Multi-user collaborative editing and optimistic concurrency.
- Cross-device local-product recovery.
- Automatic temporary server upload on file drop.
- Distributed transaction across R2 and PostgreSQL.
- General product-product physics/collision.
- Full scene instancing/LOD system.
- Human avatar spawn marker.
- Product publishing workflow embedded inside Showroom Editor.

## Decision Summary

| Decision | Recommendation |
|---|---|
| Local product survive reload? | Yes, same browser/profile via recovery UX |
| Local storage strategy | IndexedDB Blob + in-memory Object URL; no automatic temporary upload |
| Persist lock? | No, session-only first |
| Reset target | Placement baseline at add/hydrate/save |
| Persist sort? | No; editor display preference only |
| Undo/redo? | Yes for remove-all, reset, transform; existing command system extended/coalesced |
| Spawn visual | Lightweight ring/pole/direction marker, not human model |
| Partial success | Keep successful promotions, block snapshot, retry only failed stage |
| Defer | Manual persisted order, model-weight sort, physics, cross-device recovery, persisted locks |
