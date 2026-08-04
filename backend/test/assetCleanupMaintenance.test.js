import assert from "node:assert/strict";
import test from "node:test";
import {
  assertAssetPresignsAllowed,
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
