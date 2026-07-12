import { pathToFileURL } from "node:url";

import {
  auditGuidedTourConfig,
  summarizeGuidedTourAudit,
} from "../src/lib/guidedTourMigrationAudit.js";

const SUPPORTED_ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parseAuditArgs(argv) {
  const inlineEnvironment = argv.find((item) => item.startsWith("--environment="))?.split("=")[1];
  const environmentIndex = argv.indexOf("--environment");
  const environment = inlineEnvironment ?? (environmentIndex >= 0 ? argv[environmentIndex + 1] : null);
  const allowProductionRead = argv.includes("--allow-production-read");

  if (!SUPPORTED_ENVIRONMENTS.has(environment)) {
    throw new Error("Pass --environment local|staging|production explicitly");
  }
  if (environment === "production" && !allowProductionRead) {
    throw new Error("Production audit requires --allow-production-read");
  }
  return { environment, allowProductionRead };
}

export async function runGuidedTourMigrationAudit(prisma) {
  const products = await prisma.product.findMany({
    orderBy: { id: "asc" },
    select: {
      id: true,
      draft: { select: { configSnapshot: true } },
      publishedConfig: { select: { configSnapshot: true } },
    },
  });
  const results = [];

  for (const product of products) {
    addSnapshotResult(results, product.id, "draft", product.draft?.configSnapshot);
    addSnapshotResult(results, product.id, "published", product.publishedConfig?.configSnapshot);
  }

  return { summary: summarizeGuidedTourAudit(results), results };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseAuditArgs(argv);
  const { default: prisma } = await import("../src/lib/prisma.js");
  try {
    const report = await runGuidedTourMigrationAudit(prisma);
    process.stdout.write(`${JSON.stringify({ environment: options.environment, ...report }, null, 2)}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

function addSnapshotResult(results, productId, source, snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return;
  results.push({ productId, source, ...auditGuidedTourConfig(snapshot) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
