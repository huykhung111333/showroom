# Requirements: Showroom V2 — Multi-Product 3D Space

> **Implementation note (2026-06-14):** This document captures the original
> user stories, but it is not sufficiently detailed to define the Editor UX or
> release-quality behavior. Use
> [`SHOWROOM_V2_PRODUCT_AND_UX_SPEC.md`](./SHOWROOM_V2_PRODUCT_AND_UX_SPEC.md)
> as the authoritative implementation and acceptance specification. Where the
> documents differ, the Product and UX Specification takes precedence.

**Ngày:** 2026-06-13
**Dựa trên:** v1 codebase (React 19, R3F, Zustand, Express, Prisma/PostgreSQL)

---

## Roles

| Role | Mô tả |
|---|---|
| **Visitor** | Người dùng công khai, không đăng nhập, truy cập qua browser desktop |
| **Admin** | Operator hiện tại, quản lý nội dung qua Admin Dashboard, xác thực bằng API key (sẽ nâng lên sessions/roles sau) |

---

## Epic 1 — Room Template Library

**US-01**
*As an Admin, I want to choose from built-in room templates when creating a v2 showroom, so that I have a starting point without needing to upload a custom model.*

**Acceptance criteria:**
- Có ít nhất 1 template mặc định do dev hard-code (blank white room)
- Danh sách template hiển thị tên, ảnh preview, và tag `Built-in` / `Custom`
- Chọn template → không gian được khởi tạo với geometry/lighting mặc định của template đó

---

**US-02**
*As an Admin, I want to upload a GLB file as a custom room model, so that I can use a unique architectural space for a showroom.*

**Acceptance criteria:**
- Sử dụng Asset pipeline hiện có (kind: `MODEL`, upload flow R2 hoặc local)
- Sau khi asset READY, Admin có thể đặt tên và lưu thành Room Template trong thư viện
- Template mới xuất hiện trong danh sách với tag `Custom`
- Template được dùng chung (shared library), không phân quyền theo admin individual ở giai đoạn này

---

**US-03**
*As an Admin, I want to delete a custom room template I no longer need, so that the template library stays clean.*

**Acceptance criteria:**
- Không thể xóa template đang được dùng bởi một showroom đang PUBLISHED hoặc DRAFT
- Cảnh báo nếu template đang được dùng bởi showroom ARCHIVED
- Xóa template không xóa Asset gốc (chỉ xóa liên kết template record)

---

## Epic 2 — Tạo và cấu hình Showroom V2

**US-04**
*As an Admin, I want to create a new v2 showroom from scratch, so that I can build a multi-product 3D space.*

**Acceptance criteria:**
- Form tạo mới yêu cầu: tên showroom (bắt buộc), mô tả (tuỳ chọn)
- Admin chọn room source: blank white room, built-in template, hoặc custom template
- Nếu chọn custom template: hiển thị danh sách room templates READY
- Showroom mới được tạo ở trạng thái `DRAFT`
- Admin được chuyển thẳng vào Editor sau khi tạo

---

**US-05**
*As an Admin, I want to clone an existing v2 showroom, so that I can reuse a layout without rebuilding it from scratch.*

**Acceptance criteria:**
- Chỉ clone được showroom loại v2 (multi-product space), không clone v1
- Clone copy toàn bộ: danh sách sản phẩm, vị trí/rotation/scale, per-product overrides, cấu hình không gian, spawn point
- Clone tạo ra showroom mới ở trạng thái `DRAFT` với tên `"Copy of [tên gốc]"`
- Không clone trạng thái publish hay publish history

---

**US-06**
*As an Admin, I want to define the room size when creating a showroom, so that the space fits the number and scale of products I plan to display.*

**Acceptance criteria:**
- Kích thước mặc định đủ dùng cho hầu hết trường hợp (không bắt buộc nhập)
- Admin có thể nhập chiều dài × chiều rộng × chiều cao (đơn vị: meter)
- Thay đổi kích thước sau khi đặt sản phẩm không di chuyển sản phẩm, chỉ thay đổi boundary

---

## Epic 3 — V2 Editor: Orbit Mode & Gizmo

**US-07**
*As an Admin, I want to navigate the editor in Orbit/free-fly camera mode by default, so that I can accurately place and arrange products.*

**Acceptance criteria:**
- Chuột phải + kéo = xoay camera (orbit)
- Scroll = zoom in/out
- Chuột giữa + kéo = pan
- Không có WASD trong Edit Mode (tránh conflict với gizmo)
- Camera không bị giới hạn bởi collision

