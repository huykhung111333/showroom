import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
let showroomBaseUrl;
let publicBaseUrl;

// Tracked IDs for cleanup
const createdShowroomIds = [];
const createdTemplateIds = [];
const createdProductIds = [];
const createdAssetIds = [];

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
  showroomBaseUrl = `${apiBaseUrl}/admin/showrooms`;
  publicBaseUrl = `${apiBaseUrl}/showrooms`;
});

after(async () => {
  // Clean up in dependency order; filter undefined to guard against failed-create tests
  const showroomIds = createdShowroomIds.filter(Boolean);
  const templateIds = createdTemplateIds.filter(Boolean);
  const productIds = createdProductIds.filter(Boolean);
  if (showroomIds.length > 0) {
    await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
  }
  if (templateIds.length > 0) {
    await prisma.roomTemplate.deleteMany({ where: { id: { in: templateIds } } });
  }
  if (productIds.length > 0) {
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  }
  if (createdAssetIds.length > 0) {
    await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
  }
  await shutdownServer(server);
});

// ─── Request helpers ──────────────────────────────────────────────────────────

function adminHeaders(extra = {}) {
  return { "x-admin-api-key": process.env.ADMIN_API_KEY, ...extra };
}

async function req(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
}

async function adminReq(path, options = {}) {
  return req(`${showroomBaseUrl}${path}`, {
    ...options,
    headers: { ...adminHeaders(), ...options.headers },
  });
}

async function publicReq(path, options = {}) {
  return req(`${publicBaseUrl}${path}`, options);
}

async function templateReq(path, options = {}) {
  return req(`${apiBaseUrl}/admin/room-templates${path}`, {
    ...options,
    headers: { ...adminHeaders(), ...options.headers },
  });
}

// ─── Seed helper: create a product for placement tests ────────────────────────

async function seedProduct(suffix) {
  const id = `test-showroom-product-${suffix}`;
  const modelAsset = await prisma.asset.findUnique({ where: { key: "models/product.glb" } });
  await prisma.product.upsert({
    where: { id },
    create: {
      id,
      name: `Test Product ${suffix}`,
      modelUrl: "models/product.glb",
      modelAssetId: modelAsset?.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
    update: {},
  });
  createdProductIds.push(id);
  return id;
}

// ─── Create / Read ────────────────────────────────────────────────────────────

test("creates a showroom and returns it with DRAFT status", async () => {
  const { response, body } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Test Showroom A" }),
  });
  assert.equal(response.status, 201);
  assert.equal(body.status, "DRAFT");
  assert.equal(body.name, "Test Showroom A");
  assert.ok(body.id);
  createdShowroomIds.push(body.id);
});

test("returns 400 for showroom create with missing name", async () => {
  const { response, body } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ description: "No name" }),
  });
  assert.equal(response.status, 400);
  assert.ok(body.details);
});

test("admin list returns all showrooms with pagination metadata", async () => {
  const { response, body } = await adminReq("");
  assert.equal(response.status, 200);
  assert.ok(Array.isArray(body.data));
  assert.equal(typeof body.total, "number");
  assert.equal(typeof body.limit, "number");
  assert.equal(typeof body.offset, "number");
});

test("admin list filters by status", async () => {
  const suffix = randomUUID();
  const { body: created } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: `Filter Test ${suffix}` }),
  });
  createdShowroomIds.push(created.id);

  const { body } = await adminReq("?status=DRAFT");
  assert.ok(body.data.some((s) => s.id === created.id));
});

test("admin detail returns full showroom with products and draft relation", async () => {
  const { body: created } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Detail Test" }),
  });
  createdShowroomIds.push(created.id);

  const { response, body } = await adminReq(`/${created.id}`);
  assert.equal(response.status, 200);
  assert.equal(body.id, created.id);
  assert.ok(Array.isArray(body.products));
  assert.equal(body.draft, null);
});

test("updates showroom name and description", async () => {
  const { body: created } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Update Test" }),
  });
  createdShowroomIds.push(created.id);

  const { response, body } = await adminReq(`/${created.id}`, {
    method: "PATCH",
    body: JSON.stringify({ name: "Updated Name", description: "New desc" }),
  });
  assert.equal(response.status, 200);
  assert.equal(body.name, "Updated Name");
  assert.equal(body.description, "New desc");
});

test("deletes a DRAFT showroom", async () => {
  const { body: created } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Delete Test" }),
  });

  const { response } = await adminReq(`/${created.id}`, { method: "DELETE" });
  assert.equal(response.status, 204);

  const { response: checkRes } = await adminReq(`/${created.id}`);
  assert.equal(checkRes.status, 404);
});

// ─── Placement (instanceLabel) ─────────────────────────────────────────────

