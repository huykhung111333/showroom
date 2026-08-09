import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAssetInventoryManifest } from "../src/lib/assetInventoryManifest.js";
import { MissingStorageObjectError } from "../src/lib/storageErrors.js";

function asset(overrides = {}) {
  return {
    id: "asset-1",
    key: "models/final.glb",
    kind: "MODEL",
    status: "PENDING",
    organizationId: null,
    createdByUserId: "operator-1",
    createdAt: new Date("2026-08-01T00:00:00Z"),
    updatedAt: new Date("2026-08-02T00:00:00Z"),
    lastValidatedAt: null,
    publicAvailability: "UNKNOWN",
    lastPublicVerifiedAt: null,
    publicEtag: null,
    publicVerificationError: null,
    metadata: {
      upload: {
        state: "PENDING",
        uploadKey: "uploads/asset-1/attempt-1/models/final.glb",
        signedUrl: "https://must-not-leak.example/secret",
      },
    },
    modelProducts: [],
    productThumbnails: [],
    hdrEnvironments: [],
    showroomThumbnails: [],
    showroomPlacements: [],
    showroomTemplates: [],
    showroomTemplateThumbnails: [],
    previewSourceJobs: [],
    previewOutputJobs: [],
    tags: [],
    ...overrides,
  };
}

function clientFor(assets) {
  return {
    asset: { findMany: async () => assets },
    assetPreviewJob: {
      findMany: async () => [{
        id: "preview-1",
        sourceAssetId: "asset-1",
        outputImageAssetId: null,
        status: "PENDING",
        purpose: "PRIMARY_PREVIEW",
        requestedAt: new Date("2026-08-02T01:00:00Z"),
        startedAt: null,
        completedAt: null,
      }],
    },
    assetUploadSession: { findMany: async () => [] },
    assetUsage: { findMany: async () => [] },
    auditEvent: {
      findMany: async () => [{
        id: "audit-1",
        action: "upload.create",
        targetType: "Asset",
        targetId: "asset-1",
        success: true,
        requestId: "request-1",
        createdAt: new Date("2026-08-01T00:00:00Z"),
        actorEmail: "must-not-be-selected@example.com",
        metadata: { signedUrl: "must-not-leak" },
      }],
    },
  };
}

function storageFor({ uploadsComplete = true } = {}) {
  return {
    resolvePublicUrl: (key) => `https://assets.example/${key}`,
    validateKey: (key) => {
      if (typeof key !== "string" || key.includes("..") || key.includes("//")) throw new Error("unsafe key");
      return key;
    },
    async inspect(key) {
      if (key === "models/final.glb") throw new MissingStorageObjectError(key);
      return {
        key,
        sizeBytes: key.includes("rowless") ? 20 : 10,
        mimeType: "model/gltf-binary",
        etag: "etag",
        checksum: null,
      };
    },
    async listObjectsPage(prefix) {
      if (prefix === "uploads/") {
        return {
          objects: [
            { key: "uploads/asset-1/attempt-1/models/final.glb", size: 10 },
            { key: "uploads/rowless/attempt-2/images/orphan.png", size: 20 },
          ],
          nextCursor: uploadsComplete ? null : "resume-uploads",
          complete: uploadsComplete,
        };
      }
      return { objects: [], nextCursor: null, complete: true };
    },
  };
}

async function publicFetch(_url, options) {
  return new Response(null, {
    status: options.method === "HEAD" ? 404 : 206,
    headers: { etag: '"public-etag"', "content-range": "bytes 0-0/10" },
  });
}

const runtimeBindings = {
  environment: "local",
  databaseFingerprint: `sha256:${"a".repeat(64)}`,
  storageFingerprint: `sha256:${"b".repeat(64)}`,
  publicEndpointFingerprint: `sha256:${"c".repeat(64)}`,
  backendRevision: "backend-test-revision",
  backendDeploymentEpoch: `sha256:${"d".repeat(64)}`,
  workerRevision: "worker-test-revision",
};

