#!/usr/bin/env node
import "dotenv/config";
import { fileURLToPath } from "node:url";
import prisma from "../src/lib/prisma.js";
import { storageConfig, storageProvider } from "../src/lib/storageProvider.js";

const PREVIEWABLE_KINDS = ["MODEL", "HDR"];
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

export function parsePreviewFingerprintBackfillOptions(argv) {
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

export async function backfillPreviewSourceFingerprints(options, dependencies = {}) {
  const client = dependencies.prisma ?? prisma;
  const storage = dependencies.storage ?? storageProvider;
  const assets = await client.asset.findMany({
    where: {
      kind: { in: PREVIEWABLE_KINDS },
      status: "READY",
      contentSha256: null,
      ...(options.assetId ? { id: options.assetId } : {}),
      ...(options.afterId ? { id: { gt: options.afterId } } : {}),
    },
    orderBy: { id: "asc" },
    take: options.limit,
  });

  const report = {
    mode: options.execute ? "execute" : "dry-run",
    scanned: assets.length,
    wouldHash: 0,
    hashed: 0,
    skipped: 0,
    errors: [],
  };
  for (const source of assets) {
    try {
      if (!options.execute) {
        report.wouldHash += 1;
        continue;
      }
      const hashed = await storage.hashObject(source.key, {
        maxBytes: storageConfig.maxBytesByKind[source.kind],
        expectedSizeBytes: Number(source.sizeBytes),
      });
      if (!SHA256_PATTERN.test(hashed?.sha256 ?? "")) throw new Error("INVALID_CONTENT_SHA256");
      const updated = await client.asset.updateMany({
        where: {
          id: source.id,
          key: source.key,
          sizeBytes: source.sizeBytes,
          status: "READY",
          contentSha256: null,
        },
        data: { contentSha256: hashed.sha256 },
      });
      if (updated.count !== 1) throw new Error("SOURCE_CHANGED_DURING_HASH_BACKFILL");
      report.hashed += 1;
    } catch (error) {
      report.skipped += 1;
      report.errors.push({
        assetId: source.id,
        code: String(error?.code ?? error?.message ?? "BACKFILL_FAILED").slice(0, 120),
      });
    }
  }
  return report;
}

async function main() {
  const options = parsePreviewFingerprintBackfillOptions(process.argv.slice(2));
  console.log(JSON.stringify(await backfillPreviewSourceFingerprints(options)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
}
