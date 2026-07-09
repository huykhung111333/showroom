import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const { default: prisma } = await import("../src/lib/prisma.js");

const createdUserIds = [];
const createdOrgIds = [];
const createdAssetIds = [];
const createdProductIds = [];
const createdShowroomIds = [];
const createdAuditIds = [];

after(async () => {
  // Children first (memberships/sessions cascade off users/orgs, but be explicit).
  await prisma.loginAttempt.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.showroom.deleteMany({ where: { id: { in: createdShowroomIds } } });
  await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
  await prisma.auditEvent.deleteMany({ where: { id: { in: createdAuditIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
  await prisma.$disconnect();
});

test("account graph models persist with their constraints", async () => {
  const org = await prisma.organization.create({
    data: { name: "Acme", slug: `acme-${randomUUID()}` },
  });
  createdOrgIds.push(org.id);
  assert.equal(org.status, "ACTIVE");
  assert.equal(org.publishPolicy, "DIRECT");

  const user = await prisma.user.create({
    data: {
      email: `user-${randomUUID()}@example.com`,
      displayName: "Client Editor",
      passwordHash: "hash",
    },
  });
  createdUserIds.push(user.id);
  assert.equal(user.status, "ACTIVE");
  assert.equal(user.failedLoginCount, 0);

  const membership = await prisma.organizationMembership.create({
    data: { userId: user.id, organizationId: org.id, role: "ORG_EDITOR" },
  });
  assert.equal(membership.status, "ACTIVE");

  // Composite unique [userId, organizationId] blocks a duplicate membership.
  await assert.rejects(
    prisma.organizationMembership.create({
      data: { userId: user.id, organizationId: org.id, role: "ORG_ADMIN" },
    }),
  );

  const roleAssignment = await prisma.systemRoleAssignment.create({
    data: { userId: user.id, role: "SYSTEM_ADMIN" },
  });
  assert.equal(roleAssignment.role, "SYSTEM_ADMIN");

  const session = await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash: `hash-${randomUUID()}`,
      expiresAt: new Date(Date.now() + 86_400_000),
      ipAddress: "127.0.0.1",
      userAgent: "test-agent",
    },
  });
  assert.equal(session.revokedAt, null);

  const attempt = await prisma.loginAttempt.create({
    data: {
      userId: user.id,
      emailOrUsername: user.email,
      organizationId: org.id,
      ipAddress: "127.0.0.1",
      success: false,
      failureReason: "bad-password",
    },
  });
  assert.equal(attempt.success, false);
});

test("Product/Showroom/Asset carry ownership + soft-delete fields", async () => {
  const org = await prisma.organization.create({
    data: { name: "Owner Org", slug: `owner-${randomUUID()}` },
  });
  createdOrgIds.push(org.id);
  const user = await prisma.user.create({
    data: {
      email: `owner-${randomUUID()}@example.com`,
      displayName: "Owner",
      passwordHash: "hash",
    },
  });
  createdUserIds.push(user.id);

  const asset = await prisma.asset.create({
    data: {
      key: `owned/${randomUUID()}.glb`,
      kind: "MODEL",
      organizationId: org.id,
      createdByUserId: user.id,
      visibility: "ORGANIZATION",
    },
  });
  createdAssetIds.push(asset.id);
  assert.equal(asset.visibility, "ORGANIZATION");
  assert.equal(asset.organizationId, org.id);
  assert.equal(asset.deletedAt, null);

  const product = await prisma.product.create({
    data: {
      id: `owned-product-${randomUUID()}`,
      name: "Owned Product",
      modelUrl: "models/product.glb",
      organizationId: org.id,
      createdByUserId: user.id,
    },
  });
  createdProductIds.push(product.id);
  assert.equal(product.organizationId, org.id);
  assert.equal(product.deletedByUserId, null);

  const showroom = await prisma.showroom.create({
    data: {
      name: "Owned Showroom",
      organizationId: org.id,
      createdByUserId: user.id,
    },
  });
  createdShowroomIds.push(showroom.id);
  assert.equal(showroom.organizationId, org.id);

  // Default visibility for a plain asset (no org) is SYSTEM/shared.
  const sharedAsset = await prisma.asset.create({
    data: { key: `shared/${randomUUID()}.glb`, kind: "MODEL" },
  });
  createdAssetIds.push(sharedAsset.id);
  assert.equal(sharedAsset.visibility, "SYSTEM");
  assert.equal(sharedAsset.organizationId, null);
});

test("AuditEvent accepts null legacy actor plus real-user attribution fields", async () => {
  const event = await prisma.auditEvent.create({
    data: {
      action: "user.create",
      targetType: "User",
      targetId: "usr_123",
      success: true,
      requestId: `acct-schema-${randomUUID()}`,
      actor: null,
      actorUserId: "usr_actor",
      actorEmail: "admin@example.com",
      organizationId: "org_1",
      actorSystemRoles: ["SYSTEM_ADMIN"],
      actorOrganizationRole: null,
      ipAddress: "127.0.0.1",
      userAgent: "test-agent",
    },
  });
  createdAuditIds.push(event.id);
  assert.equal(event.actor, null);
  assert.equal(event.actorEmail, "admin@example.com");
  assert.deepEqual(event.actorSystemRoles, ["SYSTEM_ADMIN"]);
});