test("creates a placement with canonical instanceLabel", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Placement Test" }),
  });
  createdShowroomIds.push(showroom.id);

  const { response, body } = await adminReq(`/${showroom.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      instanceLabel: "Chair (1)",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });
  assert.equal(response.status, 201);
  assert.equal(body.instanceLabel, "Chair (1)");
  assert.ok(body.id);
});

test("rejects placement creation with `label` field (wrong property name)", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Label Reject Test" }),
  });
  createdShowroomIds.push(showroom.id);

  const { response, body } = await adminReq(`/${showroom.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      label: "Wrong field name",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });
  assert.equal(response.status, 400);
  assert.ok(body.details);
});

test("updates placement instanceLabel", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Update Label Test" }),
  });
  createdShowroomIds.push(showroom.id);

  const { body: placement } = await adminReq(`/${showroom.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });

  const { response, body: updated } = await adminReq(
    `/${showroom.id}/products/${placement.id}`,
    {
      method: "PATCH",
      body: JSON.stringify({ instanceLabel: "Chair (2)" }),
    },
  );
  assert.equal(response.status, 200);
  assert.equal(updated.instanceLabel, "Chair (2)");
});

test("deletes a placement", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Delete Placement Test" }),
  });
  createdShowroomIds.push(showroom.id);

  const { body: placement } = await adminReq(`/${showroom.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });

  const { response } = await adminReq(`/${showroom.id}/products/${placement.id}`, {
    method: "DELETE",
  });
  assert.equal(response.status, 204);
});

// ─── Lifecycle transitions ────────────────────────────────────────────────────

test("complete snapshot save atomically replaces DRAFT fields and placements", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Snapshot Save Test" }),
  });
  createdShowroomIds.push(showroom.id);

  const { response, body } = await adminReq(`/${showroom.id}/snapshot`, {
    method: "PUT",
    body: JSON.stringify({
      name: "Snapshot Saved",
      description: "Saved as one complete authoring snapshot",
      spaceType: "INFINITE_STUDIO",
      roomTemplateId: null,
      roomConfig: null,
      thumbnailAssetId: null,
      products: [{
        productId,
        instanceLabel: "Snapshot Product",
        position: [2, 0, -3],
        rotation: [0, Math.PI / 2, 0],
        scale: [1, 1, 1],
        isInteractive: true,
        overrides: null,
      }],
    }),
  });

  assert.equal(response.status, 200);
  assert.equal(body.name, "Snapshot Saved");
  assert.equal(body.products.length, 1);
  assert.equal(body.products[0].instanceLabel, "Snapshot Product");
});

test("invalid complete snapshot is rejected without partially replacing DRAFT", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Snapshot Rollback Test" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      instanceLabel: "Original",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });

  const { response } = await adminReq(`/${showroom.id}/snapshot`, {
    method: "PUT",
    body: JSON.stringify({
      name: "Should Not Persist",
      description: null,
      spaceType: "INFINITE_STUDIO",
      roomTemplateId: null,
      roomConfig: null,
      thumbnailAssetId: null,
      products: [{
        productId,
        instanceLabel: "Invalid Scale",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 0, 1],
        isInteractive: true,
        overrides: null,
      }],
    }),
  });
  assert.equal(response.status, 400);

  const { body: unchanged } = await adminReq(`/${showroom.id}`);
  assert.equal(unchanged.name, "Snapshot Rollback Test");
  assert.equal(unchanged.products[0].instanceLabel, "Original");
});

test("complete snapshot save updates working copy while live fields remain unchanged", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Live Snapshot Test" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
  await adminReq(`/${showroom.id}/draft`, { method: "POST" });

  const { response, body } = await adminReq(`/${showroom.id}/snapshot`, {
    method: "PUT",
    body: JSON.stringify({
      name: "Working Copy Name",
      description: null,
      spaceType: "INFINITE_STUDIO",
      roomTemplateId: null,
      roomConfig: null,
      thumbnailAssetId: null,
      products: [{
        productId,
        instanceLabel: "Working Copy Product",
        position: [1, 0, 1],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        isInteractive: false,
        overrides: null,
      }],
    }),
  });

  assert.equal(response.status, 200);
  assert.equal(body.name, "Live Snapshot Test");
  assert.equal(body.products.length, 0);
  assert.equal(body.draft.snapshot.name, "Working Copy Name");
});

test("publishes a DRAFT showroom", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Publish Test" }),
  });
  createdShowroomIds.push(showroom.id);

  const { response, body } = await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
  assert.equal(response.status, 200);
  assert.equal(body.status, "PUBLISHED");
  assert.ok(body.publishedAt);
});

test("rejects publish when already PUBLISHED", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Double Publish Test" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });

  const { response } = await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
  assert.equal(response.status, 409);
});

