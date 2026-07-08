import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [
  { default: prisma },
  { resolveSessionActor, SESSION_COOKIE_NAME },
  { generateSessionToken },
  { CSRF_COOKIE_NAME },
  { shutdownServer, startServer },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/sessionService.js"),
  import("../src/lib/sessionToken.js"),
  import("../src/lib/csrf.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
const userIds = [];
const showroomIds = [];

async function makeUser({ status = "ACTIVE", system = true } = {}) {
  const user = await prisma.user.create({
    data: {
      email: `sess-${randomUUID()}@example.com`,
      displayName: "Session User",
      passwordHash: "hash",
      status,
      systemRoles: system ? { create: { role: "SYSTEM_ADMIN" } } : undefined,
    },
  });
  userIds.push(user.id);
  return user;
}

async function makeSession(userId, { expiresAt, revokedAt = null } = {}) {
  const { token, tokenHash } = generateSessionToken();
  await prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt: expiresAt ?? new Date(Date.now() + 3_600_000),
      revokedAt,
    },
  });
  return token;
}

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await shutdownServer(server);
});

test("resolveSessionActor returns an actor for a live session", async () => {
  const user = await makeUser();
  const token = await makeSession(user.id);
  const actor = await resolveSessionActor(token);
  assert.equal(actor.userId, user.id);
  assert.equal(actor.email, user.email);
  assert.deepEqual(actor.systemRoles, ["SYSTEM_ADMIN"]);
  assert.ok(actor.permissions.includes("system.users.manage"));
  assert.ok(actor.sessionId);
});

test("resolveSessionActor rejects expired, revoked, unknown, and disabled", async () => {
  const user = await makeUser();
  const expired = await makeSession(user.id, { expiresAt: new Date(Date.now() - 1000) });
  assert.equal(await resolveSessionActor(expired), null);

  const revoked = await makeSession(user.id, { revokedAt: new Date() });
  assert.equal(await resolveSessionActor(revoked), null);

  assert.equal(await resolveSessionActor("not-a-real-token"), null);
  assert.equal(await resolveSessionActor(""), null);

  const disabled = await makeUser({ status: "DISABLED" });
  const disabledToken = await makeSession(disabled.id);
  assert.equal(await resolveSessionActor(disabledToken), null);
});

test("admin routes accept a valid session cookie and reject none", async () => {
  const user = await makeUser();
  const token = await makeSession(user.id);

  // Cookie-authenticated mutation: supply a matching double-submit CSRF pair.
  const csrf = "test-csrf-token";
  const created = await fetch(`${apiBaseUrl}/admin/showrooms`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`,
      "X-CSRF-Token": csrf,
    },
    body: JSON.stringify({ name: `Session Showroom ${randomUUID()}` }),
  });
  assert.equal(created.status, 201);
  const body = await created.json();
  showroomIds.push(body.id);

  const unauth = await fetch(`${apiBaseUrl}/admin/showrooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "no auth" }),
  });
  assert.equal(unauth.status, 401);
});
