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

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await shutdownServer(server);
});

function adminHeaders() {
  return {
    "Content-Type": "application/json",
    "x-admin-api-key": process.env.ADMIN_API_KEY,
  };
}

async function getPresets(category) {
  const url = `${apiBaseUrl}/admin/product-presets${category ? `?category=${category}` : ""}`;
  const response = await fetch(url, { headers: adminHeaders() });
  const body = await response.json();
  return { response, body };
}

async function applyPreset(productId, presetId, mergeMode = "replace") {
  const response = await fetch(`${apiBaseUrl}/admin/products/${productId}/preset`, {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ presetId, mergeMode }),
  });
  const body = await response.json();
  return { response, body };
}

test("GET /api/admin/product-presets returns seeded built-in presets", async () => {
  const { response, body } = await getPresets();
  assert.equal(response.status, 200);
  assert.ok(Array.isArray(body.presets), "presets must be an array");
  assert.ok(body.presets.length > 0, "at least one built-in preset must exist");
  assert.ok(body.presets[0].id, "preset must have id");
  assert.ok(body.presets[0].name, "preset must have name");
  assert.ok(body.presets[0].category, "preset must have category");
});

test("GET /api/admin/product-presets?category=lighting returns only lighting presets", async () => {
  const { response, body } = await getPresets("lighting");
  assert.equal(response.status, 200);
  assert.ok(body.presets.length >= 3, "at least 3 lighting presets must exist");
  assert.ok(body.presets.every((p) => p.category === "lighting"), "all must be lighting category");
});

test("GET /api/admin/product-presets?category=floor returns only floor presets", async () => {
  const { response, body } = await getPresets("floor");
  assert.equal(response.status, 200);
  assert.ok(body.presets.length >= 2, "at least 2 floor presets must exist");
  assert.ok(body.presets.every((p) => p.category === "floor"), "all must be floor category");
});

test("GET /api/admin/product-presets requires auth", async () => {
  const response = await fetch(`${apiBaseUrl}/admin/product-presets`);
  assert.equal(response.status, 401);
});

test("POST /api/admin/products/:id/preset applies preset config to draft (replace mode)", async () => {
  const productId = `preset-apply-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Preset Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: { name: "Preset Test", lightingConfig: { ambientIntensity: 0.1 } },
    },
  });

  const { body: presetsBody } = await getPresets("lighting");
  const lightingPreset = presetsBody.presets[0];
  assert.ok(lightingPreset, "need at least one lighting preset");

  try {
    const { response, body } = await applyPreset(productId, lightingPreset.id, "replace");
    assert.equal(response.status, 200);
    assert.ok(body.updatedAt, "must return updatedAt");
    assert.ok(body.configSnapshot, "must return configSnapshot");

    const draft = await prisma.productDraft.findUnique({ where: { productId } });
    assert.deepEqual(
      draft.configSnapshot.lightingConfig,
      lightingPreset.config,
      "lightingConfig must equal preset config on replace",
    );
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /api/admin/products/:id/preset merges preset config into existing section", async () => {
  const productId = `preset-merge-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Preset Merge Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Preset Merge Test",
        floorConfig: { color: "#aabbcc", roughness: 0.9, customField: "keep-me" },
      },
    },
  });

  const { body: presetsBody } = await getPresets("floor");
  const floorPreset = presetsBody.presets[0];
  assert.ok(floorPreset, "need at least one floor preset");

  try {
    const { response, body } = await applyPreset(productId, floorPreset.id, "merge");
    assert.equal(response.status, 200);

    const draft = await prisma.productDraft.findUnique({ where: { productId } });
    assert.equal(
      draft.configSnapshot.floorConfig?.customField,
      "keep-me",
      "merge mode must preserve existing keys not in preset",
    );
    for (const [k, v] of Object.entries(floorPreset.config)) {
      assert.deepEqual(draft.configSnapshot.floorConfig[k], v, `merged key ${k} should equal preset value`);
    }
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /api/admin/products/:id/preset returns 404 for unknown preset", async () => {
  const productId = `preset-404-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Preset 404", modelUrl: "" } });
  await prisma.productDraft.create({
    data: { id: randomUUID(), productId, previewToken: randomUUID(), configSnapshot: {} },
  });
  try {
    const { response } = await applyPreset(productId, "nonexistent-preset-id", "replace");
    assert.equal(response.status, 404);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /api/admin/products/:id/preset returns 400 for invalid mergeMode", async () => {
  const productId = `preset-bad-mode-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Preset Bad Mode", modelUrl: "" } });
  await prisma.productDraft.create({
    data: { id: randomUUID(), productId, previewToken: randomUUID(), configSnapshot: {} },
  });
  try {
    const { response } = await applyPreset(productId, "some-id", "invalid");
    assert.equal(response.status, 400);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});
