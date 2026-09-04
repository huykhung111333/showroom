import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ASSET_CLEANUP_MANIFEST_VERSION,
  canonicalJson,
  computeManifestDigest,
  computeInventoryDigest,
  evaluateCleanupDryRun,
} from "../src/lib/assetCleanupApproval.js";

const NOW = new Date("2026-08-04T04:00:00.000Z");
const DEPLOYMENT_EPOCH = `sha256:${"d".repeat(64)}`;
const RUNTIME_BINDINGS = Object.freeze({
  environment: "staging",
  databaseFingerprint: `sha256:${"a".repeat(64)}`,
  storageFingerprint: `sha256:${"b".repeat(64)}`,
  publicEndpointFingerprint: `sha256:${"c".repeat(64)}`,
  backendRevision: "backend-rev-1",
  backendDeploymentEpoch: DEPLOYMENT_EPOCH,
  workerRevision: "worker-rev-1",
});

function inventory() {
  return {
    schemaVersion: 1,
    referenceMatrixVersion: 1,
    generatedAt: "2026-08-04T03:58:00.000Z",
    runtimeBindings: RUNTIME_BINDINGS,
    complete: true,
    blockers: [],
    sections: {
      assets: [{
        id: "asset-1",
        key: "models/missing.glb",
        kind: "MODEL",
        status: "MISSING",
        organizationId: null,
        createdByUserId: "operator-1",
        createdAt: "2026-08-01T00:00:00.000Z",
        updatedAt: "2026-08-03T00:00:00.000Z",
        lastValidatedAt: null,
        uploadState: null,
        storedUploadKey: null,
        storedUploadKeyState: "NONE",
      }],
      references: [{ assetId: "asset-1", references: [] }],
      finalObjects: [{
        assetId: "asset-1",
        key: "models/missing.glb",
        state: "MISSING",
        sizeBytes: null,
        mimeType: null,
        etag: null,
        checksum: null,
        lastModified: null,
      }],
      stagingObjects: [{
        assetId: "asset-1",
        key: "uploads/asset-1/attempt-1/models/missing.glb",
        uploadSessionId: null,
        parsedAssetId: "asset-1",
        state: "PRESENT",
        sizeBytes: 12,
        mimeType: "model/gltf-binary",
        etag: "etag-1",
        checksum: "sha256:object",
        lastModified: "2026-08-03T01:00:00.000Z",
        sources: ["GLOBAL_LIST"],
      }],
      uploadSessions: [],
      previewJobs: [],
      publicConsistency: [{ assetId: "asset-1", consistent: true }],
      publicEvidence: [{
        assetId: "asset-1",
        cached: { availability: "UNKNOWN", lastVerifiedAt: null, etag: null, errorCode: null },
        live: { assetId: "asset-1", state: "MISSING", headStatus: 404, rangeStatus: null, sizeBytes: null, etag: null, errorCode: null },
      }],
      usageReconciliation: { complete: true, expectedCount: 0, projectedCount: 0, missing: [], stale: [] },
      assetUsageRows: [],
    },
  };
}

function manifest() {
  return {
    schemaVersion: ASSET_CLEANUP_MANIFEST_VERSION,
    manifestId: "8396ae93-c680-4dca-a675-e7338342b468",
    action: "ASSET_CLEANUP",
    targetEnvironment: "staging",
    generatedAt: "2026-08-04T03:59:00.000Z",
    expiresAt: "2026-08-04T05:00:00.000Z",
    inventoryDigest: computeInventoryDigest(inventory()),
    bindings: {
      executableDigest: "sha256:executable",
      referenceMatrixVersion: 1,
      databaseSchemaVersion: "20260804110000_add_asset_validation_runs",
      backendRevision: "backend-rev-1",
      backendDeploymentEpoch: DEPLOYMENT_EPOCH,
      workerRevision: "worker-rev-1",
    },
    execution: { mode: "BATCH", maxCleanupUnits: 5 },
    candidates: {
      assetRows: [{
        assetId: "asset-1",
        key: "models/missing.glb",
        status: "MISSING",
        updatedAt: "2026-08-03T00:00:00.000Z",
        disposition: "DELETE_DB_ROW",
      }],
      finalObjects: [],
      stagingObjects: [{
        assetId: "asset-1",
        key: "uploads/asset-1/attempt-1/models/missing.glb",
        state: "PRESENT",
        sizeBytes: 12,
        etag: "etag-1",
        checksum: "sha256:object",
        lastModified: "2026-08-03T01:00:00.000Z",
        uploadSessionId: null,
        disposition: "DELETE_STAGING_OBJECT",
      }],
    },
  };
}

