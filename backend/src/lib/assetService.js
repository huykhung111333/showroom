import prisma from "./prisma.js";
import { isPublicVerificationFresh, verifyPublicAsset } from "./assetPublicVerifier.js";
import { storageProvider } from "./storageProvider.js";
import { storageConfig } from "./storageProvider.js";
import {
  enqueueAutomaticPreviewJob,
  isPreviewV2Enabled,
  previewJobInclude,
  sanitizePreviewError,
} from "./assetPreviewService.js";
import {
  InvalidStorageKeyError,
  MissingStorageObjectError,
} from "./storageErrors.js";
import { ApiError } from "../middleware/errors.js";
import {
  ASSET_RULES,
  expectedContentTypes,
  isAssetStorageKeyAllowed,
  isSystemPreviewArtifactKey,
} from "./assetRules.js";
import { evaluateModelComplexity, inspectModelComplexity } from "./modelComplexity.js";
import { enqueueAssetDerivativeJobs } from "./assetDerivativeService.js";
import { logger } from "./logger.js";
import { collectGltfDependencyKeys } from "./previewWorkspace.js";
import {
  PRODUCT_CONFIG_SCHEMA_VERSION,
  SHOWROOM_CONFIG_SCHEMA_VERSION,
} from "./configSnapshotVersioning.js";

const VALIDATE_ALL_LIMIT = 50;
export const ASSET_REFERENCE_SHAPE_MATRIX_VERSION = 4;
export const ASSET_REFERENCE_SHAPES = Object.freeze([
  "relational-asset-ids",
  "showroom-snapshot-placements",
  "snapshot-thumbnails",
  "product-snapshot-modelAssetId",
  "gallery-assetId-imageAssetId-key-url-publicUrl-thumbnailUrl",
  "product-preset-thumbnail",
  "product-hotspot-media-key",
  "preview-source-output-jobs",
  "showroom-preview-output-jobs",
  "derivative-source-selected-artifact-jobs",
  "legacy-product-modelUrl",
  "legacy-environment-hdrUrl",
  "showroom-environment-hdr-key-url",
]);
export const assetReferenceInclude = {
  modelProducts: { select: { id: true, name: true } },
  productThumbnails: { select: { id: true, name: true } },
  hdrEnvironments: { select: { id: true, name: true } },
  showroomThumbnails: { select: { id: true, name: true } },
  showroomPlacements: { select: { id: true, showroomId: true, instanceLabel: true } },
  showroomTemplates: { select: { id: true, name: true } },
  showroomTemplateThumbnails: { select: { id: true, name: true } },
  releaseNoteImages: { select: { id: true, releaseNote: { select: { title: true } } } },
  previewOutputJobs: { select: { id: true } },
  showroomPreviewOutputJobs: { select: { id: true, showroomId: true, status: true } },
  derivativeSourceJobs: { select: { id: true, tier: true, status: true } },
  selectedDerivativeJobs: { select: { id: true, tier: true, status: true } },
  derivativeJob: { select: { id: true, tier: true, status: true } },
  tags: { select: { tag: true } },
  ...previewJobInclude,
};

