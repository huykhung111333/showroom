import prisma from "./prisma.js";
import { storageProvider } from "./storageProvider.js";
import { storageConfig } from "./storageProvider.js";
import { previewJobInclude, sanitizePreviewError } from "./assetPreviewService.js";
import {
  InvalidStorageKeyError,
  MissingStorageObjectError,
} from "./storageErrors.js";
import { ApiError } from "../middleware/errors.js";
import { ASSET_RULES, expectedContentTypes } from "./assetRules.js";

const VALIDATE_ALL_LIMIT = 50;
export const assetReferenceInclude = {
  modelProducts: { select: { id: true, name: true } },
  productThumbnails: { select: { id: true, name: true } },
  hdrEnvironments: { select: { id: true, name: true } },
  showroomThumbnails: { select: { id: true, name: true } },
  showroomPlacements: { select: { id: true, showroomId: true, instanceLabel: true } },
  showroomTemplates: { select: { id: true, name: true } },
  showroomTemplateThumbnails: { select: { id: true, name: true } },
  previewOutputJobs: { select: { id: true } },
  tags: { select: { tag: true } },
  ...previewJobInclude,
};

export function serializeAsset(req, asset) {
  const previewJob = asset.previewSourceJobs?.[0] ?? null;
  const previewImage = previewJob?.outputImageAsset
    ? serializePreviewImage(req, previewJob.outputImageAsset)
    : null;
  return {
    ...asset,
    sizeBytes: serializeBigInt(asset.sizeBytes),
    publicUrl: storageProvider.resolvePublicUrl(asset.key, req),
    previewJob: previewJob
      ? {
          id: previewJob.id,
          purpose: previewJob.purpose,
          status: previewJob.status,
          attemptCount: previewJob.attemptCount,
          requestedBy: previewJob.requestedBy,
          requestedAt: previewJob.requestedAt,
          startedAt: previewJob.startedAt,
          completedAt: previewJob.completedAt,
          outputImageAssetId: previewJob.outputImageAssetId,
          lastError: previewJob.lastError ? sanitizePreviewError(previewJob.lastError) : null,
        }
      : null,
    previewStatus: previewJob?.status ?? null,
    previewJobId: previewJob?.id ?? null,
    previewRequestedAt: previewJob?.requestedAt ?? null,
    previewCompletedAt: previewJob?.completedAt ?? null,
    previewError: previewJob?.lastError ? sanitizePreviewError(previewJob.lastError) : null,
    previewImageAssetId: previewJob?.outputImageAssetId ?? null,
    previewImage,
    referencedBy: [
      ...(asset.modelProducts ?? []).map((item) => ({
        type: "PRODUCT_MODEL",
        id: item.id,
        name: item.name,
      })),
      ...(asset.productThumbnails ?? []).map((item) => ({
        type: "PRODUCT_THUMBNAIL",
        id: item.id,
        name: item.name,
      })),
      ...(asset.hdrEnvironments ?? []).map((item) => ({
        type: "ENVIRONMENT_HDR",
        id: item.id,
        name: item.name,
      })),
      ...(asset.showroomThumbnails ?? []).map((item) => ({
        type: "SHOWROOM_THUMBNAIL",
        id: item.id,
        name: item.name,
      })),
      ...(asset.showroomPlacements ?? []).map((item) => ({
        type: "SHOWROOM_PLACEMENT",
        id: item.id,
        name: item.instanceLabel ?? item.showroomId,
      })),
      ...(asset.showroomTemplates ?? []).map((item) => ({
        type: "SHOWROOM_TEMPLATE_MODEL",
        id: item.id,
        name: item.name,
      })),
      ...(asset.showroomTemplateThumbnails ?? []).map((item) => ({
        type: "SHOWROOM_TEMPLATE_THUMBNAIL",
        id: item.id,
        name: item.name,
      })),
    ],
    tags: (asset.tags ?? []).map((item) => item.tag),
    modelProducts: undefined,
    productThumbnails: undefined,
    hdrEnvironments: undefined,
    showroomThumbnails: undefined,
    showroomPlacements: undefined,
    showroomTemplates: undefined,
    showroomTemplateThumbnails: undefined,
    previewSourceJobs: undefined,
    previewOutputJobs: undefined,
  };
}

