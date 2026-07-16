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
const orgIds = [];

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
  // Deleting users cascades their OrganizationMembership rows (onDelete: Cascade).
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

test("resolveSessionActor returns an actor for a live session", async () => {
  const user = await makeUser();
  const token = await makeSession(user.id);
  const actor = await resolveSessionActor(token);
  assert.equal(actor.userId, user.id);
  assert.equal(actor.email, user.email);
  assert.equal(actor.accountType, "STAFF");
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

test("CUSTOMER sessions cannot cross either admin route boundary", async () => {
  const customer = await prisma.user.create({
    data: {
      email: `customer-${randomUUID()}@example.com`,
      displayName: "Customer",
      passwordHash: "hash",
      accountType: "CUSTOMER",
      profile: { create: {} },
    },
  });
  userIds.push(customer.id);
  const token = await makeSession(customer.id);

  const adminRead = await fetch(`${apiBaseUrl}/admin/showrooms`, {
    headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
  });
  assert.equal(adminRead.status, 403);

  const csrf = "customer-csrf";
  const legacyMutation = await fetch(`${apiBaseUrl}/products`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`,
      "X-CSRF-Token": csrf,
    },
    body: JSON.stringify({ name: "Forbidden customer product" }),
  });
  assert.equal(legacyMutation.status, 403);
});

test("legacy STAFF product mutations reject a missing CSRF token", async () => {
  const user = await makeUser();
  const token = await makeSession(user.id);

  const response = await fetch(`${apiBaseUrl}/products`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `${SESSION_COOKIE_NAME}=${token}`,
    },
    body: JSON.stringify({ name: "Must not be created" }),
  });

  assert.equal(response.status, 403);
  assert.equal((await response.json()).message, "Invalid or missing CSRF token");
});

test("SYSTEM_ADMIN STAFF retains read access across every mounted Admin router class", async () => {
  const user = await makeUser();
  const token = await makeSession(user.id);
  const routeClasses = [
    ["organizations", "/admin/organizations?limit=1"],
    ["users", "/admin/users?limit=1"],
    ["products and product editor", "/admin/products?limit=1"],
    ["product presets", "/admin/product-presets?limit=1"],
    ["assets", "/admin/assets?limit=1"],
    ["uploads", "/admin/uploads/capabilities"],
    ["environments", "/admin/environments?limit=1"],
    ["showrooms", "/admin/showrooms?limit=1"],
    ["showroom templates", "/admin/showroom-templates?limit=1"],
    ["audit events", "/admin/audit-events?limit=1"],
    ["publish reviews", "/admin/publish-reviews?limit=1"],
  ];

  for (const [routeClass, path] of routeClasses) {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    assert.equal(response.status, 200, `${routeClass} must preserve current STAFF access`);
  }
});

// --- T1 reproduction (audit P0/P1 "disabled org still resolves" / plan T6) ---
// Disabling an org via the real admin action must revoke an org-only member's
// session so it stops resolving to an actor at all. Expected RED until T6.

test("REPRO(T6): disabling an org revokes an org-only member's session", async () => {
  const org = await prisma.organization.create({
    data: { name: `disOrg-${randomUUID()}`, slug: `disorg-${randomUUID()}` },
  });
  orgIds.push(org.id);

  const member = await prisma.user.create({
    data: {
      email: `member-${randomUUID()}@example.com`,
      displayName: "Org Member",
      passwordHash: "hash",
      // No system role: every permission this actor has comes from the org.
      memberships: { create: { organizationId: org.id, role: "ORG_ADMIN" } },
    },
  });
  userIds.push(member.id);
  const token = await makeSession(member.id);

  const before = await resolveSessionActor(token);
  assert.equal(before.organizationId, org.id, "active org: member resolves with org context");
  assert.ok(before.permissions.length > 0, "active org: member has org-derived permissions");

  // Disable through the real system-admin action, not a raw status write.
  const disabled = await fetch(`${apiBaseUrl}/admin/organizations/${org.id}/disable`, {
    method: "POST",
    headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
  });
  assert.equal(disabled.status, 200);

  const afterDisable = await resolveSessionActor(token);
  assert.equal(
    afterDisable,
    null,
    "an org-only member's session is revoked (no actor, no permissions) once its org is disabled",
  );
});

test("T6: a system-role member keeps its session but loses org-derived permission after disable", async () => {
  const org = await prisma.organization.create({
    data: { name: `sysOrg-${randomUUID()}`, slug: `sysorg-${randomUUID()}` },
  });
  orgIds.push(org.id);

  // System admin who is ALSO an org member: system access must survive disable.
  const user = await prisma.user.create({
    data: {
      email: `sysmember-${randomUUID()}@example.com`,
      displayName: "System Member",
      passwordHash: "hash",
      systemRoles: { create: { role: "SYSTEM_ADMIN" } },
      memberships: { create: { organizationId: org.id, role: "ORG_ADMIN" } },
    },
  });
  userIds.push(user.id);
  const token = await makeSession(user.id);

  const before = await resolveSessionActor(token);
  assert.equal(before.organizationId, org.id, "active org: member resolves with org context");

  const disabled = await fetch(`${apiBaseUrl}/admin/organizations/${org.id}/disable`, {
    method: "POST",
    headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
  });
  assert.equal(disabled.status, 200);

  const after = await resolveSessionActor(token);
  assert.ok(after, "system-role member's session is NOT revoked");
  assert.equal(after.organizationId, null, "disabled org membership is dropped from the actor");
  assert.equal(after.organizationRole, null, "no org-derived role remains");
  assert.deepEqual(after.systemRoles, ["SYSTEM_ADMIN"], "system role is retained");
  assert.ok(after.permissions.includes("system.users.manage"), "system permissions remain");
});

test("T6: re-enabling an organization does not restore a revoked session", async () => {
  const org = await prisma.organization.create({
    data: { name: `reenOrg-${randomUUID()}`, slug: `reenorg-${randomUUID()}` },
  });
  orgIds.push(org.id);

  const member = await prisma.user.create({
    data: {
      email: `reenmember-${randomUUID()}@example.com`,
      displayName: "Reenable Member",
      passwordHash: "hash",
      memberships: { create: { organizationId: org.id, role: "ORG_ADMIN" } },
    },
  });
  userIds.push(member.id);
  const token = await makeSession(member.id);

  await fetch(`${apiBaseUrl}/admin/organizations/${org.id}/disable`, {
    method: "POST",
    headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
  });
  assert.equal(await resolveSessionActor(token), null, "session revoked on disable");

  const enabled = await fetch(`${apiBaseUrl}/admin/organizations/${org.id}/enable`, {
    method: "POST",
    headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
  });
  assert.equal(enabled.status, 200);

  assert.equal(
    await resolveSessionActor(token),
    null,
    "re-enabling the org must not resurrect the already-revoked session",
  );
});