test("asset inventory separates typed sections and redacts metadata/PII", async () => {
  const client = clientFor([asset()]);
  client.assetUsage.findMany = async () => [{ assetId: "asset-1", refType: "PRODUCT_GALLERY", refId: "product-1" }];
  const manifest = await buildAssetInventoryManifest({
    client,
    storage: storageFor(),
    publicFetch,
    runtimeBindings,
    expectedEnvironment: "local",
    referenceMap: new Map([["asset-1", [{ type: "PRODUCT_GALLERY", id: "product-1", name: "Product" }]]]),
    generatedAt: new Date("2026-08-04T00:00:00Z"),
  });

  assert.equal(manifest.complete, true);
  assert.equal(manifest.sections.assets.length, 1);
  assert.equal(manifest.sections.assets[0].uploadState, "PENDING");
  assert.equal(manifest.sections.finalObjects[0].state, "MISSING");
  assert.equal(manifest.sections.stagingObjects.length, 2);
  assert.deepEqual(manifest.sections.stagingObjects[0].sources, ["GLOBAL_LIST", "STORED_METADATA"]);
  assert.equal(manifest.sections.rowlessStagingObjects.length, 1);
  assert.equal(manifest.sections.references[0].references[0].type, "PRODUCT_GALLERY");
  assert.equal(manifest.sections.previewJobs[0].status, "PENDING");
  assert.equal(manifest.sections.auditEvidence[0].requestId, "request-1");
  assert.deepEqual(manifest.sections.assetUsageRows, [
    { assetId: "asset-1", refType: "PRODUCT_GALLERY", refId: "product-1" },
  ]);
  assert.deepEqual(manifest.sections.quarantineObjects, []);

  const serialized = JSON.stringify(manifest);
  assert.doesNotMatch(serialized, /must-not-leak|must-not-be-selected|signedUrl/i);
});

test("an incomplete global upload traversal makes the manifest incomplete", async () => {
  const manifest = await buildAssetInventoryManifest({
    client: clientFor([asset()]),
    storage: storageFor({ uploadsComplete: false }),
    publicFetch,
    runtimeBindings,
    expectedEnvironment: "local",
    referenceMap: new Map(),
    inventoryLimits: { uploads: { maxObjects: 2 } },
  });

  assert.equal(manifest.complete, false);
  assert.ok(manifest.blockers.some((blocker) => blocker.code === "UPLOAD_INVENTORY_INCOMPLETE"));
  assert.equal(manifest.inventories.uploads.nextCursor, "resume-uploads");
});

test("an unsafe staging key stored in metadata is a redacted manifest blocker", async () => {
  const manifest = await buildAssetInventoryManifest({
    client: clientFor([asset({ metadata: { upload: { state: "PENDING", uploadKey: "uploads/../escape" } } })]),
    storage: storageFor(),
    publicFetch,
    runtimeBindings,
    expectedEnvironment: "local",
    referenceMap: new Map(),
  });

  assert.equal(manifest.complete, false);
  assert.ok(manifest.blockers.some((blocker) => blocker.code === "STORED_UPLOAD_KEY_INVALID"));
  assert.equal(manifest.sections.assets[0].storedUploadKey, null);
  assert.equal(manifest.sections.assets[0].storedUploadKeyState, "INVALID");
  assert.doesNotMatch(JSON.stringify(manifest.blockers), /escape/);
});

