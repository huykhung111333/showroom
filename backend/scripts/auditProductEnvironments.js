import { readFile } from "node:fs/promises";
import prisma from "../src/lib/prisma.js";
import { parseProductEnvironmentMigrationArgs } from "../src/lib/productEnvironmentMigrationArgs.js";
import { getProductEnvironmentId, normalizeProductEnvironmentConfig } from "../src/lib/productEnvironmentService.js";

const options = parseProductEnvironmentMigrationArgs(process.argv.slice(2));
const mapping = options.mappingPath ? JSON.parse(await readFile(options.mappingPath, "utf8")) : {};
const environments = new Set((await prisma.environment.findMany({ select: { id: true } })).map((item) => item.id));
const products = await prisma.product.findMany({
  select: {
    id: true,
    environmentConfig: true,
    draft: { select: { id: true, configSnapshot: true } },
    publishedConfig: { select: { id: true, configSnapshot: true } },
  },
  orderBy: { id: "asc" },
});
const report = [];

for (const product of products) {
  await inspect("LIVE", product.id, product.environmentConfig, async (next) => {
    await prisma.product.update({ where: { id: product.id }, data: { environmentConfig: next } });
  });
  await inspect("DRAFT", product.id, product.draft?.configSnapshot?.environmentConfig, async (next) => {
    await prisma.productDraft.update({
      where: { id: product.draft.id },
      data: { configSnapshot: { ...product.draft.configSnapshot, environmentConfig: next } },
    });
  });
  await inspect("PUBLISHED", product.id, product.publishedConfig?.configSnapshot?.environmentConfig, async (next) => {
    if (!options.includePublished) return;
    await prisma.productPublishedConfig.update({
      where: { id: product.publishedConfig.id },
      data: { configSnapshot: { ...product.publishedConfig.configSnapshot, environmentConfig: next } },
    });
  });
}

process.stdout.write(`${JSON.stringify({ mode: options.apply ? "apply" : "report", items: report }, null, 2)}\n`);
await prisma.$disconnect();

async function inspect(source, productId, config, applyUpdate) {
  const legacyId = getProductEnvironmentId(config);
  if (!legacyId) return;
  const mappedId = mapping[legacyId] ?? legacyId;
  const mapped = environments.has(mappedId);
  const alreadyNormalized = config?.environmentId === mappedId && !config?.hdrPublicUrl && !config?.hdrUrl;
  const action = alreadyNormalized ? "NONE" : mapped ? "NORMALIZE" : "OPERATOR_REQUIRED";
  report.push({ productId, source, legacyId, mappedId: mapped ? mappedId : null, action });
  if (!options.apply || !mapped || alreadyNormalized || (source === "PUBLISHED" && !options.includePublished)) return;
  await applyUpdate(normalizeProductEnvironmentConfig({ ...config, environmentId: mappedId }));
}