test("unpublish PUBLISHED → UNLISTED, relist UNLISTED → PUBLISHED", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Lifecycle Test" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });

  const { body: unlisted } = await adminReq(`/${showroom.id}/unpublish`, { method: "PATCH" });
  assert.equal(unlisted.status, "UNLISTED");

  const { body: relisted } = await adminReq(`/${showroom.id}/relist`, { method: "PATCH" });
  assert.equal(relisted.status, "PUBLISHED");
});

test("archives and restores a showroom", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Archive Test" }),
  });
  createdShowroomIds.push(showroom.id);

  const { body: archived } = await adminReq(`/${showroom.id}/archive`, { method: "PATCH" });
  assert.equal(archived.status, "ARCHIVED");

  const { body: restored } = await adminReq(`/${showroom.id}/restore`, { method: "PATCH" });
  assert.equal(restored.status, "DRAFT");
});

test("rejects delete of PUBLISHED showroom", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "No Delete Published" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });

  const { response } = await adminReq(`/${showroom.id}`, { method: "DELETE" });
  assert.equal(response.status, 409);
});

// ─── Public access by status ──────────────────────────────────────────────────

test("public endpoint returns PUBLISHED showroom", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Public Published" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });

  const { response, body } = await publicReq(`/${showroom.id}`);
  assert.equal(response.status, 200);
  assert.equal(body.id, showroom.id);
});

test("public endpoint returns UNLISTED showroom by direct URL (accessible but not listed)", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Unlisted Direct" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
  await adminReq(`/${showroom.id}/unpublish`, { method: "PATCH" });

  const { response } = await publicReq(`/${showroom.id}`);
  assert.equal(response.status, 200);

  // Verify it is not in the public listing
  const { body: listing } = await publicReq("");
  assert.ok(!listing.data.some((s) => s.id === showroom.id));
});

test("public endpoint returns 404 for DRAFT showroom", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Draft Hidden" }),
  });
  createdShowroomIds.push(showroom.id);

  const { response } = await publicReq(`/${showroom.id}`);
  assert.equal(response.status, 404);
});

test("public endpoint returns 404 for ARCHIVED showroom", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Archived Hidden" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/archive`, { method: "PATCH" });

  const { response } = await publicReq(`/${showroom.id}`);
  assert.equal(response.status, 404);
});

// ─── Working copy draft ────────────────────────────────────────────────────────

test("creates a working copy draft for PUBLISHED showroom", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Draft Create Test" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });

  const { response, body } = await adminReq(`/${showroom.id}/draft`, { method: "POST" });
  assert.equal(response.status, 201);
  assert.ok(body.id);
  assert.ok(body.previewToken);
  assert.ok(body.snapshot);
});

test("rejects duplicate draft creation", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Duplicate Draft" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
  await adminReq(`/${showroom.id}/draft`, { method: "POST" });

  const { response } = await adminReq(`/${showroom.id}/draft`, { method: "POST" });
  assert.equal(response.status, 409);
});

test("draft PATCH preserves unspecified snapshot fields (BUG-001 regression)", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Snapshot Preserve Test" }),
  });
  createdShowroomIds.push(showroom.id);

  // Add a product placement
  await adminReq(`/${showroom.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      instanceLabel: "Preserved Chair",
      position: [1, 0, 2],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });

  // Publish then create working copy
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
  const { body: draft } = await adminReq(`/${showroom.id}/draft`, { method: "POST" });

  // The draft snapshot should contain the product
  assert.ok(Array.isArray(draft.snapshot.products));
  assert.equal(draft.snapshot.products.length, 1);

  // PATCH only the name — products must be preserved
  await adminReq(`/${showroom.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ name: "New Draft Name" }),
  });

  // Fetch the admin detail to read the stored snapshot
  const { body: afterPatch } = await adminReq(`/${showroom.id}`);
  assert.equal(afterPatch.draft.snapshot.name, "New Draft Name");
  assert.ok(Array.isArray(afterPatch.draft.snapshot.products), "products must survive partial PATCH");
  assert.equal(afterPatch.draft.snapshot.products.length, 1, "product count must be preserved");
});

