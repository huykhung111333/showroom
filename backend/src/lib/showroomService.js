import { createHash, randomUUID } from "node:crypto";
import prisma from "./prisma.js";
import { assertReadyAsset, getAssetPublishIssue, refreshPublicVerificationForAssets } from "./assetService.js";
import { normalizeEnvironmentHdrKey, resolveEnvironmentHdrSource } from "./environmentAssets.js";
import { storageConfig, storageProvider } from "./storageProvider.js";
import { assertShowroomDraftReferencesAccessible } from "./showroomReferenceAccess.js";
import { createPreviewToken } from "./previewTokenService.js";
import { getStableSceneId, validateSceneCollectionIds } from "./sceneIdentity.js";
import { ApiError } from "../middleware/errors.js";
import {
  normalizeShowroomConfigSnapshot,
  prepareShowroomConfigSnapshotForWrite,
} from "./configSnapshotVersioning.js";
import { ACTIVE_DERIVATIVE_RECIPE_VERSION } from "./assetDerivativeService.js";
import { computeDraftHash } from "./publishReviewService.js";
import { previewJobInclude } from "./assetPreviewService.js";
import { emptyVisual, resolveContentVisual, resolveGeneratedVisual } from "./contentVisualService.js";
import {
  enqueueShowroomPreviewJob,
  isShowroomPreviewEnabled,
  SHOWROOM_PREVIEW_PURPOSE,
} from "./showroomPreviewService.js";

const MODEL_WARNING_BYTES = 10_000_000;
const MANY_PLACEMENTS_WARNING = 20;
const MANY_WAYPOINTS_WARNING = 20;
const MAX_CEILING_LIGHTS = 12;
const MAX_LOCAL_LIGHTS = 8;
const WALL_THICKNESS = 0.3;
const DEFAULT_VISITOR_RADIUS = 50;
const DEFAULT_ROOM_WIDTH = 20;
const DEFAULT_ROOM_DEPTH = 20;
const DEFAULT_DIRECTIONAL_POSITION = Object.freeze([5, 10, 5]);

// Top-level config keys the editor always sends. A draft patch missing them is a
// client bug that would otherwise silently wipe whole sub-objects on merge.
const REQUIRED_DRAFT_CONFIG_KEYS = ["placements", "roomConfig"];

// Allowed showroom status transitions. Publishing DRAFT is done through the
// /publish flow (which validates), not this table.
const SHOWROOM_STATUS_TRANSITIONS = {
  DRAFT: new Set(["ARCHIVED"]),
  PUBLISHED: new Set(["UNLISTED", "DRAFT", "ARCHIVED"]),
  UNLISTED: new Set(["PUBLISHED", "DRAFT", "ARCHIVED"]),
  ARCHIVED: new Set(["DRAFT"]),
};

export const showroomPlacementAssetInclude = {
  derivativeSourceJobs: {
    where: {
      status: "READY",
      recipeVersion: ACTIVE_DERIVATIVE_RECIPE_VERSION,
    },
    include: { selectedOutputModelAsset: true },
    orderBy: { tier: "asc" },
  },
};

export const showroomInclude = {
  thumbnailAsset: true,
  previewJobs: {
    where: { purpose: SHOWROOM_PREVIEW_PURPOSE },
    take: 1,
    orderBy: { updatedAt: "desc" },
    include: { outputImageAsset: true },
  },
  template: {
    include: {
      modelAsset: { include: previewJobInclude },
      thumbnailAsset: true,
    },
  },
  placements: {
    orderBy: { displayOrder: "asc" },
    include: {
      asset: { include: showroomPlacementAssetInclude },
      linkedProduct: {
        include: { modelAsset: true },
      },
    },
  },
  draft: true,
  publishedConfig: true,
};

export function createDefaultShowroomConfig(showroom) {
  return {
    name: showroom.name ?? "",
    slug: showroom.slug ?? "",
    description: showroom.description ?? "",
    status: showroom.status ?? "DRAFT",
    spaceType: showroom.spaceType ?? "INFINITE_STUDIO",
    templateId: showroom.templateId ?? null,
    thumbnailAssetId: showroom.thumbnailAssetId ?? null,
    gallery: normalizeShowroomGallery(showroom.gallery ?? showroom.publishedConfig?.configSnapshot?.gallery ?? []),
    roomConfig: showroom.roomConfig ?? defaultRoomConfig(),
    environmentConfig: showroom.environmentConfig ?? defaultEnvironmentConfig(),
    exteriorConfig: showroom.exteriorConfig ?? defaultExteriorConfig(),
    lightingConfig: showroom.lightingConfig ?? defaultLightingConfig(),
    backgroundConfig: showroom.backgroundConfig ?? null,
    floorConfig: showroom.floorConfig ?? null,
    wallConfig: showroom.wallConfig ?? null,
    startCamera: showroom.startCamera ?? defaultStartCamera(),
    introConfig: showroom.introConfig ?? null,
    uiConfig: showroom.uiConfig ?? defaultUiConfig(),
    placements: (showroom.placements ?? []).map(snapshotPlacement),
  };
}

export async function createShowroomDraft(showroomId, configPatch = {}, client = prisma) {
  const existing = await client.showroomDraft.findUnique({ where: { showroomId } });
  if (existing) {
    const current = objectOrEmpty(existing.configSnapshot);
    return client.showroomDraft.update({
      where: { showroomId },
      data: {
        configSnapshot: prepareShowroomConfigSnapshotForWrite(
          { ...current, ...configPatch },
          { storedSchemaVersion: current.schemaVersion },
        ),
        version: { increment: 1 },
      },
    });
  }

  const showroom = await client.showroom.findUnique({
    where: { id: showroomId },
    include: showroomInclude,
  });
  if (!showroom) throw new ApiError(404, "Showroom not found");
  return client.showroomDraft.create({
    data: {
      id: randomUUID(),
      showroomId,
      configSnapshot: prepareShowroomConfigSnapshotForWrite({ ...createDefaultShowroomConfig(showroom), ...configPatch }),
      ...createPreviewToken(),
    },
  });
}

export async function patchShowroomDraft(showroomId, configPatch, expectedVersion, actor, client = prisma, revisionReason = "SAVE") {
  const draft = await client.showroomDraft.findUnique({ where: { showroomId } });
  if (!draft) throw new ApiError(404, "Showroom draft not found");
  if (expectedVersion != null && Number(expectedVersion) !== draft.version) {
    throw new ApiError(409, "Showroom draft has changed", {
      code: "DRAFT_REVISION_CONFLICT",
      currentVersion: draft.version,
    });
  }
  const patch = objectOrEmpty(configPatch);
  // The API contract is "always send the full config". A partial body would
  // shallow-merge and wipe whole sub-objects (e.g. placements), so reject it.
  for (const key of REQUIRED_DRAFT_CONFIG_KEYS) {
    if (!(key in patch)) {
      throw new ApiError(400, `Showroom config is missing required field "${key}"`, { field: key });
    }
  }
  const current = objectOrEmpty(draft.configSnapshot);
  const nextConfig = { ...current, ...patch };
  const invalidScale = findInvalidPlacementScale(nextConfig.placements);
  if (invalidScale) {
    throw new ApiError(400, invalidScale.message, {
      code: invalidScale.code,
      field: invalidScale.field,
    });
  }
  await assertShowroomDraftReferencesAccessible(actor, nextConfig, client);
  const thumbnailIssue = await getShowroomThumbnailAssetIssue(nextConfig.thumbnailAssetId, client, { requireReady: false });
  if (thumbnailIssue) {
    throw new ApiError(400, thumbnailIssue.message, {
      code: thumbnailIssue.code,
      field: thumbnailIssue.field,
    });
  }
  const galleryIssues = await getShowroomGalleryIssues(nextConfig.gallery, client, { requireReady: false });
  if (galleryIssues.length > 0) {
    const galleryIssue = galleryIssues[0];
    throw new ApiError(400, galleryIssue.message, {
      code: galleryIssue.code,
      field: galleryIssue.field,
    });
  }
  const configSnapshot = prepareShowroomConfigSnapshotForWrite(
    nextConfig,
    { storedSchemaVersion: current.schemaVersion },
  );
  // Compare-and-swap is essential here: two editors can both read version N
  // before either writes. A normal `update` would let both persist and silently
  // lose one editor's full-snapshot change.
  const write = async (tx) => {
    const updated = await tx.showroomDraft.updateMany({
      where: { showroomId, version: draft.version },
      data: { configSnapshot, version: { increment: 1 } },
    });
    if (updated.count !== 1) {
      const latest = await tx.showroomDraft.findUnique({ where: { showroomId }, select: { version: true } });
      throw new ApiError(409, "Showroom draft has changed", { code: "DRAFT_REVISION_CONFLICT", currentVersion: latest?.version ?? null });
    }
    const next = await tx.showroomDraft.findUniqueOrThrow({ where: { showroomId } });
    await recordShowroomDraftRevision(tx, next, actor, revisionReason);
    return next;
  };
  return typeof client.$transaction === "function" ? client.$transaction(write) : write(client);
}

const SHOWROOM_DRAFT_HISTORY_LIMIT = 30;

async function recordShowroomDraftRevision(client, draft, actor, reason = "SAVE") {
  await client.showroomDraftRevision.create({
    data: {
      showroomId: draft.showroomId,
      draftVersion: draft.version,
      configSnapshot: draft.configSnapshot,
      actorUserId: actor?.userId ?? null,
      actorName: actor?.displayName ?? actor?.username ?? null,
      reason,
    },
  });
  const stale = await client.showroomDraftRevision.findMany({
    where: { showroomId: draft.showroomId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: SHOWROOM_DRAFT_HISTORY_LIMIT,
    select: { id: true },
  });
  if (stale.length) await client.showroomDraftRevision.deleteMany({ where: { id: { in: stale.map((item) => item.id) } } });
}

export async function listShowroomDraftRevisions(showroomId, { limit = 30, offset = 0 } = {}, client = prisma) {
  const where = { showroomId };
  const [data, total] = await Promise.all([
    client.showroomDraftRevision.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit, skip: offset, select: { id: true, draftVersion: true, actorUserId: true, actorName: true, reason: true, createdAt: true } }),
    client.showroomDraftRevision.count({ where }),
  ]);
  return { data, total, limit, offset };
}

export async function restoreShowroomDraftRevision(showroomId, revisionId, expectedVersion, actor, client = prisma) {
  const revision = await client.showroomDraftRevision.findFirst({ where: { id: revisionId, showroomId } });
  if (!revision) throw new ApiError(404, "Showroom draft revision not found");
  return patchShowroomDraft(showroomId, revision.configSnapshot, expectedVersion, actor, client, "RESTORE");
}

