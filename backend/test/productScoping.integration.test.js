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

async function makeAsset({ organizationId = null, kind = "MODEL", status = "READY" } = {}) {
  const asset = await prisma.asset.create({
    data: {
      key: `${kind === "IMAGE" ? "images" : "models"}/scoped-${randomUUID()}.${kind === "IMAGE" ? "png" : "glb"}`,
      kind,
      status,
      organizationId,
      visibility: organizationId ? "ORGANIZATION" : "SYSTEM",
    },
  });
  assetIds.push(asset.id);
  return asset;
}

async function waitForAuditEvent(where, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    const event = await prisma.auditEvent.findFirst({ where, orderBy: { createdAt: "desc" } });
    if (event) return event;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return null;
}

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
  await prisma.session.create({
    data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 3_600_000) },
  });
  const csrf = "csrf-" + randomUUID();
  return {
    cookieHeader: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`,
    csrf,
  };
}

async function makeProduct({ organizationId = null, modelAssetId = null, draftConfig = null, name = "Scoped" } = {}) {
  const id = `scoped-${randomUUID()}`;
  await prisma.product.create({
    data: { id, name, modelUrl: "models/product.glb", organizationId, modelAssetId },
  });
  if (draftConfig) {
    await prisma.productDraft.create({
      data: { id: randomUUID(), productId: id, configSnapshot: draftConfig, previewToken: randomUUID() },
    });
  }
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
  // Products reference assets (modelAsset onDelete: Restrict), so delete them first.
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

test("org actor sees own-org + shared products, never another org's", async () => {
  const orgA = await makeOrg("orgA");
  const orgB = await makeOrg("orgB");
  const authA = await makeOrgUser(orgA.id);

  const sharedProduct = await makeProduct({ organizationId: null });
  const orgAProduct = await makeProduct({ organizationId: orgA.id });
  const orgBProduct = await makeProduct({ organizationId: orgB.id });

  const res = await api("/admin/products?limit=100&offset=0", { auth: authA });
  assert.equal(res.status, 200);
  const ids = (await res.json()).data.map((p) => p.id);
  assert.ok(ids.includes(sharedProduct), "sees shared/system products");
  assert.ok(ids.includes(orgAProduct), "sees own org products");
  assert.ok(!ids.includes(orgBProduct), "must NOT see another org's products");
});

test("T11: product status-counts are scoped to the actor's org, not global", async () => {
  const orgA = await makeOrg("countA");
  const orgB = await makeOrg("countB");
  const authA = await makeOrgUser(orgA.id);
  const authB = await makeOrgUser(orgB.id);

  // Differential check (immune to shared products other tests left in the DB):
  // adding a product owned ONLY by org B must not move org A's totals at all.
  const beforeA = await (await api("/admin/products/status-counts", { auth: authA })).json();
  await makeProduct({ organizationId: orgB.id });
  const afterA = await (await api("/admin/products/status-counts", { auth: authA })).json();
  const afterB = await (await api("/admin/products/status-counts", { auth: authB })).json();

  assert.equal(afterA.total, beforeA.total, "org A's counts must NOT include org B's product");
  assert.equal(afterA.draft, beforeA.draft, "org A's per-status counts stay tenant-scoped");
  assert.ok(afterB.total >= 1, "org B sees its own product reflected in its own counts");
});

// Regression: the list `where` used to spread resourceScopeWhere()'s own OR
// (org-scoping) and the q-search OR into the same object literal — the
// later `OR` key silently overwrote the tenant-scoping one, so a searching
// org actor saw every org's matching products, not just its own/shared ones.
test("searching by name never leaks another org's product to a searching org actor", async () => {
  const orgA = await makeOrg("searchA");
  const orgB = await makeOrg("searchB");
  const authA = await makeOrgUser(orgA.id);
  const term = `UniqueTerm${randomUUID().slice(0, 8)}`;
  await makeProduct({ organizationId: orgB.id, name: `${term} Org B Product` });

  const res = await api(`/admin/products?q=${term}&limit=100&offset=0`, { auth: authA });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data.length, 0, "org A must not see org B's product even when it matches the search term");
});

test("cross-org detail is 404 and cross-org mutation is blocked", async () => {
  const orgA = await makeOrg("orgA2");
  const orgB = await makeOrg("orgB2");
  const authA = await makeOrgUser(orgA.id);
  const orgBProduct = await makeProduct({ organizationId: orgB.id });

  assert.equal((await api(`/admin/products/${orgBProduct}/config`, { auth: authA })).status, 404);
  const archived = await api(`/admin/products/${orgBProduct}/archive`, { method: "PATCH", auth: authA });
  assert.equal(archived.status, 403);

  const stillDraft = await prisma.product.findUnique({ where: { id: orgBProduct } });
  assert.notEqual(stillDraft.status, "ARCHIVED");
});

test("a product created by an org actor is owned by that org", async () => {
  const orgA = await makeOrg("orgA3");
  const authA = await makeOrgUser(orgA.id);
  const res = await api("/admin/products", { method: "POST", auth: authA, body: { name: "Org A Product" } });
  assert.equal(res.status, 201);
  const created = await res.json();
  productIds.push(created.id);
  const row = await prisma.product.findUnique({ where: { id: created.id } });
  assert.equal(row.organizationId, orgA.id);
});

test("legacy system admin (api key) still sees every org's products", async () => {
  const orgB = await makeOrg("orgB4");
  const orgBProduct = await makeProduct({ organizationId: orgB.id });
  const res = await fetch(`${base}/admin/products?limit=100&offset=0`, {
    headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
  });
  const ids = (await res.json()).data.map((p) => p.id);
  assert.ok(ids.includes(orgBProduct), "system admin sees all orgs");
});

// --- T1 reproduction (audit P0 "Cross-tenant Product duplicate" / plan T2) ---
// These assert the SECURE behaviour and are expected to be RED until T2 lands.

test("REPRO(T2): org A cannot duplicate org B's product", async () => {
  const orgA = await makeOrg("dupSrcA");
  const orgB = await makeOrg("dupSrcB");
  const authA = await makeOrgUser(orgA.id);
  const orgBProduct = await makeProduct({ organizationId: orgB.id });

  const res = await api(`/admin/products/${orgBProduct}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Cross-tenant copy" },
  });
  const status = res.status;
  // Track any leaked copy for cleanup, then assert the secure expectation.
  if (status === 201) productIds.push((await res.json()).id);
  assert.equal(status, 404, "cross-org source product must be indistinguishable from not-found");
});

