import { randomUUID } from "node:crypto";
import prisma from "./prisma.js";
import { getAssetPublishIssue, refreshPublicVerificationForAssets } from "./assetService.js";
import { normalizeGalleryItems, validateGalleryForPublish } from "./productGallery.js";
import { canAccessResource, isSystemActor } from "./authz.js";
import { assertProductReferencesUsable, collectProductAssetReferences } from "./referencedAssets.js";
import { assertProductDraftReferencesAccessible } from "./productReferenceAccess.js";
import { createPreviewToken } from "./previewTokenService.js";
import { storageConfig, storageProvider } from "./storageProvider.js";
import { ApiError } from "../middleware/errors.js";
import { getProductEnvironmentId, normalizeProductEnvironmentConfig } from "./productEnvironmentService.js";
import { evaluateModelComplexity } from "./modelComplexity.js";
import { normalizeProductConfigSnapshot } from "./configSnapshotVersioning.js";
import { getStableSceneId, validateSceneCollectionIds } from "./sceneIdentity.js";
import { normalizeProductLightingConfig, validateProductLightingConfig } from "./productLightingConfig.js";
import { validateProductExperienceConfig } from "./productExperienceConfig.js";
import { isProductViewMode } from "../../../shared/productViewModes.js";
import { validateProductBackgroundConfig } from "../../../shared/productBackgroundConfig.js";

const GLB_WARNING_BYTES = 10_000_000;   // 10 MB
const GLB_MAX_BYTES = 100_000_000;      // 100 MB
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const ORIGINAL_COLOR_ID = "original";

export const productEditorInclude = {
  modelAsset: { select: { id: true, key: true, kind: true, status: true, sizeBytes: true, validationErrors: true, metadata: true } },
  thumbnailAsset: { select: { id: true, key: true, kind: true, status: true } },
  hotspots: { orderBy: { displayOrder: "asc" } },
  tourSteps: true,
  colors: true,
  materials: true,
  draft: true,
  publishedConfig: true,
};

/**
 * Upsert a product draft, merging `configPatch` over the stored snapshot and
 * bumping the optimistic `revision`.
 *
 * @param {object} [options]
 * @param {import("@prisma/client").PrismaClient} [options.client]
 * @param {number} [options.baseRevision] When provided, the update only lands
 *   if the stored revision still equals it; otherwise a 409 DRAFT_REVISION_CONFLICT
 *   is thrown so a stale client cannot clobber a newer draft.
 * @param {boolean} [options.replace] Replace the complete snapshot instead of
 *   applying a partial patch. Reserved for explicit recovery operations.
 */
export async function upsertDraft(productId, configPatch, { client = prisma, baseRevision, replace = false } = {}) {
  const existing = await client.productDraft.findUnique({ where: { productId } });

  if (existing) {
    const nextConfig = normalizeDraftEnvironment(configPatch && typeof configPatch === "object" ? configPatch : {});
    const merged = normalizeProductConfigSnapshot(replace
      ? nextConfig
      : {
          ...(existing.configSnapshot && typeof existing.configSnapshot === "object"
            ? existing.configSnapshot
            : {}),
          ...nextConfig,
        });
    assertValidProductLightingConfiguration(merged);
    const listProjection = buildDraftListProjection(merged, existing);

    if (baseRevision != null) {
      // Conditional write: a concurrent save that already advanced the revision
      // makes this match 0 rows → the caller's edit is stale.
      const result = await client.productDraft.updateMany({
        where: { productId, revision: baseRevision },
        data: { configSnapshot: merged, ...listProjection, revision: { increment: 1 } },
      });
      if (result.count === 0) {
        throw new ApiError(409, "Draft has changed since it was last loaded", {
          code: "DRAFT_REVISION_CONFLICT",
          currentRevision: existing.revision,
        });
      }
      return client.productDraft.findUnique({ where: { productId } });
    }

    return client.productDraft.update({
      where: { productId },
      data: { configSnapshot: merged, ...listProjection, revision: { increment: 1 } },
    });
  }

  if (baseRevision != null && baseRevision !== 0) {
    throw new ApiError(409, "Draft has changed since it was last loaded", {
      code: "DRAFT_REVISION_CONFLICT",
      currentRevision: 0,
    });
  }

  const configSnapshot = normalizeProductConfigSnapshot(normalizeDraftEnvironment(configPatch && typeof configPatch === "object" ? configPatch : {}));
  assertValidProductLightingConfiguration(configSnapshot);
  try {
    return await client.productDraft.create({
      data: {
        id: randomUUID(),
        productId,
        configSnapshot,
        ...buildDraftListProjection(configSnapshot),
        revision: 1,
        ...createPreviewToken(),
      },
    });
  } catch (error) {
    // A competing first edit may have inserted the draft after our read. Do
    // not turn that race into a last-write-wins create; surface the same
    // revision conflict contract used by existing drafts.
    if (baseRevision === 0 && error?.code === "P2002") {
      const current = await client.productDraft.findUnique({ where: { productId } });
      throw new ApiError(409, "Draft has changed since it was last loaded", {
        code: "DRAFT_REVISION_CONFLICT",
        currentRevision: current?.revision ?? 1,
      });
    }
    throw error;
  }
}

function buildDraftListProjection(configSnapshot, previous = {}) {
  const name = typeof configSnapshot?.name === "string" ? configSnapshot.name.trim() : "";
  const hasDescription = Object.prototype.hasOwnProperty.call(configSnapshot ?? {}, "description")
    && (typeof configSnapshot.description === "string" || configSnapshot.description === null);

  return {
    listName: name || previous.listName || "",
    ...(hasDescription
      ? { listDescription: configSnapshot.description }
      : { listDescription: previous.listDescription ?? null }),
  };
}

