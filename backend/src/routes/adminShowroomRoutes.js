import { randomUUID } from "node:crypto";
import express from "express";
import prisma from "../lib/prisma.js";
import { showroomAdminInclude, serializeShowroom } from "../lib/showroomService.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { parsePagination } from "../lib/pagination.js";
import {
  showroomCreateSchema,
  showroomUpdateSchema,
  showroomProductCreateSchema,
  showroomProductUpdateSchema,
  showroomSnapshotSchema,
} from "../validation/showroomSchemas.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

const VALID_STATUSES = ["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED"];

function previewTokenExpiry() {
  const days = Number(process.env.PREVIEW_TOKEN_TTL_DAYS ?? 7);
  return new Date(Date.now() + days * 86_400_000);
}

// ─── List ──────────────────────────────────────────────────────────────────────

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);

    if (req.query.status && !VALID_STATUSES.includes(req.query.status)) {
      throw new ApiError(400, "Invalid status filter");
    }

    const where = req.query.status ? { status: req.query.status } : {};

    const [showrooms, total] = await Promise.all([
      prisma.showroom.findMany({
        where,
        include: {
          thumbnailAsset: { select: { id: true, key: true } },
          draft: { select: { id: true } },
          _count: { select: { products: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.showroom.count({ where }),
    ]);

    res.json({
      data: showrooms.map((s) => serializeShowroom(s, req)),
      total,
      limit,
      offset,
    });
  }),
);

// ─── Get one ───────────────────────────────────────────────────────────────────

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);
    res.json(serializeShowroom(showroom, req));
  }),
);

// ─── Create ────────────────────────────────────────────────────────────────────

router.post(
  "/",
  validateBody(showroomCreateSchema),
  asyncHandler(async (req, res) => {
    const { name, description, spaceType, roomTemplateId, roomConfig } = req.validatedBody;
    const resolvedSpaceType = spaceType ?? "INFINITE_STUDIO";

    // Enforce contract not already caught by schema superRefine (when spaceType omitted)
    if ((resolvedSpaceType === "INFINITE_STUDIO" || resolvedSpaceType === "BOUNDED_ROOM") && roomTemplateId) {
      throw new ApiError(400, `spaceType ${resolvedSpaceType} must not have a roomTemplateId`);
    }
    if (resolvedSpaceType === "TEMPLATE" && !roomTemplateId) {
      throw new ApiError(400, "spaceType TEMPLATE requires roomTemplateId");
    }

    if (roomTemplateId) {
      const template = await prisma.roomTemplate.findUnique({ where: { id: roomTemplateId } });
      if (!template) throw new ApiError(400, "roomTemplateId does not reference an existing template");
    }

    const showroom = await prisma.showroom.create({
      data: { name, description, spaceType: resolvedSpaceType, roomTemplateId, roomConfig },
      include: showroomAdminInclude,
    });

    res.status(201).json(serializeShowroom(showroom, req));
  }),
);

// ─── Update ────────────────────────────────────────────────────────────────────

router.patch(
  "/:id",
  validateBody(showroomUpdateSchema),
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);
    const { name, description, spaceType, roomTemplateId, roomConfig, thumbnailAssetId } = req.validatedBody;

    // Resolve effective spaceType and roomTemplateId after this update
    const effectiveSpaceType = spaceType ?? showroom.spaceType;
    const effectiveTemplateId = roomTemplateId !== undefined ? roomTemplateId : showroom.roomTemplateId;

    if ((effectiveSpaceType === "INFINITE_STUDIO" || effectiveSpaceType === "BOUNDED_ROOM") && effectiveTemplateId != null) {
      throw new ApiError(400, `spaceType ${effectiveSpaceType} must not have a roomTemplateId`);
    }
    if (effectiveSpaceType === "TEMPLATE" && !effectiveTemplateId) {
      throw new ApiError(400, "spaceType TEMPLATE requires roomTemplateId");
    }

    if (roomTemplateId !== undefined && roomTemplateId !== null) {
      const template = await prisma.roomTemplate.findUnique({ where: { id: roomTemplateId } });
      if (!template) throw new ApiError(400, "roomTemplateId does not reference an existing template");
    }

    if (thumbnailAssetId !== undefined && thumbnailAssetId !== null) {
      const asset = await prisma.asset.findUnique({ where: { id: thumbnailAssetId } });
      if (!asset) throw new ApiError(400, "thumbnailAssetId does not reference an existing asset");
    }

    const updated = await prisma.showroom.update({
      where: { id: showroom.id },
      data: {
        ...(name !== undefined && { name }),
        ...(description !== undefined && { description }),
        ...(spaceType !== undefined && { spaceType }),
        ...(roomTemplateId !== undefined && { roomTemplateId }),
        ...(roomConfig !== undefined && { roomConfig }),
        ...(thumbnailAssetId !== undefined && { thumbnailAssetId }),
      },
      include: showroomAdminInclude,
    });

    res.json(serializeShowroom(updated, req));
  }),
);

