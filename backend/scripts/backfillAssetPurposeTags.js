import "dotenv/config";
import { pathToFileURL } from "node:url";

import prisma from "../src/lib/prisma.js";
import {
  applyAssetPurposeTagBackfill,
  computeAssetPurposeTagBackfill,
  summarizeAssetPurposeTagBackfill,
} from "../src/lib/assetPurposeTagBackfill.js";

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
  const { pairs, skippedMissingAssetIds } = await computeAssetPurposeTagBackfill(client);
  const byTag = summarizeAssetPurposeTagBackfill(pairs);
  const applied = options.apply ? await applyAssetPurposeTagBackfill(client, pairs) : null;

  const output = {
    environment: options.environment,
    mode: options.apply ? "apply" : "preview",
    candidateTagCount: pairs.length,
    byTag,
    ...(applied ? { createdRows: applied.created } : {}),
    ...(skippedMissingAssetIds.length
      ? { skippedStaleAssetIds: skippedMissingAssetIds, warning: "Some configSnapshot references point at assets that no longer exist; skipped." }
      : {}),
    note: "CAPTURE is not backfillable from existing data; only newly-tagged uploads will carry it.",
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
