import express from "express";
import { parsePagination } from "../lib/pagination.js";
import { encodeCursorForSort, parseProductCatalogQuery } from "../lib/publicCatalogQuery.js";
import prisma from "../lib/prisma.js";
import { assertReadyAsset, resolveAssetForKey } from "../lib/assetService.js";
import {
  productConfigInclude,
  serializeProduct,
} from "../lib/productLifecycle.js";
import { serializeGalleryItems } from "../lib/productGallery.js";
import { isValidHotspotId, recordHotspotClick } from "../lib/hotspotClicks.js";
import { isValidTourRuntimeMode, recordTourRuntimeMode } from "../lib/tourRuntimeModeCounts.js";
import { resolveHotspotMediaUrls } from "../lib/hotspotMedia.js";
import { storageProvider } from "../lib/storageProvider.js";
import { previewJobInclude } from "../lib/assetPreviewService.js";
import { resolveContentVisual } from "../lib/contentVisualService.js";
import { isPreviewTokenExpired } from "../lib/previewTokenService.js";
import { resolveProductEnvironmentConfig } from "../lib/productEnvironmentService.js";
import { resolveProductExperienceConfig } from "../lib/productExperienceService.js";
import { normalizeProductConfigSnapshot } from "../lib/configSnapshotVersioning.js";
import { csrfProtection } from "../lib/csrf.js";
import { requireAdminApiKey } from "../middleware/auth.js";
import { assertResourceAccess, requirePermission } from "../middleware/authz.js";
import { PERMISSIONS } from "../lib/permissions.js";
import {
  ApiError,
  asyncHandler,
  validateBody,
} from "../middleware/errors.js";
import {
  colorCreateSchema,
  colorUpdateSchema,
  hotspotCreateSchema,
  hotspotUpdateSchema,
  materialCreateSchema,
  materialUpdateSchema,
  productConfigCreateSchema,
  productConfigReplaceSchema,
  productCreateSchema,
  productUpdateSchema,
  tourStepCreateSchema,
  tourStepUpdateSchema,
} from "../validation/productSchemas.js";

const router = express.Router();

// Hotspot identity in configSnapshot is the editor's localId (falling back to
// id for older data), not the relational Hotspot table's generated cuid —
// see docs/DECISIONS.md.
function productHasHotspot(publishedConfig, hotspotId) {
  const hotspots = publishedConfig?.configSnapshot?.hotspots;
  if (!Array.isArray(hotspots)) return false;
  return hotspots.some((hotspot) => (hotspot?.localId ?? hotspot?.id) === hotspotId);
}

// Registered before the admin-auth gate below: anonymous viewers must be able
// to record a click. Count-only, no PII (see hotspotClicks.js) — never
// reveals whether a product id exists or its publish state either way.
router.post(
  "/:id/hotspots/:hotspotId/click",
  asyncHandler(async (req, res) => {
    if (!isValidHotspotId(req.params.hotspotId)) {
      throw new ApiError(400, "hotspotId must be a non-empty string up to 120 characters");
    }
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, status: "PUBLISHED" },
      select: { id: true, publishedConfig: { select: { configSnapshot: true } } },
    });
    if (product && productHasHotspot(product.publishedConfig, req.params.hotspotId)) {
      await recordHotspotClick(product.id, req.params.hotspotId);
    }
    res.status(204).end();
  }),
);

// Registered before the admin-auth gate below, alongside the click endpoint:
// count-only, no PII (see tourRuntimeModeCounts.js) — never reveals whether a
// product id exists or its publish state either way. Backs G2's "new,
// adapter and legacy runtime paths are countable" requirement (Phase 5).
router.post(
  "/:id/runtime-mode",
  asyncHandler(async (req, res) => {
    const mode = req.body?.mode;
    if (!isValidTourRuntimeMode(mode)) {
      throw new ApiError(400, "mode must be one of new, legacy-adapter, legacy");
    }
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, status: "PUBLISHED" },
      select: { id: true },
    });
    if (product) {
      await recordTourRuntimeMode(product.id, mode);
    }
    res.status(204).end();
  }),
);

