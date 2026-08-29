import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import {
  upsertDraft,
  validateProductDraftForPublish,
  publishProductDraft,
  publishProductDraftWithin,
  preflightProductPublishAssets,
  revertProductDraft,
  duplicateProduct,
  productEditorInclude,
  serializeProductForEditor,
} from "../lib/productDraftService.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { assertReferencedResourceAccess, assertResourceAccess, requirePermission } from "../middleware/authz.js";
import { hasPermission } from "../lib/authz.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { serializeProduct } from "../lib/productLifecycle.js";
import { serializeGalleryItems } from "../lib/productGallery.js";
import { getHotspotClickCounts } from "../lib/hotspotClicks.js";
import { storageProvider } from "../lib/storageProvider.js";
import { PERMISSIONS } from "../lib/permissions.js";
import { computeDraftHash, createReview, listReviewsForTarget, markStaleIfDraftChanged } from "../lib/publishReviewService.js";
import { assertProductDraftReferencesAccessible } from "../lib/productReferenceAccess.js";
import { createPreviewToken, rotatePreviewToken } from "../lib/previewTokenService.js";
import { resolveProductEnvironmentConfig } from "../lib/productEnvironmentService.js";
import { resolveProductExperienceConfig } from "../lib/productExperienceService.js";
import { normalizeProductConfigSnapshot } from "../lib/configSnapshotVersioning.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

const createProductSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    modelAssetId: z.string().min(1).optional(),
  })
  .strict();

const patchDraftSchema = z
  .object({
    config: z.record(z.unknown()),
    // Optional optimistic-concurrency guard: the revision the client last saw.
  // Revision 0 is the explicit "no draft yet" version used by the compact
  // product-list editor. It makes first-draft creation conditional as well.
  baseRevision: z.number().int().min(0).optional(),
  })
  .strict();

const duplicateSchema = z
  .object({ name: z.string().trim().min(1).max(200) })
  .strict();

const commentSchema = z
  .object({ comment: z.string().trim().max(2000).optional() })
  .strict();

const applyPresetSchema = z
  .object({
    presetId: z.string().min(1).max(128),
    mergeMode: z.enum(["replace", "merge"]),
  })
  .strict();

const vector3Schema = z.tuple([z.number(), z.number(), z.number()]);

const hotspotMarkerSchema = z.object({
  position: vector3Schema.optional(),
  normal: vector3Schema.optional(),
  anchorMode: z.enum(["surface", "floor"]).optional(),
  anchor: z.record(z.unknown()).optional(),
  objectName: z.string().max(200).nullable().optional(),
  materialName: z.string().max(200).nullable().optional(),
}).passthrough();

const hotspotFocusSchema = z.object({
  enabled: z.boolean().optional(),
  cameraPosition: vector3Schema.optional(),
  target: vector3Schema.optional(),
  transitionPreset: z.string().max(64).optional(),
  durationMs: z.number().int().min(300).max(4000).optional(),
  easingId: z.string().max(64).optional(),
}).passthrough();

const hotspotMediaSchema = z.object({
  type: z.enum(["none", "image", "video"]).optional(),
  assetKey: z.string().max(512).optional(),
  alt: z.string().max(300).optional(),
});

const hotspotActionSchema = z.object({
  type: z.enum(["show_panel", "show_callout", "open_url", "play_tour_step", "toggle_variant", "none"]).optional(),
  title: z.string().max(200).optional(),
  body: z.string().max(2000).optional(),
  // Matches RichBodyText's render-time truncation cap (frontend/src/canvas/richBody.js)
  // — bounds the passthrough object against an unbounded blob rather than
  // silently accepting arbitrarily large snapshot writes.
  richBody: z.string().max(20000).optional(),
  url: z.string().max(2048).optional(),
  variantColorId: z.string().max(128).nullable().optional(),
  variantMaterialId: z.string().max(128).nullable().optional(),
  tourStepId: z.string().max(128).nullable().optional(),
  media: hotspotMediaSchema.optional(),
}).passthrough();

