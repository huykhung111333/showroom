#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { storageProvider } from "../src/lib/storageProvider.js";
import { runPreviewCleanup } from "../src/lib/previewCleanupQuery.js";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const result = await runPreviewCleanup({ prisma, storageProvider, dryRun });
  console.log(JSON.stringify(result));
  console.log(`${dryRun ? "Would delete" : "Deleted"} ${dryRun ? result.candidateAssetIds.length : result.deleted} orphan preview image asset(s).`);
}

main()
  .catch((error) => {
    console.error("previewCleanup failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
