import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);
const renderBlueprint = await readFile(
  new URL("../../render.yaml", import.meta.url),
  "utf8",
);

test("backend startup is schema-read-only and migrations remain an explicit command", () => {
  assert.equal(packageJson.scripts.start, "node src/server.js");
  assert.equal(packageJson.scripts["prisma:migrate:deploy"], "prisma migrate deploy");
  assert.equal(
    packageJson.scripts["asset-cleanup:migration-preflight"],
    "node scripts/checkAssetCleanupMigrationState.js",
  );
  assert.equal(packageJson.scripts["start:staging"], "npm run start");
});

test("Render API deployment gates migrations on the cleanup schema preflight", () => {
  const apiService = renderBlueprint.match(
    /  - type: web[\s\S]*?(?=\n  - type: worker|\ndatabases:)/,
  )?.[0];

  assert.ok(apiService, "showroom-api service must exist in render.yaml");
  assert.match(
    apiService,
    /^\s+preDeployCommand: npm run asset-cleanup:migration-preflight && npm run prisma:migrate:deploy$/m,
  );
  assert.match(apiService, /^\s+- key: ASSET_DATABASE_GENERATION\s+sync: false$/m);
  assert.match(apiService, /^\s+startCommand: npm run start$/m);
});