// ─── Complete editor snapshot ────────────────────────────────────────────────

router.put(
  "/:id/snapshot",
  validateBody(showroomSnapshotSchema),
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);
    const snapshot = req.validatedBody;

    await assertSnapshotReferences(snapshot);

    if (showroom.status === "DRAFT") {
      const { products, ...showroomFields } = snapshot;
      await prisma.$transaction([
        prisma.showroomProduct.deleteMany({ where: { showroomId: showroom.id } }),
        ...(products.length > 0
          ? [prisma.showroomProduct.createMany({
              data: products.map((product) => ({ ...product, showroomId: showroom.id })),
            })]
          : []),
        prisma.showroom.update({
          where: { id: showroom.id },
          data: showroomFields,
        }),
      ]);
    } else {
      if (!showroom.draft) {
        throw new ApiError(409, "Create a working copy before saving a live showroom");
      }
      await prisma.showroomDraft.update({
        where: { id: showroom.draft.id },
        data: { snapshot },
      });
    }

    const updated = await requireShowroom(showroom.id);
    res.json(serializeShowroom(updated, req));
  }),
);

// ─── Delete ────────────────────────────────────────────────────────────────────

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (!["DRAFT", "ARCHIVED"].includes(showroom.status)) {
      throw new ApiError(409, "Only DRAFT or ARCHIVED showrooms can be deleted");
    }

    await prisma.showroom.delete({ where: { id: showroom.id } });
    res.status(204).end();
  }),
);

// ─── Clone ─────────────────────────────────────────────────────────────────────

router.post(
  "/:id/clone",
  asyncHandler(async (req, res) => {
    const source = await requireShowroom(req.params.id);

    const cloned = await prisma.$transaction(async (tx) => {
      const newShowroom = await tx.showroom.create({
        data: {
          name: `Copy of ${source.name}`,
          description: source.description,
          spaceType: source.spaceType,
          roomTemplateId: source.roomTemplateId,
          roomConfig: source.roomConfig,
          status: "DRAFT",
        },
      });

      if (source.products.length > 0) {
        await tx.showroomProduct.createMany({
          data: source.products.map(({ id: _id, showroomId: _sid, createdAt: _ca, updatedAt: _ua, product: _prod, ...p }) => ({
            ...p,
            showroomId: newShowroom.id,
          })),
        });
      }

      return tx.showroom.findUnique({
        where: { id: newShowroom.id },
        include: showroomAdminInclude,
      });
    });

    res.status(201).json(serializeShowroom(cloned, req));
  }),
);

// ─── Product Placements ────────────────────────────────────────────────────────

router.post(
  "/:id/products",
  validateBody(showroomProductCreateSchema),
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);
    const { productId, instanceLabel, position, rotation, scale, isInteractive, overrides } = req.validatedBody;

    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw new ApiError(400, "productId does not reference an existing product");

    const placement = await prisma.showroomProduct.create({
      data: {
        showroomId: showroom.id,
        productId,
        instanceLabel: instanceLabel ?? null,
        position,
        rotation,
        scale,
        isInteractive: isInteractive ?? true,
        overrides: overrides ?? null,
      },
      include: { product: { select: { id: true, name: true, status: true } } },
    });

    res.status(201).json(placement);
  }),
);