export async function transitionShowroomStatus(showroomId, targetStatus, client = prisma) {
  const showroom = await client.showroom.findUnique({
    where: { id: showroomId },
    include: showroomInclude,
  });
  if (!showroom) throw new ApiError(404, "Showroom not found");
  if (showroom.status === targetStatus) return showroom;

  const allowed = SHOWROOM_STATUS_TRANSITIONS[showroom.status] ?? new Set();
  if (!allowed.has(targetStatus)) {
    throw new ApiError(409, `Cannot change showroom status from ${showroom.status} to ${targetStatus}`);
  }

  return client.$transaction(async (tx) => {
    if (targetStatus === "DRAFT") {
      // Unpublish / restore-to-draft: guarantee an editable working copy exists.
      const existingDraft = await tx.showroomDraft.findUnique({ where: { showroomId } });
      if (!existingDraft) {
        await tx.showroomDraft.create({
          data: {
            id: randomUUID(),
            showroomId,
            ...createPreviewToken(),
            configSnapshot: prepareShowroomConfigSnapshotForWrite(createDefaultShowroomConfig(showroom)),
          },
        });
      }
    }
    const data = { status: targetStatus };
    if (targetStatus === "DRAFT" || targetStatus === "ARCHIVED") {
      data.publishedAt = null;
    } else if (targetStatus === "PUBLISHED" && !showroom.publishedAt) {
      data.publishedAt = new Date();
    }
    return tx.showroom.update({ where: { id: showroomId }, data, include: showroomInclude });
  });
}

/**
 * Immutable view of the working copy a publish/review operation is about to
 * validate. The raw snapshot hash is kept alongside the normalized config:
 * reviews hash stored JSON, while normalization can add compatibility defaults.
 */
export async function loadShowroomDraftCandidate(showroomId, client = prisma) {
  const showroom = await client.showroom.findUnique({
    where: { id: showroomId },
    include: showroomInclude,
  });
  if (!showroom) throw new ApiError(404, "Showroom not found");

  const rawConfigSnapshot = showroom.draft?.configSnapshot
    ? objectOrEmpty(showroom.draft.configSnapshot)
    : createDefaultShowroomConfig(showroom);
  return {
    showroom,
    config: normalizeShowroomConfigSnapshot(rawConfigSnapshot),
    rawConfigSnapshot,
    draftVersion: showroom.draft?.version ?? null,
    draftHash: computeDraftHash(rawConfigSnapshot),
  };
}

function assertExpectedShowroomDraftVersion(candidate, expectedVersion) {
  if (expectedVersion == null || Number(expectedVersion) === candidate.draftVersion) return;
  throw new ApiError(409, "Showroom draft has changed", {
    code: "DRAFT_REVISION_CONFLICT",
    currentVersion: candidate.draftVersion,
  });
}

/**
 * A PATCH that lands before this lock advances the version/hash and is
 * rejected; a PATCH that arrives later waits for publish and becomes the next
 * working draft. This keeps the published snapshot identical to the candidate
 * validated before the transaction.
 */
export async function lockShowroomDraftCandidate(tx, candidate) {
  // Locking the parent also protects the legacy no-draft case: a concurrent
  // editor cannot create a new ShowroomDraft between candidate load and write.
  await tx.$queryRaw`SELECT id FROM "Showroom" WHERE id = ${candidate.showroom.id} FOR UPDATE`;
  if (candidate.draftVersion != null) {
    await tx.$queryRaw`SELECT id FROM "ShowroomDraft" WHERE "showroomId" = ${candidate.showroom.id} FOR UPDATE`;
  }
  const lockedDraft = await tx.showroomDraft.findUnique({ where: { showroomId: candidate.showroom.id } });
  if (
    (candidate.draftVersion == null && lockedDraft) ||
    (candidate.draftVersion != null && (!lockedDraft ||
      lockedDraft.version !== candidate.draftVersion ||
      computeDraftHash(lockedDraft.configSnapshot ?? {}) !== candidate.draftHash))
  ) {
    throw new ApiError(409, "Showroom draft has changed", {
      code: "DRAFT_REVISION_CONFLICT",
      currentVersion: lockedDraft?.version ?? null,
    });
  }
}

export async function validateShowroomDraftForPublish(showroomId, actor, client = prisma) {
  const candidate = await loadShowroomDraftCandidate(showroomId, client);
  return validateShowroomDraftCandidate(candidate, actor, client);
}

export async function validateShowroomDraftCandidate(candidate, actor, client = prisma) {
  const { config } = candidate;

  await assertShowroomDraftReferencesAccessible(actor, config, client);

  const errors = [];
  const warnings = [];

  errors.push(
    ...validateSceneCollectionIds(config.placements, {
      path: "placements",
      label: "Placement",
      codePrefix: "PLACEMENT",
      idKeys: ["id", "localId"],
    }),
    ...validateSceneCollectionIds(config.gallery, {
      path: "gallery",
      label: "Gallery item",
      codePrefix: "GALLERY_ITEM",
    }),
    ...validateSceneCollectionIds(config.roomConfig?.navigation?.waypoints, {
      path: "roomConfig.navigation.waypoints",
      label: "Waypoint",
      codePrefix: "WAYPOINT",
    }),
  );

  const name = String(config.name ?? "").trim();
  if (!name) errors.push(issue("MISSING_NAME", "name", "Showroom name is required"));

  const slug = String(config.slug ?? "").trim();
  if (!slug) errors.push(issue("MISSING_SLUG", "slug", "Showroom slug is required"));

  const roomConfig = objectOrEmpty(config.roomConfig);
  if (roomConfig.eyeHeight !== undefined && !isNumberInRange(roomConfig.eyeHeight, 1, 2.2)) {
    errors.push(issue("INVALID_EYE_HEIGHT", "roomConfig.eyeHeight", "Eye height must be between 1.0 and 2.2 meters"));
  }
  if (roomConfig.walkSpeed !== undefined && !isNumberInRange(roomConfig.walkSpeed, 0.5, 8)) {
    errors.push(issue("INVALID_WALK_SPEED", "roomConfig.walkSpeed", "Walk speed must be between 0.5 and 8"));
  }
  if (roomConfig.lookSensitivity !== undefined && !isNumberInRange(roomConfig.lookSensitivity, 0.3, 2.5)) {
    errors.push(issue("INVALID_LOOK_SENSITIVITY", "roomConfig.lookSensitivity", "Look sensitivity must be between 0.3 and 2.5"));
  }
  if (roomConfig.spawnPoint !== undefined) {
    if (!isVec3(roomConfig.spawnPoint?.position)) {
      errors.push(issue("INVALID_SPAWN_POSITION", "roomConfig.spawnPoint.position", "Spawn position must be [x,y,z]"));
    }
    if (!isVec3(roomConfig.spawnPoint?.direction) || horizontalLength(roomConfig.spawnPoint.direction) < 0.0001) {
      errors.push(issue("INVALID_SPAWN_DIRECTION", "roomConfig.spawnPoint.direction", "Spawn direction must be a non-zero [x,y,z] vector"));
    }
  }

  if (objectOrEmpty(roomConfig.navigation).mode === "guided_waypoints") {
    validateWaypointGraph(roomConfig.navigation, config.spaceType, roomConfig, errors, warnings);
  }

  validateCeilingLights(objectOrEmpty(config.lightingConfig), errors, warnings);
  validateLocalLights(objectOrEmpty(config.lightingConfig), errors);

  const environmentConfig = objectOrEmpty(config.environmentConfig);
  if (environmentConfig.id) {
    const environment = await client.environment.findUnique({
      where: { id: environmentConfig.id },
      include: { hdrAsset: true },
    });
    if (!environment) {
      // A legacy config can still render directly from its stored hdrUrl even
      // without an Environment catalog row, so only block when there is no
      // usable HDR reference at all.
      if (typeof environmentConfig.hdrUrl === "string" && environmentConfig.hdrUrl.trim()) {
        warnings.push(issue("ENVIRONMENT_UNLINKED", "environmentConfig.id", "Selected HDR environment has no catalog record; rendering from the stored HDR URL"));
      } else {
        errors.push(issue("ENVIRONMENT_NOT_FOUND", "environmentConfig.id", "Selected HDR environment was not found"));
      }
    } else if (environment.status !== "PUBLIC") {
      errors.push(issue("ENVIRONMENT_NOT_PUBLIC", "environmentConfig.id", `Selected HDR environment "${environment.name}" is not PUBLIC`));
    } else {
      const hdrIssue = getAssetPublishIssue(environment.hdrAsset, "HDR", "environment HDR", { field: "environmentConfig.id" });
      if (hdrIssue) errors.push(hdrIssue.code.startsWith("PUBLIC_ASSET_")
        ? hdrIssue
        : issue("ENVIRONMENT_NOT_READY", "environmentConfig.id", hdrIssue.message));
    }
  }

  validateExteriorConfig(config.exteriorConfig, errors);

  if (config.spaceType === "TEMPLATE") {
    if (!config.templateId) {
      errors.push(issue("MISSING_TEMPLATE", "templateId", "Template showrooms require a template"));
    } else {
      const template = await client.showroomTemplate.findUnique({
        where: { id: config.templateId },
        include: { modelAsset: true },
      });
      if (!template) {
        errors.push(issue("TEMPLATE_NOT_FOUND", "templateId", "Showroom template was not found"));
      } else if (template.modelAssetId) {
        const templateAssetIssue = getAssetPublishIssue(template.modelAsset, "MODEL", "template model", { field: "templateId" });
        if (templateAssetIssue) errors.push(templateAssetIssue.code.startsWith("PUBLIC_ASSET_")
          ? templateAssetIssue
          : issue("TEMPLATE_MODEL_NOT_READY", "templateId", templateAssetIssue.message));
      }
    }
  }

  if (config.thumbnailAssetId) {
    const thumbnailIssue = await getShowroomThumbnailAssetIssue(config.thumbnailAssetId, client);
    if (thumbnailIssue) errors.push(thumbnailIssue);
  }
  errors.push(...await getShowroomGalleryIssues(config.gallery, client));

  const placements = Array.isArray(config.placements) ? config.placements : [];
  if (placements.length === 0) {
    errors.push(issue("MISSING_PLACEMENTS", "placements", "At least one placement is required"));
  }
  if (placements.length > MANY_PLACEMENTS_WARNING) {
    warnings.push(issue("MANY_PLACEMENTS", "placements", `Showroom has ${placements.length} placements; optimize assets for FPS`));
  }

  const assetIds = [...new Set(placements.map((p) => p?.assetId).filter(Boolean))];
  const productIds = [...new Set(placements.map((p) => p?.linkedProductId).filter(Boolean))];
  const assets = assetIds.length > 0
    ? await client.asset.findMany({ where: { id: { in: assetIds } } })
    : [];
  const products = productIds.length > 0
    ? await client.product.findMany({
        where: { id: { in: productIds } },
        include: { modelAsset: true },
      })
    : [];
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const productById = new Map(products.map((product) => [product.id, product]));

  placements.forEach((placement, index) => {
    const prefix = `placements.${index}`;
    let asset = null;
    if (!placement?.assetId) {
      errors.push(issue("PLACEMENT_MISSING_ASSET", `${prefix}.assetId`, "Placement must reference an asset"));
    } else {
      asset = assetById.get(placement.assetId);
      if (asset && asset.kind !== "MODEL" && asset.kind !== "IMAGE") {
        errors.push(issue("PLACEMENT_ASSET_INVALID_KIND", `${prefix}.assetId`, `Placement asset must be MODEL or IMAGE (got ${asset.kind})`));
      } else {
        // kind is already narrowed to MODEL/IMAGE (or asset is null) by the
        // check above, so assertReadyAsset's kind-mismatch branch can never
        // fire here — this only exists to trigger its !asset/status checks.
        const assetIssue = getAssetPublishIssue(asset, asset?.kind, "placement asset", { field: `${prefix}.assetId` });
        if (assetIssue) {
          errors.push(assetIssue.code.startsWith("PUBLIC_ASSET_")
            ? assetIssue
            : issue("PLACEMENT_ASSET_NOT_READY", `${prefix}.assetId`, assetIssue.message));
        } else if (asset.kind === "MODEL" && asset.sizeBytes && Number(asset.sizeBytes) > MODEL_WARNING_BYTES) {
          warnings.push(issue("MODEL_LARGE", `${prefix}.assetId`, `Model is ${(Number(asset.sizeBytes) / 1_000_000).toFixed(1)} MB; consider optimizing below 10 MB`));
        }
      }
    }

    if (placement?.isRoomShell === true && asset && asset.kind !== "MODEL") {
      errors.push(issue("ROOM_SHELL_REQUIRES_MODEL", `${prefix}.isRoomShell`, "Only a MODEL placement can be marked as Room shell"));
    }

    if (!isVec3(placement?.position)) errors.push(issue("PLACEMENT_INVALID_POSITION", `${prefix}.position`, "Placement position must be [x,y,z]"));
    if (!isVec3(placement?.rotation)) errors.push(issue("PLACEMENT_INVALID_ROTATION", `${prefix}.rotation`, "Placement rotation must be [x,y,z]"));
    if (!isPositiveScale(placement?.scale)) {
      errors.push(issue("PLACEMENT_INVALID_SCALE", `${prefix}.scale`, "Placement scale components must be finite numbers greater than or equal to 0.01"));
    }

    if (placement?.isInteractive === false) {
      // Decorative placements intentionally do not open a product modal.
    } else if (!placement?.linkedProductId) {
      warnings.push(issue("PLACEMENT_NO_LINKED_PRODUCT", `${prefix}.linkedProductId`, "Placement will render but will not open a product modal"));
    } else {
      const product = productById.get(placement.linkedProductId);
      if (!product) {
        errors.push(issue("LINKED_PRODUCT_NOT_FOUND", `${prefix}.linkedProductId`, "Linked product was not found"));
      } else if (product.status !== "PUBLISHED") {
        errors.push(issue("LINKED_PRODUCT_NOT_PUBLISHED", `${prefix}.linkedProductId`, `Linked product "${product.name}" must be PUBLISHED`));
      } else if (product.modelAssetId !== placement.assetId) {
        errors.push(issue("LINKED_PRODUCT_ASSET_MISMATCH", `${prefix}.linkedProductId`, `Linked product "${product.name}" uses a different model asset`));
      }
    }

    if (!placement?.focusCamera) {
      warnings.push(issue("PLACEMENT_NO_FOCUS_CAMERA", `${prefix}.focusCamera`, "Focus camera will be calculated automatically"));
    }
  });

  const roomShellCount = placements.filter((placement) => placement?.isRoomShell === true).length;
  if (roomShellCount > 1) {
    errors.push(issue("TOO_MANY_ROOM_SHELLS", "placements", "Only one placement can be marked as Room shell"));
  } else if (roomShellCount === 1 && config.spaceType !== "BOUNDED_ROOM") {
    warnings.push(issue("ROOM_SHELL_WRONG_SPACE_TYPE", "placements", "Room shell placement only takes effect in Bounded room space type"));
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    draftVersion: candidate.draftVersion,
    draftHash: candidate.draftHash,
  };
}

