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

test("a room shell placement publishes and round-trips isRoomShell through the public API", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Room Shell ${randomUUID().slice(0, 8)}`, spaceType: "BOUNDED_ROOM" }),
  });
  assert.equal(created.response.status, 201);

  const config = {
    ...created.body.draft.configSnapshot,
    spaceType: "BOUNDED_ROOM",
    roomConfig: { ...created.body.draft.configSnapshot.roomConfig, floorVisible: false, wallsVisible: false },
    placements: [{
      localId: "shell-1",
      assetId: asset.id,
      linkedProductId: null,
      instanceLabel: "Room shell model",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
      isRoomShell: true,
    }],
  };
  const saved = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });
  assert.equal(saved.response.status, 200);

  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.body.valid, true);

  const published = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(published.response.status, 200);
  assert.equal(published.body.placements[0].isRoomShell, true);

  const publicResponse = await fetch(`${apiBaseUrl}/showrooms/${published.body.slug}`);
  const publicBody = await publicResponse.json();
  assert.equal(publicBody.placements[0].isRoomShell, true);
});

test("publish validation rejects more than one room shell placement", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Too Many Shells ${randomUUID().slice(0, 8)}`, spaceType: "BOUNDED_ROOM" }),
  });

  function shellPlacement(localId) {
    return {
      localId,
      assetId: asset.id,
      linkedProductId: null,
      instanceLabel: "Room shell model",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
      isRoomShell: true,
    };
  }

  const config = {
    ...created.body.draft.configSnapshot,
    spaceType: "BOUNDED_ROOM",
    placements: [shellPlacement("shell-1"), shellPlacement("shell-2")],
  };
  await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });

  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.body.valid, false);
  assert.ok(checklist.body.errors.some((e) => e.code === "TOO_MANY_ROOM_SHELLS"));

  const publishAttempt = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(publishAttempt.response.status, 400);
});

test("an IMAGE placement publishes, has no linked-product warning, and round-trips through the public API", async () => {
  const imageAsset = await prisma.asset.create({
    data: {
      key: `images/poster-${randomUUID().slice(0, 8)}.png`,
      kind: "IMAGE",
      status: "READY",
    },
  });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Image Placement ${randomUUID().slice(0, 8)}` }),
  });
  assert.equal(created.response.status, 201);

  const config = {
    ...created.body.draft.configSnapshot,
    placements: [{
      localId: "image-1",
      assetId: imageAsset.id,
      linkedProductId: null,
      instanceLabel: "Poster",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
    }],
  };
  await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });

  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.body.valid, true);
  assert.equal(
    checklist.body.warnings.some((warning) => warning.code === "PLACEMENT_NO_LINKED_PRODUCT"),
    false,
  );

  const published = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(published.response.status, 200);
  assert.equal(published.body.placements[0].assetId, imageAsset.id);

  const publicResponse = await fetch(`${apiBaseUrl}/showrooms/${published.body.slug}`);
  const publicBody = await publicResponse.json();
  assert.equal(publicResponse.status, 200);
  assert.equal(publicBody.placements[0].isInteractive, false);
  assert.equal(publicBody.placements[0].linkedProductId, null);
});

test("publish validation rejects a placement whose IMAGE asset is not READY", async () => {
  const pendingImage = await prisma.asset.create({
    data: {
      key: `images/pending-${randomUUID().slice(0, 8)}.png`,
      kind: "IMAGE",
      status: "PENDING",
    },
  });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Pending Image ${randomUUID().slice(0, 8)}` }),
  });

  const config = {
    ...created.body.draft.configSnapshot,
    placements: [{
      localId: "image-pending",
      assetId: pendingImage.id,
      linkedProductId: null,
      instanceLabel: "Pending poster",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
    }],
  };
  await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });

  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.body.valid, false);
  assert.ok(checklist.body.errors.some((e) => e.code === "PLACEMENT_ASSET_NOT_READY"));

  const publishAttempt = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(publishAttempt.response.status, 400);
});