function runtime() {
  return {
    targetEnvironment: "staging",
    approvedInventoryDigest: computeInventoryDigest(inventory()),
    executableDigest: "sha256:executable",
    referenceMatrixVersion: 1,
    databaseSchemaVersion: "20260804110000_add_asset_validation_runs",
    backendRevision: "backend-rev-1",
    backendDeploymentEpoch: DEPLOYMENT_EPOCH,
    workerRevision: "worker-rev-1",
    runtimeEnvironment: RUNTIME_BINDINGS.environment,
    databaseFingerprint: RUNTIME_BINDINGS.databaseFingerprint,
    storageFingerprint: RUNTIME_BINDINGS.storageFingerprint,
    publicEndpointFingerprint: RUNTIME_BINDINGS.publicEndpointFingerprint,
    executionMode: "BATCH",
    maxCleanupUnits: 5,
    writeLockActive: true,
    presignFreezeActive: true,
  };
}

function uploadSession(overrides = {}) {
  return {
    id: "session-1",
    status: "UPLOADING",
    assetId: null,
    kind: "MODEL",
    finalKey: "models/other.glb",
    stagingKey: "uploads/session/source.glb",
    expiresAt: "2026-08-05T00:00:00.000Z",
    capabilityExpiresAt: "2026-08-05T00:00:00.000Z",
    capabilityGeneration: 1,
    capabilities: [],
    validationClaimed: false,
    startedValidatingAt: null,
    completedAt: null,
    cancelledAt: null,
    expiredAt: null,
    cleanupHold: false,
    recoveryRequired: false,
    cleanupClaimed: false,
    cleanupClaimedAt: null,
    stagingAbsentAt: null,
    resurrectionCheckDueAt: null,
    resurrectionCheckedAt: null,
    lastErrorCode: null,
    createdAt: "2026-08-03T00:00:00.000Z",
    updatedAt: "2026-08-03T00:00:00.000Z",
    ...overrides,
  };
}

test("canonical manifest serialization is stable across object key order", () => {
  assert.equal(canonicalJson({ b: 2, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"b":2}');
  assert.equal(computeManifestDigest({ b: 2, a: 1 }), computeManifestDigest({ a: 1, b: 2 }));
});

test("inventory digest excludes volatile scan timing only", () => {
  const first = inventory();
  first.inventories = { uploads: { elapsedMs: 1, objectCount: 2 } };
  const second = structuredClone(first);
  second.inventories.uploads.elapsedMs = 999;
  assert.equal(computeInventoryDigest(first), computeInventoryDigest(second));
  second.inventories.uploads.objectCount = 3;
  assert.notEqual(computeInventoryDigest(first), computeInventoryDigest(second));
});

test("dry-run accepts only exact candidates whose live evidence still matches", () => {
  const plan = manifest();
  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: inventory(),
    runtime: runtime(),
    now: NOW,
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.eligible.assetIds, ["asset-1"]);
  assert.deepEqual(result.eligible.stagingKeys, ["uploads/asset-1/attempt-1/models/missing.glb"]);
  assert.deepEqual(result.eligible.finalKeys, []);
  assert.match(result.candidateSetDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(result.approvedOperation.approvalValidUntil.toISOString(), "2026-08-04T04:03:00.000Z");
  assert.equal(result.journalCandidates.length, 2);
  assert.equal(new Set(result.journalCandidates.map((item) => item.cleanupUnitIdentity)).size, 1);
});

test("dry-run fails closed on digest, binding, reference, or object drift", () => {
  const cases = [
    { name: "digest", mutate: () => {}, digest: "sha256:wrong", code: "MANIFEST_DIGEST_MISMATCH" },
    { name: "binding", mutate: ({ runtime: value }) => { value.workerRevision = "changed"; }, code: "RUNTIME_BINDING_MISMATCH" },
    { name: "reference", mutate: ({ inventory: value }) => { value.sections.references[0].references.push({ type: "PRODUCT_MODEL", id: "p1" }); }, code: "LIVE_REFERENCE_DRIFT" },
    { name: "object", mutate: ({ inventory: value }) => { value.sections.stagingObjects[0].etag = "changed"; }, code: "STAGING_OBJECT_DRIFT" },
  ];

  for (const item of cases) {
    const values = { manifest: manifest(), inventory: inventory(), runtime: runtime() };
    item.mutate(values);
    const result = evaluateCleanupDryRun({
      ...values,
      presentedDigest: item.digest ?? computeManifestDigest(values.manifest),
      now: NOW,
    });
    assert.equal(result.ok, false, item.name);
    assert.ok(result.blockers.some((blocker) => blocker.code === item.code), item.name);
  }
});

test("dry-run binds approval to the exact live inventory", () => {
  const plan = manifest();
  const live = inventory();
  live.sections.assets[0].updatedAt = "2026-08-03T00:00:01.000Z";
  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: runtime(),
    now: NOW,
  });

  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "INVENTORY_DIGEST_MISMATCH"));
});

