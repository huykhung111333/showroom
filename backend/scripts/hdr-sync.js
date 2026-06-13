#!/usr/bin/env node
/**
 * hdr-sync: Reads all HDR files under the environments/ prefix in R2 and
 * creates or updates the corresponding Asset + Environment records in the
 * database. Sets the first synced environment as default when none exists.
 *
 * Usage:
 *   STORAGE_PROVIDER=r2 node scripts/hdr-sync.js
 *
 * Expected R2 path structure:
 *   environments/{envId}/.../{file}.hdr
 */

import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { storageProvider } from "../src/lib/storageProvider.js";
import { resolveAssetForKey } from "../src/lib/assetService.js";
import { setDefaultEnvironment } from "../src/lib/environmentLifecycle.js";

const ENVIRONMENTS_PREFIX = "environments/";

if (storageProvider.name !== "r2") {
  console.error("hdr-sync requires STORAGE_PROVIDER=r2. Set the env var and retry.");
  process.exit(1);
}

async function run() {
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
    const parts = obj.key.split("/");
    // Required format: environments/{envId}/.../something.hdr
    if (parts.length < 3 || parts[0] !== "environments" || !parts[1]) {
      console.warn(`  Skipping unexpected path: ${obj.key}`);
      continue;
    }

    const envId = parts[1];
    console.log(`\nSyncing environment: ${envId}`);
    console.log(`  Key: ${obj.key}`);

    const asset = await resolveAssetForKey(obj.key, "HDR", prisma);
    console.log(`  Asset ${asset.id} → ${asset.status}`);

    if (asset.status !== "READY") {
      console.warn(`  Skipping ${envId}: asset is ${asset.status}`);
      continue;
    }

    const existingEnv = await prisma.environment.findUnique({ where: { id: envId } });
    const envName = envId.charAt(0).toUpperCase() + envId.slice(1);

    if (existingEnv) {
      await prisma.environment.update({
        where: { id: envId },
        data: { hdrAssetId: asset.id },
      });
      console.log(`  Updated environment "${envId}"`);
    } else {
      await prisma.environment.create({
        data: {
          id: envId,
          name: envName,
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
    await prisma.$transaction((tx) => setDefaultEnvironment(tx, firstReadyEnvId));
    console.log(`\nSet "${firstReadyEnvId}" as default environment`);
  } else if (hasDefault) {
    console.log(`\nDefault environment: "${hasDefault.id}" (unchanged)`);
  }

  console.log(`\nSync complete: ${synced} environment(s) processed`);
}

run()
  .catch((err) => {
    console.error("hdr-sync failed:", err.message ?? err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
