import express from "express";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { requireSystemManageForMutations } from "../middleware/authz.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import { serializeAsset } from "../lib/assetService.js";
import { normalizeEnvironmentHdrKey, resolveEnvironmentHdrSource } from "../lib/environmentAssets.js";
import { storageProvider } from "../lib/storageProvider.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);
router.use(requireSystemManageForMutations);

const environmentInclude = { hdrAsset: true };
const ENVIRONMENT_STATUSES = new Set(["DRAFT", "PUBLIC", "ARCHIVED"]);
const ENVIRONMENT_SORT_FIELDS = new Set(["name", "status", "createdAt", "updatedAt", "environmentIntensity"]);
// Default order preserved exactly for the unpaginated (backward-compat) path
// below — ShowroomEditorPage.jsx's environment-preset picker calls this
// endpoint with no limit/offset and expects the default surfaced first.
const DEFAULT_ORDER_BY = [{ isDefault: "desc" }, { name: "asc" }];

router.get(
  "/",
  asyncHandler(async (req, res) => {
    await ensureDefaultEnvironment();
    // When the caller explicitly provides pagination params, return a page
    // object { data, total, limit, offset } with server-side q/sort/order so
    // the admin list screen can display a correct total and navigate pages.
    // Without explicit params the response stays a plain array in the
    // existing default-first order, for the showroom/product editors'
    // environment-preset pickers (outside the current contract; see docs/ROADMAP.md).
    const paginate = req.query.limit !== undefined || req.query.offset !== undefined;
    if (!paginate) {
      const environments = await prisma.environment.findMany({
        include: environmentInclude,
        orderBy: DEFAULT_ORDER_BY,
      });
      res.json(environments.map((environment) => serializeEnvironment(req, environment)));
      return;
    }

    if (req.query.isDefault && !["true", "false"].includes(req.query.isDefault)) {
      throw new ApiError(400, "Invalid isDefault filter");
    }
    const { limit, offset } = parsePagination(req.query);
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const where = {
      ...(req.query.status ? { status: req.query.status } : {}),
      ...(req.query.isDefault ? { isDefault: req.query.isDefault === "true" } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { id: { contains: q, mode: "insensitive" } },
              { hdrUrl: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    // Sort from an allowlist only — never interpolate arbitrary columns.
    const sortField = ENVIRONMENT_SORT_FIELDS.has(String(req.query.sort)) ? String(req.query.sort) : "name";
    const sortOrder = req.query.order === "asc" ? "asc" : "desc";
    // A single-column sort ties on repeated values, which reshuffles rows
    // across offset pages. Break ties on the unique id so pagination stays
    // stable regardless of sortField — same convention as the other admin lists.
    const orderBy = [{ [sortField]: sortOrder }, { id: "asc" }];
    const [environments, total] = await Promise.all([
      prisma.environment.findMany({ where, include: environmentInclude, orderBy, take: limit, skip: offset }),
      prisma.environment.count({ where }),
    ]);
    res.json({ data: environments.map((environment) => serializeEnvironment(req, environment)), total, limit, offset });
  }),
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const input = normalizeEnvironment(req.body);
    enforceDefaultEnvironmentStatus(input);
    const hdrAsset = await findHdrAssetForKey(input.hdrUrl);
    const environment = await prisma.$transaction(async (tx) => {
      if (input.isDefault) await clearDefaultEnvironment(tx);
      const created = await tx.environment.create({
        data: {
          ...input,
          hdrAssetId: hdrAsset?.id ?? null,
        },
      });
      await ensureDefaultEnvironment(tx);
      return tx.environment.findUniqueOrThrow({
        where: { id: created.id },
        include: environmentInclude,
      });
    });
    res.status(201).json(serializeEnvironment(req, environment));
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(serializeEnvironment(req, await requireEnvironment(req.params.id)));
  }),
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const existing = await requireEnvironment(req.params.id);
    const patch = normalizeEnvironmentPatch(req.body);
    enforceDefaultEnvironmentStatus(patch, existing);
    // Only validate the HDR asset when the hdrUrl is actually changing; if
    // the admin is only updating name/lighting and the linked asset happens to
    // be non-READY, we must not block them from saving other fields.
    const hdrUrlChanged = patch.hdrUrl !== undefined &&
      normalizeHdrKey(patch.hdrUrl) !== normalizeHdrKey(existing.hdrUrl);
    const hdrAsset = hdrUrlChanged ? await findHdrAssetForKey(patch.hdrUrl) : undefined;
    const environment = await prisma.$transaction(async (tx) => {
      if (patch.isDefault) await clearDefaultEnvironment(tx, req.params.id);
      await tx.environment.update({
        where: { id: req.params.id },
        data: {
          ...patch,
          // Only update hdrAssetId when the HDR key actually changed; keep the
          // existing link if the URL is unchanged so a non-READY asset doesn't
          // clear the reference unexpectedly.
          ...(hdrUrlChanged ? { hdrAssetId: hdrAsset?.id ?? null } : {}),
        },
      });
      await ensureDefaultEnvironment(tx);
      return tx.environment.findUniqueOrThrow({
        where: { id: req.params.id },
        include: environmentInclude,
      });
    });
    res.json(serializeEnvironment(req, environment));
  }),
);

