import assert from "node:assert/strict";
import test from "node:test";

import { isValidTourRuntimeMode, recordTourRuntimeMode, getTourRuntimeModeCounts } from "../src/lib/tourRuntimeModeCounts.js";

function fakeClient(rows = []) {
  const calls = [];
  return {
    tourRuntimeModeCount: {
      upsert: async (args) => {
        calls.push(args);
        return args;
      },
      findMany: async () => rows,
    },
    calls,
  };
}

test("isValidTourRuntimeMode accepts only the three known runtime paths", () => {
  assert.equal(isValidTourRuntimeMode("new"), true);
  assert.equal(isValidTourRuntimeMode("legacy-adapter"), true);
  assert.equal(isValidTourRuntimeMode("legacy"), true);
  assert.equal(isValidTourRuntimeMode("legacy-old-thing"), false);
  assert.equal(isValidTourRuntimeMode(""), false);
  assert.equal(isValidTourRuntimeMode(null), false);
  assert.equal(isValidTourRuntimeMode(undefined), false);
});

test("recordTourRuntimeMode upserts a count-only aggregate keyed by product and mode", async () => {
  const client = fakeClient();
  await recordTourRuntimeMode("p-1", "new", client);
  assert.equal(client.calls.length, 1);
  assert.deepEqual(client.calls[0].where, { productId_mode: { productId: "p-1", mode: "new" } });
  assert.deepEqual(client.calls[0].create, { productId: "p-1", mode: "new", count: 1 });
  assert.deepEqual(client.calls[0].update, { count: { increment: 1 } });
});

test("getTourRuntimeModeCounts returns a mode-keyed object", async () => {
  const client = fakeClient([
    { productId: "p-1", mode: "new", count: 5 },
    { productId: "p-1", mode: "legacy", count: 1 },
  ]);
  const counts = await getTourRuntimeModeCounts("p-1", client);
  assert.deepEqual(counts, { new: 5, legacy: 1 });
});
