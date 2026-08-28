#!/usr/bin/env node
import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import prisma from "../src/lib/prisma.js";
import { recordAuditEvent } from "../src/lib/audit.js";
import { resolveAssetForKey } from "../src/lib/assetService.js";
import { storageProvider } from "../src/lib/storageProvider.js";
import {
  claimShowroomPreviewAttempt,
  getShowroomPreviewImageKey,
  heartbeatShowroomPreviewAttempt,
  isShowroomPreviewEnabled,
  markShowroomPreviewFailed,
  markShowroomPreviewReady,
  markShowroomPreviewRetry,
  sanitizeShowroomPreviewError,
  SHOWROOM_PREVIEW_QUEUE_BACKFILL,
  SHOWROOM_PREVIEW_QUEUE_INTERACTIVE,
} from "../src/lib/showroomPreviewService.js";
import { getPreviewBoss, stopPreviewBoss } from "../src/lib/previewQueue.js";
import { materializePreviewWorkspace, removePreviewWorkspace } from "../src/lib/previewWorkspace.js";
import { renderShowroomPreviewPng, selectShowroomPreviewPlacements } from "../src/lib/previewRenderer.js";
import { startRestrictedFileServer } from "../vendor/screenshot-glb-v4.1.0/restrictedFileServer.js";
import { recordPreviewWorkerHeartbeat } from "../src/lib/previewWorkerHeartbeat.js";

const TIMEOUT_MS = Math.max(20_000, Number(process.env.SHOWROOM_PREVIEW_RENDER_TIMEOUT_MS ?? 120_000));
let stopping = false;
const WORKER_INSTANCE_ID = randomUUID();

for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { stopping = true; });

async function processJob(queueJob) {
  const startedAt = Date.now();
  const claimed = await claimShowroomPreviewAttempt(queueJob.data ?? {});
  if (!claimed) return { skipped: true };
  const fence = {
    jobId: claimed.id,
    generation: claimed.generation,
    sourceFingerprint: claimed.sourceFingerprint,
    activeAttemptToken: claimed.activeAttemptToken,
  };
  const requestId = `showroom-preview-${claimed.id}-${claimed.generation}-${queueJob.id}`;
  const heartbeatTimer = setInterval(() => {
    refreshHeartbeat(fence, queueJob.name, queueJob.id).catch(() => {});
  }, 20_000);
  const workspaces = [];
  const servers = [];
  try {
    const renderDependencyIds = getRenderDependencyIds(claimed.configSnapshot, claimed.dependencySnapshot);
    const urls = await materializeDependencies(
      (claimed.dependencySnapshot ?? []).filter((dependency) => renderDependencyIds.has(dependency?.id)),
      workspaces,
      servers,
      queueJob.signal,
    );
    const png = await renderShowroomPreviewPng({
      scene: toRenderScene(claimed.configSnapshot, urls),
      timeoutMs: TIMEOUT_MS,
    });
    const webp = await sharp(png).resize(1280, 720, { fit: "cover" }).webp({ quality: 90 }).toBuffer();
    const outputKey = getShowroomPreviewImageKey({
      showroomId: claimed.showroomId,
      sourceFingerprint: claimed.sourceFingerprint,
      rendererVersion: claimed.rendererVersion,
    });
    await putNoClobber(outputKey, webp);
    const imageAsset = await resolveAssetForKey(outputKey, "IMAGE", prisma, { allowSystemPreviewArtifact: true });
    const published = await markShowroomPreviewReady(fence, imageAsset.id, prisma);
    await recordAuditEvent({
      action: "showroom.preview-state-change",
      targetType: "Showroom",
      targetId: claimed.showroomId,
      actor: "showroom-preview-worker",
      requestId,
      success: published,
      metadata: { jobId: claimed.id, generation: claimed.generation, status: published ? "READY" : "STALE_ORPHAN", outputImageAssetId: imageAsset.id },
    });
    return { published };
  } catch (error) {
    const exhausted = queueJob.retryCount >= queueJob.retryLimit;
    if (exhausted) await markShowroomPreviewFailed(fence, error, prisma);
    else await markShowroomPreviewRetry(fence, error, new Date(Date.now() + 20_000), prisma);
    await recordAuditEvent({
      action: "showroom.preview-state-change",
      targetType: "Showroom",
      targetId: claimed.showroomId,
      actor: "showroom-preview-worker",
      requestId,
      success: false,
      metadata: { jobId: claimed.id, generation: claimed.generation, status: exhausted ? "FAILED" : "RETRYING", error: sanitizeShowroomPreviewError(error) },
    });
    console.error(JSON.stringify({
      event: "showroom-preview-job-failed",
      jobId: claimed.id,
      errorCode: sanitizeShowroomPreviewError(error).code,
      elapsedMs: Date.now() - startedAt,
      dependencyCount: Array.isArray(claimed.dependencySnapshot) ? claimed.dependencySnapshot.length : 0,
      placementCount: Array.isArray(claimed.configSnapshot?.placements) ? claimed.configSnapshot.placements.length : 0,
    }));
    throw error;
  } finally {
    clearInterval(heartbeatTimer);
    await Promise.all(servers.map((server) => server.close()));
    await Promise.all(workspaces.map((workspace) => removePreviewWorkspace(workspace)));
  }
}

