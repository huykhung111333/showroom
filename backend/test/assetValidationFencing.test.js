import assert from "node:assert/strict";
import { test } from "node:test";
import { validateAsset } from "../src/lib/assetService.js";
import { advanceAssetValidationRun } from "../src/lib/assetValidationRunService.js";

test("validateAsset rejects a result whose generation was superseded", async () => {
  const client = {
    asset: {
      update: async () => ({
        id: "asset-1",
        key: "../unsafe.glb",
        kind: "MODEL",
        validationGeneration: 1,
      }),
      updateMany: async () => ({ count: 0 }),
    },
  };

  await assert.rejects(
    () => validateAsset("asset-1", client),
    (error) => error.status === 409 && error.details?.code === "ASSET_VALIDATION_SUPERSEDED",
  );
});

test("a reclaimed validation result cannot be finalized by its stale claim", async () => {
  let claimedToken = null;
  const run = {
    id: "run-1",
    status: "RUNNING",
    snapshotAt: new Date("2026-08-04T00:00:00Z"),
    total: 1,
  };
  const client = {
    assetValidationRun: {
      findUnique: async () => run,
      updateMany: async () => ({ count: 0 }),
    },
    assetValidationResult: {
      async updateMany({ where, data }) {
        if (data.status === "PENDING") return { count: 0 };
        if (data.status === "PROCESSING") {
          claimedToken = data.claimToken;
          return { count: 1 };
        }
        if (["SUCCEEDED", "FAILED"].includes(data.status)) {
          assert.equal(where.claimToken, claimedToken);
          return { count: 0 };
        }
        throw new Error("unexpected update");
      },
      findMany: async () => [{ id: "result-1", assetId: "asset-1", status: "PENDING" }],
      groupBy: async () => [{ status: "PROCESSING", _count: { _all: 1 } }],
    },
  };

  const result = await advanceAssetValidationRun({
    runId: run.id,
    client,
    validate: async () => ({ id: "asset-1" }),
    now: () => new Date("2026-08-04T01:00:00Z"),
  });

  assert.ok(claimedToken);
  assert.equal(result.batch.processed, 0);
  assert.deepEqual(result.validatedAssets, []);
  assert.equal(result.complete, false);
});
