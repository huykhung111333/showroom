import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const { default: prisma } = await import("../src/lib/prisma.js");
const {
  computeDraftHash,
  createReview,
  getActiveReview,
  listReviewsForTarget,
  markStaleIfDraftChanged,
} = await import("../src/lib/publishReviewService.js");

const createdOrgIds = [];
const createdUserIds = [];
const createdReviewIds = [];

after(async () => {
  await prisma.publishReview.deleteMany({ where: { id: { in: createdReviewIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
  await prisma.$disconnect();
});

async function makeOrgAndUser() {
  const org = await prisma.organization.create({
    data: { name: "Acme", slug: `acme-${randomUUID()}` },
  });
  createdOrgIds.push(org.id);
  const user = await prisma.user.create({
    data: {
      email: `user-${randomUUID()}@example.com`,
      displayName: "Org Editor",
      passwordHash: "hash",
    },
  });
  createdUserIds.push(user.id);
  return { org, user };
}

test("computeDraftHash is deterministic regardless of key order", () => {
  const a = computeDraftHash({ name: "Chair", hotspots: [{ id: 1 }] });
  const b = computeDraftHash({ hotspots: [{ id: 1 }], name: "Chair" });
  assert.equal(a, b);
});

test("computeDraftHash differs for different content", () => {
  const a = computeDraftHash({ name: "Chair" });
  const b = computeDraftHash({ name: "Table" });
  assert.notEqual(a, b);
});

test("createReview creates a SUBMITTED review", async () => {
  const { org, user } = await makeOrgAndUser();
  const targetId = `product-${randomUUID()}`;

  const review = await createReview({
    targetType: "PRODUCT",
    targetId,
    organizationId: org.id,
    submittedByUserId: user.id,
    draftHash: computeDraftHash({ name: "Chair" }),
    checklistSnapshot: { valid: true },
    submitComment: "please review",
  });
  createdReviewIds.push(review.id);

  assert.equal(review.status, "SUBMITTED");
  assert.equal(review.submitComment, "please review");
});

test("createReview rejects a second submission while one is already active", async () => {
  const { org, user } = await makeOrgAndUser();
  const targetId = `product-${randomUUID()}`;

  const first = await createReview({
    targetType: "PRODUCT",
    targetId,
    organizationId: org.id,
    submittedByUserId: user.id,
    draftHash: computeDraftHash({ name: "Chair" }),
    checklistSnapshot: {},
  });
  createdReviewIds.push(first.id);

  await assert.rejects(
    createReview({
      targetType: "PRODUCT",
      targetId,
      organizationId: org.id,
      submittedByUserId: user.id,
      draftHash: computeDraftHash({ name: "Chair v2" }),
      checklistSnapshot: {},
    }),
    (err) => err.status === 409,
  );
});

test("a DB constraint — not just the app-level pre-check — blocks a second active SUBMITTED row for the same target", async () => {
  // Bypasses createReview's pre-check entirely (direct prisma.publishReview.create
  // twice) to prove the invariant is enforced even if two requests race past the
  // read-then-write check at the same time.
  const { org, user } = await makeOrgAndUser();
  const targetId = `product-${randomUUID()}`;

  const first = await prisma.publishReview.create({
    data: {
      id: randomUUID(),
      targetType: "PRODUCT",
      targetId,
      organizationId: org.id,
      submittedByUserId: user.id,
      status: "SUBMITTED",
      draftHash: computeDraftHash({ name: "Chair" }),
      checklistSnapshot: {},
    },
  });
  createdReviewIds.push(first.id);

  await assert.rejects(
    prisma.publishReview.create({
      data: {
        id: randomUUID(),
        targetType: "PRODUCT",
        targetId,
        organizationId: org.id,
        submittedByUserId: user.id,
        status: "SUBMITTED",
        draftHash: computeDraftHash({ name: "Chair v2" }),
        checklistSnapshot: {},
      },
    }),
    (err) => err.code === "P2002",
  );
});

test("createReview is allowed again once the previous review is no longer active", async () => {
  const { org, user } = await makeOrgAndUser();
  const targetId = `product-${randomUUID()}`;

  const first = await createReview({
    targetType: "PRODUCT",
    targetId,
    organizationId: org.id,
    submittedByUserId: user.id,
    draftHash: computeDraftHash({ name: "Chair" }),
    checklistSnapshot: {},
  });
  createdReviewIds.push(first.id);
  await prisma.publishReview.update({ where: { id: first.id }, data: { status: "REJECTED" } });

  const second = await createReview({
    targetType: "PRODUCT",
    targetId,
    organizationId: org.id,
    submittedByUserId: user.id,
    draftHash: computeDraftHash({ name: "Chair v2" }),
    checklistSnapshot: {},
  });
  createdReviewIds.push(second.id);
  assert.equal(second.status, "SUBMITTED");
});

test("getActiveReview returns only the current SUBMITTED review", async () => {
  const { org, user } = await makeOrgAndUser();
  const targetId = `product-${randomUUID()}`;
  assert.equal(await getActiveReview("PRODUCT", targetId), null);

  const review = await createReview({
    targetType: "PRODUCT",
    targetId,
    organizationId: org.id,
    submittedByUserId: user.id,
    draftHash: computeDraftHash({ name: "Chair" }),
    checklistSnapshot: {},
  });
  createdReviewIds.push(review.id);

  const active = await getActiveReview("PRODUCT", targetId);
  assert.equal(active.id, review.id);
});

test("markStaleIfDraftChanged flips an active review to STALE when the hash no longer matches", async () => {
  const { org, user } = await makeOrgAndUser();
  const targetId = `product-${randomUUID()}`;
  const originalHash = computeDraftHash({ name: "Chair" });

  const review = await createReview({
    targetType: "PRODUCT",
    targetId,
    organizationId: org.id,
    submittedByUserId: user.id,
    draftHash: originalHash,
    checklistSnapshot: {},
  });
  createdReviewIds.push(review.id);

  await markStaleIfDraftChanged("PRODUCT", targetId, computeDraftHash({ name: "Chair edited" }));

  const updated = await prisma.publishReview.findUnique({ where: { id: review.id } });
  assert.equal(updated.status, "STALE");
});

test("markStaleIfDraftChanged is a no-op when the hash still matches", async () => {
  const { org, user } = await makeOrgAndUser();
  const targetId = `product-${randomUUID()}`;
  const hash = computeDraftHash({ name: "Chair" });

  const review = await createReview({
    targetType: "PRODUCT",
    targetId,
    organizationId: org.id,
    submittedByUserId: user.id,
    draftHash: hash,
    checklistSnapshot: {},
  });
  createdReviewIds.push(review.id);

  await markStaleIfDraftChanged("PRODUCT", targetId, hash);

  const unchanged = await prisma.publishReview.findUnique({ where: { id: review.id } });
  assert.equal(unchanged.status, "SUBMITTED");
});

test("listReviewsForTarget returns full history ordered oldest first", async () => {
  const { org, user } = await makeOrgAndUser();
  const targetId = `product-${randomUUID()}`;

  const first = await createReview({
    targetType: "PRODUCT",
    targetId,
    organizationId: org.id,
    submittedByUserId: user.id,
    draftHash: computeDraftHash({ name: "Chair" }),
    checklistSnapshot: {},
  });
  createdReviewIds.push(first.id);
  await prisma.publishReview.update({ where: { id: first.id }, data: { status: "REJECTED" } });

  const second = await createReview({
    targetType: "PRODUCT",
    targetId,
    organizationId: org.id,
    submittedByUserId: user.id,
    draftHash: computeDraftHash({ name: "Chair v2" }),
    checklistSnapshot: {},
  });
  createdReviewIds.push(second.id);

  const history = await listReviewsForTarget("PRODUCT", targetId);
  assert.equal(history.length, 2);
  assert.equal(history[0].id, first.id);
  assert.equal(history[1].id, second.id);
});