test("publish validation rejects a placement whose asset kind is neither MODEL nor IMAGE", async () => {
  const hdrAsset = await prisma.asset.create({
    data: {
      key: `environments/not-a-placement-${randomUUID().slice(0, 8)}.hdr`,
      kind: "HDR",
      status: "READY",
    },
  });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Invalid Kind ${randomUUID().slice(0, 8)}` }),
  });

  const config = {
    ...created.body.draft.configSnapshot,
    placements: [{
      localId: "invalid-kind-1",
      assetId: hdrAsset.id,
      linkedProductId: null,
      instanceLabel: "Not a placement asset",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
    }],
  };
  await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });

  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.body.valid, false);
  assert.ok(checklist.body.errors.some((e) => e.code === "PLACEMENT_ASSET_INVALID_KIND"));

  const publishAttempt = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(publishAttempt.response.status, 400);
});

test("publish validation rejects an IMAGE placement marked as Room shell", async () => {
  const imageAsset = await prisma.asset.create({
    data: {
      key: `images/shell-attempt-${randomUUID().slice(0, 8)}.png`,
      kind: "IMAGE",
      status: "READY",
    },
  });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Image Room Shell ${randomUUID().slice(0, 8)}`, spaceType: "BOUNDED_ROOM" }),
  });

  const config = {
    ...created.body.draft.configSnapshot,
    spaceType: "BOUNDED_ROOM",
    placements: [{
      localId: "image-shell-1",
      assetId: imageAsset.id,
      linkedProductId: null,
      instanceLabel: "Poster as shell",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
      isRoomShell: true,
    }],
  };
  await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });

  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.body.valid, false);
  assert.ok(checklist.body.errors.some((e) => e.code === "ROOM_SHELL_REQUIRES_MODEL"));

  const publishAttempt = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(publishAttempt.response.status, 400);
});

test("a large IMAGE placement does not trigger the MODEL_LARGE warning", async () => {
  const largeImage = await prisma.asset.create({
    data: {
      key: `images/large-${randomUUID().slice(0, 8)}.png`,
      kind: "IMAGE",
      status: "READY",
      sizeBytes: 15_000_000,
    },
  });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Large Image ${randomUUID().slice(0, 8)}` }),
  });

  const config = {
    ...created.body.draft.configSnapshot,
    placements: [{
      localId: "large-image-1",
      assetId: largeImage.id,
      linkedProductId: null,
      instanceLabel: "Large poster",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
    }],
  };
  await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });

  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.body.valid, true);
  assert.equal(checklist.body.warnings.some((w) => w.code === "MODEL_LARGE"), false);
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

test("showroom status transitions enforce the lifecycle allow-list", async () => {
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Lifecycle ${randomUUID().slice(0, 8)}` }),
  });
  assert.equal(created.response.status, 201);
  const id = created.body.id;

  // DRAFT -> PUBLISHED is not allowed via the status endpoint (use /publish).
  const illegal = await adminShowroomRequest(`/${id}/status`, {
    method: "POST",
    body: JSON.stringify({ status: "PUBLISHED" }),
  });
  assert.equal(illegal.response.status, 409);

  // DRAFT -> ARCHIVED -> DRAFT (restore) are allowed.
  const archived = await adminShowroomRequest(`/${id}/status`, {
    method: "POST",
    body: JSON.stringify({ status: "ARCHIVED" }),
  });
  assert.equal(archived.response.status, 200);
  assert.equal(archived.body.status, "ARCHIVED");

  const restored = await adminShowroomRequest(`/${id}/status`, {
    method: "POST",
    body: JSON.stringify({ status: "DRAFT" }),
  });
  assert.equal(restored.response.status, 200);
  assert.equal(restored.body.status, "DRAFT");

  // Restore-to-draft guarantees an editable working copy.
  const editor = await adminShowroomRequest(`/${id}/editor`);
  assert.ok(editor.body.draft);
});

test("unpublishing a showroom removes it from the public listing", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const productId = `chair-lc-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({
    data: {
      id: productId,
      name: "Lifecycle Chair",
      slug: productId,
      description: "Published product for lifecycle test",
      modelUrl: asset.key,
      modelAssetId: asset.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });

  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Unpublish ${randomUUID().slice(0, 8)}` }),
  });
  const config = {
    ...created.body.draft.configSnapshot,
    placements: [{
      localId: "p1",
      assetId: asset.id,
      linkedProductId: productId,
      instanceLabel: "Chair",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: true,
    }],
  };
  await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });
  const published = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(published.body.status, "PUBLISHED");
  const slug = published.body.slug;

  // Publishing retains an editable working copy (P2-2: draft is kept, not deleted).
  assert.ok(published.body.draft, "publish response should still expose a draft");

  let list = await (await fetch(`${apiBaseUrl}/showrooms?limit=100`)).json();
  assert.ok(list.data.some((item) => item.slug === slug));

  const unpublished = await adminShowroomRequest(`/${created.body.id}/status`, {
    method: "POST",
    body: JSON.stringify({ status: "DRAFT" }),
  });
  assert.equal(unpublished.response.status, 200);
  assert.equal(unpublished.body.status, "DRAFT");

  list = await (await fetch(`${apiBaseUrl}/showrooms?limit=100`)).json();
  assert.equal(list.data.some((item) => item.slug === slug), false);
});

