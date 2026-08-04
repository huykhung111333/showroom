import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";

process.env.NODE_ENV = "test";

const [{ default: prisma }] = await Promise.all([import("../src/lib/prisma.js")]);
const {
  cleanupClosedAccounts,
  cleanupExpiredSessions,
  cleanupSoftDeletedRecords,
  cleanupStaleAccountTokens,
  cleanupStaleAuditEvents,
  cleanupStaleLoginAttempts,
  cleanupStalePreviewJobs,
  cleanupStaleAssetValidationRuns,
  DEFAULT_RETENTION_DAYS,
  resolveRetentionDays,
  runRetentionCleanup,
} = await import("../src/lib/retentionService.js");

const runId = randomUUID().slice(0, 8);
const NOW = new Date("2027-01-01T00:00:00.000Z");
const daysAgo = (days) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);

const userIds = [];
const sessionIds = [];
const loginAttemptIds = [];
const auditEventIds = [];
const accountTokenIds = [];
const previewJobIds = [];
const assetValidationRunIds = [];
const productIds = [];
const showroomIds = [];
const assetIds = [];

after(async () => {
  await prisma.session.deleteMany({ where: { id: { in: sessionIds } } });
  await prisma.loginAttempt.deleteMany({ where: { id: { in: loginAttemptIds } } });
  await prisma.auditEvent.deleteMany({ where: { id: { in: auditEventIds } } });
  await prisma.accountToken.deleteMany({ where: { id: { in: accountTokenIds } } });
  await prisma.assetPreviewJob.deleteMany({ where: { id: { in: previewJobIds } } });
  await prisma.assetValidationRun.deleteMany({ where: { id: { in: assetValidationRunIds } } });
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

async function createUser(overrides = {}) {
  const user = await prisma.user.create({
    data: {
      email: `${runId}-${randomUUID()}@example.com`,
      displayName: "Retention Fixture",
      passwordHash: bcrypt.hashSync("irrelevant", 4),
      accountType: "CUSTOMER",
      ...overrides,
    },
  });
  userIds.push(user.id);
  return user;
}

test("resolveRetentionDays falls back to defaults and honors RETENTION_DAYS_* overrides", () => {
  assert.deepEqual(resolveRetentionDays({}), DEFAULT_RETENTION_DAYS);
  const overridden = resolveRetentionDays({ RETENTION_DAYS_AUDIT_EVENT: "730", RETENTION_DAYS_SESSION: "not-a-number" });
  assert.equal(overridden.auditEvent, 730);
  assert.equal(overridden.session, DEFAULT_RETENTION_DAYS.session, "invalid override falls back to the default");
});

// The shared local dev DB accumulates real stale sessions/login attempts
// from unrelated work over time, so these two tests (unlike the others)
// can't assert on the function's absolute scanned/deleted counts — they
// assert only on which of *this test's own* fixture rows survive, and use
// a generous `limit` so the bounded batch can't exclude the fixtures by
// being filled up with unrelated pre-existing rows first.
const GENEROUS_LIMIT = 5000;

test("cleanupExpiredSessions: dry-run reports without deleting; execute deletes only stale expired/revoked sessions", async () => {
  const user = await createUser();
  const staleRevoked = await prisma.session.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: daysAgo(60), revokedAt: daysAgo(35) } });
  const recentRevoked = await prisma.session.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: daysAgo(60), revokedAt: daysAgo(5) } });
  const staleExpiredNeverRevoked = await prisma.session.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: daysAgo(31) } });
  const liveSession = await prisma.session.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: daysAgo(-5) } });
  sessionIds.push(staleRevoked.id, recentRevoked.id, staleExpiredNeverRevoked.id, liveSession.id);

  const dry = await cleanupExpiredSessions({ client: prisma, now: NOW, days: 30, limit: GENEROUS_LIMIT, dryRun: true });
  assert.equal(dry.deleted, 0);
  assert.equal(await prisma.session.count({ where: { id: { in: sessionIds } } }), 4, "dry-run must not delete anything");

  await cleanupExpiredSessions({ client: prisma, now: NOW, days: 30, limit: GENEROUS_LIMIT, dryRun: false });
  const remaining = await prisma.session.findMany({ where: { id: { in: sessionIds } }, select: { id: true } });
  assert.deepEqual(new Set(remaining.map((r) => r.id)), new Set([recentRevoked.id, liveSession.id]));
});

