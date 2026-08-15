import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACTIVE_DERIVATIVE_RECIPE_VERSION,
  DERIVATIVE_QUALITY_TIERS,
  buildDerivativeOutputKey,
  claimNextAssetDerivativeJob,
  createAssetDerivativeArtifact,
  enqueueAssetDerivativeJobs,
  heartbeatAssetDerivativeJob,
  markAssetDerivativeJobFailed,
  markAssetDerivativeJobReady,
  reclaimExpiredAssetDerivativeJobs,
  resolveSourceFingerprint,
  sanitizeDerivativeError,
} from "../src/lib/assetDerivativeService.js";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

test("source fingerprint requires an authoritative SHA-256 and never treats an ETag as one", () => {
  assert.equal(resolveSourceFingerprint({ contentSha256: SHA_A }), SHA_A);
  assert.throws(
    () => resolveSourceFingerprint({ checksum: "etag-looking-value", metadata: { etag: "etag" } }),
    (error) => error.status === 409 && error.details?.code === "ASSET_SHA256_REQUIRED",
  );
  assert.throws(
    () => resolveSourceFingerprint({ contentSha256: "not-a-sha" }),
    (error) => error.status === 409 && error.details?.code === "ASSET_SHA256_REQUIRED",
  );
});

test("derivative output keys are content-addressed, versioned, and safe relative paths", () => {
  assert.equal(
    buildDerivativeOutputKey({
      sourceAssetId: "asset_123",
      tier: "BALANCED",
      recipeVersion: 1,
      sourceFingerprint: SHA_A,
      outputSha256: SHA_B,
    }),
    `models/derived/asset_123/balanced-r1-${SHA_A.slice(0, 12)}-${SHA_B.slice(0, 12)}-v1.glb`,
  );
  assert.throws(() => buildDerivativeOutputKey({
    sourceAssetId: "../unsafe",
    tier: "BALANCED",
    recipeVersion: 1,
    sourceFingerprint: SHA_A,
    outputSha256: SHA_B,
  }));
});

test("enqueue creates both V1 tiers idempotently for a READY model", async () => {
  const calls = [];
  const client = {
    assetDerivativeJob: {
      async upsert(args) {
        calls.push(args);
        return { id: `job-${calls.length}`, ...args.create };
      },
    },
  };

  const jobs = await enqueueAssetDerivativeJobs({
    sourceAsset: {
      id: "asset-1",
      kind: "MODEL",
      status: "READY",
      contentSha256: SHA_A,
    },
    requestedBy: "user-1",
    client,
  });

  assert.deepEqual(DERIVATIVE_QUALITY_TIERS, ["BALANCED", "CONSTRAINED"]);
  assert.equal(ACTIVE_DERIVATIVE_RECIPE_VERSION, 1);
  assert.equal(jobs.length, 2);
  assert.deepEqual(calls.map((call) => call.create.tier), DERIVATIVE_QUALITY_TIERS);
  assert.ok(calls.every((call) => call.create.sourceFingerprint === SHA_A));
  assert.ok(calls.every((call) => call.update.status === undefined));
});

test("derivative errors expose bounded codes and sanitized messages", () => {
  const result = sanitizeDerivativeError({
    code: "x".repeat(200),
    message: `failed https://signed.example/secret?token=value ${"y".repeat(400)}`,
  });
  assert.equal(result.code.length, 100);
  assert.equal(result.message.length <= 300, true);
  assert.equal(result.message.includes("https://"), false);
  assert.equal(result.message.includes("token=value"), false);
});

test("claim uses compare-and-set and issues a bounded lease with a unique fencing token", async () => {
  const state = {
    id: "job-1",
    status: "PENDING",
    attemptCount: 0,
    maxAttempts: 3,
    claimToken: null,
    nextAttemptAt: new Date("2026-08-09T00:00:00Z"),
  };
  const client = {
    assetDerivativeJob: {
      findFirst: async () => ({ ...state }),
      async updateMany({ where, data }) {
        assert.equal(where.status, "PENDING");
        assert.equal(where.attemptCount, 0);
        Object.assign(state, data, { attemptCount: state.attemptCount + 1 });
        return { count: 1 };
      },
      findUnique: async () => ({ ...state }),
    },
  };
  const now = new Date("2026-08-09T01:00:00Z");
  const job = await claimNextAssetDerivativeJob({ client, now: () => now, leaseMs: 60_000 });
  assert.equal(job.status, "PROCESSING");
  assert.equal(job.attemptCount, 1);
  assert.match(job.claimToken, /^[0-9a-f-]{36}$/);
  assert.equal(job.leaseExpiresAt.toISOString(), "2026-08-09T01:01:00.000Z");
});

