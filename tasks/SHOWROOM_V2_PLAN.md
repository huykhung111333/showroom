# Implementation Plan: Showroom V2 — Multi-Product 3D Space

**Ngày:** 2026-06-13
**Requirements:** docs/SHOWROOM_V2_REQUIREMENTS.md
**Ước lượng tổng:** 17–24 ngày (1 developer full-time)

---

## Thứ tự implement để demo sớm nhất

```
Phase 0 (3-4 ngày) → test API bằng curl/Postman
    ↓
Phase 1 (1-2 ngày) → Admin listing + create form (chưa có 3D)
    ↓
Phase 2 (2-3 ngày) → Shared scene renderer
    ↓
Phase 3.1-3.2 (2-3 ngày) → Editor 3D với gizmo (demo được)
    ↓
Phase 3.3-3.6 (2-3 ngày) → Editor đầy đủ
    ↓
Phase 4.1-4.3 (1 ngày)   → Public listing
    ↓
Phase 4.4 (1-2 ngày)     → FPS viewer cơ bản
    ↓
Phase 4.5-4.6 (2-3 ngày) → Hover + click → V1 modal (end-to-end demo)
    ↓
Phase 4.7-4.9 + Phase 5 (2-3 ngày) → Polish
```

---

## Phase 0 — Foundation: Database + Backend Core

> Blocker cho tất cả. Không làm frontend được nếu chưa có API.

### Task 0.1 — Prisma Schema (S)
Thêm 4 models mới vào `backend/prisma/schema.prisma`:

```prisma
enum ShowroomStatus { DRAFT PUBLISHED UNLISTED ARCHIVED }

model RoomTemplate {
  id               String    @id @default(cuid())
  name             String
  isBuiltIn        Boolean   @default(false)
  modelAssetId     String?
  modelAsset       Asset?    @relation("RoomTemplateModel", fields: [modelAssetId], references: [id])
  thumbnailAssetId String?
  thumbnailAsset   Asset?    @relation("RoomTemplateThumbnail", fields: [thumbnailAssetId], references: [id])
  showrooms        Showroom[]
  createdAt        DateTime  @default(now())
  updatedAt        DateTime  @updatedAt
}

model Showroom {
  id               String          @id @default(cuid())
  name             String
  description      String?
  status           ShowroomStatus  @default(DRAFT)
  roomTemplateId   String?
  roomTemplate     RoomTemplate?   @relation(fields: [roomTemplateId], references: [id])
  roomConfig       Json?
  // roomConfig shape: { width, height, depth, spawnPoint: {position:[x,y,z], direction:[x,y,z]},
  //                     introAnimation: bool, embedDomainWhitelist: string[] }
  thumbnailAssetId String?
  thumbnailAsset   Asset?          @relation("ShowroomThumbnail", fields: [thumbnailAssetId], references: [id])
  publishedAt      DateTime?
  products         ShowroomProduct[]
  draft            ShowroomDraft?
  createdAt        DateTime        @default(now())
  updatedAt        DateTime        @updatedAt
}

model ShowroomProduct {
  id            String   @id @default(cuid())
  showroomId    String
  showroom      Showroom @relation(fields: [showroomId], references: [id], onDelete: Cascade)
  productId     String
  product       Product  @relation(fields: [productId], references: [id], onDelete: Restrict)
  instanceLabel String?
  position      Json     // [x, y, z]
  rotation      Json     // [x, y, z] degrees
  scale         Json     // [x, y, z]
  isInteractive Boolean  @default(true)
  overrides     Json?
  // overrides shape: { environmentId?, colorId?, materialId?,
  //                    hotspotsVisible?, tourAvailable?, introAnimation? }
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  @@index([showroomId])
  @@index([productId])
}

model ShowroomDraft {
  id            String   @id @default(cuid())
  showroomId    String   @unique
  showroom      Showroom @relation(fields: [showroomId], references: [id], onDelete: Cascade)
  snapshot      Json     // full serialized showroom + products state
  previewToken  String   @unique @default(cuid())
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
}
```

