import prisma from "./prisma.js";
import { randomUUID } from "node:crypto";
import { ApiError } from "../middleware/errors.js";
import { validateStorageKey } from "./storageKey.js";

export const ACTIVE_DERIVATIVE_RECIPE_VERSION = 1;
export const DERIVATIVE_QUALITY_TIERS = Object.freeze(["BALANCED", "CONSTRAINED"]);
export const DEFAULT_DERIVATIVE_MAX_ATTEMPTS = 3;
export const DEFAULT_DERIVATIVE_LEASE_MS = 5 * 60 * 1000;

const SHA256_HEX = /^[a-f0-9]{64}$/;
const SAFE_ASSET_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export function resolveSourceFingerprint(asset) {
  const value = typeof asset?.contentSha256 === "string"
    ? asset.contentSha256.trim().toLowerCase()
    : "";
  if (!SHA256_HEX.test(value)) {
    throw new ApiError(409, "Asset must have an authoritative SHA-256 before derivative generation", {
      code: "ASSET_SHA256_REQUIRED",
    });
  }
  return value;
}

export function buildDerivativeOutputKey({
  sourceAssetId,
  tier,
  recipeVersion,
  sourceFingerprint,
  outputSha256,
}) {
  if (!SAFE_ASSET_ID.test(String(sourceAssetId ?? ""))) {
    throw new ApiError(400, "Invalid derivative source asset ID", { code: "INVALID_SOURCE_ASSET_ID" });
  }
  if (!DERIVATIVE_QUALITY_TIERS.includes(tier)) {
    throw new ApiError(400, "Invalid derivative quality tier", { code: "INVALID_DERIVATIVE_TIER" });
  }
  if (!Number.isInteger(recipeVersion) || recipeVersion < 1) {
    throw new ApiError(400, "Invalid derivative recipe version", { code: "INVALID_RECIPE_VERSION" });
  }
  const sourceHash = normalizeSha256(sourceFingerprint, "source fingerprint");
  const outputHash = normalizeSha256(outputSha256, "output SHA-256");
  return validateStorageKey(
    `models/derived/${sourceAssetId}/${tier.toLowerCase()}-r${recipeVersion}-${sourceHash.slice(0, 12)}-${outputHash.slice(0, 12)}-v1.glb`,
  );
}

export async function enqueueAssetDerivativeJobs({
  sourceAsset,
  requestedBy = null,
  recipeVersion = ACTIVE_DERIVATIVE_RECIPE_VERSION,
  client = prisma,
}) {
  assertDerivativeSourceAsset(sourceAsset);
  const sourceFingerprint = resolveSourceFingerprint(sourceAsset);
  const jobs = [];
  for (const tier of DERIVATIVE_QUALITY_TIERS) {
    jobs.push(await client.assetDerivativeJob.upsert({
      where: {
        sourceAssetId_tier_recipeVersion_sourceFingerprint: {
          sourceAssetId: sourceAsset.id,
          tier,
          recipeVersion,
          sourceFingerprint,
        },
      },
      create: {
        sourceAssetId: sourceAsset.id,
        tier,
        recipeVersion,
        sourceFingerprint,
        status: "PENDING",
        attemptCount: 0,
        maxAttempts: DEFAULT_DERIVATIVE_MAX_ATTEMPTS,
        nextAttemptAt: new Date(),
        requestedBy,
        requestedAt: new Date(),
      },
      update: {
        ...(requestedBy ? { requestedBy } : {}),
      },
    }));
  }
  return jobs;
}

