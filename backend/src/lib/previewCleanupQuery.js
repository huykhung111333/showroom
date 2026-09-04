import { buildExtraAssetReferenceMap } from "./assetService.js";

export const PREVIEW_CLEANUP_BATCH_LIMIT = 50;

export function previewCleanupAssetQuery() {
  return {
    where: {
      kind: "IMAGE",
      deletedAt: null,
      key: { startsWith: "public/previews/" },
      previewOutputJobs: { none: {} },
      productThumbnails: { none: {} },
      showroomThumbnails: { none: {} },
      showroomTemplateThumbnails: { none: {} },
      showroomPreviewOutputJobs: { none: {} },
    },
    include: {
      previewOutputJobs: { select: { id: true } },
      productThumbnails: { select: { id: true } },
      showroomThumbnails: { select: { id: true } },
      showroomTemplateThumbnails: { select: { id: true } },
      showroomPreviewOutputJobs: { select: { id: true } },
    },
  };
}

export async function runPreviewCleanup({
  prisma,
  storageProvider,
  dryRun = false,
  limit = PREVIEW_CLEANUP_BATCH_LIMIT,
  getExtraReferences = buildExtraAssetReferenceMap,
}) {
  if (dryRun) {
    const candidates = await prisma.asset.findMany(previewCleanupAssetQuery());
    const extraReferences = await getExtraReferences(prisma);
    const unreferenced = candidates.filter((asset) => (extraReferences.get(asset.id)?.length ?? 0) === 0);
    const candidateAssetIds = unreferenced.map((asset) => asset.id);
    const candidateKeys = unreferenced.map((asset) => asset.key);
    return { candidateAssetIds, candidateKeys, deleted: 0 };
  }

  if (typeof storageProvider.deleteObject !== "function") {
    throw new Error("Preview cleanup requires a storage delete capability");
  }

  // Tombstones are already protected by the database reference fence. Drain
  // them before scanning mutable JSON snapshots so a malformed legacy snapshot
  // cannot indefinitely retain an object that no Asset can reference anymore.
  const recovered = await processPreviewArtifactCleanupBatch({ prisma, storageProvider, limit });
  const candidates = await prisma.asset.findMany(previewCleanupAssetQuery());
  const extraReferences = await getExtraReferences(prisma);
  const unreferenced = candidates.filter((asset) => (extraReferences.get(asset.id)?.length ?? 0) === 0);
  const candidateAssetIds = unreferenced.map((asset) => asset.id);
  const candidateKeys = unreferenced.map((asset) => asset.key);
  let queued = 0;
  for (const asset of unreferenced.slice(0, normalizeLimit(limit))) {
    if (await claimPreviewArtifactCleanup(asset.id, { prisma, getExtraReferences })) queued += 1;
  }

  const cleanup = await processPreviewArtifactCleanupBatch({ prisma, storageProvider, limit });
  return {
    candidateAssetIds,
    candidateKeys,
    queued,
    retained: candidateAssetIds.length - queued,
    deleted: recovered.deleted + cleanup.deleted,
    pending: cleanup.pending,
  };
}

export async function processPreviewArtifactCleanupBatch({
  prisma,
  storageProvider,
  now = () => new Date(),
  limit = PREVIEW_CLEANUP_BATCH_LIMIT,
}) {
  if (typeof storageProvider.deleteObject !== "function") {
    throw new Error("Preview cleanup requires a storage delete capability");
  }
  const rows = await prisma.previewArtifactCleanup.findMany({
    where: { nextAttemptAt: { lte: now() } },
    select: { id: true, objectKey: true, attempts: true },
    orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take: normalizeLimit(limit),
  });
  let deleted = 0;
  for (const row of rows) {
    try {
      await storageProvider.deleteObject(row.objectKey);
      await prisma.previewArtifactCleanup.deleteMany({ where: { id: row.id } });
      deleted += 1;
    } catch (error) {
      const attempts = row.attempts + 1;
      const backoffMinutes = Math.min(24 * 60, 2 ** Math.min(attempts, 10));
      await prisma.previewArtifactCleanup.updateMany({
        where: { id: row.id },
        data: {
          attempts: { increment: 1 },
          lastErrorCode: cleanupErrorCode(error),
          nextAttemptAt: new Date(now().getTime() + backoffMinutes * 60_000),
        },
      });
    }
  }
  return { attempted: rows.length, deleted, pending: rows.length - deleted };
}

async function claimPreviewArtifactCleanup(assetId, { prisma, getExtraReferences }) {
  try {
    return await runSerializable(prisma, async (tx) => {
      const asset = await tx.asset.findFirst({
        where: { AND: [{ id: assetId }, previewCleanupAssetQuery().where] },
        select: { id: true, key: true, checksum: true },
      });
      if (!asset) return false;

      // Snapshot references are JSON, so they lack a database FK. Reading them
      // in this serializable transaction makes a concurrent draft/publish write
      // either visible or retryable rather than deleting a newly referenced key.
      const extraReferences = await getExtraReferences(tx);
      if ((extraReferences.get(asset.id)?.length ?? 0) > 0) return false;

      await tx.previewArtifactCleanup.upsert({
        where: { sourceAssetId: asset.id },
        create: {
          sourceAssetId: asset.id,
          objectKey: asset.key,
          expectedChecksum: asset.checksum,
        },
        update: {},
      });
      // The database deletion is the reference fence. Foreign keys reject a
      // relational attachment that wins concurrently; after this commits no
      // valid API path can attach the asset while its R2 delete retries.
      await tx.asset.delete({ where: { id: asset.id } });
      return true;
    });
  } catch (error) {
    if (error?.code === "P2003") return false;
    throw error;
  }
}

async function runSerializable(prisma, callback) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(callback, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error?.code !== "P2034") throw error;
      lastError = error;
    }
  }
  throw lastError;
}

function normalizeLimit(limit) {
  return Math.max(1, Math.min(PREVIEW_CLEANUP_BATCH_LIMIT, Number(limit) || PREVIEW_CLEANUP_BATCH_LIMIT));
}

function cleanupErrorCode(error) {
  const code = typeof error?.code === "string" ? error.code.trim().toUpperCase() : "";
  return /^[A-Z0-9_]{1,40}$/.test(code) ? code : "STORAGE_DELETE_FAILED";
}
