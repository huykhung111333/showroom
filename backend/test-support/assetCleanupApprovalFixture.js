import { randomUUID } from "node:crypto";
import {
  ASSET_CLEANUP_MANIFEST_VERSION,
  computeInventoryDigest,
  computeManifestDigest,
  evaluateCleanupDryRun,
} from "../src/lib/assetCleanupApproval.js";
import { resolveAssetRuntimeBindings } from "../src/lib/assetRuntimeBindings.js";

const fallbackBindings = Object.freeze({
  environment: "staging",
  databaseFingerprint: `sha256:${"a".repeat(64)}`,
  storageFingerprint: `sha256:${"b".repeat(64)}`,
  publicEndpointFingerprint: `sha256:${"c".repeat(64)}`,
  backendRevision: "abcdef1",
  backendDeploymentEpoch: `sha256:${"d".repeat(64)}`,
  workerRevision: "worker-rev-1",
});

export function verifiedCleanupDryRun({
  assetIds = ["asset-1"],
  finalObjects = [],
  stagingObjects = [],
  maxCleanupUnits = 5,
  targetEnvironment = "staging",
  executionMode = "BATCH",
  manifestId = randomUUID(),
  executableDigest = `sha256:${"e".repeat(64)}`,
  now = new Date(),
  runtimeBindings: suppliedRuntimeBindings,
  manifestTtlMs = 60 * 60 * 1000,
} = {}) {
  const uniqueAssetIds = [...new Set(assetIds)];
  const actualRuntime = resolveAssetRuntimeBindings(process.env);
  const runtimeBindings = {
    ...fallbackBindings,
    databaseFingerprint: actualRuntime.databaseFingerprint ?? fallbackBindings.databaseFingerprint,
    backendRevision: actualRuntime.backendRevision ?? fallbackBindings.backendRevision,
    backendDeploymentEpoch: actualRuntime.backendDeploymentEpoch ?? fallbackBindings.backendDeploymentEpoch,
    environment: targetEnvironment === "development" ? "local" : targetEnvironment,
    ...suppliedRuntimeBindings,
  };
  const inventoryGeneratedAt = new Date(now.getTime() - 2 * 60 * 1000).toISOString();
  const manifestGeneratedAt = new Date(now.getTime() - 60 * 1000).toISOString();
  const expiresAt = new Date(now.getTime() + manifestTtlMs).toISOString();
  const historicalAt = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const finalByAsset = new Map(finalObjects.map((item) => [item.assetId, item]));
  const assetKey = (assetId) => finalByAsset.get(assetId)?.key ?? `models/${assetId}.glb`;
  const inventory = {
    schemaVersion: 1,
    referenceMatrixVersion: 1,
    generatedAt: inventoryGeneratedAt,
    runtimeBindings,
    complete: true,
    blockers: [],
    sections: {
      assets: uniqueAssetIds.map((id) => ({
        id,
        key: assetKey(id),
        kind: "MODEL",
        status: "MISSING",
        organizationId: null,
        createdByUserId: "operator-1",
        createdAt: historicalAt,
        updatedAt: historicalAt,
        lastValidatedAt: null,
        uploadState: null,
        storedUploadKey: null,
        storedUploadKeyState: "NONE",
      })),
      references: uniqueAssetIds.map((assetId) => ({ assetId, references: [] })),
      finalObjects: uniqueAssetIds.map((assetId) => ({
        assetId,
        key: assetKey(assetId),
        state: "MISSING",
        sizeBytes: null,
        mimeType: null,
        etag: null,
        checksum: null,
        lastModified: null,
      })),
      stagingObjects: stagingObjects.map((item) => ({
        assetId: item.assetId,
        key: item.key,
        uploadSessionId: null,
        parsedAssetId: item.assetId,
        state: "PRESENT",
        sizeBytes: 1,
        mimeType: "model/gltf-binary",
        etag: `etag-${item.key}`,
        checksum: `sha256:${"d".repeat(64)}`,
        lastModified: historicalAt,
        sources: ["GLOBAL_LIST"],
      })),
      uploadSessions: [],
      previewJobs: [],
      publicConsistency: uniqueAssetIds.map((assetId) => ({ assetId, consistent: true })),
      publicEvidence: uniqueAssetIds.map((assetId) => ({
        assetId,
        cached: { availability: "UNKNOWN", lastVerifiedAt: null, etag: null, errorCode: null },
        live: { assetId, state: "MISSING", headStatus: 404, rangeStatus: null, sizeBytes: null, etag: null, errorCode: null },
      })),
      usageReconciliation: { complete: true, expectedCount: 0, projectedCount: 0, missing: [], stale: [] },
      assetUsageRows: [],
    },
  };
  const manifest = {
    schemaVersion: ASSET_CLEANUP_MANIFEST_VERSION,
    manifestId,
    action: "ASSET_CLEANUP",
    targetEnvironment,
    generatedAt: manifestGeneratedAt,
    expiresAt,
    inventoryDigest: computeInventoryDigest(inventory),
    bindings: {
      executableDigest,
      referenceMatrixVersion: 1,
      databaseSchemaVersion: "20260804156000_bind_asset_cleanup_approval",
      backendRevision: runtimeBindings.backendRevision,
      backendDeploymentEpoch: runtimeBindings.backendDeploymentEpoch,
      workerRevision: runtimeBindings.workerRevision,
    },
    execution: { mode: executionMode, maxCleanupUnits },
    candidates: {
      assetRows: uniqueAssetIds.map((assetId) => ({
        assetId,
        key: assetKey(assetId),
        status: "MISSING",
        updatedAt: historicalAt,
        disposition: "DELETE_DB_ROW",
      })),
      finalObjects: finalObjects.map((item) => ({
        assetId: item.assetId,
        key: item.key,
        state: "MISSING",
        sizeBytes: null,
        etag: null,
        checksum: null,
        lastModified: null,
        disposition: "QUARANTINE_THEN_DELETE",
      })),
      stagingObjects: stagingObjects.map((item) => ({
        assetId: item.assetId,
        key: item.key,
        state: "PRESENT",
        sizeBytes: 1,
        etag: `etag-${item.key}`,
        checksum: `sha256:${"d".repeat(64)}`,
        lastModified: historicalAt,
        uploadSessionId: null,
        disposition: "DELETE_STAGING_OBJECT",
      })),
    },
  };
  const runtime = {
    targetEnvironment,
    approvedInventoryDigest: manifest.inventoryDigest,
    executableDigest: manifest.bindings.executableDigest,
    referenceMatrixVersion: 1,
    databaseSchemaVersion: manifest.bindings.databaseSchemaVersion,
    backendRevision: runtimeBindings.backendRevision,
    backendDeploymentEpoch: runtimeBindings.backendDeploymentEpoch,
    workerRevision: runtimeBindings.workerRevision,
    runtimeEnvironment: runtimeBindings.environment,
    databaseFingerprint: runtimeBindings.databaseFingerprint,
    storageFingerprint: runtimeBindings.storageFingerprint,
    publicEndpointFingerprint: runtimeBindings.publicEndpointFingerprint,
    executionMode,
    maxCleanupUnits,
    writeLockActive: true,
    presignFreezeActive: true,
  };
  const result = evaluateCleanupDryRun({
    manifest,
    presentedDigest: computeManifestDigest(manifest),
    inventory,
    runtime,
    now,
  });
  if (!result.ok) throw new Error(`Invalid cleanup test fixture: ${result.blockers.map((item) => item.code).join(",")}`);
  return result;
}

export function cleanupTestBindings(targetEnvironment = "staging") {
  const actualRuntime = resolveAssetRuntimeBindings(process.env);
  return {
    ...fallbackBindings,
    databaseFingerprint: actualRuntime.databaseFingerprint ?? fallbackBindings.databaseFingerprint,
    backendRevision: actualRuntime.backendRevision ?? fallbackBindings.backendRevision,
    backendDeploymentEpoch: actualRuntime.backendDeploymentEpoch ?? fallbackBindings.backendDeploymentEpoch,
    environment: targetEnvironment === "development" ? "local" : targetEnvironment,
  };
}