async function materializeDependencies(dependencies, workspaces, servers, signal) {
  const urls = new Map();
  for (const dependency of Array.isArray(dependencies) ? dependencies : []) {
    if (!dependency?.id || !["MODEL", "HDR"].includes(dependency.kind)) continue;
    const workspace = await materializePreviewWorkspace(dependency, dependency.contentSha256, { signal });
    workspaces.push(workspace.workspace);
    const server = await startRestrictedFileServer(workspace.workspace);
    servers.push(server);
    urls.set(dependency.id, new URL(`/${workspace.entryName}`, server.origin).toString());
  }
  return urls;
}

function toRenderScene(snapshot, urls) {
  const source = snapshot && typeof snapshot === "object" ? snapshot : {};
  return {
    roomConfig: source.roomConfig,
    lightingConfig: source.lightingConfig,
    backgroundConfig: source.backgroundConfig,
    floorConfig: source.floorConfig,
    wallConfig: source.wallConfig,
    startCamera: source.startCamera,
    templateUrl: source.templateAssetId ? urls.get(source.templateAssetId) ?? null : null,
    environmentUrl: source.environmentAssetId ? urls.get(source.environmentAssetId) ?? null : null,
    placements: (Array.isArray(source.placements) ? source.placements : []).map((placement) => ({
      ...placement,
      url: urls.get(placement?.assetId) ?? null,
    })).filter((placement) => placement.url),
  };
}

function getRenderDependencyIds(snapshot, dependencies) {
  const source = snapshot && typeof snapshot === "object" ? snapshot : {};
  const ids = new Set();
  for (const placement of selectShowroomPreviewPlacements(source.placements)) {
    if (placement?.assetId) ids.add(placement.assetId);
  }
  if (source.templateAssetId) ids.add(source.templateAssetId);
  if (source.environmentAssetId) ids.add(source.environmentAssetId);
  return new Set((Array.isArray(dependencies) ? dependencies : [])
    .filter((dependency) => ids.has(dependency?.id))
    .map((dependency) => dependency.id));
}

async function refreshHeartbeat(fence, queueName, queueJobId) {
  const boss = await getPreviewBoss();
  await Promise.all([
    heartbeatShowroomPreviewAttempt(fence, prisma),
    boss.heartbeat(queueName, queueJobId),
  ]);
}

async function putNoClobber(key, body) {
  try {
    await storageProvider.putObject(key, body, "image/webp", { ifNoneMatch: true });
  } catch (error) {
    if (error?.code !== "STORAGE_OBJECT_ALREADY_EXISTS") throw error;
    const existing = await storageProvider.hashObject(key, { maxBytes: body.length + 1 });
    const expected = createHash("sha256").update(body).digest("hex");
    if (existing.sha256 !== expected) {
      const conflict = new Error("Showroom preview output key already has different bytes");
      conflict.code = "SHOWROOM_PREVIEW_OUTPUT_CONFLICT";
      throw conflict;
    }
  }
}

async function main() {
  if (!isShowroomPreviewEnabled()) throw new Error("SHOWROOM_PREVIEW_ENABLED=true is required for the showroom preview consumer");
  const boss = await getPreviewBoss();
  await recordPreviewWorkerHeartbeat({
    workerKind: "SHOWROOM",
    instanceId: WORKER_INSTANCE_ID,
    rendererVersion: "showroom-preview-v2",
    client: prisma,
  });
  const heartbeat = setInterval(() => {
    recordPreviewWorkerHeartbeat({
      workerKind: "SHOWROOM",
      instanceId: WORKER_INSTANCE_ID,
      rendererVersion: "showroom-preview-v2",
      client: prisma,
    }).catch((error) => console.error("Showroom preview worker heartbeat failed", error));
  }, 15_000);
  heartbeat.unref();
  try {
    while (!stopping) {
      let queueName = SHOWROOM_PREVIEW_QUEUE_INTERACTIVE;
      let [queueJob] = await boss.fetch(queueName, { includeMetadata: true, batchSize: 1 });
      if (!queueJob) {
        queueName = SHOWROOM_PREVIEW_QUEUE_BACKFILL;
        [queueJob] = await boss.fetch(queueName, { includeMetadata: true, batchSize: 1 });
      }
      if (!queueJob) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      try {
        await processJob(queueJob);
        await boss.complete(queueName, queueJob.id);
      } catch (error) {
        await boss.fail(queueName, queueJob.id, { code: sanitizeShowroomPreviewError(error).code });
      }
    }
  } finally {
    clearInterval(heartbeat);
  }
}

main().catch((error) => {
  console.error("Showroom preview worker crashed", error);
  process.exitCode = 1;
}).finally(async () => {
  await stopPreviewBoss().catch(() => {});
  await prisma.$disconnect().catch(() => {});
});