router.patch(
  "/:id/products/:placementId",
  validateBody(showroomProductUpdateSchema),
  asyncHandler(async (req, res) => {
    const placement = await requirePlacement(req.params.id, req.params.placementId);
    const { instanceLabel, position, rotation, scale, isInteractive, overrides } = req.validatedBody;

    const updated = await prisma.showroomProduct.update({
      where: { id: placement.id },
      data: {
        ...(instanceLabel !== undefined && { instanceLabel }),
        ...(position !== undefined && { position }),
        ...(rotation !== undefined && { rotation }),
        ...(scale !== undefined && { scale }),
        ...(isInteractive !== undefined && { isInteractive }),
        ...(overrides !== undefined && { overrides }),
      },
      include: { product: { select: { id: true, name: true, status: true } } },
    });

    res.json(updated);
  }),
);

router.delete(
  "/:id/products/:placementId",
  asyncHandler(async (req, res) => {
    const placement = await requirePlacement(req.params.id, req.params.placementId);
    await prisma.showroomProduct.delete({ where: { id: placement.id } });
    res.status(204).end();
  }),
);

// ─── Lifecycle ────────────────────────────────────────────────────────────────

router.patch(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (!["DRAFT", "UNLISTED"].includes(showroom.status)) {
      throw new ApiError(409, `Cannot publish a showroom with status ${showroom.status}`);
    }

    // Validate content when publishing for the first time from DRAFT
    if (showroom.status === "DRAFT") {
      const snapshot = buildSnapshotFromShowroom(showroom);
      const { valid, issues } = await validatePublishSnapshot(snapshot);
      if (!valid) {
        throw new ApiError(422, "Publish validation failed", { issues });
      }
    }

    const updated = await prisma.showroom.update({
      where: { id: showroom.id },
      data: {
        status: "PUBLISHED",
        publishedAt: showroom.publishedAt ?? new Date(),
      },
      include: showroomAdminInclude,
    });

    res.json(serializeShowroom(updated, req));
  }),
);

router.patch(
  "/:id/unpublish",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (showroom.status !== "PUBLISHED") {
      throw new ApiError(409, `Cannot unpublish a showroom with status ${showroom.status}`);
    }

    const updated = await prisma.showroom.update({
      where: { id: showroom.id },
      data: { status: "UNLISTED" },
      include: showroomAdminInclude,
    });

    res.json(serializeShowroom(updated, req));
  }),
);

router.patch(
  "/:id/relist",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (showroom.status !== "UNLISTED") {
      throw new ApiError(409, `Cannot relist a showroom with status ${showroom.status}`);
    }

    const updated = await prisma.showroom.update({
      where: { id: showroom.id },
      data: { status: "PUBLISHED" },
      include: showroomAdminInclude,
    });

    res.json(serializeShowroom(updated, req));
  }),
);

router.patch(
  "/:id/archive",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (showroom.status === "ARCHIVED") {
      throw new ApiError(409, "Showroom is already archived");
    }

    const updated = await prisma.showroom.update({
      where: { id: showroom.id },
      data: { status: "ARCHIVED" },
      include: showroomAdminInclude,
    });

    res.json(serializeShowroom(updated, req));
  }),
);

router.patch(
  "/:id/restore",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (showroom.status !== "ARCHIVED") {
      throw new ApiError(409, "Only ARCHIVED showrooms can be restored");
    }

    const updated = await prisma.showroom.update({
      where: { id: showroom.id },
      data: { status: "DRAFT" },
      include: showroomAdminInclude,
    });

    res.json(serializeShowroom(updated, req));
  }),
);

// ─── Working Copy (Draft while Published) ─────────────────────────────────────