test("session-owned staging is typed separately and is never reported as rowless", async () => {
  const client = clientFor([asset()]);
  client.assetUploadSession.findMany = async () => [{
    id: "upload-session-1",
    status: "UPLOADING",
    assetId: null,
    finalKey: "models/session.glb",
    stagingKey: "uploads/sessions/upload-session-1/models/session.glb",
    kind: "MODEL",
    expiresAt: new Date("2026-08-05T00:00:00Z"),
    capabilityExpiresAt: new Date("2026-08-04T01:00:00Z"),
    startedValidatingAt: null,
    completedAt: null,
    cancelledAt: null,
    lastErrorCode: null,
    createdAt: new Date("2026-08-04T00:00:00Z"),
    updatedAt: new Date("2026-08-04T00:00:00Z"),
  }];

  const manifest = await buildAssetInventoryManifest({
    client,
    storage: storageFor(),
    publicFetch,
    runtimeBindings,
    expectedEnvironment: "local",
    referenceMap: new Map(),
  });

  assert.equal(manifest.sections.uploadSessions.length, 1);
  assert.equal(manifest.sections.uploadSessionFinalObjects[0].state, "PRESENT");
  const staged = manifest.sections.stagingObjects.find((item) => item.uploadSessionId === "upload-session-1");
  assert.equal(staged.state, "MISSING");
  assert.equal(manifest.sections.rowlessStagingObjects.some((item) => item.key === staged.key), false);
});

test("a pre-migration database still yields evidence but blocks approval", async () => {
  const client = clientFor([asset()]);
  client.assetUploadSession.findMany = async () => {
    const error = new Error("The table public.AssetUploadSession does not exist");
    error.code = "P2021";
    throw error;
  };

  const manifest = await buildAssetInventoryManifest({
    client,
    storage: storageFor(),
    publicFetch,
    runtimeBindings,
    expectedEnvironment: "local",
    referenceMap: new Map(),
  });

  assert.equal(manifest.complete, false);
  assert.deepEqual(manifest.sections.uploadSessions, []);
  assert.deepEqual(manifest.sections.uploadSessionFinalObjects, []);
  assert.ok(manifest.blockers.some((blocker) => blocker.code === "UPLOAD_SESSION_SCHEMA_UNAVAILABLE"));
  assert.doesNotMatch(JSON.stringify(manifest), /public\.AssetUploadSession/);
});

test("a Prisma client without the upload-session delegate blocks approval", async () => {
  const client = clientFor([asset()]);
  delete client.assetUploadSession;

  const manifest = await buildAssetInventoryManifest({
    client,
    storage: storageFor(),
    publicFetch,
    runtimeBindings,
    expectedEnvironment: "local",
    referenceMap: new Map(),
  });

  assert.equal(manifest.complete, false);
  assert.deepEqual(manifest.sections.uploadSessions, []);
  assert.ok(manifest.blockers.some((blocker) => blocker.code === "UPLOAD_SESSION_SCHEMA_UNAVAILABLE"));
});

test("usage projection drift and an inconclusive public probe block approval", async () => {
  const manifest = await buildAssetInventoryManifest({
    client: clientFor([asset()]),
    storage: storageFor(),
    referenceMap: new Map([["asset-1", [{ type: "PRODUCT_MODEL", id: "product-1" }]]]),
    publicFetch: async () => { throw new Error("network unavailable"); },
    runtimeBindings,
    expectedEnvironment: "local",
  });

  assert.equal(manifest.complete, false);
  assert.equal(manifest.sections.usageReconciliation.complete, false);
  assert.ok(manifest.blockers.some((blocker) => blocker.code === "ASSET_USAGE_RECONCILIATION_MISMATCH"));
  assert.ok(manifest.blockers.some((blocker) => blocker.code === "LIVE_PUBLIC_EVIDENCE_INCOMPLETE"));
  assert.equal(manifest.sections.publicEvidence[0].live.state, "UNKNOWN");
});

test("private/public or cached/live disagreement blocks a complete manifest", async () => {
  const manifest = await buildAssetInventoryManifest({
    client: clientFor([asset({ publicAvailability: "UNAVAILABLE" })]),
    storage: storageFor(),
    referenceMap: new Map(),
    publicFetch: async (_url, options) => new Response(null, {
      status: options.method === "HEAD" ? 200 : 206,
      headers: { etag: '"public-etag"' },
    }),
    runtimeBindings,
    expectedEnvironment: "local",
  });

  assert.equal(manifest.complete, false);
  assert.equal(manifest.sections.publicConsistency[0].classification, "REPAIR_REQUIRED");
  assert.ok(manifest.blockers.some((blocker) => blocker.code === "PUBLIC_PRIVATE_EVIDENCE_CONFLICT"));
});

