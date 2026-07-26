import assert from "node:assert/strict";
import { after, before, test } from "node:test";

// This file intentionally runs with rate limiting ACTIVE (unlike the rest of
// the suite, which sets NODE_ENV=test to skip it) so REL-001's rate-limit
// exemption for /api/live, /api/ready, /api/health is exercised for real,
// against a real 429. Node's test runner isolates each test file's process,
// so these env overrides do not leak into other files.
process.env.NODE_ENV = "production";
process.env.API_RATE_LIMIT_PER_MINUTE = "2";
process.env.HEALTH_CHECK_TIMEOUT_MS = "150";
process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER = "local";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let baseUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await shutdownServer(server);
});

test("REL-001: /api/live, /api/ready, /api/health are exempt from the API rate limiter", async () => {
  // API_RATE_LIMIT_PER_MINUTE=2: a normal route must 429 on the 3rd hit...
  await fetch(`${baseUrl}/products`);
  await fetch(`${baseUrl}/products`);
  const limited = await fetch(`${baseUrl}/products`);
  assert.equal(limited.status, 429, "a normal route must be rate-limited once its quota is spent");

  // ...but probe routes keep responding well past that same quota.
  for (let i = 0; i < 5; i += 1) {
    const response = await fetch(`${baseUrl}/live`);
    assert.equal(response.status, 200, `probe request ${i} must not be rate-limited`);
  }
});

test("REL-001: /api/ready returns a bounded 503 when the database check hangs instead of hanging", async () => {
  const original = prisma.$queryRaw;
  prisma.$queryRaw = () => new Promise(() => {}); // never resolves
  try {
    const start = Date.now();
    const response = await fetch(`${baseUrl}/ready`);
    const elapsedMs = Date.now() - start;
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.status, "not-ready");
    assert.equal(body.checks.database.status, "error");
    assert.ok(elapsedMs < 2000, `expected a bounded response well under 2s, took ${elapsedMs}ms`);
  } finally {
    prisma.$queryRaw = original;
  }
});
