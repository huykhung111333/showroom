import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [
  { default: prisma },
  { shutdownServer, startServer },
  { STORAGE_DIRECTORY, localStorageProvider },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
  import("../src/lib/storageProviders/localStorageProvider.js"),
]);

let server;
let apiBaseUrl;
const temporaryKeys = [];

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  for (const key of temporaryKeys) {
    await unlink(path.join(STORAGE_DIRECTORY, key)).catch(() => {});
  }
  await shutdownServer(server);
});

async function request(pathname, options = {}) {
  const response = await fetch(`${apiBaseUrl}${pathname}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
}

const adminHeaders = { "x-admin-api-key": process.env.ADMIN_API_KEY };

test("migration backfill preserves legacy keys and creates asset relations", async () => {
  const products = await prisma.product.findMany({ include: { modelAsset: true } });
  const environments = await prisma.environment.findMany({ include: { hdrAsset: true } });
  for (const product of products) {
    assert.equal(product.modelAsset.key, product.modelUrl);
    assert.equal(product.modelAsset.kind, "MODEL");
  }
  for (const environment of environments) {
    assert.equal(environment.hdrAsset.key, environment.hdrUrl);
    assert.equal(environment.hdrAsset.kind, "HDR");
  }
  const chair = products.find((product) => product.id === "chair");
  assert.equal(
    products.filter((product) => product.modelUrl === chair.modelUrl).every(
      (product) => product.modelAssetId === chair.modelAssetId,
    ),
    true,
  );
});

test("local provider validates keys and inspects without exposing filesystem paths", async () => {
  assert.throws(() => localStorageProvider.validateKey("../secret"), /traversal/i);
  const inspection = await localStorageProvider.inspect("models/product.glb");
  assert.equal(inspection.mimeType, "model/gltf-binary");
  assert.ok(inspection.sizeBytes > 0);
  assert.equal("path" in inspection, false);
  assert.equal(await localStorageProvider.exists("missing/nope.glb"), false);
});

test("asset admin CRUD requires auth and validates MODEL, HDR, missing, and invalid files", async () => {
  assert.equal((await request("/admin/assets")).response.status, 401);
  const suffix = randomUUID();
  const invalidKey = `models/invalid-${suffix}.glb`;
  temporaryKeys.push(invalidKey);
  await writeFile(path.join(STORAGE_DIRECTORY, invalidKey), Buffer.from("not-a-glb"));

  const cases = [
    { key: "models/product.glb", kind: "MODEL", status: "READY" },
    { key: "hdr/studio.hdr", kind: "HDR", status: "READY" },
    { key: `models/missing-${suffix}.glb`, kind: "MODEL", status: "MISSING" },
    { key: invalidKey, kind: "MODEL", status: "INVALID" },
  ];
  const createdIds = [];

  try {
    for (const item of cases) {
      let result = await request("/admin/assets", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ key: item.key, kind: item.kind }),
      });
      if (result.response.status === 409) {
        const list = await request(`/admin/assets?kind=${item.kind}`, { headers: adminHeaders });
        result = { response: { status: 200 }, body: list.body.find((asset) => asset.key === item.key) };
      } else {
        createdIds.push(result.body.id);
      }
      const validated = await request(`/admin/assets/${result.body.id}/validate`, {
        method: "POST",
        headers: adminHeaders,
      });
      assert.equal(validated.response.status, 200);
      assert.equal(validated.body.status, item.status);
      assert.ok(validated.body.lastValidatedAt);
      if (item.status === "READY") {
        assert.ok(validated.body.sizeBytes > 0);
        assert.ok(validated.body.mimeType);
      } else {
        assert.ok(validated.body.validationErrors[0].code);
      }
      assert.equal(validated.body.publicUrl.includes(STORAGE_DIRECTORY), false);
    }
  } finally {
    await prisma.asset.deleteMany({
      where: { id: { in: createdIds }, modelProducts: { none: {} }, hdrEnvironments: { none: {} } },
    });
  }
});

test("rejects wrong kinds and deletion of referenced assets", async () => {
  const hdrAsset = await prisma.asset.findUnique({ where: { key: "hdr/studio.hdr" } });
  let result = await request("/products", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      id: `wrong-kind-${randomUUID()}`,
      name: "Wrong kind",
      modelUrl: hdrAsset.key,
    }),
  });
  assert.equal(result.response.status, 400);
  assert.match(result.body.message, /not MODEL/);

  result = await request(`/admin/assets/${hdrAsset.id}`, {
    method: "DELETE",
    headers: adminHeaders,
  });
  assert.equal(result.response.status, 409);
});

test("publish requires a READY model asset and default environments require READY HDR", async () => {
  const productId = `missing-asset-${randomUUID()}`;
  const environmentId = `missing-env-${randomUUID()}`;
  try {
    const config = createConfig(productId, `models/${productId}.glb`);
    let result = await request("/products/with-config", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify(config),
    });
    assert.equal(result.response.status, 201);
    assert.equal(result.body.modelAsset.status, "MISSING");

    result = await request(`/admin/products/${productId}/publish`, {
      method: "PATCH",
      headers: adminHeaders,
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.message, /currently MISSING/);

    result = await request("/admin/environments", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        id: environmentId,
        name: "Missing HDR",
        hdrKey: `hdr/${environmentId}.hdr`,
        ambientIntensity: 1,
        directionalIntensity: 1,
        directionalPosition: [1, 2, 3],
        isDefault: true,
      }),
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.message, /must be READY/);
  } finally {
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.environment.deleteMany({ where: { id: environmentId } });
    await prisma.asset.deleteMany({
      where: {
        key: { in: [`models/${productId}.glb`, `hdr/${environmentId}.hdr`] },
        modelProducts: { none: {} },
        hdrEnvironments: { none: {} },
      },
    });
  }
});

test("active public records cannot switch to non-ready assets", async () => {
  const suffix = randomUUID();
  const modelKey = `models/non-ready-${suffix}.glb`;
  const hdrKey = `hdr/non-ready-${suffix}.hdr`;
  try {
    let result = await request("/products/chair/config", {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ modelUrl: modelKey }),
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.message, /Published product requires/);

    result = await request("/products/chair", {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ modelUrl: modelKey }),
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.message, /Published product requires/);

    const defaultEnv = await prisma.environment.findFirst({ where: { isDefault: true } });
    result = await request(`/admin/environments/${defaultEnv.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ hdrKey }),
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.message, /must be READY/);

    const product = await prisma.product.findUnique({ where: { id: "chair" } });
    const environment = await prisma.environment.findUnique({ where: { id: defaultEnv.id } });
    assert.equal(product.modelUrl, "models/product.glb");
    assert.ok(environment.hdrUrl, "Expected environment to have an hdrUrl");
  } finally {
    await prisma.asset.deleteMany({
      where: {
        key: { in: [modelKey, hdrKey] },
        modelProducts: { none: {} },
        hdrEnvironments: { none: {} },
      },
    });
  }
});

