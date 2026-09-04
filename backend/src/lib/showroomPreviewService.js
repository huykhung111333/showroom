import { createHash, randomUUID } from "node:crypto";
import prisma from "./prisma.js";
import { ApiError } from "../middleware/errors.js";

export const SHOWROOM_PREVIEW_PURPOSE = "CARD";
// Bump whenever card composition changes so a formerly valid but visually
// obsolete generated output is never reused for a newly requested capture.
export const SHOWROOM_PREVIEW_RENDERER_VERSION = "showroom-preview-v2";
export const SHOWROOM_PREVIEW_QUEUE_INTERACTIVE = "showroom-preview-interactive";
export const SHOWROOM_PREVIEW_QUEUE_BACKFILL = "showroom-preview-backfill";

const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const SAFE_ERROR_CODES = new Map([
  ["SHOWROOM_PREVIEW_TIMEOUT", "Showroom image rendering timed out"],
  ["SHOWROOM_PREVIEW_RENDER_FAILED", "Showroom image renderer could not render this scene"],
  ["SHOWROOM_PREVIEW_SOURCE_CHANGED", "Showroom changed before image rendering completed"],
  ["SHOWROOM_PREVIEW_INVALID_DEPENDENCY", "Showroom has an invalid image-rendering dependency"],
  ["SHOWROOM_PREVIEW_OUTPUT_CONFLICT", "Showroom image output already exists with different content"],
]);

export function isShowroomPreviewEnabled() {
  return process.env.SHOWROOM_PREVIEW_ENABLED === "true";
}

