import assert from "node:assert/strict";
import { test } from "node:test";
import {
  processPreviewArtifactCleanupBatch,
  previewCleanupAssetQuery,
  runPreviewCleanup,
} from "../src/lib/previewCleanupQuery.js";

test("preview cleanup excludes assets referenced by a Showroom thumbnail", () => {
  const query = previewCleanupAssetQuery();

  assert.deepEqual(query.where.showroomThumbnails, { none: {} });
  assert.deepEqual(query.include.showroomThumbnails, { select: { id: true } });
});

test("preview cleanup excludes assets retained by a Showroom preview job", () => {
  const query = previewCleanupAssetQuery();

  assert.deepEqual(query.where.showroomPreviewOutputJobs, { none: {} });
  assert.deepEqual(query.include.showroomPreviewOutputJobs, { select: { id: true } });
});

test("preview cleanup dry-run reports candidates without deleting storage or database rows", async () => {
  const calls = [];
  const result = await runPreviewCleanup({
    prisma: {
      asset: {
        findMany: async () => [{ id: "preview-1", key: "public/previews/preview-1.png" }],
        delete: async (args) => calls.push(["database", args]),
      },
    },
    storageProvider: {
      deleteObject: async (key) => calls.push(["storage", key]),
    },
    dryRun: true,
    getExtraReferences: async () => new Map(),
  });

  assert.deepEqual(result, {
    candidateAssetIds: ["preview-1"],
    candidateKeys: ["public/previews/preview-1.png"],
    deleted: 0,
  });
  assert.deepEqual(calls, []);
});

test("preview cleanup transactionally unlinks the orphan before deleting its R2 object", async () => {
  const calls = [];
  const cleanupRows = [];
  const tx = {
    asset: {
      findFirst: async () => ({ id: "preview-1", key: "public/previews/preview-1.png", checksum: "sha256:preview" }),
      delete: async (args) => calls.push(["database", args]),
    },
    previewArtifactCleanup: {
      upsert: async (args) => { cleanupRows.push(args.create); },
    },
  };
  const prisma = {
    asset: { findMany: async () => [{ id: "preview-1", key: "public/previews/preview-1.png" }] },
    $transaction: async (callback) => callback(tx),
    previewArtifactCleanup: {
      findMany: async () => cleanupRows.map((row, index) => ({ id: `cleanup-${index}`, ...row, attempts: 0 })),
      deleteMany: async (args) => {
        calls.push(["cleanup", args]);
        cleanupRows.splice(0, cleanupRows.length);
      },
      updateMany: async () => { throw new Error("cleanup retry should not be needed"); },
    },
  };

  const result = await runPreviewCleanup({
    prisma,
    storageProvider: { deleteObject: async (key) => calls.push(["storage", key]) },
    dryRun: false,
    getExtraReferences: async () => new Map(),
  });

  assert.equal(result.deleted, 1);
  assert.deepEqual(calls.map(([kind]) => kind), ["database", "storage", "cleanup"]);
  assert.equal(cleanupRows.length, 0);
});

test("preview cleanup retains a durable tombstone when object deletion fails", async () => {
  const cleanupRows = [{
    id: "cleanup-1",
    objectKey: "public/previews/preview-1.png",
    attempts: 0,
  }];
  const result = await processPreviewArtifactCleanupBatch({
    prisma: {
      previewArtifactCleanup: {
        findMany: async () => cleanupRows,
        deleteMany: async () => { throw new Error("must not remove failed tombstone"); },
        updateMany: async (args) => {
          cleanupRows[0] = {
            ...cleanupRows[0],
            ...args.data,
            attempts: cleanupRows[0].attempts + args.data.attempts.increment,
          };
        },
      },
    },
    storageProvider: { deleteObject: async () => { throw new Error("storage unavailable"); } },
  });

  assert.deepEqual(result, { attempted: 1, deleted: 0, pending: 1 });
  assert.equal(cleanupRows[0].attempts, 1);
  assert.equal(cleanupRows[0].lastErrorCode, "STORAGE_DELETE_FAILED");
});

test("preview cleanup skips a candidate that gained a reference before its transactional claim", async () => {
  let cleanupQueued = false;
  const result = await runPreviewCleanup({
    prisma: {
      asset: { findMany: async () => [{ id: "preview-1", key: "public/previews/preview-1.png" }] },
      $transaction: async (callback) => callback({
        asset: { findFirst: async () => null, delete: async () => { throw new Error("must not delete"); } },
        previewArtifactCleanup: { upsert: async () => { cleanupQueued = true; } },
      }),
      previewArtifactCleanup: {
        findMany: async () => [],
        deleteMany: async () => {},
        updateMany: async () => {},
      },
    },
    storageProvider: { deleteObject: async () => { throw new Error("must not delete"); } },
    dryRun: false,
    getExtraReferences: async () => new Map(),
  });

  assert.equal(cleanupQueued, false);
  assert.equal(result.deleted, 0);
});

test("preview cleanup drains an existing tombstone even if candidate reference scanning fails", async () => {
  const calls = [];
  const prisma = {
    asset: { findMany: async () => [] },
    previewArtifactCleanup: {
      findMany: async () => [{ id: "cleanup-1", objectKey: "public/previews/old.webp", attempts: 0 }],
      deleteMany: async () => calls.push("tombstone"),
      updateMany: async () => { throw new Error("must not retry"); },
    },
  };

  await assert.rejects(
    runPreviewCleanup({
      prisma,
      storageProvider: { deleteObject: async () => calls.push("storage") },
      dryRun: false,
      getExtraReferences: async () => { throw Object.assign(new Error("scan incomplete"), { details: { code: "ASSET_REFERENCE_SCAN_INCOMPLETE" } }); },
    }),
    /scan incomplete/,
  );

  assert.deepEqual(calls, ["storage", "tombstone"]);
});