export async function validateProductDraftForPublish(productId, actor, client = prisma, options = {}) {
  const product = await client.product.findUnique({
    where: { id: productId },
    include: { modelAsset: true, draft: true },
  });
  if (!product) throw new ApiError(404, "Product not found");

  const config = normalizeProductConfigSnapshot((product.draft?.configSnapshot &&
    typeof product.draft.configSnapshot === "object")
    ? product.draft.configSnapshot
    : {});

  await assertProductDraftReferencesAccessible(
    actor,
    {
      ...config,
      modelAssetId: config.modelAssetId ?? product.modelAssetId,
      thumbnailAssetId: config.thumbnailAssetId ?? product.thumbnailAssetId,
    },
    client,
    options,
  );

  const errors = [];
  const warnings = [];

  errors.push(...validateProductViewMode(config.viewMode));
  errors.push(...validateProductLightingConfig(config.lightingConfig, { viewMode: config.viewMode }));
  errors.push(...validateProductExperienceConfig(config.experienceConfig, config));

  errors.push(...validateSceneCollectionIds(config.gallery, {
    path: "gallery",
    label: "Gallery item",
    codePrefix: "GALLERY_ITEM",
  }));

  const name = (config.name ?? product.name ?? "").trim();
  if (!name) errors.push({ code: "MISSING_NAME", field: "name", message: "Product name is required" });

  const slug = (config.slug ?? product.slug ?? "").trim();
  if (!slug) {
    errors.push({ code: "MISSING_SLUG", field: "slug", message: "Product slug is required" });
  } else {
    const slugOwner = await client.product.findFirst({
      where: {
        slug,
        id: { not: productId },
      },
      select: { id: true },
    });
    if (slugOwner) {
      errors.push({
        code: "SLUG_ALREADY_EXISTS",
        field: "slug",
        message: `Product slug "${slug}" is already used by another product`,
      });
    }
  }

  const modelAssetId = config.modelAssetId ?? product.modelAssetId;
  if (!modelAssetId) {
    errors.push({ code: "MISSING_MODEL", field: "modelAssetId", message: "A 3D model asset is required to publish" });
  } else {
    const asset = await client.asset.findUnique({ where: { id: modelAssetId } });
    const assetIssue = getAssetPublishIssue(asset, "MODEL", "model asset", { field: "modelAssetId" });
    if (assetIssue) {
      errors.push(assetIssue.code.startsWith("PUBLIC_ASSET_")
        ? assetIssue
        : { ...assetIssue, code: "MODEL_NOT_READY", field: "modelAssetId" });
    } else if (asset?.sizeBytes) {
      const bytes = Number(asset.sizeBytes);
      if (bytes > GLB_MAX_BYTES) {
        errors.push({ code: "MODEL_TOO_LARGE", field: "modelAssetId", message: `Model exceeds the 100 MB hard limit (${formatMb(bytes)} MB)` });
      } else if (bytes > GLB_WARNING_BYTES) {
        warnings.push({ code: "MODEL_LARGE", field: "modelAssetId", message: `Model is ${formatMb(bytes)} MB — consider optimising below 10 MB for faster loading` });
      }
    }
    if (!assetIssue) {
      const budget = evaluateModelComplexity(asset?.metadata?.modelComplexity);
      if (budget.level === "hard_exceeded") {
        errors.push({
          code: "MODEL_COMPLEXITY_HARD_LIMIT",
          field: "modelAssetId",
          message: `Model exceeds hard complexity limits: ${budget.violations.map((item) => item.metric).join(", ")}`,
        });
      } else if (budget.level === "recommended_exceeded") {
        warnings.push({
          code: "MODEL_COMPLEXITY_RECOMMENDED",
          field: "modelAssetId",
          message: `Model exceeds recommended complexity limits: ${budget.violations.map((item) => item.metric).join(", ")}`,
        });
      } else if (budget.level === "unknown") {
        warnings.push({
          code: "MODEL_COMPLEXITY_UNKNOWN",
          field: "modelAssetId",
          message: "Model complexity has not been calculated; revalidate the asset before rollout",
        });
      }
    }
  }

  if (config.viewMode === "experience" && config.experienceConfig?.roomAssetId) {
    const roomAsset = await client.asset.findUnique({
      where: { id: config.experienceConfig.roomAssetId },
      include: { tags: { select: { tag: true } } },
    });
    const roomIssue = getAssetPublishIssue(roomAsset, "MODEL", "experience room", {
      field: "experienceConfig.roomAssetId",
    });
    if (roomIssue) {
      errors.push(roomIssue.code.startsWith("PUBLIC_ASSET_")
        ? roomIssue
        : { ...roomIssue, code: "EXPERIENCE_ROOM_NOT_READY", field: "experienceConfig.roomAssetId" });
    } else if (!roomAsset.tags.some(({ tag }) => tag === "PRODUCT_EXPERIENCE_ROOM")) {
      errors.push({
        code: "EXPERIENCE_ROOM_NOT_TAGGED",
        field: "experienceConfig.roomAssetId",
        message: "Experience room must be tagged for Product Experience",
      });
    }
  }

  if (config.introConfig?.enabled !== true || config.introConfig?.autoPlay !== true) {
    errors.push({
      code: "INTRO_ANIMATION_REQUIRED",
      field: "introConfig",
      message: "An enabled intro animation is required to publish",
    });
  }

  const thumbnailAssetId = config.thumbnailAssetId ?? product.thumbnailAssetId;
  if (!thumbnailAssetId) warnings.push({ code: "MISSING_THUMBNAIL", field: "thumbnailAssetId", message: "A thumbnail image is recommended" });
  await validateGalleryForPublish(config, product, errors, warnings, client);

  const environmentId = getProductEnvironmentId(config.environmentConfig);
  if (config.environmentConfig && environmentId) {
    const environment = await client.environment.findUnique({
      where: { id: environmentId },
      include: { hdrAsset: true },
    });
    if (!environment) {
      errors.push({ code: "ENVIRONMENT_NOT_FOUND", field: "environmentConfig.environmentId", message: "Selected environment was not found" });
    } else if (environment.status !== "PUBLIC") {
      errors.push({ code: "ENVIRONMENT_NOT_PUBLIC", field: "environmentConfig.environmentId", message: `Selected environment "${environment.name}" is not PUBLIC` });
    } else {
      const environmentIssue = getAssetPublishIssue(environment.hdrAsset, "HDR", "environment HDR", { field: "environmentConfig.environmentId" });
      if (environmentIssue) {
        errors.push(environmentIssue.code.startsWith("PUBLIC_ASSET_")
          ? environmentIssue
          : { ...environmentIssue, code: "ENVIRONMENT_NOT_READY", field: "environmentConfig.environmentId" });
      }
    }
  }

  const description = (config.description ?? product.description ?? "").trim();
  if (!description) warnings.push({ code: "MISSING_DESCRIPTION", field: "description", message: "A description is recommended" });

  const colors = Array.isArray(config.colors) ? config.colors : [];
  const materials = Array.isArray(config.materials) ? config.materials : [];
  const steps = Array.isArray(config.tour?.steps) ? config.tour.steps : [];
  const hotspots = Array.isArray(config.hotspots) ? config.hotspots : [];
  errors.push(
    ...validateSceneCollectionIds(hotspots, {
      path: "hotspots",
      label: "Hotspot",
      codePrefix: "HOTSPOT",
      idKeys: ["localId"],
    }),
    ...validateSceneCollectionIds(steps, {
      path: "tour.steps",
      label: "Tour step",
      codePrefix: "TOUR_STEP",
      idKeys: ["localId"],
    }),
    ...validateSceneCollectionIds(colors, {
      path: "colors",
      label: "Color",
      codePrefix: "COLOR",
    }),
    ...validateSceneCollectionIds(materials, {
      path: "materials",
      label: "Material",
      codePrefix: "MATERIAL",
    }),
  );
  const colorIdsForHotspots = new Set(colors.map((color) => color?.id).filter(Boolean));
  const materialIdsForHotspots = new Set(materials.map((material) => material?.id).filter(Boolean));
  const tourStepIdsForHotspots = new Set(steps.flatMap((step) => [step?.localId, step?.id]).filter(Boolean));

  // Hotspot validation
  const seenLocalIds = new Set(hotspots.map((hotspot) => getStableSceneId(hotspot, ["localId"]).id).filter(Boolean));
  for (const hs of hotspots) {
    if (!hs.title || !String(hs.title).trim()) {
      errors.push({ code: "HOTSPOT_MISSING_TITLE", field: "hotspots", message: `Hotspot "${hs.localId ?? "?"}" is missing a title` });
    }
    const markerPosition = hs.marker?.position ?? hs.markerPosition;
    if (!isVec3(markerPosition)) {
      errors.push({ code: "HOTSPOT_INVALID_POSITION", field: "hotspots", message: `Hotspot "${hs.localId ?? "?"}" has an invalid markerPosition` });
    }
    validateHotspotMarker(hs, errors);
    validateHotspotFocus(hs, errors);
    validateHotspotMedia(hs, errors);
    validateHotspotAction(hs, errors, {
      colorIds: colorIdsForHotspots,
      materialIds: materialIdsForHotspots,
      tourStepIds: tourStepIdsForHotspots,
    });
  }

  // Tour step validation
  for (const step of steps) {
    if (!step.title || !String(step.title).trim()) {
      errors.push({ code: "TOUR_STEP_MISSING_TITLE", field: "tour", message: `Tour step "${step.localId ?? "?"}" is missing a title` });
    }
    if (!isVec3(step.cameraPosition)) {
      errors.push({ code: "TOUR_STEP_INVALID_POSITION", field: "tour", message: `Tour step "${step.localId ?? "?"}" has an invalid cameraPosition` });
    }
    if (step.cameraTarget !== undefined && !isVec3(step.cameraTarget)) {
      errors.push({ code: "TOUR_STEP_INVALID_POSITION", field: "tour", message: `Tour step "${step.localId ?? "?"}" has an invalid cameraTarget` });
    }
    if (step.hotspotId && !seenLocalIds.has(step.hotspotId)) {
      errors.push({ code: "TOUR_STEP_INVALID_HOTSPOT_REF", field: "tour", message: `Tour step "${step.localId ?? "?"}" references unknown hotspot "${step.hotspotId}"` });
    }
    if (step.duration !== undefined) {
      const duration = Number(step.duration);
      if (!Number.isInteger(duration) || duration < 0 || duration > 30000) {
        errors.push({ code: "TOUR_STEP_INVALID_DURATION", field: "tour", message: `Tour step "${step.localId ?? "?"}" duration must be between 0 and 30000` });
      }
    }
    if (step.dwellDuration !== undefined) {
      const dwellDuration = Number(step.dwellDuration);
      if (!Number.isInteger(dwellDuration) || dwellDuration < 0 || dwellDuration > 60000) {
        errors.push({ code: "TOUR_STEP_INVALID_DURATION", field: "tour", message: `Tour step "${step.localId ?? "?"}" dwellDuration must be between 0 and 60000` });
      }
    }
  }

  // Color validation
  const colorIds = new Set();
  for (const color of colors) {
    const isOriginalColor = color?.id === ORIGINAL_COLOR_ID && color?.preserveOriginal === true;
    if (!color.label || !String(color.label).trim()) {
      errors.push({ code: "COLOR_MISSING_LABEL", field: "colors", message: `Color "${color.id ?? "?"}" is missing a label` });
    }
    if (color.value && !HEX_RE.test(color.value)) {
      errors.push({ code: "COLOR_INVALID_HEX", field: "colors", message: `Color "${color.id ?? "?"}" value must be a valid hex color (e.g. #fff or #ffffff)` });
    }
    if (color.id) colorIds.add(color.id);
    if (!isOriginalColor) {
      validateTargetMaterialNames(
        color.targetMaterialNames,
        "colors",
        `Color "${color.id ?? "?"}"`,
        errors,
        { requireNonEmpty: !color.preserveOriginal },
      );
    }
  }
  if (config.defaultColorId && !colorIds.has(config.defaultColorId)) {
    errors.push({ code: "COLOR_INVALID_DEFAULT", field: "defaultColorId", message: `defaultColorId "${config.defaultColorId}" does not reference any color in this draft` });
  }

  // Material validation
  const materialIds = new Set();
  for (const mat of materials) {
    if (!mat.label || !String(mat.label).trim()) {
      errors.push({ code: "MATERIAL_MISSING_LABEL", field: "materials", message: `Material "${mat.id ?? "?"}" is missing a label` });
    }
    if (mat.roughness != null && (!Number.isFinite(mat.roughness) || mat.roughness < 0 || mat.roughness > 1)) {
      errors.push({ code: "MATERIAL_INVALID_VALUE", field: "materials", message: `Material "${mat.id ?? "?"}" roughness must be null or between 0 and 1` });
    }
    if (mat.metalness != null && (!Number.isFinite(mat.metalness) || mat.metalness < 0 || mat.metalness > 1)) {
      errors.push({ code: "MATERIAL_INVALID_VALUE", field: "materials", message: `Material "${mat.id ?? "?"}" metalness must be null or between 0 and 1` });
    }
    if (mat.id) materialIds.add(mat.id);
    validateTargetMaterialNames(
      mat.targetMaterialNames,
      "materials",
      `Material "${mat.id ?? "?"}"`,
      errors,
      { requireNonEmpty: !mat.preserveOriginal },
    );
  }
  if (config.defaultMaterialId && !materialIds.has(config.defaultMaterialId)) {
    errors.push({ code: "MATERIAL_INVALID_DEFAULT", field: "defaultMaterialId", message: `defaultMaterialId "${config.defaultMaterialId}" does not reference any material in this draft` });
  }

  return { valid: errors.length === 0, errors, warnings };
}

