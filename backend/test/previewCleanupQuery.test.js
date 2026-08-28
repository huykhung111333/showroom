import assert from "node:assert/strict";
import { test } from "node:test";
import {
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
  });

  assert.deepEqual(result, {
    candidateAssetIds: ["preview-1"],
    candidateKeys: ["public/previews/preview-1.png"],
    deleted: 0,
  });
  assert.deepEqual(calls, []);
});

test("preview cleanup preserves the database record when storage deletion fails", async () => {
  const calls = [];

  await assert.rejects(
    runPreviewCleanup({
      prisma: {
        asset: {
          findMany: async () => [{ id: "preview-1", key: "public/previews/preview-1.png" }],
          delete: async (args) => calls.push(["database", args]),
        },
      },
      storageProvider: {
        capabilities: { safePreviewArtifactDelete: true },
        deleteObject: async () => { throw new Error("storage unavailable"); },
      },
    }),
    /storage unavailable/,
  );

  assert.deepEqual(calls, []);
});

test("preview cleanup refuses destructive apply without a safe storage-delete capability", async () => {
  const calls = [];

  await assert.rejects(
    runPreviewCleanup({
      prisma: {
        asset: {
          findMany: async () => [{ id: "preview-1", key: "public/previews/preview-1.png" }],
          delete: async (args) => calls.push(["database", args]),
        },
      },
      storageProvider: {
        capabilities: { safePreviewArtifactDelete: false },
        deleteObject: async (key) => calls.push(["storage", key]),
      },
    }),
    /safe storage delete capability/,
  );

  assert.deepEqual(calls, []);
});