const hotspotSchema = z.object({
  localId: z.string().min(1).max(128),
  markerPosition: vector3Schema.optional(),
  marker: hotspotMarkerSchema.optional(),
  focus: hotspotFocusSchema.optional(),
  action: hotspotActionSchema.optional(),
  cameraPosition: vector3Schema.optional(),
  target: vector3Schema.optional(),
  title: z.string().max(200).default(""),
  description: z.string().max(2000).default(""),
  iconType: z.string().max(64).default("info"),
  actionType: z.string().max(64).default("show_text"),
  visibilityRule: z.string().max(64).default("always"),
}).passthrough().superRefine((hotspot, ctx) => {
  if (!hotspot.markerPosition && !hotspot.marker?.position) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Hotspot requires markerPosition or marker.position",
      path: ["markerPosition"],
    });
  }
});

const putHotspotsSchema = z
  .object({ hotspots: z.array(hotspotSchema).max(50) })
  .strict();

const tourStepSchema = z.object({
  localId: z.string().min(1).max(128),
  order: z.number().int().min(0),
  title: z.string().max(200).default(""),
  description: z.string().max(2000).default(""),
  cameraPosition: z.tuple([z.number(), z.number(), z.number()]).optional(),
  cameraTarget: z.tuple([z.number(), z.number(), z.number()]).optional(),
  transitionPreset: z.enum(["cut", "smooth_orbit", "fly_in", "pan_across"]).default("smooth_orbit"),
  duration: z.number().int().min(0).max(30000).default(2000),
  dwellDuration: z.number().int().min(0).max(60000).default(3000),
});

const putTourSchema = z
  .object({
    tour: z.object({
      enabled: z.boolean().default(false),
      autoPlay: z.boolean().default(false),
      loopMode: z.enum(["none", "loop", "ping_pong"]).default("none"),
      steps: z.array(tourStepSchema).max(50),
    }),
  })
  .strict();

router.post(
  "/",
  validateBody(createProductSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody;
    const id = randomUUID();
    let modelAsset = null;
    if (body.modelAssetId) {
      modelAsset = await prisma.asset.findUnique({ where: { id: body.modelAssetId } });
      assertReferencedResourceAccess(req.actor, modelAsset, "Asset");
      if (!modelAsset) throw new ApiError(404, "Model asset not found");
      if (modelAsset.kind !== "MODEL") throw new ApiError(409, "Asset must be a MODEL");
      if (modelAsset.status !== "READY") throw new ApiError(409, "Model asset must be READY");
    }

    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          id,
          name: body.name,
          modelUrl: modelAsset?.key ?? "",
          modelAssetId: modelAsset?.id ?? null,
          status: "DRAFT",
          organizationId: req.actor?.organizationId ?? null,
          createdByUserId: req.actor?.userId ?? null,
        },
      });

      await tx.productDraft.create({
        data: {
          id: randomUUID(),
          productId: id,
          configSnapshot: normalizeProductConfigSnapshot({
            name: body.name,
            // Phase 5/G3: new products default to ordered hotspot navigation,
            // not the retired guided-tour engine. This is set here, at the
            // one unambiguous point a product is actually new, rather than
            // inferred client-side — existing products' persisted configs
            // (including ones that predate this field) are never touched.
            hotspotNavigation: { enabled: true, showNumbers: true },
            ...(modelAsset ? {
              modelAssetId: modelAsset.id,
              modelKey: modelAsset.key,
              modelUrl: storageProvider.resolvePublicUrl(modelAsset.key, req),
            } : {}),
          }),
          ...createPreviewToken(),
        },
      });

      return created;
    });

    res.status(201).json({
      id: product.id,
      name: product.name,
      status: product.status,
      editorUrl: `/admin/products/${product.id}/editor`,
    });
  }),
);

