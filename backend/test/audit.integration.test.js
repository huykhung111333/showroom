import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.NODE_ENV = "test";
process.env.STORAGE_PROVIDER = "local";
process.env.ACCOUNT_PROFILE_ENABLED = "true";
process.env.PROFILE_AVATAR_ENABLED = "true";

const [
  { default: prisma },
  { recordAuditEvent, sanitizeAuditMetadata },
  { SESSION_COOKIE_NAME },
  { CSRF_COOKIE_NAME },
  { generateSessionToken },
  { shutdownServer, startServer },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/audit.js"),
  import("../src/lib/sessionService.js"),
  import("../src/lib/csrf.js"),
  import("../src/lib/sessionToken.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
const createdProductIds = [];
const createdAssetIds = [];
const createdShowroomIds = [];
const createdAuditIds = [];
const createdOrganizationIds = [];
const createdUserIds = [];

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.showroom.deleteMany({ where: { id: { in: createdShowroomIds } } });
  await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
  await prisma.auditEvent.deleteMany({ where: { id: { in: createdAuditIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.organizationMembership.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.systemRoleAssignment.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: createdOrganizationIds } } });
  await shutdownServer(server);
});

test("audit API requires auth, validates filters, paginates, and returns safe records", async () => {
  const marker = randomUUID();
  for (const [index, success] of [true, false, true].entries()) {
    const event = await recordAuditEvent({
      action: "asset.replace",
      targetType: "Product",
      targetId: marker,
      success,
      requestId: `audit-page-${marker}-${index}`,
      metadata: {
        assetId: `asset-${index}`,
        authorization: "Bearer secret",
        presignedUrl: "https://secret.invalid",
      },
    });
    createdAuditIds.push(event.id);
  }

  assert.equal((await request("/admin/audit-events")).response.status, 401);
  assert.equal(
    (await request("/admin/audit-events?success=maybe", { headers: adminHeaders() })).response.status,
    400,
  );
  assert.equal(
    (await request("/admin/audit-events?limit=0", { headers: adminHeaders() })).response.status,
    400,
  );

  const first = await request(
    `/admin/audit-events?action=asset.replace&targetType=Product&targetId=${marker}&limit=2`,
    { headers: adminHeaders() },
  );
  assert.equal(first.response.status, 200);
  assert.equal(first.body.items.length, 2);
  assert.equal(first.body.pagination.total, 3);
  assert.ok(first.body.pagination.nextOffset);
  assert.equal(first.body.items[0].actor, "admin-api-key");
  assert.equal(first.body.items[0].metadata.authorization, "[REDACTED]");
  assert.equal(first.body.items[0].metadata.presignedUrl, "[REDACTED]");
  assert.equal("adminApiKey" in first.body.items[0], false);

  const failed = await request(
    `/admin/audit-events?targetId=${marker}&success=false`,
    { headers: adminHeaders() },
  );
  assert.equal(failed.body.items.length, 1);
  assert.equal(failed.body.items[0].success, false);

  // T12: an unknown action is rejected, but a real emitter action that used to
  // be missing from the registry (publish_review.*) is now accepted end-to-end.
  assert.equal(
    (await request("/admin/audit-events?action=not-a-real-action", { headers: adminHeaders() })).response.status,
    400,
  );
  assert.equal(
    (await request("/admin/audit-events?action=publish_review.approve", { headers: adminHeaders() })).response.status,
    200,
  );
});

test("audit events store actor attribution fields and support org/user filters", async () => {
  const org = await createOrganization("audit-filter");
  const user = await createUser({ organizationId: org.id, role: "ORG_ADMIN" });
  const event = await recordAuditEvent({
    action: "auth.login",
    targetType: "User",
    targetId: user.id,
    actor: {
      userId: user.id,
      email: user.email,
      systemRoles: [],
      organizationId: org.id,
      organizationRole: "ORG_ADMIN",
    },
    ipAddress: "203.0.113.10",
    userAgent: "audit-test-agent",
    success: true,
    requestId: `audit-attribution-${randomUUID()}`,
    metadata: { cookie: "secret", resultStatus: "OK" },
  });
  createdAuditIds.push(event.id);

  assert.equal(event.actor, user.email);
  assert.equal(event.actorUserId, user.id);
  assert.equal(event.actorEmail, user.email);
  assert.equal(event.organizationId, org.id);
  assert.deepEqual(event.actorSystemRoles, []);
  assert.equal(event.actorOrganizationRole, "ORG_ADMIN");
  assert.equal(event.ipAddress, "203.0.113.10");

  const byOrg = await request(`/admin/audit-events?action=auth.login&targetType=User&organizationId=${org.id}`, {
    headers: adminHeaders(),
  });
  assert.equal(byOrg.response.status, 200);
  assert.ok(byOrg.body.items.some((item) => item.id === event.id));
  const serialized = byOrg.body.items.find((item) => item.id === event.id);
  assert.equal(serialized.actorUserId, user.id);
  assert.equal(serialized.actorEmail, user.email);
  assert.equal(serialized.organizationId, org.id);
  assert.equal(serialized.metadata.cookie, "[REDACTED]");

  const byUser = await request(`/admin/audit-events?actorUserId=${user.id}`, { headers: adminHeaders() });
  assert.equal(byUser.response.status, 200);
  assert.ok(byUser.body.items.some((item) => item.id === event.id));
});

