#!/usr/bin/env node
// Read-only audit for QUA-001: finds missing/duplicate ids in the scene
// collections publish validation now rejects (ShowroomPlacement/waypoint,
// Product hotspot/tour-step/color/material), across every Showroom/Product's
// draft AND published config snapshot. No database or storage mutation —
// matches the same read-only-first pattern as auditPreviewAssets.js. Findings
// here predate the publish-time gate, so an existing duplicate could still be
// live in a PUBLISHED snapshot; repair requires a separate approved pass.
import "dotenv/config";
import prisma from "../src/lib/prisma.js";

async function main() {
  const findings = [];

  const showrooms = await prisma.showroom.findMany({
    select: {
      id: true,
      slug: true,
      status: true,
      draft: { select: { configSnapshot: true } },
      publishedConfig: { select: { configSnapshot: true } },
    },
  });
  let showroomConfigsAudited = 0;
  for (const showroom of showrooms) {
    for (const [source, snapshot] of configSources(showroom)) {
      showroomConfigsAudited += 1;
      findings.push(...auditIdCollection(
        Array.isArray(snapshot?.placements) ? snapshot.placements : [],
        (p) => p?.id ?? p?.localId,
        { targetType: "Showroom", targetId: showroom.id, slug: showroom.slug, source, collection: "placements" },
      ));
      const waypoints = snapshot?.roomConfig?.navigation?.waypoints;
      findings.push(...auditIdCollection(
        Array.isArray(waypoints) ? waypoints : [],
        (w) => w?.id,
        { targetType: "Showroom", targetId: showroom.id, slug: showroom.slug, source, collection: "waypoints" },
      ));
    }
  }

  const products = await prisma.product.findMany({
    select: {
      id: true,
      slug: true,
      status: true,
      draft: { select: { configSnapshot: true } },
      publishedConfig: { select: { configSnapshot: true } },
    },
  });
  let productConfigsAudited = 0;
  for (const product of products) {
    for (const [source, snapshot] of configSources(product)) {
      productConfigsAudited += 1;
      findings.push(...auditIdCollection(
        Array.isArray(snapshot?.hotspots) ? snapshot.hotspots : [],
        (h) => h?.localId,
        { targetType: "Product", targetId: product.id, slug: product.slug, source, collection: "hotspots" },
      ));
      findings.push(...auditIdCollection(
        Array.isArray(snapshot?.tour?.steps) ? snapshot.tour.steps : [],
        (s) => s?.localId,
        { targetType: "Product", targetId: product.id, slug: product.slug, source, collection: "tourSteps" },
      ));
      findings.push(...auditIdCollection(
        Array.isArray(snapshot?.colors) ? snapshot.colors : [],
        (c) => c?.id,
        { targetType: "Product", targetId: product.id, slug: product.slug, source, collection: "colors" },
      ));
      findings.push(...auditIdCollection(
        Array.isArray(snapshot?.materials) ? snapshot.materials : [],
        (m) => m?.id,
        { targetType: "Product", targetId: product.id, slug: product.slug, source, collection: "materials" },
      ));
    }
  }

  process.stdout.write(`${JSON.stringify({
    showroomsAudited: showrooms.length,
    showroomConfigsAudited,
    productsAudited: products.length,
    productConfigsAudited,
    findings,
  }, null, 2)}\n`);
  if (findings.length > 0) process.exitCode = 2;
}

function configSources(record) {
  const sources = [];
  if (record.draft?.configSnapshot) sources.push(["draft", record.draft.configSnapshot]);
  if (record.publishedConfig?.configSnapshot) sources.push(["published", record.publishedConfig.configSnapshot]);
  return sources;
}

function auditIdCollection(items, getId, context) {
  const findings = [];
  const seen = new Map(); // id -> first index seen
  items.forEach((item, index) => {
    const id = getId(item);
    if (!id) {
      findings.push({ code: "MISSING_ID", index, ...context });
      return;
    }
    if (seen.has(id)) {
      findings.push({ code: "DUPLICATE_ID", index, firstIndex: seen.get(id), id, ...context });
    } else {
      seen.set(id, index);
    }
  });
  return findings;
}

main()
  .catch((error) => {
    console.error("scene identity audit failed", { name: error?.name ?? "Error" });
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