router.get(
  "/:id/editor",
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: productEditorInclude,
    });
    assertResourceAccess(req.actor, product, "read", "Product");

    // A system operator must be able to open a draft whose gallery references
    // an asset that was removed, then use the checklist to repair it. Publish
    // and org-scoped reads keep the strict reference guard.
    const { valid, errors, warnings } = await validateProductDraftForPublish(
      req.params.id,
      req.actor,
      prisma,
      { allowMissingForSystem: true },
    );

    const draftSource = product.draft?.configSnapshot && typeof product.draft.configSnapshot === "object"
      ? normalizeProductConfigSnapshot(product.draft.configSnapshot)
      : null;
    const draftSnapshot = draftSource
      ? {
          ...draftSource,
          environmentConfig: await resolveProductEnvironmentConfig(req, draftSource.environmentConfig),
          experienceConfig: await resolveProductExperienceConfig(req, draftSource),
          gallery: await serializeGalleryItems(req, draftSource.gallery),
        }
      : null;

    const rawPublishedSnapshot = product.publishedConfig?.configSnapshot ??
      (product.publishedAt ? buildPublishedSnapshotFromProduct(product) : null);
    const publishedSource = rawPublishedSnapshot && typeof rawPublishedSnapshot === "object"
      ? normalizeProductConfigSnapshot(rawPublishedSnapshot)
      : null;
    const publishedSnapshot = publishedSource
      ? {
          ...publishedSource,
          environmentConfig: await resolveProductEnvironmentConfig(req, publishedSource.environmentConfig),
          experienceConfig: await resolveProductExperienceConfig(req, publishedSource),
          gallery: await serializeGalleryItems(req, publishedSource.gallery),
        }
      : null;

    const publishedConfig = product.publishedConfig
      ? { configSnapshot: publishedSnapshot, publishedAt: product.publishedConfig.publishedAt }
      : product.publishedAt
        ? { configSnapshot: publishedSnapshot, publishedAt: product.publishedAt }
        : null;

    res.json({
      product: serializeProductForEditor(req, product),
      draft: product.draft
        ? {
            configSnapshot: draftSnapshot,
            previewToken: product.draft.previewToken,
            previewTokenExpiresAt: product.draft.previewTokenExpiresAt,
            revision: product.draft.revision,
            updatedAt: product.draft.updatedAt,
          }
        : null,
      publishedConfig,
      checklist: { valid, errors, warnings },
      hotspotClickCounts: await getHotspotClickCounts(req.params.id),
    });
  }),
);

// Rotate the draft preview token: mint a new value + expiry so any previously
// shared preview URL stops working. Write access required.
router.post(
  "/:id/preview/rotate",
  asyncHandler(async (req, res) => {
    await requireProductExists(req.params.id, req.actor, "write");
    const draft = await prisma.productDraft.findUnique({
      where: { productId: req.params.id },
      select: { id: true },
    });
    if (!draft) throw new ApiError(404, "Product draft not found");
    const rotated = await rotatePreviewToken(prisma.productDraft, { productId: req.params.id });
    res.json({
      previewToken: rotated.previewToken,
      previewTokenExpiresAt: rotated.previewTokenExpiresAt,
    });
  }),
);

router.patch(
  "/:id/draft",
  validateBody(patchDraftSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody;
    await requireProductExists(req.params.id, req.actor, "write");
    await assertProductDraftReferencesAccessible(req.actor, body.config);
    const draft = await upsertDraft(req.params.id, body.config, { baseRevision: body.baseRevision });
    await markStaleIfDraftChanged("PRODUCT", req.params.id, computeDraftHash(draft.configSnapshot));
    res.json({ updatedAt: draft.updatedAt, revision: draft.revision });
  }),
);

router.post(
  "/:id/validate",
  asyncHandler(async (req, res) => {
    await requireProductExists(req.params.id, req.actor, "write");
    await preflightProductPublishAssets(req.params.id);
    const result = await validateProductDraftForPublish(req.params.id, req.actor);
    res.json(result);
  }),
);

router.get(
  "/:id/reviews",
  asyncHandler(async (req, res) => {
    await requireProductExists(req.params.id, req.actor, "read");
    res.json(await listReviewsForTarget("PRODUCT", req.params.id));
  }),
);