router.use(requireAdminApiKey);
// Legacy product mutations accept the same ambient STAFF session cookie as
// /api/admin. Keep the anonymous hotspot-click endpoint above this boundary,
// then enforce double-submit CSRF for every cookie-authenticated mutation.
router.use(csrfProtection);

const publicProductCardInclude = {
  modelAsset: { include: previewJobInclude },
  thumbnailAsset: true,
  publishedConfig: true,
};

// `action` gates mutations against the actor's org/permission scope
// (assertResourceAccess also covers the not-found/soft-deleted case, so no
// separate existence check is needed here). Reads keep the default "read"
// action for internal lookups that don't cross a trust boundary themselves.
const requireProduct = async (id, actor, action = "read") => {
  const product = await prisma.product.findUnique({ where: { id } });
  assertResourceAccess(actor, product, action, "Product");
  return product;
};

const requirePublicProduct = async (id) => {
  const product = await prisma.product.findFirst({
    where: { id, status: "PUBLISHED" },
    include: productConfigInclude,
  });

  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  return product;
};

const requireHotspotForProduct = async (productId, hotspotId) => {
  if (!hotspotId) {
    return;
  }

  const hotspot = await prisma.hotspot.findFirst({
    where: { id: hotspotId, productId },
    select: { id: true },
  });

  if (!hotspot) {
    throw new ApiError(400, "Hotspot must belong to the same product");
  }
};

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

async function persistProductConfig(tx, productId, configUpdate) {
  const existing = await tx.product.findUnique({
    where: { id: productId },
    include: {
      colors: { orderBy: { createdAt: "asc" } },
      materials: { orderBy: { createdAt: "asc" } },
      hotspots: { orderBy: { createdAt: "asc" } },
      tourSteps: { orderBy: { order: "asc" } },
      modelAsset: true,
    },
  });

  if (!existing) {
    throw new ApiError(404, "Product not found");
  }

  const colors = hasOwn(configUpdate, "colors") ? configUpdate.colors : existing.colors;
  const materials = hasOwn(configUpdate, "materials")
    ? configUpdate.materials
    : existing.materials;
  const hotspots = hasOwn(configUpdate, "hotspots")
    ? configUpdate.hotspots
    : existing.hotspots;
  const tourSteps = hasOwn(configUpdate, "tourSteps")
    ? configUpdate.tourSteps
    : existing.tourSteps;

  validateDefaultVariantId(configUpdate.defaultColorId, colors, "defaultColorId");
  validateDefaultVariantId(
    configUpdate.defaultMaterialId,
    materials,
    "defaultMaterialId",
  );
  validateTourStepHotspotReferences(tourSteps, hotspots);

  const productData = {};

  ["name", "description", "modelUrl", "defaultColorId", "defaultMaterialId"].forEach(
    (field) => {
      if (hasOwn(configUpdate, field)) {
        productData[field] = configUpdate[field];
      }
    },
  );
  if (hasOwn(configUpdate, "modelUrl")) {
    const asset = await resolveAssetForKey(configUpdate.modelUrl, "MODEL", tx);
    const assetError = assertReadyAsset(asset, "MODEL", "model");
    if (existing.status === "PUBLISHED" && assetError) {
      throw new ApiError(400, `Published product requires a valid asset: ${assetError}`);
    }
    productData.modelUrl = asset.key;
    productData.modelAssetId = asset.id;
  }

  if (Object.keys(productData).length > 0) {
    await tx.product.update({
      where: { id: productId },
      data: productData,
    });
  }

  if (hasOwn(configUpdate, "tourSteps")) {
    await tx.tourStep.deleteMany({ where: { productId } });
  }

  if (hasOwn(configUpdate, "hotspots")) {
    if (!hasOwn(configUpdate, "tourSteps")) {
      await tx.tourStep.deleteMany({ where: { productId } });
    }
    await tx.hotspot.deleteMany({ where: { productId } });
    if (hotspots.length > 0) {
      await tx.hotspot.createMany({
        data: hotspots.map((hotspot) => ({ ...hotspot, productId })),
      });
    }
  }

  if (hasOwn(configUpdate, "colors")) {
    await tx.productColor.deleteMany({ where: { productId } });
    if (colors.length > 0) {
      await tx.productColor.createMany({
        data: colors.map((color) => ({ ...color, productId })),
      });
    }
  }

  if (hasOwn(configUpdate, "materials")) {
    await tx.productMaterial.deleteMany({ where: { productId } });
    if (materials.length > 0) {
      await tx.productMaterial.createMany({
        data: materials.map((material) => ({ ...material, productId })),
      });
    }
  }

  if (hasOwn(configUpdate, "tourSteps") || hasOwn(configUpdate, "hotspots")) {
    if (tourSteps.length > 0) {
      await tx.tourStep.createMany({
        data: tourSteps.map((step) => ({ ...step, productId })),
      });
    }
  }
}

