#!/usr/bin/env node
import "dotenv/config";
import { pathToFileURL } from "node:url";

const WORKER_KINDS = new Set(["ASSET_V2", "SHOWROOM"]);

export function parsePreviewWorkerHealthCheckOptions(argv) {
  const workerKind = argv.find((value) => value.startsWith("--worker="))?.slice("--worker=".length);
  const maxAgeSeconds = Number(argv.find((value) => value.startsWith("--max-age-seconds="))?.slice("--max-age-seconds=".length) ?? 45);
  if (!WORKER_KINDS.has(workerKind)) throw new Error("Preview worker health check requires --worker=ASSET_V2|SHOWROOM");
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 1 || maxAgeSeconds > 300) {
    throw new Error("Preview worker health check max age must be 1..300 seconds");
  }
  return { workerKind, maxAgeMs: maxAgeSeconds * 1000 };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parsePreviewWorkerHealthCheckOptions(argv);
  const [{ default: prisma }, { getPreviewWorkerHealth }] = await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/previewWorkerHeartbeat.js"),
  ]);
  try {
    const health = await getPreviewWorkerHealth({ ...options, client: prisma });
    process.stdout.write(`${JSON.stringify({ workerKind: options.workerKind, ...health })}\n`);
    if (health.status !== "HEALTHY") process.exitCode = 1;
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
