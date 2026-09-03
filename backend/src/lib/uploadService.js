import prisma from "./prisma.js";
import { randomUUID } from "node:crypto";
import { assetReferenceInclude, serializeAsset, validateAsset } from "./assetService.js";
import { extractEtag, findPotentialDuplicateAssets } from "./assetDedup.js";
import { enqueueAutomaticPreviewJob, PREVIEWABLE_ASSET_KINDS } from "./assetPreviewService.js";
import { validateUploadDeclaration } from "./assetRules.js";
import { storageConfig, storageProvider } from "./storageProvider.js";
import { canAccessResource } from "./authz.js";
import { ApiError } from "../middleware/errors.js";
import { withAssetPresignLease } from "./assetCleanupMaintenance.js";

export function serializeUploadCapabilities() {
  const { capabilities, name } = storageProvider;
  const directUploadReason =
    !capabilities.directUpload && name === "r2" ? "R2_READ_ONLY" : null;
  return {
    provider: name,
    directUpload: capabilities.directUpload,
    directUploadReason,
    maxBytesByKind: storageConfig.maxBytesByKind,
    presignedUploadTtlSeconds: storageConfig.presignedUploadTtlSeconds,
  };
}

export async function createUpload(req, input) {
  assertDirectUpload();
  return withAssetPresignLease(prisma, {
    scope: "LEGACY_ASSET_UPLOAD",
    maxTtlSeconds: storageConfig.presignedUploadTtlSeconds,
  }, () => createUploadWithinPermit(req, input));
}

async function createUploadWithinPermit(req, input) {
  const requestedKey = storageProvider.validateKey(input.key);
  const key = input.assetId ? requestedKey : uniquifyKey(requestedKey);
  validateUploadDeclaration({
    ...input,
    key,
    maxSizeBytes: storageConfig.maxBytesByKind[input.kind],
  });

  let asset;
  if (input.assetId) {
    asset = await requireRetryableAsset(input.assetId, key, input.kind);
    if (!canAccessResource(req.actor, asset, "write")) {
      throw new ApiError(403, "Insufficient permissions");
    }
    await deleteUploadObjects(asset);
    asset = await prisma.asset.update({
      where: { id: asset.id },
      data: {
        status: "PENDING",
        mimeType: null,
        sizeBytes: null,
        checksum: null,
        validationErrors: null,
        lastValidatedAt: null,
        metadata: uploadMetadata(input, "PENDING"),
      },
      include: assetReferenceInclude,
    });
  } else {
    const organizationId = req.actor?.organizationId ?? null;
    asset = await prisma.asset.create({
      data: {
        key,
        kind: input.kind,
        status: "PENDING",
        organizationId,
        visibility: organizationId ? "ORGANIZATION" : "SYSTEM",
        createdByUserId: req.actor?.userId ?? null,
        metadata: uploadMetadata(input, "PENDING"),
        ...(input.tags?.length
          ? { tags: { createMany: { data: input.tags.map((tag) => ({ tag })), skipDuplicates: true } } }
          : {}),
      },
      include: assetReferenceInclude,
    });
  }

  try {
    const uploadKey = createUploadKey(asset.id, key);
    asset = await prisma.asset.update({
      where: { id: asset.id },
      data: { metadata: uploadMetadata(input, "PENDING", uploadKey) },
      include: assetReferenceInclude,
    });
    const upload = await storageProvider.createPresignedUpload({
      key: uploadKey,
      contentType: input.declaredContentType,
      expiresIn: storageConfig.presignedUploadTtlSeconds,
    });
    return { asset: serializeAsset(req, asset), upload };
  } catch (error) {
    await prisma.asset
      .update({
        where: { id: asset.id },
        data: {
          status: "INVALID",
          validationErrors: [{ code: "UPLOAD_PREPARATION_FAILED", message: "Upload could not be prepared" }],
          metadata: mergeUploadState(asset.metadata, "FAILED"),
        },
      })
      .catch(() => {});
    throw error;
  }
}

