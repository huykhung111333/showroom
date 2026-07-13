import assert from "node:assert/strict";
import { test } from "node:test";
import { derivePermissions, PERMISSIONS } from "../src/lib/permissions.js";
import {
  canAccessResource,
  hasPermission,
  isSystemActor,
  legacySystemActor,
  resourceScopeWhere,
} from "../src/lib/authz.js";
import { ApiError } from "../src/middleware/errors.js";
import { assertReferencedResourceAccess } from "../src/middleware/authz.js";

function actor({ systemRoles = [], organizationId = null, organizationRole = null, publishPolicy = "DIRECT" }) {
  return {
    systemRoles,
    organizationId,
    organizationRole,
    permissions: derivePermissions(systemRoles, organizationRole, publishPolicy),
  };
}

const sysAdmin = actor({ systemRoles: ["SYSTEM_ADMIN"] });
const sysEditor = actor({ systemRoles: ["SYSTEM_EDITOR"] });
const orgAdminA = actor({ organizationId: "orgA", organizationRole: "ORG_ADMIN" });
const orgViewerA = actor({ organizationId: "orgA", organizationRole: "ORG_VIEWER" });

const shared = { organizationId: null, deletedAt: null };
const orgAowned = { organizationId: "orgA", deletedAt: null };
const orgBowned = { organizationId: "orgB", deletedAt: null };

test("hasPermission and isSystemActor reflect the actor", () => {
  assert.equal(hasPermission(sysAdmin, PERMISSIONS.SYSTEM_USERS_MANAGE), true);
  assert.equal(hasPermission(orgAdminA, PERMISSIONS.SYSTEM_USERS_MANAGE), false);
  assert.equal(isSystemActor(sysEditor), true);
  assert.equal(isSystemActor(orgAdminA), false);
});

test("resourceScopeWhere: system sees all, org sees own + shared, never deleted", () => {
  assert.deepEqual(resourceScopeWhere(sysAdmin), { deletedAt: null });
  assert.deepEqual(resourceScopeWhere(orgAdminA), {
    deletedAt: null,
    OR: [{ organizationId: "orgA" }, { organizationId: null }],
  });
});

test("system admin can read and write everything", () => {
  for (const res of [shared, orgAowned, orgBowned]) {
    assert.equal(canAccessResource(sysAdmin, res, "read"), true);
    assert.equal(canAccessResource(sysAdmin, res, "write"), true);
  }
});

test("system editor reads all but only writes shared/system content", () => {
  assert.equal(canAccessResource(sysEditor, orgAowned, "read"), true);
  assert.equal(canAccessResource(sysEditor, shared, "write"), true);
  assert.equal(canAccessResource(sysEditor, orgAowned, "write"), false);
});

test("org admin is confined to its own org and cannot mutate shared", () => {
  assert.equal(canAccessResource(orgAdminA, orgAowned, "read"), true);
  assert.equal(canAccessResource(orgAdminA, orgAowned, "write"), true);
  assert.equal(canAccessResource(orgAdminA, shared, "read"), true);
  assert.equal(canAccessResource(orgAdminA, shared, "write"), false);
  assert.equal(canAccessResource(orgAdminA, orgBowned, "read"), false);
  assert.equal(canAccessResource(orgAdminA, orgBowned, "write"), false);
});

test("org viewer can read its org but not write", () => {
  assert.equal(canAccessResource(orgViewerA, orgAowned, "read"), true);
  assert.equal(canAccessResource(orgViewerA, orgAowned, "write"), false);
});

test("nobody can access a soft-deleted resource", () => {
  const deleted = { organizationId: "orgA", deletedAt: new Date() };
  assert.equal(canAccessResource(sysAdmin, deleted, "read"), false);
  assert.equal(canAccessResource(orgAdminA, deleted, "write"), false);
});

test("referenced resources use read scope: own and shared allowed, unavailable or cross-org return 404", () => {
  assert.doesNotThrow(() => assertReferencedResourceAccess(orgAdminA, orgAowned, "Asset"));
  assert.doesNotThrow(() => assertReferencedResourceAccess(orgAdminA, shared, "Product"));

  for (const resource of [null, orgBowned, { organizationId: "orgA", deletedAt: new Date() }]) {
    assert.throws(
      () => assertReferencedResourceAccess(orgAdminA, resource, "Asset"),
      (error) => error instanceof ApiError && error.status === 404 && error.message === "Asset not found",
    );
  }
});

test("legacySystemActor is a full system admin for dual-auth compatibility", () => {
  const legacy = legacySystemActor("admin-api-key");
  assert.equal(isSystemActor(legacy), true);
  assert.equal(hasPermission(legacy, PERMISSIONS.SYSTEM_USERS_MANAGE), true);
  assert.equal(canAccessResource(legacy, orgBowned, "write"), true);
  assert.equal(legacy.legacy, true);
});

test("publish action: org admin always publishes own org, never another org or shared", () => {
  assert.equal(canAccessResource(orgAdminA, orgAowned, "publish"), true);
  assert.equal(canAccessResource(orgAdminA, orgBowned, "publish"), false);
  assert.equal(canAccessResource(orgAdminA, shared, "publish"), false);
});

test("publish action: org editor under REQUIRE_APPROVAL loses publish but keeps write", () => {
  const orgEditorRequireApproval = actor({
    organizationId: "orgA",
    organizationRole: "ORG_EDITOR",
    publishPolicy: "REQUIRE_APPROVAL",
  });
  assert.equal(canAccessResource(orgEditorRequireApproval, orgAowned, "write"), true);
  assert.equal(canAccessResource(orgEditorRequireApproval, orgAowned, "publish"), false);
});

test("publish action: org editor under DIRECT policy still publishes own org", () => {
  const orgEditorDirect = actor({
    organizationId: "orgA",
    organizationRole: "ORG_EDITOR",
    publishPolicy: "DIRECT",
  });
  assert.equal(canAccessResource(orgEditorDirect, orgAowned, "publish"), true);
});

test("publish action: shared content requires system.shared.manage, not org.content.publish", () => {
  assert.equal(canAccessResource(orgAdminA, shared, "publish"), false);
  assert.equal(canAccessResource(sysAdmin, shared, "publish"), true);
  assert.equal(canAccessResource(sysEditor, shared, "publish"), true);
});
