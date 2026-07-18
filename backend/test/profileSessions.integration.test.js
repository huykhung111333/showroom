import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import {
  listOwnedSessions,
  parseSessionPagination,
  revokeOtherSessions,
  revokeOwnedSession,
} from "../src/lib/profileSessionService.js";
import { serializeProfileSession } from "../src/lib/profileSessionSerializer.js";

test("strict session pagination accepts bounded decimal values only", () => {
  assert.deepEqual(parseSessionPagination({}), { limit: 20, offset: 0 });
  assert.deepEqual(parseSessionPagination({ limit: "100", offset: "12" }), { limit: 100, offset: 12 });
  for (const query of [
    { limit: "0" },
    { limit: "101" },
    { limit: "1.5" },
    { limit: "10x" },
    { offset: "-1" },
    { offset: "1.5" },
    { extra: "1" },
  ]) {
    assert.throws(() => parseSessionPagination(query), (error) => error.status === 400);
  }
});

test("session serializer returns bounded safe fields without token/hash internals", () => {
  const payload = serializeProfileSession(
    {
      id: "session-1",
      tokenHash: "must-never-leak",
      revokedAt: null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      lastUsedAt: new Date("2026-01-02T00:00:00Z"),
      expiresAt: new Date("2026-01-03T00:00:00Z"),
      userAgent: ` Browser\nAgent ${"x".repeat(400)} `,
      ipAddress: "203.0.113.8",
    },
    "session-1",
  );

  assert.equal(payload.isCurrent, true);
  assert.ok(payload.userAgent.length <= 200);
  assert.doesNotMatch(payload.userAgent, /[\r\n]/);
  assert.equal(payload.ipAddress, "203.0.113.8");
  assert.equal("tokenHash" in payload, false);
  assert.equal("revokedAt" in payload, false);
});

test("session services keep every query owner-scoped and make own revocation idempotent", async () => {
  const calls = [];
  const client = {
    session: {
      findMany: async (args) => {
        calls.push(["findMany", args]);
        return [];
      },
      count: async (args) => {
        calls.push(["count", args]);
        return 0;
      },
      findFirst: async (args) => {
        calls.push(["findFirst", args]);
        return { id: "owned-revoked", revokedAt: new Date() };
      },
      updateMany: async (args) => {
        calls.push(["updateMany", args]);
        return { count: 1 };
      },
    },
    $transaction: async (operations) => Promise.all(operations),
  };

  await listOwnedSessions("owner-1", "current-1", { limit: 20, offset: 0 }, client);
  await revokeOwnedSession("owner-1", "owned-revoked", client);
  await revokeOtherSessions("owner-1", "current-1", client);

  for (const [, args] of calls.filter(([name]) => ["findMany", "count", "findFirst", "updateMany"].includes(name))) {
    assert.equal(args.where.userId, "owner-1");
  }
  assert.equal(
    calls.filter(([name]) => name === "updateMany").length,
    1,
    "already-revoked owned session must not be updated again",
  );
  assert.deepEqual(calls.find(([name]) => name === "updateMany")[1].where.id, { not: "current-1" });
});

test(
  "profile session routes list/revoke only owned sessions and clear cookies for current revoke",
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
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await shutdownServer(server);
    });

    const owner = await prisma.user.create({
      data: {
        email: `session-owner-${randomUUID()}@example.com`,
        displayName: "Session Owner",
        passwordHash: "not-used",
        accountType: "CUSTOMER",
        profile: { create: {} },
      },
    });
    const otherUser = await prisma.user.create({
      data: {
        email: `session-other-${randomUUID()}@example.com`,
        displayName: "Other Session Owner",
        passwordHash: "not-used",
        accountType: "CUSTOMER",
        profile: { create: {} },
      },
    });
    userIds.push(owner.id, otherUser.id);

    async function createSession(userId, overrides = {}) {
      const generated = generateSessionToken();
      const session = await prisma.session.create({
        data: {
          userId,
          tokenHash: generated.tokenHash,
          expiresAt: new Date(Date.now() + 3_600_000),
          ipAddress: "203.0.113.8",
          userAgent: "Integration Browser",
          ...overrides,
        },
      });
      return { ...generated, session };
    }

    const current = await createSession(owner.id);
    const ownOther = await createSession(owner.id);
    const ownRevoked = await createSession(owner.id, { revokedAt: new Date() });
    const crossUser = await createSession(otherUser.id);
    const csrf = `session-csrf-${randomUUID()}`;
    const cookie = `${SESSION_COOKIE_NAME}=${current.token}; ${CSRF_COOKIE_NAME}=${csrf}`;
    const authHeaders = { Cookie: cookie, "X-CSRF-Token": csrf };

    const invalidPagination = await fetch(`${base}/api/profile/sessions?limit=10x`, { headers: authHeaders });
    assert.equal(invalidPagination.status, 400);

    const list = await fetch(`${base}/api/profile/sessions?limit=20&offset=0`, { headers: authHeaders });
    assert.equal(list.status, 200);
    const listBody = await list.json();
    assert.equal(listBody.pagination.total, 2);
    assert.deepEqual(new Set(listBody.data.map((item) => item.id)), new Set([current.session.id, ownOther.session.id]));
    assert.equal(listBody.data.find((item) => item.id === current.session.id).isCurrent, true);
    assert.equal(JSON.stringify(listBody).includes("tokenHash"), false);

    const crossDelete = await fetch(`${base}/api/profile/sessions/${crossUser.session.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert.equal(crossDelete.status, 404);

    for (const sessionId of [ownRevoked.session.id, ownRevoked.session.id]) {
      const response = await fetch(`${base}/api/profile/sessions/${sessionId}`, {
        method: "DELETE",
        headers: authHeaders,
      });
      assert.equal(response.status, 204);
    }

    const others = await fetch(`${base}/api/profile/sessions/others`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert.equal(others.status, 204);
    assert.ok((await prisma.session.findUniqueOrThrow({ where: { id: current.session.id } })).revokedAt == null);
    assert.ok((await prisma.session.findUniqueOrThrow({ where: { id: ownOther.session.id } })).revokedAt != null);

    const revokeCurrent = await fetch(`${base}/api/profile/sessions/${current.session.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert.equal(revokeCurrent.status, 204);
    const clearedCookies = revokeCurrent.headers.getSetCookie();
    assert.ok(clearedCookies.some((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`)));
    assert.ok(clearedCookies.some((value) => value.startsWith(`${CSRF_COOKIE_NAME}=`)));
  },
);
