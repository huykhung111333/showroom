import assert from "node:assert/strict";
import test from "node:test";

import {
  PREVIEW_RENDERER_VERSION,
  backfillPrimaryPreviewJobs,
  enqueuePrimaryPreviewJob,
  enqueuePreviewV2Job,
  enqueueAutomaticPreviewJob,
  getPreviewImageKey,
  getPreviewQueueName,
  sanitizePreviewError,
} from "../src/lib/assetPreviewService.js";
import {
  createAssetPreviewRenderProfile,
  getAssetPreviewCompositionFingerprint,
} from "../src/lib/assetPreviewComposition.js";

const SHA_A = "a".repeat(64);

test("V3 preview keys bind the source and composition policies immutably", () => {
  const profile = createAssetPreviewRenderProfile();
  const compositionFingerprint = getAssetPreviewCompositionFingerprint(profile);
  assert.equal(PREVIEW_RENDERER_VERSION, "preview-v3");
  assert.equal(
    getPreviewImageKey({ id: "asset_01", kind: "MODEL", contentSha256: SHA_A, rendererVersion: PREVIEW_RENDERER_VERSION, renderProfile: profile }),
    `public/previews/v3/asset_01/${SHA_A}/preview-v3/${compositionFingerprint}.webp`,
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

test("V3 enqueue persists a composition profile and dispatches its fingerprint", async () => {
  let upsertInput = null;
  let queueInput = null;
  const sourceAsset = { id: "asset_01", kind: "MODEL", status: "READY", contentSha256: SHA_A };
  const job = await enqueuePreviewV2Job(sourceAsset, {
    requestedBy: "test",
    client: {
      assetPreviewJob: {
        findUnique: async () => null,
        upsert: async (input) => {
          upsertInput = input;
          return { id: "job_01", generation: 1, ...input.create };
        },
      },
    },
    enqueue: async (input) => { queueInput = input; },
  });

  assert.equal(job.rendererVersion, PREVIEW_RENDERER_VERSION);
  assert.equal(upsertInput.create.renderProfile.version, "asset-preview-composition-v1");
  assert.match(upsertInput.create.renderFingerprint, /^[a-f0-9]{64}$/);
  assert.equal(queueInput.renderFingerprint, upsertInput.create.renderFingerprint);
});

test("V3 enqueue preserves an explicitly selected admin composition profile", async () => {
  let upsertInput = null;
  const sourceAsset = { id: "asset_02", kind: "MODEL", status: "READY", contentSha256: SHA_A };
  await enqueuePreviewV2Job(sourceAsset, {
    requestedBy: "manual-regenerate",
    renderProfile: { camera: { mode: "THREE_QUARTER_RIGHT" }, background: { mode: "STUDIO_LIGHT" } },
    client: {
      assetPreviewJob: {
        findUnique: async () => null,
        upsert: async (input) => {
          upsertInput = input;
          return { id: "job_02", generation: 1, ...input.create };
        },
      },
    },
    enqueue: async () => {},
  });

  assert.deepEqual(upsertInput.create.renderProfile.camera, { mode: "THREE_QUARTER_RIGHT" });
  assert.deepEqual(upsertInput.create.renderProfile.background, { mode: "STUDIO_LIGHT" });
  assert.equal(
    upsertInput.create.renderFingerprint,
    getAssetPreviewCompositionFingerprint(upsertInput.create.renderProfile),
  );
});

test("V1 refuses an override instead of silently ignoring it", async () => {
  const original = process.env.PREVIEW_V2_ENABLED;
  process.env.PREVIEW_V2_ENABLED = "false";
  try {
    await assert.rejects(
      () => enqueuePrimaryPreviewJob(
        { id: "asset_03", kind: "MODEL", status: "READY", contentSha256: SHA_A },
        "manual-regenerate",
        { assetPreviewJob: { upsert: async () => { throw new Error("should not write"); } } },
        { renderProfile: { background: { mode: "STUDIO_DARK" } } },
      ),
      (error) => error.status === 409 && /require Preview Worker V2/i.test(error.message),
    );
  } finally {
    if (original === undefined) delete process.env.PREVIEW_V2_ENABLED;
    else process.env.PREVIEW_V2_ENABLED = original;
  }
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
