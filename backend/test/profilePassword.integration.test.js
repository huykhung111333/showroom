import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import bcrypt from "bcryptjs";

import { profilePasswordSchema } from "../src/validation/profileSchemas.js";

const OLD_PASSWORD = "current-password-123";
const NEW_PASSWORD = "replacement-password-456";

test("shared password schema is strict and preserves the existing password policy", () => {
  assert.equal(
    profilePasswordSchema.safeParse({ currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD }).success,
    true,
  );
  for (const body of [
    { currentPassword: "", newPassword: NEW_PASSWORD },
    { currentPassword: OLD_PASSWORD, newPassword: "short" },
    { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD, userId: "other" },
  ]) {
    assert.equal(profilePasswordSchema.safeParse(body).success, false);
  }
});

test(
  "CUSTOMER and STAFF wrappers share atomic password change while preserving their current sessions",
  { skip: !process.env.DATABASE_URL },
  async (t) => {
    process.env.NODE_ENV = "test";
    process.env.STORAGE_PROVIDER = "local";
    process.env.ACCOUNT_PROFILE_ENABLED = "true";

    const [
      { default: prisma },
      { startServer, shutdownServer },
      { generateSessionToken },
      { SESSION_COOKIE_NAME },
      { CSRF_COOKIE_NAME },
    ] = await Promise.all([
      import("../src/lib/prisma.js"),
      import("../src/server.js"),
      import("../src/lib/sessionToken.js"),
      import("../src/lib/sessionService.js"),
      import("../src/lib/csrf.js"),
    ]);

    const userIds = [];
    const server = startServer(0);
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    t.after(async () => {
      await prisma.auditEvent.deleteMany({ where: { targetType: "User", targetId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.systemRoleAssignment.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await shutdownServer(server);
    });

    async function makeUser(accountType) {
      const user = await prisma.user.create({
        data: {
          email: `password-${accountType.toLowerCase()}-${randomUUID()}@example.com`,
          displayName: `${accountType} Password User`,
          passwordHash: bcrypt.hashSync(OLD_PASSWORD, 10),
          accountType,
          profile: { create: {} },
          ...(accountType === "STAFF"
            ? { systemRoles: { create: { role: "SYSTEM_ADMIN" } } }
            : {}),
        },
      });
      userIds.push(user.id);
      return user;
    }

    async function makeAuth(userId) {
      const current = generateSessionToken();
      const other = generateSessionToken();
      const currentSession = await prisma.session.create({
        data: { userId, tokenHash: current.tokenHash, expiresAt: new Date(Date.now() + 3_600_000) },
      });
      const otherSession = await prisma.session.create({
        data: { userId, tokenHash: other.tokenHash, expiresAt: new Date(Date.now() + 3_600_000) },
      });
      const csrf = `password-csrf-${randomUUID()}`;
      return {
        currentSession,
        otherSession,
        cookie: `${SESSION_COOKIE_NAME}=${current.token}; ${CSRF_COOKIE_NAME}=${csrf}`,
        csrf,
      };
    }

    const customer = await makeUser("CUSTOMER");
    const customerAuth = await makeAuth(customer.id);

    const missingCsrf = await fetch(`${base}/api/profile/password`, {
      method: "PATCH",
      headers: { Cookie: customerAuth.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD }),
    });
    assert.equal(missingCsrf.status, 403);

    const wrongCurrent = await fetch(`${base}/api/profile/password`, {
      method: "PATCH",
      headers: {
        Cookie: customerAuth.cookie,
        "X-CSRF-Token": customerAuth.csrf,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ currentPassword: "wrong-password-123", newPassword: NEW_PASSWORD }),
    });
    assert.equal(wrongCurrent.status, 401);

    const customerChanged = await fetch(`${base}/api/profile/password`, {
      method: "PATCH",
      headers: {
        Cookie: customerAuth.cookie,
        "X-CSRF-Token": customerAuth.csrf,
        "Content-Type": "application/json",
        "User-Agent": "password-integration-test",
      },
      body: JSON.stringify({ currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD }),
    });
    assert.equal(customerChanged.status, 200);
    assert.equal((await customerChanged.json()).user.id, customer.id);
    const changedCustomer = await prisma.user.findUniqueOrThrow({ where: { id: customer.id } });
    assert.equal(await bcrypt.compare(NEW_PASSWORD, changedCustomer.passwordHash), true);
    assert.equal(await bcrypt.compare(OLD_PASSWORD, changedCustomer.passwordHash), false);
    assert.equal(
      (await prisma.session.findUniqueOrThrow({ where: { id: customerAuth.currentSession.id } })).revokedAt,
      null,
    );
    assert.ok(
      (await prisma.session.findUniqueOrThrow({ where: { id: customerAuth.otherSession.id } })).revokedAt,
    );
    assert.equal(
      (await fetch(`${base}/api/profile`, { headers: { Cookie: customerAuth.cookie } })).status,
      200,
      "current CUSTOMER session must survive password change",
    );

    const customerAudit = await prisma.auditEvent.findFirst({
      where: { action: "auth.change_password", targetId: customer.id },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(customerAudit);
    assert.equal(customerAudit.userAgent, "password-integration-test");
    assert.doesNotMatch(JSON.stringify(customerAudit.metadata), /password|token|cookie/i);

    const staff = await makeUser("STAFF");
    const staffAuth = await makeAuth(staff.id);
    const staffChanged = await fetch(`${base}/api/admin/auth/change-password`, {
      method: "POST",
      headers: {
        Cookie: staffAuth.cookie,
        "X-CSRF-Token": staffAuth.csrf,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD }),
    });
    assert.equal(staffChanged.status, 200);
    const staffBody = await staffChanged.json();
    assert.equal(staffBody.user.id, staff.id);
    assert.deepEqual(staffBody.systemRoles, ["SYSTEM_ADMIN"]);
    assert.ok(staffBody.csrfToken, "Admin wrapper must preserve its CSRF response contract");
    assert.equal(
      (await prisma.session.findUniqueOrThrow({ where: { id: staffAuth.currentSession.id } })).revokedAt,
      null,
    );
    assert.ok((await prisma.session.findUniqueOrThrow({ where: { id: staffAuth.otherSession.id } })).revokedAt);
  },
);
