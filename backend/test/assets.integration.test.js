import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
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

test("products have asset relations with matching keys", async () => {
  const products = await prisma.product.findMany({ include: { modelAsset: true } });
  for (const product of products) {
    assert.equal(product.modelAsset.key, product.modelUrl);
    assert.equal(product.modelAsset.kind, "MODEL");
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
  assert.deepEqual(await localStorageProvider.readRange("models/product.glb", 0, 4), Buffer.from("glTF"));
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
        result = { response: { status: 200 }, body: list.body.data.find((asset) => asset.key === item.key) };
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
      where: { id: { in: createdIds }, modelProducts: { none: {} }, productThumbnails: { none: {} } },
    });
  }
});

test("rejects deletion of referenced model assets", async () => {
  const chairAsset = await prisma.asset.findUnique({ where: { key: "models/product.glb" } });
  assert.ok(chairAsset, "Expected seeded chair model asset to exist");
  const result = await request(`/admin/assets/${chairAsset.id}`, {
    method: "DELETE",
    headers: adminHeaders,
  });
  assert.equal(result.response.status, 409);
});

test("rejects deletion of an asset still referenced by a product's hotspot media", async () => {
  const productId = `hotspot-media-guard-${randomUUID()}`;
  const modelAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });
  const mediaAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `images/${productId}-detail.jpg`, kind: "IMAGE", status: "READY" },
  });

  try {
    await prisma.product.create({
      data: { id: productId, name: "Hotspot media guard", modelUrl: modelAsset.key, modelAssetId: modelAsset.id },
    });
    await prisma.productDraft.create({
      data: {
        id: randomUUID(),
        productId,
        configSnapshot: {
          name: "Hotspot media guard",
          hotspots: [
            {
              localId: "hs-1",
              action: { type: "show_panel", media: { type: "image", assetKey: mediaAsset.key } },
            },
          ],
        },
      },
    });

    const result = await request(`/admin/assets/${mediaAsset.id}`, {
      method: "DELETE",
      headers: adminHeaders,
    });
    assert.equal(result.response.status, 409, "an asset referenced only via draft hotspot media must still block deletion");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({ where: { id: { in: [modelAsset.id, mediaAsset.id] } } });
  }
});

test("publish requires a READY model asset", async () => {
  const productId = `missing-asset-${randomUUID()}`;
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
  } finally {
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({
      where: {
        key: `models/${productId}.glb`,
        modelProducts: { none: {} },
      },
    });
  }
});

test("active public records cannot switch to non-ready assets", async () => {
  const suffix = randomUUID();
  const modelKey = `models/non-ready-${suffix}.glb`;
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

    const product = await prisma.product.findUnique({ where: { id: "chair" } });
    assert.equal(product.modelUrl, "models/product.glb");
  } finally {
    await prisma.asset.deleteMany({
      where: { key: modelKey, modelProducts: { none: {} } },
    });
  }
});

test("validate-all persists a bounded run until every snapshot asset has a terminal result", async () => {
  let runId = null;
  let summary = null;
  let requestCount = 0;
  do {
    const result = await request("/admin/assets/validate-all", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify(runId ? { runId } : {}),
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.batchLimit, 50);
    assert.ok(result.body.batch.processed <= 50);
    runId ??= result.body.runId;
    assert.equal(result.body.runId, runId);
    summary = result.body;
    requestCount += 1;
    assert.ok(requestCount < 10, "validation run must make bounded forward progress");
  } while (!summary.complete);

  assert.equal(summary.processed, summary.total);
  assert.equal(summary.succeeded + summary.failed, summary.total);
  assert.equal(summary.remaining, 0);

  const product = await request("/products/chair/config");
  assert.equal(product.body.modelUrl, "http://cdn.example/storage/models/product.glb");
  assert.equal(product.body.modelKey, "models/product.glb");
});

