import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";

const hasDatabase = Boolean(process.env.DATABASE_URL);
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/showroom_test_import_only";

const [
  { csrfProtection },
  { ApiError, errorHandler, notFoundHandler },
  { createAccountLibraryRouter },
] = await Promise.all([
  import("../src/lib/csrf.js"),
  import("../src/middleware/errors.js"),
  import("../src/routes/accountLibraryRoutes.js"),
]);

const CUSTOMER_COOKIE = "showroom_session=session; showroom_csrf=favorites-csrf";
const MUTATION_HEADERS = {
  Cookie: CUSTOMER_COOKIE,
  "X-CSRF-Token": "favorites-csrf",
};

test("ACCOUNT_LIBRARY disabled returns 404 before CSRF, auth, or database access", async (t) => {
  const { base } = await startTestApp(t, {
    enabled: false,
    client: new Proxy({}, { get: () => { throw new Error("database must not be touched"); } }),
    csrfMiddleware: () => { throw new Error("CSRF must not run"); },
    requireCustomerMiddleware: () => { throw new Error("auth must not run"); },
  });

  const response = await fetch(`${base}/api/account/favorites`);
  assert.equal(response.status, 404);
});

test("favorites routes require CUSTOMER auth and CSRF on mutations", async (t) => {
  const client = new FakeLibraryClient();
  client.addProduct({ id: "product-public", status: "PUBLISHED" });
  const { base } = await startTestApp(t, { client });

  assert.equal((await fetch(`${base}/api/account/favorites`)).status, 401);
  assert.equal((await fetch(`${base}/api/account/favorites`, {
    headers: { "X-Test-Actor": "STAFF" },
  })).status, 403);
  assert.equal((await fetch(`${base}/api/account/favorites/products/product-public`, {
    method: "PUT",
    headers: { Cookie: CUSTOMER_COOKIE, "X-Test-Actor": "CUSTOMER" },
  })).status, 403);
  assert.equal((await fetch(`${base}/api/account/favorites/products/product-public`, {
    method: "PUT",
    headers: { ...MUTATION_HEADERS, "X-Test-Actor": "CUSTOMER" },
  })).status, 204);
});

test("PUT and DELETE are idempotent, owner-scoped, and reject unavailable targets", async (t) => {
  const client = new FakeLibraryClient();
  client.addProduct({ id: "product-public", status: "PUBLISHED" });
  client.addProduct({ id: "product-archived", status: "ARCHIVED" });
  client.addShowroom({ id: "showroom-public", status: "PUBLISHED" });
  client.addShowroom({ id: "showroom-unlisted", status: "UNLISTED" });
  const { base } = await startTestApp(t, { client });

  const mutate = (path, method, userId = "customer-1") => fetch(`${base}${path}`, {
    method,
    headers: { ...MUTATION_HEADERS, "X-Test-Actor": "CUSTOMER", "X-Test-User": userId },
  });
  assert.equal((await mutate("/api/account/favorites/products/product-public", "PUT")).status, 204);
  assert.equal((await mutate("/api/account/favorites/products/product-public", "PUT")).status, 204);
  assert.equal((await mutate("/api/account/favorites/products/product-public", "PUT", "customer-2")).status, 204);
  assert.equal(client.productFavorites.length, 2);

  assert.equal((await mutate("/api/account/favorites/products/product-archived", "PUT")).status, 404);
  assert.equal((await mutate("/api/account/favorites/showrooms/showroom-unlisted", "PUT")).status, 404);
  assert.equal((await mutate("/api/account/favorites/showrooms/showroom-public", "PUT")).status, 204);

  assert.equal((await mutate("/api/account/favorites/products/product-public", "DELETE")).status, 204);
  assert.equal((await mutate("/api/account/favorites/products/product-public", "DELETE")).status, 204);
  assert.deepEqual(client.productFavorites.map((row) => row.userId), ["customer-2"]);
});