test("draft publish atomically replaces placements and removes draft", async () => {
  const productId = await seedProduct(randomUUID());
  const thumbnail = await prisma.asset.create({
    data: { key: `showrooms/test/thumbnails/${randomUUID()}.png`, kind: "IMAGE", status: "READY" },
  });
  createdAssetIds.push(thumbnail.id);
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Atomic Publish Test" }),
  });
  createdShowroomIds.push(showroom.id);

  await adminReq(`/${showroom.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      instanceLabel: "Original",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });

  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
  await adminReq(`/${showroom.id}/draft`, { method: "POST" });

  // Patch draft with updated name and new products list
  await adminReq(`/${showroom.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({
      name: "After Publish",
      thumbnailAssetId: thumbnail.id,
      products: [
        {
          productId,
          instanceLabel: "Updated Chair",
          position: [2, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          isInteractive: true,
          overrides: null,
        },
      ],
    }),
  });

  const { response, body } = await adminReq(`/${showroom.id}/draft/publish`, { method: "POST" });
  assert.equal(response.status, 200);
  assert.equal(body.name, "After Publish");
  assert.equal(body.status, "PUBLISHED");
  assert.equal(body.draft, null);
  assert.equal(body.products.length, 1);
  assert.equal(body.products[0].instanceLabel, "Updated Chair");
  assert.equal(body.thumbnailAssetId, thumbnail.id);
});

test("discards draft without affecting live data", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Discard Draft Test" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
  await adminReq(`/${showroom.id}/draft`, { method: "POST" });

  const { response } = await adminReq(`/${showroom.id}/draft`, { method: "DELETE" });
  assert.equal(response.status, 204);

  const { body } = await adminReq(`/${showroom.id}`);
  assert.equal(body.draft, null);
  assert.equal(body.name, "Discard Draft Test");
});

// ─── Preview token (BUG-003 regression) ──────────────────────────────────────

test("preview token returns draft snapshot for PUBLISHED showroom", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Preview Token Test" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
  const { body: draft } = await adminReq(`/${showroom.id}/draft`, { method: "POST" });

  // Update draft name so it differs from live
  await adminReq(`/${showroom.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ name: "Draft Preview Name" }),
  });

  const token = draft.previewToken;
  const { response, body } = await publicReq(`/${showroom.id}?preview=${token}`);
  assert.equal(response.status, 200);
  assert.equal(body.name, "Draft Preview Name", "preview endpoint must return draft snapshot");
});

test("preview token is ignored for invalid tokens, falls back to live data", async () => {
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Bad Token Test" }),
  });
  createdShowroomIds.push(showroom.id);
  await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });

  const { response, body } = await publicReq(`/${showroom.id}?preview=invalid-token`);
  assert.equal(response.status, 200);
  assert.equal(body.name, "Bad Token Test");
});

// ─── Clone ───────────────────────────────────────────────────────────────────

test("clones a showroom with placements", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: source } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Clone Source" }),
  });
  createdShowroomIds.push(source.id);

  await adminReq(`/${source.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      instanceLabel: "Chair",
      position: [1, 0, 1],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });

  const { response, body: clone } = await adminReq(`/${source.id}/clone`, { method: "POST" });
  assert.equal(response.status, 201);
  assert.equal(clone.name, "Copy of Clone Source");
  assert.equal(clone.status, "DRAFT");
  assert.equal(clone.products.length, 1);
  assert.equal(clone.products[0].instanceLabel, "Chair");
  createdShowroomIds.push(clone.id);
});

// ─── Room template ────────────────────────────────────────────────────────────

test("creates a room template and lists it", async () => {
  const { response, body } = await templateReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Test Template" }),
  });
  assert.equal(response.status, 201);
  assert.equal(body.name, "Test Template");
  assert.ok(body.id);
  createdTemplateIds.push(body.id);

  const { body: list } = await templateReq("");
  assert.ok(list.some((t) => t.id === body.id));
});

test("creates a room template with isBuiltIn flag", async () => {
  const { response, body } = await templateReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Built-in Template", isBuiltIn: false }),
  });
  assert.equal(response.status, 201);
  assert.equal(body.isBuiltIn, false);
  createdTemplateIds.push(body.id);
});

test("deletes a template not in use", async () => {
  const { body: template } = await templateReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Delete Template Test" }),
  });

  const { response } = await templateReq(`/${template.id}`, { method: "DELETE" });
  assert.equal(response.status, 204);
});

test("blocks template deletion when used by active showroom", async () => {
  const { body: template } = await templateReq("", {
    method: "POST",
    body: JSON.stringify({ name: "In Use Template" }),
  });
  createdTemplateIds.push(template.id);

  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Uses Template", spaceType: "TEMPLATE", roomTemplateId: template.id }),
  });
  createdShowroomIds.push(showroom.id);

  const { response } = await templateReq(`/${template.id}`, { method: "DELETE" });
  assert.equal(response.status, 409);
});

// ─── Auth enforcement ─────────────────────────────────────────────────────────

test("admin showroom endpoints require API key", async () => {
  const results = await Promise.all([
    req(`${showroomBaseUrl}`, {}),
    req(`${showroomBaseUrl}`, { method: "POST", body: JSON.stringify({ name: "x" }) }),
  ]);
  for (const { response } of results) {
    assert.equal(response.status, 401);
  }
});