/** Writes a loaded candidate using the caller's active transaction. */
export async function publishShowroomDraftWithin(tx, candidate, actor) {
  const { showroom, config } = candidate;
  const showroomId = showroom.id;

  const lockedValidation = await validateShowroomDraftCandidate(candidate, actor, tx);
  if (!lockedValidation.valid) {
    throw new ApiError(400, "Showroom cannot be published", { validationErrors: lockedValidation.errors });
  }
  const liveFields = extractShowroomLiveFields(config);
    await tx.showroomPlacement.deleteMany({ where: { showroomId } });
    const placements = normalizePlacements(config.placements, showroomId);
    if (placements.length > 0) {
      await tx.showroomPlacement.createMany({
        data: placements.map((placement, index) => ({
          ...placement,
          showroomId,
          displayOrder: placement.displayOrder ?? index,
        })),
      });
    }
    const publishedSnapshot = prepareShowroomConfigSnapshotForWrite(config, {
      storedSchemaVersion: showroom.draft?.configSnapshot?.schemaVersion,
    });
    await tx.showroomPublishedConfig.upsert({
      where: { showroomId },
      create: {
        id: randomUUID(),
        showroomId,
        configSnapshot: publishedSnapshot,
        publishedAt: new Date(),
      },
      update: {
        configSnapshot: publishedSnapshot,
        publishedAt: new Date(),
      },
    });
    // publishedConfig is included below, so it must be written above first —
    // otherwise this returns the pre-publish (possibly null) snapshot.
    return tx.showroom.update({
      where: { id: showroomId },
      data: {
        ...liveFields,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
      include: showroomInclude,
    });
}

export async function publishShowroomDraft(showroomId, actor, { expectedVersion } = {}, client = prisma) {
  const candidate = await loadShowroomDraftCandidate(showroomId, client);
  assertExpectedShowroomDraftVersion(candidate, expectedVersion);
  await preflightShowroomPublishAssets(showroomId, client, { candidate });
  const result = await validateShowroomDraftCandidate(candidate, actor, client);
  if (!result.valid) {
    throw new ApiError(400, "Showroom cannot be published", { validationErrors: result.errors });
  }

  const published = await client.$transaction(async (tx) => {
    await lockShowroomDraftCandidate(tx, candidate);
    return publishShowroomDraftWithin(tx, candidate, actor);
  });
  // A capture failure is never allowed to roll back a completed publish. The
  // caller receives the published Showroom immediately; retries are owned by
  // the independent, fenced job.
  scheduleShowroomPreviewAfterPublish(showroomId, actor, client).catch((error) => {
    console.warn("showroom preview enqueue failed", { showroomId, code: error?.code ?? "UNCLASSIFIED" });
  });
  return published;
}

export async function scheduleShowroomPreviewAfterPublish(showroomId, actor, client = prisma) {
  if (!isShowroomPreviewEnabled()) return null;
  const input = await buildShowroomPreviewInput(showroomId, client);
  if (!input) return null;
  const { enqueueShowroomPreviewExecution } = await import("./previewQueue.js");
  return enqueueShowroomPreviewJob({
    showroom: input.showroom,
    snapshot: input.snapshot,
    dependencies: input.dependencies,
    requestedBy: actor?.userId ?? actor?.username ?? "showroom-publish",
    client,
    enqueue: enqueueShowroomPreviewExecution,
  });
}

async function buildShowroomPreviewInput(showroomId, client) {
  const showroom = await client.showroom.findUnique({
    where: { id: showroomId },
    select: {
      id: true,
      templateId: true,
      spaceType: true,
      publishedConfig: { select: { configSnapshot: true } },
    },
  });
  if (!showroom?.publishedConfig?.configSnapshot) return null;

  const config = normalizeShowroomConfigSnapshot(objectOrEmpty(showroom.publishedConfig.configSnapshot));
  const templateId = config.templateId ?? showroom.templateId;
  const environmentId = config.environmentConfig?.environmentId ?? config.environmentConfig?.id ?? null;
  const [template, environment] = await Promise.all([
    templateId ? client.showroomTemplate.findUnique({ where: { id: templateId }, select: { modelAssetId: true } }) : null,
    environmentId ? client.environment.findUnique({ where: { id: environmentId }, select: { hdrAssetId: true } }) : null,
  ]);
  const assetIds = new Set(
    (Array.isArray(config.placements) ? config.placements : [])
      .map((placement) => placement?.assetId)
      .filter(Boolean),
  );
  if (template?.modelAssetId) assetIds.add(template.modelAssetId);
  if (environment?.hdrAssetId) assetIds.add(environment.hdrAssetId);
  const assets = assetIds.size
    ? await client.asset.findMany({
      where: { id: { in: [...assetIds] }, status: "READY" },
      select: { id: true, key: true, kind: true, sizeBytes: true, contentSha256: true },
    })
    : [];
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  if ([...assetIds].some((assetId) => !assetsById.has(assetId))) {
    const error = new Error("Showroom preview source asset is no longer ready");
    error.code = "SHOWROOM_PREVIEW_SOURCE_CHANGED";
    throw error;
  }
  const dependencies = [...assetsById.values()].map((asset) => ({
    ...asset,
    sizeBytes: asset.sizeBytes == null ? null : Number(asset.sizeBytes),
  }));
  const snapshot = {
    spaceType: config.spaceType ?? showroom.spaceType,
    roomConfig: config.roomConfig ?? null,
    lightingConfig: config.lightingConfig ?? null,
    backgroundConfig: config.backgroundConfig ?? null,
    floorConfig: config.floorConfig ?? null,
    wallConfig: config.wallConfig ?? null,
    startCamera: config.startCamera ?? null,
    templateAssetId: template?.modelAssetId ?? null,
    environmentAssetId: environment?.hdrAssetId ?? null,
    placements: (Array.isArray(config.placements) ? config.placements : []).map((placement) => ({
      id: placement?.id ?? placement?.localId ?? null,
      assetId: placement?.assetId ?? null,
      position: placement?.position ?? [0, 0, 0],
      rotation: placement?.rotation ?? [0, 0, 0],
      scale: placement?.scale ?? [1, 1, 1],
      visible: placement?.visible !== false,
      displayOrder: placement?.displayOrder ?? 0,
    })),
  };
  return { showroom, snapshot, dependencies };
}

export async function serializeShowroom(req, showroom, {
  includeDraft = true,
  environmentCache = new Map(),
  snapshotPlacementResourceCache = null,
} = {}) {
  const draftConfig = showroom.draft?.configSnapshot ? objectOrEmpty(showroom.draft.configSnapshot) : null;
  const liveGallerySource = showroom.gallery ?? showroom.publishedConfig?.configSnapshot?.gallery ?? [];
  // Only serialize the draft config (which may need an environment lookup)
  // when it's actually going to be returned — includeDraft=false callers
  // (the public showroom routes) used to pay for this and throw it away.
  const needsDraftConfig = includeDraft && Boolean(showroom.draft);
  const [baseConfig, environmentConfig, publishedConfigSnapshot, gallery] = await Promise.all([
    needsDraftConfig
      ? serializeShowroomConfig(
        req,
        draftConfig ?? createDefaultShowroomConfig(showroom),
        environmentCache,
        snapshotPlacementResourceCache,
      )
      : null,
    serializeEnvironmentConfig(req, showroom.environmentConfig, { cache: environmentCache }),
    showroom.publishedConfig
      ? serializeShowroomConfig(
        req,
        showroom.publishedConfig.configSnapshot,
        environmentCache,
        snapshotPlacementResourceCache,
      )
      : null,
    serializeShowroomGallery(req, liveGallerySource),
  ]);
  const template = serializeTemplate(req, showroom.template);
  const visual = resolveShowroomVisual(req, showroom, template, gallery, environmentCache);
  return {
    id: showroom.id,
    name: showroom.name,
    slug: showroom.slug,
    description: showroom.description,
    status: showroom.status,
    spaceType: showroom.spaceType,
    templateId: showroom.templateId,
    thumbnailAssetId: showroom.thumbnailAssetId ?? null,
    thumbnailUrl: visual.url,
    visual,
    previewJob: serializeShowroomPreviewJob(showroom.previewJobs?.[0] ?? null),
    gallery,
    template,
    roomConfig: showroom.roomConfig,
    environmentConfig,
    exteriorConfig: normalizeExteriorConfig(showroom.exteriorConfig),
    lightingConfig: showroom.lightingConfig,
    backgroundConfig: showroom.backgroundConfig,
    floorConfig: showroom.floorConfig,
    wallConfig: showroom.wallConfig,
    startCamera: showroom.startCamera,
    introConfig: showroom.introConfig,
    uiConfig: showroom.uiConfig,
    placements: (showroom.placements ?? []).map((placement) => serializePlacement(req, placement)),
    products: (showroom.placements ?? []).map((placement) => serializePlacement(req, placement)),
    qualityManifest: buildShowroomQualityManifest(showroom.placements ?? []),
    publishedAt: showroom.publishedAt,
    createdAt: showroom.createdAt,
    updatedAt: showroom.updatedAt,
    draft: needsDraftConfig
      ? {
          configSnapshot: baseConfig,
          version: showroom.draft.version,
          previewToken: showroom.draft.previewToken,
          updatedAt: showroom.draft.updatedAt,
        }
      : null,
    publishedConfig: showroom.publishedConfig
      ? {
          configSnapshot: publishedConfigSnapshot,
          publishedAt: showroom.publishedConfig.publishedAt,
        }
      : null,
  };
}

export async function serializeShowroomConfig(
  req,
  config,
  environmentCache = new Map(),
  snapshotPlacementResourceCache = null,
) {
  const snapshot = normalizeShowroomConfigSnapshot(objectOrEmpty(config));
  const [thumbnailUrl, gallery, placements] = await Promise.all([
    snapshot.thumbnailAssetId
      ? resolveImageAssetPublicUrl(req, snapshot.thumbnailAssetId)
      : null,
    serializeShowroomGallery(req, snapshot.gallery),
    serializeSnapshotPlacements(req, snapshot.placements, snapshotPlacementResourceCache),
  ]);
  return {
    ...snapshot,
    thumbnailAssetId: snapshot.thumbnailAssetId ?? null,
    thumbnailUrl,
    gallery,
    placements,
    environmentConfig: await serializeEnvironmentConfig(req, snapshot.environmentConfig, { cache: environmentCache }),
    exteriorConfig: normalizeExteriorConfig(snapshot.exteriorConfig),
  };
}

async function serializeSnapshotPlacements(req, sourcePlacements, resourceCache = null) {
  const placements = Array.isArray(sourcePlacements) ? sourcePlacements : [];
  const assetIds = [...new Set(placements.map((placement) => placement?.assetId).filter(Boolean))];
  const productIds = [...new Set(placements.map((placement) => placement?.linkedProductId).filter(Boolean))];
  let assetById = resourceCache?.assetById;
  let productById = resourceCache?.productById;
  if (!assetById || !productById) {
    const [assets, products] = await Promise.all([
      assetIds.length
        ? prisma.asset.findMany({
          where: { id: { in: assetIds } },
          include: showroomPlacementAssetInclude,
        })
        : [],
      productIds.length
        ? prisma.product.findMany({
          where: { id: { in: productIds } },
          include: { modelAsset: true },
        })
        : [],
    ]);
    assetById = new Map(assets.map((asset) => [asset.id, asset]));
    productById = new Map(products.map((product) => [product.id, product]));
  }
  return placements.map((placement, index) => ({
    ...serializePlacement(req, {
      ...placement,
      id: placement?.id ?? placement?.localId ?? `snapshot-placement-${index}`,
      asset: assetById.get(placement?.assetId) ?? null,
      linkedProduct: productById.get(placement?.linkedProductId) ?? null,
    }),
    // This is editor-only draft state, not a public-placement field. Keep it
    // when serializing a snapshot so reopening a draft preserves its lock.
    editorLocked: placement?.editorLocked === true,
  }));
}

async function resolveImageAssetPublicUrl(req, assetId, client = prisma) {
  const asset = await client.asset.findUnique({ where: { id: assetId } });
  if (!asset || asset.kind !== "IMAGE" || asset.status !== "READY") return null;
  return storageProvider.resolvePublicUrl(asset.key, req);
}

async function getShowroomThumbnailAssetIssue(assetId, client = prisma, { requireReady = true } = {}) {
  if (!assetId) return null;
  const thumbnailAsset = await client.asset.findUnique({ where: { id: assetId } });
  if (!thumbnailAsset) {
    return issue("THUMBNAIL_NOT_FOUND", "thumbnailAssetId", "Showroom thumbnail asset was not found");
  }
  if (thumbnailAsset.kind !== "IMAGE") {
    return issue("THUMBNAIL_INVALID_KIND", "thumbnailAssetId", "Showroom thumbnail must reference an IMAGE asset");
  }
  if (requireReady && (thumbnailAsset.status !== "READY" || (Array.isArray(thumbnailAsset.validationErrors) && thumbnailAsset.validationErrors.length > 0))) {
    return issue("THUMBNAIL_NOT_READY", "thumbnailAssetId", `Showroom thumbnail asset must be READY (currently ${thumbnailAsset.status})`);
  }
  return null;
}

async function serializeShowroomGallery(req, gallery, client = prisma) {
  const items = normalizeShowroomGallery(gallery);
  const assetIds = [...new Set(items.map((item) => item.assetId).filter(Boolean))];
  const assets = assetIds.length > 0
    ? await client.asset.findMany({ where: { id: { in: assetIds } } })
    : [];
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));

  return items
    .map((item) => {
      const asset = item.assetId ? assetById.get(item.assetId) : null;
      const isReadyImage = asset?.kind === "IMAGE" && asset.status === "READY" && Boolean(asset.key);
      if (!isReadyImage) return null;
      return {
        ...item,
        key: asset.key,
        url: storageProvider.resolvePublicUrl(asset.key, req),
      };
    })
    .filter(Boolean);
}