// `extraReferences` (optional) is a Map<assetId, {type,id,name}[]> from
// buildExtraAssetReferenceMap() — references that live outside the Prisma
// relations in assetReferenceInclude (JSON-embedded gallery items, and the
// relation-less ProductPreset.thumbnailAssetId). Callers that don't pass one
// (most single-asset write endpoints) just get the relation-based references,
// same as before this existed.
export function serializeAsset(req, asset, extraReferences) {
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
          mode: previewJob.mode ?? "AUTO",
          generation: previewJob.generation ?? 0,
          rendererVersion: previewJob.rendererVersion ?? "preview-v1",
          renderProfile: previewJob.renderProfile ?? null,
          attemptCount: previewJob.attemptCount,
          requestedBy: previewJob.requestedBy,
          requestedAt: previewJob.requestedAt,
          startedAt: previewJob.startedAt,
          completedAt: previewJob.completedAt,
          nextRetryAt: previewJob.nextRetryAt ?? null,
          outputImageAssetId: previewJob.outputImageAssetId,
          lastError: previewJob.lastError ? sanitizePreviewError(previewJob.lastError) : null,
        }
      : null,
    previewStatus: previewJob?.status ?? null,
    previewMode: previewJob?.mode ?? null,
    previewRefreshing: Boolean(
      previewJob?.outputImageAssetId && ["PENDING", "PROCESSING"].includes(previewJob?.status),
    ),
    previewNextRetryAt: previewJob?.nextRetryAt ?? null,
    previewGeneration: previewJob?.generation ?? null,
    previewJobId: previewJob?.id ?? null,
    previewRequestedAt: previewJob?.requestedAt ?? null,
    previewCompletedAt: previewJob?.completedAt ?? null,
    previewError: previewJob?.lastError ? sanitizePreviewError(previewJob.lastError) : null,
    previewImageAssetId: previewJob?.outputImageAssetId ?? null,
    previewImage,
    referencedBy: collectAssetReferenceEntries(asset, extraReferences),
    tags: (asset.tags ?? []).map((item) => item.tag),
    modelProducts: undefined,
    productThumbnails: undefined,
    hdrEnvironments: undefined,
    showroomThumbnails: undefined,
    showroomPlacements: undefined,
    showroomTemplates: undefined,
    showroomTemplateThumbnails: undefined,
    releaseNoteImages: undefined,
    previewSourceJobs: undefined,
    previewOutputJobs: undefined,
    showroomPreviewOutputJobs: undefined,
    derivativeSourceJobs: undefined,
    selectedDerivativeJobs: undefined,
    derivativeJob: undefined,
  };
}

export function collectAssetReferenceEntries(asset, extraReferences) {
  return [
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
      ...(asset.releaseNoteImages ?? []).map((item) => ({
        type: "RELEASE_NOTE_IMAGE",
        id: item.id,
        name: item.releaseNote?.title ?? null,
      })),
      ...(asset.previewSourceJobs ?? []).map((item) => ({
        type: "PREVIEW_SOURCE",
        id: item.id,
        name: item.purpose,
      })),
      ...(asset.showroomPreviewOutputJobs ?? []).map((item) => ({
        type: "SHOWROOM_PREVIEW_OUTPUT",
        id: item.id,
        name: item.showroomId,
      })),
      ...(asset.derivativeSourceJobs ?? []).map((item) => ({
        type: "DERIVATIVE_SOURCE",
        id: item.id,
        name: item.tier,
      })),
      ...(asset.selectedDerivativeJobs ?? []).map((item) => ({
        type: "DERIVATIVE_SELECTED_OUTPUT",
        id: item.id,
        name: item.tier,
      })),
      ...(asset.derivativeJob ? [{
        type: "DERIVATIVE_ARTIFACT",
        id: asset.derivativeJob.id,
        name: asset.derivativeJob.tier,
      }] : []),
      ...(extraReferences?.get(asset.id) ?? []),
    ]
      .filter((reference) => reference?.type && reference?.id)
      .sort((left, right) => left.type.localeCompare(right.type) || left.id.localeCompare(right.id));
}

