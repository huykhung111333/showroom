import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { PromoteError, promoteAll } from "../src/admin/editor/promoteLocalAssetHelpers.js";

function makeLocalAsset(id) {
  return { id, name: `${id}.png`, blob: { size: 128 } };
}

function makeItem(id, shouldFail = false) {
  return { localAsset: makeLocalAsset(id), _shouldFail: shouldFail };
}

// Fake promoteFn that immediately resolves or rejects based on _shouldFail
function fakeFn(failAssetId = "a-fail") {
  return (item) =>
    item._shouldFail
      ? Promise.reject(new PromoteError("ASSET_NOT_READY", "fail", { assetId: failAssetId }))
      : Promise.resolve({ id: "a1", kind: "IMAGE", status: "READY", publicUrl: `https://assets.example/${item.localAsset.id}` });
}

describe("PromoteError", () => {
  it("carries code and context", () => {
    const err = new PromoteError("ASSET_NOT_READY", "msg", { assetId: "a1" });
    assert.equal(err.code, "ASSET_NOT_READY");
    assert.equal(err.context.assetId, "a1");
    assert.ok(err instanceof Error);
    assert.equal(err.name, "PromoteError");
  });

  it("defaults context to empty object", () => {
    const err = new PromoteError("X", "msg");
    assert.deepEqual(err.context, {});
  });
});

describe("promoteAll", () => {
  it("returns empty array for empty input", async () => {
    const results = await promoteAll([], fakeFn());
    assert.deepEqual(results, []);
  });

  it("resolves results at correct indices", async () => {
    const items = [makeItem("a"), makeItem("b"), makeItem("c")];
    const results = await promoteAll(items, fakeFn(), { concurrency: 2 });
    assert.equal(results.length, 3);
    assert.equal(results[0].localId, "a");
    assert.equal(results[1].localId, "b");
    assert.equal(results[2].localId, "c");
    for (const r of results) assert.ok(!r.error, "expected no errors");
  });

  it("captures errors without rejecting, populates error and assetId fields (resumable-retry context)", async () => {
    const items = [makeItem("a"), makeItem("b", true), makeItem("c")];
    const results = await promoteAll(items, fakeFn("retry-asset"), { concurrency: 2 });

    assert.equal(results.length, 3);
    assert.ok(!results[0].error);
    assert.ok(results[1].error instanceof PromoteError);
    assert.equal(results[1].assetId, "retry-asset");
    assert.ok(!results[2].error);
  });

  it("processes all items even if all fail", async () => {
    const items = [makeItem("x", true), makeItem("y", true)];
    const results = await promoteAll(items, fakeFn(), { concurrency: 1 });
    assert.equal(results.length, 2);
    assert.ok(results[0].error);
    assert.ok(results[1].error);
  });

  it("respects concurrency: processes with concurrency 1 sequentially", async () => {
    const order = [];
    const items = [makeItem("p"), makeItem("q"), makeItem("r")];
    const fn = (item) => {
      order.push(item.localAsset.id);
      return Promise.resolve({ id: "a", kind: "IMAGE", status: "READY", publicUrl: "https://assets.example/x" });
    };
    await promoteAll(items, fn, { concurrency: 1 });
    assert.deepEqual(order, ["p", "q", "r"]);
  });
});
