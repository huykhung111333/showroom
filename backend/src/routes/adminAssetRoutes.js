import express from "express";
import {
  assertReadyAsset,
  assertAssetCanBeDeleted,
  assetReferenceInclude,
  buildExtraAssetReferenceMap,
  isAssetReferenced,
  serializeAsset,
  serializeBigInt,
  validateAsset,
} from "../lib/assetService.js";
import { advanceAssetValidationRun } from "../lib/assetValidationRunService.js";
import {
  attachPrimaryPreviewImage,
  assertPreviewableSourceAsset,
  backfillPrimaryPreviewJobs,
  enqueuePrimaryPreviewJob,
  PREVIEWABLE_ASSET_KINDS,
  PRIMARY_PREVIEW_PURPOSE,
} from "../lib/assetPreviewService.js";
import { clampInteger, parsePagination } from "../lib/pagination.js";
import {
  DUPLICATE_SCAN_DEFAULT_LIMIT,
  DUPLICATE_SCAN_MAX_LIMIT,
  scanDuplicateAssets,
} from "../lib/assetDedup.js";
import { statusCounts } from "../lib/statusCounts.js";
import prisma from "../lib/prisma.js";
import { storageProvider } from "../lib/storageProvider.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { assertResourceAccess, requirePermission } from "../middleware/authz.js";
import { resourceScopeWhere } from "../lib/authz.js";
import { PERMISSIONS } from "../lib/permissions.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import {
  assetCreateSchema,
  assetPreviewImageSchema,
  assetPreviewRegenerateSchema,
  assetPreviewBackfillSchema,
  assetPurposeTag,
  assetUpdateSchema,
  assetValidationRunAdvanceSchema,
  PRODUCT_EXPERIENCE_ROOM_TAG,
} from "../validation/assetSchemas.js";