export async function resolveAssetForKey(key, kind, client = prisma, { allowSystemPreviewArtifact = false } = {}) {
  const normalizedKey = storageProvider.validateKey(key);
  if (!isAssetStorageKeyAllowed(normalizedKey)
    && !(allowSystemPreviewArtifact && isSystemPreviewArtifactKey(normalizedKey))) {
    throw new ApiError(400, "Asset key uses a reserved non-Asset namespace");
  }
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
  let asset;
  try {
    asset = await client.asset.update({
      where: { id: assetId },
      data: { validationGeneration: { increment: 1 } },
    });
  } catch (error) {
    if (error?.code === "P2025") throw new ApiError(404, "Asset not found");
    throw error;
  }
  const validationGeneration = asset.validationGeneration;

  const inspectedAt = new Date();
  let update;
  try {
    const inspection = await inspectAssetCandidate(asset, storageKey ?? asset.key);
    update = {
      status: inspection.errors.length > 0 ? "INVALID" : "READY",
      mimeType: inspection.mimeType,
      sizeBytes: BigInt(inspection.sizeBytes),
      checksum: inspection.checksum,
      contentSha256: inspection.errors.length === 0 ? inspection.contentSha256 ?? null : null,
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
        contentSha256: null,
        metadata: null,
        validationErrors: [validationError("FILE_MISSING", error.message)],
        lastValidatedAt: inspectedAt,
      };
    } else if (error instanceof InvalidStorageKeyError) {
      update = {
        status: "INVALID",
        mimeType: null,
        sizeBytes: null,
        contentSha256: null,
        metadata: null,
        validationErrors: [validationError("INVALID_KEY", error.message)],
        lastValidatedAt: inspectedAt,
      };
    } else {
      throw error;
    }
  }
  const committed = await client.asset.updateMany({
    where: { id: asset.id, validationGeneration },
    data: update,
  });
  if (committed.count !== 1) {
    throw new ApiError(409, "Asset validation was superseded", { code: "ASSET_VALIDATION_SUPERSEDED" });
  }
  const validated = await client.asset.findUniqueOrThrow({
    where: { id: asset.id },
    include: assetReferenceInclude,
  });
  if (
    process.env.ASSET_DERIVATIVE_ENQUEUE_ENABLED === "true" &&
    validated.kind === "MODEL" &&
    validated.status === "READY" &&
    validated.contentSha256 &&
    !validated.derivativeJobId
  ) {
    try {
      await enqueueAssetDerivativeJobs({
        sourceAsset: validated,
        requestedBy: validated.createdByUserId ?? "asset-validation",
        client,
      });
    } catch (error) {
      logger.warn({
        event: "asset_derivative_enqueue_failed",
        assetId: validated.id,
        errorCode: error?.details?.code ?? error?.code ?? "DERIVATIVE_ENQUEUE_FAILED",
      }, "asset derivative enqueue failed after validation");
    }
  }
  if (isPreviewV2Enabled() && ["MODEL", "HDR"].includes(validated.kind) && validated.status === "READY") {
    await enqueueAutomaticPreviewJob(validated, "asset-validation", client);
  }
  // Local/test validation must remain offline. Production/staging validates the
  // visitor-facing Worker URL separately from the storage-provider inspection.
  if (!storageConfig.publicVerification.verifyOnValidate) return validated;
  const publicResult = await verifyPublicAsset(validated, {
    resolvePublicUrl: storageProvider.resolvePublicUrl,
    timeoutMs: storageConfig.publicVerification.timeoutMs,
  });
  const publicCommitted = await client.asset.updateMany({
    where: { id: validated.id, validationGeneration },
    data: {
      publicAvailability: publicResult.availability,
      lastPublicVerifiedAt: new Date(),
      publicEtag: publicResult.etag,
      publicVerificationError: publicResult.error,
    },
  });
  if (publicCommitted.count !== 1) {
    throw new ApiError(409, "Asset validation was superseded", { code: "ASSET_VALIDATION_SUPERSEDED" });
  }
  return client.asset.findUniqueOrThrow({
    where: { id: validated.id },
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
    (asset.releaseNoteImages?.length ?? 0) > 0 ||
    (asset.previewSourceJobs?.length ?? 0) > 0 ||
    (asset.previewOutputJobs?.length ?? 0) > 0 ||
    (asset.showroomPreviewOutputJobs?.length ?? 0) > 0 ||
    (asset.derivativeSourceJobs?.length ?? 0) > 0 ||
    (asset.selectedDerivativeJobs?.length ?? 0) > 0 ||
    Boolean(asset.derivativeJob)
  );
}

