import { pathToFileURL } from "node:url";

const SUPPORTED_ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parseReportArgs(argv) {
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

// Count-only, no-PII by construction (see tourRuntimeModeCounts.js): the
// TourRuntimeModeCount table has no columns beyond productId/mode/count, so
// there is nothing here to redact before printing, unlike the guided-tour
// migration audit (which walks raw authored configSnapshot content).
export async function runTourRuntimeModeReport(prisma) {
  const rows = await prisma.tourRuntimeModeCount.groupBy({
    by: ["mode"],
    _sum: { count: true },
  });
  const totals = Object.fromEntries(["new", "legacy-adapter", "legacy"].map((mode) => [mode, 0]));
  for (const row of rows) totals[row.mode] = row._sum.count ?? 0;

  const perProduct = await prisma.product.findMany({
    where: { tourRuntimeModeCounts: { some: {} } },
    select: { id: true, name: true, tourRuntimeModeCounts: { select: { mode: true, count: true } } },
    orderBy: { id: "asc" },
  });

  return {
    totals,
    observedLegacyUsage: totals.legacy > 0 || totals["legacy-adapter"] > 0,
    products: perProduct.map((product) => ({
      productId: product.id,
      name: product.name,
      counts: Object.fromEntries(product.tourRuntimeModeCounts.map((row) => [row.mode, row.count])),
    })),
  };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseReportArgs(argv);
  const { default: prisma } = await import("../src/lib/prisma.js");
  try {
    const report = await runTourRuntimeModeReport(prisma);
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
