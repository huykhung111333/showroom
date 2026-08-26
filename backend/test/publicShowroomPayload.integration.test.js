import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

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

test("12 showroom cards stay below 50 KB and independent of 200/500-placement scenes", async () => {
  const prefix = `Payload-${randomUUID().slice(0, 8)}`;
  const publishedAt = new Date("2026-07-25T00:00:00.000Z");
  const showrooms = Array.from({ length: 12 }, (_, index) => ({
    id: randomUUID(),
    name: `${prefix}-${String(index).padStart(2, "0")}`,
    slug: `${prefix.toLowerCase()}-${String(index).padStart(2, "0")}`,
    description: "Representative public showroom card description. ".repeat(4),
    status: "PUBLISHED",
    spaceType: "BOUNDED_ROOM",
    publishedAt,
  }));
  const asset = await prisma.asset.findFirstOrThrow({
    where: { key: "models/product.glb" },
  });

  try {
    await prisma.showroom.createMany({ data: showrooms });
    await prisma.showroomPlacement.createMany({
      data: [
        ...placements(showrooms[0].id, asset.id, 200),
        ...placements(showrooms[1].id, asset.id, 500),
      ],
    });

    const response = await fetch(
      `${apiBaseUrl}/showrooms?q=${encodeURIComponent(prefix)}&sort=name-asc&limit=12`,
    );
    const text = await response.text();
    const body = JSON.parse(text);

    assert.equal(response.status, 200);
    assert.equal(body.data.length, 12);
    assert.ok(Buffer.byteLength(text) < 50 * 1024, `payload was ${Buffer.byteLength(text)} bytes`);
    assert.deepEqual(
      body.data.slice(0, 2).map((card) => card.placementCount),
      [200, 500],
    );
    for (const card of body.data) {
      assert.deepEqual(Object.keys(card).sort(), [
        "description",
        "id",
        "name",
        "placementCount",
        "publishedAt",
        "slug",
        "spaceType",
        "thumbnailAssetId",
        "thumbnailUrl",
        "visual",
      ]);
      assert.equal("placements" in card, false);
      assert.equal("draft" in card, false);
      assert.equal("publishedConfig" in card, false);
      assert.equal("products" in card, false);
    }
    assert.equal(
      JSON.stringify(body.data[0]).length,
      JSON.stringify(body.data[1]).length,
      "card size must not scale with scene placement count",
    );

    const detail = await (
      await fetch(`${apiBaseUrl}/showrooms/${showrooms[1].slug}`)
    ).json();
    assert.equal(detail.placements.length, 500);
  } finally {
    await prisma.showroom.deleteMany({
      where: { id: { in: showrooms.map((showroom) => showroom.id) } },
    });
  }
});

function placements(showroomId, assetId, count) {
  return Array.from({ length: count }, (_, index) => ({
    id: randomUUID(),
    showroomId,
    assetId,
    instanceLabel: `Placement ${index}`,
    position: [index % 20, 0, Math.floor(index / 20)],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    displayOrder: index,
  }));
}
