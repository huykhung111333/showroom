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
const showroomIds = [];
const reviewIds = [];
const assetIds = [];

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
    data: { email: `${role}-${randomUUID()}@example.com`, displayName: role, passwordHash: "hash", systemRoles: { create: { role } } },
  });
  userIds.push(user.id);
  const { token, tokenHash } = generateSessionToken();
  await prisma.session.create({
    data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 3_600_000) },
  });
  const csrf = "csrf-" + randomUUID();
  return { userId: user.id, cookieHeader: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`, csrf };
}

/** A showroom with a complete, valid draft (name/slug) ready to submit or publish. */
/** A showroom with a complete, valid draft (name/slug/placement) ready to submit or publish. */
async function makeValidShowroom({ organizationId = null } = {}) {
  const id = `review-showroom-${randomUUID()}`;
  const asset = await prisma.asset.create({
    data: { id: randomUUID(), key: `models/${id}.glb`, kind: "MODEL", status: "READY" },
  });
  assetIds.push(asset.id);
  await prisma.showroom.create({ data: { id, name: "Loft", organizationId } });
  await prisma.showroomDraft.create({
    data: {
      id: randomUUID(),
      showroomId: id,
      configSnapshot: {
        name: "Loft",
        slug: `loft-${id}`,
        placements: [{
          localId: "decoration-1",
          assetId: asset.id,
          linkedProductId: null,
          instanceLabel: "Chair",
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          visible: true,
          isInteractive: false,
          editorLocked: false,
        }],
      },
    },
  });
  showroomIds.push(id);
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
  await prisma.showroomDraft.deleteMany({ where: { showroomId: { in: showroomIds } } });
  await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

test("ORG_EDITOR submits a Showroom draft for review; ORG_ADMIN approves — atomic publish", async () => {
  const org = await makeOrg("showroom-review-ok");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const showroomId = await makeValidShowroom({ organizationId: org.id });

  const submitRes = await api(`/admin/showrooms/${showroomId}/reviews`, { method: "POST", auth: editor, body: {} });
  assert.equal(submitRes.status, 201);
  const review = await submitRes.json();
  reviewIds.push(review.id);
  assert.equal(review.status, "SUBMITTED");
  assert.equal(review.targetType, "SHOWROOM");

  const approveRes = await api(`/admin/showrooms/${showroomId}/reviews/${review.id}/approve`, {
    method: "POST",
    auth: admin,
    body: {},
  });
  assert.equal(approveRes.status, 200);
  assert.equal((await approveRes.json()).status, "PUBLISHED");

  const showroom = await prisma.showroom.findUnique({ where: { id: showroomId } });
  assert.equal(showroom.status, "PUBLISHED");
});

test("ORG_EDITOR cannot submit when the org's publishPolicy is DIRECT", async () => {
  const org = await makeOrg("showroom-direct-org", "DIRECT");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const showroomId = await makeValidShowroom({ organizationId: org.id });

  const res = await api(`/admin/showrooms/${showroomId}/reviews`, { method: "POST", auth: editor, body: {} });
  assert.equal(res.status, 400);
});

test("cross-org submit/approve is 404", async () => {
  const orgA = await makeOrg("showroom-orgA");
  const orgB = await makeOrg("showroom-orgB");
  const editorA = await makeOrgUser(orgA.id, "ORG_EDITOR");
  const editorB = await makeOrgUser(orgB.id, "ORG_EDITOR");
  const showroomA = await makeValidShowroom({ organizationId: orgA.id });

  const submitByB = await api(`/admin/showrooms/${showroomA}/reviews`, { method: "POST", auth: editorB, body: {} });
  assert.equal(submitByB.status, 404);
});

test("gap fix: direct /publish blocks ORG_EDITOR under REQUIRE_APPROVAL, still works for ORG_ADMIN", async () => {
  const org = await makeOrg("showroom-publish-gap");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const showroomForEditor = await makeValidShowroom({ organizationId: org.id });
  const showroomForAdmin = await makeValidShowroom({ organizationId: org.id });

  const editorPublish = await api(`/admin/showrooms/${showroomForEditor}/publish`, { method: "POST", auth: editor, body: {} });
  assert.equal(editorPublish.status, 403);

  const adminPublish = await api(`/admin/showrooms/${showroomForAdmin}/publish`, { method: "POST", auth: admin, body: {} });
  assert.equal(adminPublish.status, 200);
});

test("PATCHing a Showroom draft after submission immediately flips the active review to STALE", async () => {
  const org = await makeOrg("showroom-draft-patch-marks-stale");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const showroomId = await makeValidShowroom({ organizationId: org.id });

  const review = await (await api(`/admin/showrooms/${showroomId}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(review.id);

  // patchShowroomDraft requires the full config (placements + roomConfig) —
  // a partial patch is rejected with 400, unlike Product's merge-based upsertDraft.
  const asset = await prisma.asset.findFirstOrThrow({ where: { key: `models/${showroomId}.glb` } });
  const patchRes = await api(`/admin/showrooms/${showroomId}/draft`, {
    method: "PATCH",
    auth: editor,
    body: {
      config: {
        name: "Loft (edited via PATCH)",
        slug: `loft-${showroomId}`,
        placements: [{
          localId: "decoration-1",
          assetId: asset.id,
          linkedProductId: null,
          instanceLabel: "Chair",
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          visible: true,
          isInteractive: false,
          editorLocked: false,
        }],
        roomConfig: {},
      },
    },
  });
  assert.equal(patchRes.status, 200);

  const updated = await prisma.publishReview.findUnique({ where: { id: review.id } });
  assert.equal(updated.status, "STALE");
});

