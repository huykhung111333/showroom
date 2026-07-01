#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { storageProvider } from "../src/lib/storageProvider.js";

async function main() {
  const candidates = await prisma.asset.findMany({
    where: {
      kind: "IMAGE",
      key: { startsWith: "public/previews/" },
      previewOutputJobs: { none: {} },
      productThumbnails: { none: {} },
      showroomTemplateThumbnails: { none: {} },
    },
    include: {
      previewOutputJobs: { select: { id: true } },
      productThumbnails: { select: { id: true } },
      showroomTemplateThumbnails: { select: { id: true } },
    },
  });

  let deleted = 0;
  for (const asset of candidates) {
    if (typeof storageProvider.deleteObject === "function") {
      await storageProvider.deleteObject(asset.key).catch(() => {});
    }
    await prisma.asset.delete({ where: { id: asset.id } });
    deleted += 1;
  }
  console.log(`Deleted ${deleted} orphan preview image asset(s).`);
}

main()
  .catch((error) => {
    console.error("previewCleanup failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