test("GET filters unavailable rows and returns stable mixed pagination", async (t) => {
  const client = new FakeLibraryClient();
  client.addProduct({ id: "a-product", status: "PUBLISHED", name: "A Product" });
  client.addProduct({ id: "z-product", status: "PUBLISHED", name: "Z Product" });
  client.addProduct({ id: "hidden-product", status: "ARCHIVED", name: "Hidden" });
  client.addShowroom({ id: "b-showroom", status: "PUBLISHED", name: "B Showroom" });
  client.productFavorites.push(
    favorite("customer-1", "hidden-product", "2026-07-16T05:00:00.000Z", "productId"),
    favorite("customer-1", "a-product", "2026-07-16T04:00:00.000Z", "productId"),
    favorite("customer-1", "z-product", "2026-07-16T03:00:00.000Z", "productId"),
  );
  client.showroomFavorites.push(
    favorite("customer-1", "b-showroom", "2026-07-16T04:00:00.000Z", "showroomId"),
  );
  const { base } = await startTestApp(t, { client });
  const headers = { Cookie: CUSTOMER_COOKIE, "X-Test-Actor": "CUSTOMER" };

  const response = await fetch(`${base}/api/account/favorites?limit=2&offset=1`, { headers });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.pagination, { limit: 2, offset: 1, total: 3 });
  assert.deepEqual(body.data.map(({ targetType, targetId }) => [targetType, targetId]), [
    ["SHOWROOM", "b-showroom"],
    ["PRODUCT", "z-product"],
  ]);
  assert.deepEqual(Object.keys(body.data[0].target).sort(), ["description", "id", "name", "slug"]);

  const products = await fetch(`${base}/api/account/favorites?targetType=PRODUCT&limit=20&offset=0`, { headers });
  const productBody = await products.json();
  assert.equal(productBody.pagination.total, 2);
  assert.ok(productBody.data.every((item) => item.targetType === "PRODUCT"));
  assert.equal(client.productFavorites.some((row) => row.productId === "hidden-product"), true, "filtering must retain the row");
});

test("favorites query validation rejects unknown filters and malformed pagination", async (t) => {
  const { base } = await startTestApp(t, { client: new FakeLibraryClient() });
  const headers = { Cookie: CUSTOMER_COOKIE, "X-Test-Actor": "CUSTOMER" };
  for (const query of ["targetType=ASSET", "limit=0", "offset=-1", "offset=10001", "limit=abc", "unknown=true"]) {
    assert.equal((await fetch(`${base}/api/account/favorites?${query}`, { headers })).status, 400);
  }
});

test("favorite mutations use the configured per-user limiter", async (t) => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    const client = new FakeLibraryClient();
    client.addProduct({ id: "rate-product", status: "PUBLISHED" });
    const { base } = await startTestApp(t, { client, mutationLimit: 1 });
    const options = {
      method: "PUT",
      headers: { ...MUTATION_HEADERS, "X-Test-Actor": "CUSTOMER" },
    };
    assert.equal((await fetch(`${base}/api/account/favorites/products/rate-product`, options)).status, 204);
    assert.equal((await fetch(`${base}/api/account/favorites/products/rate-product`, options)).status, 429);
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
  }
});

