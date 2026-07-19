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

const PASSWORD = "temporary-pass-123";
let server;
let base;
const orgIds = [];
const userIds = [];

function admin(path, { method = "GET", body } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: { "x-admin-api-key": process.env.ADMIN_API_KEY, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function makeOrg(name) {
  const org = await prisma.organization.create({ data: { name, slug: `${name}-${randomUUID()}` } });
  orgIds.push(org.id);
  return org;
}

async function orgAdmin(orgId) {
  const user = await prisma.user.create({
    data: {
      email: `boss-${randomUUID()}@example.com`,
      displayName: "Boss",
      passwordHash: "hash",
      memberships: { create: { organizationId: orgId, role: "ORG_ADMIN" } },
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

function track(id) {
  if (id) userIds.push(id);
  return id;
}

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.organizationMembership.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.systemRoleAssignment.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

test("system admin creates org users and system users", async () => {
  const orgA = await makeOrg("uorgA");
  const created = await admin("/admin/users", {
    method: "POST",
    body: {
      email: `Editor-${randomUUID()}@Example.com`,
      displayName: "Client Editor",
      temporaryPassword: PASSWORD,
      organizationId: orgA.id,
      organizationRole: "ORG_EDITOR",
    },
  });
  assert.equal(created.status, 201);
  const user = await created.json();
  track(user.id);
  assert.equal(user.email, user.email.toLowerCase(), "email is normalized");
  assert.equal(user.status, "PENDING_PASSWORD_CHANGE", "temp-password users must change it before first use");
  assert.equal(user.organization.id, orgA.id);
  assert.equal(user.organizationRole, "ORG_EDITOR");

  const sysUser = await admin("/admin/users", {
    method: "POST",
    body: { email: `sys-${randomUUID()}@example.com`, displayName: "Sys", temporaryPassword: PASSWORD, systemRoles: ["SYSTEM_ADMIN"] },
  });
  assert.equal(sysUser.status, 201);
  track((await sysUser.json()).id);
});

test("email must be unique and password must meet policy", async () => {
  const email = `dupe-${randomUUID()}@example.com`;
  track((await (await admin("/admin/users", { method: "POST", body: { email, displayName: "A", temporaryPassword: PASSWORD, systemRoles: ["SYSTEM_EDITOR"] } })).json()).id);
  assert.equal((await admin("/admin/users", { method: "POST", body: { email, displayName: "B", temporaryPassword: PASSWORD, systemRoles: ["SYSTEM_EDITOR"] } })).status, 409);
  assert.equal((await admin("/admin/users", { method: "POST", body: { email: `x-${randomUUID()}@e.com`, displayName: "C", temporaryPassword: "short" } })).status, 400);
});

test("org admin manages only its own org and cannot escalate", async () => {
  const orgA = await makeOrg("uorgB");
  const orgB = await makeOrg("uorgC");
  const auth = await orgAdmin(orgA.id);

  // A user in org B, invisible to org A's admin.
  const bUser = await admin("/admin/users", {
    method: "POST",
    body: { email: `b-${randomUUID()}@e.com`, displayName: "B User", temporaryPassword: PASSWORD, organizationId: orgB.id, organizationRole: "ORG_EDITOR" },
  });
  const bUserId = track((await bUser.json()).id);

  const list = await orgApi("/admin/users", { auth });
  assert.equal(list.status, 200);
  const ids = (await list.json()).data.map((u) => u.id);
  assert.ok(!ids.includes(bUserId), "org admin must not see another org's users");

  // Create within own org: allowed.
  const ok = await orgApi("/admin/users", {
    method: "POST",
    auth,
    body: { email: `mine-${randomUUID()}@e.com`, displayName: "Mine", temporaryPassword: PASSWORD, organizationId: orgA.id, organizationRole: "ORG_EDITOR" },
  });
  assert.equal(ok.status, 201);
  track((await ok.json()).id);

  // Create in another org: forbidden.
  const crossOrg = await orgApi("/admin/users", {
    method: "POST",
    auth,
    body: { email: `evil-${randomUUID()}@e.com`, displayName: "Evil", temporaryPassword: PASSWORD, organizationId: orgB.id, organizationRole: "ORG_EDITOR" },
  });
  assert.equal(crossOrg.status, 403);

  // Assign system roles: forbidden.
  const escalate = await orgApi("/admin/users", {
    method: "POST",
    auth,
    body: { email: `esc-${randomUUID()}@e.com`, displayName: "Esc", temporaryPassword: PASSWORD, organizationId: orgA.id, organizationRole: "ORG_ADMIN", systemRoles: ["SYSTEM_ADMIN"] },
  });
  assert.equal(escalate.status, 403);

  // Touch another org's user: 404.
  assert.equal((await orgApi(`/admin/users/${bUserId}`, { auth })).status, 404);
});

test("org admin cannot manage a system-role user who also belongs to its org", async () => {
  const org = await makeOrg("uorg-system-target");
  const auth = await orgAdmin(org.id);
  const target = await prisma.user.create({
    data: {
      email: `system-target-${randomUUID()}@example.com`,
      displayName: "System Target",
      passwordHash: "hash",
      systemRoles: { create: { role: "SYSTEM_ADMIN" } },
      memberships: { create: { organizationId: org.id, role: "ORG_EDITOR" } },
    },
  });
  track(target.id);
  await prisma.session.create({ data: { userId: target.id, tokenHash: `system-target-${randomUUID()}`, expiresAt: new Date(Date.now() + 3_600_000) } });

  assert.equal((await orgApi(`/admin/users/${target.id}`, { method: "PATCH", auth, body: { displayName: "Downgraded" } })).status, 403);
  assert.equal((await orgApi(`/admin/users/${target.id}/disable`, { method: "POST", auth })).status, 403);
  assert.equal((await orgApi(`/admin/users/${target.id}/logout-all`, { method: "POST", auth })).status, 403);

  const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: target.id }, include: { systemRoles: true } });
  assert.equal(unchanged.displayName, "System Target");
  assert.deepEqual(unchanged.systemRoles.map((assignment) => assignment.role), ["SYSTEM_ADMIN"]);
  assert.equal(await prisma.session.count({ where: { userId: target.id, revokedAt: null } }), 1);
});

test("system admin cannot create or update ambiguous staff role combinations", async () => {
  const org = await makeOrg("uorg-invariants");

  const mixed = await admin("/admin/users", {
    method: "POST",
    body: {
      email: `mixed-${randomUUID()}@example.com`,
      displayName: "Mixed Role",
      temporaryPassword: PASSWORD,
      systemRoles: ["SYSTEM_ADMIN"],
      organizationId: org.id,
      organizationRole: "ORG_ADMIN",
    },
  });
  assert.equal(mixed.status, 400);

  const roleless = await admin("/admin/users", {
    method: "POST",
    body: {
      email: `roleless-${randomUUID()}@example.com`,
      displayName: "Roleless",
      temporaryPassword: PASSWORD,
    },
  });
  assert.equal(roleless.status, 400);

  const orgUserResponse = await admin("/admin/users", {
    method: "POST",
    body: {
      email: `org-user-${randomUUID()}@example.com`,
      displayName: "Org User",
      temporaryPassword: PASSWORD,
      organizationId: org.id,
      organizationRole: "ORG_EDITOR",
    },
  });
  assert.equal(orgUserResponse.status, 201);
  const orgUser = await orgUserResponse.json();
  track(orgUser.id);
  const escalated = await admin(`/admin/users/${orgUser.id}`, {
    method: "PATCH",
    body: { systemRoles: ["SYSTEM_EDITOR"] },
  });
  assert.equal(escalated.status, 400);
});

test("list sorts by an allowlisted column in either direction", async () => {
  const suffix = randomUUID();
  const names = [`Zeta-${suffix}`, `Alpha-${suffix}`, `Mike-${suffix}`];
  for (const name of names) {
    const res = await admin("/admin/users", {
      method: "POST",
      body: { email: `${name}@example.com`, displayName: name, temporaryPassword: PASSWORD, systemRoles: ["SYSTEM_EDITOR"] },
    });
    track((await res.json()).id);
  }

  const asc = await admin(`/admin/users?q=${suffix}&sort=displayName&order=asc&limit=10`);
  assert.deepEqual((await asc.json()).data.map((u) => u.displayName), [`Alpha-${suffix}`, `Mike-${suffix}`, `Zeta-${suffix}`]);

  const desc = await admin(`/admin/users?q=${suffix}&sort=displayName&order=desc&limit=10`);
  assert.deepEqual((await desc.json()).data.map((u) => u.displayName), [`Zeta-${suffix}`, `Mike-${suffix}`, `Alpha-${suffix}`]);
});

test("list pagination stays stable across offset pages when every row ties on the sort column", async () => {
  const suffix = randomUUID();
  const ids = [];
  for (let i = 0; i < 5; i++) {
    const res = await admin("/admin/users", {
      method: "POST",
      body: { email: `tie-${suffix}-${i}@example.com`, displayName: `Tie ${suffix} ${i}`, temporaryPassword: PASSWORD, systemRoles: ["SYSTEM_EDITOR"] },
    });
    ids.push((await res.json()).id);
  }
  userIds.push(...ids);

  // All 5 share status=PENDING_PASSWORD_CHANGE (fresh temp-password users), so
  // sorting by status alone ties completely — without an id tie-breaker, offset
  // pages could repeat or skip rows relative to a single full-order fetch.
  const fullRes = await admin(`/admin/users?q=${suffix}&sort=status&order=asc&limit=100&offset=0`);
  const full = (await fullRes.json()).data.map((u) => u.id);
  assert.equal(full.length, 5);
  assert.deepEqual(new Set(full), new Set(ids));

  const page1 = (await (await admin(`/admin/users?q=${suffix}&sort=status&order=asc&limit=3&offset=0`)).json()).data.map((u) => u.id);
  const page2 = (await (await admin(`/admin/users?q=${suffix}&sort=status&order=asc&limit=3&offset=3`)).json()).data.map((u) => u.id);
  assert.deepEqual([...page1, ...page2], full, "offset pages must exactly partition the single full-order fetch");
});

test("create validation errors are field-keyed", async () => {
  const res = await admin("/admin/users", {
    method: "POST",
    body: { email: `x-${randomUUID()}@e.com`, displayName: "C", temporaryPassword: "short" },
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.ok(body.details?.fieldErrors?.temporaryPassword, "a too-short password must be reported under details.fieldErrors.temporaryPassword");
});

test("disable, enable, and logout-all work", async () => {
  const orgA = await makeOrg("uorgD");
  const created = await admin("/admin/users", {
    method: "POST",
    body: { email: `dis-${randomUUID()}@e.com`, displayName: "Dis", temporaryPassword: PASSWORD, organizationId: orgA.id, organizationRole: "ORG_EDITOR" },
  });
  const userId = track((await created.json()).id);
  await prisma.session.create({ data: { userId, tokenHash: `h-${randomUUID()}`, expiresAt: new Date(Date.now() + 3_600_000) } });

  assert.equal((await (await admin(`/admin/users/${userId}/disable`, { method: "POST" })).json()).status, "DISABLED");
  assert.equal((await (await admin(`/admin/users/${userId}/enable`, { method: "POST" })).json()).status, "ACTIVE");

  assert.equal((await admin(`/admin/users/${userId}/logout-all`, { method: "POST" })).status, 200);
  const active = await prisma.session.count({ where: { userId, revokedAt: null } });
  assert.equal(active, 0);
});
