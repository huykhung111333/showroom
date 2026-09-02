import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createCommunityReport,
  moderateCommunityContent,
} from "../src/lib/communityService.js";

const hasDatabase = Boolean(process.env.DATABASE_URL);
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/showroom_test_import_only";

test("Community reports deduplicate per reporter/target and moderation hides public content with a closed reason", { skip: !hasDatabase }, async (t) => {
  const { default: prisma } = await import("../src/lib/prisma.js");
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const [author, reporter, moderator] = await Promise.all([
    prisma.user.create({ data: { email: `community-author-${suffix}@example.com`, displayName: "Author", accountType: "CUSTOMER", emailVerifiedAt: new Date() } }),
    prisma.user.create({ data: { email: `community-reporter-${suffix}@example.com`, displayName: "Reporter", accountType: "CUSTOMER", emailVerifiedAt: new Date() } }),
    prisma.user.create({ data: { email: `community-moderator-${suffix}@example.com`, displayName: "Moderator", passwordHash: "not-used" } }),
  ]);
  const product = await prisma.product.create({ data: { id: `community-product-${suffix}`, name: "Community Product", modelUrl: "models/product.glb", status: "PUBLISHED" } });
  const review = await prisma.productReview.create({ data: { userId: author.id, productId: product.id, rating: 3, body: "Review pending moderation" } });
  t.after(async () => {
    await prisma.contentReport.deleteMany({ where: { reporterUserId: reporter.id } });
    await prisma.productReview.deleteMany({ where: { productId: product.id } });
    await prisma.product.deleteMany({ where: { id: product.id } });
    await prisma.user.deleteMany({ where: { id: { in: [author.id, reporter.id, moderator.id] } } });
  });

  await createCommunityReport("PRODUCT_REVIEW", reporter.id, review.id, { reason: "SPAM" }, prisma);
  await assert.rejects(createCommunityReport("PRODUCT_REVIEW", reporter.id, review.id, { reason: "ABUSE" }, prisma));
  const moderated = await moderateCommunityContent(
    "PRODUCT_REVIEW",
    moderator.id,
    review.id,
    { status: "HIDDEN", reason: "SPAM" },
    prisma,
  );
  assert.equal(moderated.status, "HIDDEN");
  assert.equal(moderated.moderationReason, "SPAM");
  assert.equal(moderated.moderatedByUserId, moderator.id);
});
