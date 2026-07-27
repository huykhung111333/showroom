import { pathToFileURL } from "node:url";

import { validateSceneCollectionIds } from "../src/lib/sceneIdentity.js";

const SUPPORTED_ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parseSceneIdentityAuditArgs(argv) {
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

export function auditSceneIdentitySnapshot(targetType, config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) return [];
  if (targetType === "product") {
    return [
      ...validateSceneCollectionIds(config.gallery, collection("gallery", "Gallery item", "GALLERY_ITEM")),
      ...validateSceneCollectionIds(config.hotspots, collection("hotspots", "Hotspot", "HOTSPOT", ["localId"])),
      ...validateSceneCollectionIds(config.tour?.steps, collection("tour.steps", "Tour step", "TOUR_STEP", ["localId"])),
      ...validateSceneCollectionIds(config.colors, collection("colors", "Color", "COLOR")),
      ...validateSceneCollectionIds(config.materials, collection("materials", "Material", "MATERIAL")),
    ];
  }
  return [
    ...validateSceneCollectionIds(config.placements, collection("placements", "Placement", "PLACEMENT", ["id", "localId"])),
    ...validateSceneCollectionIds(config.gallery, collection("gallery", "Gallery item", "GALLERY_ITEM")),
    ...validateSceneCollectionIds(
      config.lightingConfig?.ceilingLights,
      collection("lightingConfig.ceilingLights", "Ceiling light", "CEILING_LIGHT"),
    ),
    ...validateSceneCollectionIds(
      config.roomConfig?.navigation?.waypoints,
      collection("roomConfig.navigation.waypoints", "Waypoint", "WAYPOINT"),
    ),
  ];
}

export async function runSceneIdentityAudit(prisma) {
  const [products, showrooms] = await Promise.all([
    prisma.product.findMany(snapshotQuery()),
    prisma.showroom.findMany(snapshotQuery()),
  ]);
  const results = [];

  for (const product of products) addResourceSnapshots(results, "product", product);
  for (const showroom of showrooms) addResourceSnapshots(results, "showroom", showroom);

  return {
    summary: {
      resourceCount: products.length + showrooms.length,
      snapshotCount: results.length,
      affectedSnapshotCount: results.filter((result) => result.issues.length > 0).length,
      issueCount: results.reduce((total, result) => total + result.issues.length, 0),
    },
    results,
  };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseSceneIdentityAuditArgs(argv);
  const { default: prisma } = await import("../src/lib/prisma.js");
  try {
    const report = await runSceneIdentityAudit(prisma);
    process.stdout.write(`${JSON.stringify({ environment: options.environment, ...report }, null, 2)}\n`);
    if (report.summary.issueCount > 0) process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

function snapshotQuery() {
  return {
    orderBy: { id: "asc" },
    select: {
      id: true,
      draft: { select: { configSnapshot: true } },
      publishedConfig: { select: { configSnapshot: true } },
    },
  };
}

function collection(path, label, codePrefix, idKeys = ["id"]) {
  return { path, label, codePrefix, idKeys };
}

function addResourceSnapshots(results, targetType, resource) {
  addSnapshot(results, targetType, resource.id, "draft", resource.draft?.configSnapshot);
  addSnapshot(results, targetType, resource.id, "published", resource.publishedConfig?.configSnapshot);
}

function addSnapshot(results, targetType, targetId, source, snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return;
  const issues = auditSceneIdentitySnapshot(targetType, snapshot)
    .map(({ code, field, message }) => ({ code, field, message }));
  results.push({ targetType, targetId, source, issues });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