// Some references live outside assetReferenceInclude/isAssetReferenced:
//   - Showroom/Product galleries, draft thumbnails, and draft/published
//     Showroom placements are JSON blobs
//     ({Showroom,Product}{Draft,PublishedConfig}.configSnapshot.{gallery,
//     thumbnailAssetId}), not a Prisma relation. The published thumbnail is
//     also mirrored onto a real relation (showroomThumbnails/
//     productThumbnails in assetReferenceInclude), but a *draft-only*
//     thumbnail — captured and saved but not yet published — only exists in
//     this JSON, so it must be scanned here too or it looks unreferenced.
//   - ProductPreset.thumbnailAssetId is a bare String column with no
//     @relation, so it's invisible to assetReferenceInclude too.
// Built once per request (not per asset) — a single caller wanting an answer
// for just one assetId still has to read every draft/published row, since
// nothing here is indexable by assetId at the DB level (JSON containment
// query would need raw SQL this codebase doesn't otherwise use), so batching
// is free for a list and just as cheap as a single targeted scan otherwise.
export async function buildExtraAssetReferenceMap(client = prisma, {
  maxRows = null,
  maxJsonBytes = null,
  maxJsonRowBytes = null,
} = {}) {
  const boundedTake = Number.isInteger(maxRows) && maxRows > 0 ? maxRows + 1 : undefined;
  const [showroomDrafts, showroomPublished, productDrafts, productPublished, presets, products, environments, showrooms, assets] = await Promise.all([
    client.showroomDraft.findMany({ select: { configSnapshot: true, showroom: { select: { id: true, name: true } } }, take: boundedTake }),
    client.showroomPublishedConfig.findMany({ select: { configSnapshot: true, showroom: { select: { id: true, name: true } } }, take: boundedTake }),
    client.productDraft.findMany({ select: { configSnapshot: true, product: { select: { id: true, name: true } } }, take: boundedTake }),
    client.productPublishedConfig.findMany({ select: { configSnapshot: true, product: { select: { id: true, name: true } } }, take: boundedTake }),
    client.productPreset.findMany({ where: { thumbnailAssetId: { not: null } }, select: { id: true, name: true, thumbnailAssetId: true }, take: boundedTake }),
    client.product.findMany({ select: { id: true, name: true, modelUrl: true, modelAssetId: true }, take: boundedTake }),
    client.environment.findMany({ select: { id: true, name: true, hdrUrl: true, hdrAssetId: true }, take: boundedTake }),
    client.showroom.findMany({ select: { id: true, name: true, environmentConfig: true }, take: boundedTake }),
    client.asset.findMany({ select: { id: true, key: true }, take: boundedTake }),
  ]);

  if (boundedTake && [showroomDrafts, showroomPublished, productDrafts, productPublished, presets, products, environments, showrooms, assets]
    .some((rows) => rows.length > maxRows)) failReferenceScan();

  enforceSnapshotByteLimits(
    [showroomDrafts, showroomPublished, productDrafts, productPublished],
    { maxJsonBytes, maxJsonRowBytes },
  );

  assertSnapshotRowsSupported(showroomDrafts, "showroom");
  assertSnapshotRowsSupported(showroomPublished, "showroom");
  assertSnapshotRowsSupported(productDrafts, "product");
  assertSnapshotRowsSupported(productPublished, "product");

  const map = new Map();
  const assetIdByKey = new Map(assets.map((asset) => [asset.key, asset.id]));
  const assetIdByPublicUrl = new Map();
  for (const asset of assets) {
    try {
      const publicUrl = canonicalPublicUrl(storageProvider.resolvePublicUrl(asset.key));
      if (publicUrl) assetIdByPublicUrl.set(publicUrl, asset.id);
    } catch {
      // A local provider without a configured public base needs an HTTP request
      // to resolve URLs. Exact safe keys remain fully covered in that mode.
    }
  }
  function add(assetId, ref) {
    const list = map.get(assetId) ?? [];
    if (!list.some((existing) => existing.type === ref.type && existing.id === ref.id)) list.push(ref);
    map.set(assetId, list);
  }
  function addByLocator(value, ref) {
    if (typeof value !== "string" || !value.trim()) return;
    let assetId = null;
    try {
      assetId = assetIdByKey.get(storageProvider.validateKey(value));
    } catch {
      assetId = assetIdByPublicUrl.get(canonicalPublicUrl(value));
    }
    if (assetId) add(assetId, ref);
  }
  function addGalleryRefs(rows, type) {
    for (const row of rows) {
      const related = row.showroom ?? row.product;
      if (!related) continue;
      const gallery = Array.isArray(row.configSnapshot?.gallery) ? row.configSnapshot.gallery : [];
      for (const item of gallery) {
        const ref = { type, id: related.id, name: related.name };
        const assetId = item?.assetId ?? item?.imageAssetId;
        if (assetId) add(assetId, ref);
        for (const locator of [item?.key, item?.url, item?.publicUrl, item?.thumbnailUrl]) {
          addByLocator(locator, ref);
        }
      }
    }
  }
  function addThumbnailRefs(rows, type) {
    for (const row of rows) {
      const related = row.showroom ?? row.product;
      if (!related) continue;
      const thumbnailAssetId = row.configSnapshot?.thumbnailAssetId;
      if (thumbnailAssetId) add(thumbnailAssetId, { type, id: related.id, name: related.name });
    }
  }
  function addProductModelRefs(rows) {
    for (const row of rows) {
      const related = row.product;
      if (!related) continue;
      const modelAssetId = row.configSnapshot?.modelAssetId;
      if (modelAssetId) {
        add(modelAssetId, { type: "PRODUCT_MODEL", id: related.id, name: related.name });
      }
    }
  }
  function addShowroomPlacementRefs(rows) {
    for (const row of rows) {
      const related = row.showroom;
      if (!related) continue;
      const placements = Array.isArray(row.configSnapshot?.placements) ? row.configSnapshot.placements : [];
      for (const placement of placements) {
        if (placement?.assetId) {
          add(placement.assetId, { type: "SHOWROOM_PLACEMENT", id: related.id, name: related.name });
        }
      }
    }
  }
  function addShowroomEnvironmentRefs(rows) {
    for (const row of rows) {
      const related = row.showroom;
      if (!related) continue;
      const config = row.configSnapshot?.environmentConfig;
      const ref = { type: "SHOWROOM_ENVIRONMENT_HDR", id: related.id, name: related.name };
      addByLocator(config?.hdrUrl, ref);
      addByLocator(config?.hdrPublicUrl, ref);
    }
  }
  addGalleryRefs(showroomDrafts, "SHOWROOM_GALLERY");
  addGalleryRefs(showroomPublished, "SHOWROOM_GALLERY");
  addGalleryRefs(productDrafts, "PRODUCT_GALLERY");
  addGalleryRefs(productPublished, "PRODUCT_GALLERY");
  addThumbnailRefs(showroomDrafts, "SHOWROOM_THUMBNAIL");
  addThumbnailRefs(showroomPublished, "SHOWROOM_THUMBNAIL");
  addThumbnailRefs(productDrafts, "PRODUCT_THUMBNAIL");
  addThumbnailRefs(productPublished, "PRODUCT_THUMBNAIL");
  addProductModelRefs(productDrafts);
  addProductModelRefs(productPublished);
  addShowroomPlacementRefs(showroomDrafts);
  addShowroomPlacementRefs(showroomPublished);
  addShowroomEnvironmentRefs(showroomDrafts);
  addShowroomEnvironmentRefs(showroomPublished);
  for (const preset of presets) {
    add(preset.thumbnailAssetId, { type: "PRODUCT_PRESET_THUMBNAIL", id: preset.id, name: preset.name });
  }

  for (const product of products) {
    if (!product.modelAssetId) {
      addByLocator(product.modelUrl, { type: "PRODUCT_MODEL", id: product.id, name: product.name });
    }
  }
  for (const environment of environments) {
    if (!environment.hdrAssetId) {
      addByLocator(environment.hdrUrl, { type: "ENVIRONMENT_HDR", id: environment.id, name: environment.name });
    }
  }
  for (const showroom of showrooms) {
    const ref = { type: "SHOWROOM_ENVIRONMENT_HDR", id: showroom.id, name: showroom.name };
    addByLocator(showroom.environmentConfig?.hdrUrl, ref);
    addByLocator(showroom.environmentConfig?.hdrPublicUrl, ref);
  }

  // Hotspot action.media.assetKey is a safe relative key, not an assetId, so
  // it has to be resolved against Asset.key before it can be added to the
  // (assetId -> refs) map above. Only keys that actually resolve matter here:
  // a key with no Asset row has nothing for this guard to protect (hotspot
  // media is allowed to reference a raw storage key with no backing Asset
  // row at all — see productReferenceAccess.js). Product-only: Showroom V2
  // placement overrides don't carry independent hotspot media of their own.
  const hotspotRows = [...productDrafts, ...productPublished];
  for (const row of hotspotRows) {
    const related = row.product;
    if (!related) continue;
    const hotspots = Array.isArray(row.configSnapshot?.hotspots) ? row.configSnapshot.hotspots : [];
    for (const hotspot of hotspots) {
      addByLocator(hotspot?.action?.media?.assetKey, {
        type: "PRODUCT_HOTSPOT_MEDIA",
        id: related.id,
        name: related.name,
      });
    }
  }

  return new Map(
    [...map.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([assetId, references]) => [
        assetId,
        [...references].sort((left, right) =>
          left.type.localeCompare(right.type) || left.id.localeCompare(right.id)),
      ]),
  );
}

