import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";

import { ApiError, errorHandler, notFoundHandler } from "../src/middleware/errors.js";
import { createAccountCommunityRouter, createPublicCommunityRouter } from "../src/routes/communityRoutes.js";

const hasDatabase = Boolean(process.env.DATABASE_URL);
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/showroom_test_import_only";

const COMMUNITY_CONFIG = {
  features: { customerCommunityEnabled: true },
  rateLimits: {
    communityCreatePerHourUser: 10,
    communityCreatePerHourIp: 20,
    communityReportPerHourUser: 10,
    communityReportPerHourIp: 20,
    communityUpdatePerHourUser: 20,
  },
};

const MUTATION_HEADERS = {
  "Content-Type": "application/json",
  "X-CSRF-Token": "community-csrf",
};

test("Community routes return 404 before auth, CSRF, or database access while disabled", async (t) => {
  const config = { ...COMMUNITY_CONFIG, features: { customerCommunityEnabled: false } };
  const client = new Proxy({}, { get: () => { throw new Error("database must not be touched"); } });
  const { base } = await startApp(t, { config, client });

  assert.equal((await fetch(`${base}/api/community/products/published/reviews`)).status, 404);
  assert.equal((await fetch(`${base}/api/account/community/reviews/any`, {
    method: "PATCH",
    headers: MUTATION_HEADERS,
    body: JSON.stringify({ body: "not reached" }),
  })).status, 404);
});

