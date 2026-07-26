#!/usr/bin/env node
// Read-only, dry-run content inventory for OPS-003. Classifies every
// PUBLISHED Product/Showroom as a keep/rename/unpublish/remove candidate
// using name/slug heuristics and publish-completeness checks (thumbnail,
// description). This never mutates data — it only prints a report for human
// review. An approved candidate list and a separate cleanup script (with its
// own dry-run) are required before any actual rename/unpublish/removal, per
// the spec's "no direct ad hoc SQL" and "exact approved candidate list"
// requirements.
import { pathToFileURL } from "node:url";

const SUPPORTED_ENVIRONMENTS = new Set(["local", "staging", "production"]);
// Heuristic only — a human reviews every candidate before any action.
const PLACEHOLDER_NAME_PATTERN = /\b(test|demo|sample|temp|tmp|wip|placeholder|lorem|todo|delete\s*me|xxx)\b/i;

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

export async function runProductionContentAudit(prisma) {
  const [products, showrooms] = await Promise.all([
    prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        status: true,
        thumbnailAssetId: true,
        modelAssetId: true,
        publishedAt: true,
      },
    }),
    prisma.showroom.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        status: true,
        thumbnailAssetId: true,
        publishedAt: true,
        _count: { select: { placements: true } },
      },
    }),
  ]);

  const productCandidates = products.map((product) => classify("Product", product, {
    hasDependency: Boolean(product.modelAssetId),
    dependencyLabel: "model asset",
  }));
  const showroomCandidates = showrooms.map((showroom) => classify("Showroom", showroom, {
    hasDependency: showroom._count.placements > 0,
    dependencyLabel: "placement",
  }));

  const all = [...productCandidates, ...showroomCandidates];
  return {
    productsAudited: products.length,
    showroomsAudited: showrooms.length,
    summary: {
      keep: all.filter((c) => c.candidate === "keep").length,
      rename: all.filter((c) => c.candidate === "rename").length,
      unpublish: all.filter((c) => c.candidate === "unpublish").length,
      remove: all.filter((c) => c.candidate === "remove").length,
    },
    candidates: all.filter((c) => c.candidate !== "keep"),
  };
}

function classify(targetType, record, { hasDependency, dependencyLabel }) {
  const reasons = [];
  const name = String(record.name ?? "").trim();
  const looksLikePlaceholder = PLACEHOLDER_NAME_PATTERN.test(name) || PLACEHOLDER_NAME_PATTERN.test(record.slug ?? "");
  const isPublished = record.status === "PUBLISHED";

  if (!name) reasons.push("MISSING_NAME");
  if (looksLikePlaceholder) reasons.push("PLACEHOLDER_LOOKING_NAME");
  if (isPublished && !record.thumbnailAssetId) reasons.push("PUBLISHED_WITHOUT_THUMBNAIL");
  if (isPublished && !hasDependency) reasons.push(`PUBLISHED_WITHOUT_${dependencyLabel.toUpperCase().replace(/\s+/g, "_")}`);
  if (isPublished && !String(record.description ?? "").trim()) reasons.push("PUBLISHED_WITHOUT_DESCRIPTION");

  let candidate = "keep";
  if (reasons.includes(`PUBLISHED_WITHOUT_${dependencyLabel.toUpperCase().replace(/\s+/g, "_")}`) || reasons.includes("MISSING_NAME")) {
    candidate = "remove"; // structurally broken — cannot render for a visitor
  } else if (isPublished && (looksLikePlaceholder || reasons.includes("PUBLISHED_WITHOUT_THUMBNAIL"))) {
    candidate = "unpublish"; // renders, but looks unfinished/internal to a visitor
  } else if (looksLikePlaceholder) {
    candidate = "rename"; // not public yet, but name should not ship as-is
  }

  return {
    candidate,
    targetType,
    targetId: record.id,
    name: record.name,
    slug: record.slug,
    status: record.status,
    reasons,
  };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseAuditArgs(argv);
  const { default: prisma } = await import("../src/lib/prisma.js");
  try {
    const report = await runProductionContentAudit(prisma);
    process.stdout.write(`${JSON.stringify({ environment: options.environment, dryRun: true, ...report }, null, 2)}\n`);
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
