import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const { default: prisma } = await import("../src/lib/prisma.js");

const userIds = [];

after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

test("existing-style users default to STAFF and profiles keep safe defaults", async () => {
  const user = await prisma.user.create({
    data: {
      email: `staff-${randomUUID()}@example.com`,
      displayName: "Staff User",
      passwordHash: "hash",
    },
  });
  userIds.push(user.id);
  assert.equal(user.accountType, "STAFF");

  const profile = await prisma.userProfile.create({ data: { userId: user.id } });
  assert.equal(profile.locale, "vi");
  assert.equal(profile.theme, "system");
  assert.equal(profile.timezone, "Asia/Ho_Chi_Minh");
  assert.equal(profile.isHistoryEnabled, true);
  assert.equal(profile.avatarKey, null);
});

test("a CUSTOMER can own exactly one profile and profile deletion cascades", async () => {
  const user = await prisma.user.create({
    data: {
      email: `customer-${randomUUID()}@example.com`,
      displayName: "Customer User",
      passwordHash: "hash",
      accountType: "CUSTOMER",
      profile: { create: {} },
    },
    include: { profile: true },
  });
  userIds.push(user.id);
  assert.equal(user.accountType, "CUSTOMER");
  assert.equal(user.profile.userId, user.id);

  await assert.rejects(prisma.userProfile.create({ data: { userId: user.id } }));
  await prisma.user.delete({ where: { id: user.id } });
  userIds.splice(userIds.indexOf(user.id), 1);
  assert.equal(await prisma.userProfile.count({ where: { userId: user.id } }), 0);
});
