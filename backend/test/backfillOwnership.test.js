import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await shutdownServer(server);
});

// The additive Phase 1 migration adds ownership columns with defaults that
// backfill every pre-existing row as shared/system-owned: organizationId is
// nullable (=> NULL), and Asset.visibility is NOT NULL DEFAULT 'SYSTEM'. These
// tests lock that invariant and prove existing data stays visible to Public.

test("existing assets are backfilled as SYSTEM/shared", async () => {
  const assets = await prisma.asset.findMany({
    select: { id: true, visibility: true, organizationId: true, deletedAt: true },
  });
  assert.ok(assets.length > 0, "seed should create assets");
  for (const asset of assets) {
    assert.equal(asset.visibility, "SYSTEM", `asset ${asset.id} must be SYSTEM`);
    assert.equal(asset.organizationId, null, `asset ${asset.id} must be unscoped`);
    assert.equal(asset.deletedAt, null, `asset ${asset.id} must not be soft-deleted`);
  }
});

test("existing products and showrooms are backfilled as system-owned", async () => {
  const products = await prisma.product.findMany({
    select: { id: true, organizationId: true, deletedAt: true },
  });
  assert.ok(products.length > 0, "seed should create products");
  for (const product of products) {
    assert.equal(product.organizationId, null, `product ${product.id} must be unscoped`);
    assert.equal(product.deletedAt, null, `product ${product.id} must not be soft-deleted`);
  }

  const showrooms = await prisma.showroom.findMany({
    select: { id: true, organizationId: true, deletedAt: true },
  });
  for (const showroom of showrooms) {
    assert.equal(showroom.organizationId, null, `showroom ${showroom.id} must be unscoped`);
    assert.equal(showroom.deletedAt, null, `showroom ${showroom.id} must not be soft-deleted`);
  }
});

test("public catalog still lists system-owned published products", async () => {
  const response = await fetch(`${apiBaseUrl}/products`);
  assert.equal(response.status, 200);
  const products = await response.json();
  const ids = products.data.map((product) => product.id);
  assert.ok(ids.includes("chair"), "published chair must remain public");
  assert.ok(ids.includes("table"), "published table must remain public");
});