test("final object deletion requires the owning Asset row in the same approved set", () => {
  const plan = manifest();
  plan.candidates.finalObjects.push({
    ...inventory().sections.finalObjects[0],
    disposition: "QUARANTINE_THEN_DELETE",
  });
  delete plan.candidates.finalObjects[0].mimeType;
  plan.candidates.assetRows = [];
  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: inventory(),
    runtime: runtime(),
    now: NOW,
  });

  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "FINAL_OBJECT_ASSET_NOT_APPROVED"));
});

test("active upload session ownership blocks staging deletion", () => {
  const live = inventory();
  live.sections.uploadSessions.push(uploadSession({
    stagingKey: live.sections.stagingObjects[0].key,
  }));
  const plan = manifest();
  plan.inventoryDigest = computeInventoryDigest(live);
  plan.candidates.stagingObjects[0].uploadSessionId = "session-1";
  const activeRuntime = runtime();
  activeRuntime.approvedInventoryDigest = computeInventoryDigest(live);
  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: activeRuntime,
    now: NOW,
  });

  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "UPLOAD_SESSION_NOT_SAFE_FOR_CLEANUP"));
});

test("first-wave manifest schema accepts only MISSING Asset rows", () => {
  const plan = manifest();
  plan.candidates.assetRows[0].status = "READY";
  const live = inventory();
  live.sections.assets[0].status = "READY";
  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: runtime(),
    now: NOW,
  });

  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "MANIFEST_SCHEMA_INVALID"));
});

test("terminal upload session remains blocked until capability grace has elapsed", () => {
  const live = inventory();
  const staging = live.sections.stagingObjects[0];
  live.sections.uploadSessions.push(uploadSession({
    id: "session-grace",
    status: "CANCELLED",
    stagingKey: staging.key,
    expiresAt: "2026-08-04T03:56:00.000Z",
    capabilityExpiresAt: "2026-08-04T03:56:00.000Z",
    capabilities: [{
      generation: 1,
      issuedAt: "2026-08-04T03:40:00.000Z",
      expiresAt: "2026-08-04T03:56:00.000Z",
      lastErrorCode: null,
    }],
  }));
  const plan = manifest();
  plan.candidates.stagingObjects[0].uploadSessionId = "session-grace";
  plan.inventoryDigest = computeInventoryDigest(live);
  const boundRuntime = runtime();
  boundRuntime.approvedInventoryDigest = plan.inventoryDigest;

  const beforeGrace = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: boundRuntime,
    now: NOW,
  });
  assert.ok(beforeGrace.blockers.some((blocker) => blocker.code === "UPLOAD_SESSION_NOT_SAFE_FOR_CLEANUP"));

  const afterGrace = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: boundRuntime,
    now: new Date("2026-08-04T04:02:00.000Z"),
  });
  assert.equal(afterGrace.ok, true);
});

test("an active preview job blocks MISSING Asset row deletion", () => {
  const live = inventory();
  live.sections.previewJobs.push({
    id: "preview-active",
    sourceAssetId: "asset-1",
    outputImageAssetId: null,
    status: "PROCESSING",
    purpose: "PRIMARY_PREVIEW",
    requestedAt: "2026-08-04T03:00:00.000Z",
    startedAt: "2026-08-04T03:01:00.000Z",
    completedAt: null,
  });
  const plan = manifest();
  plan.inventoryDigest = computeInventoryDigest(live);
  const boundRuntime = runtime();
  boundRuntime.approvedInventoryDigest = plan.inventoryDigest;
  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: boundRuntime,
    now: NOW,
  });

  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "ACTIVE_PREVIEW_JOB_BLOCKS_DELETE"));
});

test("approval rejects stale inventory even when its digest still matches", () => {
  const live = inventory();
  live.generatedAt = "2026-08-04T03:00:00.000Z";
  const plan = manifest();
  plan.inventoryDigest = computeInventoryDigest(live);
  const boundRuntime = runtime();
  boundRuntime.approvedInventoryDigest = plan.inventoryDigest;

  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: boundRuntime,
    now: NOW,
  });
  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "INVENTORY_TIME_WINDOW_INVALID"));
});