async function getShowroomGalleryIssues(gallery, client = prisma, { requireReady = true } = {}) {
  const items = Array.isArray(gallery) ? gallery : [];
  if (items.length === 0) return [];

  const errors = [];
  const assetIds = [...new Set(items.map((item) => item?.assetId).filter(Boolean))];
  const assets = assetIds.length > 0
    ? await client.asset.findMany({ where: { id: { in: assetIds } } })
    : [];
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));

  items.forEach((item, index) => {
    const field = `gallery.${index}.assetId`;
    if (!item?.assetId) {
      errors.push(issue("GALLERY_IMAGE_MISSING_ASSET", field, "Showroom gallery image must reference an asset"));
      return;
    }
    const asset = assetById.get(item.assetId);
    if (!asset) {
      errors.push(issue("GALLERY_IMAGE_NOT_FOUND", field, "Showroom gallery image asset was not found"));
      return;
    }
    if (asset.kind !== "IMAGE") {
      errors.push(issue("GALLERY_IMAGE_INVALID_KIND", field, "Showroom gallery items must reference IMAGE assets"));
      return;
    }
    if (requireReady && (asset.status !== "READY" || (Array.isArray(asset.validationErrors) && asset.validationErrors.length > 0))) {
      errors.push(issue("GALLERY_IMAGE_NOT_READY", field, `Showroom gallery image asset must be READY (currently ${asset.status})`));
    }
  });

  return errors;
}

function normalizeShowroomGallery(gallery) {
  const seen = new Set();
  const items = Array.isArray(gallery) ? gallery : [];
  const normalized = [];
  for (const item of items) {
    const source = item && typeof item === "object" ? item : {};
    const next = {
      id: optionalString(source.id) || `gallery-${normalized.length + 1}`,
      assetId: optionalString(source.assetId ?? source.imageAssetId),
      key: optionalString(source.key),
      url: optionalString(source.url ?? source.publicUrl ?? source.thumbnailUrl),
      title: optionalString(source.title ?? source.label ?? source.name),
      description: optionalString(source.description),
      altText: optionalString(source.altText ?? source.alt),
      sortOrder: Number.isInteger(source.sortOrder) ? source.sortOrder : normalized.length,
    };
    if (!next.assetId && !next.key && !next.url) continue;
    const dedupeKey = next.assetId || next.key || next.url;
    if (dedupeKey && seen.has(dedupeKey)) continue;
    if (dedupeKey) seen.add(dedupeKey);
    normalized.push(next);
  }
  return normalized.map((item, index) => ({ ...item, sortOrder: index }));
}

function optionalString(value) {
  if (value == null) return "";
  return String(value);
}

// Batch-preloads every catalog Environment (+ its linked HDR Asset)
// referenced by a page of showrooms — across their live environmentConfig,
// draft configSnapshot, and publishedConfig configSnapshot — in a single
// query. Pass the resulting Map as `environmentCache` to serializeShowroom()
// for each item so list endpoints don't issue one environment lookup per
// showroom per config (draft/live/published).
export async function preloadEnvironmentsForShowrooms(showrooms, client = prisma) {
  const ids = new Set();
  for (const showroom of showrooms) {
    collectEnvironmentId(ids, showroom.environmentConfig);
    collectEnvironmentId(ids, showroom.draft?.configSnapshot?.environmentConfig);
    collectEnvironmentId(ids, showroom.publishedConfig?.configSnapshot?.environmentConfig);
  }
  if (ids.size === 0) return new Map();
  const environments = await client.environment.findMany({
    where: { id: { in: [...ids] } },
    include: { hdrAsset: { include: previewJobInclude } },
  });
  return new Map(environments.map((environment) => [environment.id, environment]));
}

