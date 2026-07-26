import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";

import { parseAccountFeatureConfig } from "../src/lib/accountFeatureConfig.js";
import { getProfilePayload, updateProfile } from "../src/lib/profileService.js";
import { errorHandler, notFoundHandler } from "../src/middleware/errors.js";
import { createProfileRouter } from "../src/routes/profileRoutes.js";
import { profileUpdateSchema } from "../src/validation/profileSchemas.js";

test("profile update schema is strict and validates preferences including IANA timezone", () => {
  const valid = profileUpdateSchema.parse({
    displayName: "  Profile Name  ",
    locale: "en",
    theme: "dark",
    timezone: "Europe/Paris",
    isHistoryEnabled: false,
  });
  assert.equal(valid.displayName, "Profile Name");

  for (const body of [
    { avatarKey: "user-content/avatars/other/private.webp" },
    { accountType: "STAFF" },
    { locale: "fr" },
    { theme: "neon" },
    { timezone: "Not/A_Timezone" },
    { displayName: " " },
  ]) {
    assert.equal(profileUpdateSchema.safeParse(body).success, false);
  }
});

test("profile flag disabled returns 404 before authentication or storage access", async (t) => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    "/api/profile",
    createProfileRouter(parseAccountFeatureConfig({}, {}), {
      client: new Proxy({}, { get: () => { throw new Error("database must not be touched"); } }),
      csrfMiddleware: () => { throw new Error("CSRF must not run while disabled"); },
      requireCustomerMiddleware: () => { throw new Error("auth must not run while disabled"); },
    }),
  );
  app.use(notFoundHandler);
  app.use(errorHandler);
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/profile`);
  assert.equal(response.status, 404);
});

test("history opt-out and profile writes share one owner-scoped transaction", async () => {
  const calls = [];
  const tx = {
    user: {
      update: async (args) => calls.push(["user.update", args]),
      findUnique: async (args) => {
        calls.push(["user.findUnique", args]);
        return {
          id: "owner-1",
          email: "owner@example.com",
          displayName: "Owner After",
          accountType: "CUSTOMER",
          status: "ACTIVE",
          createdAt: new Date("2026-01-01T00:00:00Z"),
          lastLoginAt: null,
          systemRoles: [],
          memberships: [],
          profile: {
            avatarKey: null,
            locale: "vi",
            theme: "system",
            timezone: "Asia/Ho_Chi_Minh",
            isHistoryEnabled: false,
          },
        };
      },
    },
    userProfile: { upsert: async (args) => calls.push(["profile.upsert", args]) },
    productViewHistory: { deleteMany: async (args) => calls.push(["productHistory.delete", args]) },
    showroomViewHistory: { deleteMany: async (args) => calls.push(["showroomHistory.delete", args]) },
  };
  const client = {
    async $transaction(callback) {
      calls.push(["transaction.begin"]);
      return callback(tx);
    },
  };

  const payload = await updateProfile(
    "owner-1",
    { displayName: "Owner After", isHistoryEnabled: false },
    client,
  );

  assert.equal(payload.user.id, "owner-1");
  assert.equal(payload.user.avatarUrl, null);
  assert.deepEqual(
    calls.filter(([name]) => name.endsWith("delete")).map(([, args]) => args),
    [{ where: { userId: "owner-1" } }, { where: { userId: "owner-1" } }],
  );
  assert.equal(JSON.stringify(calls.find(([name]) => name === "user.findUnique")[1]).includes("avatarKey"), true);
  assert.equal(JSON.stringify(payload).includes("passwordHash"), false);
  assert.equal(JSON.stringify(payload).includes("avatarKey"), false);
});

test("profile resolves private avatar URLs without exposing the stored key and degrades to initials", async () => {
  const avatarKey = "user-content/avatars/owner/private.webp";
  const client = {
    user: { findUnique: async () => ({
      id: "owner-1", email: "owner@example.com", displayName: "Owner", accountType: "CUSTOMER",
      status: "ACTIVE", createdAt: new Date(), lastLoginAt: null, systemRoles: [], memberships: [],
      profile: { avatarKey, locale: "vi", theme: "system", timezone: "Asia/Ho_Chi_Minh", isHistoryEnabled: true },
    }) },
  };
  const signed = await getProfilePayload("owner-1", client, {
    capabilities: { signedRead: true },
    createPresignedRead: async (key) => ({ url: `https://private.example/read?for=${encodeURIComponent(key)}` }),
  });
  assert.match(signed.user.avatarUrl, /^https:\/\/private\.example\/read/);
  assert.equal(JSON.stringify(signed).includes(avatarKey), false);

  const degraded = await getProfilePayload("owner-1", client, {
    capabilities: { signedRead: true },
    createPresignedRead: async () => { throw new Error("provider unavailable"); },
  });
  assert.equal(degraded.user.avatarUrl, null);
});