test("preview regenerate and backfill queue jobs for ready MODEL/HDR assets", async () => {
  const chairAsset = await prisma.asset.findUnique({ where: { key: "models/product.glb" } });
  assert.ok(chairAsset);
  const createdHdr = await request("/admin/assets", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ key: "hdr/studio.hdr", kind: "HDR" }),
  });
  const hdrAssetId = createdHdr.response.status === 201
    ? createdHdr.body.id
    : (await prisma.asset.findUniqueOrThrow({ where: { key: "hdr/studio.hdr" } })).id;
  const validatedHdr = await request(`/admin/assets/${hdrAssetId}/validate`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(validatedHdr.response.status, 200);
  const hdrAsset = validatedHdr.body;

  let result = await request(`/admin/assets/${chairAsset.id}/preview/regenerate`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.previewStatus, "PENDING");
  assert.ok(result.body.previewJobId);

  const unavailableProfile = await request(`/admin/assets/${chairAsset.id}/preview/regenerate`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ renderProfile: { background: { mode: "STUDIO_DARK" } } }),
  });
  assert.equal(unavailableProfile.response.status, 409);
  assert.match(unavailableProfile.body.message, /require Preview Worker V2/i);

  const invalidProfile = await request(`/admin/assets/${chairAsset.id}/preview/regenerate`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ renderProfile: { camera: { mode: "VISITOR_CAMERA" } } }),
  });
  assert.equal(invalidProfile.response.status, 400);

  result = await request(`/admin/assets/${hdrAsset.id}/preview/regenerate`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.previewStatus, "PENDING");

  const list = await request("/admin/assets?kind=MODEL", { headers: adminHeaders });
  const enriched = list.body.data.find((asset) => asset.id === chairAsset.id);
  assert.equal(enriched.previewStatus, "PENDING");
  assert.ok(enriched.previewJobId);

  const backfill = await request("/admin/assets/preview/backfill", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ kind: "MODEL", limit: 5, onlyMissing: true }),
  });
  assert.equal(backfill.response.status, 200);
  assert.ok(typeof backfill.body.queued === "number");
});

test("manual preview image can be attached after queue finishes and is blocked while queued", async () => {
  const suffix = randomUUID();
  const sourceKey = `models/manual-preview-${suffix}.glb`;
  const imageKey = `public/images/manual-preview-${suffix}.png`;
  temporaryKeys.push(sourceKey, imageKey);

  const glbHeader = Buffer.alloc(12);
  glbHeader.write("glTF", 0, "ascii");
  glbHeader.writeUInt32LE(2, 4);
  glbHeader.writeUInt32LE(12, 8);
  await mkdir(path.dirname(path.join(STORAGE_DIRECTORY, imageKey)), { recursive: true });
  await writeFile(path.join(STORAGE_DIRECTORY, sourceKey), glbHeader);
  await writeFile(
    path.join(STORAGE_DIRECTORY, imageKey),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );

  const createdSource = await request("/admin/assets", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ key: sourceKey, kind: "MODEL" }),
  });
  const createdImage = await request("/admin/assets", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ key: imageKey, kind: "IMAGE" }),
  });

  try {
    const validatedSource = await request(`/admin/assets/${createdSource.body.id}/validate`, {
      method: "POST",
      headers: adminHeaders,
    });
    const validatedImage = await request(`/admin/assets/${createdImage.body.id}/validate`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(validatedSource.body.status, "READY");
    assert.equal(validatedImage.body.status, "READY");

    const queued = await request(`/admin/assets/${createdSource.body.id}/preview/regenerate`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(queued.response.status, 200);

    const blocked = await request(`/admin/assets/${createdSource.body.id}/preview/image`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ imageAssetId: createdImage.body.id }),
    });
    assert.equal(blocked.response.status, 409);
    assert.match(blocked.body.message, /in queue/i);

    await prisma.assetPreviewJob.update({
      where: {
        sourceAssetId_purpose: {
          sourceAssetId: createdSource.body.id,
          purpose: "PRIMARY_PREVIEW",
        },
      },
      data: { status: "FAILED", completedAt: new Date() },
    });

    const attached = await request(`/admin/assets/${createdSource.body.id}/preview/image`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ imageAssetId: createdImage.body.id }),
    });
    assert.equal(attached.response.status, 200);
    assert.equal(attached.body.previewStatus, "READY");
    assert.equal(attached.body.previewImageAssetId, createdImage.body.id);
    assert.equal(attached.body.previewImage.key, imageKey);
    assert.equal(attached.body.previewImage.publicUrl, `http://cdn.example/storage/${imageKey}`);
  } finally {
    await prisma.assetPreviewJob.deleteMany({ where: { sourceAssetId: createdSource.body.id } });
    await prisma.asset.deleteMany({
      where: { id: { in: [createdSource.body.id, createdImage.body.id] } },
    });
  }
});

test("kind/key change is blocked for assets referenced outside modelProducts (e.g. environment HDR)", async () => {
  const suffix = randomUUID();
  const hdrKey = `hdr/env-ref-${suffix}.hdr`;
  const environmentId = `env-ref-${suffix}`;

  const createdHdr = await request("/admin/assets", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ key: hdrKey, kind: "HDR" }),
  });
  assert.equal(createdHdr.response.status, 201);
  const hdrAssetId = createdHdr.body.id;

  try {
    await prisma.environment.create({
      data: {
        id: environmentId,
        name: "Asset test environment",
        hdrUrl: hdrKey,
        hdrAssetId,
      },
    });

    const kindChange = await request(`/admin/assets/${hdrAssetId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ kind: "IMAGE" }),
    });
    assert.equal(kindChange.response.status, 409);
    assert.match(kindChange.body.message, /kind cannot change while referenced/i);

    const keyChange = await request(`/admin/assets/${hdrAssetId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ key: `hdr/env-ref-renamed-${suffix}.hdr` }),
    });
    assert.equal(keyChange.response.status, 409);
    assert.match(keyChange.body.message, /key cannot change while referenced/i);
  } finally {
    await prisma.environment.delete({ where: { id: environmentId } }).catch(() => {});
    await prisma.asset.delete({ where: { id: hdrAssetId } }).catch(() => {});
  }
});

