#!/usr/bin/env node
/**
 * hdr-sync: Reads all HDR files under the environments/ prefix in R2 and
 * creates or updates the corresponding Asset + Environment records in the
 * database. Sets the first synced environment as default when none exists.
 *
 * Usage:
 *   STORAGE_PROVIDER=r2 node scripts/hdr-sync.js
 *
 * Expected R2 path structures:
 *   environments/{envId}/.../{file}.hdr
 *   environments/{file}.hdr
 */

import "dotenv/config";
import { pathToFileURL } from "node:url";
import prisma from "../src/lib/prisma.js";
import { storageProvider } from "../src/lib/storageProvider.js";
import { resolveAssetForKey } from "../src/lib/assetService.js";
import { environmentIdForKey, environmentNameFromId } from "../src/lib/environmentCatalog.js";

const ENVIRONMENTS_PREFIX = "environments/";

async function run() {
  if (storageProvider.name !== "r2") {
    throw new Error("hdr-sync requires STORAGE_PROVIDER=r2. Set the env var and retry.");
  }

  console.log(`Listing objects under "${ENVIRONMENTS_PREFIX}" in R2...`);
  const objects = await storageProvider.listObjects(ENVIRONMENTS_PREFIX);
  const hdrObjects = objects.filter((o) => o.key.toLowerCase().endsWith(".hdr"));

  if (hdrObjects.length === 0) {
    console.log("No HDR files found under environments/ prefix. Nothing to sync.");
    return;
  }

  console.log(`Found ${hdrObjects.length} HDR file(s):`);
  for (const obj of hdrObjects) {
    const mb = (obj.size / 1024 / 1024).toFixed(2);
    console.log(`  ${obj.key} (${mb} MB)`);
  }

  let synced = 0;
  let firstReadyEnvId = null;

  for (const obj of hdrObjects) {
    const envId = environmentIdForKey(obj.key);
    if (!envId) {
      console.warn(`  Skipping unexpected path: ${obj.key}`);
      continue;
    }
    console.log(`\nSyncing environment: ${envId}`);
    console.log(`  Key: ${obj.key}`);

    const asset = await resolveAssetForKey(obj.key, "HDR", prisma);
    console.log(`  Asset ${asset.id} → ${asset.status}`);

    if (asset.status !== "READY") {
      console.warn(`  Skipping ${envId}: asset is ${asset.status}`);
      continue;
    }

    const existingEnv = await prisma.environment.findUnique({ where: { id: envId } });
    const envName = environmentNameFromId(envId);

    if (existingEnv) {
      await prisma.environment.update({
        where: { id: envId },
        data: {
          hdrUrl: obj.key,
          hdrAssetId: asset.id,
        },
      });
      console.log(`  Updated environment "${envId}"`);
    } else {
      await prisma.environment.create({
        data: {
          id: envId,
          name: envName,
          hdrUrl: obj.key,
          hdrAssetId: asset.id,
          ambientIntensity: 0.8,
          directionalIntensity: 1.2,
          directionalPosition: [4, 6, 4],
          isDefault: false,
        },
      });
      console.log(`  Created environment "${envId}"`);
    }

    if (firstReadyEnvId === null) firstReadyEnvId = envId;
    synced++;
  }

  const hasDefault = await prisma.environment.findFirst({ where: { isDefault: true } });
  if (!hasDefault && firstReadyEnvId) {
    await prisma.$transaction(async (tx) => {
      await tx.environment.updateMany({ data: { isDefault: false } });
      await tx.environment.update({ where: { id: firstReadyEnvId }, data: { isDefault: true, status: "PUBLIC" } });
    });
    console.log(`\nSet "${firstReadyEnvId}" as default environment`);
  } else if (hasDefault) {
    if (hasDefault.status !== "PUBLIC") {
      await prisma.environment.update({ where: { id: hasDefault.id }, data: { status: "PUBLIC" } });
    }
    console.log(`\nDefault environment: "${hasDefault.id}" (unchanged)`);
  }

  console.log(`\nSync complete: ${synced} environment(s) processed`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
    .catch((err) => {
      console.error("hdr-sync failed:", err.message ?? err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
