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
const auditIds = [];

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

async function makeSystemUser(role = "SYSTEM_EDITOR") {
  const user = await prisma.user.create({
    data: {
      email: `${role}-${randomUUID()}@example.com`,
      displayName: role,
      passwordHash: "hash",
      systemRoles: { create: { role } },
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
      configSnapshot: {
        name: "Chair",
        slug: `chair-${id}`,
        modelAssetId: asset.id,
        introConfig: { enabled: true, autoPlay: true },
      },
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

async function waitForAudit(requestId) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const event = await prisma.auditEvent.findUnique({ where: { requestId } });
    if (event) {
      auditIds.push(event.id);
      return event;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Audit event not found for request ${requestId}`);
}

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.auditEvent.deleteMany({ where: { id: { in: auditIds } } });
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

test("two concurrent submissions for the same product: exactly one succeeds, the other 409s", async () => {
  const org = await makeOrg("submit-race");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const [first, second] = await Promise.all([
    api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} }),
    api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} }),
  ]);
  const statuses = [first.status, second.status].sort();
  assert.deepEqual(statuses, [201, 409]);

  const created = first.status === 201 ? first : second;
  reviewIds.push((await created.json()).id);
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

test("ORG_ADMIN approves a matching-hash review: atomic publish + review PUBLISHED", async () => {
  const org = await makeOrg("approve-ok");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const approveRes = await api(`/admin/products/${productId}/reviews/${review.id}/approve`, {
    method: "POST",
    auth: admin,
    body: {},
  });
  assert.equal(approveRes.status, 200);
  const approved = await approveRes.json();
  assert.equal(approved.status, "PUBLISHED");
  assert.equal(approved.reviewedByUserId, admin.userId);
  assert.ok(approved.publishedAt);

  const product = await prisma.product.findUnique({ where: { id: productId } });
  assert.equal(product.status, "PUBLISHED");
});

test("T10: a publish failure during approval rolls back the review claim (stays SUBMITTED, product not published)", async () => {
  const org = await makeOrg("approve-rollback");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  // Break publish WITHOUT touching the draft: flip the model asset to a
  // non-READY status. The draftHash is unchanged (so the pre-flight passes),
  // but publishProductDraftWithin's validation now throws inside the tx.
  const prod = await prisma.product.findUnique({ where: { id: productId } });
  await prisma.asset.update({ where: { id: prod.modelAssetId }, data: { status: "INVALID" } });

  const approveRes = await api(`/admin/products/${productId}/reviews/${review.id}/approve`, {
    method: "POST", auth: admin, body: {},
  });
  assert.equal(approveRes.status, 400, "publish validation fails");

  // The claim (status → PUBLISHED) must have rolled back with the failed publish.
  const afterReview = await prisma.publishReview.findUnique({ where: { id: review.id } });
  assert.equal(afterReview.status, "SUBMITTED", "review claim rolled back");
  assert.equal(afterReview.publishedAt, null);
  const afterProduct = await prisma.product.findUnique({ where: { id: productId } });
  assert.notEqual(afterProduct.status, "PUBLISHED", "product not published");
  assert.equal(afterProduct.publishedAt, null);

  // Restore so the product can be cleaned up / reused.
  await prisma.asset.update({ where: { id: prod.modelAssetId }, data: { status: "READY" } });
});

test("T10: a draft edit racing approval never publishes the unreviewed snapshot", async () => {
  const org = await makeOrg("approve-race");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  // The reviewed draft has name "Chair" (see makeValidProduct). Fire an approval
  // and a draft edit that renames it, concurrently — the in-transaction hash
  // re-check + row lock must ensure the two cannot interleave into publishing
  // the edited (unreviewed) snapshot.
  const modelAssetId = (await prisma.product.findUnique({ where: { id: productId } })).modelAssetId;
  const editedConfig = { name: "Chair (raced edit)", slug: `chair-${productId}`, modelAssetId };
  await Promise.all([
    api(`/admin/products/${productId}/reviews/${review.id}/approve`, { method: "POST", auth: admin, body: {} }),
    api(`/admin/products/${productId}/draft`, { method: "PATCH", auth: editor, body: { config: editedConfig } }),
  ]);

  // Invariant (holds whichever won the race): if the review published, the
  // public snapshot is the REVIEWED one ("Chair"), never the raced edit.
  const finalReview = await prisma.publishReview.findUnique({ where: { id: review.id } });
  if (finalReview.status === "PUBLISHED") {
    const published = await prisma.productPublishedConfig.findUnique({ where: { productId } });
    assert.equal(published.configSnapshot.name, "Chair", "published the reviewed snapshot, not the raced edit");
  } else {
    assert.equal(finalReview.status, "STALE", "otherwise the edit won and the review is STALE");
  }
});

test("approve rejects a stale draftHash and flips the review to STALE", async () => {
  const org = await makeOrg("approve-stale");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  // Draft edited after submission, before approval.
  await prisma.productDraft.update({
    where: { productId },
    data: { configSnapshot: { name: "Chair (edited)", slug: `chair-${productId}`, modelAssetId: (await prisma.product.findUnique({ where: { id: productId } })).modelAssetId } },
  });

  const approveRes = await api(`/admin/products/${productId}/reviews/${review.id}/approve`, {
    method: "POST",
    auth: admin,
    body: {},
  });
  assert.equal(approveRes.status, 409);

  const updated = await prisma.publishReview.findUnique({ where: { id: review.id } });
  assert.equal(updated.status, "STALE");
});

test("PATCHing the draft after submission immediately flips the active review to STALE", async () => {
  const org = await makeOrg("draft-patch-marks-stale");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const review = await (await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(review.id);

  const patchRes = await api(`/admin/products/${productId}/draft`, {
    method: "PATCH",
    auth: editor,
    body: { config: { name: "Chair (edited via PATCH)" } },
  });
  assert.equal(patchRes.status, 200);

  const updated = await prisma.publishReview.findUnique({ where: { id: review.id } });
  assert.equal(updated.status, "STALE");
});

test("PATCHing the draft when there is no active review is a no-op (no review to mark stale)", async () => {
  const org = await makeOrg("draft-patch-no-active-review");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const patchRes = await api(`/admin/products/${productId}/draft`, {
    method: "PATCH",
    auth: editor,
    body: { config: { name: "Chair (edited, nothing submitted yet)" } },
  });
  assert.equal(patchRes.status, 200);
});

test("ORG_EDITOR cannot approve (lacks org.content.review_publish)", async () => {
  const org = await makeOrg("approve-forbidden");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const approveRes = await api(`/admin/products/${productId}/reviews/${review.id}/approve`, {
    method: "POST",
    auth: editor,
    body: {},
  });
  assert.equal(approveRes.status, 403);
});

test("cross-org approve attempt is 404", async () => {
  const orgA = await makeOrg("approve-orgA");
  const orgB = await makeOrg("approve-orgB");
  const editorA = await makeOrgUser(orgA.id, "ORG_EDITOR");
  const adminB = await makeOrgUser(orgB.id, "ORG_ADMIN");
  const productA = await makeValidProduct({ organizationId: orgA.id });

  const submitRes = await api(`/admin/products/${productA}/reviews`, { method: "POST", auth: editorA, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const approveRes = await api(`/admin/products/${productA}/reviews/${review.id}/approve`, {
    method: "POST",
    auth: adminB,
    body: {},
  });
  assert.equal(approveRes.status, 404);
});

test("approving an already-resolved review is rejected (409)", async () => {
  const org = await makeOrg("approve-already-resolved");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const first = await api(`/admin/products/${productId}/reviews/${review.id}/approve`, { method: "POST", auth: admin, body: {} });
  assert.equal(first.status, 200);

  const second = await api(`/admin/products/${productId}/reviews/${review.id}/approve`, { method: "POST", auth: admin, body: {} });
  assert.equal(second.status, 409);
});

test("regression: direct /publish still works for ORG_ADMIN and for ORG_EDITOR under a DIRECT-policy org", async () => {
  const requireApprovalOrg = await makeOrg("publish-regression-admin");
  const admin = await makeOrgUser(requireApprovalOrg.id, "ORG_ADMIN");
  const productForAdmin = await makeValidProduct({ organizationId: requireApprovalOrg.id });
  const adminPublish = await api(`/admin/products/${productForAdmin}/publish`, { method: "POST", auth: admin, body: {} });
  assert.equal(adminPublish.status, 200);

  const directOrg = await makeOrg("publish-regression-editor-direct", "DIRECT");
  const editor = await makeOrgUser(directOrg.id, "ORG_EDITOR");
  const productForEditor = await makeValidProduct({ organizationId: directOrg.id });
  const editorPublish = await api(`/admin/products/${productForEditor}/publish`, { method: "POST", auth: editor, body: {} });
  assert.equal(editorPublish.status, 200);
});

test("gap fix: direct /publish now blocks ORG_EDITOR under a REQUIRE_APPROVAL org", async () => {
  const org = await makeOrg("publish-gap-fix");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const res = await api(`/admin/products/${productId}/publish`, { method: "POST", auth: editor, body: {} });
  assert.equal(res.status, 403);
});

test("gap fix: the legacy PATCH /publish quick-action also blocks ORG_EDITOR under a REQUIRE_APPROVAL org", async () => {
  const org = await makeOrg("publish-gap-fix-legacy");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const res = await api(`/admin/products/${productId}/publish`, { method: "PATCH", auth: editor, body: {} });
  assert.equal(res.status, 403, "the legacy PATCH route previously checked write instead of publish permission");
});

test("regression: the legacy PATCH /publish quick-action still works for ORG_ADMIN and syncs ProductPublishedConfig", async () => {
  const org = await makeOrg("publish-legacy-sync", "DIRECT");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const res = await api(`/admin/products/${productId}/publish`, { method: "PATCH", auth: admin, body: {} });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "PUBLISHED");

  const published = await prisma.productPublishedConfig.findUnique({ where: { productId } });
  assert.ok(published, "the legacy PATCH route previously never created/updated ProductPublishedConfig for draft-authored products");
  assert.equal(published.configSnapshot.name, "Chair");
});

test("ORG_ADMIN rejects a submitted review with a comment", async () => {
  const org = await makeOrg("reject-ok");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const rejectRes = await api(`/admin/products/${productId}/reviews/${review.id}/reject`, {
    method: "POST",
    auth: admin,
    body: { comment: "needs more work" },
  });
  assert.equal(rejectRes.status, 200);
  const rejected = await rejectRes.json();
  assert.equal(rejected.status, "REJECTED");
  assert.equal(rejected.reviewComment, "needs more work");
  assert.equal(rejected.reviewedByUserId, admin.userId);

  const product = await prisma.product.findUnique({ where: { id: productId } });
  assert.equal(product.status, "DRAFT", "rejection must not publish");
});

test("submitter cannot reject their own submission (that's cancel, not reject)", async () => {
  const org = await makeOrg("reject-self-forbidden");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const rejectRes = await api(`/admin/products/${productId}/reviews/${review.id}/reject`, {
    method: "POST",
    auth: editor,
    body: {},
  });
  assert.equal(rejectRes.status, 403);
});

test("submitter cancels their own submission", async () => {
  const org = await makeOrg("cancel-self");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const cancelRes = await api(`/admin/products/${productId}/reviews/${review.id}/cancel`, {
    method: "POST",
    auth: editor,
    body: {},
  });
  assert.equal(cancelRes.status, 200);
  const canceled = await cancelRes.json();
  assert.equal(canceled.status, "CANCELED");
});

test("ORG_ADMIN cancels another user's submission", async () => {
  const org = await makeOrg("cancel-admin");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const cancelRes = await api(`/admin/products/${productId}/reviews/${review.id}/cancel`, {
    method: "POST",
    auth: admin,
    body: {},
  });
  assert.equal(cancelRes.status, 200);
});

test("a different org's editor cannot cancel someone else's submission (neither submitter nor reviewer)", async () => {
  const orgA = await makeOrg("cancel-outsider-a");
  const orgB = await makeOrg("cancel-outsider-b");
  const editorA = await makeOrgUser(orgA.id, "ORG_EDITOR");
  const editorB = await makeOrgUser(orgB.id, "ORG_EDITOR");
  const productA = await makeValidProduct({ organizationId: orgA.id });

  const submitRes = await api(`/admin/products/${productA}/reviews`, { method: "POST", auth: editorA, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const cancelRes = await api(`/admin/products/${productA}/reviews/${review.id}/cancel`, {
    method: "POST",
    auth: editorB,
    body: {},
  });
  assert.equal(cancelRes.status, 404, "cross-org — must not leak existence");
});

test("cannot reject or cancel a review that already left SUBMITTED", async () => {
  const org = await makeOrg("reject-already-resolved");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const firstReject = await api(`/admin/products/${productId}/reviews/${review.id}/reject`, { method: "POST", auth: admin, body: {} });
  assert.equal(firstReject.status, 200);

  const secondReject = await api(`/admin/products/${productId}/reviews/${review.id}/reject`, { method: "POST", auth: admin, body: {} });
  assert.equal(secondReject.status, 409);

  const cancelAfterReject = await api(`/admin/products/${productId}/reviews/${review.id}/cancel`, { method: "POST", auth: editor, body: {} });
  assert.equal(cancelAfterReject.status, 409);
});

test("SYSTEM_EDITOR force-publishes a REJECTED review via override", async () => {
  const org = await makeOrg("override-rejected");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const systemEditor = await makeSystemUser("SYSTEM_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);
  await api(`/admin/products/${productId}/reviews/${review.id}/reject`, { method: "POST", auth: admin, body: {} });

  const overrideRes = await api(`/admin/products/${productId}/reviews/${review.id}/override-publish`, {
    method: "POST",
    auth: systemEditor,
    body: {},
  });
  assert.equal(overrideRes.status, 200);
  const overridden = await overrideRes.json();
  assert.equal(overridden.status, "PUBLISHED");

  const product = await prisma.product.findUnique({ where: { id: productId } });
  assert.equal(product.status, "PUBLISHED");
});

test("SYSTEM_EDITOR can approve a routine on-hash review (not just override stuck ones)", async () => {
  const org = await makeOrg("approve-system-editor");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const systemEditor = await makeSystemUser("SYSTEM_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const review = await (await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(review.id);

  const approveRes = await api(`/admin/products/${productId}/reviews/${review.id}/approve`, {
    method: "POST",
    auth: systemEditor,
    body: {},
  });
  assert.equal(approveRes.status, 200);
  assert.equal((await approveRes.json()).status, "PUBLISHED");
});

test("ORG_ADMIN cannot use override-publish (lacks system.publish.override)", async () => {
  const org = await makeOrg("override-forbidden");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const overrideRes = await api(`/admin/products/${productId}/reviews/${review.id}/override-publish`, {
    method: "POST",
    auth: admin,
    body: {},
  });
  assert.equal(overrideRes.status, 403);
});

test("override-publish refuses a review that is already PUBLISHED or CANCELED", async () => {
  const org = await makeOrg("override-already-resolved");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const systemEditor = await makeSystemUser("SYSTEM_EDITOR");
  const productId = await makeValidProduct({ organizationId: org.id });

  const submitRes = await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);

  const cancelRes = await api(`/admin/products/${productId}/reviews/${review.id}/cancel`, { method: "POST", auth: editor, body: {} });
  assert.equal(cancelRes.status, 200);

  const overrideRes = await api(`/admin/products/${productId}/reviews/${review.id}/override-publish`, {
    method: "POST",
    auth: systemEditor,
    body: {},
  });
  assert.equal(overrideRes.status, 409);
});

test("submit, approve, reject, cancel, and override-publish each record exactly one audit event", async () => {
  const org = await makeOrg("audit-wiring");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const systemEditor = await makeSystemUser("SYSTEM_EDITOR");

  // submit
  const productForSubmit = await makeValidProduct({ organizationId: org.id });
  const submitRes = await api(`/admin/products/${productForSubmit}/reviews`, { method: "POST", auth: editor, body: {} });
  const submitted = await submitRes.json();
  reviewIds.push(submitted.id);
  const submitEvent = await waitForAudit(submitRes.headers.get("x-request-id"));
  assert.equal(submitEvent.action, "publish_review.submit");
  assert.equal(submitEvent.targetType, "Product");
  assert.equal(submitEvent.targetId, productForSubmit);
  assert.equal(submitEvent.metadata.reviewId, submitted.id);
  assert.equal(submitEvent.organizationId, org.id);

  // approve (atomic publish — one event, not two)
  const approveRes = await api(`/admin/products/${productForSubmit}/reviews/${submitted.id}/approve`, {
    method: "POST",
    auth: admin,
    body: {},
  });
  const approveEvent = await waitForAudit(approveRes.headers.get("x-request-id"));
  assert.equal(approveEvent.action, "publish_review.approve");
  assert.equal(approveEvent.metadata.resultStatus, "PUBLISHED");
  assert.equal(approveEvent.metadata.reviewId, submitted.id);

  // reject
  const productForReject = await makeValidProduct({ organizationId: org.id });
  const submitForReject = await (await api(`/admin/products/${productForReject}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(submitForReject.id);
  const rejectRes = await api(`/admin/products/${productForReject}/reviews/${submitForReject.id}/reject`, {
    method: "POST",
    auth: admin,
    body: {},
  });
  const rejectEvent = await waitForAudit(rejectRes.headers.get("x-request-id"));
  assert.equal(rejectEvent.action, "publish_review.reject");

  // cancel
  const productForCancel = await makeValidProduct({ organizationId: org.id });
  const submitForCancel = await (await api(`/admin/products/${productForCancel}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(submitForCancel.id);
  const cancelRes = await api(`/admin/products/${productForCancel}/reviews/${submitForCancel.id}/cancel`, {
    method: "POST",
    auth: editor,
    body: {},
  });
  const cancelEvent = await waitForAudit(cancelRes.headers.get("x-request-id"));
  assert.equal(cancelEvent.action, "publish_review.cancel");

  // override-publish
  const productForOverride = await makeValidProduct({ organizationId: org.id });
  const submitForOverride = await (await api(`/admin/products/${productForOverride}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(submitForOverride.id);
  await api(`/admin/products/${productForOverride}/reviews/${submitForOverride.id}/reject`, { method: "POST", auth: admin, body: {} });
  const overrideRes = await api(`/admin/products/${productForOverride}/reviews/${submitForOverride.id}/override-publish`, {
    method: "POST",
    auth: systemEditor,
    body: {},
  });
  const overrideEvent = await waitForAudit(overrideRes.headers.get("x-request-id"));
  assert.equal(overrideEvent.action, "publish_review.override_publish");
});

test("GET /:id/reviews returns the full review history for a product, oldest first", async () => {
  const org = await makeOrg("list-reviews");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const productId = await makeValidProduct({ organizationId: org.id });

  const first = await (await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(first.id);
  await api(`/admin/products/${productId}/reviews/${first.id}/reject`, { method: "POST", auth: admin, body: {} });

  const second = await (await api(`/admin/products/${productId}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(second.id);

  const res = await api(`/admin/products/${productId}/reviews`, { auth: editor });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.length, 2);
  assert.equal(body[0].id, first.id);
  assert.equal(body[0].status, "REJECTED");
  assert.equal(body[1].id, second.id);
  assert.equal(body[1].status, "SUBMITTED");
});

test("GET /:id/reviews is 404 cross-org", async () => {
  const orgA = await makeOrg("list-reviews-orgA");
  const orgB = await makeOrg("list-reviews-orgB");
  const editorA = await makeOrgUser(orgA.id, "ORG_EDITOR");
  const editorB = await makeOrgUser(orgB.id, "ORG_EDITOR");
  const productA = await makeValidProduct({ organizationId: orgA.id });

  const res = await api(`/admin/products/${productA}/reviews`, { auth: editorB });
  assert.equal(res.status, 404);
});