function validateDefaultVariantId(defaultId, variants, fieldName) {
  if (defaultId == null) {
    return;
  }

  if (!variants.some((variant) => variant.id === defaultId)) {
    throw new ApiError(400, `${fieldName} must reference an existing variant`);
  }
}

function validateTourStepHotspotReferences(tourSteps, hotspots) {
  const hotspotIds = new Set(hotspots.map((hotspot) => hotspot.id));

  for (const step of tourSteps) {
    if (step.hotspotId && !hotspotIds.has(step.hotspotId)) {
      throw new ApiError(
        400,
        `Tour step hotspotId "${step.hotspotId}" must reference an existing hotspot`,
      );
    }
  }
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset, cursor, sort, where, countWhere, orderBy } = parseProductCatalogQuery(req.query);
    // Fetch one extra row (never returned) purely to detect whether a next
    // page exists, so `nextCursor` doesn't require a second query.
    const [rows, total] = await Promise.all([
      prisma.product.findMany({
        where,
        orderBy,
        take: limit + 1,
        skip: cursor ? undefined : offset,
        include: publicProductCardInclude,
      }),
      prisma.product.count({ where: countWhere }),
    ]);
    const hasMore = rows.length > limit;
    const products = hasMore ? rows.slice(0, limit) : rows;

    res.json({
      data: await Promise.all(products.map((product) => serializePublishedProductCard(req, product))),
      total,
      limit,
      offset,
      nextCursor: hasMore ? encodeCursorForSort(sort, products[products.length - 1]) : null,
    });
  }),
);

router.post(
  "/",
  requirePermission(PERMISSIONS.ORG_CONTENT_WRITE),
  validateBody(productCreateSchema),
  asyncHandler(async (req, res) => {
    const asset = await resolveAssetForKey(req.validatedBody.modelUrl, "MODEL");
    const product = await prisma.product.create({
      data: {
        ...req.validatedBody,
        modelUrl: asset.key,
        modelAssetId: asset.id,
        organizationId: req.actor?.organizationId ?? null,
        createdByUserId: req.actor?.userId ?? null,
      },
      include: { modelAsset: true },
    });
    res.status(201).json(serializeProduct(req, product));
  }),
);

router.post(
  "/with-config",
  requirePermission(PERMISSIONS.ORG_CONTENT_WRITE),
  validateBody(productConfigCreateSchema),
  asyncHandler(async (req, res) => {
    const { id, ...config } = req.validatedBody;

    await prisma.$transaction(async (tx) => {
      const asset = await resolveAssetForKey(config.modelUrl, "MODEL", tx);
      await tx.product.create({
        data: {
          id,
          name: config.name,
          description: config.description,
          modelUrl: asset.key,
          modelAssetId: asset.id,
          defaultColorId: config.defaultColorId,
          defaultMaterialId: config.defaultMaterialId,
          organizationId: req.actor?.organizationId ?? null,
          createdByUserId: req.actor?.userId ?? null,
        },
      });
      await persistProductConfig(tx, id, config);
    });

    const product = await prisma.product.findUnique({
      where: { id },
      include: productConfigInclude,
    });

    res.status(201).json(serializeProduct(req, product));
  }),
);