**Chú ý:** Sau khi thêm relations mới vào `Asset`, phải update `assetReferenceInclude` và `assertAssetCanBeDeleted` trong `backend/src/services/assetService.js` để check đủ.

Cũng thêm reverse relation vào `Product`:
```prisma
model Product {
  ...
  showroomPlacements ShowroomProduct[]
}
```

### Task 0.2 — Backend: Room Template API (S)
File mới: `backend/src/routes/adminRoomTemplateRoutes.js`

- `GET /api/admin/room-templates` — list all
- `POST /api/admin/room-templates` — tạo từ asset READY
- `DELETE /api/admin/room-templates/:id` — xóa nếu không có showroom DRAFT/PUBLISHED đang dùng

Public: `GET /api/room-templates` — list để frontend hiển thị khi tạo showroom.

### Task 0.3 — Backend: Showroom CRUD + Placements (M)
Files mới:
- `backend/src/routes/adminShowroomRoutes.js`
- `backend/src/routes/showroomRoutes.js`
- `backend/src/services/showroomService.js`

Admin CRUD:
- `GET  /api/admin/showrooms` — list tất cả, filter by status
- `POST /api/admin/showrooms` — create → trả về DRAFT
- `GET  /api/admin/showrooms/:id` — detail + products
- `PATCH /api/admin/showrooms/:id` — update name/description/roomConfig
- `DELETE /api/admin/showrooms/:id` — chỉ DRAFT/ARCHIVED

Product placements:
- `POST /api/admin/showrooms/:id/products` — thêm placement
- `PATCH /api/admin/showrooms/:id/products/:placementId` — update transform/overrides
- `DELETE /api/admin/showrooms/:id/products/:placementId` — xóa placement

Public:
- `GET /api/showrooms` — list PUBLISHED only
- `GET /api/showrooms/:id` — detail (check status PUBLISHED hoặc valid preview token)

### Task 0.4 — Backend: Showroom Lifecycle + Working Copy (M)
Thêm vào `adminShowroomRoutes.js`:

- `POST  /api/admin/showrooms/:id/clone`
- `PATCH /api/admin/showrooms/:id/publish` — DRAFT → PUBLISHED
- `PATCH /api/admin/showrooms/:id/unpublish` — PUBLISHED → UNLISTED
- `PATCH /api/admin/showrooms/:id/relist` — UNLISTED → PUBLISHED
- `PATCH /api/admin/showrooms/:id/archive`
- `POST  /api/admin/showrooms/:id/draft` — tạo working copy (ShowroomDraft)
- `PATCH /api/admin/showrooms/:id/draft` — update snapshot
- `POST  /api/admin/showrooms/:id/draft/publish` — merge draft → published (prisma.$transaction)
- `DELETE /api/admin/showrooms/:id/draft` — discard draft

Preview endpoint: `GET /api/showrooms/:id?preview=<token>`

**Critical:** Publish draft phải dùng `prisma.$transaction`:
```js
await prisma.$transaction([
  prisma.showroomProduct.deleteMany({ where: { showroomId } }),
  prisma.showroomProduct.createMany({ data: snapshot.products }),
  prisma.showroom.update({ where: { id }, data: { ...snapshot.showroomFields, status: 'PUBLISHED' } }),
  prisma.showroomDraft.delete({ where: { showroomId } }),
])
```

### Task 0.5 — Register routes trong server.js (S)
Thêm imports và `app.use()` cho 4 route files mới vào `backend/src/server.js`.
Update `audit.js` để log `showroom.*` events.

---

## Phase 1 — Admin Foundation (Listing + Create Form)

### Task 1.1 — Extend AppRoot + AdminApp router (S)
- `AppRoot.jsx`: thêm route `/showrooms/*` → kind `showrooms-v2`
- `AdminApp.jsx`: thêm cases `showrooms-list`, `showroom-new`, `showroom-edit` vào `parseAdminRoute`
- Thêm "Showrooms" vào admin nav

### Task 1.2 — Admin Showroom API client (S)
File mới: `frontend/src/admin/showroomAdminApi.js`

