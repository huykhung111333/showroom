#!/usr/bin/env node
import "dotenv/config";
import { pathToFileURL } from "node:url";
import prisma from "../src/lib/prisma.js";
import { storageProvider } from "../src/lib/storageProvider.js";
import { createAssetPreviewRenderProfile, getAssetPreviewCompositionFingerprint } from "../src/lib/assetPreviewComposition.js";
import { getPreviewImageKey, PREVIEW_RENDERER_VERSION } from "../src/lib/assetPreviewService.js";

export async function auditPreviewAssets({ prisma: client = prisma, storageProvider: provider = storageProvider } = {}) {
  const jobs = await client.assetPreviewJob.findMany({
    where: { status: "READY", outputImageAssetId: { not: null } },
    orderBy: { completedAt: "desc" },
    include: {
      sourceAsset: { select: { id: true, key: true, kind: true, contentSha256: true } },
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
    auditV3Composition(job, preview, findings);
    try {
      const inspected = await provider.inspect(preview.key);
      if (!String(inspected.mimeType ?? "").startsWith("image/")) {
        findings.push(finding(job, "INVALID_CONTENT_TYPE", preview, inspected.mimeType));
      }
    } catch (error) {
      findings.push(finding(job, "OBJECT_UNAVAILABLE", preview, error?.name ?? "StorageError"));
    }
  }

  return { audited: jobs.length, findings };
}

function auditV3Composition(job, preview, findings) {
  if (job.rendererVersion !== PREVIEW_RENDERER_VERSION) return;
  try {
    const profile = createAssetPreviewRenderProfile(job.renderProfile);
    const expectedFingerprint = getAssetPreviewCompositionFingerprint(profile);
    if (job.renderFingerprint !== expectedFingerprint) {
      findings.push(finding(job, "PREVIEW_RENDER_FINGERPRINT_MISMATCH", preview));
      return;
    }
    const expectedKey = getPreviewImageKey({
      ...job.sourceAsset,
      rendererVersion: job.rendererVersion,
      renderProfile: profile,
    });
    if (preview.key !== expectedKey) findings.push(finding(job, "PREVIEW_OUTPUT_KEY_MISMATCH", preview));
  } catch {
    findings.push(finding(job, "INVALID_PREVIEW_COMPOSITION", preview));
  }
}

export async function main() {
  const result = await auditPreviewAssets();
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.findings.length > 0) process.exitCode = 2;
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((error) => {
      console.error("preview asset audit failed", { name: error?.name ?? "Error" });
      process.exitCode = 1;
    })
    .finally(async () => prisma.$disconnect());
}