test("public consistency binds size and ETag, not only object presence", async () => {
  const presentStorage = storageFor();
  presentStorage.inspect = async (key) => ({
    key,
    sizeBytes: 10,
    mimeType: "model/gltf-binary",
    etag: "origin-etag",
    checksum: null,
  });
  const manifest = await buildAssetInventoryManifest({
    client: clientFor([asset({ metadata: null, publicAvailability: "AVAILABLE", publicEtag: "stale-public-etag" })]),
    storage: presentStorage,
    referenceMap: new Map(),
    publicFetch: async (_url, options) => new Response(null, {
      status: options.method === "HEAD" ? 200 : 206,
      headers: options.method === "HEAD"
        ? { etag: '"different-public-etag"', "content-length": "10" }
        : { "content-range": "bytes 0-0/10" },
    }),
    runtimeBindings,
    expectedEnvironment: "local",
  });

  assert.equal(manifest.sections.publicConsistency[0].consistent, false);
  assert.equal(manifest.sections.publicConsistency[0].privateSizeBytes, 10);
  assert.equal(manifest.sections.publicConsistency[0].publicSizeBytes, 10);
  assert.ok(manifest.blockers.some((blocker) => blocker.code === "PUBLIC_PRIVATE_EVIDENCE_CONFLICT"));
});

test("weak public ETags are rejected as destructive byte identity", async () => {
  const presentStorage = storageFor();
  presentStorage.inspect = async (key) => ({
    key,
    sizeBytes: 10,
    mimeType: "model/gltf-binary",
    etag: "same-text",
    checksum: null,
  });
  const manifest = await buildAssetInventoryManifest({
    client: clientFor([asset({ metadata: null, publicAvailability: "AVAILABLE" })]),
    storage: presentStorage,
    referenceMap: new Map(),
    publicFetch: async (_url, options) => new Response(null, {
      status: options.method === "HEAD" ? 200 : 206,
      headers: options.method === "HEAD"
        ? { etag: 'W/"same-text"', "content-length": "10" }
        : { "content-range": "bytes 0-0/10" },
    }),
    runtimeBindings,
    expectedEnvironment: "local",
  });

  assert.equal(manifest.sections.publicEvidence[0].live.etag, null);
  assert.equal(manifest.sections.publicConsistency[0].consistent, false);
});

test("private inspection timeout aborts every request and preserves the concurrency bound", async () => {
  const assets = Array.from({ length: 9 }, (_, index) => asset({
    id: `asset-${index}`,
    key: `models/${index}.glb`,
    metadata: null,
  }));
  let active = 0;
  let maximumActive = 0;
  let aborted = 0;
  const storage = storageFor();
  storage.listObjectsPage = async () => ({ objects: [], nextCursor: null, complete: true });
  storage.inspect = (_key, { signal } = {}) => new Promise((_, reject) => {
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    signal.addEventListener("abort", () => {
      active -= 1;
      aborted += 1;
      const error = new Error("aborted");
      error.name = "AbortError";
      reject(error);
    }, { once: true });
  });

  const manifest = await buildAssetInventoryManifest({
    client: clientFor(assets),
    storage,
    referenceMap: new Map(),
    publicFetch,
    runtimeBindings,
    expectedEnvironment: "local",
    inventoryLimits: { privateInspectionTimeoutMs: 10 },
  });

  assert.equal(manifest.complete, false);
  assert.equal(aborted, 9);
  assert.equal(active, 0);
  assert.ok(maximumActive <= 8);
  assert.equal(manifest.sections.finalObjects.every((item) => item.state === "UNKNOWN"), true);
});
