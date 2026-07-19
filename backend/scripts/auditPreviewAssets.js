#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { storageProvider } from "../src/lib/storageProvider.js";

async function main() {
  const jobs = await prisma.assetPreviewJob.findMany({
    where: { status: "READY", outputImageAssetId: { not: null } },
    orderBy: { completedAt: "desc" },
    include: {
      sourceAsset: { select: { id: true, key: true, kind: true } },
      outputImageAsset: { select: { id: true, key: true, kind: true, status: true, mimeType: true } },
    },
  });

  const findings = [];
  for (const job of jobs) {
    const preview = job.outputImageAsset;
    if (!preview) {
      findings.push(finding(job, "MISSING_ASSET_ROW"));
      continue;
    }
    if (preview.kind !== "IMAGE") findings.push(finding(job, "INVALID_ASSET_KIND", preview));
    if (preview.status !== "READY") findings.push(finding(job, "ASSET_NOT_READY", preview));
    try {
      const inspected = await storageProvider.inspect(preview.key);
      if (!String(inspected.mimeType ?? "").startsWith("image/")) {
        findings.push(finding(job, "INVALID_CONTENT_TYPE", preview, inspected.mimeType));
      }
    } catch (error) {
      findings.push(finding(job, "OBJECT_UNAVAILABLE", preview, error?.name ?? "StorageError"));
    }
  }

  process.stdout.write(`${JSON.stringify({ audited: jobs.length, findings }, null, 2)}\n`);
  if (findings.length > 0) process.exitCode = 2;
}

function finding(job, code, preview = null, detail = null) {
  return {
    code,
    jobId: job.id,
    sourceAssetId: job.sourceAsset?.id ?? null,
    sourceKey: job.sourceAsset?.key ?? null,
    previewAssetId: preview?.id ?? job.outputImageAssetId ?? null,
    previewKey: preview?.key ?? null,
    ...(detail ? { detail } : {}),
  };
}

main()
  .catch((error) => {
    console.error("preview asset audit failed", { name: error?.name ?? "Error" });
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