export async function resolveAssetForKey(key, kind, client = prisma) {
  const normalizedKey = storageProvider.validateKey(key);
  const existing = await client.asset.findUnique({ where: { key: normalizedKey } });
  if (existing && existing.kind !== kind) {
    throw new ApiError(400, `Asset "${normalizedKey}" is ${existing.kind}, not ${kind}`);
  }
  const asset =
    existing ??
    (await client.asset.create({
      data: { key: normalizedKey, kind },
    }));
  return validateAsset(asset.id, client);
}

export async function validateAsset(assetId, client = prisma, storageKey = null) {
  const asset = await client.asset.findUnique({ where: { id: assetId } });
  if (!asset) throw new ApiError(404, "Asset not found");

  const inspectedAt = new Date();
  let update;
  try {
    const inspection = await inspectAsset(asset, storageKey ?? asset.key);
    update = {
      status: inspection.errors.length > 0 ? "INVALID" : "READY",
      mimeType: inspection.mimeType,
      sizeBytes: BigInt(inspection.sizeBytes),
      checksum: inspection.checksum,
      metadata: inspection.metadata,
      validationErrors: inspection.errors.length > 0 ? inspection.errors : null,
      lastValidatedAt: inspectedAt,
    };
  } catch (error) {
    if (error instanceof MissingStorageObjectError) {
      update = {
        status: "MISSING",
        mimeType: null,
        sizeBytes: null,
        metadata: null,
        validationErrors: [validationError("FILE_MISSING", error.message)],
        lastValidatedAt: inspectedAt,
      };
    } else if (error instanceof InvalidStorageKeyError) {
      update = {
        status: "INVALID",
        mimeType: null,
        sizeBytes: null,
        metadata: null,
        validationErrors: [validationError("INVALID_KEY", error.message)],
        lastValidatedAt: inspectedAt,
      };
    } else {
      throw error;
    }
  }
  return client.asset.update({
    where: { id: asset.id },
    data: update,
    include: assetReferenceInclude,
  });
}

export async function validateAllAssets(client = prisma) {
  const assets = await client.asset.findMany({
    orderBy: { updatedAt: "asc" },
    take: VALIDATE_ALL_LIMIT,
    select: { id: true },
  });
  const results = [];
  for (const asset of assets) {
    results.push(await validateAsset(asset.id, client));
  }
  return { limit: VALIDATE_ALL_LIMIT, validated: results };
}

export function isAssetReferenced(asset) {
  return (
    (asset.modelProducts?.length ?? 0) > 0 ||
    (asset.productThumbnails?.length ?? 0) > 0 ||
    (asset.hdrEnvironments?.length ?? 0) > 0 ||
    (asset.showroomThumbnails?.length ?? 0) > 0 ||
    (asset.showroomPlacements?.length ?? 0) > 0 ||
    (asset.showroomTemplates?.length ?? 0) > 0 ||
    (asset.showroomTemplateThumbnails?.length ?? 0) > 0 ||
    (asset.previewOutputJobs?.length ?? 0) > 0
  );
}

// Showroom galleries are JSON blobs (Showroom{Draft,PublishedConfig}.configSnapshot.gallery),
// not a Prisma relation, so they're invisible to assetReferenceInclude/isAssetReferenced above.
// Scan them directly so a gallery-referenced image can't be deleted out from under a showroom.
async function isReferencedInShowroomGalleries(assetId) {
  const [drafts, published] = await Promise.all([
    prisma.showroomDraft.findMany({ select: { configSnapshot: true } }),
    prisma.showroomPublishedConfig.findMany({ select: { configSnapshot: true } }),
  ]);
  return [...drafts, ...published].some(({ configSnapshot }) => {
    const gallery = Array.isArray(configSnapshot?.gallery) ? configSnapshot.gallery : [];
    return gallery.some((item) => item?.assetId === assetId);
  });
}

export async function assertAssetCanBeDeleted(assetId) {
  const asset = await prisma.asset.findUnique({
    where: { id: assetId },
    include: assetReferenceInclude,
  });
  if (!asset) throw new ApiError(404, "Asset not found");
  if (isAssetReferenced(asset) || (asset.kind === "IMAGE" && await isReferencedInShowroomGalleries(assetId))) {
    throw new ApiError(409, "Referenced assets cannot be deleted");
  }
  return asset;
}