Functions: `loadAdminShowrooms`, `createShowroom`, `updateShowroom`, `cloneShowroom`, `archiveShowroom`, `publishShowroom`, `createShowroomDraft`, `updateShowroomDraft`, `publishShowroomDraft`, `discardShowroomDraft`, `addShowroomProduct`, `updateShowroomProduct`, `removeShowroomProduct`, `loadRoomTemplates`.

### Task 1.3 — Admin Showroom Listing Page (S)
File mới: `frontend/src/admin/ShowroomPages.jsx`

Component `ShowroomListPage`: table với tên, status badge, số products, thumbnail, ngày tạo.
Actions per row: Edit, Clone, Archive, View Live.
Filter dropdown theo status.

### Task 1.4 — Create Showroom Form (S)
Component `ShowroomCreatePage`:
- Input: name (required), description (optional)
- Room source selector: Blank room | built-in templates | custom templates
- Load room templates từ API
- Submit → POST → redirect vào editor

---

## Phase 2 — Shared V2 Scene Renderer

> Dùng chung cho cả Editor lẫn Viewer. Phải làm trước Phase 3 và 4.

### Task 2.1 — ShowroomV2Scene component (L)
File mới: `frontend/src/showroom-v2/ShowroomV2Scene.jsx`

Props:
```jsx
<ShowroomV2Scene
  showroom={showroomData}
  placements={[]}
  mode="editor" | "viewer" | "preview"
  selectedPlacementId={null}   // editor only
  onPlacementClick={fn}        // editor: select; viewer: open modal
  onPlacementHover={fn}        // viewer only
  spawnPoint={null}
/>
```

Render logic:
- Room geometry: built-in blank room (procedural box mesh) hoặc GLB từ roomTemplate
- Từng `PlacedProduct`: `useGLTF` load model, apply position/rotation/scale
- Suspense boundary per product với fallback wireframe placeholder

### Task 2.2 — V2 Zustand stores (M)
Files mới:
- `frontend/src/stores/showroomV2EditorStore.js`
- `frontend/src/stores/showroomV2ViewerStore.js`

EditorStore: `{ showroom, placements, selectedPlacementId, snapEnabled, snapSize, gizmoMode, isDirty, hasDraft, isPreviewMode }`

ViewerStore: `{ showroom, placements, hoveredPlacementId, activePlacementId, collisionEnabled, introPlayed, isPointerLocked }`

### Task 2.3 — Room geometry builder (S)
File mới: `frontend/src/showroom-v2/roomGeometry.js`

`buildBlankRoom({ width, height, depth })` → JSX Three.js meshes (floor + walls + ceiling), lambert material trắng.

---

## Phase 3 — V2 Editor (3D)

### Task 3.1 — Editor Canvas + Orbit Camera (M)
File mới: `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx`

`EditorCanvas.jsx` — Canvas riêng (không tái dùng Scene.jsx V1):
- OrbitControls: chuột phải = orbit, scroll = zoom, giữa = pan
- Toolbar: Save Draft, Publish, Preview, Back

### Task 3.2 — TransformControls Gizmo (L) ⚠️ HIGH RISK
Tích hợp `<TransformControls>` từ `@react-three/drei`:
- Mode: translate (T) / rotate (R) / scale (S) — map tới gizmoMode trong EditorStore
- Snap: `translationSnap={snapSize}` khi `snapEnabled`
- `onMouseDown` → disable OrbitControls, `onMouseUp` → enable lại
- `onObjectChange` → update placements trong EditorStore local

### Task 3.3 — Product Panel (sidebar) (M)
Component `ProductPanel.jsx`:
- List tất cả products từ Admin API
- Click → thêm vào scene (center hoặc spawn point)
- Warning khi duplicate, auto-suffix `(1)`, `(2)`

### Task 3.4 — Property Panel (M)
Component `PropertyPanel.jsx` (hiện khi có selectedPlacement):

- Tab "Transform": position/rotation/scale inputs, delete button
- Tab "Appearance": Interactive/Background toggle
- Tab "Modal Settings" (khi Interactive): override fields

