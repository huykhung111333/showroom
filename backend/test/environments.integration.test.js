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

async function request(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
}

function adminHeaders() {
  return { "x-admin-api-key": process.env.ADMIN_API_KEY };
}

function validEnvironment(id, overrides = {}) {
  return {
    id,
    name: `Environment ${id}`,
    hdrKey: "hdr/studio.hdr",
    ambientIntensity: 0.8,
    directionalIntensity: 1.4,
    directionalPosition: [4, 6, 4],
    ...overrides,
  };
}

test("returns full public HDR URLs from stored asset keys", async () => {
  const { response, body } = await request("/environments");

  assert.equal(response.status, 200);
  const defaultEnv = body.find((e) => e.isDefault);
  assert.ok(defaultEnv, "Expected a default environment in the list");
  assert.ok(
    defaultEnv.hdrUrl.startsWith("http://cdn.example/storage/"),
    `Expected absolute public URL, got: ${defaultEnv.hdrUrl}`,
  );
  assert.equal("hdrKey" in defaultEnv, false);
  assert.equal(defaultEnv.environmentIntensity, 1);
  assert.equal(defaultEnv.backgroundMode, "color");
  assert.equal(defaultEnv.backgroundColor, "#f2f0eb");
  assert.equal(defaultEnv.backgroundBlurriness, 0.35);
});

test("requires an admin API key for all admin environment reads", async () => {
  let result = await request("/admin/environments");
  assert.equal(result.response.status, 401);
  assert.ok(result.body.requestId);

  result = await request("/admin/environments/studio");
  assert.equal(result.response.status, 401);

  result = await request("/admin/environments", { headers: adminHeaders() });
  assert.equal(result.response.status, 200);
  assert.ok(result.body.length > 0, "Expected at least one seeded environment");
  const firstEnv = result.body[0];
  assert.ok(firstEnv.hdrKey, "Expected hdrKey in admin response");
  assert.ok(
    firstEnv.hdrUrl.startsWith("http://cdn.example/storage/"),
    `Expected absolute public URL, got: ${firstEnv.hdrUrl}`,
  );
  assert.equal(typeof firstEnv.environmentIntensity, "number");
  assert.equal(typeof firstEnv.backgroundMode, "string");
});

test("creates, updates, and deletes a valid environment", async () => {
  const id = `environment-${randomUUID()}`;

  try {
    let result = await request("/admin/environments", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify(validEnvironment(id)),
    });
    assert.equal(result.response.status, 201);
    assert.equal(result.body.hdrKey, "hdr/studio.hdr");
    assert.equal(result.body.environmentIntensity, 1);
    assert.equal(result.body.backgroundMode, "color");
    assert.equal(result.body.backgroundColor, "#f2f0eb");

    result = await request(`/admin/environments/${id}`, {
      method: "PATCH",
      headers: adminHeaders(),
      body: JSON.stringify({
        name: "Updated Environment",
        ambientIntensity: 0.5,
        directionalPosition: [-2, 3, 1],
        environmentIntensity: 1.25,
        backgroundMode: "blurred-hdr",
        backgroundColor: "#e8eef5",
        backgroundBlurriness: 0.5,
      }),
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.name, "Updated Environment");
    assert.deepEqual(result.body.directionalPosition, [-2, 3, 1]);
    assert.equal(result.body.environmentIntensity, 1.25);
    assert.equal(result.body.backgroundMode, "blurred-hdr");
    assert.equal(result.body.backgroundColor, "#e8eef5");
    assert.equal(result.body.backgroundBlurriness, 0.5);

    result = await request(`/admin/environments/${id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
    assert.equal(result.response.status, 204);
  } finally {
    await prisma.environment.deleteMany({ where: { id } });
  }
});

test("rejects invalid environment payloads and duplicate IDs", async () => {
  const id = `environment-${randomUUID()}`;
  const invalidPayloads = [
    validEnvironment(id, { hdrKey: "https://example.com/dawn.hdr" }),
    validEnvironment(id, { directionalPosition: [1, 2] }),
    validEnvironment(id, { ambientIntensity: -1 }),
    validEnvironment(id, { environmentIntensity: -1 }),
    validEnvironment(id, { backgroundMode: "wallpaper" }),
    validEnvironment(id, { backgroundColor: "blue" }),
    validEnvironment(id, { backgroundBlurriness: 1.5 }),
  ];

  for (const payload of invalidPayloads) {
    const result = await request("/admin/environments", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    });
    assert.equal(result.response.status, 400);
  }

  try {
    let result = await request("/admin/environments", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify(validEnvironment(id)),
    });
    assert.equal(result.response.status, 201);

    result = await request("/admin/environments", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify(validEnvironment(id)),
    });
    assert.equal(result.response.status, 409);
  } finally {
    await prisma.environment.deleteMany({ where: { id } });
  }
});

test("protects the default environment and supports atomically replacing it", async () => {
  const id = `default-${randomUUID()}`;

  // Look up the current default dynamically so the test is not tied to a specific env ID.
  const currentDefault = await prisma.environment.findFirst({ where: { isDefault: true } });
  assert.ok(currentDefault, "Expected a seeded default environment");
  const defaultId = currentDefault.id;

  try {
    let result = await request(`/admin/environments/${defaultId}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
    assert.equal(result.response.status, 409);
    assert.match(result.body.message, /default environment/i);

    result = await request("/admin/environments", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify(validEnvironment(id, { isDefault: true })),
    });
    assert.equal(result.response.status, 201);
    assert.equal(result.body.isDefault, true);

    const oldDefault = await prisma.environment.findUnique({ where: { id: defaultId } });
    assert.equal(oldDefault.isDefault, false);

    result = await request(`/admin/environments/${id}`, {
      method: "PATCH",
      headers: adminHeaders(),
      body: JSON.stringify({ isDefault: false }),
    });
    assert.equal(result.response.status, 400);

    result = await request(`/admin/environments/${id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
    assert.equal(result.response.status, 409);

    await request(`/admin/environments/${defaultId}`, {
      method: "PATCH",
      headers: adminHeaders(),
      body: JSON.stringify({ isDefault: true }),
    });
  } finally {
    await prisma.environment.deleteMany({ where: { id } });
    await prisma.environment.update({
      where: { id: defaultId },
      data: { isDefault: true },
    });
  }
});
