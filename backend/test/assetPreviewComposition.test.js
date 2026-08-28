import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSET_PREVIEW_COMPOSITION_VERSION,
  createAssetPreviewRenderProfile,
  getAssetPreviewCompositionFingerprint,
} from "../src/lib/assetPreviewComposition.js";

test("asset preview composition has a stable, versioned auto policy", () => {
  const profile = createAssetPreviewRenderProfile();

  assert.deepEqual(profile, {
    version: ASSET_PREVIEW_COMPOSITION_VERSION,
    camera: { mode: "AUTO_BOUNDS" },
    background: { mode: "AUTO_CONTRAST" },
  });
  assert.match(getAssetPreviewCompositionFingerprint(profile), /^[a-f0-9]{64}$/);
});

test("asset preview composition fingerprint is deterministic and rejects unknown policy values", () => {
  const profile = createAssetPreviewRenderProfile();
  assert.equal(
    getAssetPreviewCompositionFingerprint(profile),
    getAssetPreviewCompositionFingerprint({ background: { mode: "AUTO_CONTRAST" }, camera: { mode: "AUTO_BOUNDS" }, version: ASSET_PREVIEW_COMPOSITION_VERSION }),
  );
  assert.throws(
    () => createAssetPreviewRenderProfile({ camera: { mode: "VISITOR_CAMERA" } }),
    /camera mode/i,
  );
  assert.throws(
    () => createAssetPreviewRenderProfile(["AUTO_BOUNDS"]),
    /profile is invalid/i,
  );
});

test("asset preview composition supports bounded admin camera and backdrop overrides", () => {
  const profile = createAssetPreviewRenderProfile({
    camera: { mode: "THREE_QUARTER_LEFT" },
    background: { mode: "STUDIO_DARK" },
  });

  assert.deepEqual(profile, {
    version: ASSET_PREVIEW_COMPOSITION_VERSION,
    camera: { mode: "THREE_QUARTER_LEFT" },
    background: { mode: "STUDIO_DARK" },
  });
  assert.notEqual(
    getAssetPreviewCompositionFingerprint(profile),
    getAssetPreviewCompositionFingerprint(createAssetPreviewRenderProfile()),
  );
});
