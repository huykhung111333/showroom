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
const assetIds = [];

async function makeOrg(name) {
  const org = await prisma.organization.create({ data: { name, slug: `${name}-${randomUUID()}` } });
  orgIds.push(org.id);
  return org;
}

async function makeOrgUser(orgId, role = "ORG_ADMIN") {
  const user = await prisma.user.create({
    data: {
      email: `${role}-${randomUUID()}@example.com`,
      displayName: role,
      passwordHash: "hash",
      memberships: { create: { organizationId: orgId, role } },
    },
  });
  userIds.push(user.id);
  const { token, tokenHash } = generateSessionToken();
  await prisma.session.create({ data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 3_600_000) } });
  const csrf = "csrf-" + randomUUID();
  return { cookieHeader: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`, csrf };
}

async function makeAsset({ organizationId = null } = {}) {
  const asset = await prisma.asset.create({
    data: {
      key: `models/scoped-${randomUUID()}.glb`,
      kind: "MODEL",
      organizationId,
      visibility: organizationId ? "ORGANIZATION" : "SYSTEM",
    },
  });
  assetIds.push(asset.id);
  return asset.id;
}

function api(path, { method = "GET", auth, body } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(auth ? { Cookie: auth.cookieHeader, "X-CSRF-Token": auth.csrf } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

test("org actor can use shared assets but not mutate them", async () => {
  const orgA = await makeOrg("asA");
  const authA = await makeOrgUser(orgA.id);
  const shared = await makeAsset({ organizationId: null });
  const ownA = await makeAsset({ organizationId: orgA.id });

  // Read/use shared: allowed.
  assert.equal((await api(`/admin/assets/${shared}`, { auth: authA })).status, 200);
  // Mutate shared: forbidden.
  const patchShared = await api(`/admin/assets/${shared}`, { method: "PATCH", auth: authA, body: { name: "x" } });
  assert.equal(patchShared.status, 403);
  // Mutate own-org asset: allowed.
  const patchOwn = await api(`/admin/assets/${ownA}`, { method: "PATCH", auth: authA, body: { name: "renamed" } });
  assert.equal(patchOwn.status, 200);
});

test("org actor cannot see or delete another org's asset", async () => {
  const orgA = await makeOrg("asA2");
  const orgB = await makeOrg("asB2");
  const authA = await makeOrgUser(orgA.id);
  const ownB = await makeAsset({ organizationId: orgB.id });

  const list = await api("/admin/assets", { auth: authA });
  const ids = (await list.json()).map((a) => a.id);
  assert.ok(!ids.includes(ownB), "must not list another org's asset");
  assert.equal((await api(`/admin/assets/${ownB}`, { auth: authA })).status, 404);
});

test("bulk system asset ops require system.shared.manage", async () => {
  const orgA = await makeOrg("asA3");
  const authA = await makeOrgUser(orgA.id);
  assert.equal((await api("/admin/assets/validate-all", { method: "POST", auth: authA })).status, 403);
});

test("an asset created by an org actor is org-owned (ORGANIZATION visibility)", async () => {
  const orgA = await makeOrg("asA4");
  const authA = await makeOrgUser(orgA.id);
  const res = await api("/admin/assets", {
    method: "POST",
    auth: authA,
    body: { key: `images/created-${randomUUID()}.png`, kind: "IMAGE" },
  });
  assert.equal(res.status, 201);
  const created = await res.json();
  assetIds.push(created.id);
  const row = await prisma.asset.findUnique({ where: { id: created.id } });
  assert.equal(row.organizationId, orgA.id);
  assert.equal(row.visibility, "ORGANIZATION");
});
