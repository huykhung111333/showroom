import assert from "node:assert/strict";
import test from "node:test";

const {
  SHOWROOM_PREVIEW_RENDERER_VERSION,
  getShowroomPreviewImageKey,
  getShowroomPreviewSourceFingerprint,
} = await import("../src/lib/showroomPreviewService.js");

test("showroom preview fingerprint is stable for equivalent published snapshots", () => {
  const first = getShowroomPreviewSourceFingerprint({
    name: "Studio",
    placements: [{ id: "p1", assetId: "asset-a", position: [0, 0, 0] }],
    startCamera: { position: [1, 2, 3], target: [0, 0, 0] },
  }, [
    { id: "asset-a", key: "models/chair.glb", contentSha256: "a".repeat(64) },
  ]);
  const reordered = getShowroomPreviewSourceFingerprint({
    startCamera: { target: [0, 0, 0], position: [1, 2, 3] },
    placements: [{ position: [0, 0, 0], assetId: "asset-a", id: "p1" }],
    name: "Studio",
  }, [
    { contentSha256: "a".repeat(64), key: "models/chair.glb", id: "asset-a" },
  ]);

  assert.equal(first, reordered);
  assert.match(first, /^[a-f0-9]{64}$/);
});

test("showroom preview keys are immutable and reject unsafe identities", () => {
  const fingerprint = "b".repeat(64);
  assert.equal(
    getShowroomPreviewImageKey({ showroomId: "showroom_01", sourceFingerprint: fingerprint }),
    `public/previews/showrooms/v1/showroom_01/${fingerprint}/${SHOWROOM_PREVIEW_RENDERER_VERSION}.webp`,
  );
  assert.throws(
    () => getShowroomPreviewImageKey({ showroomId: "../escape", sourceFingerprint: fingerprint }),
    /safe showroom id/i,
  );
});
