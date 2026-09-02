import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { createCommunityReport } from "../src/lib/communityService.js";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER = "local";
process.env.PUBLIC_STORAGE_BASE_URL = "http://cdn.example/storage";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await shutdownServer(server);
});

test("SYSTEM_ADMIN can list reports and moderate a review with a bounded audit event", async (t) => {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const [author, reporter] = await Promise.all([
    prisma.user.create({ data: { email: `community-admin-author-${suffix}@example.com`, displayName: "Author", accountType: "CUSTOMER", emailVerifiedAt: new Date() } }),
    prisma.user.create({ data: { email: `community-admin-reporter-${suffix}@example.com`, displayName: "Reporter", accountType: "CUSTOMER", emailVerifiedAt: new Date() } }),
  ]);
  const product = await prisma.product.create({ data: { id: `community-admin-product-${suffix}`, name: "Community Admin Product", modelUrl: "models/product.glb", status: "PUBLISHED" } });
  const review = await prisma.productReview.create({ data: { userId: author.id, productId: product.id, rating: 3, body: "Needs moderation" } });
  t.after(async () => {
    await prisma.auditEvent.deleteMany({ where: { targetId: review.id } });
    await prisma.contentReport.deleteMany({ where: { reporterUserId: reporter.id } });
    await prisma.productReview.deleteMany({ where: { id: review.id } });
    await prisma.product.deleteMany({ where: { id: product.id } });
    await prisma.user.deleteMany({ where: { id: { in: [author.id, reporter.id] } } });
  });
  await createCommunityReport("PRODUCT_REVIEW", reporter.id, review.id, { reason: "SPAM" }, prisma);

  const reports = await request("/admin/community/reports?targetType=PRODUCT_REVIEW");
  assert.equal(reports.response.status, 200);
  assert.ok(reports.body.data.some((report) => report.targetId === review.id && report.reporter.email === undefined));
  assert.deepEqual(Object.keys(reports.body).sort(), ["data", "limit", "offset", "total"]);

  const moderation = await request(`/admin/community/reviews/${review.id}/moderation`, {
    method: "PATCH",
    body: JSON.stringify({ status: "HIDDEN", reason: "SPAM" }),
  });
  assert.equal(moderation.response.status, 200);
  assert.deepEqual(moderation.body.moderationReason, "SPAM");
  assert.equal(moderation.body.status, "HIDDEN");

  const reviews = await request("/admin/community/reviews?status=HIDDEN");
  const listed = reviews.body.data.find((row) => row.id === review.id);
  assert.equal(reviews.response.status, 200);
  assert.equal(listed.author.email, undefined);
  assert.equal(listed.status, "HIDDEN");

  const audit = await waitForAudit(review.id);
  assert.equal(audit.action, "community.review.hidden");
  assert.deepEqual(audit.metadata, { reason: "SPAM", resultStatus: "HIDDEN", statusCode: 200 });
});

async function request(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-admin-api-key": process.env.ADMIN_API_KEY,
      ...options.headers,
    },
  });
  return { response, body: response.status === 204 ? null : await response.json() };
}

async function waitForAudit(targetId) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const audit = await prisma.auditEvent.findFirst({
      where: { targetId, action: "community.review.hidden" },
      orderBy: { createdAt: "desc" },
    });
    if (audit) return audit;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("Expected a community moderation audit event");
}