const ASSET_STATUSES = ["PENDING", "READY", "INVALID", "MISSING"];
const TRIAGE_PREVIEW_LIMIT = 8;
// Must stay in sync with frontend/src/admin/opsOverviewModel.js's
// MODEL_SIZE_WARNING_BYTES/HDR_SIZE_WARNING_BYTES/STALE_PENDING_MINUTES —
// duplicated here because triage has to run as DB predicates, not client-side filters.
const MODEL_SIZE_WARNING_BYTES = 10 * 1024 * 1024;
const HDR_SIZE_WARNING_BYTES = 8 * 1024 * 1024;
const STALE_PENDING_MINUTES = 30;

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    if (req.query.kind && !["MODEL", "HDR", "IMAGE", "OTHER"].includes(req.query.kind)) {
      throw new ApiError(400, "Invalid asset kind filter");
    }
    if (req.query.status && !["PENDING", "READY", "INVALID", "MISSING"].includes(req.query.status)) {
      throw new ApiError(400, "Invalid asset status filter");
    }
    const tagList = req.query.tags ? String(req.query.tags).split(",").filter(Boolean) : [];
    if (tagList.some((tag) => !assetPurposeTag.options.includes(tag))) {
      throw new ApiError(400, "Invalid asset tag filter");
    }
    if (req.query.sizeFilter && !["EMPTY", "LT_1MB", "GTE_1MB"].includes(req.query.sizeFilter)) {
      throw new ApiError(400, "Invalid asset size filter");
    }
    if (req.query.validated && !["VALIDATED", "NEVER"].includes(req.query.validated)) {
      throw new ApiError(400, "Invalid asset validated filter");
    }
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const ONE_MB = 1024 * 1024;
    // Combined via AND (not a flat spread) because resourceScopeWhere() and the
    // q-search condition below each need their own OR clause — spreading both
    // into one object literal would have the later `OR` key silently overwrite
    // the tenant-scoping one, leaking cross-org results to a searching org actor.
    const where = {
      AND: [
        resourceScopeWhere(req.actor),
        // OTHER is a permissive catch-all kind (skips extension/content-type
        // validation) with no admin catalog surface — the kind filter dropdown
        // never offers it, and no picker has ever requested it implicitly. The
        // admin list previously filtered it out client-side after fetching
        // everything; this is that same exclusion, moved server-side. An
        // explicit ?kind=OTHER still works for any caller that really wants it.
        req.query.kind ? { kind: req.query.kind } : { kind: { not: "OTHER" } },
        ...(req.query.status ? [{ status: req.query.status }] : []),
        // Preview thumbnails are real Asset rows (see AssetPreviewJob.outputImageAsset)
        // so they're reachable for asset management, but callers picking an image
        // for a placement/thumbnail don't want auto-generated previews mixed in
        // with real uploads.
        ...(req.query.excludePreviewOutputs === "true" ? [{ previewOutputJobs: { none: {} } }] : []),
        ...(req.query.includeDerivativeOutputs === "true" ? [] : [{ derivativeJobId: null }]),
        // Purpose tags are OR-matched and purely additive: an asset can carry
        // several (e.g. a screenshot reused as both a gallery photo and a
        // hotspot image), so this narrows the pool without excluding anything
        // that doesn't have tags set at all when the caller omits this param.
        ...(tagList.length ? [{ tags: { some: { tag: { in: tagList } } } }] : []),
        // Server-side search over the asset key (safe relative path), MIME type,
        // and the friendly display name stored at metadata.name. Runs in the
        // database, not client-side over a full fetch.
        ...(q
          ? [{
              OR: [
                { key: { contains: q, mode: "insensitive" } },
                { mimeType: { contains: q, mode: "insensitive" } },
                { metadata: { path: ["name"], string_contains: q, mode: "insensitive" } },
              ],
            }]
          : []),
        ...(req.query.sizeFilter === "EMPTY" ? [{ sizeBytes: null }] : []),
        ...(req.query.sizeFilter === "LT_1MB" ? [{ sizeBytes: { not: null, lt: ONE_MB } }] : []),
        ...(req.query.sizeFilter === "GTE_1MB" ? [{ sizeBytes: { gte: ONE_MB } }] : []),
        ...(req.query.validated === "VALIDATED" ? [{ lastValidatedAt: { not: null } }] : []),
        ...(req.query.validated === "NEVER" ? [{ lastValidatedAt: null }] : []),
      ],
    };
    // Sort from an allowlist only — never interpolate arbitrary columns.
    const SORT_FIELDS = new Set(["createdAt", "updatedAt", "key", "sizeBytes", "lastValidatedAt"]);
    const sortField = SORT_FIELDS.has(String(req.query.sort)) ? String(req.query.sort) : "createdAt";
    const sortOrder = req.query.order === "asc" ? "asc" : "desc";
    // T15: always bounded — a default limit and a hard max apply even when the
    // client sends no pagination params, so no request can fetch the whole table.
    const { limit, offset } = parsePagination(req.query);
    // T16: the list serializes relational references only (cheap joins in
    // assetReferenceInclude). It no longer runs buildExtraAssetReferenceMap(),
    // which full-scanned every Product/Showroom JSON snapshot on every request;
    // the complete referencedBy (incl. JSON-embedded refs) loads on GET /:id.
    // A single-column sort ties on repeated values (e.g. many assets sharing a
    // createdAt second), which reshuffles rows across offset pages. Break ties
    // on the unique id so pagination stays stable regardless of sortField —
    // same convention as Organizations/Users (adminOrganizationRoutes.js).
    const orderBy = [{ [sortField]: sortOrder }, { id: "asc" }];
    const [assets, total] = await Promise.all([
      prisma.asset.findMany({
        where,
        orderBy,
        take: limit,
        skip: offset,
        include: assetReferenceInclude,
      }),
      prisma.asset.count({ where }),
    ]);
    res.json({ data: assets.map((asset) => serializeAsset(req, asset)), total, limit, offset });
  }),
);