test("org audit readers only see their organization's audit events", async () => {
  const orgA = await createOrganization("audit-org-a");
  const orgB = await createOrganization("audit-org-b");
  const orgAdmin = await createUser({ organizationId: orgA.id, role: "ORG_ADMIN" });
  const auth = await createSessionAuth(orgAdmin.id);
  const eventA = await recordAuditEvent({
    action: "asset.replace",
    targetType: "Product",
    targetId: `audit-a-${randomUUID()}`,
    actor: { userId: orgAdmin.id, email: orgAdmin.email, systemRoles: [], organizationId: orgA.id, organizationRole: "ORG_ADMIN" },
    success: true,
    requestId: `audit-org-a-${randomUUID()}`,
  });
  const eventB = await recordAuditEvent({
    action: "asset.replace",
    targetType: "Product",
    targetId: `audit-b-${randomUUID()}`,
    actor: { userId: null, email: "other@example.com", systemRoles: [], organizationId: orgB.id, organizationRole: "ORG_ADMIN" },
    success: true,
    requestId: `audit-org-b-${randomUUID()}`,
  });
  createdAuditIds.push(eventA.id, eventB.id);

  const list = await request("/admin/audit-events?action=asset.replace", { headers: sessionHeaders(auth) });
  assert.equal(list.response.status, 200);
  const ids = list.body.items.map((item) => item.id);
  assert.ok(ids.includes(eventA.id));
  assert.ok(!ids.includes(eventB.id));

  const crossOrg = await request(`/admin/audit-events?organizationId=${orgB.id}`, { headers: sessionHeaders(auth) });
  assert.equal(crossOrg.response.status, 403);
});

test("session-authenticated mutations record the real actor and request metadata", async () => {
  const org = await createOrganization("audit-mutation");
  const user = await createUser({ organizationId: org.id, role: "ORG_ADMIN" });
  const auth = await createSessionAuth(user.id);
  const productId = `audit-session-${randomUUID()}`;
  createdProductIds.push(productId);
  await prisma.product.create({
    data: {
      id: productId,
      name: "Session Audit Product",
      modelUrl: "models/product.glb",
      organizationId: org.id,
      createdByUserId: user.id,
    },
  });

  const archived = await request(`/admin/products/${productId}/archive`, {
    method: "PATCH",
    headers: { ...sessionHeaders(auth), "User-Agent": "session-audit-test" },
  });
  assert.equal(archived.response.status, 200);
  const event = await waitForAudit(archived.response.headers.get("x-request-id"));
  assert.equal(event.action, "product.archive");
  assert.equal(event.actor, user.email);
  assert.equal(event.actorUserId, user.id);
  assert.equal(event.actorEmail, user.email);
  assert.equal(event.organizationId, org.id);
  assert.equal(event.actorOrganizationRole, "ORG_ADMIN");
  assert.equal(event.userAgent, "session-audit-test");
});

