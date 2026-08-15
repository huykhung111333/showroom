#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";

const now = new Date();
const [jobs, sourceCount, selectedCount, orphanArtifactCount] = await Promise.all([
  prisma.assetDerivativeJob.groupBy({ by: ["tier", "status"], _count: { _all: true }, _min: { requestedAt: true }, _max: { completedAt: true } }),
  prisma.asset.count({ where: { kind: "MODEL", status: "READY", derivativeJobId: null } }),
  prisma.assetDerivativeJob.count({ where: { status: "READY", selectedOutputModelAssetId: { not: null } } }),
  prisma.asset.count({ where: { derivativeJobId: { not: null }, derivativeJob: { selectedOutputModelAssetId: null } } }),
]);

console.log(JSON.stringify({
  generatedAt: now.toISOString(),
  sourceCount,
  selectedCount,
  orphanArtifactCount,
  jobs: jobs.map((row) => ({
    tier: row.tier,
    status: row.status,
    count: row._count._all,
    oldestRequestedAt: row._min.requestedAt,
    latestCompletedAt: row._max.completedAt,
  })),
}));
await prisma.$disconnect();