function isVec3(v) {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && isFinite(n));
}

export function validateHotspotMarker(hotspot, errors) {
  const marker = hotspot.marker;
  if (!marker || typeof marker !== "object" || Array.isArray(marker)) return;
  const label = `Hotspot "${hotspot.localId ?? "?"}"`;
  if (marker.position !== undefined && !isVec3(marker.position)) {
    errors.push({ code: "HOTSPOT_INVALID_POSITION", field: "hotspots", message: `${label} marker.position must be a 3-number array` });
  }
  if (marker.normal !== undefined && !isVec3(marker.normal)) {
    errors.push({ code: "HOTSPOT_INVALID_NORMAL", field: "hotspots", message: `${label} marker.normal must be a 3-number array` });
  }
  if (marker.anchorMode && !["surface", "floor"].includes(marker.anchorMode)) {
    errors.push({ code: "HOTSPOT_INVALID_ANCHOR", field: "hotspots", message: `${label} marker.anchorMode must be surface or floor` });
  }
  const anchor = marker.anchor;
  if (!anchor || typeof anchor !== "object" || Array.isArray(anchor)) return;
  if (!["mesh_surface", "floor"].includes(anchor.type)) {
    errors.push({ code: "HOTSPOT_INVALID_ANCHOR", field: "hotspots", message: `${label} marker.anchor.type is not supported` });
  }
  if (anchor.type === "mesh_surface") {
    if (!isVec3(anchor.localPosition)) {
      errors.push({ code: "HOTSPOT_INVALID_ANCHOR", field: "hotspots", message: `${label} mesh anchor requires localPosition` });
    }
    if (!isVec3(anchor.localNormal)) {
      errors.push({ code: "HOTSPOT_INVALID_ANCHOR", field: "hotspots", message: `${label} mesh anchor requires localNormal` });
    }
  }
  if (anchor.worldPosition !== undefined && !isVec3(anchor.worldPosition)) {
    errors.push({ code: "HOTSPOT_INVALID_ANCHOR", field: "hotspots", message: `${label} anchor.worldPosition must be a 3-number array` });
  }
}