export async function deleteInvalidAssets(client = prisma) {
  const candidates = await client.asset.findMany({
    where: { status: { in: ["INVALID", "MISSING"] } },
    include: assetReferenceInclude,
  });

  const deletable = candidates.filter((a) => !isAssetReferenced(a));

  for (const asset of deletable) {
    if (storageProvider.deleteObject) {
      const uploadKey = asset.metadata?.upload?.uploadKey;
      if (uploadKey) {
        try { await storageProvider.deleteObject(uploadKey); } catch {}
      }
      try { await storageProvider.deleteObject(asset.key); } catch {}
    }
    await client.asset.delete({ where: { id: asset.id } });
  }

  return { deleted: deletable.length, skipped: candidates.length - deletable.length };
}

export function assertReadyAsset(asset, kind, label) {
  if (!asset) return `${label} must reference an asset record`;
  if (asset.kind !== kind) return `${label} must reference a ${kind} asset`;
  if (asset.status !== "READY") return `${label} asset must be READY (currently ${asset.status})`;
  if (Array.isArray(asset.validationErrors) && asset.validationErrors.length > 0) {
    return `${label} asset has unresolved validation errors`;
  }
  return null;
}

async function inspectAsset(asset, storageKey) {
  const details = await storageProvider.inspect(storageKey);
  const errors = [];
  const rules = ASSET_RULES[asset.kind];
  if (rules.extensions && !rules.extensions.includes(details.extension)) {
    errors.push(
      validationError(
        "EXTENSION_NOT_ALLOWED",
        `${asset.kind} assets must use: ${rules.extensions.join(", ")}`,
      ),
    );
  }
  if (details.sizeBytes <= 0) {
    errors.push(validationError("FILE_EMPTY", "Asset file must not be empty"));
  }
  if (details.sizeBytes > storageConfig.maxBytesByKind[asset.kind]) {
    errors.push(validationError("FILE_TOO_LARGE", `${asset.kind} asset exceeds the configured size limit`));
  }
  const expectedTypes = expectedContentTypes(asset.kind, details.extension);
  if (expectedTypes && !expectedTypes.includes(details.mimeType)) {
    errors.push(validationError("CONTENT_TYPE_NOT_ALLOWED", `Content-Type is not allowed for ${details.extension}`));
  }
  const validateHeader =
    asset.kind === "MODEL"
      ? validateModelHeader
      : asset.kind === "HDR"
        ? validateHdrHeader
        : asset.kind === "IMAGE"
          ? validateImageHeader
          : null;
  if (validateHeader && details.sizeBytes > 0) {
    const header = await storageProvider.readHeader(storageKey, 128);
    errors.push(...validateHeader(header, details.extension, details.sizeBytes));
  }
  return {
    ...details,
    metadata: {
      ...(asset.metadata && typeof asset.metadata === "object" ? asset.metadata : {}),
      extension: details.extension,
      ...(details.etag ? { etag: details.etag } : {}),
    },
    errors,
  };
}

function validateModelHeader(header, extension, sizeBytes) {
  if (extension !== ".glb") return [];
  if (header.length < 12 || header.subarray(0, 4).toString("ascii") !== "glTF") {
    return [validationError("INVALID_GLB_HEADER", "GLB file must start with a complete glTF header")];
  }
  const errors = [];
  if (header.readUInt32LE(4) !== 2) {
    errors.push(validationError("UNSUPPORTED_GLTF_VERSION", "GLB must use glTF version 2"));
  }
  if (header.readUInt32LE(8) !== sizeBytes) {
    errors.push(validationError("GLB_LENGTH_MISMATCH", "GLB declared length must match actual size"));
  }
  return errors;
}

function validateHdrHeader(header) {
  const text = header.toString("ascii");
  return text.startsWith("#?RADIANCE") || text.startsWith("#?RGBE")
    ? []
    : [validationError("INVALID_HDR_HEADER", "HDR file must start with a Radiance/RGBE header")];
}

function validateImageHeader(header, extension) {
  const valid =
    (extension === ".png" &&
      header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
    ([".jpg", ".jpeg"].includes(extension) && header[0] === 0xff && header[1] === 0xd8) ||
    (extension === ".webp" &&
      header.subarray(0, 4).toString("ascii") === "RIFF" &&
      header.subarray(8, 12).toString("ascii") === "WEBP");
  return valid
    ? []
    : [validationError("INVALID_IMAGE_HEADER", `File header does not match ${extension}`)];
}

function validationError(code, message) {
  return { code, message };
}

function serializeBigInt(value) {
  if (value == null) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value.toString();
}

function serializePreviewImage(req, asset) {
  return {
    ...asset,
    sizeBytes: serializeBigInt(asset.sizeBytes),
    publicUrl: storageProvider.resolvePublicUrl(asset.key, req),
  };
}
