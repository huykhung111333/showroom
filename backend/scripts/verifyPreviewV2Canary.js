#!/usr/bin/env node
import "dotenv/config";
import { pathToFileURL } from "node:url";

const ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parsePreviewV2CanaryArgs(argv) {
  const inlineEnvironment = argv.find((value) => value.startsWith("--environment="))?.slice("--environment=".length);
  const environmentIndex = argv.indexOf("--environment");
  const environment = inlineEnvironment ?? (environmentIndex >= 0 ? argv[environmentIndex + 1] : null);
  if (!ENVIRONMENTS.has(environment)) throw new Error("Pass --environment local|staging|production explicitly");
  if (environment === "production" && !argv.includes("--allow-production-read")) {
    throw new Error("Production canary verification requires --allow-production-read");
  }
  const maxAgeSeconds = Number(argv.find((value) => value.startsWith("--max-age-seconds="))?.slice("--max-age-seconds=".length) ?? 45);
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 1 || maxAgeSeconds > 300) {
    throw new Error("Canary max age must be 1..300 seconds");
  }
  return { environment, maxAgeMs: maxAgeSeconds * 1_000 };
}

export function evaluatePreviewV2Canary({ health, queueInstalled, audit }) {
  const failures = [];
  if (!queueInstalled) failures.push("PG_BOSS_QUEUE_UNAVAILABLE");
  if (health?.status !== "HEALTHY") failures.push(`ASSET_V2_HEARTBEAT_${health?.status ?? "MISSING"}`);
  if ((audit?.findings?.length ?? 0) > 0) failures.push("PREVIEW_AUDIT_FINDINGS");
  return {
    ready: failures.length === 0,
    failures,
    audited: audit?.audited ?? 0,
    findings: audit?.findings?.length ?? 0,
    heartbeatAgeMs: health?.ageMs ?? null,
  };
}

export async function runPreviewV2Canary(options, dependencies) {
  const {
    prisma,
    getPreviewBoss,
    stopPreviewBoss,
    getPreviewWorkerHealth,
    auditPreviewAssets,
    runPreviewQueueReport,
  } = dependencies;
  const boss = await getPreviewBoss();
  try {
    const [queueInstalled, health, audit, queue] = await Promise.all([
      boss.isInstalled(),
      getPreviewWorkerHealth({ workerKind: "ASSET_V2", maxAgeMs: options.maxAgeMs, client: prisma }),
      auditPreviewAssets({ prisma }),
      runPreviewQueueReport(prisma),
    ]);
    const summary = evaluatePreviewV2Canary({ health, queueInstalled, audit });
    return {
      environment: options.environment,
      ...summary,
      queue: {
        queueDepth: queue.queueDepth,
        processingCount: queue.processingCount,
        oldestPendingJobAgeMs: queue.oldestPendingJobAgeMs,
        failedLastHour: queue.failedLastHour,
      },
      findingCodes: [...new Set(audit.findings.map((finding) => finding.code))].sort(),
    };
  } finally {
    await stopPreviewBoss();
  }
}

export async function main(argv = process.argv.slice(2)) {
  const options = parsePreviewV2CanaryArgs(argv);
  const [
    { default: prisma },
    { getPreviewBoss, stopPreviewBoss },
    { getPreviewWorkerHealth },
    { auditPreviewAssets },
    { runPreviewQueueReport },
  ] = await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/previewQueue.js"),
    import("../src/lib/previewWorkerHeartbeat.js"),
    import("./auditPreviewAssets.js"),
    import("./reportPreviewQueue.js"),
  ]);
  try {
    const result = await runPreviewV2Canary(options, {
      prisma,
      getPreviewBoss,
      stopPreviewBoss,
      getPreviewWorkerHealth,
      auditPreviewAssets,
      runPreviewQueueReport,
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.ready) process.exitCode = 2;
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
