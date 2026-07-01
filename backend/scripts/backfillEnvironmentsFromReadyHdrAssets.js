#!/usr/bin/env node
import "dotenv/config";
import { pathToFileURL } from "node:url";
import prisma from "../src/lib/prisma.js";
import {
  environmentIdForKey,
  environmentNameFromId,
} from "../src/lib/environmentCatalog.js";

const DEFAULT_ENVIRONMENT_VALUES = {
  ambientIntensity: 0.8,
  directionalIntensity: 1.2,
  directionalPosition: [4, 6, 4],
  environmentIntensity: 1,
  backgroundMode: "color",
  backgroundColor: "#f2f0eb",
  backgroundBlurriness: 0.35,
};

export async function run(dependencies = {}) {
  const db = dependencies.prisma ?? prisma;
  const readyAssets = await db.asset.findMany({
    where: { kind: "HDR", status: "READY" },
    orderBy: { key: "asc" },
  });

  if (readyAssets.length === 0) {
    console.log('No READY HDR assets found. Nothing to backfill.');
    return { processed: 0, created: 0, updated: 0, skipped: 0, defaultAssigned: false };
  }

  const environments = await db.environment.findMany({
    select: {
      id: true,
      name: true,
      hdrUrl: true,
      hdrAssetId: true,
      isDefault: true,
    },
  });

  const byAssetId = new Map(environments.filter((item) => item.hdrAssetId).map((item) => [item.hdrAssetId, item]));
  const byHdrUrl = new Map(environments.map((item) => [item.hdrUrl, item]));
  const byId = new Map(environments.map((item) => [item.id, item]));

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const asset of readyAssets) {
    const environmentId = environmentIdForKey(asset.key);
    if (!environmentId) {
      skipped++;
      console.warn(`Skipping "${asset.key}": cannot derive environment id.`);
      continue;
    }

    const existing =
      byAssetId.get(asset.id) ??
      byHdrUrl.get(asset.key) ??
      byId.get(environmentId) ??
      null;
    const derivedName = environmentNameFromId(environmentId);

    if (!existing) {
      const createdEnvironment = await db.environment.create({
        data: {
          id: environmentId,
          name: derivedName,
          hdrUrl: asset.key,
          hdrAssetId: asset.id,
          isDefault: false,
          ...DEFAULT_ENVIRONMENT_VALUES,
        },
        select: {
          id: true,
          name: true,
          hdrUrl: true,
          hdrAssetId: true,
          isDefault: true,
        },
      });
      created++;
      byAssetId.set(asset.id, createdEnvironment);
      byHdrUrl.set(asset.key, createdEnvironment);
      byId.set(environmentId, createdEnvironment);
      console.log(`Created environment "${createdEnvironment.id}" from ${asset.key}`);
      continue;
    }

    if (existing.hdrAssetId === asset.id && existing.hdrUrl === asset.key) {
      console.log(`Unchanged environment "${existing.id}" -> ${asset.key}`);
      continue;
    }

    const updatedEnvironment = await db.environment.update({
      where: { id: existing.id },
      data: {
        hdrUrl: asset.key,
        hdrAssetId: asset.id,
        ...(existing.name?.trim() ? {} : { name: derivedName }),
      },
      select: {
        id: true,
        name: true,
        hdrUrl: true,
        hdrAssetId: true,
        isDefault: true,
      },
    });
    updated++;
    byAssetId.set(asset.id, updatedEnvironment);
    byHdrUrl.set(asset.key, updatedEnvironment);
    byId.set(updatedEnvironment.id, updatedEnvironment);
    console.log(`Updated environment "${updatedEnvironment.id}" -> ${asset.key}`);
  }

  let defaultAssigned = false;
  const hasDefault = await db.environment.findFirst({ where: { isDefault: true }, select: { id: true } });
  if (!hasDefault) {
    const firstEnvironment = await db.environment.findFirst({
      orderBy: { id: "asc" },
      select: { id: true },
    });
    if (firstEnvironment) {
      await db.environment.update({
        where: { id: firstEnvironment.id },
        data: { isDefault: true, status: "PUBLIC" },
      });
      defaultAssigned = true;
      console.log(`Assigned default environment "${firstEnvironment.id}"`);
    }
  }

  console.log(
    `Backfill complete: ${readyAssets.length} asset(s) scanned, ${created} created, ${updated} updated, ${skipped} skipped.`,
  );
  return {
    processed: readyAssets.length,
    created,
    updated,
    skipped,
    defaultAssigned,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
    .catch((error) => {
      console.error("environment backfill failed:", error.message ?? error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
