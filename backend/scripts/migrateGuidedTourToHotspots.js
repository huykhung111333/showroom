import "dotenv/config";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import prisma from "../src/lib/prisma.js";
import {
  applyProductGuidedTourMigration,
  previewProductGuidedTourMigration,
} from "../src/lib/guidedTourMigration.js";

const ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parseMigrationArgs(argv) {
  const environment = readArg(argv, "--environment");
  const productId = readArg(argv, "--product");
  const apply = argv.includes("--apply");
  const confirmProductId = readArg(argv, "--confirm-product");
  const resolutionFile = readArg(argv, "--resolution-file");
  const allowRemoteApply = argv.includes("--allow-remote-apply");
  const allowProductionWrite = argv.includes("--allow-production-write");

  if (!ENVIRONMENTS.has(environment)) throw new Error("Pass --environment local|staging|production explicitly");
  if (!productId || productId.length > 200) throw new Error("Pass one bounded --product id");
  if (apply && confirmProductId !== productId) throw new Error("--confirm-product must exactly match --product");
  if (apply && environment !== "local" && !allowRemoteApply) throw new Error("Remote apply requires --allow-remote-apply");
  if (apply && environment === "production" && !allowProductionWrite) {
    throw new Error("Production apply requires --allow-production-write");
  }
  return { environment, productId, apply, confirmProductId, resolutionFile, allowRemoteApply, allowProductionWrite };
}

export async function main(argv = process.argv.slice(2), client = prisma) {
  const options = parseMigrationArgs(argv);
  const resolutions = options.resolutionFile ? await readResolutionFile(options.resolutionFile) : undefined;
  const result = options.apply
    ? await applyProductGuidedTourMigration(options.productId, {
        confirmProductId: options.confirmProductId,
        resolutions,
      }, client)
    : await previewProductGuidedTourMigration(options.productId, { resolutions }, client);

  const output = options.apply ? result : sanitizePreview(result);
  process.stdout.write(`${JSON.stringify({ environment: options.environment, mode: options.apply ? "apply" : "preview", ...output }, null, 2)}\n`);
  return output;
}

async function readResolutionFile(filePath) {
  const text = await readFile(filePath, "utf8");
  if (text.length > 100_000) throw new Error("Resolution file exceeds 100 KB");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Resolution file must contain valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Resolution file must contain a JSON object");
  }
  return parsed;
}

function sanitizePreview(result) {
  return {
    productId: result.productId,
    status: result.status,
    classification: result.classification,
    mapping: result.mapping ?? [],
    blockers: result.blockers ?? [],
    diagnostics: result.diagnostics ?? [],
    proposed: result.status === "ready"
      ? { hotspotNavigation: result.patch.hotspotNavigation, hotspotCount: result.patch.hotspots.length }
      : null,
  };
}

function readArg(argv, name) {
  const inline = argv.find((item) => item.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Migration failed");
    process.exitCode = 1;
  }).finally(() => prisma.$disconnect());
}
