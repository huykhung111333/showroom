import prisma from "./prisma.js";

// Count-only runtime-path analytics for the Guided Tour migration (G2, Phase
// 5). Mirrors hotspotClicks.js exactly: no IP, user agent, or per-view
// timestamp is ever stored — just an aggregate counter per (product, mode).
const TOUR_RUNTIME_MODES = new Set(["new", "legacy-adapter", "legacy"]);

export function isValidTourRuntimeMode(value) {
  return typeof value === "string" && TOUR_RUNTIME_MODES.has(value);
}

export async function recordTourRuntimeMode(productId, mode, client = prisma) {
  await client.tourRuntimeModeCount.upsert({
    where: { productId_mode: { productId, mode } },
    create: { productId, mode, count: 1 },
    update: { count: { increment: 1 } },
  });
}

export async function getTourRuntimeModeCounts(productId, client = prisma) {
  const rows = await client.tourRuntimeModeCount.findMany({ where: { productId } });
  return Object.fromEntries(rows.map((row) => [row.mode, row.count]));
}