router.get(
  "/:id/config",
  asyncHandler(async (req, res) => {
    if (req.query.preview) {
      const product = await prisma.product.findUnique({
        where: { id: req.params.id },
        include: {
          modelAsset: true,
          draft: true,
          publishedConfig: true,
        },
      });

      // A wrong OR expired token is a 404 — indistinguishable from a missing
      // resource, so the response never confirms a draft/token exists.
      if (!product?.draft || product.draft.previewToken !== String(req.query.preview)) {
        throw new ApiError(404, "Product not found");
      }
      if (isPreviewTokenExpired(product.draft.previewTokenExpiresAt)) {
        throw new ApiError(404, "Product not found");
      }

      // Preview URLs are bearer credentials for an unpublished draft: never leak
      // them to third parties via the Referer header.
      res.set("Referrer-Policy", "no-referrer");
      res.json(await serializeDraftProductConfig(req, product));
      return;
    }

    const product = await prisma.product.findFirst({
      where: { id: req.params.id, status: "PUBLISHED" },
      include: productConfigInclude,
    });

    if (!product) {
      throw new ApiError(404, "Product not found");
    }

    res.json(await serializePublishedProductConfig(req, product));
  }),
);

async function serializePublishedProductConfig(req, product) {
  const serialized = serializeProduct(req, product);
  const source = normalizeProductConfigSnapshot(getPublishedSnapshot(serialized));
  const publicSource = source;
  const experienceConfig = await resolveProductExperienceConfig(req, publicSource);
  const viewMode = publicSource.viewMode === "experience" && !experienceConfig?.roomReady
    ? "orbit"
    : (publicSource.viewMode ?? serialized.viewMode ?? "orbit");
  const normalizedSerialized = serialized.publishedConfig?.configSnapshot && typeof serialized.publishedConfig.configSnapshot === "object"
    ? {
        ...serialized,
        publishedConfig: { ...serialized.publishedConfig, configSnapshot: publicSource },
      }
    : serialized;
  const gallery = await serializePublishedGallery(req, serialized, publicSource);

  return {
    ...normalizedSerialized,
    ...serializePublicProductVisual(req, product, gallery),
    environmentConfig: await resolveProductEnvironmentConfig(req, publicSource.environmentConfig ?? serialized.environmentConfig),
    floorConfig: publicSource.floorConfig ?? serialized.floorConfig ?? null,
    lightingConfig: publicSource.lightingConfig ?? serialized.lightingConfig ?? null,
    experienceConfig,
    cameraConfig: publicSource.cameraConfig ?? serialized.cameraConfig ?? null,
    introConfig: publicSource.introConfig ?? serialized.introConfig ?? null,
    viewMode,
    productInfo: publicSource.productInfo ?? serialized.productInfo ?? {},
    gallery,
    colors: Array.isArray(publicSource.colors) ? publicSource.colors : serialized.colors,
    materials: Array.isArray(publicSource.materials) ? publicSource.materials : serialized.materials,
    defaultColorId: publicSource.defaultColorId ?? serialized.defaultColorId ?? null,
    defaultMaterialId: publicSource.defaultMaterialId ?? serialized.defaultMaterialId ?? null,
    hotspots: resolveHotspotMediaUrls(req, Array.isArray(publicSource.hotspots) ? publicSource.hotspots : serialized.hotspots),
    hotspotNavigation: publicSource.hotspotNavigation ?? serialized.hotspotNavigation ?? null,
    tour: publicSource.tour ?? serialized.tour ?? null,
    tourSteps: Array.isArray(publicSource.tour?.steps) ? publicSource.tour.steps : serialized.tourSteps,
  };
}

