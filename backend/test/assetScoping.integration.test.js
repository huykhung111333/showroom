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
const assetIds = [];
const productIds = [];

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

async function makeAsset({ organizationId = null } = {}) {
  const asset = await prisma.asset.create({
    data: {
      key: `models/scoped-${randomUUID()}.glb`,
      kind: "MODEL",
      organizationId,
      visibility: organizationId ? "ORGANIZATION" : "SYSTEM",
    },
  });
  assetIds.push(asset.id);
  return asset.id;
}

async function makeReadyAsset({ organizationId = null, etag, sizeBytes = 10, kind = "MODEL" } = {}) {
  const asset = await prisma.asset.create({
    data: {
      key: `${kind === "IMAGE" ? "images" : "models"}/dup-${randomUUID()}.${kind === "IMAGE" ? "png" : "glb"}`,
      kind,
      status: "READY",
      sizeBytes,
      organizationId,
      visibility: organizationId ? "ORGANIZATION" : "SYSTEM",
      ...(etag ? { metadata: { etag } } : {}),
    },
  });
  assetIds.push(asset.id);
  return asset.id;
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

test("org actor can use shared assets but not mutate them", async () => {
  const orgA = await makeOrg("asA");
  const authA = await makeOrgUser(orgA.id);
  const shared = await makeAsset({ organizationId: null });
  const ownA = await makeAsset({ organizationId: orgA.id });

  // Read/use shared: allowed.
  assert.equal((await api(`/admin/assets/${shared}`, { auth: authA })).status, 200);
  // Mutate shared: forbidden.
  const patchShared = await api(`/admin/assets/${shared}`, { method: "PATCH", auth: authA, body: { name: "x" } });
  assert.equal(patchShared.status, 403);
  // Mutate own-org asset: allowed.
  const patchOwn = await api(`/admin/assets/${ownA}`, { method: "PATCH", auth: authA, body: { name: "renamed" } });
  assert.equal(patchOwn.status, 200);
});

test("org actor cannot see or delete another org's asset", async () => {
  const orgA = await makeOrg("asA2");
  const orgB = await makeOrg("asB2");
  const authA = await makeOrgUser(orgA.id);
  const ownB = await makeAsset({ organizationId: orgB.id });

  const list = await api("/admin/assets", { auth: authA });
  const ids = (await list.json()).data.map((a) => a.id);
  assert.ok(!ids.includes(ownB), "must not list another org's asset");
  assert.equal((await api(`/admin/assets/${ownB}`, { auth: authA })).status, 404);
});

test("duplicate scan groups an org actor's own identical assets and never crosses tenants", async () => {
  const orgA = await makeOrg("dupA");
  const orgB = await makeOrg("dupB");
  const authA = await makeOrgUser(orgA.id);
  const etag = `scan-${randomUUID()}`;

  const ownOne = await makeReadyAsset({ organizationId: orgA.id, etag });
  const ownTwo = await makeReadyAsset({ organizationId: orgA.id, etag });
  const otherOrg = await makeReadyAsset({ organizationId: orgB.id, etag }); // same content, different tenant
  const shared = await makeReadyAsset({ organizationId: null, etag }); // system-owned, same content

  const res = await api("/admin/assets/duplicates", { auth: authA });
  assert.equal(res.status, 200);
  const body = await res.json();

  const group = body.groups.find((g) => g.etag === etag);
  assert.ok(group, "the org's two identical assets form a group");
  const memberIds = group.members.map((m) => m.id).sort();
  assert.deepEqual(memberIds, [ownOne, ownTwo].sort(), "only the actor's own org assets are grouped");

  const allMemberIds = body.groups.flatMap((g) => g.members.map((m) => m.id));
  assert.ok(!allMemberIds.includes(otherOrg), "another org's asset must never appear");
  assert.ok(!allMemberIds.includes(shared), "a system-owned asset must not appear for an org actor");
  // Members carry a narrow contract, not raw metadata.
  for (const member of group.members) {
    assert.deepEqual(Object.keys(member).sort(), ["createdAt", "id", "key"]);
  }
});

test("duplicate scan reports truncation and respects a capped limit", async () => {
  const orgA = await makeOrg("dupTrunc");
  const authA = await makeOrgUser(orgA.id);
  const etag = `trunc-${randomUUID()}`;
  await makeReadyAsset({ organizationId: orgA.id, etag });
  await makeReadyAsset({ organizationId: orgA.id, etag });
  await makeReadyAsset({ organizationId: orgA.id, etag });

  const res = await api("/admin/assets/duplicates?limit=2", { auth: authA });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.scannedCount, 2);
  assert.equal(body.truncated, true);
});