router.post(
  "/:id/draft",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (!["PUBLISHED", "UNLISTED"].includes(showroom.status)) {
      throw new ApiError(409, "Working copy drafts can only be created for PUBLISHED or UNLISTED showrooms");
    }

    if (showroom.draft) {
      throw new ApiError(409, "A draft already exists for this showroom");
    }

    // Snapshot current published state
    const snapshot = {
      name: showroom.name,
      description: showroom.description,
      spaceType: showroom.spaceType,
      roomTemplateId: showroom.roomTemplateId,
      roomConfig: showroom.roomConfig,
      thumbnailAssetId: showroom.thumbnailAssetId,
      products: showroom.products.map(({ id: _id, showroomId: _sid, createdAt: _ca, updatedAt: _ua, product: _p, ...p }) => p),
    };

    const draft = await prisma.showroomDraft.create({
      data: { showroomId: showroom.id, snapshot, previewTokenExpiresAt: previewTokenExpiry() },
    });

    res.status(201).json(draft);
  }),
);

router.patch(
  "/:id/draft",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (!showroom.draft) {
      throw new ApiError(404, "No draft exists for this showroom");
    }

    // Accept snapshot fields from body (no strict validation — editor sends full state)
    const allowedKeys = ["name", "description", "spaceType", "roomTemplateId", "roomConfig", "thumbnailAssetId", "products"];
    const snapshot = {};
    for (const key of allowedKeys) {
      if (req.body[key] !== undefined) snapshot[key] = req.body[key];
    }

    const updatedDraft = await prisma.showroomDraft.update({
      where: { id: showroom.draft.id },
      data: {
        snapshot: { ...showroom.draft.snapshot, ...snapshot },
      },
    });

    res.json(updatedDraft);
  }),
);

router.post(
  "/:id/draft/rotate-token",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (!showroom.draft) {
      throw new ApiError(404, "No draft exists for this showroom");
    }

    const updated = await prisma.showroomDraft.update({
      where: { id: showroom.draft.id },
      data: { previewToken: randomUUID(), previewTokenExpiresAt: previewTokenExpiry() },
    });

    res.json({ previewToken: updated.previewToken, expiresAt: updated.previewTokenExpiresAt });
  }),
);

router.post(
  "/:id/draft/publish",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (!showroom.draft) {
      throw new ApiError(404, "No draft exists for this showroom");
    }

    const { snapshot } = await prisma.showroomDraft.findUnique({
      where: { id: showroom.draft.id },
    });

    // Validate draft snapshot before committing — draft is preserved if validation fails
    const { valid, issues } = await validatePublishSnapshot(snapshot);
    if (!valid) {
      throw new ApiError(422, "Publish validation failed", { issues });
    }

    const { products: snapshotProducts = [], ...showroomFields } = snapshot;

    // Atomic: replace placements + update showroom + delete draft
    await prisma.$transaction([
      prisma.showroomProduct.deleteMany({ where: { showroomId: showroom.id } }),
      ...(snapshotProducts.length > 0
        ? [prisma.showroomProduct.createMany({
            data: snapshotProducts.map((p) => ({ ...p, showroomId: showroom.id })),
          })]
        : []),
      prisma.showroom.update({
        where: { id: showroom.id },
        data: {
          ...showroomFields,
          status: "PUBLISHED",
          publishedAt: showroom.publishedAt ?? new Date(),
        },
      }),
      prisma.showroomDraft.delete({ where: { id: showroom.draft.id } }),
    ]);

    const updated = await prisma.showroom.findUnique({
      where: { id: showroom.id },
      include: showroomAdminInclude,
    });

    res.json(serializeShowroom(updated, req));
  }),
);

router.delete(
  "/:id/draft",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    if (!showroom.draft) {
      throw new ApiError(404, "No draft exists for this showroom");
    }

    await prisma.showroomDraft.delete({ where: { id: showroom.draft.id } });
    res.status(204).end();
  }),
);

// ─── Validate Publish ──────────────────────────────────────────────────────────

router.post(
  "/:id/validate-publish",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);

    // Use draft snapshot if available, else build from live data
    let snapshot;
    if (showroom.draft?.snapshot) {
      snapshot = showroom.draft.snapshot;
    } else {
      snapshot = buildSnapshotFromShowroom(showroom);
    }

    const { valid, issues } = await validatePublishSnapshot(snapshot);
    res.json({ valid, issues });
  }),
);

