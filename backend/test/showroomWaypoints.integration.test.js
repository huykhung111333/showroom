import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [{ shutdownServer, startServer }] = await Promise.all([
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
