import prisma from "./prisma.js";

const MAX_HOTSPOT_ID_LENGTH = 120;

// Count-only hotspot click analytics (T4.3). No IP, user agent, or per-click
// timestamp is ever stored — just an aggregate counter per (product, hotspot).
export function isValidHotspotId(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= MAX_HOTSPOT_ID_LENGTH;
}

export async function recordHotspotClick(productId, hotspotId, client = prisma) {
  await client.hotspotClickCount.upsert({
    where: { productId_hotspotId: { productId, hotspotId } },
    create: { productId, hotspotId, count: 1 },
    update: { count: { increment: 1 } },
  });
}

export async function getHotspotClickCounts(productId, client = prisma) {
  const rows = await client.hotspotClickCount.findMany({ where: { productId } });
  return Object.fromEntries(rows.map((row) => [row.hotspotId, row.count]));
}