test("cleanupStaleLoginAttempts deletes only attempts older than the retention window", async () => {
  const stale = await prisma.loginAttempt.create({ data: { emailOrUsername: `${runId}@example.com`, success: false, createdAt: daysAgo(91) } });
  const recent = await prisma.loginAttempt.create({ data: { emailOrUsername: `${runId}@example.com`, success: false, createdAt: daysAgo(1) } });
  loginAttemptIds.push(stale.id, recent.id);

  await cleanupStaleLoginAttempts({ client: prisma, now: NOW, days: 90, limit: GENEROUS_LIMIT, dryRun: false });
  assert.equal(await prisma.loginAttempt.findUnique({ where: { id: stale.id } }), null);
  assert.ok(await prisma.loginAttempt.findUnique({ where: { id: recent.id } }));
});

test("cleanupStaleAuditEvents deletes only events older than the retention window", async () => {
  const stale = await prisma.auditEvent.create({
    data: { action: "test.stale", targetType: "Test", success: true, requestId: randomUUID(), createdAt: daysAgo(400) },
  });
  const recent = await prisma.auditEvent.create({
    data: { action: "test.recent", targetType: "Test", success: true, requestId: randomUUID(), createdAt: daysAgo(1) },
  });
  auditEventIds.push(stale.id, recent.id);

  const result = await cleanupStaleAuditEvents({ client: prisma, now: NOW, days: 365, limit: 500, dryRun: false });
  assert.equal(result.deleted, 1);
  assert.equal(await prisma.auditEvent.findUnique({ where: { id: stale.id } }), null);
  assert.ok(await prisma.auditEvent.findUnique({ where: { id: recent.id } }));
});

test("cleanupStaleAccountTokens deletes used-long-ago and expired-long-ago tokens, keeps live unused ones", async () => {
  const user = await createUser();
  const usedStale = await prisma.accountToken.create({ data: { userId: user.id, purpose: "EMAIL_VERIFICATION", tokenHash: randomUUID(), expiresAt: daysAgo(-100), usedAt: daysAgo(35) } });
  const expiredUnused = await prisma.accountToken.create({ data: { userId: user.id, purpose: "PASSWORD_RESET", tokenHash: randomUUID(), expiresAt: daysAgo(31) } });
  const liveUnused = await prisma.accountToken.create({ data: { userId: user.id, purpose: "EMAIL_VERIFICATION", tokenHash: randomUUID(), expiresAt: daysAgo(-1) } });
  accountTokenIds.push(usedStale.id, expiredUnused.id, liveUnused.id);

  const result = await cleanupStaleAccountTokens({ client: prisma, now: NOW, days: 30, limit: 500, dryRun: false });
  assert.equal(result.deleted, 2);
  const remaining = await prisma.accountToken.findMany({ where: { id: { in: accountTokenIds } }, select: { id: true } });
  assert.deepEqual(remaining.map((r) => r.id), [liveUnused.id]);
});

test("cleanupClosedAccounts hard-deletes only anonymized, long-closed CUSTOMER accounts — never a disabled STAFF account", async () => {
  const closedLongAgo = await createUser({
    email: `closed-${randomUUID()}@closed.invalid`,
    status: "DISABLED",
    updatedAt: daysAgo(91),
  });
  const closedRecently = await createUser({
    email: `closed-${randomUUID()}@closed.invalid`,
    status: "DISABLED",
    updatedAt: daysAgo(5),
  });
  const disabledStaff = await createUser({
    email: `closed-${randomUUID()}@closed.invalid`, // deliberately matches the pattern
    accountType: "STAFF",
    status: "DISABLED",
    updatedAt: daysAgo(91),
  });

  const result = await cleanupClosedAccounts({ client: prisma, now: NOW, days: 90, limit: 500, dryRun: false });
  assert.equal(result.deleted, 1);
  assert.equal(await prisma.user.findUnique({ where: { id: closedLongAgo.id } }), null);
  assert.ok(await prisma.user.findUnique({ where: { id: closedRecently.id } }), "recently closed account must survive");
  assert.ok(await prisma.user.findUnique({ where: { id: disabledStaff.id } }), "a disabled STAFF account must never be hard-deleted, even with a matching email pattern");
});