// ─── Helpers ───────────────────────────────────────────────────────────────────

async function requireShowroom(id) {
  const showroom = await prisma.showroom.findUnique({
    where: { id },
    include: showroomAdminInclude,
  });
  if (!showroom) throw new ApiError(404, "Showroom not found");
  return showroom;
}

async function requirePlacement(showroomId, placementId) {
  const placement = await prisma.showroomProduct.findUnique({
    where: { id: placementId },
  });
  if (!placement || placement.showroomId !== showroomId) {
    throw new ApiError(404, "Placement not found");
  }
  return placement;
}

async function assertSnapshotReferences(snapshot) {
  if (snapshot.roomTemplateId) {
    const template = await prisma.roomTemplate.findUnique({
      where: { id: snapshot.roomTemplateId },
      select: { id: true },
    });
    if (!template) {
      throw new ApiError(400, "roomTemplateId does not reference an existing template");
    }
  }

  if (snapshot.thumbnailAssetId) {
    const asset = await prisma.asset.findUnique({
      where: { id: snapshot.thumbnailAssetId },
      select: { id: true },
    });
    if (!asset) {
      throw new ApiError(400, "thumbnailAssetId does not reference an existing asset");
    }
  }

  const productIds = [...new Set(snapshot.products.map((product) => product.productId))];
  if (productIds.length === 0) return;

  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true },
  });
  const found = new Set(products.map((product) => product.id));
  const missing = productIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new ApiError(400, `Snapshot references missing products: ${missing.join(", ")}`);
  }
}

function buildSnapshotFromShowroom(showroom) {
  return {
    name: showroom.name,
    description: showroom.description ?? null,
    spaceType: showroom.spaceType,
    roomTemplateId: showroom.roomTemplateId ?? null,
    roomConfig: showroom.roomConfig ?? null,
    thumbnailAssetId: showroom.thumbnailAssetId ?? null,
    products: (showroom.products ?? []).map(
      ({ id: _id, showroomId: _sid, createdAt: _ca, updatedAt: _ua, product: _prod, ...p }) => p,
    ),
  };
}

