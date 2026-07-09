import assert from "node:assert/strict";
import { test } from "node:test";

const [{ derivePermissions, PERMISSIONS }, { generateSessionToken, hashSessionToken }, { passwordSchema, PASSWORD_MIN_LENGTH }] =
  await Promise.all([
    import("../src/lib/permissions.js"),
    import("../src/lib/sessionToken.js"),
    import("../src/validation/authSchemas.js"),
  ]);

test("SYSTEM_ADMIN derives every system and org permission (cross-org)", () => {
  const perms = derivePermissions(["SYSTEM_ADMIN"], null);
  for (const value of Object.values(PERMISSIONS)) {
    assert.ok(perms.includes(value), `SYSTEM_ADMIN should have ${value}`);
  }
});

test("SYSTEM_EDITOR is limited to shared + audit + publish escalation, never org content write", () => {
  const perms = derivePermissions(["SYSTEM_EDITOR"], null);
  assert.deepEqual(
    [...perms].sort(),
    [
      PERMISSIONS.SYSTEM_SHARED_MANAGE,
      PERMISSIONS.SYSTEM_AUDIT_READ,
      PERMISSIONS.SYSTEM_PUBLISH_REVIEW,
      PERMISSIONS.SYSTEM_PUBLISH_OVERRIDE,
    ].sort(),
  );
  assert.ok(!perms.includes(PERMISSIONS.ORG_CONTENT_WRITE));
  assert.ok(!perms.includes(PERMISSIONS.SYSTEM_USERS_MANAGE));
});

test("org roles derive their documented permission sets (default publishPolicy=DIRECT)", () => {
  assert.deepEqual(
    derivePermissions([], "ORG_ADMIN").sort(),
    [
      PERMISSIONS.ORG_USERS_MANAGE,
      PERMISSIONS.ORG_CONTENT_WRITE,
      PERMISSIONS.ORG_CONTENT_PUBLISH,
      PERMISSIONS.ORG_CONTENT_REVIEW_PUBLISH,
      PERMISSIONS.ORG_AUDIT_READ,
    ].sort(),
  );
  assert.deepEqual(
    derivePermissions([], "ORG_EDITOR").sort(),
    [
      PERMISSIONS.ORG_CONTENT_WRITE,
      PERMISSIONS.ORG_CONTENT_PUBLISH,
      PERMISSIONS.ORG_CONTENT_SUBMIT_PUBLISH,
    ].sort(),
  );
  assert.deepEqual(derivePermissions([], "ORG_VIEWER"), []);
  assert.deepEqual(derivePermissions([], null), []);
});

test("system and org roles union without duplicates", () => {
  const perms = derivePermissions(["SYSTEM_EDITOR"], "ORG_ADMIN");
  assert.ok(perms.includes(PERMISSIONS.SYSTEM_SHARED_MANAGE));
  assert.ok(perms.includes(PERMISSIONS.ORG_USERS_MANAGE));
  assert.equal(perms.length, new Set(perms).size, "no duplicate permissions");
});

test("SYSTEM_EDITOR gets cross-org publish review/override, still no org content write", () => {
  const perms = derivePermissions(["SYSTEM_EDITOR"], null);
  assert.ok(perms.includes(PERMISSIONS.SYSTEM_PUBLISH_REVIEW));
  assert.ok(perms.includes(PERMISSIONS.SYSTEM_PUBLISH_OVERRIDE));
  assert.ok(!perms.includes(PERMISSIONS.ORG_CONTENT_WRITE));
});

test("publishPolicy=REQUIRE_APPROVAL revokes ORG_EDITOR direct publish but keeps submit", () => {
  const perms = derivePermissions([], "ORG_EDITOR", "REQUIRE_APPROVAL");
  assert.ok(!perms.includes(PERMISSIONS.ORG_CONTENT_PUBLISH));
  assert.ok(perms.includes(PERMISSIONS.ORG_CONTENT_SUBMIT_PUBLISH));
  assert.ok(perms.includes(PERMISSIONS.ORG_CONTENT_WRITE));
});

test("publishPolicy=DIRECT keeps ORG_EDITOR direct publish (explicit, matches default)", () => {
  const perms = derivePermissions([], "ORG_EDITOR", "DIRECT");
  assert.ok(perms.includes(PERMISSIONS.ORG_CONTENT_PUBLISH));
  assert.ok(perms.includes(PERMISSIONS.ORG_CONTENT_SUBMIT_PUBLISH));
});

test("ORG_ADMIN always keeps direct publish and review_publish, regardless of publishPolicy", () => {
  const direct = derivePermissions([], "ORG_ADMIN", "DIRECT");
  const requireApproval = derivePermissions([], "ORG_ADMIN", "REQUIRE_APPROVAL");
  for (const perms of [direct, requireApproval]) {
    assert.ok(perms.includes(PERMISSIONS.ORG_CONTENT_PUBLISH));
    assert.ok(perms.includes(PERMISSIONS.ORG_CONTENT_REVIEW_PUBLISH));
  }
});

test("session token hashing is deterministic, opaque, and unique", () => {
  const a = generateSessionToken();
  const b = generateSessionToken();
  assert.notEqual(a.token, b.token, "tokens must be unique");
  assert.notEqual(a.token, a.tokenHash, "stored hash must not equal the raw token");
  assert.equal(a.tokenHash, hashSessionToken(a.token), "hash must be reproducible");
  assert.match(a.tokenHash, /^[0-9a-f]{64}$/, "sha-256 hex");
});

test("password policy enforces the minimum length", () => {
  assert.equal(PASSWORD_MIN_LENGTH, 12);
  assert.ok(!passwordSchema.safeParse("a".repeat(11)).success);
  assert.ok(passwordSchema.safeParse("a".repeat(12)).success);
});