export async function completeUpload(req, assetId) {
  assertDirectUpload();
  const asset = await requireUploadAsset(assetId);
  if (!canAccessResource(req.actor, asset, "write")) throw new ApiError(403, "Insufficient permissions");
  const upload = asset.metadata?.upload;
  if (upload.state === "COMPLETED") return serializeCompletedUpload(req, asset);
  if (upload.state === "CANCELLED") throw new ApiError(409, "Cancelled uploads cannot be completed");
  if (asset.status !== "PENDING") throw new ApiError(409, "Upload is not pending");

  const claimed = await transitionUploadState(asset, "PENDING", "VALIDATING");
  if (!claimed) throw new ApiError(409, "Upload is already being completed or cancelled");

  let validated;
  try {
    validated = await validateAsset(asset.id, prisma, upload.uploadKey);
    if (validated.status === "READY") {
      await storageProvider.promoteObject(upload.uploadKey, validated.key);
    } else if (await storageProvider.exists(upload.uploadKey)) {
      await storageProvider.deleteObject(upload.uploadKey);
    }
  } catch (error) {
    await markUploadFailure(asset.id, asset.metadata, "UPLOAD_COMPLETION_FAILED");
    throw error;
  }
  const completed = await prisma.asset.update({
    where: { id: validated.id },
    data: {
      metadata: mergeUploadState(validated.metadata, "COMPLETED"),
    },
    include: assetReferenceInclude,
  });
  if (completed.status === "READY" && PREVIEWABLE_ASSET_KINDS.has(completed.kind)) {
    await enqueueAutomaticPreviewJob(completed, "upload-complete", prisma);
    return serializeCompletedUpload(req, await prisma.asset.findUniqueOrThrow({
      where: { id: completed.id },
      include: assetReferenceInclude,
    }));
  }
  return serializeCompletedUpload(req, completed);
}

// Every successful completeUpload branch (early COMPLETED replay, previewable
// requery, and the plain final return) funnels through this so the additive
// `duplicateCandidates` field is present and identical on repeated calls —
// completeUpload must stay idempotent. Detection is advisory and best-effort:
// a lookup failure must never fail an otherwise-valid completed upload, so it
// degrades to an empty list. Non-READY assets carry no candidates.
async function serializeCompletedUpload(req, asset, client = prisma) {
  const serialized = serializeAsset(req, asset);
  const duplicateCandidates =
    asset.status === "READY" ? await safeFindDuplicates(asset, client) : [];
  return { ...serialized, duplicateCandidates };
}

export async function safeFindDuplicates(asset, client = prisma) {
  try {
    return await findPotentialDuplicateAssets(client, {
      organizationId: asset.organizationId ?? null,
      kind: asset.kind,
      etag: extractEtag(asset),
      sizeBytes: asset.sizeBytes ?? null,
      excludeId: asset.id,
    });
  } catch {
    return [];
  }
}

export async function cancelUpload(req, assetId) {
  assertDirectUpload();
  const asset = await requireUploadAsset(assetId);
  if (!canAccessResource(req.actor, asset, "write")) throw new ApiError(403, "Insufficient permissions");
  const upload = asset.metadata?.upload;
  if (upload.state === "CANCELLED") return serializeAsset(req, asset);
  if (asset.modelProducts.length > 0 || asset.productThumbnails.length > 0) {
    throw new ApiError(409, "Referenced assets cannot be cancelled");
  }
  if (asset.status === "READY") throw new ApiError(409, "Ready assets cannot be cancelled");

  const claimed = await transitionUploadState(asset, "PENDING", "CANCELLED");
  if (!claimed) throw new ApiError(409, "Upload is already being completed or cancelled");

  try {
    await storageProvider.deleteObject(upload.uploadKey);
  } catch (error) {
    await transitionUploadState(asset, "CANCELLED", "PENDING");
    throw error;
  }
  const cancelled = await prisma.asset.update({
    where: { id: asset.id },
    data: {
      status: "MISSING",
      mimeType: null,
      sizeBytes: null,
      checksum: null,
      validationErrors: [{ code: "UPLOAD_CANCELLED", message: "Upload was cancelled" }],
      lastValidatedAt: new Date(),
      metadata: mergeUploadState(asset.metadata, "CANCELLED"),
    },
    include: assetReferenceInclude,
  });
  return serializeAsset(req, cancelled);
}