test("status cannot be set to READY directly without validation", async () => {
  const suffix = randomUUID();
  const key = `models/status-guard-${suffix}.glb`;

  const created = await request("/admin/assets", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ key, kind: "MODEL" }),
  });
  assert.equal(created.response.status, 201);
  assert.equal(created.body.status, "PENDING");

  try {
    const blocked = await request(`/admin/assets/${created.body.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ status: "READY" }),
    });
    assert.equal(blocked.response.status, 409);
    assert.match(blocked.body.message, /cannot be set to ready directly/i);

    const stillAllowed = await request(`/admin/assets/${created.body.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ status: "INVALID" }),
    });
    assert.equal(stillAllowed.response.status, 200);
    assert.equal(stillAllowed.body.status, "INVALID");
  } finally {
    await prisma.asset.delete({ where: { id: created.body.id } }).catch(() => {});
  }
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

test("T15: asset list is a bounded envelope with server-side search, sort, and paging", async () => {
  const suffix = randomUUID().slice(0, 8);
  const keys = [`images/t15-${suffix}-a.png`, `images/t15-${suffix}-b.png`, `images/t15-${suffix}-c.png`];
  const ids = [];
  try {
    for (const key of keys) {
      const r = await request("/admin/assets", {
        method: "POST", headers: adminHeaders, body: JSON.stringify({ key, kind: "IMAGE" }),
      });
      ids.push(r.body.id);
    }

    const page = await request(`/admin/assets?q=t15-${suffix}&limit=2&sort=key&order=asc`, { headers: adminHeaders });
    assert.equal(page.response.status, 200);
    assert.ok(Array.isArray(page.body.data), "envelope carries a data array");
    assert.equal(page.body.limit, 2);
    assert.equal(page.body.offset, 0);
    assert.equal(page.body.total, 3, "total reflects the full filtered set, not just the page");
    assert.equal(page.body.data.length, 2, "page is bounded by limit");
    assert.equal(page.body.data[0].key, keys[0], "sort=key&order=asc");
    assert.equal(page.body.data[1].key, keys[1]);

    const page2 = await request(`/admin/assets?q=t15-${suffix}&limit=2&offset=2&sort=key&order=asc`, { headers: adminHeaders });
    assert.equal(page2.body.data.length, 1, "offset advances the window");
    assert.equal(page2.body.data[0].key, keys[2]);

    const capped = await request("/admin/assets?limit=99999", { headers: adminHeaders });
    assert.ok(capped.body.limit <= 100, "limit is capped at the hard maximum");
  } finally {
    await prisma.asset.deleteMany({ where: { id: { in: ids } } });
  }
});

test("asset list: q also matches mimeType and the friendly name at metadata.name", async () => {
  const suffix = randomUUID().slice(0, 8);
  const byMime = await prisma.asset.create({
    data: { key: `images/mime-${suffix}.bin`, kind: "IMAGE", mimeType: `image/x-custom-${suffix}` },
  });
  const byName = await prisma.asset.create({
    data: { key: `images/name-${suffix}.png`, kind: "IMAGE", metadata: { name: `Friendly Name ${suffix}` } },
  });
  try {
    const mimeRes = await request(`/admin/assets?q=x-custom-${suffix}&limit=10`, { headers: adminHeaders });
    assert.deepEqual(mimeRes.body.data.map((a) => a.id), [byMime.id]);

    const nameRes = await request(`/admin/assets?q=Friendly%20Name%20${suffix}&limit=10`, { headers: adminHeaders });
    assert.deepEqual(nameRes.body.data.map((a) => a.id), [byName.id]);
  } finally {
    await prisma.asset.deleteMany({ where: { id: { in: [byMime.id, byName.id] } } });
  }
});

