import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [
  { default: prisma },
  { recordAuditEvent, sanitizeAuditMetadata },
  { shutdownServer, startServer },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/audit.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
const createdProductIds = [];
const createdAssetIds = [];
const createdShowroomIds = [];
const createdAuditIds = [];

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

test("metadata sanitization and audit storage failure are safe", async () => {
  const sanitized = sanitizeAuditMetadata({
    assetId: "asset-1",
    apiKey: "secret",
    nested: { authorization: "secret", cookie: "session=secret", resultStatus: "READY" },
  });
  assert.equal(sanitized.assetId, "asset-1");
  assert.equal(sanitized.apiKey, "[REDACTED]");
  assert.equal(sanitized.nested.authorization, "[REDACTED]");
  assert.equal(sanitized.nested.cookie, "[REDACTED]");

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