router.post(
  "/validate-all",
  requirePermission(PERMISSIONS.SYSTEM_SHARED_MANAGE),
  validateBody(assetValidationRunAdvanceSchema),
  asyncHandler(async (req, res) => {
    const result = await advanceAssetValidationRun({
      runId: req.validatedBody.runId ?? null,
      createdByUserId: req.actor?.userId ?? null,
    });
    req.log?.info({
      event: "asset_validation_batch_completed",
      requestId: req.requestId,
      runId: result.runId,
      batchProcessed: result.batch.processed,
      processed: result.processed,
      total: result.total,
      failed: result.failed,
      complete: result.complete,
    }, "asset validation batch completed");
    res.json({
      runId: result.runId,
      status: result.status,
      snapshotAt: result.snapshotAt,
      total: result.total,
      processed: result.processed,
      succeeded: result.succeeded,
      failed: result.failed,
      remaining: result.remaining,
      complete: result.complete,
      retryAfterMs: result.retryAfterMs,
      batchLimit: result.batchLimit,
      batch: result.batch,
      // Backward-compatible fields for existing API consumers. They describe
      // this bounded batch, while the additive run fields describe all pages.
      limit: result.batchLimit,
      validated: result.validatedAssets.map((asset) => serializeAsset(req, asset)),
    });
  }),
);

router.post(
  "/delete-invalid",
  requirePermission(PERMISSIONS.SYSTEM_SHARED_MANAGE),
  asyncHandler(async () => {
    throw new ApiError(503, "Asset deletion is temporarily disabled", {
      code: "ASSET_DELETION_REQUIRES_APPROVED_CLEANUP",
    });
  }),
);

router.post(
  "/preview/backfill",
  requirePermission(PERMISSIONS.SYSTEM_SHARED_MANAGE),
  validateBody(assetPreviewBackfillSchema),
  asyncHandler(async (req, res) => {
    const result = await backfillPrimaryPreviewJobs({
      kind: req.validatedBody.kind ?? null,
      limit: req.validatedBody.limit ?? 50,
      onlyMissing: req.validatedBody.onlyMissing ?? true,
    });
    res.json({
      queued: result.queued,
      skipped: result.skipped,
      skippedMissingFingerprint: result.skippedMissingFingerprint,
      limit: result.limit,
    });
  }),
);

// Advisory: groups READY assets that share (kind, sizeBytes, etag) so an
// operator can spot content duplicates already in the library. EXACT-ownership
// scoped (org actors see only their org; system actors see only system-owned
// assets) — no cross-tenant grouping. Registered before "/:id" so "duplicates"
// is not captured as an asset id. See scanDuplicateAssets for the advisory
// truncation contract.
router.get(
  "/duplicates",
  asyncHandler(async (req, res) => {
    const limit = clampInteger(req.query.limit, DUPLICATE_SCAN_DEFAULT_LIMIT, DUPLICATE_SCAN_MAX_LIMIT);
    const result = await scanDuplicateAssets(prisma, {
      organizationId: req.actor?.organizationId ?? null,
      limit,
    });
    res.json(result);
  }),
);

// Same "count per status, tenant-scoped" contract as
// /admin/products/status-counts and /admin/showrooms/status-counts — the Ops
// Overview dashboard needs a true catalog-wide total, not just the count
// within whatever page of assets it happened to fetch. Registered before
// "/:id" so "status-counts" is not captured as an asset id.
router.get(
  "/status-counts",
  asyncHandler(async (req, res) => {
    res.json(await statusCounts(prisma.asset, ASSET_STATUSES, resourceScopeWhere(req.actor)));
  }),
);