export function validateHotspotFocus(hotspot, errors) {
  const focus = hotspot.focus;
  if (!focus || typeof focus !== "object" || Array.isArray(focus)) return;
  const label = `Hotspot "${hotspot.localId ?? "?"}"`;
  if (focus.cameraPosition !== undefined && !isVec3(focus.cameraPosition)) {
    errors.push({ code: "HOTSPOT_INVALID_FOCUS", field: "hotspots", message: `${label} focus.cameraPosition must be a 3-number array` });
  }
  if (focus.target !== undefined && !isVec3(focus.target)) {
    errors.push({ code: "HOTSPOT_INVALID_FOCUS", field: "hotspots", message: `${label} focus.target must be a 3-number array` });
  }
  if (focus.durationMs !== undefined) {
    const duration = Number(focus.durationMs);
    if (!Number.isInteger(duration) || duration < 300 || duration > 4000) {
      errors.push({ code: "HOTSPOT_INVALID_FOCUS", field: "hotspots", message: `${label} focus.durationMs must be between 300 and 4000` });
    }
  }
}

// Media assets are referenced by safe relative keys (never public URLs); the
// asset-proxy resolves them. New enum-ish media/style fields are otherwise
// coerced to defaults on read (see frontend hotspotSchema.normalizeHotspot), so
// only the asset-key format is enforced here.
export function validateHotspotMedia(hotspot, errors) {
  const media = hotspot.action?.media;
  if (!media || typeof media !== "object" || Array.isArray(media)) return;
  const label = `Hotspot "${hotspot.localId ?? "?"}"`;
  const assetKey = media.assetKey;
  if (assetKey !== undefined && assetKey !== null && assetKey !== "" && !isSafeAssetKey(assetKey)) {
    errors.push({ code: "HOTSPOT_INVALID_MEDIA", field: "hotspots", message: `${label} media.assetKey must be a safe relative asset key, not a URL` });
  }
}

