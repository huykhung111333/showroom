import assert from "node:assert/strict";
import { after, before, test } from "node:test";

// QUA-001: placement and waypoint sibling scene collections must carry
// required, stable, unique ids, and publish validation must reject
// duplicates with a sanitized, actionable response instead of silently
// colliding (e.g. inside a Set, or as the persisted ShowroomPlacement id).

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

test("publishing with two placements sharing the same id is blocked with PLACEMENT_DUPLICATE_ID", async () => {
  const asset = await prisma.asset.findFirstOrThrow();
  const { id } = await createShowroomWithPlacements([
    placement({ id: "dup", assetId: asset.id }),
    placement({ id: "dup", assetId: asset.id, position: [2, 0, 0] }),
  ]);
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((e) => e.code === "PLACEMENT_DUPLICATE_ID"));
});

test("publishing with a placement missing both id and localId is blocked with PLACEMENT_MISSING_ID", async () => {
  const asset = await prisma.asset.findFirstOrThrow();
  const { id } = await createShowroomWithPlacements([
    { assetId: asset.id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, isInteractive: false },
  ]);
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((e) => e.code === "PLACEMENT_MISSING_ID"));
});

test("publishing with unique placement ids succeeds without a PLACEMENT_DUPLICATE_ID/PLACEMENT_MISSING_ID error", async () => {
  const asset = await prisma.asset.findFirstOrThrow();
  const { id } = await createShowroomWithPlacements([
    placement({ id: "a", assetId: asset.id }),
    placement({ id: "b", assetId: asset.id, position: [2, 0, 0] }),
  ]);
  const result = await validate(id);
  assert.ok(!result.body.errors.some((e) => e.code === "PLACEMENT_DUPLICATE_ID" || e.code === "PLACEMENT_MISSING_ID"));
});

test("publishing guided_waypoints mode with two waypoints sharing the same id is blocked with WAYPOINT_DUPLICATE_ID", async () => {
  const { id } = await createShowroomWithWaypoints({
    mode: "guided_waypoints",
    waypoints: [
      waypoint({ id: "dup", isEntry: true }),
      waypoint({ id: "dup", isEntry: false, position: [2, 0, 0] }),
    ],
  });
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((e) => e.code === "WAYPOINT_DUPLICATE_ID"));
});

test("publishing guided_waypoints mode with a waypoint missing an id is blocked with WAYPOINT_MISSING_ID", async () => {
  const { id } = await createShowroomWithWaypoints({
    mode: "guided_waypoints",
    waypoints: [waypoint({ id: "", isEntry: true })],
  });
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((e) => e.code === "WAYPOINT_MISSING_ID"));
});

function placement({ id, assetId, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] }) {
  return { id, localId: id, assetId, position, rotation, scale, visible: true, isInteractive: false };
}

function waypoint({ id, isEntry = false, position = [0, 0, 0], facingYaw = 0, label = "", connectsTo = [] }) {
  return { id, position, facingYaw, label, isEntry, connectsTo };
}

async function createShowroomWithPlacements(placements) {
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Placement Identity ${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }),
  });
  assert.equal(created.response.status, 201);
  const draft = created.body.draft;
  const config = { ...draft.configSnapshot, placements };
  const saved = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: draft.version }),
  });
  assert.equal(saved.response.status, 200);
  return { id: created.body.id };
}

async function createShowroomWithWaypoints(navigationPatch) {
  const asset = await prisma.asset.findFirstOrThrow();
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Waypoint Identity ${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }),
  });
  assert.equal(created.response.status, 201);
  const draft = created.body.draft;
  const config = {
    ...draft.configSnapshot,
    placements: [placement({ id: "placement-1", assetId: asset.id })],
    roomConfig: {
      ...draft.configSnapshot.roomConfig,
      navigation: { ...draft.configSnapshot.roomConfig.navigation, ...navigationPatch },
    },
  };
  const saved = await adminShowroomRequest(`/${created.body.id}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config, version: draft.version }),
  });
  assert.equal(saved.response.status, 200);
  return { id: created.body.id };
}

async function validate(id) {
  return adminShowroomRequest(`/${id}/validate`, { method: "POST" });
}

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
