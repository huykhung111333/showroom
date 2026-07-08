import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER = "local";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiUrl;
let authUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiUrl = `http://localhost:${server.address().port}/api`;
  authUrl = `${apiUrl}/admin/auth`;
});

after(async () => {
  await shutdownServer(server);
  await prisma.$disconnect();
});

describe("legacy env-admin auth", () => {
  test("POST /api/admin/auth no longer returns a JWT token", async () => {
    const res = await fetch(authUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "testadmin", password: "TestPassword123!" }),
    });

    assert.equal(res.status, 404);
  });
});

describe("admin auth guard", () => {
  test("Bearer tokens are rejected on protected routes", async () => {
    const res = await fetch(`${apiUrl}/admin/assets`, {
      headers: { Authorization: "Bearer legacy.jwt.token" },
    });
    assert.equal(res.status, 401);
  });

  test("no auth header returns 401 on protected route", async () => {
    const res = await fetch(`${apiUrl}/admin/assets`);
    assert.equal(res.status, 401);
  });

  test("legacy x-admin-api-key still works when NODE_ENV=test", async () => {
    const res = await fetch(`${apiUrl}/admin/assets`, {
      headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
    });
    assert.ok(res.status < 400, `Expected 2xx with test helper key, got ${res.status}`);
  });
});