test("reject and cancel work the same as Product", async () => {
  const org = await makeOrg("showroom-reject-cancel");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");

  const showroomForReject = await makeValidShowroom({ organizationId: org.id });
  const reviewForReject = await (await api(`/admin/showrooms/${showroomForReject}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(reviewForReject.id);
  const rejectRes = await api(`/admin/showrooms/${showroomForReject}/reviews/${reviewForReject.id}/reject`, {
    method: "POST",
    auth: admin,
    body: { comment: "no" },
  });
  assert.equal(rejectRes.status, 200);
  assert.equal((await rejectRes.json()).status, "REJECTED");

  const showroomForCancel = await makeValidShowroom({ organizationId: org.id });
  const reviewForCancel = await (await api(`/admin/showrooms/${showroomForCancel}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(reviewForCancel.id);
  const cancelRes = await api(`/admin/showrooms/${showroomForCancel}/reviews/${reviewForCancel.id}/cancel`, {
    method: "POST",
    auth: editor,
    body: {},
  });
  assert.equal(cancelRes.status, 200);
  assert.equal((await cancelRes.json()).status, "CANCELED");
});

test("override-publish force-publishes a rejected Showroom review", async () => {
  const org = await makeOrg("showroom-override");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const systemEditor = await makeSystemUser("SYSTEM_EDITOR");

  const showroomId = await makeValidShowroom({ organizationId: org.id });
  const review = await (await api(`/admin/showrooms/${showroomId}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(review.id);
  await api(`/admin/showrooms/${showroomId}/reviews/${review.id}/reject`, { method: "POST", auth: admin, body: {} });

  const overrideRes = await api(`/admin/showrooms/${showroomId}/reviews/${review.id}/override-publish`, {
    method: "POST",
    auth: systemEditor,
    body: {},
  });
  assert.equal(overrideRes.status, 200);
  assert.equal((await overrideRes.json()).status, "PUBLISHED");
});

test("GET /:id/reviews lists Showroom review history; queue endpoint includes Showroom rows", async () => {
  const org = await makeOrg("showroom-list-queue");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const showroomId = await makeValidShowroom({ organizationId: org.id });

  const review = await (await api(`/admin/showrooms/${showroomId}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(review.id);

  const listRes = await api(`/admin/showrooms/${showroomId}/reviews`, { auth: editor });
  assert.equal(listRes.status, 200);
  const history = await listRes.json();
  assert.equal(history.length, 1);
  assert.equal(history[0].id, review.id);

  const queueRes = await api("/admin/publish-reviews?targetType=SHOWROOM", { auth: admin });
  const ids = (await queueRes.json()).items.map((r) => r.id);
  assert.ok(ids.includes(review.id));
});

test("audit: Showroom submit/approve record publish_review actions with targetType Showroom", async () => {
  const org = await makeOrg("showroom-audit");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const admin = await makeOrgUser(org.id, "ORG_ADMIN");
  const showroomId = await makeValidShowroom({ organizationId: org.id });

  const submitRes = await api(`/admin/showrooms/${showroomId}/reviews`, { method: "POST", auth: editor, body: {} });
  const review = await submitRes.json();
  reviewIds.push(review.id);
  const submitEvent = await waitForAudit(submitRes.headers.get("x-request-id"));
  assert.equal(submitEvent.action, "publish_review.submit");
  assert.equal(submitEvent.targetType, "Showroom");
  assert.equal(submitEvent.targetId, showroomId);

  const approveRes = await api(`/admin/showrooms/${showroomId}/reviews/${review.id}/approve`, { method: "POST", auth: admin, body: {} });
  const approveEvent = await waitForAudit(approveRes.headers.get("x-request-id"));
  assert.equal(approveEvent.action, "publish_review.approve");
  assert.equal(approveEvent.targetType, "Showroom");
});

test("SYSTEM_EDITOR can approve a routine on-hash Showroom review (not just override stuck ones)", async () => {
  const org = await makeOrg("showroom-approve-system-editor");
  const editor = await makeOrgUser(org.id, "ORG_EDITOR");
  const systemEditor = await makeSystemUser("SYSTEM_EDITOR");
  const showroomId = await makeValidShowroom({ organizationId: org.id });

  const review = await (await api(`/admin/showrooms/${showroomId}/reviews`, { method: "POST", auth: editor, body: {} })).json();
  reviewIds.push(review.id);

  const approveRes = await api(`/admin/showrooms/${showroomId}/reviews/${review.id}/approve`, {
    method: "POST",
    auth: systemEditor,
    body: {},
  });
  assert.equal(approveRes.status, 200);
  assert.equal((await approveRes.json()).status, "PUBLISHED");
});

async function waitForAudit(requestId) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const event = await prisma.auditEvent.findUnique({ where: { requestId } });
    if (event) return event;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Audit event not found for request ${requestId}`);
}