// Server-side triage for the Ops Overview "Needs attention" panel: unlike the
// paginated list, this scans the actor's whole catalog (not just the first
// page) so counts and example rows stay correct once a tenant has more assets
// than a single list page. Each bucket returns a true total plus a bounded
// preview list — mirrors the "count + top N" shape assetHealth already
// rendered client-side, just computed over the full table instead of one page.
router.get(
  "/triage",
  asyncHandler(async (req, res) => {
    const scope = resourceScopeWhere(req.actor);
    const previewableKinds = [...PREVIEWABLE_ASSET_KINDS];
    const buckets = {
      missingPreviews: {
        where: {
          ...scope,
          kind: { in: previewableKinds },
          status: "READY",
          previewSourceJobs: { none: { purpose: PRIMARY_PREVIEW_PURPOSE, outputImageAssetId: { not: null } } },
        },
        orderBy: { updatedAt: "desc" },
      },
      failedPreviews: {
        where: { ...scope, previewSourceJobs: { some: { purpose: PRIMARY_PREVIEW_PURPOSE, status: "FAILED" } } },
        orderBy: { updatedAt: "desc" },
      },
      largeAssets: {
        // AND, not a flat spread — scope's own OR (org actors) and this
        // bucket's kind/size OR would otherwise collide on the same `OR`
        // key and the tenant scope would be silently discarded.
        where: {
          AND: [
            scope,
            { OR: [
                { kind: "MODEL", sizeBytes: { gt: MODEL_SIZE_WARNING_BYTES } },
                { kind: "HDR", sizeBytes: { gt: HDR_SIZE_WARNING_BYTES } },
              ] },
          ],
        },
        orderBy: { sizeBytes: "desc" },
      },
      invalidOrMissing: {
        where: { ...scope, status: { in: ["INVALID", "MISSING"] } },
        orderBy: { updatedAt: "desc" },
      },
      stalePending: {
        where: { ...scope, status: "PENDING", updatedAt: { lte: new Date(Date.now() - STALE_PENDING_MINUTES * 60_000) } },
        orderBy: { updatedAt: "asc" },
      },
    };
    const triageSelect = { id: true, key: true, kind: true, status: true, sizeBytes: true, metadata: true, updatedAt: true };
    const bucketNames = Object.keys(buckets);

    const results = await Promise.all(
      bucketNames.flatMap((name) => [
        prisma.asset.count({ where: buckets[name].where }),
        prisma.asset.findMany({
          where: buckets[name].where,
          select: triageSelect,
          orderBy: buckets[name].orderBy,
          take: TRIAGE_PREVIEW_LIMIT,
        }),
      ]),
    );

    const serializeTriageAsset = (asset) => ({ ...asset, sizeBytes: serializeBigInt(asset.sizeBytes) });
    const response = {};
    bucketNames.forEach((name, index) => {
      const [total, items] = [results[index * 2], results[index * 2 + 1]];
      response[name] = { total, items: items.map(serializeTriageAsset) };
    });
    res.json(response);
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const [asset, extraReferences] = await Promise.all([
      requireAsset(req.params.id, req.actor, "read"),
      buildExtraAssetReferenceMap(),
    ]);
    res.json(serializeAsset(req, asset, extraReferences));
  }),
);

router.post(
  "/",
  validateBody(assetCreateSchema),
  asyncHandler(async (req, res) => {
    const key = storageProvider.validateKey(req.validatedBody.key);
    const { kind, status, name, description, tags } = req.validatedBody;
    const metadata = {
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
    };
    const organizationId = req.actor?.organizationId ?? null;
    const asset = await prisma.asset.create({
      data: {
        key,
        kind,
        organizationId,
        visibility: organizationId ? "ORGANIZATION" : "SYSTEM",
        createdByUserId: req.actor?.userId ?? null,
        ...(status !== undefined ? { status } : {}),
        ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
        ...(tags?.length ? { tags: { createMany: { data: tags.map((tag) => ({ tag })), skipDuplicates: true } } } : {}),
      },
      include: assetReferenceInclude,
    });
    res.status(201).json(serializeAsset(req, asset));
  }),
);

