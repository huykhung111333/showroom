import prisma from "../src/lib/prisma.js";

const USED_TRANSACTION_RETENTION_MS = 24 * 60 * 60 * 1000;
const execute = process.argv.includes("--execute");
const confirmed = process.argv.includes("--confirm-delete");

if (execute && !confirmed) {
  throw new Error("Refusing to delete OAuth transactions without --confirm-delete");
}

const now = new Date();
const usedBefore = new Date(now.getTime() - USED_TRANSACTION_RETENTION_MS);
const where = {
  OR: [
    { expiresAt: { lte: now } },
    { usedAt: { not: null, lte: usedBefore } },
  ],
};
const count = await prisma.oAuthTransaction.count({ where });

if (!execute) {
  console.log(JSON.stringify({ mode: "dry-run", removableTransactions: count, checkedAt: now.toISOString() }));
  await prisma.$disconnect();
  process.exit(0);
}

const result = await prisma.oAuthTransaction.deleteMany({ where });
console.log(JSON.stringify({ mode: "execute", deletedTransactions: result.count, checkedAt: now.toISOString() }));
await prisma.$disconnect();