Override fields:
- Default environment (dropdown)
- Default color (dropdown)
- Default material (dropdown)
- Hotspots visible (toggle)
- Tour available (toggle)
- Modal intro animation (toggle)
- Mỗi field có checkbox "Inherit from product"

### Task 3.5 — Spawn Point trong Editor (M)
- Mesh đặc biệt (icon mũi tên/capsule màu khác) tại vị trí spawnPoint
- Draggable hoặc dùng TransformControls riêng
- Nút "Set from current camera view" → đọc `camera.position` + `camera.rotation` từ `useThree()`

### Task 3.6 — Save Draft + Publish flow (M)
- Save Draft: serialize EditorStore → PATCH API → `isDirty = false`
- Publish: call publish API → canvas capture (Phase 5 Task 5.1) → upload thumbnail → confirm
- Unsaved guard: intercept navigate nếu `isDirty = true` → confirm dialog
- Working copy label: khi edit published showroom, hiện banner "Editing Draft — Live version unchanged"

---

## Phase 4 — Public Frontend V2

### Task 4.1 — Public routing (S)
- `AppRoot.jsx`: `/showrooms` → `showrooms-list`, `/showrooms/:id` → `showroom-v2-viewer`
- `PublicWebsite.jsx`: thêm "Showrooms" vào nav, section trong landing page

### Task 4.2 — Public API client (S)
File mới: `frontend/src/api/showroomsV2Api.js`

`fetchPublishedShowrooms()`, `fetchShowroom(id, previewToken?)`

### Task 4.3 — Showrooms Listing Page (S)
Component `ShowroomsListPage.jsx`: grid cards thumbnail + tên + description.
Mobile: hiển thị card nhưng click → message "Chỉ hỗ trợ trên desktop".

### Task 4.4 — FPS Viewer + Pointer Lock (L)
File mới: `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`

- `<PointerLockControls>` từ Drei
- Tái dùng `useKeyboardMovement` hook (WASD) + extract `applyFpsMovement` thành shared function
- Camera start từ `showroom.roomConfig.spawnPoint`
- Click canvas → `requestPointerLock()`, ESC → `exitPointerLock()`
- Khi mở V1 modal → `exitPointerLock()` ngay; khi đóng → `requestPointerLock()` lại

### Task 4.5 — Raycasting: hover tooltip + click (M)
- `onPointerOver`/`onPointerOut`/`onClick` trên PlacedProduct mesh
- Hover interactive → set `hoveredPlacementId` → render tooltip DOM (CSS, không trong canvas)
- Click interactive → set `activePlacementId` → mở V1 modal
- Background products: không register event handlers

### Task 4.6 — V1 Modal Overlay (L) ⚠️ HIGH RISK
File mới: `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`

- Render khi `activePlacementId` không null
- Overlay div (90-95% màn hình) với backdrop-blur CSS
- Mount `<ShowroomBootstrap productId={...}>` với `initialOverrides` prop
- Canvas V2 KHÔNG unmount — `preserveDrawingBuffer: true` trên V2 canvas
- Đóng: click outside hoặc X → `setActivePlacementId(null)` → restore pointer lock

**Cần modify `ShowroomBootstrap.jsx`:** nhận `initialOverrides` prop và seed vào store sau khi config load (apply override.colorId thay vì defaultColorId, v.v.).

### Task 4.7 — Intro animation V2 (S)
Khi `introAnimation = true` và `!introPlayed`:
- Fade-in từ đen (CSS opacity transition)
- Camera lerp từ offset gần spawnPoint ra đúng spawn position
- Click hoặc ESC → skip

### Task 4.8 — Collision toggle (S)
- HUD toggle: Collision ON/OFF, lưu localStorage
- Collision ON: raycast xuống floor để lock Y; raycast theo hướng movement cho tường
- Scope MVP: chỉ collision với room walls, không collision với product meshes

### Task 4.9 — Share + Embed (S)
- Share: `navigator.clipboard.writeText(window.location.href)`
- OG meta tags: inject `<meta>` tags khi route `/showrooms/:id`
- Embed: `?embed=1` ẩn header/nav/footer; backend return header phù hợp
- Admin: "Copy Embed Code" button trong settings

