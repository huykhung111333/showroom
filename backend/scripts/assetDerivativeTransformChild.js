#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { transformGlbDerivativeFile } from "../src/lib/assetDerivativeRecipe.js";

const [inputPath, outputPath, tier, metricsPath] = process.argv.slice(2);
if (!inputPath || !outputPath || !tier || !metricsPath) process.exit(2);

sharp.cache({ memory: 64, files: 0, items: 32 });
sharp.concurrency(1);

try {
  const result = await transformGlbDerivativeFile(inputPath, outputPath, tier);
  await writeFile(metricsPath, JSON.stringify(result), { flag: "wx" });
} catch (error) {
  process.stderr.write(`${JSON.stringify({
    code: String(error?.code ?? "DERIVATIVE_TRANSFORM_FAILED").slice(0, 100),
    message: String(error?.message ?? "Derivative transform failed").slice(0, 300),
  })}\n`);
  process.exitCode = 1;
}