async function validatePublishSnapshot(snapshot) {
  const issues = [];
  const parsed = showroomSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    return {
      valid: false,
      issues: parsed.error.issues.map((issue) => ({
        code: issue.path[0] === "name" ? "INVALID_NAME" : "INVALID_SNAPSHOT",
        path: issue.path.join(".") || "snapshot",
        message: issue.message,
        ...(typeof issue.path[1] === "number" && snapshot?.products?.[issue.path[1]]?.productId
          ? { productId: snapshot.products[issue.path[1]].productId }
          : {}),
      })),
    };
  }
  snapshot = parsed.data;

  // Name
  if (!snapshot.name || !snapshot.name.trim()) {
    issues.push({ code: "INVALID_NAME", path: "name", message: "Showroom name is required" });
  }

  // TEMPLATE requires a room template with a READY model asset
  if (snapshot.spaceType === "TEMPLATE") {
    if (!snapshot.roomTemplateId) {
      issues.push({ code: "MISSING_TEMPLATE", path: "roomTemplateId", message: "TEMPLATE showrooms require a room template" });
    } else {
      const template = await prisma.roomTemplate.findUnique({
        where: { id: snapshot.roomTemplateId },
        select: { id: true, name: true, modelAsset: { select: { id: true, status: true } } },
      });
      if (!template) {
        issues.push({ code: "TEMPLATE_NOT_FOUND", path: "roomTemplateId", message: "Room template not found" });
      } else if (!template.modelAsset) {
        issues.push({ code: "TEMPLATE_NO_MODEL", path: "roomTemplateId", message: `Room template "${template.name}" has no model asset` });
      } else if (template.modelAsset.status !== "READY") {
        issues.push({ code: "TEMPLATE_MODEL_NOT_READY", path: "roomTemplateId", message: `Room template "${template.name}" model asset is ${template.modelAsset.status}` });
      }
    }
  }

  // Thumbnail asset must be READY IMAGE
  if (snapshot.thumbnailAssetId) {
    const thumbAsset = await prisma.asset.findUnique({
      where: { id: snapshot.thumbnailAssetId },
      select: { id: true, status: true, kind: true },
    });
    if (!thumbAsset) {
      issues.push({ code: "THUMBNAIL_NOT_FOUND", path: "thumbnailAssetId", message: "Thumbnail asset not found" });
    } else if (thumbAsset.status !== "READY") {
      issues.push({ code: "THUMBNAIL_NOT_READY", path: "thumbnailAssetId", message: `Thumbnail asset is ${thumbAsset.status} (must be READY)` });
    } else if (thumbAsset.kind !== "IMAGE") {
      issues.push({ code: "THUMBNAIL_WRONG_KIND", path: "thumbnailAssetId", message: `Thumbnail must be an IMAGE asset (found ${thumbAsset.kind})` });
    }
  }

  // Products: exist, PUBLISHED, READY model, valid overrides
  const products = snapshot.products ?? [];
  if (products.length > 0) {
    const productIds = [...new Set(products.map((p) => p.productId))];
    const dbProducts = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        name: true,
        status: true,
        modelAsset: { select: { id: true, status: true } },
        colors: { select: { id: true } },
        materials: { select: { id: true } },
      },
    });
    const productMap = new Map(dbProducts.map((p) => [p.id, p]));

    // Batch-load override environment IDs
    const overrideEnvIds = [
      ...new Set(products.filter((p) => p.overrides?.environmentId).map((p) => p.overrides.environmentId)),
    ];
    let validEnvIds = new Set();
    if (overrideEnvIds.length > 0) {
      const envs = await prisma.environment.findMany({
        where: { id: { in: overrideEnvIds } },
        select: { id: true },
      });
      validEnvIds = new Set(envs.map((e) => e.id));
    }

    for (const placement of products) {
      const product = productMap.get(placement.productId);
      const ctx = { productId: placement.productId };
      if (!product) {
        issues.push({ code: "PRODUCT_NOT_FOUND", path: `products[${placement.productId}]`, message: `Product ${placement.productId} not found`, ...ctx });
        continue;
      }
      const pctx = { ...ctx, productName: product.name };
      if (product.status !== "PUBLISHED") {
        issues.push({ code: "PRODUCT_NOT_PUBLISHED", path: `products[${placement.productId}]`, message: `Product "${product.name}" must be PUBLISHED (is ${product.status})`, ...pctx });
      }
      const assetStatus = product.modelAsset?.status;
      if (assetStatus !== "READY") {
        const statusDesc = assetStatus ? `asset is ${assetStatus}` : "no model configured";
        issues.push({ code: "PRODUCT_MODEL_NOT_READY", path: `products[${placement.productId}]`, message: `Product "${product.name}" model is not ready (${statusDesc})`, ...pctx });
      }

      const ov = placement.overrides;
      if (ov) {
        if (ov.colorId != null && !product.colors.some((c) => c.id === ov.colorId)) {
          issues.push({ code: "OVERRIDE_INVALID_COLOR", path: `products[${placement.productId}].overrides.colorId`, message: `Color override ${ov.colorId} is not a valid color for product "${product.name}"`, ...pctx });
        }
        if (ov.materialId != null && !product.materials.some((m) => m.id === ov.materialId)) {
          issues.push({ code: "OVERRIDE_INVALID_MATERIAL", path: `products[${placement.productId}].overrides.materialId`, message: `Material override ${ov.materialId} is not a valid material for product "${product.name}"`, ...pctx });
        }
        if (ov.environmentId != null && !validEnvIds.has(ov.environmentId)) {
          issues.push({ code: "OVERRIDE_INVALID_ENVIRONMENT", path: `products[${placement.productId}].overrides.environmentId`, message: `Environment override ${ov.environmentId} not found`, ...pctx });
        }
      }
    }
  }

  return { valid: issues.length === 0, issues };
}

export default router;