test("REPRO(T2): duplicating an own-org product yields an org-owned copy", async () => {
  const orgA = await makeOrg("dupOwnA");
  const authA = await makeOrgUser(orgA.id);
  const source = await makeProduct({ organizationId: orgA.id });

  const res = await api(`/admin/products/${source}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Own copy" },
  });
  assert.equal(res.status, 201);
  const created = await res.json();
  productIds.push(created.id);

  const row = await prisma.product.findUnique({ where: { id: created.id } });
  assert.equal(row.organizationId, orgA.id, "duplicated product must belong to the actor's org");
  assert.notEqual(row.createdByUserId, null, "duplicated product must record its creator");
});

test("T2: an org actor duplicating a shared product gets an own-org copy (not shared)", async () => {
  const orgA = await makeOrg("dupSharedA");
  const authA = await makeOrgUser(orgA.id);
  const shared = await makeProduct({ organizationId: null });

  const res = await api(`/admin/products/${shared}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Copy of shared" },
  });
  assert.equal(res.status, 201);
  const created = await res.json();
  productIds.push(created.id);

  const row = await prisma.product.findUnique({ where: { id: created.id } });
  assert.equal(row.organizationId, orgA.id, "copy of a shared product belongs to the actor's org");
});

test("T2: an ORG_VIEWER cannot duplicate a product it can read", async () => {
  const orgA = await makeOrg("dupViewerA");
  const viewer = await makeOrgUser(orgA.id, "ORG_VIEWER");
  const source = await makeProduct({ organizationId: orgA.id });

  const res = await api(`/admin/products/${source}/duplicate`, {
    method: "POST",
    auth: viewer,
    body: { name: "Viewer copy" },
  });
  const status = res.status;
  if (status === 201) productIds.push((await res.json()).id);
  assert.equal(status, 403, "a viewer may read but not create the duplicate");
});

test("T2: duplicate keeps a usable shared model reference", async () => {
  const orgA = await makeOrg("dupModelA");
  const authA = await makeOrgUser(orgA.id);
  const sharedModel = await makeAsset({ organizationId: null, kind: "MODEL", status: "READY" });
  const source = await makeProduct({
    organizationId: orgA.id,
    modelAssetId: sharedModel.id,
    draftConfig: { name: "Scoped", modelAssetId: sharedModel.id },
  });

  const res = await api(`/admin/products/${source}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Copy with shared model" },
  });
  assert.equal(res.status, 201);
  const created = await res.json();
  productIds.push(created.id);
  const row = await prisma.product.findUnique({ where: { id: created.id } });
  assert.equal(row.modelAssetId, sharedModel.id, "shared model reference survives the copy");
});

test("T2: duplicate keeps a same-tenant model draft that is not READY", async () => {
  const orgA = await makeOrg("dupPendingA");
  const authA = await makeOrgUser(orgA.id);
  const pendingModel = await makeAsset({ organizationId: orgA.id, kind: "MODEL", status: "PENDING" });
  const source = await makeProduct({
    organizationId: orgA.id,
    modelAssetId: pendingModel.id,
    draftConfig: { name: "Scoped", modelAssetId: pendingModel.id },
  });

  const res = await api(`/admin/products/${source}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Copy with pending model" },
  });
  assert.equal(res.status, 201, "duplicate copies a draft; readiness is enforced only at publish");
  productIds.push((await res.json()).id);
});