test(
  "GET/PATCH profile are owner-scoped, CSRF protected, sanitized, and clear history atomically",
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
    const productIds = [];
    const showroomIds = [];
    const server = startServer(0);
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    t.after(async () => {
      await prisma.productViewHistory.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.showroomViewHistory.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
      await prisma.product.deleteMany({ where: { id: { in: productIds } } });
      await shutdownServer(server);
    });

    const owner = await prisma.user.create({
      data: {
        email: `profile-owner-${randomUUID()}@example.com`,
        displayName: "Owner Before",
        passwordHash: "not-used",
        accountType: "CUSTOMER",
        profile: { create: { avatarKey: "user-content/avatars/private.webp" } },
      },
    });
    const other = await prisma.user.create({
      data: {
        email: `profile-other-${randomUUID()}@example.com`,
        displayName: "Other Unchanged",
        passwordHash: "not-used",
        accountType: "CUSTOMER",
        profile: { create: {} },
      },
    });
    userIds.push(owner.id, other.id);

    const product = await prisma.product.create({
      data: { id: `profile-product-${randomUUID()}`, name: "Profile Product", modelUrl: "models/product.glb" },
    });
    const showroom = await prisma.showroom.create({ data: { name: "Profile Showroom" } });
    productIds.push(product.id);
    showroomIds.push(showroom.id);
    await prisma.productViewHistory.create({ data: { userId: owner.id, productId: product.id } });
    await prisma.showroomViewHistory.create({ data: { userId: owner.id, showroomId: showroom.id } });

    const { token, tokenHash } = generateSessionToken();
    await prisma.session.create({
      data: { userId: owner.id, tokenHash, expiresAt: new Date(Date.now() + 3_600_000) },
    });
    const csrf = `profile-csrf-${randomUUID()}`;
    const cookie = `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`;

    assert.equal((await fetch(`${base}/api/profile`)).status, 401);

    const getResponse = await fetch(`${base}/api/profile`, { headers: { Cookie: cookie } });
    assert.equal(getResponse.status, 200);
    const getBody = await getResponse.json();
    assert.equal(getBody.user.id, owner.id);
    assert.equal(getBody.user.avatarUrl, "/api/profile/avatar-content");
    assert.equal(getBody.profile.locale, "vi");
    assert.equal("avatarKey" in getBody.profile, false);
    assert.equal("passwordHash" in getBody.user, false);
    assert.equal("failedLoginCount" in getBody.user, false);

    const withoutCsrf = await fetch(`${base}/api/profile`, {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "Blocked" }),
    });
    assert.equal(withoutCsrf.status, 403);

    const extraField = await fetch(`${base}/api/profile`, {
      method: "PATCH",
      headers: { Cookie: cookie, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
      body: JSON.stringify({ avatarKey: "user-content/avatars/attacker.webp" }),
    });
    assert.equal(extraField.status, 400);

    const invalidTimezone = await fetch(`${base}/api/profile`, {
      method: "PATCH",
      headers: { Cookie: cookie, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
      body: JSON.stringify({ timezone: "Not/A_Timezone" }),
    });
    assert.equal(invalidTimezone.status, 400);

    const updated = await fetch(`${base}/api/profile`, {
      method: "PATCH",
      headers: { Cookie: cookie, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName: "Owner After",
        locale: "en",
        theme: "light",
        timezone: "Asia/Tokyo",
        isHistoryEnabled: false,
      }),
    });
    assert.equal(updated.status, 200);
    const updatedBody = await updated.json();
    assert.equal(updatedBody.user.displayName, "Owner After");
    assert.equal(updatedBody.profile.isHistoryEnabled, false);
    assert.equal(await prisma.productViewHistory.count({ where: { userId: owner.id } }), 0);
    assert.equal(await prisma.showroomViewHistory.count({ where: { userId: owner.id } }), 0);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).displayName, "Other Unchanged");
  },
);
