import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const [{ default: prisma }, { seedSystemAdmin, readSystemAdminSeedFromEnv }] =
  await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/adminSeed.js"),
  ]);

const emails = [];

after(async () => {
  // User -> SystemRoleAssignment cascades on delete.
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
  await prisma.$disconnect();
});

test("seeding a system admin is idempotent", async () => {
  const email = `sysadmin-${randomUUID()}@example.com`;
  emails.push(email);
  const params = {
    email,
    username: `root-${randomUUID().slice(0, 8)}`,
    passwordHash: "bcrypt$hash",
    displayName: "Root Admin",
  };

  const first = await seedSystemAdmin(prisma, params);
  const second = await seedSystemAdmin(prisma, params);
  assert.equal(first.id, second.id, "re-running must reuse the same user");

  const users = await prisma.user.findMany({ where: { email } });
  assert.equal(users.length, 1, "no duplicate user");
  assert.equal(users[0].status, "ACTIVE");
  assert.equal(users[0].passwordHash, "bcrypt$hash");

  const roles = await prisma.systemRoleAssignment.findMany({
    where: { userId: first.id, role: "SYSTEM_ADMIN" },
  });
  assert.equal(roles.length, 1, "exactly one SYSTEM_ADMIN assignment");
});

test("seeding requires an email and a password hash", async () => {
  await assert.rejects(
    seedSystemAdmin(prisma, { email: null, passwordHash: "h" }),
    /email/i,
  );
  await assert.rejects(
    seedSystemAdmin(prisma, { email: "x@example.com", passwordHash: null }),
    /passwordHash/i,
  );
});

test("readSystemAdminSeedFromEnv derives email from username when unset", () => {
  const cfg = readSystemAdminSeedFromEnv({
    ADMIN_USERNAME: "boss",
    ADMIN_PASSWORD_HASH: "h",
  });
  assert.equal(cfg.email, "boss@showroom.local");
  assert.equal(cfg.username, "boss");
  assert.equal(cfg.passwordHash, "h");

  const explicit = readSystemAdminSeedFromEnv({
    ADMIN_EMAIL: "admin@acme.co",
    ADMIN_USERNAME: "boss",
    ADMIN_PASSWORD_HASH: "h",
  });
  assert.equal(explicit.email, "admin@acme.co");

  const empty = readSystemAdminSeedFromEnv({});
  assert.equal(empty.email, null);
  assert.equal(empty.passwordHash, null);
});
