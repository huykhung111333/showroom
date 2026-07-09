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

function admin(path, { method = "GET", body } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      "x-admin-api-key": process.env.ADMIN_API_KEY,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function orgActor() {
  const org = await prisma.organization.create({ data: { name: "member", slug: `member-${randomUUID()}` } });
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
  return `${SESSION_COOKIE_NAME}=${token}`;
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

test("system admin can CRUD organizations through their lifecycle", async () => {
  const created = await admin("/admin/organizations", { method: "POST", body: { name: `Acme ${randomUUID()}` } });
  assert.equal(created.status, 201);
  const org = await created.json();
  orgIds.push(org.id);
  assert.ok(org.slug);
  assert.equal(org.status, "ACTIVE");

  const list = await admin("/admin/organizations?limit=100&offset=0");
  assert.equal(list.status, 200);
  const listed = await list.json();
  assert.ok(listed.data.some((o) => o.id === org.id));
  assert.ok(typeof listed.total === "number");

  assert.equal((await admin(`/admin/organizations/${org.id}`)).status, 200);

  const patched = await admin(`/admin/organizations/${org.id}`, { method: "PATCH", body: { name: "Renamed Co" } });
  assert.equal(patched.status, 200);
  assert.equal((await patched.json()).name, "Renamed Co");

  const disabled = await admin(`/admin/organizations/${org.id}/disable`, { method: "POST" });
  assert.equal((await disabled.json()).status, "DISABLED");
  const enabled = await admin(`/admin/organizations/${org.id}/enable`, { method: "POST" });
  assert.equal((await enabled.json()).status, "ACTIVE");
});

test("duplicate slug is rejected", async () => {
  const slug = `dup-${randomUUID()}`;
  const first = await admin("/admin/organizations", { method: "POST", body: { name: "First", slug } });
  orgIds.push((await first.json()).id);
  const second = await admin("/admin/organizations", { method: "POST", body: { name: "Second", slug } });
  assert.equal(second.status, 409);
});

test("org actors cannot access organization management", async () => {
  const cookie = await orgActor();
  const res = await fetch(`${base}/admin/organizations`, { headers: { Cookie: cookie } });
  assert.equal(res.status, 403);
});