test("approval validates exact per-Asset coverage and usage cardinality", () => {
  const live = inventory();
  live.sections.publicConsistency = [];
  live.sections.usageReconciliation.projectedCount = 1;
  const plan = manifest();
  plan.inventoryDigest = computeInventoryDigest(live);
  const boundRuntime = runtime();
  boundRuntime.approvedInventoryDigest = plan.inventoryDigest;

  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: boundRuntime,
    now: NOW,
  });
  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "INVENTORY_ASSET_COVERAGE_INVALID"));
  assert.ok(result.blockers.some((blocker) => blocker.code === "ASSET_USAGE_CARDINALITY_INVALID"));
});

test("approval rejects incomplete lifecycle evidence instead of defaulting missing ownership fields", () => {
  for (const mutate of [
    (live) => { delete live.sections.stagingObjects[0].uploadSessionId; },
    (live) => { live.sections.uploadSessions.push({ id: "session-only" }); },
    (live) => { live.sections.previewJobs.push({ id: "preview-only" }); },
  ]) {
    const live = inventory();
    mutate(live);
    const plan = manifest();
    plan.inventoryDigest = computeInventoryDigest(live);
    const boundRuntime = runtime();
    boundRuntime.approvedInventoryDigest = plan.inventoryDigest;
    const result = evaluateCleanupDryRun({
      manifest: plan,
      presentedDigest: computeManifestDigest(plan),
      inventory: live,
      runtime: boundRuntime,
      now: NOW,
    });
    assert.equal(result.ok, false);
    assert.deepEqual(result.blockers, [{ code: "INVENTORY_SCHEMA_INVALID" }]);
  }
});

test("approval rejects duplicate raw reference and AssetUsage identities", () => {
  const live = inventory();
  live.sections.references[0].references = [
    { type: "PRODUCT_MODEL", id: "product-1" },
    { type: "PRODUCT_MODEL", id: "product-1" },
  ];
  live.sections.assetUsageRows = [
    { assetId: "asset-1", refType: "PRODUCT_MODEL", refId: "product-1" },
    { assetId: "asset-1", refType: "PRODUCT_MODEL", refId: "product-1" },
  ];
  live.sections.usageReconciliation = {
    complete: true,
    expectedCount: 1,
    projectedCount: 2,
    missing: [],
    stale: [],
  };
  const plan = manifest();
  plan.inventoryDigest = computeInventoryDigest(live);
  const boundRuntime = runtime();
  boundRuntime.approvedInventoryDigest = plan.inventoryDigest;
  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: boundRuntime,
    now: NOW,
  });
  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "ASSET_USAGE_DUPLICATE_IDENTITY"));
});

test("approval binds inventory to independently attested database, storage, and public endpoint identities", () => {
  for (const field of ["databaseFingerprint", "storageFingerprint", "publicEndpointFingerprint"]) {
    const plan = manifest();
    const boundRuntime = runtime();
    boundRuntime[field] = `sha256:${"d".repeat(64)}`;
    const result = evaluateCleanupDryRun({
      manifest: plan,
      presentedDigest: computeManifestDigest(plan),
      inventory: inventory(),
      runtime: boundRuntime,
      now: NOW,
    });
    assert.equal(result.ok, false, field);
    assert.ok(result.blockers.some((blocker) => blocker.code === "RUNTIME_BINDING_MISMATCH"), field);
  }
});

test("production approval enforces one cleanup unit for canary and at most five for a batch", () => {
  const live = inventory();
  const plan = manifest();
  plan.targetEnvironment = "production";
  plan.execution = { mode: "CANARY", maxCleanupUnits: 2 };
  const boundRuntime = runtime();
  boundRuntime.targetEnvironment = "production";
  boundRuntime.executionMode = "CANARY";
  boundRuntime.maxCleanupUnits = 2;

  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: live,
    runtime: boundRuntime,
    now: NOW,
  });
  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "PRODUCTION_CANARY_BOUND_INVALID"));
});

test("approval requires an active write lock and presign freeze", () => {
  const plan = manifest();
  const unquietRuntime = runtime();
  unquietRuntime.presignFreezeActive = false;
  const result = evaluateCleanupDryRun({
    manifest: plan,
    presentedDigest: computeManifestDigest(plan),
    inventory: inventory(),
    runtime: unquietRuntime,
    now: NOW,
  });
  assert.equal(result.ok, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "WRITE_QUIESCENCE_NOT_CONFIRMED"));
});
