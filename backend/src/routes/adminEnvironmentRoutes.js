import express from "express";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";
import prisma from "../lib/prisma.js";
import { serializeAsset } from "../lib/assetService.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

const environments = new Map([
  ["studio", normalizeEnvironment({
    id: "studio",
    name: "Studio",
    hdrUrl: "hdr/studio.hdr",
    ambientIntensity: 0.6,
    directionalIntensity: 1.1,
    directionalPosition: [4, 6, 3],
    isDefault: true,
  })],
]);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json(Array.from(environments.values()));
  }),
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const environment = normalizeEnvironment(req.body);
    if (environments.has(environment.id)) {
      throw new ApiError(409, "Environment already exists");
    }
    if (environment.isDefault) clearDefaultEnvironment();
    environments.set(environment.id, environment);
    res.status(201).json(environment);
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(requireEnvironment(req.params.id));
  }),
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const existing = requireEnvironment(req.params.id);
    const next = normalizeEnvironment({ ...existing, ...req.body, id: existing.id });
    if (next.isDefault) clearDefaultEnvironment(existing.id);
    environments.set(existing.id, next);
    res.json(next);
  }),
);

router.patch(
  "/:id/hdr-asset",
  asyncHandler(async (req, res) => {
    const existing = requireEnvironment(req.params.id);
    const assetId = req.body?.assetId;
    if (!assetId) throw new ApiError(400, "assetId is required");
    const asset = await prisma.asset.findUnique({ where: { id: assetId } });
    if (!asset) throw new ApiError(404, "Asset not found");
    if (asset.kind !== "HDR") throw new ApiError(400, "Asset must be HDR");
    const next = { ...existing, hdrUrl: asset.key, hdrAsset: serializeAsset(req, { ...asset, modelProducts: [], productThumbnails: [] }) };
    environments.set(existing.id, next);
    res.json(next);
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    requireEnvironment(req.params.id);
    environments.delete(req.params.id);
    res.status(204).end();
  }),
);

function requireEnvironment(id) {
  const environment = environments.get(id);
  if (!environment) throw new ApiError(404, "Environment not found");
  return environment;
}

function clearDefaultEnvironment(exceptId = null) {
  for (const [id, environment] of environments.entries()) {
    if (id !== exceptId && environment.isDefault) {
      environments.set(id, { ...environment, isDefault: false });
    }
  }
}

function normalizeEnvironment(input) {
  if (!input || typeof input !== "object") {
    throw new ApiError(400, "Environment payload is required");
  }
  const id = requireText(input.id, "id");
  const name = requireText(input.name, "name");
  const hdrUrl = requireText(input.hdrUrl ?? input.hdrAssetKey, "hdrUrl");
  return {
    id,
    name,
    hdrUrl,
    ambientIntensity: finiteNumber(input.ambientIntensity, 0.6),
    directionalIntensity: finiteNumber(input.directionalIntensity, 1.1),
    directionalPosition: normalizeVector3(input.directionalPosition),
    environmentIntensity: finiteNumber(input.environmentIntensity, 1),
    backgroundMode: input.backgroundMode ?? "color",
    backgroundColor: input.backgroundColor ?? "#f2f0eb",
    backgroundBlurriness: finiteNumber(input.backgroundBlurriness, 0.35),
    isDefault: Boolean(input.isDefault),
  };
}

function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ApiError(400, `${field} is required`);
  }
  return value.trim();
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeVector3(value) {
  if (!Array.isArray(value) || value.length !== 3) {
    return [4, 6, 3];
  }
  return value.map((item, index) => finiteNumber(item, [4, 6, 3][index]));
}

export default router;