test("T2: duplicate rejects a copied snapshot reference owned by another org", async () => {
  const orgA = await makeOrg("dupRefA");
  const orgB = await makeOrg("dupRefB");
  const authA = await makeOrgUser(orgA.id);
  const orgBImage = await makeAsset({ organizationId: orgB.id, kind: "IMAGE", status: "READY" });
  // Org A's own draft references org B's image (e.g. planted, or a formerly
  // shared asset that later moved orgs). The duplicate must not carry it over.
  const source = await makeProduct({
    organizationId: orgA.id,
    draftConfig: { name: "Scoped", thumbnailAssetId: orgBImage.id },
  });

  const res = await api(`/admin/products/${source}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Copy leaking a cross-org thumbnail" },
  });
  const status = res.status;
  if (status === 201) productIds.push((await res.json()).id);
  assert.equal(status, 409, "a cross-org snapshot reference must fail the whole duplicate");
});

test("T2: duplicate rejects a cross-org relational model even when the snapshot model is shared", async () => {
  const orgA = await makeOrg("dupRelModelA");
  const orgB = await makeOrg("dupRelModelB");
  const authA = await makeOrgUser(orgA.id);
  const crossOrgModel = await makeAsset({ organizationId: orgB.id, kind: "MODEL" });
  const sharedModel = await makeAsset({ organizationId: null, kind: "MODEL" });
  const source = await makeProduct({
    organizationId: orgA.id,
    modelAssetId: crossOrgModel.id,
    draftConfig: { name: "Scoped", modelAssetId: sharedModel.id },
  });

  const res = await api(`/admin/products/${source}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Copy with hidden cross-org relational model" },
  });
  assert.equal(res.status, 409, "both persisted and snapshot model references must be in scope");
});

test("T2: duplicate keeps hotspot media and gallery keys that have no Asset row", async () => {
  const orgA = await makeOrg("dupKeyOnlyA");
  const authA = await makeOrgUser(orgA.id);
  const source = await makeProduct({
    organizationId: orgA.id,
    draftConfig: {
      name: "Scoped",
      gallery: [{ key: "images/imported-gallery-only.png" }],
      hotspots: [{ action: { media: { assetKey: "images/imported-hotspot-only.png" } } }],
    },
  });

  const res = await api(`/admin/products/${source}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Copy with key-only media" },
  });
  assert.equal(res.status, 201, "key-only media is valid without an Asset row");
  productIds.push((await res.json()).id);
});

test("T2: duplicate rejects gallery assets that are cross-org or not IMAGE", async () => {
  const orgA = await makeOrg("dupGalleryA");
  const orgB = await makeOrg("dupGalleryB");
  const authA = await makeOrgUser(orgA.id);
  const crossOrgImage = await makeAsset({ organizationId: orgB.id, kind: "IMAGE" });
  const sameOrgModel = await makeAsset({ organizationId: orgA.id, kind: "MODEL" });

  for (const [assetId, name] of [[crossOrgImage.id, "cross-org gallery"], [sameOrgModel.id, "wrong-kind gallery"]]) {
    const source = await makeProduct({
      organizationId: orgA.id,
      draftConfig: { name: "Scoped", gallery: [{ assetId }] },
    });
    const res = await api(`/admin/products/${source}/duplicate`, {
      method: "POST",
      auth: authA,
      body: { name },
    });
    assert.equal(res.status, 409, `${name} must not be copied`);
  }
});

test("T2: duplicate keeps a pending IMAGE gallery and tenant-owned thumbnail of any kind", async () => {
  const orgA = await makeOrg("dupDraftMediaA");
  const authA = await makeOrgUser(orgA.id);
  const pendingImage = await makeAsset({ organizationId: orgA.id, kind: "IMAGE", status: "PENDING" });
  const nonImageThumbnail = await makeAsset({ organizationId: orgA.id, kind: "MODEL" });
  const source = await makeProduct({
    organizationId: orgA.id,
    draftConfig: {
      name: "Scoped",
      thumbnailAssetId: nonImageThumbnail.id,
      gallery: [{ assetId: pendingImage.id }],
    },
  });

  const res = await api(`/admin/products/${source}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Copy draft media" },
  });
  assert.equal(res.status, 201, "duplicate must not apply publish readiness or thumbnail-kind rules");
  productIds.push((await res.json()).id);
});

test("T2: duplicate is audited with the destination organization", async () => {
  const orgA = await makeOrg("dupAuditA");
  const authA = await makeOrgUser(orgA.id);
  const source = await makeProduct({ organizationId: orgA.id });

  const res = await api(`/admin/products/${source}/duplicate`, {
    method: "POST",
    auth: authA,
    body: { name: "Audited copy" },
  });
  assert.equal(res.status, 201);
  const created = await res.json();
  productIds.push(created.id);

  const event = await waitForAuditEvent({ action: "product.duplicate", targetId: created.id });
  assert.ok(event, "a product.duplicate audit event is recorded");
  assert.equal(event.metadata?.sourceProductId, source, "audit records the source product");
  assert.equal(
    event.metadata?.destinationOrganizationId,
    orgA.id,
    "audit records the destination organization even when the actor scope would not",
  );
});
