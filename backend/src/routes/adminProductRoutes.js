import express from "express";
import { parsePagination } from "../lib/pagination.js";
import prisma from "../lib/prisma.js";
import {
  assertProductCanBePublished,
  productConfigInclude,
  serializeProduct,
} from "../lib/productLifecycle.js";
import { assertReadyAsset } from "../lib/assetService.js";
import { assertProductDraftReferencesAccessible } from "../lib/productReferenceAccess.js";
import { publishProductDraft, serializeProductForEditor } from "../lib/productDraftService.js";
import { statusCounts } from "../lib/statusCounts.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { assertReferencedResourceAccess, assertResourceAccess } from "../middleware/authz.js";
import { resourceScopeWhere } from "../lib/authz.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";

const PRODUCT_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"];

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

router.get(
  "/status-counts",
  asyncHandler(async (req, res) => {
    res.json(await statusCounts(prisma.product, PRODUCT_STATUSES, resourceScopeWhere(req.actor)));
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    // When the caller explicitly provides pagination params, return a page
    // object { data, total, limit, offset } so the client can display a
    // correct total count and navigate pages. Without explicit params the
    // response stays as a plain array for backward-compat callers (editor).
    const paginate = req.query.limit !== undefined || req.query.offset !== undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    // Combined via AND (not a flat spread) because resourceScopeWhere() and the
    // q-search condition below each need their own OR clause — spreading both
    // into one object literal would have the later `OR` key silently overwrite
    // the tenant-scoping one, leaking cross-org results to a searching org actor.
    const where = {
      AND: [
        resourceScopeWhere(req.actor),
        ...(req.query.status ? [{ status: req.query.status }] : []),
        ...(req.query.assetId ? [{ modelAssetId: req.query.assetId }] : []),
        // Matches the admin-side search fields already exposed client-side
        // (name, id) before this endpoint took over search server-side.
        ...(q ? [{ OR: [{ name: { contains: q, mode: "insensitive" } }, { id: { contains: q, mode: "insensitive" } }] }] : []),
      ],
    };
    // Sort from an allowlist only — never interpolate arbitrary columns.
    const SORT_FIELDS = new Set(["name", "status", "createdAt", "updatedAt"]);
    const sortField = SORT_FIELDS.has(String(req.query.sort)) ? String(req.query.sort) : "createdAt";
    const sortOrder = req.query.order === "asc" ? "asc" : "desc";
    // A single-column sort ties on repeated values (e.g. many products sharing
    // a status), which reshuffles rows across offset pages. Break ties on the
    // unique id so pagination stays stable regardless of sortField — same
    // convention as Organizations/Users/Assets. The unpaginated (editor
    // asset-picker) fallback keeps its original fixed order since it has no
    // sort/order UI to drive it.
    const orderBy = paginate ? [{ [sortField]: sortOrder }, { id: "asc" }] : { createdAt: "desc" };

    if (paginate) {
      const [products, total] = await Promise.all([
        prisma.product.findMany({
          where,
          orderBy,
          take: limit,
          skip: offset,
          include: { modelAsset: true, thumbnailAsset: true, publishedConfig: true },
        }),
        prisma.product.count({ where }),
      ]);
      res.json({ data: products.map((product) => serializeProduct(req, product)), total, limit, offset });
    } else {
      const products = await prisma.product.findMany({
        where,
        orderBy,
        take: limit,
        skip: offset,
        include: { modelAsset: true, thumbnailAsset: true, publishedConfig: true },
      });
      res.json(products.map((product) => serializeProduct(req, product)));
    }
  }),
);

router.get(
  "/:id/config",
  asyncHandler(async (req, res) => {
    const product = await findProductConfig(req.params.id, req.actor, "read");
    res.json(serializeProduct(req, product));
  }),
);