---

**US-08**
*As an Admin, I want to add products from my asset library to the showroom, so that I can populate the 3D space.*

**Acceptance criteria:**
- Panel bên cạnh editor hiển thị danh sách tất cả products (PUBLISHED và DRAFT đều hiện, rõ trạng thái)
- Click product → model xuất hiện ở trung tâm không gian (hoặc spawn point nếu đã set)
- Nếu thêm product đã có trong showroom: hiển thị cảnh báo "Product này đã có trong showroom. Thêm instance mới?" — Admin confirm mới thêm
- Nếu có nhiều hơn 1 instance của cùng product: tự động thêm suffix `(1)`, `(2)` vào instance label để phân biệt

---

**US-09**
*As an Admin, I want to move, rotate, and scale products using a 3D gizmo, so that I can arrange them precisely in the space.*

**Acceptance criteria:**
- Click object để chọn → hiện gizmo transform
- **Di chuyển:** kéo theo trục X/Y/Z (gizmo arrow handles)
- **Scale:** kéo handle hoặc nhập số trực tiếp trong panel property
- **Rotation:** kéo arc handle trên gizmo
- Gizmo có 3 mode: Translate / Rotate / Scale (phím tắt hoặc toolbar)
- Panel property bên cạnh hiển thị và cho phép nhập chính xác: position `[x, y, z]`, rotation `[x, y, z]` (degrees), scale `[x, y, z]`

---

**US-10**
*As an Admin, I want to toggle a snap-to-grid option, so that I can align products consistently.*

**Acceptance criteria:**
- Toggle button trong toolbar: Snap ON / OFF
- Khi ON: di chuyển snap theo grid size (mặc định 0.25m, có thể thay đổi)
- Khi OFF: di chuyển tự do
- Trạng thái snap không lưu vào showroom (chỉ là editor preference)

---

**US-11**
*As an Admin, I want to remove a product from the showroom, so that I can clean up the layout.*

**Acceptance criteria:**
- Chọn object → nút Delete trong panel hoặc phím Delete
- Confirm dialog trước khi xóa
- Xóa product placement không xóa product gốc hay asset

---

## Epic 4 — V2 Editor: Per-product Configuration

**US-12**
*As an Admin, I want to mark a product as interactive or background-only, so that I can control which products users can click to open the v1 modal.*

**Acceptance criteria:**
- Toggle "Interactive" / "Background" trong panel khi chọn object
- Background products: không hiện tooltip khi hover, không click được, không hiện highlight
- Interactive products: hiện tên khi hover, click được để mở modal v1

---

**US-13**
*As an Admin, I want to configure per-showroom overrides for each interactive product, so that I can customize the v1 modal experience per context.*

**Acceptance criteria:**
- Khi chọn interactive product trong editor → tab "Modal Settings" trong panel
- Các field có thể override:
  - Default environment (dropdown từ danh sách environments)
  - Default color pre-selected (dropdown từ colors của product đó)
  - Default material pre-selected (dropdown từ materials của product đó)
  - Hotspot visibility (toggle on/off)
  - Tour availability (toggle on/off)
  - Modal intro animation (toggle on/off)
- Mỗi field có trạng thái "Inherit from product" (mặc định) hoặc "Override"
- Chỉ hiển thị override fields nếu product có dữ liệu tương ứng (ví dụ: ẩn "Tour" nếu product không có tour steps)

---

## Epic 5 — V2 Editor: Cấu hình không gian

**US-14**
*As an Admin, I want to set a spawn point (starting position and direction) for the visitor, so that they enter the showroom at the right place.*

**Acceptance criteria:**
- Trong editor: có icon/marker spawn point có thể kéo trong 3D space
- Hoặc: nút "Set spawn point from current camera view" → lấy camera position và direction hiện tại làm spawn point
- Spawn point được visualize rõ ràng (icon đặc biệt, không bị nhầm với product)
- Nếu chưa set: dùng vị trí mặc định (trung tâm không gian, nhìn về hướng Z-)

---

**US-15**
*As an Admin, I want to toggle intro animation on or off for this showroom, so that I can control the entry experience.*

**Acceptance criteria:**
- Toggle trong showroom settings: Intro Animation ON/OFF
- Khi ON: visitor vào showroom sẽ thấy fade-in + camera zoom out từ trung tâm
- Khi OFF: visitor vào thẳng từ spawn point, không có animation

