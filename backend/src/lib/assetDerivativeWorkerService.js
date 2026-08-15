import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { streamToSha256 } from "./storageStream.js";
import { storageProvider, storageConfig } from "./storageProvider.js";
import { inspectAssetCandidate } from "./assetService.js";
import {
  buildDerivativeOutputKey,
  createAssetDerivativeArtifact,
  heartbeatAssetDerivativeJob,
  markAssetDerivativeJobReady,
  recordAssetDerivativeArtifactInspection,
} from "./assetDerivativeService.js";
import { runDerivativeTransformSubprocess } from "./assetDerivativeTransformRunner.js";

export async function processAssetDerivativeJob(job, options = {}) {
  assertProcessableJob(job);
  const storage = options.storage ?? storageProvider;
  const transform = options.transform ?? runDerivativeTransformSubprocess;
  const inspectCandidate = options.inspectCandidate ?? inspectAssetCandidate;
  const heartbeat = options.heartbeat ?? ((args) => heartbeatAssetDerivativeJob(args));
  const createArtifact = options.createArtifact ?? ((args) => createAssetDerivativeArtifact(args));
  const recordInspection = options.recordInspection
    ?? ((args) => recordAssetDerivativeArtifactInspection(args));
  const markReady = options.markReady ?? ((args) => markAssetDerivativeJobReady(args));
  const verifyPublic = options.verifyPublic ?? verifyPublicDerivativeObject;
  const maxInputBytes = normalizeByteLimit(
    options.maxInputBytes ?? storageConfig.maxBytesByKind.MODEL,
    "input",
  );
  const maxOutputBytes = normalizeByteLimit(options.maxOutputBytes ?? maxInputBytes, "output");
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 60_000;
  const directory = await mkdtemp(path.join(tmpdir(), "showroom-derivative-"));
  const inputPath = path.join(directory, "source.glb");
  const outputPath = path.join(directory, "output.glb");
  const verificationPath = path.join(directory, "verify.glb");
  const abortController = new AbortController();
  let heartbeatTimer = null;

  try {
    if (heartbeatIntervalMs > 0) {
      heartbeatTimer = setInterval(() => {
        heartbeat({ jobId: job.id, claimToken: job.claimToken })
          .then((current) => { if (!current) abortController.abort(); })
          .catch(() => abortController.abort());
      }, heartbeatIntervalMs);
      heartbeatTimer.unref?.();
    }

    const sourceSizeBytes = Number(job.sourceAsset.sizeBytes);
    const downloaded = await storage.downloadToFile(job.sourceAsset.key, inputPath, {
      maxBytes: maxInputBytes,
      expectedSizeBytes: sourceSizeBytes,
      signal: abortController.signal,
    });
    if (downloaded.sha256 !== job.sourceFingerprint) throw workerError(
      "DERIVATIVE_SOURCE_FINGERPRINT_CHANGED",
      "Derivative source fingerprint changed before transform",
    );

    const transformResult = await transform({
      inputPath,
      outputPath,
      tier: job.tier,
      maxOutputBytes,
      signal: abortController.signal,
    });
    const output = await streamToSha256(createReadStream(outputPath), { maxBytes: maxOutputBytes });
    const outputKey = buildDerivativeOutputKey({
      sourceAssetId: job.sourceAsset.id,
      tier: job.tier,
      recipeVersion: job.recipeVersion,
      sourceFingerprint: job.sourceFingerprint,
      outputSha256: output.sha256,
    });

    const sourceRecheck = await storage.hashObject(job.sourceAsset.key, {
      maxBytes: maxInputBytes,
      expectedSizeBytes: sourceSizeBytes,
      signal: abortController.signal,
    });
    if (sourceRecheck.sha256 !== job.sourceFingerprint) throw workerError(
      "DERIVATIVE_SOURCE_FINGERPRINT_CHANGED",
      "Derivative source fingerprint changed before publish",
    );
    if (!await heartbeat({ jobId: job.id, claimToken: job.claimToken })) throw workerError(
      "DERIVATIVE_CLAIM_SUPERSEDED",
      "Derivative claim was superseded before publish",
    );

    const objectMetadata = {
      sourcefingerprint: job.sourceFingerprint,
      recipeversion: String(job.recipeVersion),
      tier: job.tier,
      outputsha256: output.sha256,
      contentlength: String(output.sizeBytes),
    };
    try {
      await storage.putFile(outputKey, outputPath, "model/gltf-binary", {
        ifNoneMatch: true,
        metadata: objectMetadata,
        signal: abortController.signal,
      });
    } catch (error) {
      if (error?.code !== "STORAGE_OBJECT_ALREADY_EXISTS") throw error;
    }

    const verified = await storage.downloadToFile(outputKey, verificationPath, {
      maxBytes: maxOutputBytes,
      expectedSizeBytes: output.sizeBytes,
      signal: abortController.signal,
    });
    if (verified.sha256 !== output.sha256) throw workerError(
      "DERIVATIVE_PUBLISH_CHECKSUM_MISMATCH",
      "Published derivative checksum did not match",
    );
    assertObjectMetadata(verified.metadata, objectMetadata);
    await verifyPublic({
      publicUrl: storage.resolvePublicUrl(outputKey),
      expectedSha256: output.sha256,
      expectedSizeBytes: output.sizeBytes,
      maxBytes: maxOutputBytes,
      signal: abortController.signal,
    });

    const artifactMetadata = {
      derivative: {
        recipeVersion: job.recipeVersion,
        tier: job.tier,
        sourceFingerprint: job.sourceFingerprint,
        outputSha256: output.sha256,
        before: transformResult.before,
        after: transformResult.after,
      },
    };
    const artifact = await createArtifact({
      jobId: job.id,
      claimToken: job.claimToken,
      artifact: {
        key: outputKey,
        sizeBytes: output.sizeBytes,
        contentSha256: output.sha256,
        metadata: artifactMetadata,
      },
    });
    const inspection = await inspectCandidate({ kind: "MODEL", metadata: artifactMetadata }, outputKey, storage);
    if (inspection.contentSha256 !== output.sha256) throw workerError(
      "DERIVATIVE_INSPECTION_CHECKSUM_MISMATCH",
      "Derivative inspection checksum did not match",
    );
    const inspected = await recordInspection({
      jobId: job.id,
      claimToken: job.claimToken,
      artifactId: artifact.id,
      inspection,
    });
    if (!inspected) throw workerError("DERIVATIVE_CLAIM_SUPERSEDED", "Derivative inspection was superseded");
    const activated = await markReady({
      jobId: job.id,
      claimToken: job.claimToken,
      outputAssetId: artifact.id,
    });
    if (!activated) throw workerError("DERIVATIVE_CLAIM_SUPERSEDED", "Derivative completion was superseded");
    return {
      jobId: job.id,
      tier: job.tier,
      outputAssetId: artifact.id,
      outputKey,
      outputSha256: output.sha256,
      inputBytes: sourceSizeBytes,
      outputBytes: output.sizeBytes,
      before: transformResult.before,
      after: transformResult.after,
    };
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    abortController.abort();
    await rm(directory, { recursive: true, force: true });
  }
}