export function getShowroomPreviewSourceFingerprint(snapshot, dependencies = []) {
  const normalizedDependencies = normalizeDependencies(dependencies);
  const canonical = stableJson({
    snapshot: snapshot && typeof snapshot === "object" ? snapshot : {},
    dependencies: normalizedDependencies,
    rendererVersion: SHOWROOM_PREVIEW_RENDERER_VERSION,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export function getShowroomPreviewImageKey({ showroomId, sourceFingerprint, rendererVersion = SHOWROOM_PREVIEW_RENDERER_VERSION }) {
  if (!SAFE_ID_PATTERN.test(String(showroomId ?? ""))) throw new ApiError(400, "Showroom preview requires a safe showroom id");
  const fingerprint = normalizeFingerprint(sourceFingerprint, "Showroom preview");
  const version = String(rendererVersion ?? "").trim();
  if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(version)) throw new ApiError(400, "Showroom preview renderer version is invalid");
  return `public/previews/showrooms/v1/${showroomId}/${fingerprint}/${version}.webp`;
}

export async function enqueueShowroomPreviewJob({
  showroom,
  snapshot,
  dependencies,
  requestedBy = null,
  queueMode = "INTERACTIVE",
  client = prisma,
  enqueue = null,
}) {
  if (!showroom?.id) throw new ApiError(404, "Showroom not found");
  const sourceFingerprint = getShowroomPreviewSourceFingerprint(snapshot, dependencies);
  const dependencySnapshot = normalizeDependencies(dependencies);
  const existing = await client.showroomPreviewJob.findUnique({
    where: { showroomId_purpose: { showroomId: showroom.id, purpose: SHOWROOM_PREVIEW_PURPOSE } },
  });
  if (existing?.status === "READY" && existing.sourceFingerprint === sourceFingerprint) return existing;

  const now = new Date();
  const job = await client.showroomPreviewJob.upsert({
    where: { showroomId_purpose: { showroomId: showroom.id, purpose: SHOWROOM_PREVIEW_PURPOSE } },
    create: {
      showroomId: showroom.id,
      purpose: SHOWROOM_PREVIEW_PURPOSE,
      status: "PENDING",
      generation: 1,
      sourceFingerprint,
      rendererVersion: SHOWROOM_PREVIEW_RENDERER_VERSION,
      configSnapshot: snapshot && typeof snapshot === "object" ? snapshot : {},
      dependencySnapshot,
      requestedBy,
      requestedAt: now,
      nextRetryAt: now,
    },
    update: {
      status: "PENDING",
      generation: { increment: 1 },
      sourceFingerprint,
      rendererVersion: SHOWROOM_PREVIEW_RENDERER_VERSION,
      configSnapshot: snapshot && typeof snapshot === "object" ? snapshot : {},
      dependencySnapshot,
      activeAttemptToken: null,
      lastError: null,
      requestedBy,
      requestedAt: now,
      nextRetryAt: now,
      startedAt: null,
      completedAt: null,
    },
  });
  if (enqueue) await enqueue({ jobId: job.id, showroomId: showroom.id, generation: job.generation, sourceFingerprint, queueMode });
  return job;
}

export async function claimShowroomPreviewAttempt({ jobId, generation, sourceFingerprint, client = prisma }) {
  const activeAttemptToken = randomUUID();
  const now = new Date();
  const claimed = await client.showroomPreviewJob.updateMany({
    where: {
      id: jobId,
      status: "PENDING",
      generation,
      sourceFingerprint: normalizeFingerprint(sourceFingerprint, "Showroom preview"),
      rendererVersion: SHOWROOM_PREVIEW_RENDERER_VERSION,
    },
    data: {
      status: "PROCESSING",
      activeAttemptToken,
      attemptCount: { increment: 1 },
      startedAt: now,
      lastHeartbeatAt: now,
      nextRetryAt: null,
      completedAt: null,
    },
  });
  if (claimed.count !== 1) return null;
  return client.showroomPreviewJob.findUnique({ where: { id: jobId }, include: { showroom: true, outputImageAsset: true } });
}

export async function markShowroomPreviewReady(fence, outputImageAssetId, client = prisma) {
  const updated = await client.showroomPreviewJob.updateMany({
    where: fenceWhere(fence),
    data: { status: "READY", outputImageAssetId, activeAttemptToken: null, lastError: null, nextRetryAt: null, completedAt: new Date() },
  });
  return updated.count === 1;
}

export async function markShowroomPreviewRetry(fence, error, nextRetryAt, client = prisma) {
  const updated = await client.showroomPreviewJob.updateMany({
    where: fenceWhere(fence),
    data: { status: "PENDING", activeAttemptToken: null, lastError: sanitizeShowroomPreviewError(error), nextRetryAt, completedAt: null },
  });
  return updated.count === 1;
}

export async function markShowroomPreviewFailed(fence, error, client = prisma) {
  const updated = await client.showroomPreviewJob.updateMany({
    where: fenceWhere(fence),
    data: { status: "FAILED", activeAttemptToken: null, lastError: sanitizeShowroomPreviewError(error), nextRetryAt: null, completedAt: new Date() },
  });
  return updated.count === 1;
}

export async function heartbeatShowroomPreviewAttempt(fence, client = prisma) {
  return client.showroomPreviewJob.updateMany({ where: fenceWhere(fence), data: { lastHeartbeatAt: new Date() } });
}

export function sanitizeShowroomPreviewError(error) {
  const code = typeof error?.code === "string" ? error.code.trim().toUpperCase() : "";
  return SAFE_ERROR_CODES.has(code)
    ? { code, message: SAFE_ERROR_CODES.get(code) }
    : { code: "SHOWROOM_PREVIEW_GENERATION_FAILED", message: "Showroom image generation failed" };
}

function fenceWhere({ jobId, generation, sourceFingerprint, activeAttemptToken }) {
  return {
    id: jobId,
    status: "PROCESSING",
    generation,
    sourceFingerprint: normalizeFingerprint(sourceFingerprint, "Showroom preview"),
    rendererVersion: SHOWROOM_PREVIEW_RENDERER_VERSION,
    activeAttemptToken,
  };
}

function normalizeFingerprint(value, label) {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!SHA256_PATTERN.test(normalized)) throw new ApiError(409, `${label} requires SHA-256 fingerprints`);
  return normalized;
}

function normalizeDependencies(dependencies) {
  return [...(Array.isArray(dependencies) ? dependencies : [])]
    .map((dependency) => ({
      id: String(dependency?.id ?? ""),
      key: String(dependency?.key ?? ""),
      kind: String(dependency?.kind ?? ""),
      sizeBytes: Number.isSafeInteger(Number(dependency?.sizeBytes)) ? Number(dependency.sizeBytes) : null,
      contentSha256: normalizeFingerprint(dependency?.contentSha256, "Showroom preview dependency"),
    }))
    .sort((left, right) => left.id.localeCompare(right.id) || left.key.localeCompare(right.key));
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
