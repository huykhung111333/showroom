#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { verifyPublicAsset } from "../src/lib/assetPublicVerifier.js";
import { storageProvider } from "../src/lib/storageProvider.js";

const apply = process.argv.includes("--apply");
const after = process.argv.find((value) => value.startsWith("--after="))?.slice(8) ?? null;
const limit = Math.min(Math.max(Number(process.argv.find((value) => value.startsWith("--limit="))?.slice(8) ?? 100), 1), 500);

const assets = await prisma.asset.findMany({
  where: after ? { id: { gt: after } } : undefined,
  orderBy: { id: "asc" }, take: limit,
  select: { id: true, key: true, kind: true, status: true, sizeBytes: true, mimeType: true, publicAvailability: true },
});
const findings = [];
for (const asset of assets) {
  const result = await verifyPublicAsset(asset, { resolvePublicUrl: storageProvider.resolvePublicUrl });
  const finding = { id: asset.id, key: asset.key, kind: asset.kind, storageStatus: asset.status, publicAvailability: result.availability, error: result.error?.code ?? null };
  findings.push(finding);
  if (apply) await prisma.asset.update({ where: { id: asset.id }, data: { publicAvailability: result.availability, lastPublicVerifiedAt: new Date(), publicEtag: result.etag, publicVerificationError: result.error } });
}
process.stdout.write(`${JSON.stringify({ mode: apply ? "apply" : "report", count: findings.length, nextCursor: assets.at(-1)?.id ?? null, findings }, null, 2)}\n`);
await prisma.$disconnect();