// Snapshot placements do not have relational includes on `showroomInclude`.
// Preload the whole list page once so serializing draft/published snapshots
// does not add two queries per showroom.
export async function preloadSnapshotPlacementResourcesForShowrooms(showrooms, client = prisma) {
  const assetIds = new Set();
  const productIds = new Set();
  for (const showroom of showrooms) {
    collectSnapshotPlacementResourceIds(assetIds, productIds, showroom.draft?.configSnapshot?.placements);
    collectSnapshotPlacementResourceIds(assetIds, productIds, showroom.publishedConfig?.configSnapshot?.placements);
  }
  const [assets, products] = await Promise.all([
    assetIds.size
      ? client.asset.findMany({
        where: { id: { in: [...assetIds] } },
        include: showroomPlacementAssetInclude,
      })
      : [],
    productIds.size
      ? client.product.findMany({
        where: { id: { in: [...productIds] } },
        include: { modelAsset: true },
      })
      : [],
  ]);
  return {
    assetById: new Map(assets.map((asset) => [asset.id, asset])),
    productById: new Map(products.map((product) => [product.id, product])),
  };
}

function collectSnapshotPlacementResourceIds(assetIds, productIds, placements) {
  for (const placement of Array.isArray(placements) ? placements : []) {
    if (placement?.assetId) assetIds.add(placement.assetId);
    if (placement?.linkedProductId) productIds.add(placement.linkedProductId);
  }
}

function collectEnvironmentId(ids, environmentConfig) {
  const id = objectOrEmpty(environmentConfig).id;
  if (id) ids.add(id);
}

export function serializeTemplate(req, template) {
  if (!template) return null;
  const visual = resolveContentVisual(req, { manualAsset: template.thumbnailAsset, sourceAsset: template.modelAsset });
  return {
    id: template.id,
    name: template.name,
    isBuiltIn: template.isBuiltIn,
    modelAssetId: template.modelAssetId,
    modelUrl: template.modelAsset?.key ? storageProvider.resolvePublicUrl(template.modelAsset.key, req) : null,
    thumbnailAssetId: template.thumbnailAssetId,
    thumbnailUrl: visual.url,
    visual,
    metadata: template.metadata,
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
  };
}

function resolveShowroomVisual(req, showroom, template, gallery, environmentCache) {
  const preferred = resolveContentVisual(req, { manualAsset: showroom.thumbnailAsset, gallery });
  if (preferred.origin === "MANUAL" || preferred.origin === "GALLERY") return preferred;
  const capture = resolveGeneratedVisual(req, showroom.previewJobs?.[0] ?? null, "SHOWROOM_CAPTURE");
  if (capture?.url && capture.status === "READY") return capture;
  if (template?.visual?.url) return { ...template.visual, origin: "TEMPLATE_PREVIEW" };
  const environmentId = showroom.environmentConfig?.environmentId ?? showroom.environmentConfig?.id;
  const environment = environmentId && environmentCache?.has(environmentId) ? environmentCache.get(environmentId) : null;
  const environmentVisual = resolveContentVisual(req, { sourceAsset: environment?.hdrAsset });
  if (environmentVisual.url) return { ...environmentVisual, origin: "ENVIRONMENT_PREVIEW" };
  return emptyVisual();
}

function serializeShowroomPreviewJob(job) {
  if (!job) return null;
  return {
    status: job.status,
    generation: job.generation,
    rendererVersion: job.rendererVersion,
    attemptCount: job.attemptCount,
    requestedAt: job.requestedAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    nextRetryAt: job.nextRetryAt,
    outputImageAssetId: job.outputImageAssetId,
  };
}

async function serializeEnvironmentConfig(req, environmentConfig, { client = prisma, cache } = {}) {
  const config = objectOrEmpty(environmentConfig);
  if (!config.id && !config.hdrUrl) return environmentConfig ?? null;

  // Catalog-linked environment: id is the only trustworthy field. Always
  // re-resolve hdrUrl/hdrPublicUrl fresh from the Environment (+ its linked
  // HDR Asset) rather than trusting whatever was last cached in this JSON —
  // a cached copy silently goes stale the moment the catalog's HDR changes.
  if (config.id) {
    // `cache` dedupes repeated lookups of the same environment id within one
    // serializeShowroom() call (draft/live/published configs usually share
    // it) and, when preloaded via preloadEnvironmentsForShowrooms(), across
    // an entire list-endpoint page. `undefined` means "not seen"; an entry
    // explicitly set to `null` means "looked up, doesn't exist" — both are
    // distinguished via has(), so a missing environment isn't re-queried.
    let environment;
    if (cache?.has(config.id)) {
      environment = cache.get(config.id);
    } else {
      environment = await client.environment.findUnique({
        where: { id: config.id },
        include: { hdrAsset: { include: previewJobInclude } },
      });
      cache?.set(config.id, environment ?? null);
    }
    if (environment) {
      const { hdrUrl, hdrReady } = resolveEnvironmentHdrSource(environment);
      return {
        ...config,
        hdrUrl,
        hdrPublicUrl: hdrReady ? storageProvider.resolvePublicUrl(hdrUrl, req) : null,
      };
    }
    // Environment row is gone — fall through to the legacy path below, which
    // still renders from a directly-stored hdrUrl if one exists.
  }

  const hdrUrl = config.hdrUrl ? normalizeEnvironmentHdrKey(config.hdrUrl) : null;
  return {
    ...config,
    hdrUrl: hdrUrl ?? config.hdrUrl,
    hdrPublicUrl: hdrUrl ? storageProvider.resolvePublicUrl(hdrUrl, req) : config.hdrPublicUrl ?? null,
  };
}

export function serializePlacement(req, placement) {
  const asset = placement.asset;
  return {
    id: placement.id,
    localId: placement.localId ?? placement.id,
    assetId: placement.assetId,
    asset: asset ? {
      id: asset.id,
      key: asset.key,
      kind: asset.kind,
      status: asset.status,
      sizeBytes: asset.sizeBytes != null ? Number(asset.sizeBytes) : null,
      publicUrl: storageProvider.resolvePublicUrl(asset.key, req),
      qualityVariants: serializeAssetQualityVariants(req, asset),
    } : null,
    modelUrl: asset?.key ? storageProvider.resolvePublicUrl(asset.key, req) : null,
    linkedProductId: placement.linkedProductId,
    productId: placement.linkedProductId,
    linkedProduct: placement.linkedProduct ? {
      id: placement.linkedProduct.id,
      name: placement.linkedProduct.name,
      status: placement.linkedProduct.status,
      modelAssetId: placement.linkedProduct.modelAssetId,
    } : null,
    product: placement.linkedProduct ? {
      id: placement.linkedProduct.id,
      name: placement.linkedProduct.name,
      status: placement.linkedProduct.status,
      modelAssetId: placement.linkedProduct.modelAssetId,
    } : null,
    instanceLabel: placement.instanceLabel,
    position: placement.position,
    rotation: placement.rotation,
    scale: placement.scale,
    visible: placement.visible,
    isInteractive: placement.isInteractive,
    isRoomShell: placement.isRoomShell === true,
    displayOrder: placement.displayOrder,
    focusCamera: placement.focusCamera,
    labelConfig: placement.labelConfig,
    overrides: placement.overrides,
  };
}

export function serializeAssetQualityVariants(req, asset) {
  return getValidAssetQualityJobs(asset)
    .map((job) => {
      const output = job.selectedOutputModelAsset;
      return {
        tier: job.tier,
        assetId: output.id,
        key: output.key,
        publicUrl: storageProvider.resolvePublicUrl(output.key, req),
        sizeBytes: output.sizeBytes != null ? Number(output.sizeBytes) : null,
        recipeVersion: job.recipeVersion,
        metrics: normalizeDerivativeMetrics(output.metadata?.derivative?.after),
      };
    })
    .sort((left, right) => qualityTierRank(left.tier) - qualityTierRank(right.tier));
}

export function buildShowroomQualityManifest(placements) {
  const visiblePlacements = (Array.isArray(placements) ? placements : [])
    .filter((placement) => placement?.visible !== false && placement?.asset?.kind === "MODEL");
  const assets = [...new Map(visiblePlacements
    .filter((placement) => placement.asset?.id && placement.asset?.key)
    .map((placement) => [placement.asset.id, placement.asset])).values()];
  const tiers = {
    HIGH: emptyManifestTier(),
    BALANCED: emptyManifestTier(),
    CONSTRAINED: emptyManifestTier(),
  };
  for (const asset of assets) {
    addManifestAsset(tiers.HIGH, asset.sizeBytes, asset.metadata?.modelComplexity);
    tiers.HIGH.completeAssetCount += 1;
    const variants = new Map(getValidAssetQualityJobs(asset).map((job) => [job.tier, job.selectedOutputModelAsset]));
    for (const tier of ["BALANCED", "CONSTRAINED"]) {
      const variant = variants.get(tier);
      if (!variant) {
        tiers[tier].missingVariantCount += 1;
        continue;
      }
      addManifestAsset(tiers[tier], variant.sizeBytes, variant.metadata?.derivative?.after);
      tiers[tier].completeAssetCount += 1;
    }
  }
  return {
    schemaVersion: 1,
    activeRecipeVersion: ACTIVE_DERIVATIVE_RECIPE_VERSION,
    distinctModelAssetCount: assets.length,
    placementCount: visiblePlacements.length,
    tiers,
    contentRecommendation: recommendContentTier(tiers.HIGH),
  };
}

function emptyManifestTier() {
  return {
    totalBytes: 0,
    totalTexturePixels: 0,
    maxTextureDimension: 0,
    totalTriangles: 0,
    completeAssetCount: 0,
    missingVariantCount: 0,
  };
}

function addManifestAsset(target, sizeBytes, metrics) {
  target.totalBytes += Number(sizeBytes ?? 0);
  target.totalTexturePixels += Number(metrics?.totalTexturePixels ?? 0);
  target.maxTextureDimension = Math.max(target.maxTextureDimension, Number(metrics?.maxTextureDimension ?? 0));
  target.totalTriangles += Number(metrics?.triangles ?? 0);
}

function normalizeDerivativeMetrics(metrics) {
  return {
    totalTexturePixels: Number(metrics?.totalTexturePixels ?? 0),
    maxTextureDimension: Number(metrics?.maxTextureDimension ?? 0),
    triangles: Number(metrics?.triangles ?? 0),
  };
}