---

**US-16**
*As an Admin, I want to preview the showroom as a visitor would experience it, so that I can verify the layout before publishing.*

**Acceptance criteria:**
- Nút "Preview" trong editor → switch sang FPS mode từ spawn point
- WASD di chuyển như visitor, không hiện gizmo
- Banner rõ ràng "Preview Mode" + nút "Back to Edit"
- Preview Mode không lưu bất kỳ thay đổi nào

---

## Epic 6 — Vòng đời Showroom V2

**US-17**
*As an Admin, I want to save my work as a draft without publishing, so that I can continue editing later.*

**Acceptance criteria:**
- Nút "Save Draft" trong editor
- Lưu thủ công, không auto-save
- Khi thoát editor khi có thay đổi chưa lưu → cảnh báo "Bạn có thay đổi chưa lưu"
- Showroom DRAFT chỉ admin thấy (qua preview link)

---

**US-18**
*As an Admin, I want to publish a showroom, so that visitors can view it.*

**Acceptance criteria:**
- Nút "Publish" → chuyển trạng thái sang `PUBLISHED`
- Xuất hiện trong listing `/showrooms` công khai
- Khi publish lần đầu: trigger tạo preview image từ spawn point camera (client-side canvas capture)
- Audit event được ghi lại

---

**US-19**
*As an Admin, I want to edit a published showroom without affecting the live version, so that visitors are not disrupted during editing.*

**Acceptance criteria:**
- Khi Admin mở editor của showroom PUBLISHED → tự động tạo Draft copy (working copy)
- Published version vẫn live và không thay đổi
- Editor rõ ràng label "Editing Draft — Live version unchanged"
- Admin có thể preview Draft qua URL riêng có token (`?preview=<token>`)
- Nhấn "Publish Draft" → replace Published version, Draft bị xóa
- Nhấn "Discard Draft" → xóa Draft, quay về Published hiện tại (confirm dialog)

---

**US-20**
*As an Admin, I want to set a showroom to Unlisted, so that only people with the link can access it without it appearing in public listings.*

**Acceptance criteria:**
- Trạng thái: `DRAFT` → `PUBLISHED` → `UNLISTED` → `ARCHIVED`
- `UNLISTED`: URL trực tiếp vẫn hoạt động, không hiện trong `/showrooms` listing
- Admin có thể chuyển qua lại giữa PUBLISHED và UNLISTED mà không cần re-publish
- `ARCHIVED`: ẩn hoàn toàn, URL trả về 404, có thể restore

---

**US-21**
*As an Admin, I want to manage preview thumbnails for showrooms, so that they look good in listings and social shares.*

**Acceptance criteria:**
- Khi publish: hệ thống tự động chụp screenshot canvas từ spawn point, lưu như IMAGE Asset, gán làm thumbnail
- Admin có thể upload thumbnail thủ công để override
- Thumbnail hiển thị trong listing và dùng cho OG image (`og:image`) khi share URL

---

## Epic 7 — Visitor: Trải nghiệm V2 Showroom

**US-22**
*As a Visitor on desktop, I want to walk freely through the v2 showroom using WASD controls, so that I can explore the space naturally.*

**Acceptance criteria:**
- WASD di chuyển, mouse look (nhìn xung quanh)
- Click vào canvas để lock pointer (pointer lock API)
- Phím Escape để unlock pointer
- Không có minimap
- Không hỗ trợ mobile (v2 không mở được trên mobile — hiển thị thông báo "Showroom này chỉ hỗ trợ desktop")

---

**US-23**
*As a Visitor, I want to see the intro animation when entering a showroom, so that the entry experience feels polished.*

**Acceptance criteria:**
- Nếu showroom có intro animation ON: fade-in từ black + camera zoom out từ trung tâm không gian
- Animation chỉ chạy 1 lần khi vào (không lặp lại khi đóng modal v1)
- Có thể skip bằng click hoặc phím Escape

---

**US-24**
*As a Visitor, I want to see the product name tooltip when hovering over an interactive product, so that I know what I'm looking at.*

**Acceptance criteria:**
- Hover vào interactive product → hiện tooltip tên (instance label nếu có suffix, tên gốc nếu không)
- Không hiện tooltip cho background products
- Cursor thay đổi thành pointer khi hover interactive product

---

**US-25**
*As a Visitor, I want to click on an interactive product to open its v1 modal, so that I can explore the product in detail.*

