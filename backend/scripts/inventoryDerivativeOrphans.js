#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { scanStoragePrefix } from "../src/lib/assetStorageInventory.js";
import { storageProvider } from "../src/lib/storageProvider.js";

const scan = await scanStoragePrefix({ provider: storageProvider, prefix: "models/derived/" });
const rows = await prisma.asset.findMany({
  where: { key: { startsWith: "models/derived/" } },
  select: { key: true, derivativeJobId: true, status: true },
});
const byKey = new Map(rows.map((row) => [row.key, row]));
const findings = scan.objects.flatMap((object) => {
  const row = byKey.get(object.key);
  if (row?.derivativeJobId) return [];
  return [{ key: object.key, sizeBytes: object.size, code: row ? "MISSING_JOB_PROVENANCE" : "MISSING_DATABASE_ROW", deletionBlocked: true }];
});
console.log(JSON.stringify({
  generatedAt: new Date().toISOString(),
  complete: scan.complete,
  incompleteReason: scan.incompleteReason,
  scannedObjects: scan.objects.length,
  findings,
  policy: "inventory-only; automatic deletion is forbidden",
}));
await prisma.$disconnect();
