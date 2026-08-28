export function previewCleanupAssetQuery() {
  return {
    where: {
      kind: "IMAGE",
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

export async function runPreviewCleanup({ prisma, storageProvider, dryRun = false }) {
  const candidates = await prisma.asset.findMany(previewCleanupAssetQuery());
  const candidateAssetIds = candidates.map((asset) => asset.id);
  const candidateKeys = candidates.map((asset) => asset.key);

  if (dryRun) {
    return { candidateAssetIds, candidateKeys, deleted: 0 };
  }

  if (storageProvider.capabilities?.safePreviewArtifactDelete !== true) {
    throw new Error("Preview cleanup requires a safe storage delete capability");
  }

  let deleted = 0;
  for (const asset of candidates) {
    if (typeof storageProvider.deleteObject !== "function") {
      throw new Error("Preview cleanup requires a storage delete capability");
    }
    await storageProvider.deleteObject(asset.key);
    await prisma.asset.delete({ where: { id: asset.id } });
    deleted += 1;
  }

  return { candidateAssetIds, candidateKeys, deleted };
}
