#!/usr/bin/env node
import "dotenv/config";
import { pathToFileURL } from "node:url";

let runtimePrisma = null;

export function parsePreviewCleanupOptions(argv) {
  const execute = argv.includes("--execute");
  const confirm = argv.includes("--confirm");
  if (!execute) return { dryRun: true };
  if (!confirm) throw new Error("Preview cleanup apply requires --execute --confirm");
  return { dryRun: false };
}

export async function main(argv = process.argv.slice(2)) {
  const { dryRun } = parsePreviewCleanupOptions(argv);
  const [{ default: prisma }, { storageProvider }, { runPreviewCleanup }] = await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/storageProvider.js"),
    import("../src/lib/previewCleanupQuery.js"),
  ]);
  runtimePrisma = prisma;
  const result = await runPreviewCleanup({ prisma, storageProvider, dryRun });
  console.log(JSON.stringify(result));
  console.log(`${dryRun ? "Would delete" : "Deleted"} ${dryRun ? result.candidateAssetIds.length : result.deleted} orphan preview image asset(s).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((error) => {
      console.error("previewCleanup failed:", error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await runtimePrisma?.$disconnect();
    });
}