function enforceSnapshotByteLimits(groups, { maxJsonBytes, maxJsonRowBytes }) {
  if (!Number.isSafeInteger(maxJsonBytes) || maxJsonBytes < 1
    || !Number.isSafeInteger(maxJsonRowBytes) || maxJsonRowBytes < 1) return;
  let total = 0;
  for (const rows of groups) {
    for (const row of rows) {
      const bytes = Buffer.byteLength(JSON.stringify(row.configSnapshot ?? null));
      if (bytes > maxJsonRowBytes) failReferenceScan();
      total += bytes;
      if (total > maxJsonBytes) failReferenceScan();
    }
  }
}

function canonicalPublicUrl(value) {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value.trim())) return null;
  try {
    const url = new URL(value.trim());
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function assertSnapshotRowsSupported(rows, kind) {
  const currentVersion = kind === "showroom"
    ? SHOWROOM_CONFIG_SCHEMA_VERSION
    : PRODUCT_CONFIG_SCHEMA_VERSION;
  for (const row of rows) {
    const snapshot = row.configSnapshot;
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) failReferenceScan();
    const version = snapshot.schemaVersion;
    if (version !== undefined && (!Number.isInteger(version) || version < 0 || version > currentVersion)) {
      failReferenceScan();
    }
    assertOptionalString(snapshot.thumbnailAssetId);
    assertOptionalObjectArray(snapshot.gallery, [
      "assetId",
      "imageAssetId",
      "key",
      "url",
      "publicUrl",
      "thumbnailUrl",
    ], { allowBlankStrings: true });
    if (kind === "showroom") {
      assertOptionalObjectArray(snapshot.placements, ["assetId"]);
      assertOptionalObject(snapshot.environmentConfig, ["hdrUrl", "hdrPublicUrl"], { allowBlankStrings: true });
    } else {
      assertOptionalString(snapshot.modelAssetId);
      assertOptionalObjectArray(snapshot.hotspots, []);
      for (const hotspot of snapshot.hotspots ?? []) {
        assertOptionalLocatorString(hotspot?.action?.media?.assetKey);
      }
    }
  }
}