test("showroom thumbnail asset publishes and is exposed on public list/detail", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const thumbnail = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `images/showroom-thumbnail-${randomUUID()}.png`,
      kind: "IMAGE",
      status: "READY",
    },
  });

  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Thumbnail ${randomUUID().slice(0, 8)}` }),
  });
  const config = {
    ...created.body.draft.configSnapshot,
    thumbnailAssetId: thumbnail.id,
    gallery: [{
      id: "gallery-1",
      assetId: thumbnail.id,
      key: thumbnail.key,
      title: "Showroom angle",
      description: "Captured showroom image",
      altText: "Showroom gallery image",
      sortOrder: 0,
    }],
    placements: [{
      localId: "p1",
      assetId: asset.id,
      linkedProductId: null,
      instanceLabel: "Decoration",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
    }],
  };

  const saved = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });
  assert.equal(saved.response.status, 200);
  assert.equal(saved.body.configSnapshot.thumbnailAssetId, thumbnail.id);
  assert.equal(saved.body.configSnapshot.thumbnailUrl, `http://cdn.example/storage/${thumbnail.key}`);
  assert.equal(saved.body.configSnapshot.gallery[0].assetId, thumbnail.id);
  assert.equal(saved.body.configSnapshot.gallery[0].url, `http://cdn.example/storage/${thumbnail.key}`);

  const published = await adminShowroomRequest(`/${created.body.id}/publish`, { method: "POST" });
  assert.equal(published.response.status, 200);
  assert.equal(published.body.thumbnailAssetId, thumbnail.id);
  assert.equal(published.body.thumbnailUrl, `http://cdn.example/storage/${thumbnail.key}`);
  assert.equal(published.body.gallery[0].assetId, thumbnail.id);
  assert.equal(published.body.gallery[0].url, `http://cdn.example/storage/${thumbnail.key}`);

  const list = await (await fetch(`${apiBaseUrl}/showrooms?limit=100`)).json();
  const listItem = list.data.find((item) => item.id === created.body.id);
  assert.equal(listItem.thumbnailAssetId, thumbnail.id);
  assert.equal(listItem.thumbnailUrl, `http://cdn.example/storage/${thumbnail.key}`);

  const detail = await (await fetch(`${apiBaseUrl}/showrooms/${published.body.slug}`)).json();
  assert.equal(detail.thumbnailAssetId, thumbnail.id);
  assert.equal(detail.thumbnailUrl, `http://cdn.example/storage/${thumbnail.key}`);
  assert.equal(detail.gallery[0].assetId, thumbnail.id);
  assert.equal(detail.gallery[0].url, `http://cdn.example/storage/${thumbnail.key}`);
});

test("draft save accepts a pending showroom thumbnail but still rejects a non-image asset", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const pendingImage = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `images/showroom-thumbnail-pending-${randomUUID()}.png`,
      kind: "IMAGE",
      status: "PENDING",
    },
  });
  const modelAsThumbnail = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `models/showroom-thumbnail-wrong-kind-${randomUUID()}.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  async function patchThumbnail(thumbnailAssetId) {
    const created = await adminShowroomRequest("", {
      method: "POST",
      body: JSON.stringify({ name: `Bad Thumb ${randomUUID().slice(0, 8)}` }),
    });
    const config = {
      ...created.body.draft.configSnapshot,
      thumbnailAssetId,
      placements: [{
        localId: "p1",
        assetId: asset.id,
        linkedProductId: null,
        instanceLabel: "Decoration",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        isInteractive: false,
      }],
    };
    return adminShowroomRequest(`/${created.body.id}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ config, version: created.body.draft.version }),
    });
  }

  const pending = await patchThumbnail(pendingImage.id);
  assert.equal(pending.response.status, 200, "autosave must retain a thumbnail while server validation is processing");

  const wrongKind = await patchThumbnail(modelAsThumbnail.id);
  assert.equal(wrongKind.response.status, 400);
  assert.equal(wrongKind.body.details?.code, "THUMBNAIL_INVALID_KIND");
});

