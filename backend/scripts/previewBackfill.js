#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { backfillPrimaryPreviewJobs, PREVIEW_BACKFILL_LIMIT_MAX } from "../src/lib/assetPreviewService.js";
import { stopPreviewBoss } from "../src/lib/previewQueue.js";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = await backfillPrimaryPreviewJobs({
    kind: args.kind ?? null,
    limit: args.limit ?? 50,
    onlyMissing: args.onlyMissing,
  }, prisma);
  console.log(
    `Queued ${result.queued} preview job(s); skipped ${result.skipped} `
    + `(${result.skippedMissingFingerprint ?? 0} missing source fingerprint); limit ${result.limit}.`,
  );
}

function parseArgs(argv) {
  const values = { onlyMissing: true };
  for (const token of argv) {
    if (token.startsWith("--kind=")) values.kind = token.slice("--kind=".length).toUpperCase();
    if (token.startsWith("--limit=")) values.limit = Math.max(1, Math.min(Number(token.slice("--limit=".length)) || 50, PREVIEW_BACKFILL_LIMIT_MAX));
    if (token === "--include-existing") values.onlyMissing = false;
  }
  return values;
}

main()
  .catch((error) => {
    console.error("previewBackfill failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await stopPreviewBoss();
    await prisma.$disconnect();
  });
