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
const productIds = [];
const assetIds = [];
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

/** A product with a complete, valid draft (name/slug/READY model) ready to submit or publish. */
async function makeValidProduct({ organizationId = null } = {}) {
  const id = `review-product-${randomUUID()}`;
  const asset = await prisma.asset.create({
    data: { id: randomUUID(), key: `products/${id}/model.glb`, kind: "MODEL", status: "READY" },
  });
  assetIds.push(asset.id);
  await prisma.product.create({
    data: { id, name: "Chair", modelUrl: asset.key, modelAssetId: asset.id, organizationId },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId: id,
      configSnapshot: { name: "Chair", slug: `chair-${id}`, modelAssetId: asset.id },
    },
  });
  productIds.push(id);
  return id;
}

function api(path, { method = "GET", auth, body } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(auth ? { Cookie: auth.cookieHeader, "X-CSRF-Token": auth.csrf } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.publishReview.deleteMany({ where: { id: { in: reviewIds } } });
  await prisma.productDraft.deleteMany({ where: { productId: { in: productIds } } });
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

test("ORG_EDITOR submits a valid draft for review in a REQUIRE_APPROVAL org", async () => {
  const org = await makeOrg("submit-ok");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const res = await api(`/admin/products/${productId}/reviews`, {
    method: "POST",
    auth: editor,
    body: { comment: "please review" },
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  reviewIds.push(body.id);
  assert.equal(body.status, "SUBMITTED");
  assert.equal(body.submitComment, "please review");
  assert.equal(body.organizationId, org.id);
});

test("submitting again while a review is already active is rejected with 409", async () => {
  const org = await makeOrg("submit-conflict");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const first = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  assert.equal(first.status, 201);
  reviewIds.push((await first.json()).id);

  const second = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  assert.equal(second.status, 409);
});

test("ORG_ADMIN cannot use the submit-for-review endpoint (publishes directly instead)", async () => {
  const org = await makeOrg("submit-admin-forbidden");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const res = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: admin, body: {} });
  assert.equal(res.status, 403);
});

test("submitting for an org with publishPolicy=DIRECT is rejected — that org doesn't use this workflow", async () => {
  const org = await makeOrg("submit-direct-org", "DIRECT");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const res = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  assert.equal(res.status, 400);
});

test("submitting for shared/system content (no organization) is rejected", async () => {
  const org = await makeOrg("submit-shared-actor");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: null });

  const res = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  assert.equal(res.status, 400);
});

test("cross-org submission attempt is 404, not 403 (don't leak existence)", async () => {
  const orgA = await makeOrg("submit-orgA");
  const orgB = await makeOrg("submit-orgB");
  const editorB = await makeOrgUser(orgB.id, "ORG_EDITOR");
  const productA = await makeValidProduct({ organizationId: orgA.id });

  const res = await api(`/admin/products/${productA}/reviews`, { method: "POST", auth: editorB, body: {} });
  assert.equal(res.status, 404);
});