test("cleanupStalePreviewJobs deletes only terminal jobs past the grace period, never PENDING/PROCESSING", async () => {
  // AssetPreviewJob has a unique (sourceAssetId, purpose) constraint and
  // AssetPreviewPurpose has only one value (PRIMARY_PREVIEW) today, so each
  // job under test needs its own source asset.
  const [staleAsset, recentAsset, pendingAsset] = await Promise.all([
    prisma.asset.create({ data: { key: `retention-test/${runId}/stale.glb`, kind: "MODEL" } }),
    prisma.asset.create({ data: { key: `retention-test/${runId}/recent.glb`, kind: "MODEL" } }),
    prisma.asset.create({ data: { key: `retention-test/${runId}/pending.glb`, kind: "MODEL" } }),
  ]);
  assetIds.push(staleAsset.id, recentAsset.id, pendingAsset.id);

  const stale = await prisma.assetPreviewJob.create({ data: { sourceAssetId: staleAsset.id, sourceKind: "MODEL", purpose: "PRIMARY_PREVIEW", status: "READY", completedAt: daysAgo(31) } });
  const recent = await prisma.assetPreviewJob.create({ data: { sourceAssetId: recentAsset.id, sourceKind: "MODEL", purpose: "PRIMARY_PREVIEW", status: "FAILED", completedAt: daysAgo(1) } });
  const pending = await prisma.assetPreviewJob.create({ data: { sourceAssetId: pendingAsset.id, sourceKind: "MODEL", purpose: "PRIMARY_PREVIEW", status: "PENDING" } });
  previewJobIds.push(stale.id, recent.id, pending.id);

  // Uses the same generous limit/id-scoped assertion pattern as the session
  // and login-attempt tests: the shared dev DB may already carry other
  // terminal preview jobs old enough to match.
  await cleanupStalePreviewJobs({ client: prisma, now: NOW, days: 30, limit: GENEROUS_LIMIT, dryRun: false });
  assert.equal(await prisma.assetPreviewJob.findUnique({ where: { id: stale.id } }), null);
  assert.ok(await prisma.assetPreviewJob.findUnique({ where: { id: recent.id } }));
  assert.ok(await prisma.assetPreviewJob.findUnique({ where: { id: pending.id } }), "an in-flight job must never be deleted regardless of age");
});

test("cleanupStaleAssetValidationRuns removes only completed runs past retention", async () => {
  const stale = await prisma.assetValidationRun.create({
    data: { status: "COMPLETED", total: 0, createdAt: daysAgo(31), completedAt: daysAgo(31) },
  });
  const recent = await prisma.assetValidationRun.create({
    data: { status: "COMPLETED", total: 0, createdAt: daysAgo(1), completedAt: daysAgo(1) },
  });
  const running = await prisma.assetValidationRun.create({
    data: { status: "RUNNING", total: 1, createdAt: daysAgo(60), startedAt: daysAgo(60) },
  });
  assetValidationRunIds.push(stale.id, recent.id, running.id);

  await cleanupStaleAssetValidationRuns({ client: prisma, now: NOW, days: 30, limit: GENEROUS_LIMIT, dryRun: false });

  assert.equal(await prisma.assetValidationRun.findUnique({ where: { id: stale.id } }), null);
  assert.ok(await prisma.assetValidationRun.findUnique({ where: { id: recent.id } }));
  assert.ok(await prisma.assetValidationRun.findUnique({ where: { id: running.id } }), "an unfinished run must survive regardless of age");
});