function isSafeAssetKey(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return false; // has a scheme → absolute URL / protocol
  if (value.startsWith("/") || value.startsWith("\\")) return false; // must be relative
  if (value.split(/[\\/]/).includes("..")) return false; // no path traversal
  return true;
}

export function validateHotspotAction(hotspot, errors, refs) {
  const action = hotspot.action;
  if (!action || typeof action !== "object" || Array.isArray(action)) return;
  const label = `Hotspot "${hotspot.localId ?? "?"}"`;
  const type = action.type ?? "show_panel";
  const allowedTypes = new Set(["show_panel", "show_callout", "open_url", "play_tour_step", "toggle_variant", "none"]);
  if (!allowedTypes.has(type)) {
    errors.push({ code: "HOTSPOT_INVALID_ACTION", field: "hotspots", message: `${label} action.type "${type}" is not supported` });
    return;
  }
  if (type === "open_url") {
    if (!action.url || !isSafeHttpUrl(action.url)) {
      errors.push({ code: "HOTSPOT_INVALID_ACTION_URL", field: "hotspots", message: `${label} action.url must be an http(s) URL` });
    }
  }
  if (type === "play_tour_step") {
    if (!action.tourStepId || !refs.tourStepIds.has(action.tourStepId)) {
      errors.push({ code: "HOTSPOT_INVALID_ACTION_REF", field: "hotspots", message: `${label} action.tourStepId must reference a tour step` });
    }
  }
  if (type === "toggle_variant") {
    const hasColor = action.variantColorId && refs.colorIds.has(action.variantColorId);
    const hasMaterial = action.variantMaterialId && refs.materialIds.has(action.variantMaterialId);
    if (!hasColor && !hasMaterial) {
      errors.push({ code: "HOTSPOT_INVALID_ACTION_REF", field: "hotspots", message: `${label} variant action must reference an existing color or material` });
    }
  }
}

function isSafeHttpUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function validateTargetMaterialNames(value, field, label, errors, options = {}) {
  if (value === undefined) {
    if (options.requireNonEmpty) {
      errors.push({ code: "VARIANT_MISSING_TARGET", field, message: `${label} must select at least one model material target` });
    }
    return;
  }
  if (!Array.isArray(value)) {
    errors.push({ code: "VARIANT_INVALID_TARGETS", field, message: `${label} targetMaterialNames must be an array` });
    return;
  }
  if (options.requireNonEmpty && value.length === 0) {
    errors.push({ code: "VARIANT_MISSING_TARGET", field, message: `${label} must select at least one model material target` });
    return;
  }
  for (const target of value) {
    if (typeof target !== "string" || !target.trim() || target.length > 200) {
      errors.push({ code: "VARIANT_INVALID_TARGET", field, message: `${label} targetMaterialNames entries must be non-empty strings` });
      return;
    }
  }
}

/**
 * Publish body — validates and writes every published-projection change on the
 * GIVEN interactive transaction client `tx`. It opens NO transaction of its
 * own, so a caller (e.g. review approval) can wrap this together with its own
 * writes (flipping PublishReview) in a single atomic transaction. Everything
 * here — product row, published config, hotspots/tour, colors/materials —
 * commits or rolls back as one unit with the caller's other work.
 */
