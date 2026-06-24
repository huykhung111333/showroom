import { randomUUID } from "node:crypto";
import prisma from "./prisma.js";
import { assertReadyAsset } from "./assetService.js";
import { ApiError } from "../middleware/errors.js";

const GLB_WARNING_BYTES = 10_000_000;   // 10 MB
const GLB_MAX_BYTES = 100_000_000;      // 100 MB
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const productEditorInclude = {
  modelAsset: { select: { id: true, key: true, kind: true, status: true, sizeBytes: true, validationErrors: true } },
  thumbnailAsset: { select: { id: true, key: true, kind: true, status: true } },
  hotspots: true,
  tourSteps: true,
  colors: true,
  materials: true,
  draft: true,
  publishedConfig: true,
};

export async function upsertDraft(productId, configPatch, client = prisma) {
  const existing = await client.productDraft.findUnique({ where: { productId } });

  if (existing) {
    const merged = {
      ...(existing.configSnapshot && typeof existing.configSnapshot === "object"
        ? existing.configSnapshot
        : {}),
      ...(configPatch && typeof configPatch === "object" ? configPatch : {}),
    };
    return client.productDraft.update({
      where: { productId },
      data: { configSnapshot: merged },
    });
  }

  return client.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: configPatch && typeof configPatch === "object" ? configPatch : {},
      previewToken: randomUUID(),
    },
  });
}

export async function validateProductDraftForPublish(productId, client = prisma) {
  const product = await client.product.findUnique({
    where: { id: productId },
    include: { modelAsset: true, draft: true },
  });
  if (!product) throw new ApiError(404, "Product not found");

  const config = (product.draft?.configSnapshot &&
    typeof product.draft.configSnapshot === "object")
    ? product.draft.configSnapshot
    : {};

  const errors = [];
  const warnings = [];

  const name = (config.name ?? product.name ?? "").trim();
  if (!name) errors.push({ code: "MISSING_NAME", field: "name", message: "Product name is required" });

  const slug = (config.slug ?? product.slug ?? "").trim();
  if (!slug) errors.push({ code: "MISSING_SLUG", field: "slug", message: "Product slug is required" });

  const modelAssetId = config.modelAssetId ?? product.modelAssetId;
  if (!modelAssetId) {
    errors.push({ code: "MISSING_MODEL", field: "modelAssetId", message: "A 3D model asset is required to publish" });
  } else {
    const asset = await client.asset.findUnique({ where: { id: modelAssetId } });
    const assetError = assertReadyAsset(asset, "MODEL", "model asset");
    if (assetError) {
      errors.push({ code: "MODEL_NOT_READY", field: "modelAssetId", message: assetError });
    } else if (asset?.sizeBytes) {
      const bytes = Number(asset.sizeBytes);
      if (bytes > GLB_MAX_BYTES) {
        errors.push({ code: "MODEL_TOO_LARGE", field: "modelAssetId", message: `Model exceeds the 100 MB hard limit (${formatMb(bytes)} MB)` });
      } else if (bytes > GLB_WARNING_BYTES) {
        warnings.push({ code: "MODEL_LARGE", field: "modelAssetId", message: `Model is ${formatMb(bytes)} MB — consider optimising below 10 MB for faster loading` });
      }
    }
  }

  const thumbnailAssetId = config.thumbnailAssetId ?? product.thumbnailAssetId;
  if (!thumbnailAssetId) warnings.push({ code: "MISSING_THUMBNAIL", field: "thumbnailAssetId", message: "A thumbnail image is recommended" });

  const description = (config.description ?? product.description ?? "").trim();
  if (!description) warnings.push({ code: "MISSING_DESCRIPTION", field: "description", message: "A description is recommended" });

  // Hotspot validation
  const hotspots = Array.isArray(config.hotspots) ? config.hotspots : [];
  const seenLocalIds = new Set();
  for (const hs of hotspots) {
    if (!hs.title || !String(hs.title).trim()) {
      errors.push({ code: "HOTSPOT_MISSING_TITLE", field: "hotspots", message: `Hotspot "${hs.localId ?? "?"}" is missing a title` });
    }
    if (!isVec3(hs.markerPosition)) {
      errors.push({ code: "HOTSPOT_INVALID_POSITION", field: "hotspots", message: `Hotspot "${hs.localId ?? "?"}" has an invalid markerPosition` });
    }
    if (hs.localId) {
      if (seenLocalIds.has(hs.localId)) {
        errors.push({ code: "HOTSPOT_DUPLICATE_ID", field: "hotspots", message: `Duplicate hotspot localId "${hs.localId}"` });
      }
      seenLocalIds.add(hs.localId);
    }
  }

  // Tour step validation
  const steps = Array.isArray(config.tour?.steps) ? config.tour.steps : [];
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
  }

  // Color validation
  const colors = Array.isArray(config.colors) ? config.colors : [];
  const colorIds = new Set();
  for (const color of colors) {
    if (!color.label || !String(color.label).trim()) {
      errors.push({ code: "COLOR_MISSING_LABEL", field: "colors", message: `Color "${color.id ?? "?"}" is missing a label` });
    }
    if (color.value && !HEX_RE.test(color.value)) {
      errors.push({ code: "COLOR_INVALID_HEX", field: "colors", message: `Color "${color.id ?? "?"}" value must be a valid hex color (e.g. #fff or #ffffff)` });
    }
    if (color.id) {
      if (colorIds.has(color.id)) {
        errors.push({ code: "COLOR_DUPLICATE_ID", field: "colors", message: `Duplicate color id "${color.id}"` });
      }
      colorIds.add(color.id);
    }
    validateTargetMaterialNames(color.targetMaterialNames, "colors", `Color "${color.id ?? "?"}"`, errors);
  }
  if (config.defaultColorId && !colorIds.has(config.defaultColorId)) {
    errors.push({ code: "COLOR_INVALID_DEFAULT", field: "defaultColorId", message: `defaultColorId "${config.defaultColorId}" does not reference any color in this draft` });
  }

  // Material validation
  const materials = Array.isArray(config.materials) ? config.materials : [];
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
    if (mat.id) {
      if (materialIds.has(mat.id)) {
        errors.push({ code: "MATERIAL_DUPLICATE_ID", field: "materials", message: `Duplicate material id "${mat.id}"` });
      }
      materialIds.add(mat.id);
    }
    validateTargetMaterialNames(mat.targetMaterialNames, "materials", `Material "${mat.id ?? "?"}"`, errors);
  }
  if (config.defaultMaterialId && !materialIds.has(config.defaultMaterialId)) {
    errors.push({ code: "MATERIAL_INVALID_DEFAULT", field: "defaultMaterialId", message: `defaultMaterialId "${config.defaultMaterialId}" does not reference any material in this draft` });
  }

  return { valid: errors.length === 0, errors, warnings };
}

