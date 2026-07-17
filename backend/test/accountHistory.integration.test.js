import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";

const hasDatabase = Boolean(process.env.DATABASE_URL);
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/showroom_test_import_only";
process.env.NODE_ENV = "test";
process.env.ACCOUNT_PROFILE_ENABLED = "true";
process.env.ACCOUNT_LIBRARY_ENABLED = "true";
process.env.ACCOUNT_HISTORY_ENABLED = "true";

const [
  { default: prisma },
  { startServer, shutdownServer },
  { generateSessionToken },
  { SESSION_COOKIE_NAME },
  { CSRF_COOKIE_NAME },
  { createAccountLibraryRouter },
  { recordRecentlyViewed },
  { ApiError, errorHandler, notFoundHandler },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
  import("../src/lib/sessionToken.js"),
  import("../src/lib/sessionService.js"),
  import("../src/lib/csrf.js"),
  import("../src/routes/accountLibraryRoutes.js"),
  import("../src/lib/accountLibraryService.js"),
  import("../src/middleware/errors.js"),
]);

let server;
let base;
const userIds = [];
const productIds = [];
const showroomIds = [];
const auth = {};

before(async () => {
  if (!hasDatabase) return;
  server = startServer(0);
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}/api/account`;

  const owner = await createUser("CUSTOMER", true);
  const disabledHistory = await createUser("CUSTOMER", false);
  const other = await createUser("CUSTOMER", true);
  const staff = await createUser("STAFF", true);
  auth.owner = await createAuth(owner);
  auth.disabledHistory = await createAuth(disabledHistory);
  auth.other = await createAuth(other);
  auth.staff = await createAuth(staff);

  for (const [id, status] of [
    [`history-product-a-${randomUUID()}`, "PUBLISHED"],
    [`history-product-b-${randomUUID()}`, "PUBLISHED"],
    [`history-product-draft-${randomUUID()}`, "DRAFT"],
  ]) {
    await prisma.product.create({
      data: { id, name: id, modelUrl: "models/product.glb", status },
    });
    productIds.push(id);
  }
  for (const status of ["PUBLISHED", "UNLISTED"]) {
    const showroom = await prisma.showroom.create({
      data: {
        id: `history-showroom-${status.toLowerCase()}-${randomUUID()}`,
        name: `History ${status} ${randomUUID()}`,
        status,
      },
    });
    showroomIds.push(showroom.id);
  }
});

after(async () => {
  if (!hasDatabase) return;
  await prisma.productViewHistory.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.showroomViewHistory.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await shutdownServer(server);
});

test("history flag returns 404 before CSRF, auth, or database access", async (t) => {
  const app = express();
  app.use("/api/account", createAccountLibraryRouter({
    features: { accountLibraryEnabled: true, accountHistoryEnabled: false },
    rateLimits: { accountLibraryMutationPerMinuteUser: 60 },
  }, {
    client: new Proxy({}, { get: () => { throw new Error("database must not be touched"); } }),
    csrfMiddleware: () => { throw new Error("CSRF must not run"); },
    requireCustomerMiddleware: () => { throw new Error("auth must not run"); },
  }));
  app.use(notFoundHandler, errorHandler);
  const disabledServer = app.listen(0);
  t.after(() => new Promise((resolve) => disabledServer.close(resolve)));
  await once(disabledServer, "listening");

  const response = await fetch(`http://127.0.0.1:${disabledServer.address().port}/api/account/recently-viewed`);
  assert.equal(response.status, 404);
});

test("history writes check the preference under the same locked transaction", async () => {
  let transactionCalls = 0;
  let targetReads = 0;
  const client = {
    $transaction: async (operation) => {
      transactionCalls += 1;
      return operation({
        $queryRaw: async () => [{ isHistoryEnabled: false }],
        product: { findFirst: async () => { targetReads += 1; } },
        productViewHistory: { upsert: async () => { throw new Error("disabled history must not persist"); } },
      });
    },
  };

  await recordRecentlyViewed("customer-disabled", "PRODUCT", "product-public", client);

  assert.equal(transactionCalls, 1);
  assert.equal(targetReads, 0);
});

test("recently viewed is CUSTOMER-only, CSRF protected, and strictly validated", { skip: !hasDatabase }, async () => {
  assert.equal((await fetch(`${base}/recently-viewed`)).status, 401);
  assert.equal((await fetch(`${base}/recently-viewed`, { headers: auth.staff.safe })).status, 403);
  assert.equal((await fetch(`${base}/recently-viewed/products/${productIds[0]}`, {
    method: "PUT",
    headers: auth.owner.safe,
  })).status, 403);
  for (const query of ["targetType=ASSET", "limit=0", "offset=-1", "unknown=true"]) {
    assert.equal((await fetch(`${base}/recently-viewed?${query}`, { headers: auth.owner.safe })).status, 400);
  }
});