test("server mounts the account library router behind the disabled-by-default flag", async (t) => {
  const previousLibraryEnabled = process.env.ACCOUNT_LIBRARY_ENABLED;
  const previousHistoryEnabled = process.env.ACCOUNT_HISTORY_ENABLED;
  process.env.ACCOUNT_LIBRARY_ENABLED = "false";
  process.env.ACCOUNT_HISTORY_ENABLED = "false";
  t.after(() => {
    if (previousLibraryEnabled === undefined) delete process.env.ACCOUNT_LIBRARY_ENABLED;
    else process.env.ACCOUNT_LIBRARY_ENABLED = previousLibraryEnabled;
    if (previousHistoryEnabled === undefined) delete process.env.ACCOUNT_HISTORY_ENABLED;
    else process.env.ACCOUNT_HISTORY_ENABLED = previousHistoryEnabled;
  });
  const { shutdownServer, startServer } = await import("../src/server.js");
  const server = startServer(0);
  t.after(() => shutdownServer(server));
  await once(server, "listening");

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/account/favorites`);
  assert.equal(response.status, 404);
});

test("Prisma favorites retain archived rows while filtering them from responses", { skip: !hasDatabase }, async (t) => {
  const { default: prisma } = await import("../src/lib/prisma.js");
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const user = await prisma.user.create({
    data: {
      email: `favorite-${suffix}@example.com`,
      displayName: "Favorite Owner",
      passwordHash: "not-used",
      accountType: "CUSTOMER",
      profile: { create: {} },
    },
  });
  const product = await prisma.product.create({
    data: {
      id: `favorite-product-${suffix}`,
      name: "Favorite Product",
      modelUrl: "models/product.glb",
      status: "PUBLISHED",
    },
  });
  const showroom = await prisma.showroom.create({
    data: { name: "Favorite Showroom", status: "PUBLISHED" },
  });
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: user.id } });
    await prisma.showroom.deleteMany({ where: { id: showroom.id } });
    await prisma.product.deleteMany({ where: { id: product.id } });
  });
  const { base } = await startTestApp(t, { client: prisma });
  const headers = {
    ...MUTATION_HEADERS,
    "X-Test-Actor": "CUSTOMER",
    "X-Test-User": user.id,
  };

  assert.equal((await fetch(`${base}/api/account/favorites/products/${product.id}`, { method: "PUT", headers })).status, 204);
  assert.equal((await fetch(`${base}/api/account/favorites/showrooms/${showroom.id}`, { method: "PUT", headers })).status, 204);
  assert.equal((await (await fetch(`${base}/api/account/favorites`, { headers })).json()).pagination.total, 2);

  await prisma.product.update({ where: { id: product.id }, data: { status: "ARCHIVED" } });
  const filtered = await (await fetch(`${base}/api/account/favorites`, { headers })).json();
  assert.equal(filtered.pagination.total, 1);
  assert.deepEqual(filtered.data.map((item) => item.targetId), [showroom.id]);
  assert.equal(await prisma.productFavorite.count({ where: { userId: user.id, productId: product.id } }), 1);
});

async function startTestApp(t, {
  enabled = true,
  client,
  mutationLimit = 60,
  csrfMiddleware = csrfProtection,
  requireCustomerMiddleware = testCustomerAuth,
}) {
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use("/api/account", createAccountLibraryRouter({
    features: { accountLibraryEnabled: enabled },
    rateLimits: { accountLibraryMutationPerMinuteUser: mutationLimit },
  }, { client, csrfMiddleware, requireCustomerMiddleware }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  return { base: `http://127.0.0.1:${server.address().port}` };
}

function testCustomerAuth(req, res, next) {
  const accountType = req.get("x-test-actor");
  if (!accountType) return next(new ApiError(401, "Unauthorized"));
  if (accountType !== "CUSTOMER") return next(new ApiError(403, "Forbidden"));
  req.actor = { userId: req.get("x-test-user") || "customer-1", accountType };
  return next();
}

function favorite(userId, targetId, createdAt, field) {
  return { userId, [field]: targetId, createdAt: new Date(createdAt) };
}

class FakeLibraryClient {
  constructor() {
    this.products = new Map();
    this.showrooms = new Map();
    this.productFavorites = [];
    this.showroomFavorites = [];
    this.clock = 0;
    this.product = { findFirst: (args) => this.findTarget("PRODUCT", args) };
    this.showroom = { findFirst: (args) => this.findTarget("SHOWROOM", args) };
    this.productFavorite = this.favoriteDelegate("PRODUCT");
    this.showroomFavorite = this.favoriteDelegate("SHOWROOM");
  }

  addProduct(target) { this.products.set(target.id, normalizeTarget(target)); }
  addShowroom(target) { this.showrooms.set(target.id, normalizeTarget(target)); }

  findTarget(type, { where }) {
    const target = this.targets(type).get(where.id);
    return target && isPublic(target) ? target : null;
  }

  favoriteDelegate(type) {
    const idField = type === "PRODUCT" ? "productId" : "showroomId";
    return {
      upsert: async ({ create }) => {
        const rows = this.rows(type);
        const existing = rows.find((row) => row.userId === create.userId && row[idField] === create[idField]);
        if (existing) return existing;
        const row = { ...create, createdAt: new Date(Date.UTC(2026, 6, 16, 0, 0, ++this.clock)) };
        rows.push(row);
        return row;
      },
      deleteMany: async ({ where }) => {
        const rows = this.rows(type);
        const retained = rows.filter((row) => row.userId !== where.userId || row[idField] !== where[idField]);
        const count = rows.length - retained.length;
        rows.splice(0, rows.length, ...retained);
        return { count };
      },
      findMany: async ({ where, take }) => this.visibleRows(type, where.userId).slice(0, take).map((row) => ({
        ...row,
        [type === "PRODUCT" ? "product" : "showroom"]: this.targets(type).get(row[idField]),
      })),
      count: async ({ where }) => this.visibleRows(type, where.userId).length,
    };
  }

  visibleRows(type, userId) {
    const idField = type === "PRODUCT" ? "productId" : "showroomId";
    return this.rows(type)
      .filter((row) => row.userId === userId && isPublic(this.targets(type).get(row[idField])))
      .sort((left, right) => right.createdAt - left.createdAt || left[idField].localeCompare(right[idField]));
  }

  rows(type) { return type === "PRODUCT" ? this.productFavorites : this.showroomFavorites; }
  targets(type) { return type === "PRODUCT" ? this.products : this.showrooms; }
}

function normalizeTarget(target) {
  return { name: target.id, slug: null, description: null, deletedAt: null, ...target };
}

function isPublic(target) {
  return Boolean(target && target.status === "PUBLISHED" && target.deletedAt == null);
}