function isVec3(v) {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && isFinite(n));
}

function validateTargetMaterialNames(value, field, label, errors) {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    errors.push({ code: "VARIANT_INVALID_TARGETS", field, message: `${label} targetMaterialNames must be an array` });
    return;
  }
  for (const target of value) {
    if (typeof target !== "string" || !target.trim() || target.length > 200) {
      errors.push({ code: "VARIANT_INVALID_TARGET", field, message: `${label} targetMaterialNames entries must be non-empty strings` });
      return;
    }
  }
}

export async function publishProductDraft(productId, client = prisma) {
  const { valid, errors } = await validateProductDraftForPublish(productId, client);
  if (!valid) {
    throw new ApiError(400, "Product cannot be published", { validationErrors: errors });
  }

  const product = await client.product.findUnique({
    where: { id: productId },
    include: { draft: true },
  });
  if (!product) throw new ApiError(404, "Product not found");

  const config = (product.draft?.configSnapshot &&
    typeof product.draft.configSnapshot === "object")
    ? product.draft.configSnapshot
    : {};

  return client.$transaction(async (tx) => {
    const liveFields = extractLiveFields(config, product);

    const updated = await tx.product.update({
      where: { id: productId },
      data: {
        ...liveFields,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
      include: productEditorInclude,
    });

    await tx.productPublishedConfig.upsert({
      where: { productId },
      create: {
        id: randomUUID(),
        productId,
        configSnapshot: product.draft?.configSnapshot ?? {},
        publishedAt: new Date(),
      },
      update: {
        configSnapshot: product.draft?.configSnapshot ?? {},
        publishedAt: new Date(),
      },
    });

    await syncHotspotsAndTourSteps(productId, config, tx);
    await syncColorsAndMaterials(productId, config, tx);

    return updated;
  });
}

async function syncHotspotsAndTourSteps(productId, config, tx) {
  await tx.tourStep.deleteMany({ where: { productId } });
  await tx.hotspot.deleteMany({ where: { productId } });

  const hotspotIdMap = new Map();
  const hotspots = Array.isArray(config.hotspots) ? config.hotspots : [];
  for (const hs of hotspots) {
    const dbId = randomUUID();
    await tx.hotspot.create({
      data: {
        id: dbId,
        productId,
        title: String(hs.title || "Hotspot").slice(0, 200),
        description: hs.description != null ? String(hs.description) : "",
        markerPosition: Array.isArray(hs.markerPosition) ? hs.markerPosition : [0, 0, 0],
        cameraPosition: Array.isArray(hs.cameraPosition) ? hs.cameraPosition : [0, 1, 3],
        target: Array.isArray(hs.target) ? hs.target : [0, 0, 0],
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
        hotspotId: step.hotspotId ? (hotspotIdMap.get(String(step.hotspotId)) ?? null) : null,
      },
    });
  }
}

async function syncColorsAndMaterials(productId, config, tx) {
  await tx.productColor.deleteMany({ where: { productId } });
  const colors = Array.isArray(config.colors) ? config.colors : [];
  for (const color of colors) {
    if (!color.id) continue;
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

export async function revertProductDraft(productId, client = prisma) {
  const publishedConfig = await client.productPublishedConfig.findUnique({ where: { productId } });
  if (!publishedConfig) {
    const product = await client.product.findUnique({
      where: { id: productId },
      include: productEditorInclude,
    });
    if (!product?.publishedAt) throw new ApiError(404, "No published version to revert to");
    return upsertDraft(productId, buildConfigSnapshotFromProduct(product), client);
  }

  return upsertDraft(productId, publishedConfig.configSnapshot, client);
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

export async function duplicateProduct(sourceProductId, newName, client = prisma) {
  const source = await client.product.findUnique({
    where: { id: sourceProductId },
    include: { draft: true },
  });
  if (!source) throw new ApiError(404, "Source product not found");

  const newId = randomUUID();
  const baseConfig = source.draft?.configSnapshot ?? {};
  const newConfig = {
    ...baseConfig,
    name: newName,
    slug: undefined,
  };

  return client.$transaction(async (tx) => {
    const newProduct = await tx.product.create({
      data: {
        id: newId,
        name: newName,
        modelUrl: source.modelUrl,
        modelAssetId: source.modelAssetId,
        status: "DRAFT",
        environmentConfig: source.environmentConfig,
        floorConfig: source.floorConfig,
        lightingConfig: source.lightingConfig,
        cameraConfig: source.cameraConfig,
        introConfig: source.introConfig,
      },
    });

    await tx.productDraft.create({
      data: {
        id: randomUUID(),
        productId: newId,
        configSnapshot: newConfig,
        previewToken: randomUUID(),
      },
    });

    return newProduct;
  });
}

function extractLiveFields(config, product) {
  const fields = {};
  if (config.name) fields.name = config.name;
  if (config.slug) fields.slug = config.slug;
  if (config.description !== undefined) fields.description = config.description ?? null;
  if (config.modelAssetId) {
    fields.modelAssetId = config.modelAssetId;
    fields.modelUrl = config.modelAssetId;
  }
  if (config.thumbnailAssetId !== undefined) fields.thumbnailAssetId = config.thumbnailAssetId ?? null;
  if (config.environmentConfig !== undefined) fields.environmentConfig = config.environmentConfig ?? null;
  if (config.floorConfig !== undefined) fields.floorConfig = config.floorConfig ?? null;
  if (config.lightingConfig !== undefined) fields.lightingConfig = config.lightingConfig ?? null;
  if (config.cameraConfig !== undefined) fields.cameraConfig = config.cameraConfig ?? null;
  if (config.introConfig !== undefined) fields.introConfig = config.introConfig ?? null;
  fields.defaultColorId = config.defaultColorId ?? null;
  fields.defaultMaterialId = config.defaultMaterialId ?? null;
  return fields;
}

function formatMb(bytes) {
  return (bytes / 1_000_000).toFixed(1);
}
