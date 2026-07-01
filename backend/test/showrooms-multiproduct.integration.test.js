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

test("showroom placement renders an asset and opens the selected linked product", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const alternateProductId = `chair-alt-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({
    data: {
      id: alternateProductId,
      name: "Alternate Chair Experience",
      slug: alternateProductId,
      description: "Second published product using the same asset",
      modelUrl: asset.key,
      modelAssetId: asset.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });

  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Multi Product ${Date.now()}` }),
  });
  assert.equal(created.response.status, 201);

  const draft = created.body.draft;
  const config = {
    ...draft.configSnapshot,
    placements: [
      {
        localId: "placement-1",
        assetId: asset.id,
        linkedProductId: alternateProductId,
        instanceLabel: "Chair with alternate modal",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        isInteractive: true,
      },
    ],
  };

  const saved = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: draft.version }),
  });
  assert.equal(saved.response.status, 200);
  assert.equal(saved.body.checklist, undefined);
  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.response.status, 200);
  assert.equal(checklist.body.valid, true);

  const stale = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config: { description: "stale" }, version: draft.version }),
  });
  assert.equal(stale.response.status, 409);

  const published = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(published.response.status, 200);
  assert.equal(published.body.status, "PUBLISHED");
  assert.equal(published.body.placements[0].assetId, asset.id);
  assert.equal(published.body.placements[0].linkedProductId, alternateProductId);

  const publicResponse = await fetch(`${apiBaseUrl}/showrooms/${published.body.slug}`);
  const publicBody = await publicResponse.json();
  assert.equal(publicResponse.status, 200);
  assert.equal(publicBody.placements[0].modelUrl, "http://cdn.example/storage/models/product.glb");
  assert.equal(publicBody.placements[0].linkedProductId, alternateProductId);
});

test("decorative placements persist editor lock and do not require a linked product", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Decorative Showroom ${Date.now()}` }),
  });
  assert.equal(created.response.status, 201);

  const config = {
    ...created.body.draft.configSnapshot,
    placements: [{
      localId: "decoration-1",
      assetId: asset.id,
      linkedProductId: null,
      instanceLabel: "Decorative plant",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
      editorLocked: true,
    }],
  };
  const saved = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });

  assert.equal(saved.response.status, 200);
  assert.equal(saved.body.configSnapshot.placements[0].editorLocked, true);
  assert.equal(saved.body.checklist, undefined);
  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.response.status, 200);
  assert.equal(checklist.body.valid, true);
  assert.equal(
    checklist.body.warnings.some((warning) => warning.code === "PLACEMENT_NO_LINKED_PRODUCT"),
    false,
  );

  const published = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(published.response.status, 200);
  const publicResponse = await fetch(`${apiBaseUrl}/showrooms/${published.body.slug}`);
  const publicBody = await publicResponse.json();
  assert.equal(publicBody.placements[0].isInteractive, false);
  assert.equal(publicBody.placements[0].linkedProductId, null);
});

test("showroom editor serializes legacy HDR keys to the current environments R2 prefix", async () => {
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `HDR Prefix Showroom ${Date.now()}` }),
  });
  assert.equal(created.response.status, 201);

  const saved = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({
      config: {
        ...created.body.draft.configSnapshot,
        environmentConfig: {
          id: "studio",
          name: "Studio",
          hdrUrl: "hdr/studio.hdr",
          showBackground: true,
          intensity: 1,
          backgroundBlurriness: 0.35,
        },
      },
      version: created.body.draft.version,
    }),
  });
  assert.equal(saved.response.status, 200);
  assert.equal(saved.body.configSnapshot.environmentConfig.hdrUrl, "environments/studio.hdr");
  assert.equal(
    saved.body.configSnapshot.environmentConfig.hdrPublicUrl,
    "http://cdn.example/storage/environments/studio.hdr",
  );

  const editor = await adminShowroomRequest(`/${created.body.id}/editor`);
  assert.equal(editor.response.status, 200);
  assert.equal(editor.body.draft.configSnapshot.environmentConfig.hdrUrl, "environments/studio.hdr");
  assert.equal(
    editor.body.draft.configSnapshot.environmentConfig.hdrPublicUrl,
    "http://cdn.example/storage/environments/studio.hdr",
  );
});

async function adminShowroomRequest(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}/admin/showrooms${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-admin-api-key": process.env.ADMIN_API_KEY,
      ...options.headers,
    },
  });
  return { response, body: response.status === 204 ? null : await response.json() };
}