function assertOptionalObjectArray(value, stringFields, { allowBlankStrings = false } = {}) {
  if (value === undefined || value === null) return;
  if (!Array.isArray(value)) failReferenceScan();
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) failReferenceScan();
    for (const field of stringFields) {
      if (allowBlankStrings) assertOptionalLocatorString(item[field]);
      else assertOptionalString(item[field]);
    }
  }
}

function assertOptionalObject(value, stringFields, { allowBlankStrings = false } = {}) {
  if (value === undefined || value === null) return;
  if (typeof value !== "object" || Array.isArray(value)) failReferenceScan();
  for (const field of stringFields) {
    if (allowBlankStrings) assertOptionalLocatorString(value[field]);
    else assertOptionalString(value[field]);
  }
}

function assertOptionalString(value) {
  if (value !== undefined && value !== null && (typeof value !== "string" || !value.trim())) {
    failReferenceScan();
  }
}

function failReferenceScan() {
  throw new ApiError(409, "Asset reference scan is incomplete", {
    code: "ASSET_REFERENCE_SCAN_INCOMPLETE",
    matrixVersion: ASSET_REFERENCE_SHAPE_MATRIX_VERSION,
  });
}

export async function assertAssetCanBeDeleted(assetId) {
  const asset = await prisma.asset.findUnique({
    where: { id: assetId },
    include: assetReferenceInclude,
  });
  if (!asset) throw new ApiError(404, "Asset not found");
  const extraReferences = await buildExtraAssetReferenceMap(prisma);
  if (isAssetReferenced(asset) || (extraReferences.get(assetId)?.length ?? 0) > 0) {
    throw new ApiError(409, "Referenced assets cannot be deleted");
  }
  return asset;
}