// Legacy quick-publish path (Products-list row action). The action is
// "publish" (not "write") so this respects publishPolicy REQUIRE_APPROVAL for
// ORG_EDITOR the same way the editor's own publish route does — the original
// bug here checked "write", letting an editor bypass required review.
router.patch(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    const product = await findProductConfig(req.params.id, req.actor, "publish");
    // The relational modelAssetId/thumbnailAssetId columns (settable via
    // PATCH /:id/model-asset) can diverge from the draft snapshot; re-check
    // them explicitly so a scope change on the relational asset can't be
    // masked by an otherwise-valid snapshot reference (see
    // assetScoping.integration.test.js "REPRO(T4): legacy PATCH publish
    // revalidates the relational model when its draft snapshot differs").
    await assertProductDraftReferencesAccessible(req.actor, {
      modelAssetId: product.modelAssetId,
      thumbnailAssetId: product.thumbnailAssetId,
    });

    const draft = await prisma.productDraft.findUnique({
      where: { productId: product.id },
      select: { id: true },
    });
    if (draft) {
      // Draft-authored product (created via the Visual Editor / POST
      // /admin/products): publish through the same path the editor's own
      // Publish button uses, so ProductPublishedConfig and the relational
      // hotspot/color/material projections stay in sync with the draft —
      // this route used to hand-roll a simpler version that skipped that
      // sync entirely.
      const updated = await publishProductDraft(product.id, req.actor);
      return res.json(serializeProductForEditor(req, updated));
    }

    // Legacy relational-only product (created via POST /products or
    // /products/with-config, no ProductDraft ever created for it): there is
    // no snapshot to sync, so publish stays a plain status flip after the
    // original relational completeness check.
    assertProductCanBePublished(product);
    const updated = await prisma.product.update({
      where: { id: product.id },
      data: { status: "PUBLISHED", publishedAt: new Date() },
      include: { modelAsset: true, thumbnailAsset: true },
    });
    res.json(serializeProduct(req, updated));
  }),
);

router.patch(
  "/:id/unpublish",
  asyncHandler(async (req, res) => {
    const product = await requireProduct(req.params.id, req.actor, "write");
    const updated = await updateProductStatus(product.id, "DRAFT", null);

    res.json(serializeProduct(req, updated));
  }),
);

router.patch(
  "/:id/archive",
  asyncHandler(async (req, res) => {
    const product = await requireProduct(req.params.id, req.actor, "write");
    const updated = await updateProductStatus(product.id, "ARCHIVED", null);

    res.json(serializeProduct(req, updated));
  }),
);

router.patch(
  "/:id/model-asset",
  asyncHandler(async (req, res) => {
    const { assetId } = req.body ?? {};
    if (!assetId || typeof assetId !== "string") {
      throw new ApiError(400, "assetId is required");
    }

    const product = await findProductConfig(req.params.id, req.actor, "write");

    const newAsset = await prisma.asset.findUnique({ where: { id: assetId } });
    if (newAsset) assertReferencedResourceAccess(req.actor, newAsset, "Asset");
    const assetError = assertReadyAsset(newAsset, "MODEL", "model asset");
    if (assetError) throw new ApiError(400, assetError);

    const previousAsset = product.modelAsset
      ? { id: product.modelAsset.id, key: product.modelAsset.key }
      : null;

    const updated = await prisma.product.update({
      where: { id: product.id },
      data: { modelUrl: newAsset.key, modelAssetId: newAsset.id },
      include: productConfigInclude,
    });

    res.json({ product: serializeProduct(req, updated), previousAsset });
  }),
);

async function findProductConfig(id, actor, action = "read") {
  const product = await prisma.product.findUnique({
    where: { id },
    include: productConfigInclude,
  });

  assertResourceAccess(actor, product, action, "Product");
  return product;
}

async function requireProduct(id, actor, action = "read") {
  const product = await prisma.product.findUnique({ where: { id } });

  assertResourceAccess(actor, product, action, "Product");
  return product;
}

async function updateProductStatus(id, status, publishedAt) {
  return prisma.product.update({
    where: { id },
    data: { status, publishedAt },
    include: { modelAsset: true, thumbnailAsset: true },
  });
}

export default router;
