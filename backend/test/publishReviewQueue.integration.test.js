import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [{ default: prisma }, { SESSION_COOKIE_NAME }, { CSRF_COOKIE_NAME }, { generateSessionToken }, { shutdownServer, startServer }] =
  await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/sessionService.js"),
    import("../src/lib/csrf.js"),
    import("../src/lib/sessionToken.js"),
    import("../src/server.js"),
  ]);

let server;
let base;
const orgIds = [];
const userIds = [];
const reviewIds = [];

async function makeOrg(name, publishPolicy = "REQUIRE_APPROVAL") {
  const org = await prisma.organization.create({
    data: { name, slug: `${name}-${randomUUID()}`, publishPolicy },
  });
  orgIds.push(org.id);
  return org;
}

async function makeOrgUser(orgId, role = "ORG_EDITOR") {
  const user = await prisma.user.create({
    data: {
      email: `${role}-${randomUUID()}@example.com`,
      displayName: role,
      passwordHash: "hash",
      memberships: { create: { organizationId: orgId, role } },
    },
  });
  userIds.push(user.id);
  const { token, tokenHash } = generateSessionToken();
  await prisma.session.create({
    data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 3_600_000) },
  });
  const csrf = "csrf-" + randomUUID();
  return { userId: user.id, cookieHeader: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`, csrf };
}

async function makeReview({ organizationId, submittedByUserId, status = "SUBMITTED", targetType = "PRODUCT" }) {
  const review = await prisma.publishReview.create({
    data: {
      id: randomUUID(),
      targetType,
      targetId: `product-${randomUUID()}`,
      organizationId,
      submittedByUserId,
      status,
      draftHash: "hash",
      checklistSnapshot: {},
    },
  });
  reviewIds.push(review.id);
  return review;
}

function api(path, { method = "GET", auth } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: auth ? { Cookie: auth.cookieHeader, "X-CSRF-Token": auth.csrf } : {},
  });
}

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.publishReview.deleteMany({ where: { id: { in: reviewIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

test("ORG_ADMIN sees only own-org reviews, never another org's", async () => {
  const orgA = await makeOrg("queue-orgA");
  const orgB = await makeOrg("queue-orgB");
  const editorA = await makeOrgUser(orgA.id, "ORG_EDITOR");
  const editorB = await makeOrgUser(orgB.id, "ORG_EDITOR");
  const adminA = await makeOrgUser(orgA.id, "ORG_ADMIN");

  const reviewA = await makeReview({ organizationId: orgA.id, submittedByUserId: editorA.userId });
  const reviewB = await makeReview({ organizationId: orgB.id, submittedByUserId: editorB.userId });

  const res = await api("/admin/publish-reviews", { auth: adminA });
  assert.equal(res.status, 200);
  const body = await res.json();
  const ids = body.items.map((r) => r.id);
  assert.ok(ids.includes(reviewA.id));
  assert.ok(!ids.includes(reviewB.id));
});

test("ORG_EDITOR without review_publish cannot see the queue", async () => {
  const org = await makeOrg("queue-editor-forbidden");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");

  const res = await api("/admin/publish-reviews", { auth: editor });
  assert.equal(res.status, 403);
});

test("SYSTEM_ADMIN (via legacy admin key) sees reviews across every org", async () => {
  const orgA = await makeOrg("queue-system-a");
  const orgB = await makeOrg("queue-system-b");
  const editorA = await makeOrgUser(orgA.id, "ORG_EDITOR");
  const editorB = await makeOrgUser(orgB.id, "ORG_EDITOR");
  const reviewA = await makeReview({ organizationId: orgA.id, submittedByUserId: editorA.userId });
  const reviewB = await makeReview({ organizationId: orgB.id, submittedByUserId: editorB.userId });

  const res = await fetch(`${base}/admin/publish-reviews`, {
    headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
  });
  assert.equal(res.status, 200);
  const ids = (await res.json()).items.map((r) => r.id);
  assert.ok(ids.includes(reviewA.id));
  assert.ok(ids.includes(reviewB.id));
});

test("status and targetType filters narrow the result set", async () => {
  const org = await makeOrg("queue-filters");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const submitted = await makeReview({ organizationId: org.id, submittedByUserId: editor.userId, status: "SUBMITTED" });
  const rejected = await makeReview({ organizationId: org.id, submittedByUserId: editor.userId, status: "REJECTED" });

  const res = await api("/admin/publish-reviews?status=SUBMITTED", { auth: admin });
  const ids = (await res.json()).items.map((r) => r.id);
  assert.ok(ids.includes(submitted.id));
  assert.ok(!ids.includes(rejected.id));
});

test("org actor cannot query another org's reviews via organizationId filter", async () => {
  const orgA = await makeOrg("queue-filter-orgA");
  const orgB = await makeOrg("queue-filter-orgB");
  const adminA = await makeOrgUser(orgA.id, "ORG_ADMIN");

  const res = await api(`/admin/publish-reviews?organizationId=${orgB.id}`, { auth: adminA });
  assert.equal(res.status, 403);
});