// ─── Field-level validation errors ───────────────────────────────────────────

test("showroom create returns field-level details on invalid body", async () => {
  const { response, body } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "" }),
  });
  assert.equal(response.status, 400);
  assert.ok(body.details);
});

test("placement create validates position vector length", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Validation Test" }),
  });
  createdShowroomIds.push(showroom.id);

  const { response, body } = await adminReq(`/${showroom.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      position: [0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });
  assert.equal(response.status, 400);
  assert.ok(body.details);
});

test("placement update rejects unknown fields", async () => {
  const productId = await seedProduct(randomUUID());
  const { body: showroom } = await adminReq("", {
    method: "POST",
    body: JSON.stringify({ name: "Unknown Fields Test" }),
  });
  createdShowroomIds.push(showroom.id);

  const { body: placement } = await adminReq(`/${showroom.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      productId,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    }),
  });

  const { response } = await adminReq(`/${showroom.id}/products/${placement.id}`, {
    method: "PATCH",
    body: JSON.stringify({ label: "Wrong field" }),
  });
  assert.equal(response.status, 400);
});

// ─── SpaceType system ─────────────────────────────────────────────────────────

describe("SpaceType system", () => {
  test("new showroom defaults to INFINITE_STUDIO", async () => {
    const { body } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Default Space Test" }),
    });
    createdShowroomIds.push(body.id);
    assert.equal(body.spaceType, "INFINITE_STUDIO");
  });

  test("create with explicit BOUNDED_ROOM returns correct spaceType", async () => {
    const { response, body } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Bounded Room Test", spaceType: "BOUNDED_ROOM" }),
    });
    assert.equal(response.status, 201);
    createdShowroomIds.push(body.id);
    assert.equal(body.spaceType, "BOUNDED_ROOM");
  });

  test("create TEMPLATE with roomTemplateId succeeds", async () => {
    const { body: template } = await templateReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Template for SpaceType Test" }),
    });
    createdTemplateIds.push(template.id);

    const { response, body } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Template Space Test", spaceType: "TEMPLATE", roomTemplateId: template.id }),
    });
    assert.equal(response.status, 201);
    createdShowroomIds.push(body.id);
    assert.equal(body.spaceType, "TEMPLATE");
    assert.equal(body.roomTemplateId, template.id);
  });

  test("create TEMPLATE without roomTemplateId is rejected", async () => {
    const { response } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Bad Template", spaceType: "TEMPLATE" }),
    });
    assert.equal(response.status, 400);
  });

  test("create INFINITE_STUDIO with roomTemplateId is rejected", async () => {
    const { body: template } = await templateReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Template for Reject Test" }),
    });
    createdTemplateIds.push(template.id);

    const { response } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Bad Studio", spaceType: "INFINITE_STUDIO", roomTemplateId: template.id }),
    });
    assert.equal(response.status, 400);
  });

  test("update spaceType from INFINITE_STUDIO to BOUNDED_ROOM persists", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Space Update Test" }),
    });
    createdShowroomIds.push(showroom.id);
    assert.equal(showroom.spaceType, "INFINITE_STUDIO");

    const { response, body: updated } = await adminReq(`/${showroom.id}`, {
      method: "PATCH",
      body: JSON.stringify({ spaceType: "BOUNDED_ROOM" }),
    });
    assert.equal(response.status, 200);
    assert.equal(updated.spaceType, "BOUNDED_ROOM");
  });

  test("clone preserves spaceType", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Clone SpaceType Source", spaceType: "BOUNDED_ROOM" }),
    });
    createdShowroomIds.push(showroom.id);

    const { response, body: cloned } = await adminReq(`/${showroom.id}/clone`, { method: "POST" });
    assert.equal(response.status, 201);
    createdShowroomIds.push(cloned.id);
    assert.equal(cloned.spaceType, "BOUNDED_ROOM");
  });

  test("draft snapshot includes spaceType", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Draft SpaceType Test", spaceType: "BOUNDED_ROOM" }),
    });
    createdShowroomIds.push(showroom.id);

    // Publish to be able to create draft
    await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });

    const { body: draft } = await adminReq(`/${showroom.id}/draft`, { method: "POST" });
    assert.ok(draft.snapshot, "draft should have a snapshot");
    assert.equal(draft.snapshot.spaceType, "BOUNDED_ROOM");

    await adminReq(`/${showroom.id}/draft`, { method: "DELETE" });
  });
});

// ─── Phase 4: roomConfig validation per spaceType ─────────────────────────────