async function serializeDraftProductConfig(req, product) {
  const source = normalizeProductConfigSnapshot(product.draft?.configSnapshot);
  const modelAssetId = source.modelAssetId ?? product.modelAssetId;
  const modelAsset = modelAssetId
    ? await prisma.asset.findUnique({ where: { id: modelAssetId } })
    : product.modelAsset;
  const modelKey = modelAsset?.key ?? product.modelUrl ?? null;
  const hotspots = Array.isArray(source.hotspots) ? source.hotspots : [];
  const tourSteps = Array.isArray(source.tour?.steps) ? source.tour.steps : [];

  return {
    id: product.id,
    name: source.name ?? product.name,
    description: source.description ?? product.description ?? null,
    status: product.status,
    publishedAt: product.publishedAt ?? null,
    modelKey,
    modelUrl: modelKey ? storageProvider.resolvePublicUrl(modelKey, req) : null,
    modelAsset: modelAsset
      ? {
          id: modelAsset.id,
          key: modelAsset.key,
          kind: modelAsset.kind,
          status: modelAsset.status,
          validationErrors: modelAsset.validationErrors,
          lastValidatedAt: modelAsset.lastValidatedAt,
          metadata: modelAsset.metadata,
        }
      : null,
    thumbnailUrl: null,
    publishedConfig: product.publishedConfig
      ? { configSnapshot: source, publishedAt: product.publishedConfig.publishedAt }
      : { configSnapshot: source, publishedAt: product.publishedAt },
    environmentConfig: await resolveProductEnvironmentConfig(req, source.environmentConfig ?? product.environmentConfig),
    floorConfig: source.floorConfig ?? product.floorConfig ?? null,
    lightingConfig: source.lightingConfig ?? product.lightingConfig ?? null,
    experienceConfig: await resolveProductExperienceConfig(req, source),
    cameraConfig: source.cameraConfig ?? product.cameraConfig ?? null,
    introConfig: source.introConfig ?? product.introConfig ?? null,
    viewMode: source.viewMode ?? "orbit",
    productInfo: source.productInfo ?? {},
    gallery: await serializeGalleryItems(req, source.gallery),
    colors: Array.isArray(source.colors) ? source.colors : [],
    materials: Array.isArray(source.materials) ? source.materials : [],
    defaultColorId: source.defaultColorId ?? null,
    defaultMaterialId: source.defaultMaterialId ?? null,
    hotspots: resolveHotspotMediaUrls(req, hotspots),
    hotspotNavigation: source.hotspotNavigation ?? null,
    tour: source.tour ?? { enabled: tourSteps.length > 0, autoPlay: false, loopMode: "none", steps: tourSteps },
    tourSteps,
  };
}

router.patch(
  "/:id/config",
  validateBody(productConfigReplaceSchema),
  asyncHandler(async (req, res) => {
    await requireProduct(req.params.id, req.actor, "write");
    await prisma.$transaction(async (tx) => {
      await persistProductConfig(tx, req.params.id, req.validatedBody);
    });

    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: productConfigInclude,
    });

    res.json(serializeProduct(req, product));
  }),
);

const resources = [
  {
    path: "hotspots",
    delegate: prisma.hotspot,
    createSchema: hotspotCreateSchema,
    updateSchema: hotspotUpdateSchema,
    orderBy: { createdAt: "asc" },
  },
  {
    path: "tour-steps",
    delegate: prisma.tourStep,
    createSchema: tourStepCreateSchema,
    updateSchema: tourStepUpdateSchema,
    orderBy: { order: "asc" },
    beforeWrite: requireHotspotForProduct,
  },
  {
    path: "colors",
    delegate: prisma.productColor,
    createSchema: colorCreateSchema,
    updateSchema: colorUpdateSchema,
    orderBy: { createdAt: "asc" },
  },
  {
    path: "materials",
    delegate: prisma.productMaterial,
    createSchema: materialCreateSchema,
    updateSchema: materialUpdateSchema,
    orderBy: { createdAt: "asc" },
  },
];

resources.forEach(
  ({ path, delegate, createSchema, updateSchema, orderBy, beforeWrite }) => {
    router.get(
      `/:id/${path}`,
      asyncHandler(async (req, res) => {
        const { limit, offset } = parsePagination(req.query);
        await requirePublicProduct(req.params.id);
        const records = await delegate.findMany({
          where: { productId: req.params.id },
          orderBy,
          take: limit,
          skip: offset,
        });
        res.json(records);
      }),
    );

    router.post(
      `/:id/${path}`,
      validateBody(createSchema),
      asyncHandler(async (req, res) => {
        await requireProduct(req.params.id, req.actor, "write");
        await beforeWrite?.(req.params.id, req.validatedBody.hotspotId);
        const record = await delegate.create({
          data: { ...req.validatedBody, productId: req.params.id },
        });
        res.status(201).json(record);
      }),
    );

    router.patch(
      `/:id/${path}/:recordId`,
      validateBody(updateSchema),
      asyncHandler(async (req, res) => {
        await requireProduct(req.params.id, req.actor, "write");
        const existing = await delegate.findFirst({
          where: { id: req.params.recordId, productId: req.params.id },
        });

        if (!existing) {
          throw new ApiError(404, "Product config record not found");
        }

        await beforeWrite?.(req.params.id, req.validatedBody.hotspotId);
        const record = await delegate.update({
          where: { id: req.params.recordId },
          data: req.validatedBody,
        });
        res.json(record);
      }),
    );

    router.delete(
      `/:id/${path}/:recordId`,
      asyncHandler(async (req, res) => {
        await requireProduct(req.params.id, req.actor, "write");
        const result = await delegate.deleteMany({
          where: { id: req.params.recordId, productId: req.params.id },
        });

        if (result.count === 0) {
          throw new ApiError(404, "Product config record not found");
        }

        res.status(204).end();
      }),
    );
  },
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const product = await requirePublicProduct(req.params.id);
    res.json(await serializePublishedProductDetail(req, product));
  }),
);

