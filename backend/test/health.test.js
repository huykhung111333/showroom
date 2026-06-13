import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER = "local";

const [
  { default: prisma },
  { shutdownServer, startServer },
  { storageProvider },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
  import("../src/lib/storageProvider.js"),
]);

let server;
let healthUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  healthUrl = `http://localhost:${server.address().port}/api/health`;
});

after(async () => {
  await shutdownServer(server);
});

test("GET /api/health returns 200 with structured checks when all dependencies are healthy", async () => {
  const response = await fetch(healthUrl);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.match(body.message, /ready/i);
  assert.equal(body.checks.api.status, "ok");
  assert.equal(body.checks.database.status, "ok");
  assert.equal(body.checks.storage.status, "ok");
  assert.equal(body.checks.storage.provider, "local");
  assert.ok(typeof body.checks.database.responseTimeMs === "number", "database responseTimeMs must be a number");
  assert.ok(typeof body.checks.storage.responseTimeMs === "number", "storage responseTimeMs must be a number");
  assert.ok(typeof body.responseTimeMs === "number", "top-level responseTimeMs must be a number");
});

test("GET /api/health returns 503 when database is unavailable", async () => {
  const original = prisma.$queryRaw;
  prisma.$queryRaw = async () => {
    throw new Error("simulated DB failure");
  };

  try {
    const response = await fetch(healthUrl);
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.success, false);
    assert.equal(body.checks.database.status, "error");
    assert.equal(body.checks.storage.status, "ok");
    assert.equal(body.checks.database.responseTimeMs, null);
  } finally {
    prisma.$queryRaw = original;
  }
});

test("GET /api/health returns 503 when storage is unavailable", async () => {
  const original = storageProvider.ensureReady;
  storageProvider.ensureReady = async () => {
    throw new Error("simulated storage failure");
  };

  try {
    const response = await fetch(healthUrl);
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.success, false);
    assert.equal(body.checks.database.status, "ok");
    assert.equal(body.checks.storage.status, "error");
    assert.equal(body.checks.storage.responseTimeMs, null);
  } finally {
    storageProvider.ensureReady = original;
  }
});

test("GET /api/health does not expose credentials or internal configuration", async () => {
  const response = await fetch(healthUrl);
  const body = await response.json();
  const text = JSON.stringify(body);

  assert.ok(!text.includes("postgresql://"), "must not expose DATABASE_URL");
  assert.ok(!text.includes("password"), "must not expose passwords");
  assert.ok(!text.includes("secret"), "must not expose secrets");
  assert.ok(!text.includes("ADMIN_API_KEY"), "must not expose admin key name");
});