describe("Phase 4: roomConfig and spawn validation", () => {
  test("valid INFINITE_STUDIO roomConfig is accepted in snapshot", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Studio Config Test" }),
    });
    createdShowroomIds.push(showroom.id);

    const { response, body } = await adminReq(`/${showroom.id}/snapshot`, {
      method: "PUT",
      body: JSON.stringify({
        name: "Studio Config Test",
        description: null,
        spaceType: "INFINITE_STUDIO",
        roomTemplateId: null,
        thumbnailAssetId: null,
        products: [],
        roomConfig: {
          workspaceRadius: 80,
          visitorRadius: 40,
          floorColor: "#f0f0f0",
          backgroundColor: "#ffffff",
          fogDistance: 60,
          walkSpeed: 2.5,
          spawnPoint: { position: [0, 1.7, 8], direction: [0, 0, -1] },
        },
      }),
    });
    assert.equal(response.status, 200);
    assert.equal(body.roomConfig.walkSpeed, 2.5);
  });

  test("snapshot rejects walkSpeed outside 1-20 m/s", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Walk Speed Reject" }),
    });
    createdShowroomIds.push(showroom.id);

    const { response, body } = await adminReq(`/${showroom.id}/snapshot`, {
      method: "PUT",
      body: JSON.stringify({
        name: "Walk Speed Reject",
        description: null,
        spaceType: "INFINITE_STUDIO",
        roomTemplateId: null,
        thumbnailAssetId: null,
        products: [],
        roomConfig: { walkSpeed: 0.5 },
      }),
    });
    assert.equal(response.status, 400);
    assert.ok(body.details || body.message);
  });

  test("INFINITE_STUDIO snapshot rejects BOUNDED_ROOM-only fields", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Studio Field Reject" }),
    });
    createdShowroomIds.push(showroom.id);

    const { response, body } = await adminReq(`/${showroom.id}/snapshot`, {
      method: "PUT",
      body: JSON.stringify({
        name: "Studio Field Reject",
        description: null,
        spaceType: "INFINITE_STUDIO",
        roomTemplateId: null,
        thumbnailAssetId: null,
        products: [],
        roomConfig: {
          workspaceRadius: 80,
          width: 20, // invalid for INFINITE_STUDIO
          floorColor: "#f0f0f0",
          spawnPoint: { position: [0, 1.7, 8], direction: [0, 0, -1] },
        },
      }),
    });
    assert.equal(response.status, 400);
    assert.ok(body.details || body.message);
  });

  test("BOUNDED_ROOM snapshot rejects INFINITE_STUDIO-only fields", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Bounded Field Reject", spaceType: "BOUNDED_ROOM" }),
    });
    createdShowroomIds.push(showroom.id);

    const { response, body } = await adminReq(`/${showroom.id}/snapshot`, {
      method: "PUT",
      body: JSON.stringify({
        name: "Bounded Field Reject",
        description: null,
        spaceType: "BOUNDED_ROOM",
        roomTemplateId: null,
        thumbnailAssetId: null,
        products: [],
        roomConfig: {
          width: 20,
          depth: 20,
          height: 5,
          floorColor: "#e0e0e0",
          wallColor: "#ffffff",
          workspaceRadius: 80, // invalid for BOUNDED_ROOM
          spawnPoint: { position: [0, 1.7, 8], direction: [0, 0, -1] },
        },
      }),
    });
    assert.equal(response.status, 400);
    assert.ok(body.details || body.message);
  });

  test("rejects spawn direction [0, 0, 0]", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Zero Direction Test" }),
    });
    createdShowroomIds.push(showroom.id);

    const { response, body } = await adminReq(`/${showroom.id}/snapshot`, {
      method: "PUT",
      body: JSON.stringify({
        name: "Zero Direction Test",
        description: null,
        spaceType: "INFINITE_STUDIO",
        roomTemplateId: null,
        thumbnailAssetId: null,
        products: [],
        roomConfig: {
          spawnPoint: { position: [0, 1.7, 8], direction: [0, 0, 0] },
        },
      }),
    });
    assert.equal(response.status, 400);
    assert.ok(body.details || body.message);
  });

  test("rejects non-finite spawn position values", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "NaN Spawn Test" }),
    });
    createdShowroomIds.push(showroom.id);

    const { response } = await adminReq(`/${showroom.id}/snapshot`, {
      method: "PUT",
      body: JSON.stringify({
        name: "NaN Spawn Test",
        description: null,
        spaceType: "INFINITE_STUDIO",
        roomTemplateId: null,
        thumbnailAssetId: null,
        products: [],
        roomConfig: {
          spawnPoint: { position: [null, 1.7, 8], direction: [0, 0, -1] },
        },
      }),
    });
    assert.equal(response.status, 400);
  });

  test("valid BOUNDED_ROOM snapshot with full roomConfig is saved and returned", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Bounded Full Config", spaceType: "BOUNDED_ROOM" }),
    });
    createdShowroomIds.push(showroom.id);

    const { response, body } = await adminReq(`/${showroom.id}/snapshot`, {
      method: "PUT",
      body: JSON.stringify({
        name: "Bounded Full Config",
        description: null,
        spaceType: "BOUNDED_ROOM",
        roomTemplateId: null,
        thumbnailAssetId: null,
        products: [],
        roomConfig: {
          width: 15,
          depth: 12,
          height: 4,
          floorColor: "#cccccc",
          wallColor: "#ffffff",
          introAnimation: false,
          collisionDefault: true,
          spawnPoint: { position: [0, 1.7, 4], direction: [0, 0, -1] },
        },
      }),
    });
    assert.equal(response.status, 200);
    assert.equal(body.roomConfig?.width, 15);
    assert.equal(body.roomConfig?.spawnPoint?.position[2], 4);
  });

  test("snapshot saves roomConfig spawnPoint and returns it on admin GET", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Spawn Persistence Test" }),
    });
    createdShowroomIds.push(showroom.id);

    const spawnPoint = { position: [2, 1.7, 5], direction: [1, 0, 0] };

    await adminReq(`/${showroom.id}/snapshot`, {
      method: "PUT",
      body: JSON.stringify({
        name: "Spawn Persistence Test",
        description: null,
        spaceType: "INFINITE_STUDIO",
        roomTemplateId: null,
        thumbnailAssetId: null,
        products: [],
        roomConfig: { spawnPoint },
      }),
    });

    const { body } = await adminReq(`/${showroom.id}`);
    assert.deepEqual(body.roomConfig?.spawnPoint?.position, spawnPoint.position);
    assert.deepEqual(body.roomConfig?.spawnPoint?.direction, spawnPoint.direction);
  });
});