test("cleanupSoftDeletedRecords hard-deletes aged-out deletedAt rows, but skips a still-referenced Asset even past its grace period", async () => {
  // Push each id right after its own create (not batched at the end) so a
  // mid-test failure still leaves `after()` able to clean up whatever was
  // actually created — this table is otherwise never written by the app
  // today (see retentionService.js), so an orphan here would otherwise
  // silently inflate a *later* run's result.assets.deleted count.
  const referencedAsset = await prisma.asset.create({ data: { key: `retention-test/${runId}/referenced.glb`, kind: "MODEL", deletedAt: daysAgo(60) } });
  assetIds.push(referencedAsset.id);
  const unreferencedAsset = await prisma.asset.create({ data: { key: `retention-test/${runId}/unreferenced.glb`, kind: "MODEL", deletedAt: daysAgo(60) } });
  assetIds.push(unreferencedAsset.id);
  const recentlyDeletedAsset = await prisma.asset.create({ data: { key: `retention-test/${runId}/recently-deleted.glb`, kind: "MODEL", deletedAt: daysAgo(5) } });
  assetIds.push(recentlyDeletedAsset.id);

  const referencingProduct = await prisma.product.create({
    data: { id: randomUUID(), name: `${runId} referencing product`, modelUrl: referencedAsset.key, modelAssetId: referencedAsset.id },
  });
  productIds.push(referencingProduct.id);

  const staleProduct = await prisma.product.create({ data: { id: randomUUID(), name: `${runId} stale product`, modelUrl: "x", deletedAt: daysAgo(60) } });
  productIds.push(staleProduct.id);
  const liveDeletedProduct = await prisma.product.create({ data: { id: randomUUID(), name: `${runId} recent product`, modelUrl: "x", deletedAt: daysAgo(5) } });
  productIds.push(liveDeletedProduct.id);

  const staleShowroom = await prisma.showroom.create({ data: { name: `${runId} stale showroom`, deletedAt: daysAgo(60) } });
  showroomIds.push(staleShowroom.id);

  // Same shared-dev-DB caveat as the session/login-attempt tests: this
  // function has no per-test scoping hook, so a generous limit plus
  // id-scoped survival checks (not absolute deleted counts) is what makes
  // this robust against unrelated matching rows.
  await cleanupSoftDeletedRecords({ client: prisma, now: NOW, days: 30, limit: GENEROUS_LIMIT, dryRun: false });

  assert.equal(await prisma.asset.findUnique({ where: { id: unreferencedAsset.id } }), null);
  assert.ok(await prisma.asset.findUnique({ where: { id: referencedAsset.id } }), "a still-referenced asset must never be hard-deleted");
  assert.ok(await prisma.asset.findUnique({ where: { id: recentlyDeletedAsset.id } }), "not yet past its grace period");

  assert.equal(await prisma.product.findUnique({ where: { id: staleProduct.id } }), null);
  assert.ok(await prisma.product.findUnique({ where: { id: referencingProduct.id } }));
  assert.ok(await prisma.product.findUnique({ where: { id: liveDeletedProduct.id } }));

  assert.equal(await prisma.showroom.findUnique({ where: { id: staleShowroom.id } }), null);
});

test("runRetentionCleanup runs every category and returns a metrics object even when nothing matches", async () => {
  const results = await runRetentionCleanup({ client: prisma, now: NOW, dryRun: true });
  for (const category of ["session", "loginAttempt", "auditEvent", "accountToken", "closedAccount", "previewJob", "assetValidationRun"]) {
    assert.ok(Number.isInteger(results[category].scanned), `${category} must report a scanned count`);
    assert.equal(results[category].deleted, 0, `${category} dry-run must report zero deletions`);
  }
  for (const subCategory of ["assets", "products", "showrooms"]) {
    assert.ok(Number.isInteger(results.softDeletedRecord[subCategory].scanned));
  }
});
