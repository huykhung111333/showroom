#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { parseAssetAvailabilityAuditArgs } from "../src/lib/assetAvailabilityAuditArgs.js";
import { verifyPublicAsset } from "../src/lib/assetPublicVerifier.js";
import { storageProvider, storageConfig } from "../src/lib/storageProvider.js";

const options = parseAssetAvailabilityAuditArgs(process.argv.slice(2));

try {
  const assets = await prisma.asset.findMany({
    where: {
      ...(options.after ? { id: { gt: options.after } } : {}),
      ...(options.kind ? { kind: options.kind } : {}),
      ...(options.status ? { status: options.status } : {}),
    },
    orderBy: { id: "asc" },
    take: options.limit,
    select: { id: true, key: true, kind: true, status: true, sizeBytes: true, mimeType: true, publicAvailability: true },
  });
  const findings = [];
  for (const asset of assets) {
    const result = await verifyPublicAsset(asset, {
      resolvePublicUrl: storageProvider.resolvePublicUrl,
      timeoutMs: storageConfig.publicVerification.timeoutMs,
    });
    findings.push({ id: asset.id, key: asset.key, kind: asset.kind, storageStatus: asset.status, previousAvailability: asset.publicAvailability, publicAvailability: result.availability, error: result.error?.code ?? null });
    if (options.apply) await prisma.asset.update({ where: { id: asset.id }, data: { publicAvailability: result.availability, lastPublicVerifiedAt: new Date(), publicEtag: result.etag, publicVerificationError: result.error } });
  }
  const counts = findings.reduce((summary, finding) => ({ ...summary, [finding.publicAvailability]: (summary[finding.publicAvailability] ?? 0) + 1 }), {});
  process.stdout.write(`${JSON.stringify({ mode: options.apply ? "apply" : "report", count: findings.length, counts, nextCursor: assets.at(-1)?.id ?? null, findings }, null, 2)}\n`);
} finally {
  await prisma.$disconnect();
}