// Regression: the list `where` used to spread resourceScopeWhere()'s own OR
// (org-scoping) and the q-search OR into the same object literal — the
// later `OR` key silently overwrote the tenant-scoping one, so a searching
// org actor saw every org's matching assets, not just its own/shared ones.
test("searching by key never leaks another org's asset to a searching org actor", async () => {
  const orgA = await makeOrg("assetSearchA");
  const orgB = await makeOrg("assetSearchB");
  const authA = await makeOrgUser(orgA.id);
  const term = `uniqueterm${randomUUID().slice(0, 8)}`;
  const asset = await prisma.asset.create({
    data: { key: `models/${term}.glb`, kind: "MODEL", organizationId: orgB.id, visibility: "ORGANIZATION" },
  });
  assetIds.push(asset.id);

  const res = await api(`/admin/assets?q=${term}`, { auth: authA });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data.length, 0, "org A must not see org B's asset even when it matches the search term");
});

test("asset status-counts are scoped to the actor's org, not global", async () => {
  const orgA = await makeOrg("assetCountA");
  const orgB = await makeOrg("assetCountB");
  const authA = await makeOrgUser(orgA.id);
  const authB = await makeOrgUser(orgB.id);

  const beforeA = await (await api("/admin/assets/status-counts", { auth: authA })).json();
  await makeAsset({ organizationId: orgB.id });
  const afterA = await (await api("/admin/assets/status-counts", { auth: authA })).json();
  const afterB = await (await api("/admin/assets/status-counts", { auth: authB })).json();

  assert.equal(afterA.total, beforeA.total, "org A's counts must NOT include org B's asset");
  assert.ok(afterB.total >= 1, "org B sees its own asset reflected in its own counts");
});

// Regression: the largeAssets triage bucket spread resourceScopeWhere()'s OR
// alongside its own size-filter OR in the same where object — the same
// key-collision bug as the search leak above, just without needing a query
// param to trigger it (this bucket always runs).
test("asset triage buckets are tenant-scoped", async () => {
  const orgA = await makeOrg("triageA");
  const orgB = await makeOrg("triageB");
  const authA = await makeOrgUser(orgA.id);
  const authB = await makeOrgUser(orgB.id);
  const big = await prisma.asset.create({
    data: {
      key: `models/triage-large-${randomUUID()}.glb`,
      kind: "MODEL",
      status: "READY",
      sizeBytes: 20 * 1024 * 1024,
      organizationId: orgB.id,
      visibility: "ORGANIZATION",
    },
  });
  assetIds.push(big.id);

  const triageA = await (await api("/admin/assets/triage", { auth: authA })).json();
  const triageB = await (await api("/admin/assets/triage", { auth: authB })).json();

  const idsA = triageA.largeAssets.items.map((a) => a.id);
  const idsB = triageB.largeAssets.items.map((a) => a.id);
  assert.ok(!idsA.includes(big.id), "org A must not see org B's oversized asset");
  assert.ok(idsB.includes(big.id), "org B sees its own oversized asset");
});

test("bulk system asset ops require system.shared.manage", async () => {
  const orgA = await makeOrg("asA3");
  const authA = await makeOrgUser(orgA.id);
  assert.equal((await api("/admin/assets/validate-all", { method: "POST", auth: authA })).status, 403);
});