test("server mounts Community behind the disabled-by-default capability", async (t) => {
  process.env.CUSTOMER_COMMUNITY_ENABLED = "false";
  const { shutdownServer, startServer } = await import("../src/server.js");
  const server = startServer(0);
  t.after(() => shutdownServer(server));
  await once(server, "listening");

  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/community/products/any/reviews`)).status, 404);
});

test("Customer activity lists are CSRF-protected, owner-scoped, and paginated", async (t) => {
  let reviewQuery;
  const client = {
    productReview: {
      findMany: async (query) => {
        reviewQuery = query;
        return [{
          id: "review-1",
          productId: "product-1",
          rating: 5,
          body: "A clear review.",
          status: "PUBLISHED",
          moderationReason: null,
          createdAt: new Date("2026-09-03T00:00:00.000Z"),
          updatedAt: new Date("2026-09-03T00:00:00.000Z"),
        }];
      },
      count: async () => 1,
    },
    showroomComment: { findMany: async () => [], count: async () => 0 },
  };
  const { base } = await startApp(t, { client });

  const response = await fetch(`${base}/api/account/community/reviews?limit=10&offset=0`, {
    headers: { "X-CSRF-Token": "community-csrf", "X-Test-User": "customer-1" },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    data: [{
      id: "review-1",
      targetId: "product-1",
      rating: 5,
      body: "A clear review.",
      status: "PUBLISHED",
      moderationReason: null,
      createdAt: "2026-09-03T00:00:00.000Z",
      updatedAt: "2026-09-03T00:00:00.000Z",
    }],
    total: 1,
    limit: 10,
    offset: 0,
  });
  assert.deepEqual(reviewQuery.where, { userId: "customer-1", status: { not: "DELETED_BY_AUTHOR" } });
  assert.deepEqual(reviewQuery.orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
  assert.equal(reviewQuery.take, 10);
  assert.equal(reviewQuery.skip, 0);
});

test("Community public reads protect identity and Customer writes enforce verification, ownership, and published targets", { skip: !hasDatabase }, async (t) => {
  const { default: prisma } = await import("../src/lib/prisma.js");
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const [verified, unverified, other] = await Promise.all([
    prisma.user.create({ data: {
      email: `community-verified-${suffix}@example.com`, displayName: "Verified Customer", accountType: "CUSTOMER", emailVerifiedAt: new Date(),
    } }),
    prisma.user.create({ data: {
      email: `community-unverified-${suffix}@example.com`, displayName: "Unverified Customer", accountType: "CUSTOMER",
    } }),
    prisma.user.create({ data: {
      email: `community-other-${suffix}@example.com`, displayName: "Other Customer", accountType: "CUSTOMER", emailVerifiedAt: new Date(),
    } }),
  ]);
  const [product, archivedProduct, showroom] = await Promise.all([
    prisma.product.create({ data: { id: `community-public-${suffix}`, name: "Public product", modelUrl: "models/product.glb", status: "PUBLISHED" } }),
    prisma.product.create({ data: { id: `community-archived-${suffix}`, name: "Archived product", modelUrl: "models/product.glb", status: "ARCHIVED" } }),
    prisma.showroom.create({ data: { name: `Community showroom ${suffix}`, status: "PUBLISHED" } }),
  ]);
  t.after(async () => {
    await prisma.contentReport.deleteMany({ where: { reporterUserId: { in: [verified.id, unverified.id, other.id] } } });
    await prisma.productReview.deleteMany({ where: { productId: { in: [product.id, archivedProduct.id] } } });
    await prisma.showroomComment.deleteMany({ where: { showroomId: showroom.id } });
    await prisma.showroom.deleteMany({ where: { id: showroom.id } });
    await prisma.product.deleteMany({ where: { id: { in: [product.id, archivedProduct.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [verified.id, unverified.id, other.id] } } });
  });
  await prisma.productReview.create({
    data: { userId: other.id, productId: product.id, rating: 2, body: "Hidden content", status: "HIDDEN" },
  });
  const { base } = await startApp(t, { client: prisma });

  const post = (path, userId, body) => fetch(`${base}${path}`, {
    method: "POST",
    headers: { ...MUTATION_HEADERS, "X-Test-User": userId },
    body: JSON.stringify(body),
  });
  assert.equal((await post(`/api/community/products/${product.id}/reviews`, unverified.id, { rating: 5, body: "Needs verification" })).status, 403);
  assert.equal((await post(`/api/community/products/${archivedProduct.id}/reviews`, verified.id, { rating: 5, body: "Unavailable target" })).status, 404);

  const created = await post(`/api/community/products/${product.id}/reviews`, verified.id, { rating: 5, body: "  Great\r\nchair.  " });
  assert.equal(created.status, 201);
  const review = await created.json();
  assert.deepEqual(Object.keys(review).sort(), ["body", "createdAt", "displayName", "id", "rating", "updatedAt"]);
  assert.equal(review.displayName, "Verified Customer");
  assert.equal(review.body, "Great\nchair.");

  const report = await post(`/api/community/reviews/${review.id}/reports`, other.id, { reason: "SPAM" });
  assert.equal(report.status, 204);
  assert.equal((await post(`/api/community/reviews/${review.id}/reports`, other.id, { reason: "ABUSE" })).status, 409);

  assert.equal((await post(`/api/community/products/${product.id}/reviews`, verified.id, { rating: 4, body: "Duplicate" })).status, 409);
  const publicReviews = await (await fetch(`${base}/api/community/products/${product.id}/reviews`)).json();
  assert.equal(publicReviews.data.length, 1);
  assert.deepEqual(Object.keys(publicReviews.data[0]).sort(), ["body", "createdAt", "displayName", "id", "rating", "updatedAt"]);

  const unverifiedReview = await prisma.productReview.create({
    data: { userId: unverified.id, productId: archivedProduct.id, rating: 3, body: "Existing unverified review" },
  });
  assert.equal((await fetch(`${base}/api/account/community/reviews/${unverifiedReview.id}`, {
    method: "PATCH", headers: { ...MUTATION_HEADERS, "X-Test-User": unverified.id }, body: JSON.stringify({ body: "Not permitted" }),
  })).status, 403);

  const update = await fetch(`${base}/api/account/community/reviews/${review.id}`, {
    method: "PATCH", headers: { ...MUTATION_HEADERS, "X-Test-User": verified.id }, body: JSON.stringify({ body: "Updated review" }),
  });
  assert.equal(update.status, 200);
  assert.equal((await update.json()).body, "Updated review");
  assert.equal((await fetch(`${base}/api/account/community/reviews/${review.id}`, {
    method: "DELETE", headers: { ...MUTATION_HEADERS, "X-Test-User": other.id },
  })).status, 404);
  assert.equal((await fetch(`${base}/api/account/community/reviews/${review.id}`, {
    method: "DELETE", headers: { ...MUTATION_HEADERS, "X-Test-User": verified.id },
  })).status, 204);
  assert.equal((await (await fetch(`${base}/api/community/products/${product.id}/reviews`)).json()).data.length, 0);

  const comment = await post(`/api/community/showrooms/${showroom.id}/comments`, verified.id, { body: "A useful showroom." });
  assert.equal(comment.status, 201);
  assert.equal((await comment.json()).displayName, "Verified Customer");
});

async function startApp(t, { config = COMMUNITY_CONFIG, client }) {
  const app = express();
  app.use(express.json());
  const csrfMiddleware = (req, res, next) => req.get("x-csrf-token") === "community-csrf"
    ? next()
    : next(new ApiError(403, "CSRF token invalid"));
  const requireCustomerMiddleware = (req, res, next) => {
    const userId = req.get("x-test-user");
    return userId
      ? ((req.actor = { userId, accountType: "CUSTOMER" }), next())
      : next(new ApiError(401, "Unauthorized"));
  };
  const dependencies = { client, csrfMiddleware, requireCustomerMiddleware };
  app.use("/api/community", createPublicCommunityRouter(config, dependencies));
  app.use("/api/account/community", createAccountCommunityRouter(config, dependencies));
  app.use(notFoundHandler);
  app.use(errorHandler);
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  return { base: `http://127.0.0.1:${server.address().port}` };
}
