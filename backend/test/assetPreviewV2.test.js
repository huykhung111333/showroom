import assert from "node:assert/strict";
import test from "node:test";

import {
  PREVIEW_RENDERER_VERSION,
  backfillPrimaryPreviewJobs,
  enqueueAutomaticPreviewJob,
  getPreviewImageKey,
  getPreviewQueueName,
  sanitizePreviewError,
} from "../src/lib/assetPreviewService.js";

const SHA_A = "a".repeat(64);

test("V2 preview keys are immutable, safe relative WebP paths", () => {
  assert.equal(PREVIEW_RENDERER_VERSION, "preview-v2");
  assert.equal(
    getPreviewImageKey({ id: "asset_01", kind: "MODEL", contentSha256: SHA_A }),
    `public/previews/v2/asset_01/${SHA_A}/preview-v2.webp`,
  );
  assert.throws(
    () => getPreviewImageKey({ id: "../escape", kind: "MODEL", contentSha256: SHA_A }),
    /safe asset id/i,
  );
  assert.throws(
    () => getPreviewImageKey({ id: "asset_01", kind: "MODEL", contentSha256: "not-a-sha" }),
    /SHA-256/i,
  );
});

test("V2 dispatch keeps interactive work ahead of backfill", () => {
  assert.equal(getPreviewQueueName("AUTO"), "asset-preview-interactive");
  assert.equal(getPreviewQueueName("MANUAL"), "asset-preview-interactive");
  assert.equal(getPreviewQueueName("BACKFILL"), "asset-preview-backfill");
});

test("V2 backfill excludes legacy READY assets without a source fingerprint", async () => {
  const queuedAssetIds = [];
  let candidatesWhere = null;
  let missingFingerprintWhere = null;

  const result = await backfillPrimaryPreviewJobs({ limit: 5 }, {
    asset: {
      findMany: async ({ where }) => {
        candidatesWhere = where;
        return [{ id: "hashed-hdr", kind: "HDR", status: "READY", contentSha256: SHA_A }];
      },
      count: async ({ where }) => {
        missingFingerprintWhere = where;
        return 2;
      },
    },
  }, {
    previewV2Enabled: true,
    enqueue: async (asset) => { queuedAssetIds.push(asset.id); },
  });

  assert.deepEqual(queuedAssetIds, ["hashed-hdr"]);
  assert.deepEqual(candidatesWhere.contentSha256, { not: null });
  assert.equal(missingFingerprintWhere.contentSha256, null);
  assert.deepEqual(result, { queued: 1, skipped: 2, skippedMissingFingerprint: 2, limit: 5 });
});

test("automatic V2 preview scheduling skips legacy sources without a fingerprint", async () => {
  const original = process.env.PREVIEW_V2_ENABLED;
  process.env.PREVIEW_V2_ENABLED = "true";
  try {
    const result = await enqueueAutomaticPreviewJob({
      id: "legacy-model",
      kind: "MODEL",
      status: "READY",
      contentSha256: null,
    }, "upload-complete");
    assert.deepEqual(result, { queued: false, skippedReason: "PREVIEW_SOURCE_FINGERPRINT_REQUIRED" });
  } finally {
    if (original === undefined) delete process.env.PREVIEW_V2_ENABLED;
    else process.env.PREVIEW_V2_ENABLED = original;
  }
});

test("preview errors expose only a fixed safe vocabulary", () => {
  assert.deepEqual(
    sanitizePreviewError({ code: "ENOENT", message: "C:\\private\\asset.glb failed" }),
    { code: "PREVIEW_GENERATION_FAILED", message: "Preview generation failed" },
  );
  assert.deepEqual(
    sanitizePreviewError({ code: "PREVIEW_TIMEOUT", message: "renderer timed out" }),
    { code: "PREVIEW_TIMEOUT", message: "Preview rendering timed out" },
  );
});
