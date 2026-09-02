import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const backendDirectory = path.resolve(testDirectory, "..");
const hasDatabase = Boolean(process.env.DATABASE_URL);

async function readBackendFile(relativePath) {
  return readFile(path.join(backendDirectory, relativePath), "utf8");
}

test("Community V1 schema models public content, reports, and required privacy indexes", async () => {
  const schema = await readBackendFile("prisma/schema.prisma");

  assert.match(schema, /enum CommunityContentStatus\s*\{[\s\S]*PUBLISHED[\s\S]*HIDDEN[\s\S]*REMOVED[\s\S]*DELETED_BY_AUTHOR[\s\S]*\}/);
  assert.match(schema, /model ProductReview\s*\{[\s\S]*rating\s+Int\?[\s\S]*@@unique\(\[userId, productId\]\)[\s\S]*@@index\(\[productId, status, createdAt, id\]\)/);
  assert.match(schema, /model ShowroomComment\s*\{[\s\S]*body\s+String[\s\S]*@@index\(\[showroomId, status, createdAt, id\]\)/);
  assert.match(schema, /model ContentReport\s*\{[\s\S]*targetType\s+CommunityContentTargetType[\s\S]*targetId\s+String[\s\S]*@@unique\(\[reporterUserId, targetType, targetId\]\)/);
});

test("Community migration constrains product ratings to the approved 1--5 range", async () => {
  const migration = await readBackendFile(
    "prisma/migrations/20260902190000_add_customer_community/migration.sql",
  );

  assert.match(migration, /"status"\s*=\s*'DELETED_BY_AUTHOR'\s+AND\s+"rating"\s+IS\s+NULL/);
  assert.match(migration, /"status"\s*<>\s*'DELETED_BY_AUTHOR'\s+AND\s+"rating"\s*>=\s*1\s+AND\s+"rating"\s*<=\s*5/);
});

test("Community database constraints enforce one review and one report per Customer target", { skip: !hasDatabase }, async (t) => {
  const { default: prisma } = await import("../src/lib/prisma.js");
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const [author, reporter] = await Promise.all([
    prisma.user.create({
      data: {
        email: `community-author-${suffix}@example.com`,
        displayName: "Community Author",
        accountType: "CUSTOMER",
      },
    }),
    prisma.user.create({
      data: {
        email: `community-reporter-${suffix}@example.com`,
        displayName: "Community Reporter",
        accountType: "CUSTOMER",
      },
    }),
  ]);
  const product = await prisma.product.create({
    data: {
      id: `community-product-${suffix}`,
      name: "Community Product",
      modelUrl: "models/product.glb",
      status: "PUBLISHED",
    },
  });
  t.after(async () => {
    await prisma.contentReport.deleteMany({ where: { reporterUserId: reporter.id } });
    await prisma.productReview.deleteMany({ where: { productId: product.id } });
    await prisma.product.deleteMany({ where: { id: product.id } });
    await prisma.user.deleteMany({ where: { id: { in: [author.id, reporter.id] } } });
  });

  const review = await prisma.productReview.create({
    data: { userId: author.id, productId: product.id, rating: 5, body: "Clear and useful review." },
  });
  await assert.rejects(
    prisma.productReview.create({
      data: { userId: author.id, productId: product.id, rating: 4, body: "Duplicate review." },
    }),
  );
  await assert.rejects(
    prisma.productReview.create({
      data: { userId: reporter.id, productId: product.id, rating: 0, body: "Invalid rating." },
    }),
  );
  await assert.rejects(
    prisma.productReview.create({
      data: { userId: reporter.id, productId: product.id, body: "Missing rating." },
    }),
  );

  await prisma.contentReport.create({
    data: { reporterUserId: reporter.id, targetType: "PRODUCT_REVIEW", targetId: review.id, reason: "SPAM" },
  });
  await assert.rejects(
    prisma.contentReport.create({
      data: { reporterUserId: reporter.id, targetType: "PRODUCT_REVIEW", targetId: review.id, reason: "ABUSE" },
    }),
  );
});
