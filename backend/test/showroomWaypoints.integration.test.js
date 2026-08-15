import assert from "node:assert/strict";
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

test("new showroom draft defaults roomConfig.navigation to free_roam with an empty waypoint graph", async () => {
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Waypoint Defaults ${Date.now()}` }),
  });
  assert.equal(created.response.status, 201);

  const navigation = created.body.draft.configSnapshot.roomConfig.navigation;
  assert.equal(navigation.mode, "free_roam");
  assert.deepEqual(navigation.waypoints, []);
  assert.equal(typeof navigation.transitionSpeed, "number");
  assert.equal(typeof navigation.minTransitionMs, "number");
  assert.equal(typeof navigation.maxTransitionMs, "number");
  assert.equal(navigation.easingId, "cinematic");
  assert.equal(navigation.introMode, "start_at_entry");
});

test("publishing guided_waypoints mode with no waypoints is blocked with MISSING_WAYPOINTS", async () => {
  const { id } = await createValidatableShowroom({ mode: "guided_waypoints", waypoints: [] });
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((e) => e.code === "MISSING_WAYPOINTS"));
});

test("publishing guided_waypoints mode with zero entry waypoints is blocked with INVALID_ENTRY_WAYPOINT", async () => {
  const { id } = await createValidatableShowroom({
    mode: "guided_waypoints",
    waypoints: [waypoint({ id: "wp1", isEntry: false }), waypoint({ id: "wp2", isEntry: false })],
  });
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((e) => e.code === "INVALID_ENTRY_WAYPOINT"));
});

test("publishing guided_waypoints mode with two entry waypoints is blocked with INVALID_ENTRY_WAYPOINT", async () => {
  const { id } = await createValidatableShowroom({
    mode: "guided_waypoints",
    waypoints: [waypoint({ id: "wp1", isEntry: true }), waypoint({ id: "wp2", isEntry: true })],
  });
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((e) => e.code === "INVALID_ENTRY_WAYPOINT"));
});

test("publishing guided_waypoints mode with an out-of-bounds waypoint is blocked with INVALID_WAYPOINT_POSITION", async () => {
  const { id } = await createValidatableShowroom({
    mode: "guided_waypoints",
    waypoints: [waypoint({ id: "wp1", isEntry: true, position: [1000, 0, 1000] })],
  });
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((e) => e.code === "INVALID_WAYPOINT_POSITION"));
});

test("publishing guided_waypoints mode with a connectsTo referencing an unknown waypoint is blocked with INVALID_WAYPOINT_EDGE", async () => {
  const { id } = await createValidatableShowroom({
    mode: "guided_waypoints",
    waypoints: [waypoint({ id: "wp1", isEntry: true, connectsTo: ["does-not-exist"] })],
  });
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((e) => e.code === "INVALID_WAYPOINT_EDGE"));
});

test("publishing guided_waypoints mode rejects marker settings outside the renderer contract", async () => {
  const { id } = await createValidatableShowroom({
    mode: "guided_waypoints",
    markerShape: "freeform",
    markerGlowIntensity: 4,
    waypoints: [waypoint({ id: "wp1", isEntry: true, facingPitch: 100 })],
  });
  const result = await validate(id);
  assert.equal(result.body.valid, false);
  assert.ok(result.body.errors.some((entry) => entry.code === "INVALID_MARKER_CONFIG"));
  assert.ok(result.body.errors.some((entry) => entry.code === "INVALID_WAYPOINT_FACING"));
});

test("publishing guided_waypoints mode with an unreachable waypoint succeeds with an UNREACHABLE_WAYPOINT warning", async () => {
  const { id } = await createValidatableShowroom({
    mode: "guided_waypoints",
    waypoints: [
      waypoint({ id: "wp1", isEntry: true, connectsTo: [] }),
      waypoint({ id: "wp2", isEntry: false, position: [3, 0, 0], connectsTo: [] }),
    ],
  });
  const result = await validate(id);
  assert.equal(result.body.valid, true);
  assert.ok(result.body.warnings.some((w) => w.code === "UNREACHABLE_WAYPOINT"));

  const published = await adminShowroomRequest(`/${id}/publish`, { method: "POST" });
  assert.equal(published.response.status, 200);
});

test("publishing guided_waypoints mode with more than 20 waypoints succeeds with a MANY_WAYPOINTS warning", async () => {
  const waypoints = Array.from({ length: 21 }, (_, index) =>
    waypoint({ id: `wp${index}`, isEntry: index === 0, position: [index % 10, 0, 0], connectsTo: index === 0 ? [] : ["wp0"] }),
  );
  const { id } = await createValidatableShowroom({ mode: "guided_waypoints", waypoints });
  const result = await validate(id);
  assert.equal(result.body.valid, true);
  assert.ok(result.body.warnings.some((w) => w.code === "MANY_WAYPOINTS"));
});

test("publishing free_roam mode ignores waypoint rules entirely, even with an invalid waypoint graph left over in config", async () => {
  const { id } = await createValidatableShowroom({
    mode: "free_roam",
    waypoints: [waypoint({ id: "wp1", isEntry: false, position: [1000, 0, 1000] })],
  });
  const result = await validate(id);
  assert.equal(result.body.valid, true);
  assert.ok(!result.body.errors.some((e) => e.code?.startsWith?.("INVALID_WAYPOINT") || e.code === "MISSING_WAYPOINTS" || e.code === "INVALID_ENTRY_WAYPOINT"));
});

test("validation and publish reject duplicate scene IDs with actionable sanitized details", async () => {
  const duplicateId = "duplicate-scene-id";
  const { id } = await createValidatableShowroom(
    {
      mode: "free_roam",
      waypoints: [
        waypoint({ id: duplicateId }),
        waypoint({ id: duplicateId, position: [1, 0, 0] }),
      ],
    },
    (config) => ({
      ...config,
      placements: [
        { ...config.placements[0], id: duplicateId },
        { ...config.placements[0], id: duplicateId, localId: "placement-2", position: [2, 0, 0] },
      ],
      lightingConfig: {
        ...config.lightingConfig,
        ceilingLights: [
          { id: duplicateId, type: "panel", position: [0, 2.95, 0], rotation: [-Math.PI / 2, 0, 0], intensity: 1 },
          { id: duplicateId, type: "panel", position: [1, 2.95, 0], rotation: [-Math.PI / 2, 0, 0], intensity: 1 },
        ],
      },
    }),
  );

  const result = await validate(id);
  assert.equal(result.response.status, 200);
  assert.equal(result.body.valid, false);
  assert.deepEqual(
    new Set(result.body.errors.map((entry) => entry.code)),
    new Set(["PLACEMENT_DUPLICATE_ID", "CEILING_LIGHT_DUPLICATE_ID", "WAYPOINT_DUPLICATE_ID"]),
  );
  assert.ok(result.body.errors.every((entry) => !entry.message.includes(duplicateId)));
  assert.ok(result.body.errors.every((entry) => /\[\d+\]\.id$/.test(entry.field)));

  const published = await adminShowroomRequest(`/${id}/publish`, { method: "POST" });
  assert.equal(published.response.status, 400);
  assert.equal(published.body.message, "Showroom cannot be published");
  assert.ok(published.body.details.validationErrors.some((entry) => entry.code === "PLACEMENT_DUPLICATE_ID"));
});

function waypoint({ id, isEntry = false, position = [0, 0, 0], facingYaw = 0, facingPitch = 0, label = "", connectsTo = [] }) {
  return { id, position, facingYaw, facingPitch, label, isEntry, connectsTo };
}

async function createValidatableShowroom(navigationPatch, transformConfig = (config) => config) {
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: "models/product.glb" } });
  const created = await adminShowroomRequest("", {
    method: "POST",
    body: JSON.stringify({ name: `Waypoint Validation ${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }),
  });
  assert.equal(created.response.status, 201);
  const draft = created.body.draft;
  const config = transformConfig({
    ...draft.configSnapshot,
    placements: [
      {
        localId: "placement-1",
        assetId: asset.id,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        isInteractive: false,
      },
    ],
    roomConfig: {
      ...draft.configSnapshot.roomConfig,
      navigation: { ...draft.configSnapshot.roomConfig.navigation, ...navigationPatch },
    },
  });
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