export async function deleteInvalidAssets(client = prisma) {
  const candidates = await client.asset.findMany({
    where: { status: { in: ["INVALID", "MISSING"] } },
    include: assetReferenceInclude,
  });

  const extraReferences = await buildExtraAssetReferenceMap(client);
  const deletable = candidates.filter((asset) => {
    const uploadKey = asset.metadata?.upload?.uploadKey;
    return !isAssetReferenced(asset)
      && (extraReferences.get(asset.id)?.length ?? 0) === 0
      && isAssetStorageKeyAllowed(asset.key)
      && (!uploadKey || isAssetStorageKeyAllowed(uploadKey));
  });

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

export function getAssetPublishIssue(asset, kind, label, options = {}) {
  const field = options.field ?? null;
  const base = (code, message) => ({
    code,
    field,
    message,
    availability: asset?.publicAvailability ?? "UNKNOWN",
    lastVerifiedAt: asset?.lastPublicVerifiedAt ?? null,
  });
  if (!asset) return base("ASSET_RECORD_MISSING", `${label} must reference an asset record`);
  if (asset.kind !== kind) return base("ASSET_KIND_MISMATCH", `${label} must reference a ${kind} asset`);
  if (asset.status !== "READY") {
    return base("ASSET_NOT_READY", `${label} asset must be READY (currently ${asset.status})`);
  }
  if (Array.isArray(asset.validationErrors) && asset.validationErrors.length > 0) {
    return base("ASSET_VALIDATION_FAILED", `${label} asset has unresolved validation errors`);
  }

  const enforcePublic = options.enforcePublic ?? storageConfig.publicVerification.enforceAtPublish;
  if (!enforcePublic) return null;
  if (asset.publicAvailability === "UNAVAILABLE") {
    return base("PUBLIC_ASSET_UNAVAILABLE", `${label} asset is unavailable at the public origin`);
  }
  if (asset.publicAvailability !== "AVAILABLE" || !asset.lastPublicVerifiedAt) {
    return base("PUBLIC_ASSET_UNKNOWN", `${label} asset has not been verified at the public origin`);
  }
  const now = options.now ?? new Date();
  const maxAgeMs = options.maxAgeMs ?? storageConfig.publicVerification.maxAgeMs;
  if (!isPublicVerificationFresh(asset, now, maxAgeMs)) {
    return base("PUBLIC_ASSET_STALE", `${label} public verification has expired`);
  }
  return null;
}

/**
 * Refresh visitor-facing availability before a publish transaction starts.
 * Callers pass only asset ids/keys collected from the draft snapshot; this
 * function deliberately owns network I/O so transactional validators remain
 * database-only and deterministic.
 */
export async function refreshPublicVerificationForAssets(references, client = prisma, options = {}) {
  const refs = Array.isArray(references) ? references : [];
  const ids = [...new Set(refs.map((ref) => ref?.assetId).filter(Boolean))];
  const keys = [...new Set(refs.map((ref) => ref?.key).filter(Boolean))];
  if (ids.length === 0 && keys.length === 0) return { checked: 0, skipped: 0, unavailable: 0 };

  const assets = await client.asset.findMany({
    where: {
      OR: [
        ...(ids.length > 0 ? [{ id: { in: ids } }] : []),
        ...(keys.length > 0 ? [{ key: { in: keys } }] : []),
      ],
    },
  });
  const now = options.now ?? new Date();
  const maxAgeMs = options.maxAgeMs ?? storageConfig.publicVerification.maxAgeMs;
  let checked = 0;
  let skipped = 0;
  let unavailable = 0;

  for (const asset of assets) {
    if (asset.status !== "READY" || (Array.isArray(asset.validationErrors) && asset.validationErrors.length > 0)) {
      skipped += 1;
      continue;
    }
    if (isPublicVerificationFresh(asset, now, maxAgeMs)) {
      skipped += 1;
      continue;
    }
    const result = await verifyPublicAsset(asset, {
      resolvePublicUrl: options.resolvePublicUrl ?? storageProvider.resolvePublicUrl,
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs ?? storageConfig.publicVerification.timeoutMs,
    });
    checked += 1;
    if (result.availability !== "AVAILABLE") unavailable += 1;
    await client.asset.update({
      where: { id: asset.id },
      data: {
        publicAvailability: result.availability,
        lastPublicVerifiedAt: now,
        publicEtag: result.etag,
        publicVerificationError: result.error,
      },
    });
  }
  return { checked, skipped, unavailable };
}

// Compatibility wrapper for call sites that have not yet adopted structured
// checklist issues. New publish validation should use getAssetPublishIssue().
export function assertReadyAsset(asset, kind, label) {
  return getAssetPublishIssue(asset, kind, label)?.message ?? null;
}

export async function inspectAssetCandidate(asset, storageKey, provider = storageProvider) {
  const details = await provider.inspect(storageKey);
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
    const header = await provider.readHeader(storageKey, 128);
    errors.push(...validateHeader(header, details.extension, details.sizeBytes));
  }
  let modelComplexity = null;
  let modelComplexityBudget = null;
  if (asset.kind === "MODEL" && errors.length === 0) {
    try {
      modelComplexity = await inspectModelComplexity(provider, storageKey, details.extension);
      modelComplexityBudget = evaluateModelComplexity(modelComplexity);
      if (modelComplexityBudget.level === "hard_exceeded") {
        errors.push(validationError(
          "MODEL_COMPLEXITY_HARD_LIMIT",
          `Model exceeds hard complexity limits: ${modelComplexityBudget.violations.map((item) => item.metric).join(", ")}`,
        ));
      }
    } catch {
      modelComplexity = { schemaVersion: 1, analysisStatus: "UNAVAILABLE" };
      modelComplexityBudget = { level: "unknown", violations: [] };
    }
  }
  if (asset.kind === "MODEL" && details.extension === ".gltf" && errors.length === 0) {
    try {
      await inspectGltfDependencyPolicy(provider, storageKey);
    } catch {
      errors.push(validationError("GLTF_DEPENDENCY_INVALID", "glTF dependencies must be local, safe and available"));
    }
  }
  let contentSha256 = null;
  if (["MODEL", "HDR"].includes(asset.kind) && errors.length === 0 && typeof provider.hashObject === "function") {
    const hashed = await provider.hashObject(storageKey, {
      maxBytes: storageConfig.maxBytesByKind[asset.kind],
      expectedSizeBytes: details.sizeBytes,
    });
    contentSha256 = hashed.sha256;
  }
  return {
    ...details,
    contentSha256,
    metadata: {
      ...(asset.metadata && typeof asset.metadata === "object" ? asset.metadata : {}),
      extension: details.extension,
      ...(details.etag ? { etag: details.etag } : {}),
      ...(modelComplexity ? { modelComplexity, modelComplexityBudget } : {}),
    },
    errors,
  };
}

// Legacy snapshots serialized absent URL/key locators as an empty string. They
// cannot resolve to an Asset and are therefore equivalent to an omitted locator
// for reference safety; IDs and structural fields stay strict.
function assertOptionalLocatorString(value) {
  if (value !== undefined && value !== null && typeof value !== "string") failReferenceScan();
}

async function inspectGltfDependencyPolicy(provider, storageKey) {
  if (typeof provider.readObject !== "function" || typeof provider.inspect !== "function") throw new Error("unsupported");
  const source = await provider.readObject(storageKey, { maxBytes: 5 * 1024 * 1024 });
  const dependencies = collectGltfDependencyKeys(storageKey, JSON.parse(source.body.toString("utf8")));
  for (const key of dependencies.values()) await provider.inspect(key);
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

export function serializeBigInt(value) {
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