function recommendContentTier(high) {
  if (high.totalTexturePixels > 128_000_000 || high.totalBytes > 100 * 1024 * 1024) return "CONSTRAINED";
  if (high.totalTexturePixels > 32_000_000 || high.totalBytes > 25 * 1024 * 1024) return "BALANCED";
  return "HIGH";
}

function qualityTierRank(tier) {
  return tier === "BALANCED" ? 0 : 1;
}

function getValidAssetQualityJobs(asset) {
  if (!asset || asset.kind !== "MODEL" || asset.status !== "READY" || !asset.contentSha256) return [];
  return (asset.derivativeSourceJobs ?? []).filter((job) => {
    const output = job.selectedOutputModelAsset;
    return job.status === "READY"
      && job.recipeVersion === ACTIVE_DERIVATIVE_RECIPE_VERSION
      && job.sourceFingerprint === asset.contentSha256
      && ["BALANCED", "CONSTRAINED"].includes(job.tier)
      && output?.kind === "MODEL"
      && output.status === "READY"
      && output.derivativeJobId === job.id
      && output.visibility === asset.visibility
      && output.organizationId === asset.organizationId
      && Boolean(output.key);
  });
}

export function normalizePlacements(placements, showroomId = null) {
  return (Array.isArray(placements) ? placements : []).map((placement, index) => ({
    id: normalizePublishedPlacementId(
      showroomId,
      getStableSceneId(placement, ["id", "localId"]).id ?? randomUUID(),
    ),
    assetId: placement.assetId,
    linkedProductId: placement.linkedProductId || null,
    instanceLabel: placement.instanceLabel ?? placement.label ?? null,
    position: isVec3(placement.position) ? placement.position : [0, 0, 0],
    rotation: isVec3(placement.rotation) ? placement.rotation : [0, 0, 0],
    scale: isVec3(placement.scale) ? placement.scale : [1, 1, 1],
    visible: placement.visible !== false,
    isInteractive: placement.isInteractive !== false,
    isRoomShell: placement.isRoomShell === true,
    displayOrder: Number.isInteger(placement.displayOrder) ? placement.displayOrder : index,
    focusCamera: placement.focusCamera ?? null,
    labelConfig: placement.labelConfig ?? null,
    overrides: placement.overrides ?? null,
  }));
}

function normalizePublishedPlacementId(showroomId, sceneId) {
  if (!showroomId) return sceneId;
  return `c${createHash("sha256").update(`${showroomId}\0${sceneId}`).digest("hex").slice(0, 31)}`;
}

function extractShowroomLiveFields(config) {
  return {
    name: String(config.name ?? "").trim(),
    slug: String(config.slug ?? "").trim(),
    description: config.description ?? null,
    spaceType: config.spaceType ?? "INFINITE_STUDIO",
    templateId: config.templateId ?? null,
    thumbnailAssetId: config.thumbnailAssetId ?? null,
    roomConfig: config.roomConfig ?? null,
    environmentConfig: config.environmentConfig ?? null,
    exteriorConfig: normalizeExteriorConfig(config.exteriorConfig),
    lightingConfig: config.lightingConfig ?? null,
    backgroundConfig: config.backgroundConfig ?? null,
    floorConfig: config.floorConfig ?? null,
    wallConfig: config.wallConfig ?? null,
    startCamera: config.startCamera ?? null,
    introConfig: config.introConfig ?? null,
    uiConfig: config.uiConfig ?? null,
  };
}

function snapshotPlacement(placement) {
  return {
    id: placement.id,
    localId: placement.id,
    assetId: placement.assetId,
    linkedProductId: placement.linkedProductId ?? null,
    instanceLabel: placement.instanceLabel ?? placement.linkedProduct?.name ?? null,
    position: placement.position ?? [0, 0, 0],
    rotation: placement.rotation ?? [0, 0, 0],
    scale: placement.scale ?? [1, 1, 1],
    visible: placement.visible !== false,
    isInteractive: placement.isInteractive !== false,
    isRoomShell: placement.isRoomShell === true,
    displayOrder: placement.displayOrder ?? 0,
    focusCamera: placement.focusCamera ?? null,
    labelConfig: placement.labelConfig ?? null,
    overrides: placement.overrides ?? null,
  };
}

function defaultRoomConfig() {
  return {
    width: 12,
    depth: 12,
    height: 4,
    wallColor: "#f3f4f6",
    floorColor: "#ffffff",
    walkSpeed: 3,
    eyeHeight: 1.7,
    lookSensitivity: 1,
    collisionDefault: true,
    spawnPoint: { position: [0, 0, 6], direction: [0, 0, -1] },
    navigation: defaultNavigationConfig(),
  };
}

function defaultNavigationConfig() {
  return {
    mode: "free_roam",
    waypoints: [],
    transitionSpeed: 2.5,
    minTransitionMs: 600,
    maxTransitionMs: 4000,
    easingId: "cinematic",
    headSwayIntensityDeg: 8,
    headSwayFrequency: 1,
    markerDistanceFadeEnabled: false,
    markerDistanceFadeRadius: 15,
    markerLabelsEnabled: true,
    markerOcclusionBehavior: "hide_when_occluded",
    markerShape: "orb",
    markerColor: "#38bdf8",
    markerScale: 1,
    markerOpacity: 0.9,
    markerGlowIntensity: 0.45,
    markerPulseIntensity: 0.08,
    markerLightIntensity: 0,
    introMode: "start_at_entry",
  };
}

function defaultLightingConfig() {
  // Values mirror frontend/src/canvas/sceneRenderDefaults.js — kept as plain
  // numbers/hex here since the backend doesn't share that module, but they
  // must not silently drift from it again (this exact drift, 0.8/1.2 here vs.
  // 0.6/1.0 on the frontend, was a real bug: any showroom with a null
  // lightingConfig read back flat pre-fix lighting even after the frontend
  // default was corrected).
  return {
    renderProfile: "studio-v2",
    sun: { syncExterior: true },
    ambientEnabled: true,
    ambientIntensity: 0.6,
    ambientSkyColor: "#ffffff",
    ambientGroundColor: "#3a3f47",
    dirEnabled: true,
    dirIntensity: 1.0,
    dirColor: "#ffffff",
    dirPosition: [...DEFAULT_DIRECTIONAL_POSITION],
    fillEnabled: true,
    fillIntensity: 0.35,
    fillColor: "#ffffff",
    fillPosition: [-5, 6, -5],
    shadowEnabled: true,
    exposure: 0.9,
    studioEnvironmentIntensity: 0.35,
    ceilingIntensityScale: 1,
    ceilingLights: [],
  };
}

function defaultEnvironmentConfig() {
  return { id: null, showBackground: false, intensity: 1, backgroundBlurriness: 0.35 };
}

function defaultExteriorConfig() {
  return {
    enabled: false,
    preset: "city",
    timeOfDay: "day",
    rotation: 0,
    horizon: 0,
    motion: "still",
    motionSpeed: 0.35,
  };
}

function normalizeExteriorConfig(config) {
  const source = objectOrEmpty(config);
  const defaults = defaultExteriorConfig();
  const presets = new Set(["city", "garden", "coast"]);
  const times = new Set(["dawn", "day", "dusk", "night"]);
  const motions = new Set(["still", "subtle", "lively"]);
  return {
    enabled: source.enabled === true,
    preset: presets.has(source.preset) ? source.preset : defaults.preset,
    timeOfDay: times.has(source.timeOfDay) ? source.timeOfDay : defaults.timeOfDay,
    rotation: isNumberInRange(source.rotation, -180, 180) ? source.rotation : defaults.rotation,
    horizon: isNumberInRange(source.horizon, -2, 2) ? source.horizon : defaults.horizon,
    motion: motions.has(source.motion) ? source.motion : defaults.motion,
    motionSpeed: isNumberInRange(source.motionSpeed, 0, 1) ? source.motionSpeed : defaults.motionSpeed,
  };
}

function validateExteriorConfig(config, errors) {
  if (config === undefined || config === null) return;
  const source = objectOrEmpty(config);
  if (typeof source.enabled !== "boolean") {
    errors.push(issue("INVALID_EXTERIOR_CONFIG", "exteriorConfig.enabled", "Exterior enabled must be a boolean"));
  }
  if (!["city", "garden", "coast"].includes(source.preset)) {
    errors.push(issue("INVALID_EXTERIOR_CONFIG", "exteriorConfig.preset", "Exterior preset is not supported"));
  }
  if (!["dawn", "day", "dusk", "night"].includes(source.timeOfDay)) {
    errors.push(issue("INVALID_EXTERIOR_CONFIG", "exteriorConfig.timeOfDay", "Exterior time of day is not supported"));
  }
  if (!["still", "subtle", "lively"].includes(source.motion)) {
    errors.push(issue("INVALID_EXTERIOR_CONFIG", "exteriorConfig.motion", "Exterior motion is not supported"));
  }
  for (const [field, value, min, max] of [
    ["rotation", source.rotation, -180, 180],
    ["horizon", source.horizon, -2, 2],
    ["motionSpeed", source.motionSpeed, 0, 1],
  ]) {
    if (!isNumberInRange(value, min, max)) {
      errors.push(issue("INVALID_EXTERIOR_CONFIG", `exteriorConfig.${field}`, `Exterior ${field} must be between ${min} and ${max}`));
    }
  }
}

function defaultStartCamera() {
  return { position: [0, 2, 8], target: [0, 1, 0], fov: 60 };
}

function defaultUiConfig() {
  return { showProductList: true, allowScreenshot: true, allowFullscreen: true, allowHideUi: true };
}

function objectOrEmpty(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function isVec3(value) {
  return Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === "number" && Number.isFinite(n));
}

export async function preflightShowroomPublishAssets(showroomId, client = prisma, { candidate = null } = {}) {
  if (!storageConfig.publicVerification.verifyOnValidate && !storageConfig.publicVerification.enforceAtPublish) {
    return { checked: 0, skipped: 0, unavailable: 0 };
  }
  const showroom = candidate?.showroom ?? await client.showroom.findUnique({
    where: { id: showroomId },
    select: {
      thumbnailAssetId: true,
      templateId: true,
      environmentConfig: true,
      draft: { select: { configSnapshot: true } },
    },
  });
  if (!showroom) throw new ApiError(404, "Showroom not found");
  const config = candidate?.rawConfigSnapshot ?? (showroom.draft?.configSnapshot && typeof showroom.draft.configSnapshot === "object"
    ? showroom.draft.configSnapshot
    : {});
  const references = [];
  const addId = (assetId, purpose) => { if (assetId) references.push({ assetId, key: null, purpose }); };
  addId(config.thumbnailAssetId ?? showroom.thumbnailAssetId, "thumbnail");
  for (const item of Array.isArray(config.gallery) ? config.gallery : []) {
    if (item?.assetId ?? item?.imageAssetId) addId(item.assetId ?? item.imageAssetId, "gallery");
    else if (item?.key) references.push({ assetId: null, key: item.key, purpose: "gallery" });
  }
  for (const placement of Array.isArray(config.placements) ? config.placements : []) addId(placement?.assetId, "placement");

  const environmentId = config.environmentConfig?.environmentId ?? config.environmentConfig?.id ?? showroom.environmentConfig?.id;
  if (environmentId) {
    const environment = await client.environment.findUnique({ where: { id: environmentId }, select: { hdrAssetId: true } });
    addId(environment?.hdrAssetId, "environment");
  }
  const templateId = config.templateId ?? showroom.templateId;
  if (templateId) {
    const template = await client.showroomTemplate.findUnique({ where: { id: templateId }, select: { modelAssetId: true } });
    addId(template?.modelAssetId, "template");
  }
  return refreshPublicVerificationForAssets(references, client);
}