export async function publishProductDraftWithin(tx, productId, actor) {
  const { valid, errors } = await validateProductDraftForPublish(productId, actor, tx);
  if (!valid) {
    throw new ApiError(400, "Product cannot be published", { validationErrors: errors });
  }

  const product = await tx.product.findUnique({
    where: { id: productId },
    include: { draft: true },
  });
  if (!product) throw new ApiError(404, "Product not found");

  const config = (product.draft?.configSnapshot &&
    typeof product.draft.configSnapshot === "object")
    ? product.draft.configSnapshot
    : {};

  const liveFields = await extractLiveFields(config, product, tx);

  const updated = await tx.product.update({
    where: { id: productId },
    data: {
      ...liveFields,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
    include: productEditorInclude,
  });

  const publishedSnapshot = normalizeProductConfigSnapshot({
    ...(product.draft?.configSnapshot ?? {}),
    environmentConfig: normalizeProductEnvironmentConfig(config.environmentConfig),
    gallery: normalizeGalleryItems(config.gallery),
  });

  await tx.productPublishedConfig.upsert({
    where: { productId },
    create: {
      id: randomUUID(),
      productId,
      configSnapshot: publishedSnapshot,
      publishedAt: new Date(),
    },
    update: {
      configSnapshot: publishedSnapshot,
      publishedAt: new Date(),
    },
  });

  await syncHotspotsAndTourSteps(productId, config, tx);
  await syncColorsAndMaterials(productId, config, tx);

  return updated;
}

/**
 * Standalone publish (direct-publish path, no review workflow): opens its own
 * transaction around the body. `client` must be a non-transaction Prisma client
 * — review approval uses publishProductDraftWithin instead so it can share a tx.
 */
export async function publishProductDraft(productId, actor, client = prisma) {
  await preflightProductPublishAssets(productId, client);
  return client.$transaction((tx) => publishProductDraftWithin(tx, productId, actor));
}

function normalizeDraftEnvironment(config) {
  const viewModeErrors = validateProductViewMode(config.viewMode);
  const lightingErrors = validateProductLightingConfig(config.lightingConfig, { viewMode: config.viewMode });
  const backgroundErrors = validateProductBackgroundConfig(config.backgroundConfig);
  if (viewModeErrors.length || lightingErrors.length || backgroundErrors.length) {
    throw new ApiError(400, "Invalid product draft settings", {
      validationErrors: [...viewModeErrors, ...lightingErrors, ...backgroundErrors],
    });
  }

  const normalized = "environmentConfig" in config
    ? { ...config, environmentConfig: normalizeProductEnvironmentConfig(config.environmentConfig) }
    : config;
  if (!("lightingConfig" in normalized)) return normalized;
  return { ...normalized, lightingConfig: normalizeProductLightingConfig(normalized.lightingConfig) };
}

function assertValidProductLightingConfiguration(config) {
  const viewModeErrors = validateProductViewMode(config?.viewMode);
  const lightingErrors = validateProductLightingConfig(config?.lightingConfig, { viewMode: config?.viewMode });
  const experienceErrors = validateProductExperienceConfig(config?.experienceConfig, config);
  const backgroundErrors = validateProductBackgroundConfig(config?.backgroundConfig);
  const errors = [...viewModeErrors, ...lightingErrors, ...experienceErrors, ...backgroundErrors];
  if (errors.length) {
    throw new ApiError(400, "Invalid product draft settings", { validationErrors: errors });
  }
}

function validateProductViewMode(viewMode) {
  if (viewMode === undefined || isProductViewMode(viewMode)) return [];
  return [{
    code: "INVALID_PRODUCT_VIEW_MODE",
    field: "viewMode",
    message: "View mode must be orbit, showcase, or experience",
  }];
}

export async function preflightProductPublishAssets(productId, client = prisma) {
  if (!storageConfig.publicVerification.verifyOnValidate && !storageConfig.publicVerification.enforceAtPublish) {
    return { checked: 0, skipped: 0, unavailable: 0 };
  }
  const product = await client.product.findUnique({
    where: { id: productId },
    select: { modelAssetId: true, thumbnailAssetId: true, draft: { select: { configSnapshot: true } } },
  });
  if (!product) throw new ApiError(404, "Product not found");
  const config = product.draft?.configSnapshot && typeof product.draft.configSnapshot === "object"
    ? product.draft.configSnapshot
    : {};
  const references = collectProductAssetReferences({
    ...config,
    modelAssetId: config.modelAssetId ?? product.modelAssetId,
    thumbnailAssetId: config.thumbnailAssetId ?? product.thumbnailAssetId,
  });
  const environmentId = config.environmentConfig?.environmentId ?? config.environmentConfig?.id;
  if (environmentId) {
    const environment = await client.environment.findUnique({ where: { id: environmentId }, select: { hdrAssetId: true } });
    if (environment?.hdrAssetId) references.push({ assetId: environment.hdrAssetId, key: null, purpose: "environment" });
  }
  return refreshPublicVerificationForAssets(references, client);
}

// Shared "editor projection" shape for a product row loaded with
// `productEditorInclude` — used by both the editor's draft/publish endpoints
// (adminProductEditorRoutes.js) and the legacy quick-publish endpoint
// (adminProductRoutes.js) so they return identical response shapes.
export function serializeProductForEditor(req, product) {
  const modelKey = product.modelAsset?.key ?? product.modelUrl ?? null;
  const base = {
    id: product.id,
    name: product.name,
    slug: product.slug ?? null,
    description: product.description ?? null,
    status: product.status,
    publishedAt: product.publishedAt ?? null,
    modelAssetId: product.modelAssetId ?? null,
    modelKey,
    modelUrl: modelKey ? storageProvider.resolvePublicUrl(modelKey, req) : null,
    modelAsset: product.modelAsset
      ? {
          id: product.modelAsset.id,
          key: product.modelAsset.key,
          kind: product.modelAsset.kind,
          status: product.modelAsset.status,
          sizeBytes: product.modelAsset.sizeBytes != null ? Number(product.modelAsset.sizeBytes) : null,
          validationErrors: product.modelAsset.validationErrors,
          metadata: product.modelAsset.metadata,
        }
      : null,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
  return {
    ...base,
    thumbnailAssetId: product.thumbnailAssetId ?? null,
    thumbnailUrl: product.thumbnailAsset
      ? storageProvider.resolvePublicUrl(product.thumbnailAsset.key, req)
      : null,
    environmentConfig: product.environmentConfig ?? null,
    floorConfig: product.floorConfig ?? null,
    lightingConfig: product.lightingConfig ?? null,
    cameraConfig: product.cameraConfig ?? null,
    introConfig: product.introConfig ?? null,
  };
}

async function syncHotspotsAndTourSteps(productId, config, tx) {
  await tx.tourStep.deleteMany({ where: { productId } });
  await tx.hotspot.deleteMany({ where: { productId } });

  const hotspotIdMap = new Map();
  const hotspots = Array.isArray(config.hotspots) ? config.hotspots : [];
  for (let i = 0; i < hotspots.length; i++) {
    const hs = hotspots[i];
    const dbId = randomUUID();
    const markerPosition = hs.marker?.position ?? hs.markerPosition;
    const cameraPosition = hs.focus?.cameraPosition ?? hs.cameraPosition;
    const target = hs.focus?.target ?? hs.target;
    await tx.hotspot.create({
      data: {
        id: dbId,
        productId,
        title: String(hs.title || "Hotspot").slice(0, 200),
        description: hs.description != null ? String(hs.description) : "",
        markerPosition: Array.isArray(markerPosition) ? markerPosition : [0, 0, 0],
        cameraPosition: Array.isArray(cameraPosition) ? cameraPosition : [0, 1, 3],
        target: Array.isArray(target) ? target : [0, 0, 0],
        displayOrder: i,
      },
    });
    if (hs.localId) hotspotIdMap.set(String(hs.localId), dbId);
  }

  const steps = Array.isArray(config.tour?.steps) ? config.tour.steps : [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    await tx.tourStep.create({
      data: {
        id: randomUUID(),
        productId,
        order: i,
        title: String(step.title || "Step").slice(0, 200),
        description: step.description != null ? String(step.description) : "",
        cameraPosition: Array.isArray(step.cameraPosition) ? step.cameraPosition : [0, 1, 3],
        target: Array.isArray(step.cameraTarget) ? step.cameraTarget : [0, 0, 0],
        duration: typeof step.duration === "number" ? step.duration : 2000,
        transitionPreset: step.transitionPreset ?? null,
        dwellDuration: typeof step.dwellDuration === "number" ? step.dwellDuration : 3000,
        hotspotId: step.hotspotId ? (hotspotIdMap.get(String(step.hotspotId)) ?? null) : null,
      },
    });
  }
}

async function syncColorsAndMaterials(productId, config, tx) {
  await tx.productColor.deleteMany({ where: { id: ORIGINAL_COLOR_ID } });
  await tx.productColor.deleteMany({ where: { productId } });
  const colors = Array.isArray(config.colors) ? config.colors : [];
  for (const color of colors) {
    if (!color.id) continue;
    if (color.id === ORIGINAL_COLOR_ID && color.preserveOriginal === true) continue;
    await tx.productColor.create({
      data: {
        id: color.id,
        productId,
        label: String(color.label || "Color").slice(0, 200),
        value: color.value ?? null,
        preserveOriginal: Boolean(color.preserveOriginal),
      },
    });
  }

  await tx.productMaterial.deleteMany({ where: { productId } });
  const materials = Array.isArray(config.materials) ? config.materials : [];
  for (const mat of materials) {
    if (!mat.id) continue;
    await tx.productMaterial.create({
      data: {
        id: mat.id,
        productId,
        label: String(mat.label || "Material").slice(0, 200),
        roughness: mat.roughness ?? null,
        metalness: mat.metalness ?? null,
        preserveOriginal: Boolean(mat.preserveOriginal),
      },
    });
  }
}

export async function revertProductDraft(productId, actor, client = prisma) {
  const publishedConfig = await client.productPublishedConfig.findUnique({ where: { productId } });
  if (!publishedConfig) {
    const product = await client.product.findUnique({
      where: { id: productId },
      include: productEditorInclude,
    });
    if (!product?.publishedAt) throw new ApiError(404, "No published version to revert to");
    const snapshot = buildConfigSnapshotFromProduct(product);
    await assertProductDraftReferencesAccessible(actor, snapshot, client);
    return upsertDraft(productId, snapshot, { client, replace: true });
  }

  await assertProductDraftReferencesAccessible(actor, publishedConfig.configSnapshot, client);
  return upsertDraft(productId, publishedConfig.configSnapshot, { client, replace: true });
}

function buildConfigSnapshotFromProduct(product) {
  return {
    name: product.name,
    slug: product.slug ?? "",
    description: product.description ?? "",
    modelAssetId: product.modelAssetId ?? null,
    thumbnailAssetId: product.thumbnailAssetId ?? null,
    environmentConfig: product.environmentConfig ?? null,
    floorConfig: product.floorConfig ?? null,
    lightingConfig: product.lightingConfig ?? null,
    cameraConfig: product.cameraConfig ?? null,
    introConfig: product.introConfig ?? null,
    viewMode: "orbit",
    productInfo: {},
    gallery: [],
    hotspots: (product.hotspots ?? []).map((hotspot) => ({
      id: hotspot.id,
      title: hotspot.title,
      description: hotspot.description,
      markerPosition: hotspot.markerPosition,
      cameraPosition: hotspot.cameraPosition,
      target: hotspot.target,
    })),
    tour: {
      enabled: (product.tourSteps ?? []).length > 0,
      autoPlay: false,
      loopMode: "none",
      steps: (product.tourSteps ?? [])
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((step) => ({
          id: step.id,
          order: step.order,
          hotspotId: step.hotspotId,
          title: step.title,
          description: step.description,
          cameraPosition: step.cameraPosition,
          cameraTarget: step.target,
          duration: step.duration,
          transitionPreset: step.transitionPreset,
          dwellDuration: step.dwellDuration,
        })),
    },
    colors: (product.colors ?? []).map((color) => ({
      id: color.id,
      label: color.label,
      value: color.value,
      preserveOriginal: color.preserveOriginal,
    })),
    materials: (product.materials ?? []).map((material) => ({
      id: material.id,
      label: material.label,
      roughness: material.roughness,
      metalness: material.metalness,
      preserveOriginal: material.preserveOriginal,
    })),
    defaultColorId: product.defaultColorId ?? null,
    defaultMaterialId: product.defaultMaterialId ?? null,
  };
}

/**
 * Duplicate a product the actor is allowed to read into a product the actor
 * owns. Enforces tenant isolation end to end (see docs/DECISIONS.md
 * "Source Audit Remediation Policies", plan T2):
 *
 * - A missing or out-of-scope source is indistinguishable from not-found (404).
 * - A pure org actor always creates the copy inside its own org; a system actor
 *   preserves the source's ownership (a shared source stays shared).
 * - The actor must be able to create content in the destination scope, so
 *   `ORG_VIEWER` and shared copies without `system.shared.manage` are rejected.
 * - `createdByUserId` records the acting user (null only for the test-only
 *   legacy actor).
 * - Every reference carried by the copied snapshot (model, thumbnail, gallery,
 *   hotspot media), plus the relational `source.modelAssetId` copied onto the
 *   Product row, is revalidated against the destination owner inside the
 *   transaction. Duplicate checks tenant + purpose kind, not READY; publish
 *   owns readiness. An invalid resolved reference fails the whole operation
 *   with a generic 409 that never leaks its id or owner and never silently
 *   strips it.
 */
export async function duplicateProduct({ sourceProductId, name, actor, client = prisma }) {
  const source = await client.product.findUnique({
    where: { id: sourceProductId },
    include: { draft: true },
  });
  if (!source || source.deletedAt || !canAccessResource(actor, source, "read")) {
    throw new ApiError(404, "Source product not found");
  }

  const destinationOrgId = isSystemActor(actor)
    ? source.organizationId ?? null
    : actor?.organizationId ?? null;

  if (!canAccessResource(actor, { organizationId: destinationOrgId, deletedAt: null }, "write")) {
    throw new ApiError(403, "Insufficient permissions");
  }

  const newId = randomUUID();
  const baseConfig = source.draft?.configSnapshot ?? {};
  const newConfig = normalizeProductConfigSnapshot({
    ...baseConfig,
    name,
    slug: undefined,
  });
  return client.$transaction(async (tx) => {
    // The draft snapshot and Product relation are both copied and may diverge.
    // Validate independently so a valid snapshot cannot mask a cross-org
    // relational model that would otherwise be persisted onto the new Product.
    await assertProductReferencesUsable(newConfig, destinationOrgId, tx);
    if (source.modelAssetId) {
      await assertProductReferencesUsable({ modelAssetId: source.modelAssetId }, destinationOrgId, tx);
    }

    const newProduct = await tx.product.create({
      data: {
        id: newId,
        name,
        modelUrl: source.modelUrl,
        modelAssetId: source.modelAssetId,
        status: "DRAFT",
        organizationId: destinationOrgId,
        createdByUserId: actor?.userId ?? null,
        environmentConfig: source.environmentConfig,
        floorConfig: source.floorConfig,
        lightingConfig: normalizeProductLightingConfig(source.lightingConfig),
        cameraConfig: source.cameraConfig,
        introConfig: source.introConfig,
      },
    });

    await tx.productDraft.create({
      data: {
        id: randomUUID(),
        productId: newId,
        configSnapshot: newConfig,
        ...createPreviewToken(),
      },
    });

    return newProduct;
  });
}

async function extractLiveFields(config, product, client = prisma) {
  const fields = {};
  if (config.name) fields.name = config.name;
  if (config.slug) fields.slug = config.slug;
  if (config.description !== undefined) fields.description = config.description ?? null;
  if (config.modelAssetId) {
    const asset = await client.asset.findUnique({
      where: { id: config.modelAssetId },
      select: { id: true, key: true },
    });
    if (!asset) throw new ApiError(404, "Model asset not found");
    fields.modelAssetId = asset.id;
    fields.modelUrl = asset.key;
  }
  if (config.thumbnailAssetId !== undefined) fields.thumbnailAssetId = config.thumbnailAssetId ?? null;
  if (config.environmentConfig !== undefined) fields.environmentConfig = normalizeProductEnvironmentConfig(config.environmentConfig);
  if (config.floorConfig !== undefined) fields.floorConfig = config.floorConfig ?? null;
  if (config.lightingConfig !== undefined) fields.lightingConfig = normalizeProductLightingConfig(config.lightingConfig);
  if (config.cameraConfig !== undefined) fields.cameraConfig = config.cameraConfig ?? null;
  if (config.introConfig !== undefined) fields.introConfig = config.introConfig ?? null;
  fields.defaultColorId = config.defaultColorId ?? null;
  fields.defaultMaterialId = config.defaultMaterialId ?? null;
  return fields;
}

function formatMb(bytes) {
  return (bytes / 1_000_000).toFixed(1);
}
