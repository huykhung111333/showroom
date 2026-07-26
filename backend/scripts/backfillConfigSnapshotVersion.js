#!/usr/bin/env node
/**
 * backfillConfigSnapshotVersion.js — X1 (DATA-002) old-data migration.
 *
 * Stamps `schemaVersion` onto ProductDraft/ProductPublishedConfig/
 * ShowroomDraft/ShowroomPublishedConfig rows written before
 * src/lib/configSnapshotVersioning.js existed. One bounded batch (500 rows)
 * per table per run — re-run until every table reports 0 scanned.
 *
 * Usage:
 *   node scripts/backfillConfigSnapshotVersion.js --environment local
 *   node scripts/backfillConfigSnapshotVersion.js --environment local --apply
 *   node scripts/backfillConfigSnapshotVersion.js --environment production --apply --allow-remote-apply --allow-production-write
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";

import prisma from "../src/lib/prisma.js";
import { runConfigSnapshotBackfill } from "../src/lib/configSnapshotBackfill.js";

const ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parseBackfillArgs(argv) {
  const environment = readArg(argv, "--environment");
  const apply = argv.includes("--apply");
  const allowRemoteApply = argv.includes("--allow-remote-apply");
  const allowProductionWrite = argv.includes("--allow-production-write");

  if (!ENVIRONMENTS.has(environment)) throw new Error("Pass --environment local|staging|production explicitly");
  if (apply && environment !== "local" && !allowRemoteApply) {
    throw new Error("Remote apply requires --allow-remote-apply");
  }
  if (apply && environment === "production" && !allowProductionWrite) {
    throw new Error("Production apply requires --allow-production-write");
  }
  return { environment, apply, allowRemoteApply, allowProductionWrite };
}

export async function main(argv = process.argv.slice(2), client = prisma) {
  const options = parseBackfillArgs(argv);
  const results = await runConfigSnapshotBackfill({ client, dryRun: !options.apply });

  const output = {
    environment: options.environment,
    mode: options.apply ? "apply" : "preview",
    tables: results,
    totalScanned: Object.values(results).reduce((sum, r) => sum + r.scanned, 0),
    totalMigrated: Object.values(results).reduce((sum, r) => sum + r.migrated, 0),
  };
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
      console.error(error instanceof Error ? error.message : "Backfill failed");
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