const MIN_PLACEMENT_SCALE = 0.01;

function isPositiveScale(value) {
  return isVec3(value) && value.every((component) => component >= MIN_PLACEMENT_SCALE);
}

function findInvalidPlacementScale(placements) {
  if (!Array.isArray(placements)) return null;
  const index = placements.findIndex((placement) => !isPositiveScale(placement?.scale));
  if (index < 0) return null;
  return issue(
    "PLACEMENT_INVALID_SCALE",
    `placements.${index}.scale`,
    "Placement scale components must be finite numbers greater than or equal to 0.01",
  );
}

function isNumberInRange(value, min, max) {
  return typeof value === "number"
    && Number.isFinite(value)
    && value >= min
    && value <= max;
}

function horizontalLength(value) {
  if (!isVec3(value)) return 0;
  return Math.hypot(value[0], value[2]);
}

function issue(code, field, message) {
  return { code, field, message };
}

// Mirrors frontend/src/showroom-v2/roomGeometry.js getMovementBounds — duplicated
// rather than cross-imported because backend and frontend are separate packages.
// Keep the constants (WALL_THICKNESS, visitor radius, room defaults) in sync if
// either side changes its movement-bounds rules.
export function validateCeilingLights(lightingConfig, errors, warnings) {
  const lights = Array.isArray(lightingConfig.ceilingLights) ? lightingConfig.ceilingLights : [];
  const validationIssues = lightingConfig.renderProfile === "studio-v2" ? errors : warnings;
  errors.push(...validateSceneCollectionIds(lights, {
    path: "lightingConfig.ceilingLights",
    label: "Ceiling light",
    codePrefix: "CEILING_LIGHT",
  }));
  if (
    lightingConfig.transparentShadowMode !== undefined
    && !["legacy", "pass-through"].includes(lightingConfig.transparentShadowMode)
  ) {
    validationIssues.push(issue(
      "INVALID_TRANSPARENT_SHADOW_MODE",
      "lightingConfig.transparentShadowMode",
      "Transparent shadow mode must be legacy or pass-through",
    ));
  }
  if (lightingConfig.sun !== undefined) {
    const sun = lightingConfig.sun;
    if (!sun || typeof sun !== "object" || Array.isArray(sun)) {
      validationIssues.push(issue(
        "INVALID_SUN_CONFIG",
        "lightingConfig.sun",
        "Sun settings must be an object",
      ));
    } else if (sun.syncExterior !== undefined && typeof sun.syncExterior !== "boolean") {
      validationIssues.push(issue(
        "INVALID_SUN_SYNC_EXTERIOR",
        "lightingConfig.sun.syncExterior",
        "Sun exterior sync must be a boolean",
      ));
    }
  }
  if (lightingConfig.dirTarget !== undefined && !isVec3(lightingConfig.dirTarget)) {
    validationIssues.push(issue(
      "INVALID_DIRECTIONAL_LIGHT_TARGET",
      "lightingConfig.dirTarget",
      "Directional light target must be [x,y,z]",
    ));
  }
  const effectiveDirectionalPosition = isVec3(lightingConfig.dirPosition)
    ? lightingConfig.dirPosition
    : DEFAULT_DIRECTIONAL_POSITION;
  if (
    isVec3(lightingConfig.dirTarget)
    && Math.hypot(
      lightingConfig.dirTarget[0] - effectiveDirectionalPosition[0],
      lightingConfig.dirTarget[1] - effectiveDirectionalPosition[1],
      lightingConfig.dirTarget[2] - effectiveDirectionalPosition[2],
    ) < 0.001
  ) {
    validationIssues.push(issue(
      "INVALID_DIRECTIONAL_LIGHT_DIRECTION",
      "lightingConfig.dirTarget",
      "Directional light target must differ from its position",
    ));
  }
  if (
    lightingConfig.dirShadowIntensity !== undefined
    && !isNumberInRange(lightingConfig.dirShadowIntensity, 0, 1)
  ) {
    validationIssues.push(issue(
      "INVALID_DIRECTIONAL_SHADOW_INTENSITY",
      "lightingConfig.dirShadowIntensity",
      "Directional shadow intensity must be between 0 and 1",
    ));
  }
  if (
    lightingConfig.dirShadowBlurSamples !== undefined
    && (
      !Number.isInteger(lightingConfig.dirShadowBlurSamples)
      || !isNumberInRange(lightingConfig.dirShadowBlurSamples, 1, 16)
    )
  ) {
    validationIssues.push(issue(
      "INVALID_DIRECTIONAL_SHADOW_BLUR_SAMPLES",
      "lightingConfig.dirShadowBlurSamples",
      "Directional shadow blur samples must be an integer between 1 and 16",
    ));
  }

  if (lightingConfig.postProcessing !== undefined) {
    const postProcessing = lightingConfig.postProcessing;
    if (!postProcessing || typeof postProcessing !== "object" || Array.isArray(postProcessing)) {
      validationIssues.push(issue(
        "INVALID_POST_PROCESSING",
        "lightingConfig.postProcessing",
        "Post-processing settings must be an object",
      ));
    } else {
      if (postProcessing.enabled !== undefined && typeof postProcessing.enabled !== "boolean") {
        validationIssues.push(issue(
          "INVALID_POST_PROCESSING_ENABLED",
          "lightingConfig.postProcessing.enabled",
          "Post-processing enabled must be a boolean",
        ));
      }
      const ambientOcclusion = postProcessing.ambientOcclusion;
      if (ambientOcclusion !== undefined) {
        if (!ambientOcclusion || typeof ambientOcclusion !== "object" || Array.isArray(ambientOcclusion)) {
          validationIssues.push(issue(
            "INVALID_AMBIENT_OCCLUSION",
            "lightingConfig.postProcessing.ambientOcclusion",
            "Ambient occlusion settings must be an object",
          ));
        } else {
          if (ambientOcclusion.enabled !== undefined && typeof ambientOcclusion.enabled !== "boolean") {
            validationIssues.push(issue(
              "INVALID_AMBIENT_OCCLUSION_ENABLED",
              "lightingConfig.postProcessing.ambientOcclusion.enabled",
              "Ambient occlusion enabled must be a boolean",
            ));
          }
          if (
            ambientOcclusion.intensity !== undefined
            && !isNumberInRange(ambientOcclusion.intensity, 0, 2)
          ) {
            validationIssues.push(issue(
              "INVALID_AMBIENT_OCCLUSION_INTENSITY",
              "lightingConfig.postProcessing.ambientOcclusion.intensity",
              "Ambient occlusion intensity must be between 0 and 2",
            ));
          }
        }
      }
      const bloom = postProcessing.bloom;
      if (bloom !== undefined) {
        if (!bloom || typeof bloom !== "object" || Array.isArray(bloom)) {
          validationIssues.push(issue(
            "INVALID_BLOOM",
            "lightingConfig.postProcessing.bloom",
            "Bloom settings must be an object",
          ));
        } else {
          if (bloom.enabled !== undefined && typeof bloom.enabled !== "boolean") {
            validationIssues.push(issue(
              "INVALID_BLOOM_ENABLED",
              "lightingConfig.postProcessing.bloom.enabled",
              "Bloom enabled must be a boolean",
            ));
          }
          if (bloom.strength !== undefined && !isNumberInRange(bloom.strength, 0, 2)) {
            validationIssues.push(issue(
              "INVALID_BLOOM_STRENGTH",
              "lightingConfig.postProcessing.bloom.strength",
              "Bloom strength must be between 0 and 2",
            ));
          }
          if (bloom.radius !== undefined && !isNumberInRange(bloom.radius, 0, 1)) {
            validationIssues.push(issue(
              "INVALID_BLOOM_RADIUS",
              "lightingConfig.postProcessing.bloom.radius",
              "Bloom radius must be between 0 and 1",
            ));
          }
          if (bloom.threshold !== undefined && !isNumberInRange(bloom.threshold, 0, 2)) {
            validationIssues.push(issue(
              "INVALID_BLOOM_THRESHOLD",
              "lightingConfig.postProcessing.bloom.threshold",
              "Bloom threshold must be between 0 and 2",
            ));
          }
        }
      }
    }
  }

  if (lights.length > MAX_CEILING_LIGHTS) {
    errors.push(issue("TOO_MANY_CEILING_LIGHTS", "lightingConfig.ceilingLights", `Showroom has ${lights.length} ceiling lights; 12 is the publish limit`));
  }

  const shadowSpotCount = lights.filter((light) => light?.type === "spot" && light.castShadow === true).length;
  if (shadowSpotCount > 2) {
    errors.push(issue("TOO_MANY_SHADOW_SPOTLIGHTS", "lightingConfig.ceilingLights", "At most 2 spotlights may request shadows"));
  }

  lights.forEach((light, index) => {
    const prefix = `lightingConfig.ceilingLights[${index}]`;
    if (!["panel", "spot"].includes(light?.type)) {
      validationIssues.push(issue("INVALID_CEILING_LIGHT_TYPE", `${prefix}.type`, "Ceiling light type must be panel or spot"));
    }
    if (!isVec3(light?.position)) {
      validationIssues.push(issue("INVALID_CEILING_LIGHT_POSITION", `${prefix}.position`, "Ceiling light position must be [x,y,z]"));
    }
    if (light?.intensity !== undefined && !isNumberInRange(light.intensity, 0, 20)) {
      validationIssues.push(issue("INVALID_CEILING_LIGHT_INTENSITY", `${prefix}.intensity`, "Ceiling light intensity must be between 0 and 20"));
    }
    if (light?.type === "panel") {
      if (light.width !== undefined && !isNumberInRange(light.width, 0.1, 8)) {
        validationIssues.push(issue("INVALID_CEILING_LIGHT_WIDTH", `${prefix}.width`, "Panel light width must be between 0.1 and 8"));
      }
      if (light.height !== undefined && !isNumberInRange(light.height, 0.1, 8)) {
        validationIssues.push(issue("INVALID_CEILING_LIGHT_HEIGHT", `${prefix}.height`, "Panel light height must be between 0.1 and 8"));
      }
      if (!isVec3(light.rotation)) {
        validationIssues.push(issue("INVALID_CEILING_LIGHT_ROTATION", `${prefix}.rotation`, "Panel light rotation must be [x,y,z]"));
      }
    }
    if (light?.type === "spot") {
      if (!isVec3(light.target)) {
        validationIssues.push(issue("INVALID_CEILING_LIGHT_TARGET", `${prefix}.target`, "Spotlight target must be [x,y,z]"));
      }
      if (light.angle !== undefined && !isNumberInRange(light.angle, 0.1, 1.2)) {
        validationIssues.push(issue("INVALID_CEILING_LIGHT_ANGLE", `${prefix}.angle`, "Spotlight angle must be between 0.1 and 1.2"));
      }
      if (light.penumbra !== undefined && !isNumberInRange(light.penumbra, 0, 1)) {
        validationIssues.push(issue("INVALID_CEILING_LIGHT_PENUMBRA", `${prefix}.penumbra`, "Spotlight penumbra must be between 0 and 1"));
      }
      if (light.distance !== undefined && !isNumberInRange(light.distance, 0, 50)) {
        validationIssues.push(issue("INVALID_CEILING_LIGHT_DISTANCE", `${prefix}.distance`, "Spotlight distance must be between 0 and 50"));
      }
    }
  });
}