test("asset list sort is tie-broken by id so paging never drops or repeats a row", async () => {
  // All three assets share the same kind, so sorting by kind alone ties on
  // every row — without an id tie-breaker, offset pagination over a tied
  // sort key can reshuffle rows between page 1 and page 2 (same underlying
  // risk the Organizations/Users list routes already guard against).
  const suffix = randomUUID().slice(0, 8);
  const keys = [`images/tie-${suffix}-a.png`, `images/tie-${suffix}-b.png`, `images/tie-${suffix}-c.png`];
  const ids = [];
  try {
    for (const key of keys) {
      const r = await request("/admin/assets", {
        method: "POST", headers: adminHeaders, body: JSON.stringify({ key, kind: "IMAGE" }),
      });
      ids.push(r.body.id);
    }

    const page1 = await request(`/admin/assets?q=tie-${suffix}&limit=2&sort=kind&order=asc`, { headers: adminHeaders });
    const page2 = await request(`/admin/assets?q=tie-${suffix}&limit=2&offset=2&sort=kind&order=asc`, { headers: adminHeaders });
    const combinedIds = [...page1.body.data.map((a) => a.id), ...page2.body.data.map((a) => a.id)];

    assert.equal(page1.body.data.length, 2);
    assert.equal(page2.body.data.length, 1);
    assert.deepEqual([...combinedIds].sort(), [...ids].sort(), "every asset appears exactly once across both pages");
  } finally {
    await prisma.asset.deleteMany({ where: { id: { in: ids } } });
  }
});

test("asset list: sizeFilter narrows by sizeBytes range", async () => {
  const suffix = randomUUID().slice(0, 8);
  const small = await prisma.asset.create({ data: { key: `images/size-${suffix}-small.png`, kind: "IMAGE", sizeBytes: 500 } });
  const large = await prisma.asset.create({ data: { key: `images/size-${suffix}-large.png`, kind: "IMAGE", sizeBytes: 5 * 1024 * 1024 } });
  const unknown = await prisma.asset.create({ data: { key: `images/size-${suffix}-unknown.png`, kind: "IMAGE", sizeBytes: null } });
  try {
    const lt1mb = await request(`/admin/assets?q=size-${suffix}&sizeFilter=LT_1MB&limit=10`, { headers: adminHeaders });
    assert.deepEqual(lt1mb.body.data.map((a) => a.id), [small.id]);

    const gte1mb = await request(`/admin/assets?q=size-${suffix}&sizeFilter=GTE_1MB&limit=10`, { headers: adminHeaders });
    assert.deepEqual(gte1mb.body.data.map((a) => a.id), [large.id]);

    const empty = await request(`/admin/assets?q=size-${suffix}&sizeFilter=EMPTY&limit=10`, { headers: adminHeaders });
    assert.deepEqual(empty.body.data.map((a) => a.id), [unknown.id]);

    const invalid = await request(`/admin/assets?sizeFilter=BOGUS&limit=1`, { headers: adminHeaders });
    assert.equal(invalid.response.status, 400);
  } finally {
    await prisma.asset.deleteMany({ where: { id: { in: [small.id, large.id, unknown.id] } } });
  }
});

test("asset list: validated filter narrows by lastValidatedAt", async () => {
  const suffix = randomUUID().slice(0, 8);
  const validated = await prisma.asset.create({ data: { key: `images/val-${suffix}-yes.png`, kind: "IMAGE", lastValidatedAt: new Date() } });
  const never = await prisma.asset.create({ data: { key: `images/val-${suffix}-no.png`, kind: "IMAGE", lastValidatedAt: null } });
  try {
    const validatedRes = await request(`/admin/assets?q=val-${suffix}&validated=VALIDATED&limit=10`, { headers: adminHeaders });
    assert.deepEqual(validatedRes.body.data.map((a) => a.id), [validated.id]);

    const neverRes = await request(`/admin/assets?q=val-${suffix}&validated=NEVER&limit=10`, { headers: adminHeaders });
    assert.deepEqual(neverRes.body.data.map((a) => a.id), [never.id]);

    const invalid = await request(`/admin/assets?validated=BOGUS&limit=1`, { headers: adminHeaders });
    assert.equal(invalid.response.status, 400);
  } finally {
    await prisma.asset.deleteMany({ where: { id: { in: [validated.id, never.id] } } });
  }
});

test("asset list: sort also accepts sizeBytes and lastValidatedAt", async () => {
  const suffix = randomUUID().slice(0, 8);
  const a = await prisma.asset.create({ data: { key: `images/sort-${suffix}-a.png`, kind: "IMAGE", sizeBytes: 100 } });
  const b = await prisma.asset.create({ data: { key: `images/sort-${suffix}-b.png`, kind: "IMAGE", sizeBytes: 200 } });
  try {
    const asc = await request(`/admin/assets?q=sort-${suffix}&sort=sizeBytes&order=asc&limit=10`, { headers: adminHeaders });
    assert.deepEqual(asc.body.data.map((x) => x.id), [a.id, b.id]);
    const desc = await request(`/admin/assets?q=sort-${suffix}&sort=sizeBytes&order=desc&limit=10`, { headers: adminHeaders });
    assert.deepEqual(desc.body.data.map((x) => x.id), [b.id, a.id]);
  } finally {
    await prisma.asset.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  }
});
