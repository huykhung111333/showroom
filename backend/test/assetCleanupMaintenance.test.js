import assert from "node:assert/strict";
import test from "node:test";
import {
  assertAssetPresignsAllowed,
  attestAssetPresignLeaseDeployment,
  pruneExpiredAssetPresignLeases,
  withAssetPresignLease,
} from "../src/lib/assetCleanupMaintenance.js";

test("asset presigns are allowed only when no cleanup operation is running", async () => {
  await assert.doesNotReject(assertAssetPresignsAllowed({
    assetCleanupOperation: { findFirst: async () => null },
  }));
  await assert.rejects(
    assertAssetPresignsAllowed({
      assetCleanupOperation: { findFirst: async () => ({ manifestId: "manifest-1" }) },
    }),
    (error) => error.status === 503 && error.details?.code === "ASSET_MAINTENANCE_ACTIVE",
  );
});

test("deployment attestation anchors drain after the last approved signer revision", async () => {
  let stored;
  const tx = {
    $executeRaw: async () => {},
    assetCleanupOperation: { findFirst: async () => null },
    assetCleanupBarrier: { upsert: async ({ create }) => { stored = create; return create; } },
  };
  const result = await attestAssetPresignLeaseDeployment({
    $transaction: async (work) => work(tx),
  }, {
    environment: "staging",
    databaseFingerprint: `sha256:${"a".repeat(64)}`,
    backendRevision: "abcdef1234567",
    backendDeploymentEpoch: `sha256:${"d".repeat(64)}`,
    now: () => new Date("2026-08-09T00:00:00.000Z"),
  });
  assert.equal(result.backendRevision, "abcdef1234567");
  assert.equal(result.environment, "staging");
  assert.equal(result.backendDeploymentEpoch, `sha256:${"d".repeat(64)}`);
  assert.equal(result.attestedAt.toISOString(), "2026-08-09T00:00:00.000Z");
  assert.equal(result.notBefore.toISOString(), "2026-08-10T00:05:00.000Z");
  assert.deepEqual(result, stored);
});

test("lease retention deletes only old successfully persisted leases", async () => {
  let where;
  const result = await pruneExpiredAssetPresignLeases({
    assetPresignLease: {
      deleteMany: async (input) => { ({ where } = input); return { count: 3 }; },
    },
  }, { now: () => new Date("2026-08-04T00:00:00.000Z") });
  assert.equal(result.count, 3);
  assert.equal(where.outcome, "CAPABILITY_PERSISTED");
  assert.deepEqual(where.settledAt, { not: null });
  assert.ok(where.mayExpireAt.lte < new Date("2026-08-04T00:00:00.000Z"));
});

test("asset presigns fail closed when maintenance state is unavailable", async () => {
  await assert.rejects(
    assertAssetPresignsAllowed({}),
    (error) => error.status === 503 && error.details?.code === "ASSET_MAINTENANCE_STATE_UNAVAILABLE",
  );
});

test("a presign lease is durable before signing and settles only after capability persistence", async () => {
  const events = [];
  const tx = {
    $executeRaw: async () => { events.push("exclusive-lock"); },
    assetCleanupOperation: { findFirst: async () => { events.push("checked"); return null; } },
    assetPresignLease: { create: async () => { events.push("leased"); } },
  };
  const result = await withAssetPresignLease({
    $transaction: async (callback) => callback(tx),
    assetPresignLease: { updateMany: async () => { events.push("settled"); return { count: 1 }; } },
  }, { scope: "TEST_UPLOAD", maxTtlSeconds: 900 }, async () => {
    events.push("signed");
    return "ok";
  });
  assert.equal(result, "ok");
  assert.deepEqual(events, ["exclusive-lock", "checked", "leased", "signed", "settled"]);
});

test("a failed presign remains an unknown lease and preserves the caller's sanitized failure", async () => {
  const expected = new Error("provider-safe-error");
  const outcomes = [];
  const tx = {
    $executeRaw: async () => {},
    assetCleanupOperation: { findFirst: async () => null },
    assetPresignLease: { create: async () => {} },
  };
  await assert.rejects(
    withAssetPresignLease({
      $transaction: async (callback) => callback(tx),
      assetPresignLease: { updateMany: async ({ data }) => { outcomes.push(data.outcome); return { count: 1 }; } },
    }, { scope: "TEST_UPLOAD", maxTtlSeconds: 900 }, async () => { throw expected; }),
    (error) => error === expected,
  );
  assert.deepEqual(outcomes, ["UNKNOWN"]);
});

test("an active presign lease remains blocking even after its conservative deadline", async () => {
  const calls = [];
  const tx = {
    $executeRaw: async () => {},
    assetCleanupOperation: { findFirst: async () => null },
    assetPresignLease: { create: async ({ data }) => { calls.push(data); } },
  };
  let release;
  const callback = new Promise((resolve) => { release = resolve; });
  const permit = withAssetPresignLease({
    $transaction: async (work) => work(tx),
    assetPresignLease: { updateMany: async () => ({ count: 1 }) },
  }, { scope: "TEST_UPLOAD", maxTtlSeconds: 1, now: () => new Date(0) }, () => callback);

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.ok(calls[0].mayExpireAt instanceof Date);
  release("ok");
  assert.equal(await permit, "ok");
});