async function serializePublishedProductDetail(req, product) {
  const serialized = serializeProduct(req, product);
  const source = normalizeProductConfigSnapshot(getPublishedSnapshot(serialized));
  const gallery = await serializePublishedGallery(req, serialized, source);

  return {
    ...serialized,
    ...serializePublicProductVisual(req, product, gallery),
    gallery,
    experienceConfig: await resolveProductExperienceConfig(req, source),
    // Prefer the schema-v2 snapshot over the lossy relational hotspots and
    // resolve action.media.assetKey to a URL, matching
    // serializePublishedProductConfig — this endpoint was silently dropping
    // hotspot media/focus/marker fields before this fix.
    hotspots: resolveHotspotMediaUrls(req, Array.isArray(source.hotspots) ? source.hotspots : serialized.hotspots),
  };
}

async function serializePublishedProductCard(req, product) {
  const serialized = serializeProduct(req, product);
  const gallery = await serializePublishedGallery(req, serialized);
  return {
    ...serialized,
    catalogMetadata: serializeCatalogMetadata(product.catalogMetadata),
    ...serializePublicProductVisual(req, product, gallery),
  };
}

function serializeCatalogMetadata(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const number = (key) => Number.isInteger(value[key]) && value[key] >= 0 ? value[key] : null;
  const text = (key) => typeof value[key] === "string" && value[key].trim() ? value[key].trim() : null;

  return {
    category: text("category"),
    material: text("material"),
    variantCount: number("variantCount"),
    views: number("views"),
    saves: number("saves"),
    popularity: number("popularity"),
    updatedAt: text("updatedAt"),
  };
}

function getPublishedSnapshot(serialized) {
  return serialized.publishedConfig?.configSnapshot &&
    typeof serialized.publishedConfig.configSnapshot === "object"
    ? serialized.publishedConfig.configSnapshot
    : {};
}

async function serializePublishedGallery(req, serialized, source = getPublishedSnapshot(serialized)) {
  const gallerySource = Array.isArray(source.gallery) ? source.gallery : serialized.gallery;
  return serializeGalleryItems(req, gallerySource);
}

function serializePublicProductVisual(req, product, gallery = []) {
  const visual = resolveContentVisual(req, {
    manualAsset: product.thumbnailAsset,
    gallery,
    sourceAsset: product.modelAsset,
  });
  return { thumbnailUrl: visual.url, visual };
}

router.patch(
  "/:id",
  validateBody(productUpdateSchema),
  asyncHandler(async (req, res) => {
    const existing = await requireProduct(req.params.id, req.actor, "write");
    const data = { ...req.validatedBody };
    if (data.modelUrl !== undefined) {
      const asset = await resolveAssetForKey(data.modelUrl, "MODEL");
      const assetError = assertReadyAsset(asset, "MODEL", "model");
      if (existing.status === "PUBLISHED" && assetError) {
        throw new ApiError(400, `Published product requires a valid asset: ${assetError}`);
      }
      data.modelUrl = asset.key;
      data.modelAssetId = asset.id;
    }
    const product = await prisma.product.update({
      where: { id: req.params.id },
      data,
      include: { modelAsset: true },
    });
    res.json(serializeProduct(req, product));
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await requireProduct(req.params.id, req.actor, "write");
    await prisma.product.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

export default router;