---

## Phase 5 — Polish & Thumbnail

### Task 5.1 — Canvas capture + thumbnail upload (M) ⚠️ HIGH RISK
Sequence khi publish:
1. Teleport camera tới spawn point
2. Wait 1 frame render (`requestAnimationFrame`)
3. `gl.domElement.toBlob('image/png')` → File object
4. `createUpload` → `uploadAssetFile` → `completeUpload` (tái dùng upload flow)
5. `PATCH /api/admin/showrooms/:id` với `{ thumbnailAssetId }`

### Task 5.2 — Manual thumbnail upload (S)
Trong admin showroom settings: nút "Upload thumbnail" → reuse AssetUpload flow.

### Task 5.3 — Preview mode trong editor (S)
Nút "Preview" trong toolbar → `isPreviewMode = true` → swap Orbit → FPS từ spawn point, ẩn gizmo, hiện banner "Preview Mode" + nút "Back to Edit".

### Task 5.4 — Preview link với token (S)
Admin copy preview URL: `/showrooms/:id?preview=<previewToken>`.
Frontend: khi URL có `preview` param → dùng draft data.

### Task 5.5 — Mobile detection (S)
`window.matchMedia('(pointer: coarse)')` → nếu mobile, hiện message thay vì viewer.

---

## Bảng complexity tổng hợp

| Task | Phase | Complexity | Rủi ro |
|---|---|---|---|
| Prisma schema | 0 | S | Medium — Asset relations mới |
| Room Template CRUD | 0 | S | Low |
| Showroom CRUD API | 0 | M | Low |
| Lifecycle + working copy | 0 | M | **High** — atomic draft merge |
| Admin listing/create | 1 | S | Low |
| ShowroomV2Scene (shared) | 2 | L | Medium — multi-model Suspense |
| V2 Zustand stores | 2 | M | Low |
| Editor + OrbitControls | 3 | M | Low |
| TransformControls Gizmo | 3 | L | **High** — conflict OrbitControls |
| Product/Property panels | 3 | M | Low |
| Spawn point editor | 3 | M | Medium |
| Save/Publish flow | 3 | M | Low |
| Public routing | 4 | S | Low |
| FPS viewer + PointerLock | 4 | L | Medium — pointer lock state |
| Raycasting hover/click | 4 | M | Medium — performance |
| V1 modal overlay | 4 | L | **High** — mount V1 với overrides |
| Intro animation V2 | 4 | S | Low |
| Collision | 4 | S | Medium |
| Share/Embed | 4 | S | Low |
| Canvas capture + upload | 5 | M | **High** — timing/sequencing |
| Preview mode + token | 5 | S | Low |
| Mobile detection | 5 | S | Low |

---

## Files mới cần tạo

```
backend/
  src/routes/adminShowroomRoutes.js
  src/routes/showroomRoutes.js
  src/routes/adminRoomTemplateRoutes.js
  src/services/showroomService.js

frontend/src/
  showroom-v2/
    ShowroomV2Scene.jsx
    roomGeometry.js
    editor/
      ShowroomEditorPage.jsx
      EditorCanvas.jsx
      ProductPanel.jsx
      PropertyPanel.jsx
    viewer/
      ShowroomV2Viewer.jsx
      ProductModalOverlay.jsx
  stores/
    showroomV2EditorStore.js
    showroomV2ViewerStore.js
  admin/
    showroomAdminApi.js
    ShowroomPages.jsx
  api/
    showroomsV2Api.js
```

## Files hiện tại cần modify

```
backend/
  prisma/schema.prisma              — thêm 4 models mới + relations
  src/server.js                     — register routes mới
  src/services/assetService.js      — update assetReferenceInclude + assertAssetCanBeDeleted

frontend/src/
  AppRoot.jsx                       — thêm routes /showrooms/*
  admin/AdminApp.jsx                — thêm showrooms admin routes
  components/ShowroomBootstrap.jsx  — nhận initialOverrides prop
```
