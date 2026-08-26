import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("product daylight room uses physical non-interactive window occluders", async () => {
  const source = await readFile(new URL("../src/canvas/ProductDaylightRoom.jsx", import.meta.url), "utf8");

  assert.match(source, /castShadow receiveShadow/);
  assert.match(source, /raycast=\{disableRaycast\}/);
  assert.match(source, /Rear wall surrounding the 3\.2 × 1\.9 window opening/);
  assert.match(source, /Static sky and garden/);
});

test("product scenes show the daylight room only in orbit and suppress the HDR backdrop there", async () => {
  const paths = [
    "../src/admin/editor/EditorScene.jsx",
    "../src/viewer/ProductViewerScene.jsx",
  ];

  for (const path of paths) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.match(source, /isDaylightRoomVisible\(lighting, viewMode\)/);
    assert.match(source, /!daylightRoomVisible && shouldShowHdrBackground/);
    assert.match(source, /\{daylightRoomVisible && <ProductDaylightRoom/);
  }
});
