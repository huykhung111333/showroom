import assert from "node:assert/strict";
import test from "node:test";

import { auditPreviewAssets } from "../scripts/auditPreviewAssets.js";
import {
  createAssetPreviewRenderProfile,
  getAssetPreviewCompositionFingerprint,
} from "../src/lib/assetPreviewComposition.js";
import { getPreviewImageKey, PREVIEW_RENDERER_VERSION } from "../src/lib/assetPreviewService.js";

const SHA_A = "a".repeat(64);

function readyV3Job(overrides = {}) {
  const renderProfile = createAssetPreviewRenderProfile();
  const sourceAsset = { id: "asset_01", key: "models/example.glb", kind: "MODEL", contentSha256: SHA_A };
  return {
    id: "job_01",
    status: "READY",
    rendererVersion: PREVIEW_RENDERER_VERSION,
    renderProfile,
    renderFingerprint: getAssetPreviewCompositionFingerprint(renderProfile),
    sourceAsset,
    outputImageAssetId: "image_01",
    outputImageAsset: {
      id: "image_01",
      key: getPreviewImageKey({ ...sourceAsset, rendererVersion: PREVIEW_RENDERER_VERSION, renderProfile }),
      kind: "IMAGE",
      status: "READY",
      mimeType: "image/webp",
    },
    ...overrides,
  };
}

function auditFixture(jobs) {
  return auditPreviewAssets({
    prisma: { assetPreviewJob: { findMany: async () => jobs } },
    storageProvider: { inspect: async () => ({ mimeType: "image/webp" }) },
  });
}

test("preview audit accepts a V3 artifact with matching immutable composition identity", async () => {
  const result = await auditFixture([readyV3Job()]);
  assert.deepEqual(result, { audited: 1, findings: [] });
});

test("preview audit detects a V3 job whose stored composition fingerprint or output key drifted", async () => {
  const result = await auditFixture([
    readyV3Job({ renderFingerprint: "b".repeat(64) }),
    readyV3Job({ id: "job_02", outputImageAsset: { ...readyV3Job().outputImageAsset, key: "public/previews/v3/wrong.webp" } }),
  ]);

  assert.deepEqual(result.findings.map((finding) => finding.code), [
    "PREVIEW_RENDER_FINGERPRINT_MISMATCH",
    "PREVIEW_OUTPUT_KEY_MISMATCH",
  ]);
});

test("preview audit treats malformed V3 composition data as a finding", async () => {
  const result = await auditFixture([readyV3Job({ renderProfile: ["not-a-profile"] })]);
  assert.deepEqual(result.findings.map((finding) => finding.code), ["INVALID_PREVIEW_COMPOSITION"]);
});