test("self-service security mutations emit attributed, bounded, non-enumerating audit events", async () => {
  // /api/profile/* is CUSTOMER-only (requireCustomer) — see server.js and
  // the profileCustomerOnly.integration.test.js regression this uncovered.
  const user = await createUser({ accountType: "CUSTOMER" });
  const auth = await createSessionAuth(user.id);
  const headers = {
    ...sessionHeaders(auth),
    "User-Agent": "profile-audit-test",
  };

  const updated = await request("/profile", {
    method: "PATCH",
    headers,
    body: JSON.stringify({ displayName: "Audited Profile" }),
  });
  assert.equal(updated.response.status, 200);
  const updateEvent = await waitForAudit(updated.response.headers.get("x-request-id"));
  assert.equal(updateEvent.action, "profile.update");
  assert.equal(updateEvent.targetType, "User");
  assert.equal(updateEvent.targetId, user.id);
  assert.equal(updateEvent.actorUserId, user.id);
  assert.equal(updateEvent.actorEmail, user.email);
  assert.ok(updateEvent.ipAddress);
  assert.equal(updateEvent.userAgent, "profile-audit-test");
  assert.deepEqual(updateEvent.metadata, { statusCode: 200 });

  const historyDisabled = await request("/profile", {
    method: "PATCH",
    headers,
    body: JSON.stringify({ isHistoryEnabled: false }),
  });
  assert.equal(historyDisabled.response.status, 200);
  assert.equal(
    (await waitForAudit(historyDisabled.response.headers.get("x-request-id"))).action,
    "profile.history.disable",
  );

  const revokedOthers = await request("/profile/sessions/others", { method: "DELETE", headers });
  assert.equal(revokedOthers.response.status, 204);
  assert.equal(
    (await waitForAudit(revokedOthers.response.headers.get("x-request-id"))).action,
    "profile.session.revoke_others",
  );

  const failedRevoke = await request(`/profile/sessions/${randomUUID()}`, {
    method: "DELETE",
    headers,
  });
  assert.equal(failedRevoke.response.status, 404);
  const failedRevokeEvent = await waitForAudit(failedRevoke.response.headers.get("x-request-id"));
  assert.equal(failedRevokeEvent.action, "profile.session.revoke");
  assert.equal(failedRevokeEvent.targetId, user.id);
  assert.equal(failedRevokeEvent.success, false);
  assert.deepEqual(failedRevokeEvent.metadata, { statusCode: 404 });

  const missingUploadId = randomUUID();
  const avatarReplaceFailed = await request(
    `/profile/avatar-uploads/${missingUploadId}/complete`,
    { method: "POST", headers },
  );
  assert.equal(avatarReplaceFailed.response.status, 404);
  const avatarReplaceEvent = await waitForAudit(
    avatarReplaceFailed.response.headers.get("x-request-id"),
  );
  assert.equal(avatarReplaceEvent.action, "profile.avatar.replace");
  assert.equal(avatarReplaceEvent.targetId, user.id);
  assert.equal(avatarReplaceEvent.success, false);
  assert.doesNotMatch(JSON.stringify(avatarReplaceEvent), new RegExp(missingUploadId));

  const avatarDeleted = await request("/profile/avatar", { method: "DELETE", headers });
  assert.equal(avatarDeleted.response.status, 204);
  assert.equal(
    (await waitForAudit(avatarDeleted.response.headers.get("x-request-id"))).action,
    "profile.avatar.delete",
  );

  const passwordFailure = await request("/profile/password", {
    method: "PATCH",
    headers,
    body: JSON.stringify({
      currentPassword: "must-not-appear",
      newPassword: "must-not-appear",
      tokenHash: "must-not-appear",
      avatarKey: "user-content/avatars/private.webp",
      signedUrl: "https://private.example/signed",
      bytes: "must-not-appear",
    }),
  });
  assert.equal(passwordFailure.response.status, 400);
  const passwordEvent = await waitForAudit(passwordFailure.response.headers.get("x-request-id"));
  assert.equal(passwordEvent.action, "auth.change_password");
  assert.equal(passwordEvent.success, false);
  assert.deepEqual(passwordEvent.metadata, { statusCode: 400 });
  assert.doesNotMatch(JSON.stringify(passwordEvent), /must-not-appear|private\.webp|private\.example/);
});

test("important product mutations record success and failure with request IDs", async () => {
  const productId = `audit-${randomUUID()}`;
  createdProductIds.push(productId);
  await prisma.product.create({
    data: { id: productId, name: "Audit Product", modelUrl: "models/product.glb" },
  });

  const failed = await request(`/admin/products/${productId}/publish`, {
    method: "PATCH",
    headers: adminHeaders(),
  });
  assert.equal(failed.response.status, 400);
  const failedEvent = await waitForAudit(failed.response.headers.get("x-request-id"));
  assert.equal(failedEvent.action, "product.publish");
  assert.equal(failedEvent.targetId, productId);
  assert.equal(failedEvent.success, false);

  const archived = await request(`/admin/products/${productId}/archive`, {
    method: "PATCH",
    headers: adminHeaders(),
  });
  assert.equal(archived.response.status, 200);
  const successEvent = await waitForAudit(archived.response.headers.get("x-request-id"));
  assert.equal(successEvent.action, "product.archive");
  assert.equal(successEvent.success, true);
  assert.equal(successEvent.actor, "admin-api-key");
  assert.notEqual(successEvent.actor, process.env.ADMIN_API_KEY);
});