export async function claimNextAssetDerivativeJob({
  client = prisma,
  now = () => new Date(),
  leaseMs = DEFAULT_DERIVATIVE_LEASE_MS,
} = {}) {
  const timestamp = now();
  const boundedLeaseMs = normalizeLeaseMs(leaseMs);
  const candidate = await client.assetDerivativeJob.findFirst({
    where: {
      status: "PENDING",
      nextAttemptAt: { lte: timestamp },
    },
    orderBy: [{ nextAttemptAt: "asc" }, { requestedAt: "asc" }],
  });
  if (!candidate) return null;
  if (candidate.attemptCount >= candidate.maxAttempts) {
    await client.assetDerivativeJob.updateMany({
      where: { id: candidate.id, status: "PENDING", attemptCount: candidate.attemptCount },
      data: {
        status: "FAILED",
        completedAt: timestamp,
        lastError: { code: "MAX_ATTEMPTS_EXCEEDED", message: "Derivative retry limit reached" },
      },
    });
    return null;
  }

  const claimToken = randomUUID();
  const leaseExpiresAt = new Date(timestamp.getTime() + boundedLeaseMs);
  const claimed = await client.assetDerivativeJob.updateMany({
    where: {
      id: candidate.id,
      status: "PENDING",
      attemptCount: candidate.attemptCount,
      claimToken: null,
      nextAttemptAt: { lte: timestamp },
    },
    data: {
      status: "PROCESSING",
      attemptCount: { increment: 1 },
      claimToken,
      startedAt: timestamp,
      completedAt: null,
      lastHeartbeatAt: timestamp,
      leaseExpiresAt,
      lastError: null,
    },
  });
  if (claimed.count !== 1) return null;
  return client.assetDerivativeJob.findUnique({
    where: { id: candidate.id },
    include: { sourceAsset: true, artifacts: true, selectedOutputModelAsset: true },
  });
}

export async function heartbeatAssetDerivativeJob({
  jobId,
  claimToken,
  client = prisma,
  now = () => new Date(),
  leaseMs = DEFAULT_DERIVATIVE_LEASE_MS,
}) {
  const timestamp = now();
  const leaseExpiresAt = new Date(timestamp.getTime() + normalizeLeaseMs(leaseMs));
  const result = await client.assetDerivativeJob.updateMany({
    where: {
      id: jobId,
      status: "PROCESSING",
      claimToken,
      leaseExpiresAt: { gt: timestamp },
    },
    data: { lastHeartbeatAt: timestamp, leaseExpiresAt },
  });
  return result.count === 1;
}

export async function createAssetDerivativeArtifact({
  jobId,
  claimToken,
  artifact,
  client = prisma,
  now = () => new Date(),
  leaseMs = DEFAULT_DERIVATIVE_LEASE_MS,
}) {
  const timestamp = now();
  const leaseExpiresAt = new Date(timestamp.getTime() + normalizeLeaseMs(leaseMs));
  const key = validateStorageKey(artifact?.key);
  const contentSha256 = normalizeSha256(artifact?.contentSha256, "output SHA-256");
  const sizeBytes = Number(artifact?.sizeBytes);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
    throw new ApiError(400, "Invalid derivative artifact size", { code: "INVALID_ARTIFACT_SIZE" });
  }

  return client.$transaction(async (tx) => {
    const fenced = await tx.assetDerivativeJob.updateMany({
      where: {
        id: jobId,
        status: "PROCESSING",
        claimToken,
        leaseExpiresAt: { gt: timestamp },
      },
      data: { lastHeartbeatAt: timestamp, leaseExpiresAt },
    });
    if (fenced.count !== 1) {
      throw new ApiError(409, "Derivative job claim was superseded", {
        code: "DERIVATIVE_CLAIM_SUPERSEDED",
      });
    }
    const job = await tx.assetDerivativeJob.findUnique({
      where: { id: jobId },
      include: { sourceAsset: true },
    });
    if (!job?.sourceAsset) {
      throw new ApiError(409, "Derivative source asset is unavailable", {
        code: "DERIVATIVE_SOURCE_UNAVAILABLE",
      });
    }
    const existing = await tx.asset.findUnique({ where: { key } });
    if (existing) return assertAdoptableArtifact(existing, { jobId, contentSha256, sizeBytes });

    const metadata = {
      ...(artifact.metadata && typeof artifact.metadata === "object" ? artifact.metadata : {}),
      derivative: {
        sourceAssetId: job.sourceAssetId,
        tier: job.tier,
        recipeVersion: job.recipeVersion,
        sourceFingerprint: job.sourceFingerprint,
        outputSha256: contentSha256,
      },
    };
    try {
      return await tx.asset.create({
        data: {
          key,
          kind: "MODEL",
          status: "PENDING",
          mimeType: "model/gltf-binary",
          sizeBytes: BigInt(sizeBytes),
          contentSha256,
          metadata,
          validationErrors: null,
          visibility: job.sourceAsset.visibility,
          organizationId: job.sourceAsset.organizationId,
          createdByUserId: job.sourceAsset.createdByUserId,
          derivativeJobId: jobId,
        },
      });
    } catch (error) {
      if (error?.code !== "P2002") throw error;
      const raced = await tx.asset.findUnique({ where: { key } });
      return assertAdoptableArtifact(raced, { jobId, contentSha256, sizeBytes });
    }
  });
}

