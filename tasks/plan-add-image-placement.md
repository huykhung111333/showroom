Plan: Add Image Placement Cho Showroom Editor (v3)
Non-canonical working plan. Không phải tài liệu nguồn chân lý; chỉ là plan triển khai cho task thêm ảnh vào showroom editor.
Summary
Thêm nút Add image trong /admin/showrooms/:id/edit để operator thêm PNG/JPG/WebP vào showroom như một Image Plane: object phẳng có thể select, kéo thả, rotate, scale, duplicate, hide, lock, delete bằng workflow placement hiện có.
Không dùng backgroundConfig. Ảnh là scene placement giống model, nhưng render bằng plane texture. Dùng ShowroomPlacement hiện có, không thêm bảng/migration. Phân biệt bằng placement.asset.kind === "IMAGE" thay vì thêm placement type persisted mới.
Implementation Changes
Backend validation
Trong backend/src/lib/showroomService.js, đổi validation placement từ hard-code MODEL sang lookup asset thật rồi branch theo asset.kind.
Chỉ cho phép MODEL và IMAGE; HDR/OTHER trả lỗi PLACEMENT_ASSET_INVALID_KIND.
MODEL giữ behavior hiện tại: READY MODEL, MODEL_LARGE warning, warning thiếu linked product nếu interactive.
IMAGE phải READY IMAGE; frontend tạo isInteractive: false nên không phát warning thiếu linked product.
Guard ROOM_SHELL_REQUIRES_MODEL nằm trong cùng placements.forEach, sau khi đã lookup asset, để isRoomShell: true chỉ hợp lệ với MODEL.

Frontend editor
Trong ShowroomEditorPage.jsx, load cả READY MODEL và READY IMAGE assets. API hiện nhận một kind mỗi request, nên fetch song song hai kind rồi merge.
Asset tab có filter/badge Model và Image; CTA user-facing là Add image cho IMAGE.
Upload component hiện hard-code MODEL; refactor nhận kind: "MODEL" | "IMAGE" để đổi extension allowlist, maxBytesByKind[kind], storage key, content-type, label/dropzone/CTA.
Trong useShowroomEditorStore.addPlacement(asset), nếu asset.kind === "IMAGE" thì default isInteractive: false, linkedProductId: null, isRoomShell: false, và select placement sau khi add như hiện tại.
Inspector/tree hiển thị badge Image; ẩn hoặc disable linked product, room shell, focus camera cho IMAGE vì MVP xác định image không interactive.

R3F rendering
Trong scenePerformance.groupPlacementsForRendering(), luôn đưa IMAGE placement vào clonePlacements, không gom vào instancedGroups; nếu không, 3+ ảnh cùng URL sẽ bị đưa vào useGLTF() và crash.
Trong ShowroomV2Scene.jsx, Placement render ImagePlane khi placement.asset?.kind === "IMAGE", còn MODEL giữ flow GLB hiện tại.
ImagePlane load texture bằng useLoader(TextureLoader, url) hoặc useTexture, render plane giữ aspect ratio với width mặc định khoảng 2m, material meshBasicMaterial, transparent: true, side: DoubleSide.
ImagePlane phải gọi onLoad?.(url) sau khi texture ready. Lý do kép: (a) viewer's expectedModelUrls/sceneReady gating (ShowroomV2Viewer.jsx) không lọc theo kind, nên thiếu onLoad sẽ kẹt loading overlay vĩnh viễn khi showroom có IMAGE placement; (b) editor Canvas dùng frameloop="demand" (ShowroomEditorPage.jsx), chỉ repaint khi invalidateCanvas() được gọi qua handlePlacementModelLoad — thiếu onLoad thì ảnh mới add có thể vẫn hiện ModelFallback cho tới khi có tương tác khác kích hoạt repaint.
Không gọi texture.dispose() thủ công nếu dùng useLoader/useTexture cache; nhiều Image Plane có thể dùng chung URL.
ImagePlane tự tính bounds từ kích thước plane và gọi onBounds; không dùng measureLocalBounds() dành cho GLTF scene.

Test Plan
Backend
Publish thành công với READY IMAGE placement.
Publish lỗi khi IMAGE asset missing hoặc non-READY.
Publish lỗi PLACEMENT_ASSET_INVALID_KIND khi placement trỏ tới HDR/OTHER.
Publish lỗi ROOM_SHELL_REQUIRES_MODEL khi IMAGE placement có isRoomShell: true.
IMAGE placement isInteractive: false không có warning PLACEMENT_NO_LINKED_PRODUCT.
MODEL placement behavior cũ không đổi, gồm MODEL_LARGE warning.

Frontend unit
addPlacement(imageAsset) tạo isInteractive: false, linkedProductId: null, isRoomShell: false, và selected sau khi add.
groupPlacementsForRendering() không gom 3+ IMAGE placement cùng asset vào instancedGroups.
Scene render không crash với IMAGE placement, kể cả 3+ bản copy cùng ảnh.
Viewer loading không kẹt với showroom có IMAGE placement vì ImagePlane gọi onLoad(url).
Asset filter/badge hiển thị MODEL/IMAGE đúng.
Editor canvas (frameloop="demand") repaint đúng ảnh ngay sau khi add, không cần tương tác thêm (invalidateCanvas được gọi qua onLoad).

E2E/manual
Vào /admin/showrooms/:id/edit, upload hoặc chọn ảnh, Add image.
Select ảnh trong canvas, move/rotate/scale được, bounds/hit-proxy bám đúng plane.
Duplicate ít nhất 3 ảnh cùng asset và xác nhận không crash.
Save/autosave, reload editor vẫn thấy ảnh đúng vị trí.
Publish và mở public viewer thấy ảnh.
Ảnh không mở product modal trong viewer.

Assumptions And Defaults
UI label dùng Add image; tên kỹ thuật dùng ImagePlane.
Không dùng backgroundConfig cho feature này.
Không thêm placement type persisted mới ở MVP; dùng asset.kind.
Ảnh ban đầu giữ aspect ratio, width mặc định khoảng 2m; operator chỉnh kích cỡ bằng scale.
IMAGE placement không interactive với visitor trong MVP.
Không có per-object collision hiện tại; IMAGE không cần code riêng để tắt collision.
Upload ảnh dùng Asset upload flow hiện có sau khi tham số hóa theo kind; hỗ trợ PNG/JPG/JPEG/WebP.