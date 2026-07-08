import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [{ default: prisma }, { SESSION_COOKIE_NAME }, { CSRF_COOKIE_NAME }, { generateSessionToken }, { shutdownServer, startServer }] =
  await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/sessionService.js"),
    import("../src/lib/csrf.js"),
    import("../src/lib/sessionToken.js"),
    import("../src/server.js"),
  ]);

let server;
let base;
const orgIds = [];
const userIds = [];

async function makeOrgUser() {
  const org = await prisma.organization.create({ data: { name: "guard", slug: `guard-${randomUUID()}` } });
  orgIds.push(org.id);
  const user = await prisma.user.create({
    data: {
      email: `orgadmin-${randomUUID()}@example.com`,
      displayName: "Org Admin",
      passwordHash: "hash",
      memberships: { create: { organizationId: org.id, role: "ORG_ADMIN" } },
    },
  });
  userIds.push(user.id);
  const { token, tokenHash } = generateSessionToken();
  await prisma.session.create({ data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 3_600_000) } });
  const csrf = "csrf-" + randomUUID();
  return { cookieHeader: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`, csrf };
}

function orgApi(path, { method = "GET", auth, body } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      Cookie: auth.cookieHeader,
      "X-CSRF-Token": auth.csrf,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function legacyApi(path, method = "GET") {
  return fetch(`${base}${path}`, { method, headers: { "x-admin-api-key": process.env.ADMIN_API_KEY } });
}

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

test("org actor can read but not mutate shared environments", async () => {
  const auth = await makeOrgUser();
  assert.equal((await orgApi("/admin/environments", { auth })).status, 200);
  assert.equal((await orgApi("/admin/environments", { method: "POST", auth, body: {} })).status, 403);
  assert.equal((await orgApi(`/admin/environments/${randomUUID()}`, { method: "DELETE", auth })).status, 403);
});

test("org actor can read but not mutate shared showroom templates", async () => {
  const auth = await makeOrgUser();
  assert.equal((await orgApi("/admin/showroom-templates", { auth })).status, 200);
  assert.equal((await orgApi(`/admin/showroom-templates/${randomUUID()}`, { method: "DELETE", auth })).status, 403);
});

test("org actor can read product presets", async () => {
  const auth = await makeOrgUser();
  assert.equal((await orgApi("/admin/product-presets", { auth })).status, 200);
});

test("system admin is not blocked by the shared-resource guard", async () => {
  // DELETE a non-existent environment: guard passes (system.shared.manage), so
  // it reaches the handler and 404s rather than 403.
  assert.equal((await legacyApi(`/admin/environments/${randomUUID()}`, "DELETE")).status, 404);
});
