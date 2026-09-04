import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
const adminHeaders = { "x-admin-api-key": process.env.ADMIN_API_KEY };
const productIds = [];

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await shutdownServer(server);
});

function admin(path, options = {}) {
  return fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: { ...adminHeaders, ...options.headers },
  });
}

async function createProduct(name) {
  const id = `plr-${randomUUID()}`;
  await prisma.product.create({ data: { id, name, modelUrl: `models/${id}.glb` } });
  productIds.push(id);
  return id;
}

test("admin products list: q searches name and id", async () => {
  const suffix = randomUUID();
  const id = await createProduct(`Searchable-${suffix}`);

  const byName = await (await admin(`/admin/products?q=${suffix}&limit=10`)).json();
  assert.deepEqual(byName.data.map((p) => p.id), [id]);

  const byId = await (await admin(`/admin/products?q=${id}&limit=10`)).json();
  assert.deepEqual(byId.data.map((p) => p.id), [id]);
});

test("admin products list: searches and returns the draft metadata projection", async () => {
  const id = `plr-draft-${randomUUID()}`;
  const draftName = `Unpublished name ${randomUUID()}`;
  await prisma.product.create({ data: { id, name: "Published name", description: "Published description", modelUrl: `models/${id}.glb` } });
  await prisma.productDraft.create({
    data: {
      productId: id,
      configSnapshot: { name: draftName, description: "Draft description" },
      listName: draftName,
      listDescription: "Draft description",
      revision: 4,
    },
  });
  productIds.push(id);

  const response = await admin(`/admin/products?q=${encodeURIComponent(draftName)}&limit=10`);
  assert.equal(response.status, 200);
  const [product] = (await response.json()).data;
  assert.equal(product.id, id);
  assert.equal(product.name, draftName);
  assert.equal(product.description, "Draft description");
  assert.equal(product.draftRevision, 4);
  assert.equal(product.canWrite, true);
  assert.equal(product.canPublish, true);
});

test("admin products list: sorts by an allowlisted column in either direction", async () => {
  const suffix = randomUUID();
  const names = [`Zeta-${suffix}`, `Alpha-${suffix}`, `Mike-${suffix}`];
  for (const name of names) await createProduct(name);

  const asc = await (await admin(`/admin/products?q=${suffix}&sort=name&order=asc&limit=10`)).json();
  assert.deepEqual(asc.data.map((p) => p.name), [`Alpha-${suffix}`, `Mike-${suffix}`, `Zeta-${suffix}`]);

  const desc = await (await admin(`/admin/products?q=${suffix}&sort=name&order=desc&limit=10`)).json();
  assert.deepEqual(desc.data.map((p) => p.name), [`Zeta-${suffix}`, `Mike-${suffix}`, `Alpha-${suffix}`]);
});

test("admin products list: falls back to createdAt desc for an unknown sort field", async () => {
  const res = await admin(`/admin/products?sort=${encodeURIComponent("maliciousColumn;DROP TABLE")}&order=asc&limit=1`);
  assert.equal(res.status, 200);
});

test("admin products list: rejects an invalid status filter", async () => {
  const res = await admin("/admin/products?status=not-a-product-status&limit=1");
  assert.equal(res.status, 400);
});

test("admin product quick edit creates a legacy draft only at revision zero", async () => {
  const id = `plr-legacy-${randomUUID()}`;
  await prisma.product.create({ data: { id, name: "Legacy product", modelUrl: `models/${id}.glb` } });
  productIds.push(id);

  const first = await admin(`/admin/products/${id}/draft`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ config: { name: "First draft name" }, baseRevision: 0 }),
  });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).revision, 1);

  const stale = await admin(`/admin/products/${id}/draft`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ config: { name: "Concurrent first draft" }, baseRevision: 0 }),
  });
  assert.equal(stale.status, 409);
  const draft = await prisma.productDraft.findUniqueOrThrow({ where: { productId: id } });
  assert.equal(draft.configSnapshot.name, "First draft name");
});

test("admin products list: pagination stays stable across offset pages when every row ties on the sort column", async () => {
  const suffix = randomUUID();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await createProduct(`TieProduct-${suffix}-${i}`));

  // All 5 share status=DRAFT (the default), so sorting by status alone ties
  // completely — without an id tie-breaker, offset pages could repeat or skip
  // rows relative to a single full-order fetch.
  const fullRes = await admin(`/admin/products?q=${suffix}&sort=status&order=asc&limit=100&offset=0`);
  const full = (await fullRes.json()).data.map((p) => p.id);
  assert.equal(full.length, 5);
  assert.deepEqual(new Set(full), new Set(ids));

  const page1 = (await (await admin(`/admin/products?q=${suffix}&sort=status&order=asc&limit=3&offset=0`)).json()).data.map((p) => p.id);
  const page2 = (await (await admin(`/admin/products?q=${suffix}&sort=status&order=asc&limit=3&offset=3`)).json()).data.map((p) => p.id);
  assert.deepEqual([...page1, ...page2], full, "offset pages must exactly partition the single full-order fetch");
});

test("admin products list: always returns the paginated envelope when limit and offset are omitted", async () => {
  const suffix = randomUUID();
  await createProduct(`Legacy-${suffix}`);
  const res = await admin(`/admin/products?q=${suffix}`);
  const body = await res.json();
  assert.equal(Array.isArray(body), false);
  assert.ok(Array.isArray(body.data));
  assert.equal(typeof body.total, "number");
  assert.equal(typeof body.limit, "number");
  assert.equal(typeof body.offset, "number");
});

test("admin products list requires an admin key", async () => {
  const res = await fetch(`${apiBaseUrl}/admin/products`);
  assert.equal(res.status, 401);
});