**Acceptance criteria:**
- Click → mở modal v1 (90-95% màn hình, còn thấy viền để biết đây là modal)
- Background: overlay đen 50% opacity + backdrop-blur nhẹ lên canvas v2 (canvas không unmount)
- Modal hiển thị đầy đủ tính năng v1: colors, materials, environments, hotspots, tour, screenshot, share URL
- Modal dùng per-product overrides đã được admin cấu hình (environment mặc định, color mặc định, v.v.)
- Share URL trong modal trỏ về v1 standalone (`/showroom/:productId?...`), không phải v2

---

**US-26**
*As a Visitor, I want to close the v1 modal and return to the v2 showroom, so that I can continue exploring.*

**Acceptance criteria:**
- Nút X hoặc click outside modal để đóng
- Đóng modal → resume v2 (pointer lock được restore, canvas v2 vẫn render liên tục)
- Camera position trong v2 không thay đổi khi mở/đóng modal

---

**US-27**
*As a Visitor, I want to toggle collision on or off, so that I can choose between immersive walking and free exploration.*

**Acceptance criteria:**
- Toggle button trong HUD: Collision ON/OFF
- Collision OFF: xuyên qua tường và vật thể
- Collision ON: bị chặn bởi mesh của room model và products (nếu collision mesh tồn tại)
- Setting lưu trong localStorage (nhớ preference của user)

---

## Epic 8 — Visitor: Navigation và Sharing

**US-28**
*As a Visitor, I want to share a link to the showroom, so that others can experience it.*

**Acceptance criteria:**
- Nút Share trong HUD → copy URL vào clipboard
- URL không lưu camera position (chỉ trỏ về showroom)
- OG meta tags đầy đủ: `og:title`, `og:description`, `og:image` (thumbnail)

---

**US-29**
*As an Admin, I want to embed a showroom in an external website using an iframe, so that clients can integrate it into their own pages.*

**Acceptance criteria:**
- Param `?embed=1` ẩn header, nav, footer, branding
- Backend trả header phù hợp để cho phép iframe
- Admin settings cho showroom: tuỳ chọn "Restrict embed to domain" (whitelist domain)
- Admin panel có nút "Copy Embed Code" với snippet `<iframe>` đầy đủ

---

## Epic 9 — Admin: Listing và quản lý Showrooms

**US-30**
*As an Admin, I want to see all v2 showrooms in the Admin dashboard, so that I can manage them.*

**Acceptance criteria:**
- Route `/admin/showrooms` liệt kê tất cả showrooms với: tên, trạng thái (DRAFT/PUBLISHED/UNLISTED/ARCHIVED), số lượng products, thumbnail, ngày tạo/cập nhật
- Actions per row: Edit, Clone, Archive, View Live (nếu Published/Unlisted)
- Filter theo trạng thái

---

**US-31**
*As a Visitor, I want to see all published v2 showrooms on the public website, so that I can discover and enter them.*

**Acceptance criteria:**
- Route `/showrooms` listing: tên, thumbnail, mô tả ngắn
- Chỉ hiển thị PUBLISHED (không hiện UNLISTED)
- Từ landing page `/`: có section "Showrooms" riêng bên cạnh "Products" (không merge chung listing)
- Mobile: hiển thị card nhưng click vào hiện thông báo "Chỉ hỗ trợ trên desktop"

---

## URL Structure

| Route | Mục đích |
|---|---|
| `/showrooms` | Public listing v2 showrooms |
| `/showrooms/:id` | Visitor xem v2 showroom |
| `/showrooms/:id?embed=1` | Embed mode |
| `/showrooms/:id?preview=<token>` | Admin preview Draft |
| `/admin/showrooms` | Admin listing |
| `/admin/showrooms/new` | Tạo mới |
| `/admin/showrooms/:id/edit` | Editor |
| `/showroom/:productId` | V1 (giữ nguyên) |

---

## Data Models mới cần thêm

| Model | Mục đích |
|---|---|
| `Showroom` | Space v2: tên, status, roomType, spawnPoint, introAnimation, thumbnailAssetId, collisionDefault |
| `ShowroomProduct` | Product placement: showroomId, productId, instanceLabel, position, rotation, scale, isInteractive, overrides (JSON) |
| `ShowroomDraft` | Working copy khi edit published showroom: snapshot data + previewToken |
| `RoomTemplate` | Template library: tên, modelAssetId, isBuiltIn, thumbnailAssetId |