router.post(
  "/:id/reviews",
  requirePermission(PERMISSIONS.ORG_CONTENT_SUBMIT_PUBLISH),
  validateBody(commentSchema),
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { draft: true, organization: true },
    });
    assertResourceAccess(req.actor, product, "read", "Product");
    if (!product.organizationId || product.organization?.publishPolicy !== "REQUIRE_APPROVAL") {
      throw new ApiError(400, "This product does not use the publish review workflow");
    }

    await preflightProductPublishAssets(product.id);
    const { valid, errors, warnings } = await validateProductDraftForPublish(product.id, req.actor);
    if (!valid) {
      throw new ApiError(400, "Product cannot be submitted for review", { validationErrors: errors });
    }

    const review = await createReview({
      targetType: "PRODUCT",
      targetId: product.id,
      organizationId: product.organizationId,
      submittedByUserId: req.actor.userId,
      draftHash: computeDraftHash(product.draft?.configSnapshot ?? {}),
      checklistSnapshot: { valid, errors, warnings },
      submitComment: req.validatedBody.comment,
    });
    res.status(201).json(review);
  }),
);

/**
 * Load a product + one of its reviews together, enforcing that the review
 * really belongs to this product and that the actor may see both (404s for
 * cross-org rather than leaking existence). Shared by approve/reject/cancel.
 */
async function loadProductReview(productId, reviewId, actor, { includeDraft = false } = {}) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: includeDraft ? { draft: true } : undefined,
  });
  assertResourceAccess(actor, product, "read", "Product");

  const review = await prisma.publishReview.findUnique({ where: { id: reviewId } });
  if (!review || review.targetType !== "PRODUCT" || review.targetId !== product.id) {
    throw new ApiError(404, "Review not found");
  }
  assertResourceAccess(actor, review, "read", "Review");

  return { product, review };
}

function canReview(actor) {
  return hasPermission(actor, PERMISSIONS.ORG_CONTENT_REVIEW_PUBLISH) || hasPermission(actor, PERMISSIONS.SYSTEM_PUBLISH_REVIEW);
}

router.post(
  "/:id/reviews/:reviewId/approve",
  asyncHandler(async (req, res) => {
    const { product, review } = await loadProductReview(req.params.id, req.params.reviewId, req.actor, {
      includeDraft: true,
    });
    if (!canReview(req.actor)) {
      throw new ApiError(403, "Insufficient permissions");
    }

    if (review.status !== "SUBMITTED") {
      throw new ApiError(409, `Review is ${review.status.toLowerCase()}, not awaiting approval`);
    }

    // Pre-flight hash check for the common case (fast STALE without opening a
    // transaction). The authoritative check happens INSIDE the transaction
    // below — this one alone would race a draft edit landing after it.
    const currentHash = computeDraftHash(product.draft?.configSnapshot ?? {});
    if (currentHash !== review.draftHash) {
      await prisma.publishReview.update({ where: { id: review.id }, data: { status: "STALE" } });
      throw new ApiError(409, "The draft has changed since this review was submitted");
    }

    await preflightProductPublishAssets(product.id);

    // Atomic approval: claim the review (conditional flip on status=SUBMITTED)
    // and publish the draft in ONE transaction. If the publish fails or the
    // process dies mid-request, the claim rolls back — the review can never be
    // left SUBMITTED against an already-published product, and two concurrent
    // approvals cannot both publish (the second claim matches 0 rows → 409).
    let staleDetected = false;
    try {
      const updatedReview = await prisma.$transaction(async (tx) => {
        // Lock the draft row so a concurrent PATCH cannot modify it between our
        // hash re-check and the publish. Then re-read + re-compare the hash
        // INSIDE the transaction: this closes the race where the draft is
        // edited after the pre-flight check but before publish reads it —
        // otherwise a stale review could publish an unreviewed snapshot.
        await tx.$queryRaw`SELECT id FROM "ProductDraft" WHERE "productId" = ${product.id} FOR UPDATE`;
        const lockedDraft = await tx.productDraft.findUnique({ where: { productId: product.id } });
        if (computeDraftHash(lockedDraft?.configSnapshot ?? {}) !== review.draftHash) {
          staleDetected = true;
          throw new ApiError(409, "The draft has changed since this review was submitted");
        }

        const claim = await tx.publishReview.updateMany({
          where: { id: review.id, status: "SUBMITTED" },
          data: {
            status: "PUBLISHED",
            reviewedByUserId: req.actor.userId,
            reviewedAt: new Date(),
            publishedAt: new Date(),
          },
        });
        if (claim.count !== 1) {
          throw new ApiError(409, "Review is no longer awaiting approval");
        }
        await publishProductDraftWithin(tx, product.id, req.actor);
        return tx.publishReview.findUnique({ where: { id: review.id } });
      });
      res.json(updatedReview);
    } catch (error) {
      // The STALE flip must persist, so it runs after the transaction rolled
      // back (doing it inside would roll back with everything else).
      if (staleDetected) {
        await prisma.publishReview.update({ where: { id: review.id }, data: { status: "STALE" } });
      }
      throw error;
    }
  }),
);

