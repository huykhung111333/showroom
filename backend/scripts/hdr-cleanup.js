#!/usr/bin/env node
/**
 * hdr-cleanup (DRY-RUN): Reports which database records would be deleted when
 * removing the demo "dawn" and "dusk" environments.
 *
 * Nothing is deleted. To proceed with deletion, obtain the explicit approval:
 *   APPROVE PRODUCTION DAWN DUSK DELETE
 */

import "dotenv/config";
import prisma from "../src/lib/prisma.js";

const DEMO_ENV_IDS = ["dawn", "dusk"];

async function run() {
  console.log("=== HDR Cleanup Dry-Run Report ===\n");
  console.log("Scanning for demo environments:", DEMO_ENV_IDS.join(", "));

  const environments = await prisma.environment.findMany({
    where: { id: { in: DEMO_ENV_IDS } },
    include: { hdrAsset: true },
  });

  if (environments.length === 0) {
    console.log("\nNo demo environments found. Nothing to delete.");
    return;
  }

  for (const env of environments) {
    const defaultTag = env.isDefault ? " [IS DEFAULT]" : "";
    console.log(`\nEnvironment: ${env.id}${defaultTag}`);
    console.log(`  Name:        ${env.name}`);
    console.log(`  isDefault:   ${env.isDefault}`);

    if (env.hdrAsset) {
      console.log(`  Asset id:    ${env.hdrAsset.id}`);
      console.log(`  Asset key:   ${env.hdrAsset.key}`);
      console.log(`  Asset status:${env.hdrAsset.status}`);
    } else {
      console.log(`  Asset:       (none)`);
    }

    if (env.isDefault) {
      console.log("  !! Cannot delete: this is the default environment.");
      console.log("  !! A new default must be set before this environment can be deleted.");
    }
  }

  const blockedCount = environments.filter((e) => e.isDefault).length;
  const deletableCount = environments.length - blockedCount;
  const assetCount = environments.filter((e) => e.hdrAsset).length;

  console.log("\n--- Summary ---");
  console.log(`Demo environments found:    ${environments.length}`);
  console.log(`Deletable (non-default):    ${deletableCount}`);
  console.log(`Blocked (is default):       ${blockedCount}`);
  console.log(`Asset records to delete:    ${assetCount}`);

  const r2Keys = environments.filter((e) => e.hdrAsset).map((e) => e.hdrAsset.key);
  if (r2Keys.length > 0) {
    console.log("\nR2 objects that would need separate deletion:");
    for (const key of r2Keys) {
      console.log(`  ${key}`);
    }
  }

  console.log("\n=== DRY-RUN ONLY — No data was modified ===");
  console.log("To proceed: APPROVE PRODUCTION DAWN DUSK DELETE");
}

run()
  .catch((err) => {
    console.error("hdr-cleanup failed:", err.message ?? err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