test("an asset created by an org actor is org-owned (ORGANIZATION visibility)", async () => {
  const orgA = await makeOrg("asA4");
  const authA = await makeOrgUser(orgA.id);
  const res = await api("/admin/assets", {
    method: "POST",
    auth: authA,
    body: { key: `images/created-${randomUUID()}.png`, kind: "IMAGE" },
  });
  assert.equal(res.status, 201);
  const created = await res.json();
  assetIds.push(created.id);
  const row = await prisma.asset.findUnique({ where: { id: created.id } });
  assert.equal(row.organizationId, orgA.id);
  assert.equal(row.visibility, "ORGANIZATION");
});

// --- T1 reproduction (audit P0 "referenced resource by ID" / plan T4) ---
// Referencing another org's asset by ID must be rejected, not merely
// kind/status-checked. Expected RED until T3/T4 land.

test("REPRO(T4): org A cannot create a product referencing org B's model asset", async () => {
  const orgA = await makeOrg("refA");
  const orgB = await makeOrg("refB");
  const authA = await makeOrgUser(orgA.id);
  const orgBModel = await makeReadyAsset({ organizationId: orgB.id });

  const res = await api("/admin/products", {
    method: "POST",
    auth: authA,
    body: { name: "References another org's asset", modelAssetId: orgBModel },
  });
  const status = res.status;
  if (status === 201) productIds.push((await res.json()).id);
  assert.equal(status, 404, "another org's asset ID must be indistinguishable from not-found");
});

test("T4 regression: org A can create a product referencing a shared model asset", async () => {
  const orgA = await makeOrg("refShared");
  const authA = await makeOrgUser(orgA.id);
  const sharedModel = await makeReadyAsset({ organizationId: null });

  const res = await api("/admin/products", {
    method: "POST",
    auth: authA,
    body: { name: "References a shared asset", modelAssetId: sharedModel },
  });
  assert.equal(res.status, 201, "a shared/system model asset stays usable across orgs");
  const created = await res.json();
  productIds.push(created.id);
  const row = await prisma.product.findUnique({ where: { id: created.id } });
  assert.equal(row.modelAssetId, sharedModel);
  assert.equal(row.organizationId, orgA.id);
});

test("REPRO(T4): Product model replacement and draft references cannot use another org's assets", async () => {
  const orgA = await makeOrg("productRefA");
  const orgB = await makeOrg("productRefB");
  const authA = await makeOrgUser(orgA.id);
  const ownModel = await makeReadyAsset({ organizationId: orgA.id });
  const otherModel = await makeReadyAsset({ organizationId: orgB.id });
  const otherImage = await makeReadyAsset({ organizationId: orgB.id, kind: "IMAGE" });

  const created = await api("/admin/products", {
    method: "POST",
    auth: authA,
    body: { name: "Scoped Product", modelAssetId: ownModel },
  });
  assert.equal(created.status, 201);
  const { id: productId } = await created.json();
  productIds.push(productId);

  const replace = await api(`/admin/products/${productId}/model-asset`, {
    method: "PATCH",
    auth: authA,
    body: { assetId: otherModel },
  });
  assert.equal(replace.status, 404);
  assert.ok((await replace.json()).requestId, "cross-org errors retain request correlation");

  const rejectedDrafts = [
    { modelAssetId: otherModel },
    { gallery: [{ assetId: otherImage, altText: "Other org" }] },
    { thumbnailAssetId: otherImage },
    { hotspots: [{ action: { media: { assetKey: (await prisma.asset.findUniqueOrThrow({ where: { id: otherImage } })).key } } }] },
  ];
  for (const config of rejectedDrafts) {
    const draft = await api(`/admin/products/${productId}/draft`, {
      method: "PATCH",
      auth: authA,
      body: { config },
    });
    assert.equal(draft.status, 404, "cross-org draft reference must be indistinguishable from not-found");
  }
});