router.post(
  "/:id/reviews/:reviewId/reject",
  validateBody(commentSchema),
  asyncHandler(async (req, res) => {
    const { review } = await loadProductReview(req.params.id, req.params.reviewId, req.actor);
    if (!canReview(req.actor)) {
      throw new ApiError(403, "Insufficient permissions");
    }
    if (review.status !== "SUBMITTED") {
      throw new ApiError(409, `Review is ${review.status.toLowerCase()}, not awaiting a decision`);
    }

    const updated = await prisma.publishReview.update({
      where: { id: review.id },
      data: {
        status: "REJECTED",
        reviewedByUserId: req.actor.userId,
        reviewedAt: new Date(),
        reviewComment: req.validatedBody.comment ?? null,
      },
    });
    res.json(updated);
  }),
);

router.post(
  "/:id/reviews/:reviewId/cancel",
  asyncHandler(async (req, res) => {
    const { review } = await loadProductReview(req.params.id, req.params.reviewId, req.actor);
    const isSubmitter = review.submittedByUserId === req.actor.userId;
    if (!isSubmitter && !canReview(req.actor)) {
      throw new ApiError(403, "Insufficient permissions");
    }
    if (review.status !== "SUBMITTED") {
      throw new ApiError(409, `Review is ${review.status.toLowerCase()}, not awaiting a decision`);
    }

    const updated = await prisma.publishReview.update({
      where: { id: review.id },
      data: { status: "CANCELED", reviewedByUserId: req.actor.userId, reviewedAt: new Date() },
    });
    res.json(updated);
  }),
);

router.post(
  "/:id/reviews/:reviewId/override-publish",
  requirePermission(PERMISSIONS.SYSTEM_PUBLISH_OVERRIDE),
  asyncHandler(async (req, res) => {
    const { review } = await loadProductReview(req.params.id, req.params.reviewId, req.actor);
    if (review.status === "PUBLISHED" || review.status === "CANCELED") {
      throw new ApiError(409, `Review is already ${review.status.toLowerCase()}`);
    }

    await preflightProductPublishAssets(req.params.id);

    // Force through regardless of draftHash/status — escalation path for a
    // stuck SUBMITTED/STALE/REJECTED review (docs/DECISIONS.md).
    // Always publishes the current draft; PublishReview keeps no separate
    // config snapshot to "replay" an older state. Atomic like approve: claim
    // (any non-terminal status) then publish in one transaction.
    const updated = await prisma.$transaction(async (tx) => {
      const claim = await tx.publishReview.updateMany({
        where: { id: review.id, status: { notIn: ["PUBLISHED", "CANCELED"] } },
        data: {
          status: "PUBLISHED",
          reviewedByUserId: req.actor.userId,
          reviewedAt: new Date(),
          publishedAt: new Date(),
        },
      });
      if (claim.count !== 1) {
        throw new ApiError(409, "Review is already published or canceled");
      }
      await publishProductDraftWithin(tx, req.params.id, req.actor);
      return tx.publishReview.findUnique({ where: { id: review.id } });
    });
    res.json(updated);
  }),
);

