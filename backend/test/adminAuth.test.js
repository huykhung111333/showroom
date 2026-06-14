import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import bcrypt from "bcryptjs";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER = "local";
process.env.JWT_SECRET ??= "test-jwt-secret-32-chars-minimum-xx";
process.env.ADMIN_USERNAME ??= "testadmin";

// Hash synchronously before any imports so server boots with it already set.
const TEST_PASSWORD = "TestPassword123!";
process.env.ADMIN_PASSWORD_HASH = bcrypt.hashSync(TEST_PASSWORD, 10);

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

describe("POST /api/admin/auth — login", () => {
  test("valid credentials return token and expiresIn: 86400", async () => {
    const res = await fetch(authUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: process.env.ADMIN_USERNAME, password: TEST_PASSWORD }),
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.ok(typeof body.token === "string" && body.token.length > 20, "token must be a JWT string");
    assert.equal(body.expiresIn, 86400);
  });

  test("wrong password returns 401", async () => {
    const res = await fetch(authUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: process.env.ADMIN_USERNAME, password: "wrongpassword" }),
    });
    assert.equal(res.status, 401);
  });

  test("wrong username returns 401", async () => {
    const res = await fetch(authUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "notadmin", password: TEST_PASSWORD }),
    });
    assert.equal(res.status, 401);
  });

  test("missing username and password returns 400", async () => {
    const res = await fetch(authUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 400);
  });
});

describe("JWT Bearer token auth", () => {
  let token;

  before(async () => {
    const res = await fetch(authUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: process.env.ADMIN_USERNAME, password: TEST_PASSWORD }),
    });
    ({ token } = await res.json());
  });

  test("JWT token authenticates a protected GET route", async () => {
    const res = await fetch(`${apiUrl}/admin/showrooms`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.ok(res.status < 400, `Expected 2xx, got ${res.status}`);
  });

  test("invalid JWT token returns 401 on protected route", async () => {
    const res = await fetch(`${apiUrl}/admin/showrooms`, {
      headers: { Authorization: "Bearer invalid.jwt.token" },
    });
    assert.equal(res.status, 401);
  });

  test("no auth header returns 401 on protected route", async () => {
    const res = await fetch(`${apiUrl}/admin/showrooms`);
    assert.equal(res.status, 401);
  });

  test("legacy x-admin-api-key still works when NODE_ENV=test", async () => {
    const res = await fetch(`${apiUrl}/admin/showrooms`, {
      headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
    });
    assert.ok(res.status < 400, `Expected 2xx with legacy key in test mode, got ${res.status}`);
  });
});