test("PUT upserts recency/count without duplicates and rejects non-public targets", { skip: !hasDatabase }, async () => {
  const put = (path, actor = auth.owner) => fetch(`${base}/recently-viewed/${path}`, {
    method: "PUT",
    headers: actor.unsafe,
  });
  assert.equal((await put(`products/${productIds[0]}`)).status, 204);
  assert.equal((await put(`products/${productIds[0]}`)).status, 204);
  assert.equal((await put(`showrooms/${showroomIds[0]}`)).status, 204);
  assert.equal((await put(`products/${productIds[2]}`)).status, 404);
  assert.equal((await put(`showrooms/${showroomIds[1]}`)).status, 404);

  const productRows = await prisma.productViewHistory.findMany({
    where: { userId: auth.owner.userId, productId: productIds[0] },
  });
  assert.equal(productRows.length, 1);
  assert.equal(productRows[0].viewCount, 2);

  assert.equal((await put(`products/${productIds[0]}`, auth.disabledHistory)).status, 204);
  assert.equal(await prisma.productViewHistory.count({ where: { userId: auth.disabledHistory.userId } }), 0);
});

test("GET is owner-scoped, stable, paginated, and filters unavailable rows without deleting them", { skip: !hasDatabase }, async () => {
  await fetch(`${base}/recently-viewed/products/${productIds[1]}`, { method: "PUT", headers: auth.owner.unsafe });
  await fetch(`${base}/recently-viewed/products/${productIds[0]}`, { method: "PUT", headers: auth.other.unsafe });
  const tiedAt = new Date("2026-07-16T12:00:00.000Z");
  await prisma.productViewHistory.updateMany({ where: { userId: auth.owner.userId }, data: { lastViewedAt: tiedAt } });
  await prisma.showroomViewHistory.updateMany({ where: { userId: auth.owner.userId }, data: { lastViewedAt: tiedAt } });

  const response = await fetch(`${base}/recently-viewed?limit=2&offset=1`, { headers: auth.owner.safe });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.pagination, { limit: 2, offset: 1, total: 3 });
  assert.equal(body.data.length, 2);
  assert.ok(body.data.every((item) => item.target.id && item.viewCount >= 1));
  const products = await (await fetch(`${base}/recently-viewed?targetType=PRODUCT`, { headers: auth.owner.safe })).json();
  assert.equal(products.data.find((item) => item.targetId === productIds[0]).viewCount, 2);
  assert.equal(products.data.some((item) => item.targetId === productIds[0] && item.viewCount === 1), false);

  await prisma.product.update({ where: { id: productIds[0] }, data: { status: "ARCHIVED" } });
  const filtered = await (await fetch(`${base}/recently-viewed`, { headers: auth.owner.safe })).json();
  assert.equal(filtered.pagination.total, 2);
  assert.equal(filtered.data.some((item) => item.targetId === productIds[0]), false);
  assert.equal(await prisma.productViewHistory.count({ where: { userId: auth.owner.userId, productId: productIds[0] } }), 1);
});

test("DELETE clears both owner history tables atomically and retains other users", { skip: !hasDatabase }, async () => {
  assert.equal((await fetch(`${base}/recently-viewed`, {
    method: "DELETE",
    headers: auth.owner.unsafe,
  })).status, 204);
  assert.equal(await prisma.productViewHistory.count({ where: { userId: auth.owner.userId } }), 0);
  assert.equal(await prisma.showroomViewHistory.count({ where: { userId: auth.owner.userId } }), 0);
  assert.equal(await prisma.productViewHistory.count({ where: { userId: auth.other.userId } }), 1);
});

test("history mutations use the configured per-user limiter", async (t) => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    const app = express();
    app.use(cookieParser());
    app.use("/api/account", createAccountLibraryRouter({
      features: { accountLibraryEnabled: true, accountHistoryEnabled: true },
      rateLimits: { accountLibraryMutationPerMinuteUser: 1 },
    }, {
      client: {
        $transaction: (operation) => operation({
          $queryRaw: async () => [{ isHistoryEnabled: false }],
        }),
      },
      csrfMiddleware: (req, res, next) => next(),
      requireCustomerMiddleware: (req, res, next) => {
        req.actor = { userId: "rate-customer", accountType: "CUSTOMER" };
        next();
      },
    }));
    app.use(notFoundHandler, errorHandler);
    const limiterServer = app.listen(0);
    t.after(() => new Promise((resolve) => limiterServer.close(resolve)));
    await once(limiterServer, "listening");
    const url = `http://127.0.0.1:${limiterServer.address().port}/api/account/recently-viewed/products/product`;
    assert.equal((await fetch(url, { method: "PUT" })).status, 204);
    assert.equal((await fetch(url, { method: "PUT" })).status, 429);
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
  }
});

async function createUser(accountType, isHistoryEnabled) {
  const user = await prisma.user.create({
    data: {
      email: `history-${accountType.toLowerCase()}-${randomUUID()}@example.com`,
      displayName: `History ${accountType}`,
      passwordHash: "not-used",
      accountType,
      profile: { create: { isHistoryEnabled } },
      ...(accountType === "STAFF" ? { systemRoles: { create: { role: "SYSTEM_EDITOR" } } } : {}),
    },
  });
  userIds.push(user.id);
  return user;
}

async function createAuth(user) {
  const { token, tokenHash } = generateSessionToken();
  await prisma.session.create({
    data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 3_600_000) },
  });
  const csrf = `history-csrf-${randomUUID()}`;
  const cookie = `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`;
  return {
    userId: user.id,
    safe: { Cookie: cookie },
    unsafe: { Cookie: cookie, "X-CSRF-Token": csrf },
  };
}
