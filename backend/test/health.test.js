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
let baseUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://localhost:${server.address().port}/api`;
  healthUrl = `${baseUrl}/health`;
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

test("T14: GET /api/live is 200 and depends on no external service", async () => {
  // Even with the database down, liveness must stay 200 — a dependency blip
  // must not trigger a process restart.
  const original = prisma.$queryRaw;
  prisma.$queryRaw = async () => { throw new Error("simulated DB failure"); };
  try {
    const response = await fetch(`${baseUrl}/live`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, "live");
    assert.ok(typeof body.uptimeSeconds === "number");
  } finally {
    prisma.$queryRaw = original;
  }
});

test("T14: GET /api/ready is 200 when the database is up and 503 when it is down", async () => {
  const ok = await fetch(`${baseUrl}/ready`);
  const okBody = await ok.json();
  assert.equal(ok.status, 200);
  assert.equal(okBody.status, "ready");
  assert.equal(okBody.checks.database.status, "ok");

  const original = prisma.$queryRaw;
  prisma.$queryRaw = async () => { throw new Error("simulated DB failure"); };
  try {
    const down = await fetch(`${baseUrl}/ready`);
    const downBody = await down.json();
    assert.equal(down.status, 503);
    assert.equal(downBody.status, "not-ready");
    assert.equal(downBody.checks.database.status, "error");
  } finally {
    prisma.$queryRaw = original;
  }
});

test("T14: readiness is NOT gated on storage (a storage blip stays ready)", async () => {
  const original = storageProvider.ensureReady;
  storageProvider.ensureReady = async () => { throw new Error("simulated storage failure"); };
  try {
    const response = await fetch(`${baseUrl}/ready`);
    assert.equal(response.status, 200, "storage degradation must not fail readiness");
  } finally {
    storageProvider.ensureReady = original;
  }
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