test("visual editor product publish records an audit event", async () => {
  const productId = `audit-editor-publish-${randomUUID()}`;
  const asset = await prisma.asset.create({
    data: { key: `audit/${productId}/model.glb`, kind: "MODEL", status: "READY" },
  });
  createdAssetIds.push(asset.id);
  createdProductIds.push(productId);
  await prisma.product.create({
    data: {
      id: productId,
      name: "Editor Publish Audit Product",
      modelUrl: asset.key,
      modelAssetId: asset.id,
      draft: {
        create: {
          id: randomUUID(),
          previewToken: randomUUID(),
          configSnapshot: {
            name: "Editor Publish Audit Product",
            slug: `editor-publish-audit-${randomUUID()}`,
            modelAssetId: asset.id,
            introConfig: { enabled: true, autoPlay: true },
            colors: [{ id: "original", label: "Original", preserveOriginal: true }],
            materials: [],
            hotspots: [],
            tour: { steps: [] },
          },
        },
      },
    },
  });

  const published = await request(`/admin/products/${productId}/publish`, {
    method: "POST",
    headers: adminHeaders(),
  });
  assert.equal(published.response.status, 200);
  const event = await waitForAudit(published.response.headers.get("x-request-id"));
  assert.equal(event.action, "product.publish");
  assert.equal(event.targetType, "Product");
  assert.equal(event.targetId, productId);
  assert.equal(event.success, true);
});

test("product create, revert, and preset-apply record audit events", async () => {
  const created = await request("/admin/products", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ name: "Audit Create Product" }),
  });
  assert.equal(created.response.status, 201);
  const productId = created.body.id;
  createdProductIds.push(productId);
  const createEvent = await waitForAudit(created.response.headers.get("x-request-id"));
  assert.equal(createEvent.action, "product.create");
  assert.equal(createEvent.targetType, "Product");
  assert.equal(createEvent.targetId, productId);
  assert.equal(createEvent.success, true);

  // revert needs a published snapshot to revert back to.
  await prisma.productPublishedConfig.create({
    data: { id: randomUUID(), productId, configSnapshot: { name: "Audit Create Product" } },
  });
  const reverted = await request(`/admin/products/${productId}/revert`, {
    method: "POST",
    headers: adminHeaders(),
  });
  assert.equal(reverted.response.status, 200);
  const revertEvent = await waitForAudit(reverted.response.headers.get("x-request-id"));
  assert.equal(revertEvent.action, "product.revert");
  assert.equal(revertEvent.targetType, "Product");
  assert.equal(revertEvent.targetId, productId);
  assert.equal(revertEvent.success, true);

  const preset = await prisma.productPreset.create({
    data: {
      id: randomUUID(),
      name: `Audit preset ${randomUUID()}`,
      category: "lighting",
      config: { intensity: 1 },
    },
  });
  try {
    const applied = await request(`/admin/products/${productId}/preset`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ presetId: preset.id, mergeMode: "replace" }),
    });
    assert.equal(applied.response.status, 200);
    const presetEvent = await waitForAudit(applied.response.headers.get("x-request-id"));
    assert.equal(presetEvent.action, "product.preset-apply");
    assert.equal(presetEvent.targetType, "Product");
    assert.equal(presetEvent.targetId, productId);
    assert.equal(presetEvent.success, true);
    assert.equal(presetEvent.metadata.presetId, preset.id);
  } finally {
    await prisma.productPreset.delete({ where: { id: preset.id } });
  }
});