export async function verifyPublicDerivativeObject({
  publicUrl,
  expectedSha256,
  expectedSizeBytes,
  maxBytes,
  signal,
  fetchImpl = globalThis.fetch,
  attempts = 3,
}) {
  if (typeof fetchImpl !== "function" || !/^https?:\/\//.test(publicUrl ?? "")) {
    throw workerError("DERIVATIVE_PUBLIC_READ_UNAVAILABLE", "Derivative public read-back is unavailable");
  }
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(publicUrl, { cache: "no-store", signal });
      if (!response.ok || !response.body) throw workerError(
        "DERIVATIVE_PUBLIC_READ_UNAVAILABLE",
        "Derivative public read-back failed",
      );
      const streamed = await streamToSha256(response.body, { maxBytes, expectedSizeBytes, signal });
      if (streamed.sha256 !== expectedSha256) throw workerError(
        "DERIVATIVE_PUBLIC_CHECKSUM_MISMATCH",
        "Derivative public checksum did not match",
      );
      return streamed;
    } catch (error) {
      lastError = error;
      if (signal?.aborted || attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, attempt * 250));
    }
  }
  throw lastError ?? workerError("DERIVATIVE_PUBLIC_READ_UNAVAILABLE", "Derivative public read-back failed");
}

function assertProcessableJob(job) {
  if (!job?.id || !job.claimToken || job.status && job.status !== "PROCESSING" || !job.sourceAsset) {
    throw workerError("INVALID_DERIVATIVE_JOB", "Derivative job is not processable");
  }
  if (job.sourceAsset.contentSha256 !== job.sourceFingerprint) {
    throw workerError("DERIVATIVE_SOURCE_FINGERPRINT_CHANGED", "Derivative source fingerprint is stale");
  }
}

function assertObjectMetadata(actual, expected) {
  if (!actual || Object.keys(actual).length === 0) return;
  for (const [key, value] of Object.entries(expected)) {
    if (String(actual[key] ?? "") !== value) throw workerError(
      "DERIVATIVE_PUBLISH_METADATA_MISMATCH",
      "Published derivative provenance did not match",
    );
  }
}

function normalizeByteLimit(value, label) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw workerError("INVALID_DERIVATIVE_WORKER_CONFIG", `Invalid derivative ${label} byte limit`);
  }
  return parsed;
}

function workerError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
