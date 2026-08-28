import { ApiError } from "../middleware/errors.js";
import { storageProvider } from "./storageProvider.js";
import { releaseNoteImageAssetIds } from "../validation/releaseNoteSchemas.js";

export const releaseNoteInclude = Object.freeze({
  images: {
    orderBy: { position: "asc" },
    include: { asset: true },
  },
});

export async function assertReleaseNoteImages(client, body) {
  const imageIds = releaseNoteImageAssetIds(body);
  if (imageIds.length === 0) return [];
  const assets = await client.asset.findMany({
    where: { id: { in: imageIds }, deletedAt: null },
    select: { id: true, kind: true, status: true },
  });
  if (assets.length !== imageIds.length || assets.some((asset) => asset.kind !== "IMAGE" || asset.status !== "READY")) {
    throw new ApiError(400, "Release note images must be READY IMAGE assets");
  }
  return imageIds;
}

export async function syncReleaseNoteImages(client, releaseNoteId, body) {
  const imageIds = await assertReleaseNoteImages(client, body);
  await client.releaseNoteImage.deleteMany({ where: { releaseNoteId } });
  if (imageIds.length > 0) {
    await client.releaseNoteImage.createMany({
      data: imageIds.map((assetId, position) => ({ releaseNoteId, assetId, position })),
    });
  }
}

export function serializeAdminReleaseNote(note) {
  return {
    id: note.id,
    title: note.title,
    body: note.body,
    status: note.status,
    publishedAt: note.publishedAt,
    archivedAt: note.archivedAt,
    createdByUserId: note.createdByUserId,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    imageAssetIds: note.images?.map((image) => image.assetId) ?? [],
  };
}

export function serializePublicReleaseNote(req, note) {
  return {
    id: note.id,
    title: note.title,
    body: note.body,
    publishedAt: note.publishedAt,
    createdAt: note.createdAt,
    images: (note.images ?? []).map((image) => ({
      id: image.assetId,
      url: storageProvider.resolvePublicUrl(image.asset.key, req),
    })),
  };
}