test("asset replacement and environment default changes are audited", async () => {
  const productId = `audit-replace-${randomUUID()}`;
  const firstAsset = await prisma.asset.create({
    data: { key: `audit/${productId}/model-v1.glb`, kind: "MODEL", status: "READY" },
  });
  const secondAsset = await prisma.asset.create({
    data: { key: `audit/${productId}/model-v2.glb`, kind: "MODEL", status: "READY" },
  });
  createdAssetIds.push(firstAsset.id, secondAsset.id);
  createdProductIds.push(productId);
  await prisma.product.create({
    data: {
      id: productId,
      name: "Audit replacement product",
      modelUrl: firstAsset.key,
      modelAssetId: firstAsset.id,
    },
  });

  const replaced = await request(`/admin/products/${productId}/model-asset`, {
    method: "PATCH",
    headers: adminHeaders(),
    body: JSON.stringify({ assetId: secondAsset.id }),
  });
  assert.equal(replaced.response.status, 200);
  const replaceEvent = await waitForAudit(replaced.response.headers.get("x-request-id"));
  assert.equal(replaceEvent.action, "asset.replace");
  assert.equal(replaceEvent.targetType, "Product");

  const missingEnvironmentId = `audit-default-${randomUUID()}`;
  const defaultChanged = await request(`/admin/environments/${missingEnvironmentId}`, {
    method: "PATCH",
    headers: adminHeaders(),
    body: JSON.stringify({ isDefault: true }),
  });
  assert.equal(defaultChanged.response.status, 404);
  const defaultEvent = await waitForAudit(defaultChanged.response.headers.get("x-request-id"));
  assert.equal(defaultEvent.action, "environment.default-change");
  assert.equal(defaultEvent.targetId, missingEnvironmentId);
  assert.equal(defaultEvent.success, false);
});

test("showroom working-copy lifecycle records success and failure", async () => {
  const created = await request("/admin/showrooms", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ name: `Audit Showroom ${randomUUID()}` }),
  });
  assert.equal(created.response.status, 201);
  const showroomId = created.body.id;
  createdShowroomIds.push(showroomId);

  const published = await request(`/admin/showrooms/${showroomId}/publish`, {
    method: "PATCH",
    headers: adminHeaders(),
  });
  assert.equal((await waitForAudit(published.response.headers.get("x-request-id"))).action, "showroom.publish");

  const workingCopy = await request(`/admin/showrooms/${showroomId}/draft`, {
    method: "POST",
    headers: adminHeaders(),
  });
  assert.equal((await waitForAudit(workingCopy.response.headers.get("x-request-id"))).action, "showroom.working-copy.create");

  const saved = await request(`/admin/showrooms/${showroomId}/snapshot`, {
    method: "PUT",
    headers: adminHeaders(),
    body: JSON.stringify({ ...workingCopy.body.snapshot, name: "Audited working copy" }),
  });
  assert.equal((await waitForAudit(saved.response.headers.get("x-request-id"))).action, "showroom.save");

  const publishChanges = await request(`/admin/showrooms/${showroomId}/draft/publish`, {
    method: "POST",
    headers: adminHeaders(),
  });
  assert.equal((await waitForAudit(publishChanges.response.headers.get("x-request-id"))).action, "showroom.publish-changes");

  await request(`/admin/showrooms/${showroomId}/draft`, { method: "POST", headers: adminHeaders() });
  const discarded = await request(`/admin/showrooms/${showroomId}/draft`, {
    method: "DELETE",
    headers: adminHeaders(),
  });
  assert.equal((await waitForAudit(discarded.response.headers.get("x-request-id"))).action, "showroom.working-copy.discard");

  const failedPublish = await request(`/admin/showrooms/${showroomId}/publish`, {
    method: "PATCH",
    headers: adminHeaders(),
  });
  const failedEvent = await waitForAudit(failedPublish.response.headers.get("x-request-id"));
  assert.equal(failedEvent.action, "showroom.publish");
  assert.equal(failedEvent.success, false);
});

