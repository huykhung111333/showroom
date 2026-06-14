#!/usr/bin/env node
/**
 * verifyAssetSizes.js
 *
 * Lists all READY assets from the database with their sizes, flagging those
 * that exceed recommended thresholds.
 *
 * Thresholds:
 *   HDR   > 8 MB  → should be downscaled to 2K resolution
 *   MODEL > 10 MB → should be optimized with gltf-transform
 *   IMAGE > 5 MB  → should be resized/compressed
 *
 * Usage:
 *   node scripts/verifyAssetSizes.js
 *   STORAGE_PROVIDER=r2 node scripts/verifyAssetSizes.js
 */
import "dotenv/config";

const [{ default: prisma }] = await Promise.all([import("../src/lib/prisma.js")]);

const THRESHOLDS_MB = { HDR: 8, MODEL: 10, IMAGE: 5 };

function toMb(bytes) {
  return (bytes / 1024 / 1024).toFixed(2);
}

function flag(kind, bytes) {
  const threshold = THRESHOLDS_MB[kind];
  if (!threshold) return "";
  return bytes / 1024 / 1024 > threshold ? `⚠  > ${threshold} MB` : "";
}

const assets = await prisma.asset.findMany({
  where: { status: "READY" },
  orderBy: [{ kind: "asc" }, { sizeBytes: "desc" }],
  select: { id: true, kind: true, key: true, filename: true, sizeBytes: true, status: true },
});

if (assets.length === 0) {
  console.log("No READY assets found in the database.");
  await prisma.$disconnect();
  process.exit(0);
}

const flagged = assets.filter((a) => {
  const threshold = THRESHOLDS_MB[a.kind];
  return threshold && a.sizeBytes != null && a.sizeBytes / 1024 / 1024 > threshold;
});

console.log(`\nAsset size report — ${assets.length} READY asset(s)\n`);
console.log(
  ["ID".padEnd(30), "KIND".padEnd(8), "SIZE (MB)".padEnd(12), "FLAG".padEnd(16), "KEY"].join(" | "),
);
console.log("─".repeat(100));

for (const asset of assets) {
  const sizeStr = asset.sizeBytes != null ? toMb(asset.sizeBytes) : "unknown";
  const flagStr = asset.sizeBytes != null ? flag(asset.kind, asset.sizeBytes) : "";
  console.log(
    [
      asset.id.padEnd(30),
      asset.kind.padEnd(8),
      sizeStr.padEnd(12),
      flagStr.padEnd(16),
      asset.key,
    ].join(" | "),
  );
}

console.log("\n─".repeat(100));
if (flagged.length > 0) {
  console.log(`\n⚠  ${flagged.length} asset(s) exceed size thresholds:`);
  for (const a of flagged) {
    console.log(`   ${a.kind} ${a.key} — ${toMb(a.sizeBytes)} MB (threshold: ${THRESHOLDS_MB[a.kind]} MB)`);
  }
  console.log(
    "\nRun: node scripts/optimizeAssets.js --dry-run   to preview optimization plan\n",
  );
} else {
  console.log("\n✓ All assets are within size thresholds.\n");
}

await prisma.$disconnect();