export async function recordAssetDerivativeArtifactInspection({
  jobId,
  claimToken,
  artifactId,
  inspection,
  client = prisma,
  now = () => new Date(),
  leaseMs = DEFAULT_DERIVATIVE_LEASE_MS,
}) {
  if (!inspection || !Array.isArray(inspection.errors) || inspection.errors.length > 0) {
    const error = new Error("Derivative artifact validation failed");
    error.code = "DERIVATIVE_ARTIFACT_INVALID";
    throw error;
  }
  const contentSha256 = normalizeSha256(inspection.contentSha256, "output SHA-256");
  const timestamp = now();
  const leaseExpiresAt = new Date(timestamp.getTime() + normalizeLeaseMs(leaseMs));
  return client.$transaction(async (tx) => {
    const fenced = await tx.assetDerivativeJob.updateMany({
      where: {
        id: jobId,
        status: "PROCESSING",
        claimToken,
        leaseExpiresAt: { gt: timestamp },
      },
      data: { lastHeartbeatAt: timestamp, leaseExpiresAt },
    });
    if (fenced.count !== 1) return false;
    const updated = await tx.asset.updateMany({
      where: { id: artifactId, derivativeJobId: jobId, status: "PENDING", contentSha256 },
      data: {
        mimeType: inspection.mimeType,
        sizeBytes: BigInt(inspection.sizeBytes),
        checksum: inspection.checksum,
        contentSha256,
        metadata: inspection.metadata,
        validationErrors: null,
        lastValidatedAt: timestamp,
      },
    });
    if (updated.count !== 1) {
      throw new ApiError(409, "Derivative artifact inspection was superseded", {
        code: "DERIVATIVE_ARTIFACT_INSPECTION_CONFLICT",
      });
    }
    return true;
  });
}

export async function markAssetDerivativeJobReady({
  jobId,
  claimToken,
  outputAssetId,
  client = prisma,
  now = () => new Date(),
}) {
  const timestamp = now();
  return client.$transaction(async (tx) => {
    const completed = await tx.assetDerivativeJob.updateMany({
      where: {
        id: jobId,
        status: "PROCESSING",
        claimToken,
        leaseExpiresAt: { gt: timestamp },
      },
      data: {
        status: "READY",
        selectedOutputModelAssetId: outputAssetId,
        claimToken: null,
        leaseExpiresAt: null,
        lastHeartbeatAt: timestamp,
        lastError: null,
        completedAt: timestamp,
      },
    });
    if (completed.count !== 1) return false;
    const activated = await tx.asset.updateMany({
      where: { id: outputAssetId, derivativeJobId: jobId, status: "PENDING" },
      data: { status: "READY", lastValidatedAt: timestamp },
    });
    if (activated.count !== 1) {
      throw new ApiError(409, "Derivative artifact is not eligible for activation", {
        code: "DERIVATIVE_ARTIFACT_ACTIVATION_CONFLICT",
      });
    }
    return true;
  });
}

export async function markAssetDerivativeJobFailed({
  jobId,
  claimToken,
  error,
  retryable = true,
  client = prisma,
  now = () => new Date(),
  random = Math.random,
}) {
  const timestamp = now();
  const job = await client.assetDerivativeJob.findUnique({ where: { id: jobId } });
  if (
    !job ||
    job.status !== "PROCESSING" ||
    job.claimToken !== claimToken ||
    !(job.leaseExpiresAt instanceof Date) ||
    job.leaseExpiresAt <= timestamp
  ) return { updated: false, status: null };
  const willRetry = retryable && job.attemptCount < job.maxAttempts;
  const result = await client.assetDerivativeJob.updateMany({
    where: {
      id: jobId,
      status: "PROCESSING",
      claimToken,
      leaseExpiresAt: { gt: timestamp },
    },
    data: {
      status: willRetry ? "PENDING" : "FAILED",
      claimToken: null,
      leaseExpiresAt: null,
      lastHeartbeatAt: timestamp,
      nextAttemptAt: willRetry
        ? new Date(timestamp.getTime() + derivativeBackoffMs(job.attemptCount, random))
        : timestamp,
      lastError: sanitizeDerivativeError(error),
      completedAt: willRetry ? null : timestamp,
    },
  });
  return {
    updated: result.count === 1,
    status: result.count === 1 ? (willRetry ? "PENDING" : "FAILED") : null,
  };
}

