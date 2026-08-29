import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  MAX_SHOWROOM_PREVIEW_MODELS,
  renderPreviewPng,
  renderShowroomPreviewPng,
  selectShowroomPreviewPlacements,
} from "../src/lib/previewRenderer.js";
import { startRestrictedFileServer } from "../vendor/screenshot-glb-v4.1.0/restrictedFileServer.js";

const fixtureRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

test("asset preview renderer applies the versioned composition profile to a loopback model", async () => {
  const server = await startRestrictedFileServer(fixtureRoot);
  try {
    const png = await renderPreviewPng({
      assetKind: "MODEL",
      assetUrl: `${server.origin}/preview-triangle.gltf`,
      timeoutMs: 30_000,
    });
    const image = await sharp(png).metadata();
    assert.equal(image.width, 768);
    assert.equal(image.height, 768);
    assert.equal(image.format, "png");
  } finally {
    await server.close();
  }
});

test("showroom cover preview bounds model work deterministically", () => {
  const placements = Array.from({ length: MAX_SHOWROOM_PREVIEW_MODELS + 3 }, (_, index) => ({
    id: `placement-${index}`,
    assetId: `asset-${index}`,
    visible: index !== 1,
    displayOrder: MAX_SHOWROOM_PREVIEW_MODELS + 3 - index,
  }));

  const selected = selectShowroomPreviewPlacements(placements);

  assert.equal(MAX_SHOWROOM_PREVIEW_MODELS, 2);
  assert.equal(selected.length, MAX_SHOWROOM_PREVIEW_MODELS);
  assert.deepEqual(selected.map((placement) => placement.id), [
    "placement-4",
    "placement-3",
  ]);
});

test("showroom preview renderer captures an assembled loopback scene", async () => {
  const server = await startRestrictedFileServer(fixtureRoot);
  try {
    const png = await renderShowroomPreviewPng({
      scene: {
        roomConfig: { width: 8, depth: 8, floorColor: "#e9edf4" },
        startCamera: { position: [1.8, 1.8, 3.6], target: [0.4, 0.35, 0], fov: 48 },
        placements: [{ url: `${server.origin}/preview-triangle.gltf`, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true }],
      },
      timeoutMs: 30_000,
    });
    assert.ok(png.length > 1_000);
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  } finally {
    await server.close();
  }
});

test("showroom cover preview frames models instead of reusing an interactive camera", async () => {
  const server = await startRestrictedFileServer(fixtureRoot);
  try {
    const png = await renderShowroomPreviewPng({
      scene: {
        backgroundConfig: { color: "#080808" },
        floorConfig: { color: "#080808" },
        // This is valid visitor state but deliberately looks away from the
        // placement. Card artwork must still frame the model automatically.
        startCamera: { position: [50, 50, 50], target: [50, 50, 49], fov: 48 },
        placements: [{ url: `${server.origin}/preview-triangle.gltf`, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true }],
      },
      timeoutMs: 30_000,
    });
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let brightModelPixels = 0;
    for (let index = 0; index < data.length; index += info.channels) {
      if (data[index] > 180 && data[index + 1] > 180 && data[index + 2] > 180) brightModelPixels += 1;
    }
    assert.ok(brightModelPixels > 100, `Expected the card camera to frame the fixture model, got ${brightModelPixels} bright pixels`);
  } finally {
    await server.close();
  }
});