test("REPRO(T4): both Product publish routes revalidate draft asset scope after ownership changes", async () => {
  const orgA = await makeOrg("publishRefA");
  const orgB = await makeOrg("publishRefB");
  const authA = await makeOrgUser(orgA.id);
  const modelId = await makeReadyAsset({ organizationId: orgA.id });

  const created = await api("/admin/products", {
    method: "POST",
    auth: authA,
    body: { name: "Revalidate on publish", modelAssetId: modelId },
  });
  assert.equal(created.status, 201);
  const { id: productId } = await created.json();
  productIds.push(productId);

  await prisma.asset.update({ where: { id: modelId }, data: { organizationId: orgB.id, visibility: "ORGANIZATION" } });
  const publish = await api(`/admin/products/${productId}/publish`, { method: "POST", auth: authA });
  assert.equal(publish.status, 404, "a referenced asset that moved to another org blocks publish");

  const legacyPublish = await api(`/admin/products/${productId}/publish`, { method: "PATCH", auth: authA });
  assert.equal(legacyPublish.status, 404, "the legacy PATCH publish route must enforce the same reference scope");

  await prisma.productPublishedConfig.create({
    data: { id: randomUUID(), productId, configSnapshot: { name: "Old snapshot", modelAssetId: modelId } },
  });
  const revert = await api(`/admin/products/${productId}/revert`, { method: "POST", auth: authA });
  assert.equal(revert.status, 404, "revert cannot restore a snapshot with a now-cross-org reference");
});

test("REPRO(T4): legacy PATCH publish revalidates the relational model when its draft snapshot differs", async () => {
  const orgA = await makeOrg("legacyPublishRelationA");
  const orgB = await makeOrg("legacyPublishRelationB");
  const authA = await makeOrgUser(orgA.id);
  const sharedModel = await makeReadyAsset({ organizationId: null });
  const ownModel = await makeReadyAsset({ organizationId: orgA.id });

  const created = await api("/admin/products", {
    method: "POST",
    auth: authA,
    body: { name: "Legacy publish relation scope", modelAssetId: sharedModel },
  });
  assert.equal(created.status, 201);
  const { id: productId } = await created.json();
  productIds.push(productId);

  const colorId = randomUUID();
  const materialId = randomUUID();
  const hotspotId = randomUUID();
  await prisma.productColor.create({
    data: { id: colorId, productId, label: "Default", value: "#ffffff" },
  });
  await prisma.productMaterial.create({
    data: { id: materialId, productId, label: "Default", roughness: 0.5, metalness: 0 },
  });
  await prisma.hotspot.create({
    data: {
      id: hotspotId,
      productId,
      title: "Hotspot",
      description: "Required by the legacy publish validator",
      markerPosition: [0, 0, 0],
      cameraPosition: [0, 1, 3],
      target: [0, 0, 0],
    },
  });
  await prisma.tourStep.create({
    data: {
      id: randomUUID(),
      productId,
      order: 0,
      hotspotId,
      title: "Step",
      description: "Required by the legacy publish validator",
      cameraPosition: [0, 1, 3],
      target: [0, 0, 0],
      duration: 1000,
    },
  });
  await prisma.product.update({
    where: { id: productId },
    data: { defaultColorId: colorId, defaultMaterialId: materialId },
  });

  const replace = await api(`/admin/products/${productId}/model-asset`, {
    method: "PATCH",
    auth: authA,
    body: { assetId: ownModel },
  });
  assert.equal(replace.status, 200);

  await prisma.asset.update({
    where: { id: ownModel },
    data: { organizationId: orgB.id, visibility: "ORGANIZATION" },
  });

  const publish = await api(`/admin/products/${productId}/publish`, { method: "PATCH", auth: authA });
  assert.equal(publish.status, 404, "the relational model cannot be masked by an accessible draft snapshot");
});

