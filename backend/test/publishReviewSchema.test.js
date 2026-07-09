import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const { default: prisma } = await import("../src/lib/prisma.js");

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

test("PublishReview persists with required fields and defaults", async () => {
  const { org, user } = await makeOrgAndUser();

  const review = await prisma.publishReview.create({
    data: {
      targetType: "PRODUCT",
      targetId: `product-${randomUUID()}`,
      organizationId: org.id,
      submittedByUserId: user.id,
      status: "SUBMITTED",
      draftHash: "hash-1",
      checklistSnapshot: { valid: true },
    },
  });
  createdReviewIds.push(review.id);

  assert.equal(review.targetType, "PRODUCT");
  assert.equal(review.organizationId, org.id);
  assert.equal(review.submittedByUserId, user.id);
  assert.equal(review.status, "SUBMITTED");
  assert.equal(review.reviewedByUserId, null);
  assert.equal(review.reviewedAt, null);
  assert.equal(review.publishedAt, null);
});

test("PublishReview.organizationId is required — system/shared content never gets a row", async () => {
  const { user } = await makeOrgAndUser();

  await assert.rejects(
    prisma.publishReview.create({
      data: {
        targetType: "PRODUCT",
        targetId: `product-${randomUUID()}`,
        submittedByUserId: user.id,
        status: "SUBMITTED",
        draftHash: "hash-2",
        checklistSnapshot: {},
      },
    }),
  );
});

test("PublishReview.status only accepts the defined enum values", async () => {
  const { org, user } = await makeOrgAndUser();

  await assert.rejects(
    prisma.publishReview.create({
      data: {
        targetType: "PRODUCT",
        targetId: `product-${randomUUID()}`,
        organizationId: org.id,
        submittedByUserId: user.id,
        status: "APPROVED", // not a valid status — approve is atomic with publish
        draftHash: "hash-3",
        checklistSnapshot: {},
      },
    }),
  );
});

test("PublishReview.targetType accepts PRODUCT and SHOWROOM only", async () => {
  const { org, user } = await makeOrgAndUser();

  await assert.rejects(
    prisma.publishReview.create({
      data: {
        targetType: "ENVIRONMENT",
        targetId: `env-${randomUUID()}`,
        organizationId: org.id,
        submittedByUserId: user.id,
        status: "SUBMITTED",
        draftHash: "hash-4",
        checklistSnapshot: {},
      },
    }),
  );
});

test("PublishReview keeps history rows after a later row is published — append-only, no unique-per-target constraint at the DB level", async () => {
  const { org, user } = await makeOrgAndUser();
  const targetId = `product-${randomUUID()}`;

  const first = await prisma.publishReview.create({
    data: {
      targetType: "PRODUCT",
      targetId,
      organizationId: org.id,
      submittedByUserId: user.id,
      status: "REJECTED",
      draftHash: "hash-5",
      checklistSnapshot: {},
    },
  });
  createdReviewIds.push(first.id);

  const second = await prisma.publishReview.create({
    data: {
      targetType: "PRODUCT",
      targetId,
      organizationId: org.id,
      submittedByUserId: user.id,
      status: "PUBLISHED",
      draftHash: "hash-6",
      checklistSnapshot: {},
      reviewedByUserId: user.id,
      reviewedAt: new Date(),
      publishedAt: new Date(),
    },
  });
  createdReviewIds.push(second.id);

  const history = await prisma.publishReview.findMany({
    where: { targetType: "PRODUCT", targetId },
    orderBy: { createdAt: "asc" },
  });
  assert.equal(history.length, 2);
  assert.equal(history[0].status, "REJECTED");
  assert.equal(history[1].status, "PUBLISHED");
});