router.patch(
  "/:id",
  validateBody(assetUpdateSchema),
  asyncHandler(async (req, res) => {
    const existing = await requireAsset(req.params.id, req.actor, "write");
    const { key, kind, name, description, status, tags } = req.validatedBody;
    const nextKey = key === undefined ? existing.key : storageProvider.validateKey(key);
    const nextKind = kind ?? existing.kind;
    const nextTags = tags ?? existing.tags.map(({ tag }) => tag);
    const keyOrKindChanged = nextKey !== existing.key || nextKind !== existing.kind;

    const referenced = isAssetReferenced(existing);
    if (nextKey !== existing.key && referenced) {
      throw new ApiError(409, "Asset key cannot change while referenced");
    }
    if (nextKind !== existing.kind && referenced) {
      throw new ApiError(409, "Asset kind cannot change while referenced");
    }
    if (status === "READY" && existing.status !== "READY" && !keyOrKindChanged) {
      throw new ApiError(409, "Status cannot be set to READY directly; use validate or complete-upload instead");
    }
    if (nextKind !== "MODEL" && nextTags.includes(PRODUCT_EXPERIENCE_ROOM_TAG)) {
      throw new ApiError(400, "Product Experience room assets must be MODEL assets", {
        code: "EXPERIENCE_ROOM_REQUIRES_MODEL",
      });
    }

    const existingMeta = existing.metadata && typeof existing.metadata === "object" ? existing.metadata : {};
    const nextMeta = keyOrKindChanged
      ? (name !== undefined || description !== undefined
          ? { name: name ?? existingMeta.name, description: description ?? existingMeta.description }
          : null)
      : {
          ...existingMeta,
          ...(name !== undefined ? { name } : {}),
          ...(description !== undefined ? { description } : {}),
        };

    const asset = await prisma.asset.update({
      where: { id: existing.id },
      data: {
        key: nextKey,
        kind: nextKind,
        ...(status !== undefined && !keyOrKindChanged ? { status } : {}),
        ...(keyOrKindChanged ? { status: "PENDING", validationErrors: null, mimeType: null, sizeBytes: null, lastValidatedAt: null } : {}),
        metadata: nextMeta,
        ...(tags !== undefined ? {
          tags: {
            deleteMany: {},
            ...(tags.length ? { createMany: { data: tags.map((tag) => ({ tag })), skipDuplicates: true } } : {}),
          },
        } : {}),
      },
      include: assetReferenceInclude,
    });
    res.json(serializeAsset(req, asset));
  }),
);

router.post(
  "/:id/validate",
  asyncHandler(async (req, res) => {
    await requireAsset(req.params.id, req.actor, "write");
    res.json(serializeAsset(req, await validateAsset(req.params.id)));
  }),
);

router.post(
  "/:id/preview/image",
  validateBody(assetPreviewImageSchema),
  asyncHandler(async (req, res) => {
    const asset = await requireAsset(req.params.id, req.actor, "write");
    const imageAsset = await requireAsset(req.validatedBody.imageAssetId, req.actor, "read");
    const imageError = assertReadyAsset(imageAsset, "IMAGE", "Preview image");
    if (imageError) throw new ApiError(409, imageError);
    await attachPrimaryPreviewImage(asset, imageAsset);
    res.json(serializeAsset(req, await requireAsset(asset.id, req.actor, "read")));
  }),
);

router.post(
  "/:id/preview/regenerate",
  validateBody(assetPreviewRegenerateSchema),
  asyncHandler(async (req, res) => {
    const asset = await requireAsset(req.params.id, req.actor, "write");
    assertPreviewableSourceAsset(asset);
    const job = await enqueuePrimaryPreviewJob(asset, "manual-regenerate", prisma, {
      renderProfile: req.validatedBody.renderProfile,
    });
    res.json({
      ok: true,
      assetId: asset.id,
      previewStatus: job.status,
      previewJobId: job.id,
    });
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await requireAsset(req.params.id, req.actor, "write");
    await assertAssetCanBeDeleted(req.params.id);
    throw new ApiError(503, "Asset deletion is temporarily disabled", {
      code: "ASSET_DELETION_REQUIRES_APPROVED_CLEANUP",
    });
  }),
);

async function requireAsset(id, actor, action = "read") {
  const asset = await prisma.asset.findUnique({
    where: { id },
    include: assetReferenceInclude,
  });
  assertResourceAccess(actor, asset, action, "Asset");
  return asset;
}

export default router;
