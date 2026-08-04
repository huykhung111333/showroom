import assert from "node:assert/strict";
import { test } from "node:test";
import { scanStoragePrefix } from "../src/lib/assetStorageInventory.js";

function providerWithPages(pages) {
  const calls = [];
  return {
    calls,
    async listObjectsPage(prefix, options) {
      calls.push({ prefix, ...options });
      return pages.shift();
    },
  };
}

test("scanStoragePrefix follows cursors and returns a complete deterministic inventory", async () => {
  const provider = providerWithPages([
    {
      objects: [{ key: "uploads/b.glb", size: 20 }, { key: "uploads/a.glb", size: 10 }],
      nextCursor: "cursor-2",
      complete: false,
    },
    {
      objects: [{ key: "uploads/c.glb", size: 30 }],
      nextCursor: null,
      complete: true,
    },
  ]);

  const result = await scanStoragePrefix({
    provider,
    prefix: "uploads/",
    limits: { maxObjects: 10, maxPages: 5, maxBytes: 100, maxElapsedMs: 10_000, pageSize: 2 },
  });

  assert.equal(result.complete, true);
  assert.equal(result.incompleteReason, null);
  assert.equal(result.nextCursor, null);
  assert.equal(result.pages, 2);
  assert.equal(result.totalBytes, 60);
  assert.deepEqual(result.objects.map((object) => object.key), [
    "uploads/a.glb",
    "uploads/b.glb",
    "uploads/c.glb",
  ]);
  assert.equal(provider.calls[1].cursor, "cursor-2");
});

test("scanStoragePrefix stops at the page/object ceiling and preserves the resume cursor", async () => {
  const provider = providerWithPages([
    {
      objects: [{ key: "uploads/a.glb", size: 10 }, { key: "uploads/b.glb", size: 10 }],
      nextCursor: "cursor-2",
      complete: false,
    },
  ]);

  const result = await scanStoragePrefix({
    provider,
    prefix: "uploads/",
    limits: { maxObjects: 2, maxPages: 1, maxBytes: 100, maxElapsedMs: 10_000, pageSize: 100 },
  });

  assert.equal(provider.calls[0].maxKeys, 2, "page request must not exceed remaining object capacity");
  assert.equal(result.complete, false);
  assert.equal(result.incompleteReason, "OBJECT_LIMIT");
  assert.equal(result.nextCursor, "cursor-2");
  assert.equal(result.objects.length, 2);
});

test("scanStoragePrefix does not retain a page that would exceed the byte ceiling", async () => {
  const provider = providerWithPages([
    {
      objects: [{ key: "uploads/large.glb", size: 101 }],
      nextCursor: "cursor-after-large",
      complete: false,
    },
  ]);

  const result = await scanStoragePrefix({
    provider,
    prefix: "uploads/",
    cursor: "cursor-before-large",
    limits: { maxObjects: 5, maxPages: 5, maxBytes: 100, maxElapsedMs: 10_000, pageSize: 5 },
  });

  assert.equal(result.complete, false);
  assert.equal(result.incompleteReason, "BYTE_LIMIT");
  assert.equal(result.nextCursor, "cursor-before-large");
  assert.deepEqual(result.objects, []);
  assert.equal(result.totalBytes, 0);
});

test("scanStoragePrefix fails closed when a truncated provider page has no cursor", async () => {
  const provider = providerWithPages([
    { objects: [{ key: "uploads/a.glb", size: 1 }], nextCursor: null, complete: false },
  ]);

  const result = await scanStoragePrefix({ provider, prefix: "uploads/" });

  assert.equal(result.complete, false);
  assert.equal(result.incompleteReason, "PROVIDER_CURSOR_MISSING");
  assert.equal(result.nextCursor, null);
});

test("scanStoragePrefix rejects unsafe prefixes and unbounded limits", async () => {
  const provider = providerWithPages([]);
  await assert.rejects(() => scanStoragePrefix({ provider, prefix: "../" }), /prefix/i);
  await assert.rejects(
    () => scanStoragePrefix({ provider, prefix: "uploads/", limits: { maxObjects: Number.MAX_SAFE_INTEGER } }),
    /maxObjects/i,
  );
});