test("validate-all is bounded and public APIs remain URL-compatible", async () => {
  const result = await request("/admin/assets/validate-all", {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.limit, 50);
  assert.ok(result.body.validated.length <= 50);

  const product = await request("/products/chair/config");
  const environments = await request("/environments");
  assert.equal(product.body.modelUrl, "http://cdn.example/storage/models/product.glb");
  assert.equal(product.body.modelKey, "models/product.glb");
  assert.equal(environments.body[0].hdrUrl.startsWith("http://cdn.example/storage/"), true);
  assert.equal("hdrKey" in environments.body[0], false);
});

function createConfig(id, modelUrl) {
  const hotspotId = `${id}-hotspot`;
  return {
    id,
    name: "Asset test product",
    modelUrl,
    defaultColorId: `${id}-color`,
    defaultMaterialId: `${id}-material`,
    colors: [{ id: `${id}-color`, label: "Color", value: "#123456" }],
    materials: [{ id: `${id}-material`, label: "Material", roughness: 0.5, metalness: 0 }],
    hotspots: [{ id: hotspotId, title: "Hotspot", description: "", markerPosition: [0, 1, 0], cameraPosition: [0, 1, 2], target: [0, 1, 0] }],
    tourSteps: [{ id: `${id}-step`, order: 0, hotspotId, title: "Step", description: "", cameraPosition: [0, 1, 2], target: [0, 1, 0], duration: 1 }],
  };
}