export async function reclaimExpiredAssetDerivativeJobs({
  client = prisma,
  now = () => new Date(),
  limit = 25,
  random = Math.random,
} = {}) {
  const timestamp = now();
  const take = Math.max(1, Math.min(Number(limit) || 25, 100));
  const candidates = await client.assetDerivativeJob.findMany({
    where: {
      status: "PROCESSING",
      claimToken: { not: null },
      leaseExpiresAt: { lte: timestamp },
    },
    orderBy: { leaseExpiresAt: "asc" },
    take,
  });
  let reclaimed = 0;
  let failed = 0;
  for (const job of candidates) {
    const terminal = job.attemptCount >= job.maxAttempts;
    const result = await client.assetDerivativeJob.updateMany({
      where: {
        id: job.id,
        status: "PROCESSING",
        claimToken: job.claimToken,
        leaseExpiresAt: { lte: timestamp },
      },
      data: {
        status: terminal ? "FAILED" : "PENDING",
        claimToken: null,
        leaseExpiresAt: null,
        nextAttemptAt: terminal
          ? timestamp
          : new Date(timestamp.getTime() + derivativeBackoffMs(job.attemptCount, random)),
        lastError: {
          code: "DERIVATIVE_LEASE_EXPIRED",
          message: "Derivative worker lease expired before completion",
        },
        completedAt: terminal ? timestamp : null,
      },
    });
    if (result.count !== 1) continue;
    if (terminal) failed += 1;
    else reclaimed += 1;
  }
  return { inspected: candidates.length, reclaimed, failed };
}

export function sanitizeDerivativeError(error) {
  const code = typeof error?.code === "string" && error.code.trim()
    ? error.code.trim().slice(0, 100)
    : "DERIVATIVE_GENERATION_FAILED";
  const rawMessage = typeof error?.message === "string" && error.message.trim()
    ? error.message.trim()
    : "Derivative generation failed";
  const message = rawMessage
    .replace(/https?:\/\/\S+/gi, "[redacted-url]")
    .replace(/(token|signature|credential|secret)=[^\s&]+/gi, "$1=[redacted]")
    .slice(0, 300);
  return { code, message };
}

export function assertDerivativeSourceAsset(asset) {
  if (!asset) throw new ApiError(404, "Asset not found");
  if (asset.kind !== "MODEL") {
    throw new ApiError(400, "Derivative generation requires a MODEL asset", {
      code: "DERIVATIVE_MODEL_REQUIRED",
    });
  }
  if (asset.status !== "READY") {
    throw new ApiError(409, "Derivative generation requires a READY asset", {
      code: "DERIVATIVE_SOURCE_NOT_READY",
    });
  }
}

function normalizeSha256(value, label) {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!SHA256_HEX.test(normalized)) {
    throw new ApiError(400, `Invalid ${label}`, { code: "INVALID_SHA256" });
  }
  return normalized;
}

function normalizeLeaseMs(value) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 10_000 || parsed > 60 * 60 * 1000) {
    throw new ApiError(500, "Invalid derivative lease configuration");
  }
  return parsed;
}

function assertAdoptableArtifact(asset, { jobId, contentSha256, sizeBytes }) {
  if (
    asset?.derivativeJobId !== jobId ||
    asset?.contentSha256 !== contentSha256 ||
    Number(asset?.sizeBytes) !== sizeBytes ||
    !["PENDING", "READY"].includes(asset?.status)
  ) {
    throw new ApiError(409, "Derivative artifact key collision", {
      code: "DERIVATIVE_ARTIFACT_COLLISION",
    });
  }
  return asset;
}

function derivativeBackoffMs(attemptCount, random) {
  const base = Math.min(15 * 60 * 1000, 30_000 * 2 ** Math.max(0, attemptCount - 1));
  const jitter = 0.8 + Math.max(0, Math.min(1, Number(random()) || 0)) * 0.4;
  return Math.round(base * jitter);
}