test("user and organization management mutations are audited", async () => {
  const orgCreated = await request("/admin/organizations", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ name: `Audit Org ${randomUUID()}` }),
  });
  assert.equal(orgCreated.response.status, 201);
  const orgId = orgCreated.body.id;
  createdOrganizationIds.push(orgId);
  const orgCreateEvent = await waitForAudit(orgCreated.response.headers.get("x-request-id"));
  assert.equal(orgCreateEvent.action, "organization.create");
  assert.equal(orgCreateEvent.targetType, "Organization");
  assert.equal(orgCreateEvent.targetId, orgId);

  const orgDisabled = await request(`/admin/organizations/${orgId}/disable`, {
    method: "POST",
    headers: adminHeaders(),
  });
  assert.equal(orgDisabled.response.status, 200);
  const orgDisableEvent = await waitForAudit(orgDisabled.response.headers.get("x-request-id"));
  assert.equal(orgDisableEvent.action, "organization.disable");
  assert.equal(orgDisableEvent.targetId, orgId);

  const email = `audit-user-${randomUUID()}@example.com`;
  const userCreated = await request("/admin/users", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      email,
      displayName: "Audit Target User",
      temporaryPassword: "correct-horse-battery",
      systemRoles: ["SYSTEM_EDITOR"],
    }),
  });
  assert.equal(userCreated.response.status, 201);
  const userId = userCreated.body.id;
  createdUserIds.push(userId);
  const userCreateEvent = await waitForAudit(userCreated.response.headers.get("x-request-id"));
  assert.equal(userCreateEvent.action, "user.create");
  assert.equal(userCreateEvent.targetType, "User");
  assert.equal(userCreateEvent.targetId, userId);
  assert.equal(userCreateEvent.metadata.email, email);
  assert.equal("temporaryPassword" in userCreateEvent.metadata, false);

  const userDisabled = await request(`/admin/users/${userId}/disable`, {
    method: "POST",
    headers: adminHeaders(),
  });
  assert.equal(userDisabled.response.status, 200);
  const userDisableEvent = await waitForAudit(userDisabled.response.headers.get("x-request-id"));
  assert.equal(userDisableEvent.action, "user.disable");
  assert.equal(userDisableEvent.targetId, userId);

  const userUpdated = await request(`/admin/users/${userId}`, {
    method: "PATCH",
    headers: adminHeaders(),
    body: JSON.stringify({ displayName: "Renamed Audit User" }),
  });
  assert.equal(userUpdated.response.status, 200);
  const userUpdateEvent = await waitForAudit(userUpdated.response.headers.get("x-request-id"));
  assert.equal(userUpdateEvent.action, "user.update");
  assert.equal(userUpdateEvent.metadata.displayName, "Renamed Audit User");
});

test("metadata sanitization and audit storage failure are safe", async () => {
  const sanitized = sanitizeAuditMetadata({
    assetId: "asset-1",
    apiKey: "secret",
    nested: {
      authorization: "secret",
      avatarKey: "user-content/avatars/private.webp",
      bytes: "raw-private-bytes",
      cookie: "session=secret",
      hash: "raw-private-hash",
      resultStatus: "READY",
      signedUrl: "https://private.example/signed",
    },
  });
  assert.equal(sanitized.assetId, "asset-1");
  assert.equal(sanitized.apiKey, "[REDACTED]");
  assert.equal(sanitized.nested.authorization, "[REDACTED]");
  assert.equal(sanitized.nested.avatarKey, "[REDACTED]");
  assert.equal(sanitized.nested.bytes, "[REDACTED]");
  assert.equal(sanitized.nested.cookie, "[REDACTED]");
  assert.equal(sanitized.nested.hash, "[REDACTED]");
  assert.equal(sanitized.nested.signedUrl, "[REDACTED]");

  const result = await recordAuditEvent(
    {
      action: "asset.delete",
      targetType: "Asset",
      targetId: "asset-1",
      success: true,
      requestId: "audit-storage-failure",
    },
    { auditEvent: { create: async () => { throw new Error("contains secret-value"); } } },
  );
  assert.equal(result, null);
});

async function waitForAudit(requestId) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const event = await prisma.auditEvent.findUnique({ where: { requestId } });
    if (event) {
      createdAuditIds.push(event.id);
      return event;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Audit event not found for request ${requestId}`);
}

function adminHeaders() {
  return { "x-admin-api-key": process.env.ADMIN_API_KEY };
}

async function createOrganization(prefix) {
  const org = await prisma.organization.create({
    data: { name: `${prefix}-${randomUUID()}`, slug: `${prefix}-${randomUUID()}` },
  });
  createdOrganizationIds.push(org.id);
  return org;
}

async function createUser({ organizationId, role, accountType }) {
  const user = await prisma.user.create({
    data: {
      email: `audit-${randomUUID()}@example.com`,
      displayName: "Audit User",
      passwordHash: "hash",
      accountType,
      memberships: organizationId ? { create: { organizationId, role } } : undefined,
    },
  });
  createdUserIds.push(user.id);
  return user;
}

async function createSessionAuth(userId) {
  const { token, tokenHash } = generateSessionToken();
  await prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt: new Date(Date.now() + 3_600_000),
    },
  });
  return { token, csrfToken: `csrf-${randomUUID()}` };
}

function sessionHeaders(auth) {
  return {
    Cookie: `${SESSION_COOKIE_NAME}=${auth.token}; ${CSRF_COOKIE_NAME}=${auth.csrfToken}`,
    "X-CSRF-Token": auth.csrfToken,
  };
}

async function request(pathname, options = {}) {
  const response = await fetch(`${apiBaseUrl}${pathname}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
}