function assertDirectUpload() {
  if (!storageProvider.capabilities.directUpload) {
    throw new ApiError(409, `Direct upload is not supported by the ${storageProvider.name} provider`);
  }
}

async function requireUploadAsset(assetId) {
  const asset = await prisma.asset.findUnique({
    where: { id: assetId },
    include: assetReferenceInclude,
  });
  if (!asset) throw new ApiError(404, "Asset not found");
  if (!asset.metadata?.upload) throw new ApiError(409, "Asset was not created by the upload workflow");
  return asset;
}

async function requireRetryableAsset(assetId, key, kind) {
  const asset = await requireUploadAsset(assetId);
  if (asset.key !== key || asset.kind !== kind) {
    throw new ApiError(409, "Retry must keep the original asset key and kind");
  }
  if (!["INVALID", "MISSING"].includes(asset.status)) {
    throw new ApiError(409, "Only INVALID or MISSING uploads can be retried");
  }
  if (asset.modelProducts.length > 0 || asset.productThumbnails.length > 0) {
    throw new ApiError(409, "Referenced assets cannot be retried");
  }
  return asset;
}

function uploadMetadata(input, state, uploadKey = null) {
  return {
    ...(input.name ? { name: input.name } : {}),
    upload: {
      state,
      ...(uploadKey ? { uploadKey } : {}),
      filename: input.filename,
      declaredSizeBytes: input.declaredSizeBytes,
      declaredContentType: input.declaredContentType,
      ...(input.description ? { description: input.description } : {}),
      updatedAt: new Date().toISOString(),
    },
  };
}

function createUploadKey(assetId, finalKey) {
  return `uploads/${assetId}/${randomUUID()}/${finalKey}`;
}

async function transitionUploadState(asset, fromState, toState) {
  const metadata = mergeUploadState(asset.metadata, toState);
  const result = await prisma.asset.updateMany({
    where: {
      id: asset.id,
      status: asset.status,
      metadata: { path: ["upload", "state"], equals: fromState },
    },
    data: { metadata },
  });
  return result.count === 1;
}

async function markUploadFailure(assetId, metadata, code) {
  await prisma.asset.update({
    where: { id: assetId },
    data: {
      status: "INVALID",
      validationErrors: [{ code, message: "Upload could not be completed" }],
      metadata: mergeUploadState(metadata, "FAILED"),
    },
  });
}

async function deleteUploadObjects(asset) {
  const uploadKey = asset.metadata?.upload?.uploadKey;
  if (uploadKey) await storageProvider.deleteObject(uploadKey);
  if (await storageProvider.exists(asset.key)) await storageProvider.deleteObject(asset.key);
}

function mergeUploadState(metadata, state) {
  return {
    ...(metadata && typeof metadata === "object" ? metadata : {}),
    upload: {
      ...(metadata?.upload ?? {}),
      state,
      updatedAt: new Date().toISOString(),
    },
  };
}

function uniquifyKey(key) {
  const lastSlash = key.lastIndexOf("/");
  const dir = lastSlash >= 0 ? key.slice(0, lastSlash + 1) : "";
  const filename = lastSlash >= 0 ? key.slice(lastSlash + 1) : key;
  const lastDot = filename.lastIndexOf(".");
  const stem = lastDot >= 0 ? filename.slice(0, lastDot) : filename;
  const ext = lastDot >= 0 ? filename.slice(lastDot) : "";
  return `${dir}${stem}-${randomUUID().slice(0, 8)}${ext}`;
}
