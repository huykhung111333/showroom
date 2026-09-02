import prisma from "../src/lib/prisma.js";

const execute = process.argv.includes("--execute");
const confirmed = process.argv.includes("--confirm-delete");

if (execute && !confirmed) {
  throw new Error("Refusing to delete tombstones without --confirm-delete");
}

const now = new Date();
const where = { expiresAt: { lte: now } };
const count = await prisma.closedGoogleIdentityTombstone.count({ where });

if (!execute) {
  console.log(JSON.stringify({ mode: "dry-run", expiredTombstones: count, checkedAt: now.toISOString() }));
  await prisma.$disconnect();
  process.exit(0);
}

const result = await prisma.closedGoogleIdentityTombstone.deleteMany({ where });
console.log(JSON.stringify({ mode: "execute", deletedTombstones: result.count, checkedAt: now.toISOString() }));
await prisma.$disconnect();
