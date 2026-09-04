#!/usr/bin/env node
import "dotenv/config";
import { fileURLToPath } from "node:url";
import prisma from "../src/lib/prisma.js";
import { enqueueAssetDerivativeJobs } from "../src/lib/assetDerivativeService.js";
import { storageConfig, storageProvider } from "../src/lib/storageProvider.js";

export function parseBackfillOptions(argv) {
  const value = (name) => argv.find((item) => item.startsWith(`${name}=`))?.slice(name.length + 1);
  const limit = Number(value("--limit") ?? 25);
  if (!Number.isInteger(limit) || limit < 1 || limit > 250) throw new TypeError("--limit must be 1..250");
  return {
    execute: argv.includes("--execute"),
    limit,
    afterId: value("--after-id") || null,
    assetId: value("--asset-id") || null,
  };
}

export async function backfillAssetDerivatives(options, dependencies = {}) {
  const client = dependencies.prisma ?? prisma;
  const storage = dependencies.storage ?? storageProvider;
  const enqueue = dependencies.enqueue ?? enqueueAssetDerivativeJobs;
  const assets = await client.asset.findMany({
    where: {
      kind: "MODEL",
      status: "READY",
      derivativeJobId: null,
      ...(options.assetId ? { id: options.assetId } : {}),
      ...(options.afterId ? { id: { gt: options.afterId } } : {}),
    },
    orderBy: { id: "asc" },
    take: options.limit,
  });
  const report = { mode: options.execute ? "execute" : "dry-run", scanned: assets.length, hashed: 0, enqueuedJobs: 0, skipped: 0, errors: [] };
  for (const source of assets) {
    try {
      if (!options.execute) {
        report.enqueuedJobs += 2;
        continue;
      }
      let asset = source;
      if (!asset.contentSha256) {
        const hashed = await storage.hashObject(asset.key, {
          maxBytes: storageConfig.maxBytesByKind.MODEL,
          expectedSizeBytes: Number(asset.sizeBytes),
        });
        const updated = await client.asset.updateMany({
          where: { id: asset.id, key: asset.key, sizeBytes: asset.sizeBytes, status: "READY", contentSha256: null },
          data: { contentSha256: hashed.sha256 },
        });
        if (updated.count !== 1) throw new Error("SOURCE_CHANGED_DURING_HASH_BACKFILL");
        asset = { ...asset, contentSha256: hashed.sha256 };
        report.hashed += 1;
      }
      const jobs = await enqueue({ sourceAsset: asset, requestedBy: "system:derivative-backfill", client });
      report.enqueuedJobs += jobs.length;
    } catch (error) {
      report.skipped += 1;
      report.errors.push({ assetId: source.id, code: String(error?.code ?? error?.message ?? "BACKFILL_FAILED").slice(0, 120) });
    }
  }
  return report;
}

async function main() {
  const options = parseBackfillOptions(process.argv.slice(2));
  console.log(JSON.stringify(await backfillAssetDerivatives(options)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
}
