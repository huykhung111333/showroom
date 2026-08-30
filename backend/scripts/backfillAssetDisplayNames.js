import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { missingAssetDisplayName } from "../src/lib/assetDisplayName.js";

const execute = process.argv.includes("--execute");
const production = process.env.TARGET_ENVIRONMENT === "production";

if (!process.env.TARGET_ENVIRONMENT) throw new Error("TARGET_ENVIRONMENT is required");
if (process.env.SHOWROOM_ENVIRONMENT !== process.env.TARGET_ENVIRONMENT) {
  throw new Error("SHOWROOM_ENVIRONMENT must match TARGET_ENVIRONMENT");
}
if (execute && production && (!process.argv.includes("--allow-production-write") || !process.argv.includes("--confirm-production-write"))) {
  throw new Error("Production execution requires --allow-production-write --confirm-production-write");
}

const assets = await prisma.asset.findMany({
  where: { deletedAt: null },
  select: {
    id: true, key: true, kind: true, metadata: true,
    uploadSession: { select: { name: true, filename: true } },
    previewOutputJobs: { take: 1, select: { sourceAsset: { select: { key: true, metadata: true } } } },
    showroomPreviewOutputJobs: { take: 1, select: { showroom: { select: { name: true } } } },
    modelProducts: { take: 1, select: { name: true } },
    hdrEnvironments: { take: 1, select: { name: true } },
  },
  orderBy: { createdAt: "asc" },
  take: 500,
});

const changes = assets
  .filter((asset) => typeof asset.metadata?.name !== "string" || !asset.metadata.name.trim())
  .map((asset) => ({ id: asset.id, name: missingAssetDisplayName(asset) }));
if (execute) {
  await prisma.$transaction(changes.map(({ id, name }) => prisma.asset.update({
    where: { id },
    data: { metadata: { ...(assets.find((asset) => asset.id === id)?.metadata ?? {}), name } },
  })));
}
console.log(JSON.stringify({ mode: execute ? "executed" : "dry-run", scanned: assets.length, renamed: changes.length, names: changes.map(({ name }) => name) }));
await prisma.$disconnect();