test("draft save accepts pending showroom gallery assets but still rejects non-image assets", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const pendingImage = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `images/showroom-gallery-pending-${randomUUID()}.png`,
      kind: "IMAGE",
      status: "PENDING",
    },
  });
  const modelAsGalleryImage = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `models/showroom-gallery-wrong-kind-${randomUUID()}.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  async function patchGallery(galleryAssetId) {
    const created = await adminShowroomRequest("", {
      method: "POST",
      body: JSON.stringify({ name: `Bad Gallery ${randomUUID().slice(0, 8)}` }),
    });
    const config = {
      ...created.body.draft.configSnapshot,
      gallery: [{ id: "gallery-1", assetId: galleryAssetId, sortOrder: 0 }],
      placements: [{
        localId: "p1",
        assetId: asset.id,
        linkedProductId: null,
        instanceLabel: "Decoration",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        isInteractive: false,
      }],
    };
    return adminShowroomRequest(`/${created.body.id}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ config, version: created.body.draft.version }),
    });
  }

  const pending = await patchGallery(pendingImage.id);
  assert.equal(pending.response.status, 200, "autosave must retain gallery edits while server validation is processing");

  const wrongKind = await patchGallery(modelAsGalleryImage.id);
  assert.equal(wrongKind.response.status, 400);
  assert.equal(wrongKind.body.details?.code, "GALLERY_IMAGE_INVALID_KIND");
});

test("publish validation rejects a missing or non-ready HDR environment", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });

  async function showroomWithEnvironment(environmentConfig) {
    const created = await adminShowroomRequest("", {
      method: "POST",
      body: JSON.stringify({ name: `Env ${randomUUID().slice(0, 8)}` }),
    });
    const config = {
      ...created.body.draft.configSnapshot,
      placements: [{
        localId: "p1",
        assetId: asset.id,
        linkedProductId: null,
        instanceLabel: "Decoration",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        isInteractive: false,
      }],
      environmentConfig,
    };
    await adminShowroomRequest(`/${created.body.id}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ config, version: created.body.draft.version }),
    });
    return created.body.id;
  }

  const missingId = await showroomWithEnvironment({
    id: `env-missing-${randomUUID().slice(0, 8)}`,
    showBackground: false,
    intensity: 1,
    backgroundBlurriness: 0.35,
  });
  const missing = await adminShowroomRequest(`/${missingId}/validate`, { method: "POST" });
  assert.equal(missing.body.valid, false);
  assert.ok(missing.body.errors.some((e) => e.code === "ENVIRONMENT_NOT_FOUND"));

  const pendingHdr = await prisma.asset.create({
    data: {
      key: `environments/pending-${randomUUID().slice(0, 8)}.hdr`,
      kind: "HDR",
      status: "PENDING",
    },
  });
  const environment = await prisma.environment.create({
    data: {
      id: `env-${randomUUID().slice(0, 8)}`,
      name: "Pending Env",
      hdrUrl: pendingHdr.key,
      status: "PUBLIC",
      hdrAssetId: pendingHdr.id,
    },
  });
  const notReadyId = await showroomWithEnvironment({
    id: environment.id,
    name: environment.name,
    showBackground: false,
    intensity: 1,
    backgroundBlurriness: 0.35,
  });
  const notReady = await adminShowroomRequest(`/${notReadyId}/validate`, { method: "POST" });
  assert.equal(notReady.body.valid, false);
  assert.ok(notReady.body.errors.some((e) => e.code === "ENVIRONMENT_NOT_READY"));

  // A legacy config with no catalog row but a usable hdrUrl warns, not blocks.
  const legacyId = await showroomWithEnvironment({
    id: `env-legacy-${randomUUID().slice(0, 8)}`,
    name: "Legacy Studio",
    hdrUrl: "environments/studio.hdr",
    showBackground: false,
    intensity: 1,
    backgroundBlurriness: 0.35,
  });
  const legacy = await adminShowroomRequest(`/${legacyId}/validate`, { method: "POST" });
  assert.equal(legacy.body.errors.some((e) => e.code === "ENVIRONMENT_NOT_FOUND"), false);
  assert.ok(legacy.body.warnings.some((e) => e.code === "ENVIRONMENT_UNLINKED"));
});

test("selecting a catalog environment by id alone (no hdrUrl, exactly what the editor's preset dropdown sends) resolves a real hdrPublicUrl", async () => {
  const hdrAsset = await prisma.asset.create({
    data: {
      key: `environments/resolve-${randomUUID().slice(0, 8)}.hdr`,
      kind: "HDR",
      status: "READY",
    },
  });
  const environment = await prisma.environment.create({
    data: {
      id: `env-resolve-${randomUUID().slice(0, 8)}`,
      name: "Resolve Test Env",
      hdrUrl: hdrAsset.key,
      status: "PUBLIC",
      hdrAssetId: hdrAsset.id,
    },
  });

  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Env Resolve ${randomUUID().slice(0, 8)}` }),
  });
  const config = {
    ...created.body.draft.configSnapshot,
    // Deliberately only {id, name, showBackground, intensity, backgroundBlurriness} —
    // no hdrUrl/hdrPublicUrl — matching exactly what the "HDR preset" dropdown writes.
    environmentConfig: {
      id: environment.id,
      name: environment.name,
      showBackground: true,
      intensity: 1,
      backgroundBlurriness: 0.35,
    },
  };
  await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });

  const editor = await adminShowroomRequest(`/${created.body.id}/editor`);
  assert.equal(editor.response.status, 200);
  assert.equal(
    editor.body.draft.configSnapshot.environmentConfig.hdrPublicUrl,
    `http://cdn.example/storage/${hdrAsset.key}`,
  );
});