test("heartbeat and completion reject stale claim tokens", async () => {
  let assetTouched = false;
  const client = {
    assetDerivativeJob: {
      updateMany: async ({ where }) => ({ count: where.claimToken === "current-token" ? 1 : 0 }),
      findUnique: async () => null,
    },
    asset: {
      updateMany: async () => {
        assetTouched = true;
        return { count: 1 };
      },
    },
    async $transaction(callback) { return callback(this); },
  };
  const now = new Date("2026-08-09T01:00:00Z");
  assert.equal(await heartbeatAssetDerivativeJob({
    jobId: "job-1",
    claimToken: "stale-token",
    client,
    now: () => now,
    leaseMs: 60_000,
  }), false);
  assert.equal(await markAssetDerivativeJobReady({
    jobId: "job-1",
    claimToken: "stale-token",
    outputAssetId: "output-1",
    client,
    now: () => now,
  }), false);
  assert.equal(assetTouched, false);
});

test("artifact creation atomically fences the claim and stores non-pickable provenance", async () => {
  let createdData;
  const client = {
    assetDerivativeJob: {
      updateMany: async ({ where }) => ({ count: where.claimToken === "current-token" ? 1 : 0 }),
      findUnique: async () => ({
        id: "job-1",
        tier: "BALANCED",
        recipeVersion: 1,
        sourceFingerprint: SHA_A,
        sourceAsset: {
          visibility: "ORGANIZATION",
          organizationId: "org-1",
          createdByUserId: "user-1",
        },
      }),
    },
    asset: {
      findUnique: async () => null,
      async create({ data }) {
        createdData = data;
        return { id: "output-1", ...data };
      },
    },
    async $transaction(callback) { return callback(this); },
  };

  const artifact = await createAssetDerivativeArtifact({
    jobId: "job-1",
    claimToken: "current-token",
    artifact: {
      key: `models/derived/asset-1/balanced-r1-${SHA_A.slice(0, 12)}-${SHA_B.slice(0, 12)}-v1.glb`,
      sizeBytes: 1234,
      contentSha256: SHA_B,
      metadata: { derivative: { recipeVersion: 1 } },
    },
    client,
    now: () => new Date("2026-08-09T01:00:00Z"),
    leaseMs: 60_000,
  });

  assert.equal(artifact.id, "output-1");
  assert.equal(createdData.status, "PENDING");
  assert.equal(createdData.derivativeJobId, "job-1");
  assert.equal(createdData.organizationId, "org-1");
  assert.equal(createdData.contentSha256, SHA_B);
});

test("retryable failure clears the claim and schedules bounded exponential backoff", async () => {
  let update;
  const client = {
    assetDerivativeJob: {
      findUnique: async () => ({
        id: "job-1",
        status: "PROCESSING",
        claimToken: "current-token",
        attemptCount: 2,
        maxAttempts: 3,
        leaseExpiresAt: new Date("2026-08-09T01:01:00Z"),
      }),
      async updateMany(args) { update = args; return { count: 1 }; },
    },
  };
  const now = new Date("2026-08-09T01:00:00Z");
  assert.deepEqual(await markAssetDerivativeJobFailed({
    jobId: "job-1",
    claimToken: "current-token",
    error: { code: "TRANSFORM_TIMEOUT", message: "timed out" },
    retryable: true,
    client,
    now: () => now,
  }), { updated: true, status: "PENDING" });
  assert.equal(update.data.status, "PENDING");
  assert.equal(update.data.claimToken, null);
  assert.ok(update.data.nextAttemptAt > now);
});

test("failure transition is rejected after the worker lease expires", async () => {
  let updated = false;
  const client = {
    assetDerivativeJob: {
      findUnique: async () => ({
        id: "job-1",
        status: "PROCESSING",
        claimToken: "stale-token",
        attemptCount: 1,
        maxAttempts: 3,
        leaseExpiresAt: new Date("2026-08-09T00:59:59Z"),
      }),
      async updateMany() { updated = true; return { count: 1 }; },
    },
  };
  const result = await markAssetDerivativeJobFailed({
    jobId: "job-1",
    claimToken: "stale-token",
    error: new Error("late failure"),
    client,
    now: () => new Date("2026-08-09T01:00:00Z"),
  });
  assert.deepEqual(result, { updated: false, status: null });
  assert.equal(updated, false);
});

test("watchdog reclaims only the exact expired claim and preserves late-attempt fencing", async () => {
  const updates = [];
  const client = {
    assetDerivativeJob: {
      findMany: async () => [{
        id: "job-1",
        claimToken: "expired-token",
        attemptCount: 1,
        maxAttempts: 3,
        leaseExpiresAt: new Date("2026-08-09T00:59:00Z"),
      }],
      async updateMany(args) { updates.push(args); return { count: 1 }; },
    },
  };
  const result = await reclaimExpiredAssetDerivativeJobs({
    client,
    now: () => new Date("2026-08-09T01:00:00Z"),
    limit: 10,
  });
  assert.deepEqual(result, { inspected: 1, reclaimed: 1, failed: 0 });
  assert.equal(updates[0].where.claimToken, "expired-token");
  assert.equal(updates[0].data.status, "PENDING");
  assert.equal(updates[0].data.claimToken, null);
});
