import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const { default: prisma } = await import("../src/lib/prisma.js");
const userIds = [];
const productIds = [];
const showroomIds = [];

after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
});

test("customer library rows are unique summaries and cascade on target deletion", async () => {
  const user = await prisma.user.create({
    data: {
      email: `library-${randomUUID()}@example.com`,
      displayName: "Library Customer",
      passwordHash: "hash",
      accountType: "CUSTOMER",
      profile: { create: {} },
    },
  });
  userIds.push(user.id);
  const product = await prisma.product.create({
    data: { id: `library-${randomUUID()}`, name: "Library Product", modelUrl: "models/product.glb", status: "PUBLISHED" },
  });
  productIds.push(product.id);
  const showroom = await prisma.showroom.create({ data: { name: "Library Showroom", status: "PUBLISHED" } });
  showroomIds.push(showroom.id);

  await prisma.productFavorite.create({ data: { userId: user.id, productId: product.id } });
  await prisma.showroomFavorite.create({ data: { userId: user.id, showroomId: showroom.id } });
  await prisma.productViewHistory.create({ data: { userId: user.id, productId: product.id } });
  await prisma.showroomViewHistory.create({ data: { userId: user.id, showroomId: showroom.id } });

  await assert.rejects(prisma.productFavorite.create({ data: { userId: user.id, productId: product.id } }));
  await prisma.product.delete({ where: { id: product.id } });
  productIds.splice(productIds.indexOf(product.id), 1);
  assert.equal(await prisma.productFavorite.count({ where: { productId: product.id } }), 0);
  assert.equal(await prisma.productViewHistory.count({ where: { productId: product.id } }), 0);

  await prisma.showroom.delete({ where: { id: showroom.id } });
  showroomIds.splice(showroomIds.indexOf(showroom.id), 1);
  assert.equal(await prisma.showroomFavorite.count({ where: { showroomId: showroom.id } }), 0);
  assert.equal(await prisma.showroomViewHistory.count({ where: { showroomId: showroom.id } }), 0);
});