// --- Legacy /api/products/* mutation authorization (Product Editor audit,
// Critical finding: these routes previously ran with no org/permission check
// beyond "any authenticated STAFF session"). ---

test("REPRO: legacy /api/products/:id mutations reject a cross-org actor", async () => {
  const orgA = await makeOrg("legacyMutA");
  const orgB = await makeOrg("legacyMutB");
  const authA = await makeOrgUser(orgA.id);
  const authB = await makeOrgUser(orgB.id);
  const model = await makeReadyAsset({ organizationId: orgA.id });

  const created = await api("/admin/products", {
    method: "POST",
    auth: authA,
    body: { name: "Legacy mutation scope", modelAssetId: model },
  });
  assert.equal(created.status, 201);
  const { id: productId } = await created.json();
  productIds.push(productId);

  const patchConfig = await api(`/products/${productId}/config`, {
    method: "PATCH",
    auth: authB,
    body: { name: "Defaced by org B" },
  });
  assert.equal(patchConfig.status, 403, "cross-org PATCH /:id/config must be rejected");

  const patchProduct = await api(`/products/${productId}`, {
    method: "PATCH",
    auth: authB,
    body: { name: "Defaced by org B" },
  });
  assert.equal(patchProduct.status, 403, "cross-org PATCH /:id must be rejected");

  const createHotspot = await api(`/products/${productId}/hotspots`, {
    method: "POST",
    auth: authB,
    body: {
      title: "Injected",
      description: "Injected by org B",
      markerPosition: [0, 0, 0],
      cameraPosition: [0, 1, 3],
      target: [0, 0, 0],
    },
  });
  assert.equal(createHotspot.status, 403, "cross-org sub-resource create must be rejected");

  const del = await api(`/products/${productId}`, { method: "DELETE", auth: authB });
  assert.equal(del.status, 403, "cross-org DELETE /:id must be rejected");

  const stillThere = await prisma.product.findUnique({ where: { id: productId } });
  assert.ok(stillThere, "product must survive the rejected cross-org delete attempt");
  assert.equal(stillThere.name, "Legacy mutation scope", "product must survive the rejected cross-org edit attempt");
});

test("regression: legacy /api/products/:id mutations still work for the owning org and are audited", async () => {
  const orgA = await makeOrg("legacyMutOwnA");
  const authA = await makeOrgUser(orgA.id);
  const model = await makeReadyAsset({ organizationId: orgA.id });

  const created = await api("/admin/products", {
    method: "POST",
    auth: authA,
    body: { name: "Owner-editable", modelAssetId: model },
  });
  assert.equal(created.status, 201);
  const { id: productId } = await created.json();
  productIds.push(productId);

  const patch = await api(`/products/${productId}`, {
    method: "PATCH",
    auth: authA,
    body: { name: "Owner-editable (renamed)" },
  });
  assert.equal(patch.status, 200, "same-org actor must still be able to use the legacy route");

  const requestId = patch.headers.get("x-request-id");
  let event = null;
  for (let attempt = 0; attempt < 30 && !event; attempt += 1) {
    event = await prisma.auditEvent.findUnique({ where: { requestId } });
    if (!event) await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.ok(event, "the legacy route's mutation must now leave an audit trail");
  assert.equal(event.action, "product.update");
  assert.equal(event.targetId, productId);
});

test("REPRO: an ORG_VIEWER cannot create a product through the legacy route", async () => {
  const orgA = await makeOrg("legacyMutViewer");
  const viewer = await makeOrgUser(orgA.id, "ORG_VIEWER");

  // Permission is checked before body validation, so an intentionally
  // incomplete body still proves the 403 comes from the permission gate.
  const viaLegacy = await api("/products", {
    method: "POST",
    auth: viewer,
    body: { id: randomUUID(), name: "Viewer-created" },
  });
  assert.equal(viaLegacy.status, 403, "ORG_VIEWER must not be able to create products via the legacy route");
});