router.post(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    await requireProductExists(req.params.id, req.actor, "publish");
    const updated = await publishProductDraft(req.params.id, req.actor);
    res.json(serializeProductForEditor(req, updated));
  }),
);

router.post(
  "/:id/revert",
  asyncHandler(async (req, res) => {
    await requireProductExists(req.params.id, req.actor, "write");
    const draft = await revertProductDraft(req.params.id, req.actor);
    res.json({ configSnapshot: draft.configSnapshot, revision: draft.revision, updatedAt: draft.updatedAt });
  }),
);

router.put(
  "/:id/hotspots",
  validateBody(putHotspotsSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody;
    await requireProductExists(req.params.id, req.actor, "write");
    await assertProductDraftReferencesAccessible(req.actor, { hotspots: body.hotspots });
    const draft = await upsertDraft(req.params.id, { hotspots: body.hotspots });
    res.json({ hotspots: draft.configSnapshot?.hotspots ?? [], updatedAt: draft.updatedAt });
  }),
);

router.put(
  "/:id/tour",
  validateBody(putTourSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody;
    await requireProductExists(req.params.id, req.actor, "write");
    const draft = await upsertDraft(req.params.id, { tour: body.tour });
    res.json({ tour: draft.configSnapshot?.tour ?? body.tour, updatedAt: draft.updatedAt });
  }),
);

router.post(
  "/:id/duplicate",
  validateBody(duplicateSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody;
    const newProduct = await duplicateProduct({
      sourceProductId: req.params.id,
      name: body.name,
      actor: req.actor,
    });
    res.status(201).json({
      id: newProduct.id,
      name: newProduct.name,
      status: newProduct.status,
      organizationId: newProduct.organizationId ?? null,
      editorUrl: `/admin/products/${newProduct.id}/editor`,
    });
  }),
);

const PRESET_CATEGORY_KEY = {
  lighting: "lightingConfig",
  floor: "floorConfig",
  environment: "environmentConfig",
  camera_animation: "cameraConfig",
};

router.post(
  "/:id/preset",
  validateBody(applyPresetSchema),
  asyncHandler(async (req, res) => {
    const { presetId, mergeMode } = req.validatedBody;
    await requireProductExists(req.params.id, req.actor, "write");

    if (!prisma.productPreset) {
      throw new ApiError(404, "Product presets are not configured");
    }

    const preset = await prisma.productPreset.findUnique({ where: { id: presetId } });
    if (!preset) throw new ApiError(404, "Preset not found");

    // preset.category is a free-text DB column (not a Prisma enum); reject
    // anything outside the known set instead of falling back to the raw
    // value as a write key into the draft config snapshot.
    if (!Object.prototype.hasOwnProperty.call(PRESET_CATEGORY_KEY, preset.category)) {
      throw new ApiError(400, `Unsupported preset category: ${preset.category}`);
    }
    const configKey = PRESET_CATEGORY_KEY[preset.category];

    const existing = await prisma.productDraft.findUnique({ where: { productId: req.params.id } });
    const currentSnapshot = (existing?.configSnapshot && typeof existing.configSnapshot === "object")
      ? existing.configSnapshot
      : {};

    const currentSection = (currentSnapshot[configKey] && typeof currentSnapshot[configKey] === "object")
      ? currentSnapshot[configKey]
      : {};

    const updatedSection = mergeMode === "merge"
      ? { ...currentSection, ...preset.config }
      : preset.config;

    const draft = await upsertDraft(req.params.id, { [configKey]: updatedSection });
    res.json({ updatedAt: draft.updatedAt, configSnapshot: draft.configSnapshot });
  }),
);

async function requireProductExists(id, actor, action = "write") {
  const product = await prisma.product.findUnique({
    where: { id },
    select: { id: true, organizationId: true, deletedAt: true },
  });
  assertResourceAccess(actor, product, action, "Product");
  return product;
}

function buildPublishedSnapshotFromProduct(product) {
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

export default router;
