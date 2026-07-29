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
const productIds = [];
const assetIds = [];
const environmentIds = [];

async function makeOrg(name) {
  const org = await prisma.organization.create({ data: { name, slug: `${name}-${randomUUID()}` } });
  orgIds.push(org.id);
  return org;
}

async function makeOrgUser(orgId, role = "ORG_ADMIN") {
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
  await prisma.session.create({ data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 3_600_000) } });
  const csrf = "csrf-" + randomUUID();
  return { cookieHeader: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`, csrf };
}

async function makeShowroom({ organizationId = null } = {}) {
  const showroom = await prisma.showroom.create({
    data: { name: `Scoped ${randomUUID()}`, organizationId },
  });
  showroomIds.push(showroom.id);
  return showroom.id;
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
  await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
  await prisma.environment.deleteMany({ where: { id: { in: environmentIds } } });
  // Products reference assets (modelAsset onDelete: Restrict), so delete them first.
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

async function makeAsset({ organizationId = null, kind = "MODEL" } = {}) {
  const asset = await prisma.asset.create({
    data: {
      key: `${kind === "IMAGE" ? "images" : kind === "HDR" ? "environments" : "models"}/scoped-${randomUUID()}.${kind === "IMAGE" ? "png" : kind === "HDR" ? "hdr" : "glb"}`,
      kind,
      status: "READY",
      organizationId,
      visibility: organizationId ? "ORGANIZATION" : "SYSTEM",
    },
  });
  assetIds.push(asset.id);
  return asset;
}

test("org actor lists own-org + shared showrooms only", async () => {
  const orgA = await makeOrg("srA");
  const orgB = await makeOrg("srB");
  const authA = await makeOrgUser(orgA.id);
  const shared = await makeShowroom({ organizationId: null });
  const ownA = await makeShowroom({ organizationId: orgA.id });
  const ownB = await makeShowroom({ organizationId: orgB.id });

  const res = await api("/admin/showrooms?limit=100&offset=0", { auth: authA });
  assert.equal(res.status, 200);
  const ids = (await res.json()).data.map((s) => s.id);
  assert.ok(ids.includes(shared));
  assert.ok(ids.includes(ownA));
  assert.ok(!ids.includes(ownB), "must not see another org's showroom");
});

// Regression: the list `where` used to spread resourceScopeWhere()'s own OR
// (org-scoping) and the q-search OR into the same object literal — the
// later `OR` key silently overwrote the tenant-scoping one, so a searching
// org actor saw every org's matching showrooms, not just its own/shared ones.
test("searching by name never leaks another org's showroom to a searching org actor", async () => {
  const orgA = await makeOrg("srSearchA");
  const orgB = await makeOrg("srSearchB");
  const authA = await makeOrgUser(orgA.id);
  const term = `UniqueTerm${randomUUID().slice(0, 8)}`;
  const showroom = await prisma.showroom.create({
    data: { name: `${term} Org B Showroom`, organizationId: orgB.id },
  });
  showroomIds.push(showroom.id);

  const res = await api(`/admin/showrooms?q=${term}&limit=100&offset=0`, { auth: authA });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data.length, 0, "org A must not see org B's showroom even when it matches the search term");
});

test("cross-org showroom detail is 404 and publish is blocked", async () => {
  const orgA = await makeOrg("srA2");
  const orgB = await makeOrg("srB2");
  const authA = await makeOrgUser(orgA.id);
  const ownB = await makeShowroom({ organizationId: orgB.id });

  assert.equal((await api(`/admin/showrooms/${ownB}`, { auth: authA })).status, 404);
  const published = await api(`/admin/showrooms/${ownB}/publish`, { method: "POST", auth: authA });
  assert.equal(published.status, 403);
});

test("created showroom is owned by the actor's org", async () => {
  const orgA = await makeOrg("srA3");
  const authA = await makeOrgUser(orgA.id);
  const res = await api("/admin/showrooms", { method: "POST", auth: authA, body: { name: `Org A SR ${randomUUID()}` } });
  assert.equal(res.status, 201);
  const created = await res.json();
  showroomIds.push(created.id);
  const row = await prisma.showroom.findUnique({ where: { id: created.id } });
  assert.equal(row.organizationId, orgA.id);
});

test("an ORG_VIEWER cannot create a showroom", async () => {
  const org = await makeOrg("srViewerCreate");
  const viewer = await makeOrgUser(org.id, "ORG_VIEWER");
  const res = await api("/admin/showrooms", { method: "POST", auth: viewer, body: { name: `Viewer SR ${randomUUID()}` } });
  if (res.status === 201) showroomIds.push((await res.json()).id);
  assert.equal(res.status, 403, "a viewer may read but not create showrooms");
});

test("an ORG_VIEWER cannot duplicate a showroom it can read", async () => {
  const org = await makeOrg("srViewerDup");
  const viewer = await makeOrgUser(org.id, "ORG_VIEWER");
  const source = await makeShowroom({ organizationId: org.id });
  const res = await api(`/admin/showrooms/${source}/duplicate`, { method: "POST", auth: viewer, body: { name: "Viewer copy" } });
  if (res.status === 201) showroomIds.push((await res.json()).id);
  assert.equal(res.status, 403, "a viewer may read but not create the duplicate");
});

test("legacy system admin sees all orgs' showrooms", async () => {
  const orgB = await makeOrg("srB4");
  const ownB = await makeShowroom({ organizationId: orgB.id });
  const res = await fetch(`${base}/admin/showrooms?limit=100&offset=0`, {
    headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
  });
  const ids = (await res.json()).data.map((s) => s.id);
  assert.ok(ids.includes(ownB));
});

// --- T1 reproduction (audit P0 "referenced resource by ID" / plan T5) ---
// Org A must not be able to link org B's product into a placement. The
// placement asset itself is a legitimately-usable system asset, so the only
// tenant violation under test is the linked product. Expected RED until T5.

test("REPRO(T5): org A cannot link org B's product into a showroom placement", async () => {
  const orgA = await makeOrg("lnkA");
  const orgB = await makeOrg("lnkB");
  const authA = await makeOrgUser(orgA.id);

  // A system-owned MODEL asset that org A may legitimately place.
  const sharedModel = await prisma.asset.create({
    data: { key: `models/shared-${randomUUID()}.glb`, kind: "MODEL", status: "READY", visibility: "SYSTEM" },
  });
  assetIds.push(sharedModel.id);

  // A product owned only by org B.
  const orgBProductId = `lnk-${randomUUID()}`;
  await prisma.product.create({
    data: {
      id: orgBProductId,
      name: "Org B private product",
      slug: orgBProductId,
      modelUrl: sharedModel.key,
      modelAssetId: sharedModel.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
      organizationId: orgB.id,
    },
  });
  productIds.push(orgBProductId);

  const createdRes = await api("/admin/showrooms", {
    method: "POST",
    auth: authA,
    body: { name: `Cross-tenant link ${randomUUID()}` },
  });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  showroomIds.push(created.id);

  const config = {
    ...created.draft.configSnapshot,
    placements: [
      {
        localId: "x-tenant-1",
        assetId: sharedModel.id,
        linkedProductId: orgBProductId,
        instanceLabel: "Cross-tenant link",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        isInteractive: true,
      },
    ],
  };
  const saved = await api(`/admin/showrooms/${created.id}/draft`, {
    method: "PATCH",
    auth: authA,
    body: { config, version: created.draft.version },
  });
  assert.equal(saved.status, 404, "another org's linked product must be indistinguishable from not-found");
});

test("T5 regression: org A can link a shared product into a placement", async () => {
  const orgA = await makeOrg("lnkSharedA");
  const authA = await makeOrgUser(orgA.id);

  const sharedModel = await prisma.asset.create({
    data: { key: `models/shared-${randomUUID()}.glb`, kind: "MODEL", status: "READY", visibility: "SYSTEM" },
  });
  assetIds.push(sharedModel.id);

  const sharedProductId = `shared-lnk-${randomUUID()}`;
  await prisma.product.create({
    data: {
      id: sharedProductId,
      name: "Shared product",
      slug: sharedProductId,
      modelUrl: sharedModel.key,
      modelAssetId: sharedModel.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
      organizationId: null,
    },
  });
  productIds.push(sharedProductId);

  const createdRes = await api("/admin/showrooms", {
    method: "POST",
    auth: authA,
    body: { name: `Shared link ${randomUUID()}` },
  });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  showroomIds.push(created.id);

  const config = {
    ...created.draft.configSnapshot,
    placements: [
      {
        localId: "shared-1",
        assetId: sharedModel.id,
        linkedProductId: sharedProductId,
        instanceLabel: "Shared link",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        isInteractive: true,
      },
    ],
  };
  const saved = await api(`/admin/showrooms/${created.id}/draft`, {
    method: "PATCH",
    auth: authA,
    body: { config, version: created.draft.version },
  });
  assert.equal(saved.status, 200, "a shared/system product stays linkable across orgs");
});

test("REPRO(T5): Showroom draft cannot reference another org's placement, media, or environment Asset", async () => {
  const orgA = await makeOrg("showroomRefA");
  const orgB = await makeOrg("showroomRefB");
  const authA = await makeOrgUser(orgA.id);
  const otherModel = await makeAsset({ organizationId: orgB.id });
  const otherImage = await makeAsset({ organizationId: orgB.id, kind: "IMAGE" });
  const otherHdr = await makeAsset({ organizationId: orgB.id, kind: "HDR" });
  const environmentId = `org-b-environment-${randomUUID()}`;
  environmentIds.push(environmentId);
  await prisma.environment.create({
    data: { id: environmentId, name: "Org B HDR", hdrUrl: otherHdr.key, hdrAssetId: otherHdr.id, status: "PUBLIC" },
  });

  const createdRes = await api("/admin/showrooms", {
    method: "POST",
    auth: authA,
    body: { name: `Cross-tenant assets ${randomUUID()}` },
  });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  showroomIds.push(created.id);

  const placement = (assetId, isRoomShell = false) => ({
    localId: `placement-${assetId}`,
    assetId,
    linkedProductId: null,
    instanceLabel: "Cross-tenant asset",
    position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    visible: true, isInteractive: false, isRoomShell,
  });
  const rejectedConfigs = [
    { ...created.draft.configSnapshot, placements: [placement(otherModel.id)] },
    { ...created.draft.configSnapshot, spaceType: "BOUNDED_ROOM", placements: [placement(otherModel.id, true)] },
    { ...created.draft.configSnapshot, placements: [placement(otherImage.id)] },
    { ...created.draft.configSnapshot, thumbnailAssetId: otherImage.id },
    { ...created.draft.configSnapshot, gallery: [{ assetId: otherImage.id, altText: "Other org" }] },
    { ...created.draft.configSnapshot, environmentConfig: { id: environmentId } },
  ];
  for (const config of rejectedConfigs) {
    const saved = await api(`/admin/showrooms/${created.id}/draft`, {
      method: "PATCH", auth: authA, body: { config, version: created.draft.version },
    });
    assert.equal(saved.status, 404, "cross-org Showroom references must not disclose existence");
  }
});

test("REPRO(T5): Showroom publish revalidates reference ownership after a draft is saved", async () => {
  const orgA = await makeOrg("showroomPublishA");
  const orgB = await makeOrg("showroomPublishB");
  const authA = await makeOrgUser(orgA.id);
  const model = await makeAsset({ organizationId: orgA.id });
  const createdRes = await api("/admin/showrooms", {
    method: "POST", auth: authA, body: { name: `Publish revalidation ${randomUUID()}` },
  });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  showroomIds.push(created.id);
  const config = {
    ...created.draft.configSnapshot,
    placements: [{
      localId: "owned-placement", assetId: model.id, linkedProductId: null, instanceLabel: "Owned model",
      position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, isInteractive: false,
    }],
  };
  assert.equal((await api(`/admin/showrooms/${created.id}/draft`, {
    method: "PATCH", auth: authA, body: { config, version: created.draft.version },
  })).status, 200);

  await prisma.asset.update({ where: { id: model.id }, data: { organizationId: orgB.id, visibility: "ORGANIZATION" } });
  const published = await api(`/admin/showrooms/${created.id}/publish`, { method: "POST", auth: authA });
  assert.equal(published.status, 404, "a reference that moved out of scope blocks publish");
});

test("T9: showroom preview enforces expiry (404), sets no-referrer, and rotation invalidates the old link", async () => {
  const org = await makeOrg("previewSR");
  const auth = await makeOrgUser(org.id);

  const createdRes = await api("/admin/showrooms", { method: "POST", auth, body: { name: `Preview SR ${randomUUID()}` } });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  showroomIds.push(created.id);

  // T9: the real creation path must set an expiry, not an infinite token.
  const draft = await prisma.showroomDraft.findUnique({ where: { showroomId: created.id } });
  assert.ok(draft.previewTokenExpiresAt, "newly created showroom draft has a preview expiry");
  const token = draft.previewToken;
  const previewUrl = (t) => `${base}/showrooms/${created.id}?preview=${t}`;

  const ok = await fetch(previewUrl(token));
  assert.equal(ok.status, 200, "valid token serves the draft");
  assert.equal(ok.headers.get("referrer-policy"), "no-referrer");

  await prisma.showroomDraft.update({
    where: { showroomId: created.id },
    data: { previewTokenExpiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal((await fetch(previewUrl(token))).status, 404, "expired token → 404 (not 410)");

  await prisma.showroomDraft.update({
    where: { showroomId: created.id },
    data: { previewTokenExpiresAt: new Date(Date.now() + 3_600_000) },
  });
  const rotated = await api(`/admin/showrooms/${created.id}/preview/rotate`, { method: "POST", auth });
  assert.equal(rotated.status, 200);
  const rbody = await rotated.json();
  assert.ok(rbody.previewToken && rbody.previewToken !== token, "rotation returns a fresh token");
  assert.ok(rbody.previewTokenExpiresAt);
  assert.equal((await fetch(previewUrl(token))).status, 404, "old token invalid after rotation");
  assert.equal((await fetch(previewUrl(rbody.previewToken))).status, 200, "new token valid");
});
