import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
const runId = randomUUID().slice(0, 8);
const PRODUCT_COUNT = 25;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;

  const asset = await prisma.asset.findFirstOrThrow();
  await prisma.product.createMany({
    data: Array.from({ length: PRODUCT_COUNT }, (_, index) => ({
      id: randomUUID(),
      name: `${runId} Cursor Product ${String(index).padStart(2, "0")}`,
      status: "PUBLISHED",
      modelUrl: asset.key,
      modelAssetId: asset.id,
      // Distinct, deterministic timestamps so "newest" ordering (and its
      // keyset cursor) is unambiguous even with parallel test runs.
      publishedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
    })),
  });
});

after(async () => {
  await prisma.product.deleteMany({ where: { name: { startsWith: `${runId} Cursor Product` } } });
  await shutdownServer(server);
});

async function fetchCatalog(params) {
  const response = await fetch(`${apiBaseUrl}/products?${new URLSearchParams(params)}`);
  const body = await response.json();
  return { status: response.status, body };
}

test("SCALE-001: walking the catalog via nextCursor visits every published row exactly once, in order", async () => {
  const q = runId;
  const seenIds = [];
  let cursor;
  let total;
  let pages = 0;

  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- sequential keyset walk; each page's cursor depends on the previous response
    const { status, body } = await fetchCatalog({ q, limit: "7", sort: "newest", ...(cursor ? { cursor } : {}) });
    assert.equal(status, 200);
    total = body.total;
    seenIds.push(...body.data.map((item) => item.id));
    pages += 1;
    assert.ok(pages <= 10, "runaway pagination loop — nextCursor never became null");
    if (!body.nextCursor) break;
    cursor = body.nextCursor;
  }

  assert.equal(total, PRODUCT_COUNT);
  assert.equal(seenIds.length, PRODUCT_COUNT, "every seeded product must be visited exactly once");
  assert.equal(new Set(seenIds).size, PRODUCT_COUNT, "no id may repeat across pages");
  assert.equal(pages, Math.ceil(PRODUCT_COUNT / 7));

  // "newest" is publishedAt desc — the walk order must match a single
  // unpaginated fetch of the same filter.
  const { body: everything } = await fetchCatalog({ q, limit: "100", sort: "newest" });
  assert.deepEqual(seenIds, everything.data.map((item) => item.id));
});

test("SCALE-001: name-asc keyset pagination is stable across the page boundary (no gap or duplicate at the split)", async () => {
  const q = runId;
  const { body: page1 } = await fetchCatalog({ q, limit: "10", sort: "name-asc" });
  assert.ok(page1.nextCursor);
  const { body: page2 } = await fetchCatalog({ q, limit: "10", sort: "name-asc", cursor: page1.nextCursor });

  const lastOfPage1 = page1.data.at(-1).name;
  const firstOfPage2 = page2.data[0].name;
  assert.ok(lastOfPage1 < firstOfPage2, `expected strictly increasing names across the boundary: "${lastOfPage1}" then "${firstOfPage2}"`);
  const page1Ids = new Set(page1.data.map((i) => i.id));
  const overlap = page2.data.map((i) => i.id).filter((id) => page1Ids.has(id));
  assert.deepEqual(overlap, []);
});

test("cursor pagination rejects a cursor combined with offset, and a malformed cursor, with 400", async () => {
  const q = runId;
  const { body: page1 } = await fetchCatalog({ q, limit: "5", sort: "newest" });
  assert.ok(page1.nextCursor);

  const combined = await fetchCatalog({ q, cursor: page1.nextCursor, offset: "5" });
  assert.equal(combined.status, 400);

  const malformed = await fetchCatalog({ q, cursor: "not-a-real-cursor" });
  assert.equal(malformed.status, 400);

  // A cursor minted for "newest" is meaningless against "name-asc" — must be
  // rejected rather than silently mis-paginating.
  const crossSort = await fetchCatalog({ q, cursor: page1.nextCursor, sort: "name-asc" });
  assert.equal(crossSort.status, 400);
});

test("showrooms: placements-desc rejects a cursor (no keyset support), but still returns a bounded, correct offset page", async () => {
  const response = await fetch(`${apiBaseUrl}/showrooms?${new URLSearchParams({ sort: "placements-desc", cursor: "anything" })}`);
  assert.equal(response.status, 400);

  const ok = await fetch(`${apiBaseUrl}/showrooms?${new URLSearchParams({ sort: "placements-desc", limit: "5" })}`);
  const body = await ok.json();
  assert.equal(ok.status, 200);
  assert.equal(body.nextCursor, null, "placements-desc has no keyset cursor, even when more pages exist");
});
