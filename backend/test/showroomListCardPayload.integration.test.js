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
const runId = randomUUID().slice(0, 8);

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await shutdownServer(server);
});

test("API-001/API-002: public showroom list stays a lightweight card projection regardless of placement count", async () => {
  const asset = await prisma.asset.findFirstOrThrow();

  const heavyShowroom = await createPublishedShowroom(`${runId}-heavy-500`, "Heavy Showroom 500");
  const midShowroom = await createPublishedShowroom(`${runId}-mid-200`, "Mid Showroom 200");
  await createPlacements(heavyShowroom.id, asset.id, 500);
  await createPlacements(midShowroom.id, asset.id, 200);

  const lightShowrooms = await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      createPublishedShowroom(`${runId}-light-${index}`, `Light Showroom ${index}`),
    ),
  );

  // Prisma's client does not expose an $off() to detach this later; the
  // listener is harmless to leave attached for the rest of this test file's
  // (isolated) process.
  const queries = [];
  prisma.$on("query", (event) => queries.push(event.query));

  const response = await fetch(`${apiBaseUrl}/showrooms?limit=12&q=${encodeURIComponent(runId)}`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.data.length, 12, "expected all 12 seeded showrooms for this run");

  // Structural exclusion: the card projection must never carry placement
  // objects, drafts, or full published snapshots (API-001).
  for (const item of body.data) {
    assert.equal(item.placements, undefined, "card response must not include placements");
    assert.equal(item.draft, undefined, "card response must not include draft");
    assert.equal(item.publishedConfig, undefined, "card response must not include publishedConfig");
    assert.ok(typeof item.placementsCount === "number", "card response must expose a placement count");
  }

  const heavyCard = body.data.find((item) => item.id === heavyShowroom.id);
  const midCard = body.data.find((item) => item.id === midShowroom.id);
  assert.equal(heavyCard.placementsCount, 500);
  assert.equal(midCard.placementsCount, 200);

  // Payload budget (API-002): a 12-item card response stays well under 50 KB
  // even though the underlying showrooms carry 500/200 placements each.
  const payloadBytes = Buffer.byteLength(JSON.stringify(body), "utf8");
  assert.ok(payloadBytes < 50 * 1024, `expected < 50 KB, got ${payloadBytes} bytes`);

  // No N+1 (API-002): exactly one SELECT for the page plus one COUNT for the
  // total, regardless of how many showrooms or placements are in scope.
  const selectQueries = queries.filter((sql) => /^SELECT/i.test(sql) && /"Showroom"/.test(sql));
  assert.equal(
    selectQueries.length,
    2,
    `expected exactly 2 Showroom queries (list + count), got ${selectQueries.length}:\n${selectQueries.join("\n")}`,
  );

  void lightShowrooms;
});

async function createPublishedShowroom(slugSuffix, name) {
  return prisma.showroom.create({
    data: {
      id: randomUUID(),
      name: `${name} ${slugSuffix}`,
      slug: `showroom-card-payload-${slugSuffix}`,
      description: "Fixture for the public showroom list card payload test.",
      status: "PUBLISHED",
      spaceType: "INFINITE_STUDIO",
      publishedAt: new Date(),
    },
  });
}

async function createPlacements(showroomId, assetId, count) {
  await prisma.showroomPlacement.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      id: randomUUID(),
      showroomId,
      assetId,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      displayOrder: index,
    })),
  });
}