router.patch(
  "/:id/hdr-asset",
  asyncHandler(async (req, res) => {
    const existing = await requireEnvironment(req.params.id);
    const assetId = req.body?.assetId;
    if (!assetId) throw new ApiError(400, "assetId is required");
    const asset = await prisma.asset.findUnique({ where: { id: assetId } });
    assertReadyHdrAsset(asset);
    const environment = await prisma.environment.update({
      where: { id: existing.id },
      data: {
        hdrUrl: asset.key,
        hdrAssetId: asset.id,
      },
      include: environmentInclude,
    });
    res.json({
      ...serializeEnvironment(req, environment),
      previousAsset: existing.hdrAsset
        ? { id: existing.hdrAsset.id, key: existing.hdrAsset.key }
        : null,
    });
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const environment = await requireEnvironment(req.params.id);
    if (environment.isDefault) {
      throw new ApiError(400, "Default environment cannot be deleted. Set another environment as default first.");
    }
    await prisma.environment.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

async function requireEnvironment(id) {
  const environment = await prisma.environment.findUnique({
    where: { id },
    include: environmentInclude,
  });
  if (!environment) throw new ApiError(404, "Environment not found");
  return environment;
}

async function clearDefaultEnvironment(client, exceptId = null) {
  await client.environment.updateMany({
    where: {
      isDefault: true,
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    data: { isDefault: false },
  });
}

async function ensureDefaultEnvironment(client = prisma) {
  const current = await client.environment.findFirst({
    where: { isDefault: true },
    select: { id: true, status: true },
  });
  if (current) {
    if (current.status !== "PUBLIC") {
      await client.environment.update({
        where: { id: current.id },
        data: { status: "PUBLIC" },
      });
    }
    return current.id;
  }

  const candidate =
    (await client.environment.findFirst({
      where: { status: "PUBLIC" },
      orderBy: { name: "asc" },
      select: { id: true },
    })) ??
    (await client.environment.findFirst({
      orderBy: { name: "asc" },
      select: { id: true },
    }));

  if (!candidate) return null;
  await client.environment.updateMany({ data: { isDefault: false } });
  await client.environment.update({
    where: { id: candidate.id },
    data: { isDefault: true, status: "PUBLIC" },
  });
  return candidate.id;
}

function serializeEnvironment(req, environment) {
  const { hdrUrl, hdrReady } = resolveEnvironmentHdrSource(environment);
  const warnings = [];
  if (!environment.hdrAssetId) warnings.push("HDR_ASSET_NOT_LINKED");
  else if (!environment.hdrAsset) warnings.push("HDR_ASSET_MISSING");
  else if (environment.hdrAsset.kind !== "HDR") warnings.push("HDR_ASSET_WRONG_KIND");
  else if (environment.hdrAsset.status !== "READY") warnings.push(`HDR_ASSET_${environment.hdrAsset.status}`);
  else if (environment.hdrAsset.publicAvailability === "UNAVAILABLE") warnings.push("HDR_ASSET_PUBLIC_UNAVAILABLE");
  else if (environment.hdrAsset.publicAvailability !== "AVAILABLE") warnings.push("HDR_ASSET_PUBLIC_UNKNOWN");
  if (environment.hdrAsset?.key && normalizeEnvironmentHdrKey(environment.hdrUrl) !== normalizeEnvironmentHdrKey(environment.hdrAsset.key)) {
    warnings.push("HDR_URL_ASSET_MISMATCH");
  }

  return {
    id: environment.id,
    name: environment.name,
    hdrUrl,
    status: environment.status,
    hdrPublicUrl: hdrReady ? storageProvider.resolvePublicUrl(hdrUrl, req) : null,
    hdrReady,
    warnings,
    hdrAssetId: environment.hdrAssetId,
    hdrAsset: environment.hdrAsset
      ? serializeAsset(req, {
          ...environment.hdrAsset,
          modelProducts: [],
          productThumbnails: [],
          hdrEnvironments: [],
          showroomPlacements: [],
          showroomTemplates: [],
          showroomTemplateThumbnails: [],
        })
      : null,
    ambientIntensity: environment.ambientIntensity,
    directionalIntensity: environment.directionalIntensity,
    directionalPosition: environment.directionalPosition,
    environmentIntensity: environment.environmentIntensity,
    backgroundMode: environment.backgroundMode,
    backgroundColor: environment.backgroundColor,
    backgroundBlurriness: environment.backgroundBlurriness,
    isDefault: environment.isDefault,
    createdAt: environment.createdAt,
    updatedAt: environment.updatedAt,
  };
}

function normalizeEnvironment(input) {
  if (!input || typeof input !== "object") {
    throw new ApiError(400, "Environment payload is required");
  }
  return {
    id: requireText(input.id, "id"),
    ...normalizeEnvironmentPatch(input, { requireName: true, requireHdrUrl: true }),
  };
}

function normalizeEnvironmentPatch(input, { requireName = false, requireHdrUrl = false } = {}) {
  if (!input || typeof input !== "object") {
    throw new ApiError(400, "Environment payload is required");
  }
  const patch = {};
  if (input.name !== undefined || requireName) patch.name = requireText(input.name, "name");
  if (input.status !== undefined) patch.status = normalizeEnvironmentStatus(input.status);
  if (input.hdrUrl !== undefined || input.hdrAssetKey !== undefined || requireHdrUrl) {
    patch.hdrUrl = normalizeHdrKey(requireText(input.hdrUrl ?? input.hdrAssetKey, "hdrUrl"));
  }
  if (input.ambientIntensity !== undefined) patch.ambientIntensity = finiteNumber(input.ambientIntensity, "ambientIntensity");
  if (input.directionalIntensity !== undefined) patch.directionalIntensity = finiteNumber(input.directionalIntensity, "directionalIntensity");
  if (input.directionalPosition !== undefined) patch.directionalPosition = normalizeVector3(input.directionalPosition);
  if (input.environmentIntensity !== undefined) patch.environmentIntensity = finiteNumber(input.environmentIntensity, "environmentIntensity");
  if (input.backgroundMode !== undefined) patch.backgroundMode = requireText(input.backgroundMode, "backgroundMode");
  if (input.backgroundColor !== undefined) patch.backgroundColor = requireText(input.backgroundColor, "backgroundColor");
  if (input.backgroundBlurriness !== undefined) patch.backgroundBlurriness = finiteNumber(input.backgroundBlurriness, "backgroundBlurriness");
  if (input.isDefault !== undefined) patch.isDefault = Boolean(input.isDefault);
  return patch;
}

function normalizeEnvironmentStatus(value) {
  const status = requireText(value, "status").toUpperCase();
  if (!ENVIRONMENT_STATUSES.has(status)) {
    throw new ApiError(400, `status must be one of: ${[...ENVIRONMENT_STATUSES].join(", ")}`);
  }
  return status;
}

function enforceDefaultEnvironmentStatus(patch, existing = null) {
  if (patch.isDefault === true) {
    patch.status = "PUBLIC";
    return;
  }

  if (existing?.isDefault === true && patch.isDefault === false) {
    throw new ApiError(400, "Default environment cannot be unset directly. Set another environment as default instead.");
  }

  const remainsDefault = existing?.isDefault === true && patch.isDefault !== false;
  if (remainsDefault && patch.status && patch.status !== "PUBLIC") {
    throw new ApiError(400, "Default environment must be PUBLIC");
  }
}

async function findHdrAssetForKey(key) {
  const normalizedKey = normalizeHdrKey(key);
  const asset = await prisma.asset.findUnique({ where: { key: normalizedKey } });
  if (!asset) return null;
  assertReadyHdrAsset(asset);
  return asset;
}

function normalizeHdrKey(key) {
  return storageProvider.validateKey(normalizeEnvironmentHdrKey(key));
}

function assertReadyHdrAsset(asset) {
  if (!asset) throw new ApiError(400, "HDR asset must reference an asset record");
  if (asset.kind !== "HDR") throw new ApiError(400, "Asset must be HDR");
  if (asset.status !== "READY") throw new ApiError(400, `HDR asset must be READY (currently ${asset.status})`);
}

function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ApiError(400, `${field} is required`);
  }
  return value.trim();
}

function finiteNumber(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new ApiError(400, `${field} must be a finite number`);
  return number;
}

function normalizeVector3(value) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new ApiError(400, "directionalPosition must be a 3-item array");
  }
  return value.map((item) => {
    const number = Number(item);
    if (!Number.isFinite(number)) throw new ApiError(400, "directionalPosition must contain finite numbers");
    return number;
  });
}

export default router;
