import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER = "local";

const [{ default: prisma }, { shutdownServer, startServer }, { storageProvider }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
  import("../src/lib/storageProvider.js"),
]);

const originalProvider = { ...storageProvider };
const objects = new Map();
let server;
let apiBaseUrl;

before(async () => {
  Object.assign(storageProvider, {
    name: "r2",
    capabilities: { directUpload: true },
    resolvePublicUrl: (key) => `https://assets.example/${key}`,
    exists: async (key) => objects.has(key),
    createPresignedUpload: async ({ key, contentType, expiresIn }) => ({
      url: `https://upload.invalid/${key}`,
      method: "PUT",
      headers: { "Content-Type": contentType },
      expiresIn,
    }),
    deleteObject: async (key) => objects.delete(key),
  });
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  Object.assign(storageProvider, originalProvider);
  await shutdownServer(server);
});

const adminHeaders = { "x-admin-api-key": process.env.ADMIN_API_KEY };

async function request(pathname, options = {}) {
  const response = await fetch(`${apiBaseUrl}${pathname}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...adminHeaders,
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
}

async function createTaggedImageAsset(key, tags) {
  const asset = await prisma.asset.create({ data: { key, kind: "IMAGE", status: "READY" } });
  if (tags.length > 0) {
    await prisma.assetTag.createMany({ data: tags.map((tag) => ({ assetId: asset.id, tag })), skipDuplicates: true });
  }
  return asset;
}

test("GET /admin/assets?tags= filters to assets carrying that purpose tag", async () => {
  const suffix = randomUUID().slice(0, 8);
  const hotspotAsset = await createTaggedImageAsset(`images/tags-${suffix}-hotspot.png`, ["HOTSPOT_MEDIA"]);
  const galleryAsset = await createTaggedImageAsset(`images/tags-${suffix}-gallery.png`, ["PRODUCT_GALLERY"]);

  try {
    const result = await request("/admin/assets?tags=HOTSPOT_MEDIA");
    assert.equal(result.response.status, 200);
    const ids = result.body.data.map((asset) => asset.id);
    assert.ok(ids.includes(hotspotAsset.id), "must include the HOTSPOT_MEDIA-tagged asset");
    assert.ok(!ids.includes(galleryAsset.id), "must not include an asset without the HOTSPOT_MEDIA tag");

    const hotspotEntry = result.body.data.find((asset) => asset.id === hotspotAsset.id);
    assert.deepEqual(hotspotEntry.tags, ["HOTSPOT_MEDIA"], "response must surface the flat tags array");
  } finally {
    await prisma.asset.deleteMany({ where: { id: { in: [hotspotAsset.id, galleryAsset.id] } } });
  }
});

test("GET /admin/assets?tags=A,B is OR semantics across multiple tags", async () => {
  const suffix = randomUUID().slice(0, 8);
  const captureAsset = await createTaggedImageAsset(`images/tags-${suffix}-capture.png`, ["CAPTURE"]);
  const hotspotAsset = await createTaggedImageAsset(`images/tags-${suffix}-hotspot2.png`, ["HOTSPOT_MEDIA"]);
  const untaggedAsset = await createTaggedImageAsset(`images/tags-${suffix}-untagged.png`, []);

  try {
    const result = await request("/admin/assets?tags=HOTSPOT_MEDIA,CAPTURE");
    const ids = result.body.data.map((asset) => asset.id);
    assert.ok(ids.includes(captureAsset.id));
    assert.ok(ids.includes(hotspotAsset.id));
    assert.ok(!ids.includes(untaggedAsset.id));
  } finally {
    await prisma.asset.deleteMany({ where: { id: { in: [captureAsset.id, hotspotAsset.id, untaggedAsset.id] } } });
  }
});

test("omitting tags leaves the asset list unaffected (regression)", async () => {
  const suffix = randomUUID().slice(0, 8);
  const asset = await createTaggedImageAsset(`images/tags-${suffix}-notag-filter.png`, ["PRESET_THUMBNAIL"]);

  try {
    const result = await request(`/admin/assets?kind=IMAGE`);
    const listed = result.body.data.find((item) => item.id === asset.id);
    assert.ok(listed, "an asset with tags must still appear when the caller does not filter by tags");
    assert.deepEqual(listed.tags, ["PRESET_THUMBNAIL"]);
  } finally {
    await prisma.asset.deleteMany({ where: { id: asset.id } });
  }
});

test("GET /admin/assets?tags= rejects an unknown tag value", async () => {
  const result = await request("/admin/assets?tags=NOT_A_REAL_TAG");
  assert.equal(result.response.status, 400);
});

test("POST /admin/uploads with tags persists AssetTag rows visible on create and on a follow-up GET", async () => {
  const suffix = randomUUID().slice(0, 8);
  const key = `images/tags-${suffix}-upload.png`;

  const created = await request("/admin/uploads", {
    method: "POST",
    body: JSON.stringify({
      key,
      kind: "IMAGE",
      filename: "upload.png",
      declaredSizeBytes: 12,
      declaredContentType: "image/png",
      tags: ["PRODUCT_GALLERY", "CAPTURE"],
    }),
  });

  try {
    assert.equal(created.response.status, 201);
    assert.deepEqual(
      [...created.body.asset.tags].sort(),
      ["CAPTURE", "PRODUCT_GALLERY"],
      "tags passed to the upload-create endpoint must be persisted immediately",
    );

    const getResult = await request(`/admin/assets/${created.body.asset.id}`);
    assert.deepEqual([...getResult.body.tags].sort(), ["CAPTURE", "PRODUCT_GALLERY"]);
  } finally {
    await prisma.asset.deleteMany({ where: { id: created.body.asset.id } });
  }
});

test("PATCH /admin/assets can mark a MODEL as an Experience room but rejects other kinds", async () => {
  const suffix = randomUUID().slice(0, 8);
  const model = await prisma.asset.create({
    data: { key: `models/room-${suffix}.glb`, kind: "MODEL", status: "READY" },
  });
  const image = await prisma.asset.create({
    data: { key: `images/not-a-room-${suffix}.png`, kind: "IMAGE", status: "READY" },
  });

  try {
    const marked = await request(`/admin/assets/${model.id}`, {
      method: "PATCH",
      body: JSON.stringify({ tags: ["PRODUCT_EXPERIENCE_ROOM"] }),
    });
    assert.equal(marked.response.status, 200);
    assert.deepEqual(marked.body.tags, ["PRODUCT_EXPERIENCE_ROOM"]);

    const rejected = await request(`/admin/assets/${image.id}`, {
      method: "PATCH",
      body: JSON.stringify({ tags: ["PRODUCT_EXPERIENCE_ROOM"] }),
    });
    assert.equal(rejected.response.status, 400);
    assert.equal(rejected.body.details.code, "EXPERIENCE_ROOM_REQUIRES_MODEL");
  } finally {
    await prisma.asset.deleteMany({ where: { id: { in: [model.id, image.id] } } });
  }
});
