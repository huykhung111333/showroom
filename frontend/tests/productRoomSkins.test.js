import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Product Experience replaces procedural room skins with a tagged GLB room", async () => {
  const [settings, viewer, scene, room, guard, collision] = await Promise.all([
    readFile(new URL("../src/admin/editor/SettingsPanel.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/viewer/ProductViewerScene.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/canvas/ProductExperienceRoom.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/canvas/ExperienceCameraGuard.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/canvas/roomCollisionRaycast.js", import.meta.url), "utf8"),
  ]);

  assert.match(settings, /PRODUCT_EXPERIENCE_ROOM/);
  assert.match(settings, /experienceConfig/);
  assert.match(settings, /productTransform/);
  assert.match(viewer, /roomUrl/);
  assert.match(scene, /ProductExperienceRoom/);
  assert.match(room, /object\.raycast = disableRaycast/);
  assert.match(room, /onCollisionRoot/);
  assert.match(guard, /findRoomHit/);
  assert.match(collision, /Mesh\.prototype\.raycast/);
  assert.match(collision, /DoubleSide/);
  assert.doesNotMatch(viewer, /roomSkin/);
});

test("Experience inspector reveals placement only after a room is selected and collapses Camera by default", async () => {
  const settings = await readFile(new URL("../src/admin/editor/SettingsPanel.jsx", import.meta.url), "utf8");

  assert.match(settings, /settingsPanel\.productPlacement/);
  assert.match(settings, /isExperience && experienceRoomId/);
  assert.match(settings, /key="camera"/);
  assert.match(settings, /title=\{t\("settingsPanel\.camera"\)\}/);
  assert.match(settings, /defaultOpen=\{false\}/);
  assert.doesNotMatch(settings, /collapsible=\{isExperience\}/);
});