// ─── Phase 5: Validate-publish endpoint ──────────────────────────────────────

describe("Phase 5: validate-publish", () => {
  test("returns valid=true for a publishable DRAFT showroom", async () => {
    const productId = await seedProduct(randomUUID());
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Validate Valid Test" }),
    });
    createdShowroomIds.push(showroom.id);

    await adminReq(`/${showroom.id}/products`, {
      method: "POST",
      body: JSON.stringify({
        productId,
        instanceLabel: "Chair",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      }),
    });

    const { response, body } = await adminReq(`/${showroom.id}/validate-publish`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(body.valid, true);
    assert.ok(Array.isArray(body.issues));
    assert.equal(body.issues.length, 0);
  });

  test("returns valid=false when showroom name is empty (direct DB seed)", async () => {
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Temp Name" }),
    });
    createdShowroomIds.push(showroom.id);

    // Bypass API validation to test the validate-publish logic directly
    await prisma.showroom.update({ where: { id: showroom.id }, data: { name: "" } });

    const { response, body } = await adminReq(`/${showroom.id}/validate-publish`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(body.valid, false);
    assert.ok(body.issues.some((issue) => issue.code === "INVALID_NAME"));
  });

  test("returns valid=false when product is not PUBLISHED", async () => {
    // Create a draft (unpublished) product
    const productId = `test-draft-product-${randomUUID()}`;
    await prisma.product.upsert({
      where: { id: productId },
      create: { id: productId, name: "Draft Product", modelUrl: "models/p.glb", status: "DRAFT" },
      update: {},
    });
    createdProductIds.push(productId);

    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Invalid Product Test" }),
    });
    createdShowroomIds.push(showroom.id);

    await adminReq(`/${showroom.id}/products`, {
      method: "POST",
      body: JSON.stringify({
        productId,
        instanceLabel: "Unpublished",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      }),
    });

    const { body } = await adminReq(`/${showroom.id}/validate-publish`, { method: "POST" });
    assert.equal(body.valid, false);
    assert.ok(body.issues.some((i) => i.code === "PRODUCT_NOT_PUBLISHED"));
  });

  test("publish endpoint blocks DRAFT showroom with validation errors", async () => {
    const productId = `test-draft-product-${randomUUID()}`;
    await prisma.product.upsert({
      where: { id: productId },
      create: { id: productId, name: "Unpublished", modelUrl: "models/p.glb", status: "DRAFT" },
      update: {},
    });
    createdProductIds.push(productId);

    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Blocked Publish Test" }),
    });
    createdShowroomIds.push(showroom.id);

    await adminReq(`/${showroom.id}/products`, {
      method: "POST",
      body: JSON.stringify({ productId, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }),
    });

    const { response, body } = await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
    assert.equal(response.status, 422);
    assert.ok(Array.isArray(body.details?.issues));
    assert.ok(body.details.issues.some((i) => i.code === "PRODUCT_NOT_PUBLISHED"));
  });

  test("draft publish preserves draft when validation fails", async () => {
    const productId = `test-draft-product-${randomUUID()}`;
    await prisma.product.upsert({
      where: { id: productId },
      create: { id: productId, name: "Unpublished", modelUrl: "models/p.glb", status: "DRAFT" },
      update: {},
    });
    createdProductIds.push(productId);

    // Create a published showroom so we can make a draft
    const validProductId = await seedProduct(randomUUID());
    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Draft Preserve Test" }),
    });
    createdShowroomIds.push(showroom.id);

    await adminReq(`/${showroom.id}/products`, {
      method: "POST",
      body: JSON.stringify({ productId: validProductId, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }),
    });

    // Initial publish
    await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });

    // Create working copy
    await adminReq(`/${showroom.id}/draft`, { method: "POST" });

    // Patch draft with an invalid (unpublished) product
    await adminReq(`/${showroom.id}/draft`, {
      method: "PATCH",
      body: JSON.stringify({
        name: "Patched Draft",
        products: [{ productId, instanceLabel: "Bad", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], isInteractive: true, overrides: null }],
      }),
    });

    // Draft publish must be blocked
    const { response } = await adminReq(`/${showroom.id}/draft/publish`, { method: "POST" });
    assert.equal(response.status, 422);

    // Draft must still exist (not deleted)
    const { body: afterFail } = await adminReq(`/${showroom.id}`);
    assert.ok(afterFail.draft, "draft must be preserved after failed publish");
  });

  test("validate-publish uses draft snapshot when available", async () => {
    const validProductId = await seedProduct(randomUUID());
    const invalidProductId = `test-draft-product-${randomUUID()}`;
    await prisma.product.upsert({
      where: { id: invalidProductId },
      create: { id: invalidProductId, name: "Unpublished", modelUrl: "models/p.glb", status: "DRAFT" },
      update: {},
    });
    createdProductIds.push(invalidProductId);

    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Validate Draft Test" }),
    });
    createdShowroomIds.push(showroom.id);

    await adminReq(`/${showroom.id}/products`, {
      method: "POST",
      body: JSON.stringify({ productId: validProductId, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }),
    });

    // Publish live version (with valid product) then create draft
    await adminReq(`/${showroom.id}/publish`, { method: "PATCH" });
    await adminReq(`/${showroom.id}/draft`, { method: "POST" });

    // Patch draft with invalid product
    await adminReq(`/${showroom.id}/draft`, {
      method: "PATCH",
      body: JSON.stringify({
        products: [{ productId: invalidProductId, instanceLabel: "Bad", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], isInteractive: true, overrides: null }],
      }),
    });

    // Validate should use draft snapshot and report the invalid product
    const { body } = await adminReq(`/${showroom.id}/validate-publish`, { method: "POST" });
    assert.equal(body.valid, false);
    assert.ok(body.issues.some((i) => i.code === "PRODUCT_NOT_PUBLISHED"));
  });

  test("blocks non-ready product model, thumbnail, and stale override references", async () => {
    const modelAsset = await prisma.asset.create({
      data: { key: `models/${randomUUID()}.glb`, kind: "MODEL", status: "PENDING" },
    });
    const thumbnailAsset = await prisma.asset.create({
      data: { key: `showrooms/test/thumbnails/${randomUUID()}.png`, kind: "IMAGE", status: "PENDING" },
    });
    createdAssetIds.push(modelAsset.id, thumbnailAsset.id);

    const productId = `test-invalid-assets-${randomUUID()}`;
    await prisma.product.create({
      data: {
        id: productId,
        name: "Invalid Asset Product",
        modelUrl: modelAsset.key,
        modelAssetId: modelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    createdProductIds.push(productId);

    const { body: showroom } = await adminReq("", {
      method: "POST",
      body: JSON.stringify({ name: "Invalid Asset References" }),
    });
    createdShowroomIds.push(showroom.id);
    await adminReq(`/${showroom.id}`, {
      method: "PATCH",
      body: JSON.stringify({ thumbnailAssetId: thumbnailAsset.id }),
    });
    await adminReq(`/${showroom.id}/products`, {
      method: "POST",
      body: JSON.stringify({
        productId,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        overrides: { colorId: "stale-color" },
      }),
    });

    const { body } = await adminReq(`/${showroom.id}/validate-publish`, { method: "POST" });
    assert.equal(body.valid, false);
    assert.ok(body.issues.some((issue) => issue.code === "PRODUCT_MODEL_NOT_READY"));
    assert.ok(body.issues.some((issue) => issue.code === "THUMBNAIL_NOT_READY"));
    assert.ok(body.issues.some((issue) => issue.code === "OVERRIDE_INVALID_COLOR"));
  });
});
