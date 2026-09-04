import { pathToFileURL } from "node:url";

const SUPPORTED_ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parseQueueReportArgs(argv) {
  const inlineEnvironment = argv.find((item) => item.startsWith("--environment="))?.split("=")[1];
  const environmentIndex = argv.indexOf("--environment");
  const environment = inlineEnvironment ?? (environmentIndex >= 0 ? argv[environmentIndex + 1] : null);
  const allowProductionRead = argv.includes("--allow-production-read");

  if (!SUPPORTED_ENVIRONMENTS.has(environment)) {
    throw new Error("Pass --environment local|staging|production explicitly");
  }
  if (environment === "production" && !allowProductionRead) {
    throw new Error("Production report requires --allow-production-read");
  }
  return { environment, allowProductionRead };
}

// P3: queue depth and oldest-job age, exposed for monitoring (feeds
// O3/OPS-002). No authored content or PII — just AssetPreviewJob's own
// status/timestamp columns.
export async function runPreviewQueueReport(prisma, now = new Date()) {
  const asset = await collectJobMetrics(prisma.assetPreviewJob, now);
  const showroom = prisma.showroomPreviewJob ? await collectJobMetrics(prisma.showroomPreviewJob, now) : null;
  return showroom ? { ...asset, showroom } : asset;
}

async function collectJobMetrics(jobModel, now) {
  const [pendingCount, processingCount, oldestPending, failedLastHour] = await Promise.all([
    jobModel.count({ where: { status: "PENDING" } }),
    jobModel.count({ where: { status: "PROCESSING" } }),
    jobModel.findFirst({
      where: { status: "PENDING" },
      orderBy: { requestedAt: "asc" },
      select: { id: true, requestedAt: true },
    }),
    jobModel.count({
      where: { status: "FAILED", completedAt: { gte: new Date(now.getTime() - 60 * 60_000) } },
    }),
  ]);
  return {
    queueDepth: pendingCount,
    processingCount,
    oldestPendingJobId: oldestPending?.id ?? null,
    oldestPendingJobAgeMs: oldestPending ? now.getTime() - oldestPending.requestedAt.getTime() : 0,
    failedLastHour,
  };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseQueueReportArgs(argv);
  const { default: prisma } = await import("../src/lib/prisma.js");
  try {
    const report = await runPreviewQueueReport(prisma);
    process.stdout.write(`${JSON.stringify({ environment: options.environment, ...report }, null, 2)}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