export function validateLocalLights(lightingConfig, errors) {
  if (lightingConfig.localLights !== undefined && !Array.isArray(lightingConfig.localLights)) {
    errors.push(issue(
      "INVALID_LOCAL_LIGHTS",
      "lightingConfig.localLights",
      "Local lights must be an array",
    ));
    return;
  }
  const lights = Array.isArray(lightingConfig.localLights) ? lightingConfig.localLights : [];
  const ceilingLightIds = new Set(
    (Array.isArray(lightingConfig.ceilingLights) ? lightingConfig.ceilingLights : [])
      .map((light) => typeof light?.id === "string" ? light.id.trim() : "")
      .filter(Boolean),
  );
  if (lights.length > MAX_LOCAL_LIGHTS) {
    errors.push(issue(
      "TOO_MANY_LOCAL_LIGHTS",
      "lightingConfig.localLights",
      `Showroom has ${lights.length} local lights; ${MAX_LOCAL_LIGHTS} is the publish limit`,
    ));
  }

  const lightIds = new Set();
  lights.forEach((light, index) => {
    const prefix = `lightingConfig.localLights[${index}]`;
    const lightId = typeof light?.id === "string" ? light.id.trim() : "";
    if (!lightId) {
      errors.push(issue("MISSING_LOCAL_LIGHT_ID", `${prefix}.id`, "Local light id is required"));
    } else if (lightIds.has(lightId)) {
      errors.push(issue("DUPLICATE_LOCAL_LIGHT_ID", `${prefix}.id`, "Local light ids must be unique"));
    } else if (ceilingLightIds.has(lightId)) {
      errors.push(issue(
        "DUPLICATE_LIGHT_ID_ACROSS_COLLECTIONS",
        `${prefix}.id`,
        "Ceiling and local light ids must be unique across the showroom",
      ));
    } else {
      lightIds.add(lightId);
    }
    if (light?.type !== "point") {
      errors.push(issue("INVALID_LOCAL_LIGHT_TYPE", `${prefix}.type`, "Local light type must be point"));
    }
    if (light?.enabled !== undefined && typeof light.enabled !== "boolean") {
      errors.push(issue("INVALID_LOCAL_LIGHT_ENABLED", `${prefix}.enabled`, "Local light enabled must be a boolean"));
    }
    if (!isVec3(light?.position)) {
      errors.push(issue("INVALID_LOCAL_LIGHT_POSITION", `${prefix}.position`, "Local light position must be [x,y,z]"));
    }
    if (light?.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(light.color))) {
      errors.push(issue("INVALID_LOCAL_LIGHT_COLOR", `${prefix}.color`, "Local light color must be a six-digit hex color"));
    }
    if (light?.intensity !== undefined && !isNumberInRange(light.intensity, 0, 50)) {
      errors.push(issue("INVALID_LOCAL_LIGHT_INTENSITY", `${prefix}.intensity`, "Local light intensity must be between 0 and 50"));
    }
    if (light?.distance !== undefined && !isNumberInRange(light.distance, 0, 50)) {
      errors.push(issue("INVALID_LOCAL_LIGHT_DISTANCE", `${prefix}.distance`, "Local light distance must be between 0 and 50"));
    }
    if (light?.decay !== undefined && light.decay !== 2) {
      errors.push(issue("INVALID_LOCAL_LIGHT_DECAY", `${prefix}.decay`, "Local point-light decay must be 2"));
    }
    if (light?.castShadow !== undefined && light.castShadow !== false) {
      errors.push(issue("LOCAL_LIGHT_SHADOW_UNSUPPORTED", `${prefix}.castShadow`, "Local point-light shadows are not supported"));
    }
  });
}

function getWaypointMovementBounds(spaceType, roomConfig) {
  if (spaceType === "INFINITE_STUDIO") {
    const radius = isNumberInRange(roomConfig?.visitorRadius, 5, Infinity)
      ? Number(roomConfig.visitorRadius)
      : DEFAULT_VISITOR_RADIUS;
    return { minX: -radius, maxX: radius, minZ: -radius, maxZ: radius };
  }
  const width = isNumberInRange(roomConfig?.width, 0.1, Infinity) ? Number(roomConfig.width) : DEFAULT_ROOM_WIDTH;
  const depth = isNumberInRange(roomConfig?.depth, 0.1, Infinity) ? Number(roomConfig.depth) : DEFAULT_ROOM_DEPTH;
  return {
    minX: -(width / 2) + WALL_THICKNESS,
    maxX: width / 2 - WALL_THICKNESS,
    minZ: -(depth / 2) + WALL_THICKNESS,
    maxZ: depth / 2 - WALL_THICKNESS,
  };
}

function validateWaypointGraph(navigation, spaceType, roomConfig, errors, warnings) {
  const waypoints = Array.isArray(navigation?.waypoints) ? navigation.waypoints : [];
  validateWaypointPresentation(navigation, errors);
  if (waypoints.length === 0) {
    errors.push(issue("MISSING_WAYPOINTS", "roomConfig.navigation.waypoints", "At least one waypoint is required in Guided waypoints mode"));
    return;
  }

  const entryWaypoints = waypoints.filter((w) => w?.isEntry === true);
  if (entryWaypoints.length !== 1) {
    errors.push(issue(
      "INVALID_ENTRY_WAYPOINT",
      "roomConfig.navigation.waypoints",
      entryWaypoints.length === 0
        ? "Exactly one waypoint must be marked as the entry point (none found)"
        : `Exactly one waypoint must be marked as the entry point (found ${entryWaypoints.length})`,
    ));
  }

  // Missing/duplicate waypoint ids are already reported by the
  // validateSceneCollectionIds(config.roomConfig.navigation.waypoints, ...)
  // call in validateShowroomDraftForPublish (QUA-001); this Set exists only
  // for the connectsTo edge-target lookups below.
  const idSet = new Set(waypoints.map((w) => w?.id));
  const bounds = getWaypointMovementBounds(spaceType, roomConfig);

  waypoints.forEach((waypoint, index) => {
    const prefix = `roomConfig.navigation.waypoints[${index}]`;
    if (!isVec3(waypoint?.position)) {
      errors.push(issue("INVALID_WAYPOINT_POSITION", `${prefix}.position`, "Waypoint position must be [x,y,z]"));
    } else {
      const [x, , z] = waypoint.position;
      if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) {
        errors.push(issue("INVALID_WAYPOINT_POSITION", `${prefix}.position`, "Waypoint position is outside the walkable area"));
      }
    }

    if (!isNumberInRange(waypoint?.facingYaw, 0, 360) || !isNumberInRange(waypoint?.facingPitch ?? 0, -85, 85)) {
      errors.push(issue("INVALID_WAYPOINT_FACING", `${prefix}.facingYaw`, "Waypoint facing yaw must be 0-360 degrees and pitch must be -85 to 85 degrees"));
    }

    const connectsTo = Array.isArray(waypoint?.connectsTo) ? waypoint.connectsTo : [];
    connectsTo.forEach((targetId) => {
      if (!idSet.has(targetId)) {
        errors.push(issue("INVALID_WAYPOINT_EDGE", `${prefix}.connectsTo`, `Waypoint connects to unknown waypoint id "${targetId}"`));
      }
    });
  });

  if (waypoints.length > MANY_WAYPOINTS_WARNING) {
    warnings.push(issue("MANY_WAYPOINTS", "roomConfig.navigation.waypoints", `Showroom has ${waypoints.length} waypoints; consider simplifying the navigation graph`));
  }

  if (entryWaypoints.length === 1) {
    const reachable = new Set([entryWaypoints[0].id]);
    const queue = [entryWaypoints[0].id];
    const byId = new Map(waypoints.map((w) => [w.id, w]));
    while (queue.length > 0) {
      const current = byId.get(queue.shift());
      const connectsTo = Array.isArray(current?.connectsTo) ? current.connectsTo : [];
      connectsTo.forEach((targetId) => {
        if (!reachable.has(targetId)) {
          reachable.add(targetId);
          queue.push(targetId);
        }
      });
    }
    const unreachable = waypoints.filter((w) => !reachable.has(w?.id));
    if (unreachable.length > 0) {
      warnings.push(issue(
        "UNREACHABLE_WAYPOINT",
        "roomConfig.navigation.waypoints",
        `${unreachable.length} waypoint(s) are not reachable from the entry point: ${unreachable.map((w) => w.label || w.id).join(", ")}`,
      ));
    }
  }
}

function validateWaypointPresentation(navigation, errors) {
  const fields = [
    ["markerScale", 0.5, 2],
    ["markerOpacity", 0.1, 1],
    ["markerGlowIntensity", 0, 1],
    ["markerPulseIntensity", 0, 0.3],
    ["markerLightIntensity", 0, 3],
  ];
  const validShape = navigation?.markerShape === undefined || ["orb", "ring", "diamond"].includes(navigation.markerShape);
  const validColor = navigation?.markerColor === undefined || /^#[0-9a-f]{6}$/i.test(navigation.markerColor);
  const validNumbers = fields.every(([field, min, max]) => navigation?.[field] === undefined || isNumberInRange(navigation[field], min, max));
  if (!validShape || !validColor || !validNumbers) {
    errors.push(issue("INVALID_MARKER_CONFIG", "roomConfig.navigation", "Waypoint marker settings are outside the supported range"));
  }
}