test("a stale hdrUrl cached alongside a valid environment id is ignored — always re-resolved from the catalog", async () => {
  const hdrAsset = await prisma.asset.create({
    data: {
      key: `environments/fresh-${randomUUID().slice(0, 8)}.hdr`,
      kind: "HDR",
      status: "READY",
    },
  });
  const environment = await prisma.environment.create({
    data: {
      id: `env-fresh-${randomUUID().slice(0, 8)}`,
      name: "Fresh Env",
      hdrUrl: hdrAsset.key,
      status: "PUBLIC",
      hdrAssetId: hdrAsset.id,
    },
  });

  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Env Drift ${randomUUID().slice(0, 8)}` }),
  });
  const config = {
    ...created.body.draft.configSnapshot,
    environmentConfig: {
      id: environment.id,
      name: environment.name,
      // Simulates a previously-cached copy that no longer matches the
      // catalog (e.g. the environment's HDR was swapped out after this
      // showroom last saved). This must never win over a live catalog lookup.
      hdrUrl: "environments/stale-wrong-file.hdr",
      hdrPublicUrl: "http://cdn.example/storage/environments/stale-wrong-file.hdr",
      showBackground: true,
      intensity: 1,
      backgroundBlurriness: 0.35,
    },
  };
  await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: created.body.draft.version }),
  });

  const editor = await adminShowroomRequest(`/${created.body.id}/editor`);
  assert.equal(
    editor.body.draft.configSnapshot.environmentConfig.hdrPublicUrl,
    `http://cdn.example/storage/${hdrAsset.key}`,
  );
});

test("draft PATCH rejects a partial config that omits required keys", async () => {
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Partial ${randomUUID().slice(0, 8)}` }),
  });
  const partial = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config: { description: "only description" }, version: created.body.draft.version }),
  });
  assert.equal(partial.response.status, 400);
});

test("draft PATCH and publish validation reject non-positive placement scale", async () => {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Invalid scale ${randomUUID().slice(0, 8)}` }),
  });
  const invalidConfig = {
    ...created.body.draft.configSnapshot,
    placements: [{
      localId: "invalid-scale",
      assetId: asset.id,
      linkedProductId: null,
      instanceLabel: "Invalid scale",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0, 1, 1],
      visible: true,
      isInteractive: false,
    }],
  };

  const rejected = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config: invalidConfig, version: created.body.draft.version }),
  });
  assert.equal(rejected.response.status, 400);
  assert.equal(rejected.body.details.code, "PLACEMENT_INVALID_SCALE");
  assert.equal(rejected.body.details.field, "placements.0.scale");

  await prisma.showroomDraft.update({
    where: { showroomId: created.body.id },
    data: { configSnapshot: invalidConfig },
  });
  const checklist = await adminShowroomRequest(`/${created.body.id}/validate`, { method: "POST" });
  assert.equal(checklist.response.status, 200);
  assert.equal(checklist.body.valid, false);
  assert.equal(
    checklist.body.errors.some((error) => error.code === "PLACEMENT_INVALID_SCALE" && error.field === "placements.0.scale"),
    true,
  );
});

test("generated showroom image endpoint rejects drafts before it can queue work", async () => {
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Generated Preview Draft ${randomUUID().slice(0, 8)}` }),
  });
  assert.equal(created.response.status, 201);

  const generated = await adminShowroomRequest(`/${created.body.id}/generated-preview`, { method: "POST" });
  assert.equal(generated.response.status, 409);
  assert.equal(generated.body.message, "Only published showrooms can generate an automatic image");
  assert.equal(await prisma.showroomPreviewJob.count({ where: { showroomId: created.body.id } }), 0);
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
