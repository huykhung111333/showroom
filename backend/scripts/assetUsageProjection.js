#!/usr/bin/env node
/**
 * assetUsageProjection.js — X2 (DATA-001) AssetUsage projection tooling.
 *
 * Two subcommands:
 *   backfill    — idempotent; populate AssetUsage from current references.
 *   reconcile   — compare AssetUsage against a fresh live computation and
 *                 report drift (missing/stale rows); read-only unless
 *                 --repair is also passed.
 *
 * This does NOT change what blocks Asset deletion — assetService.js's
 * assertAssetCanBeDeleted stays the always-fresh live-scan authority
 * regardless of projection state (see src/lib/assetUsageProjection.js).
 *
 * Usage:
 *   node scripts/assetUsageProjection.js backfill --environment local
 *   node scripts/assetUsageProjection.js backfill --environment local --apply
 *   node scripts/assetUsageProjection.js reconcile --environment local
 *   node scripts/assetUsageProjection.js reconcile --environment local --repair
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";

import prisma from "../src/lib/prisma.js";
import { backfillAssetUsageProjection, reconcileAssetUsageProjection } from "../src/lib/assetUsageProjection.js";

const ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parseArgs(argv) {
  const [command] = argv;
  if (!["backfill", "reconcile"].includes(command)) {
    throw new Error("Pass a subcommand: backfill|reconcile");
  }
  const environment = readArg(argv, "--environment");
  if (!ENVIRONMENTS.has(environment)) throw new Error("Pass --environment local|staging|production explicitly");

  const mutate = argv.includes(command === "backfill" ? "--apply" : "--repair");
  const allowRemoteApply = argv.includes("--allow-remote-apply");
  const allowProductionWrite = argv.includes("--allow-production-write");
  if (mutate && environment !== "local" && !allowRemoteApply) {
    throw new Error("Remote mutation requires --allow-remote-apply");
  }
  if (mutate && environment === "production" && !allowProductionWrite) {
    throw new Error("Production mutation requires --allow-production-write");
  }
  return { command, environment, mutate };
}

export async function main(argv = process.argv.slice(2), client = prisma) {
  const options = parseArgs(argv);
  const output = { command: options.command, environment: options.environment };

  if (options.command === "backfill") {
    output.mode = options.mutate ? "apply" : "preview";
    output.result = await backfillAssetUsageProjection({ client, dryRun: !options.mutate });
  } else {
    output.mode = options.mutate ? "repair" : "report";
    const result = await reconcileAssetUsageProjection({ client, repair: options.mutate });
    output.result = {
      matched: result.matched,
      missingCount: result.missing.length,
      staleCount: result.stale.length,
      missing: result.missing.slice(0, 20),
      stale: result.stale.slice(0, 20),
      repaired: result.repaired,
    };
  }

  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  return output;
}

function readArg(argv, name) {
  const inline = argv.find((item) => item.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((error) => {
      console.error(error instanceof Error ? error.message : "assetUsageProjection failed");
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
