#!/usr/bin/env node

import { spawn } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import dotenv from "dotenv";
import { Client } from "pg";
import { INTERIM_COORDINATION_CHECKSUM } from "../src/lib/assetCleanupMigrationPreflight.js";
import { checkAssetCleanupMigrationState } from "./checkAssetCleanupMigrationState.js";

const backendDir = path.resolve(import.meta.dirname, "..");
dotenv.config({ path: path.join(backendDir, ".env") });
const rawSourcePrismaDir = path.join(backendDir, "prisma");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const sourceUrl = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1", "::1"].includes(sourceUrl.hostname)) {
  throw new Error("Migration verification refuses non-local DATABASE_URL");
}

const adminUrl = new URL(sourceUrl);
adminUrl.pathname = "/postgres";
const suffix = `${Date.now()}_${process.pid}`;
const cleanName = `showroom_verify_clean_${suffix}`;
const upgradeName = `showroom_verify_upgrade_${suffix}`;
const cleanupConflictName = `showroom_verify_cleanup_conflict_${suffix}`;
const appliedCoordinationName = `showroom_verify_applied_coordination_${suffix}`;
const cleanupFenceName = `showroom_verify_cleanup_fence_${suffix}`;
const interimCoordinationName = `showroom_verify_interim_coordination_${suffix}`;
const schemaTargetName = `showroom_verify_schema_target_${suffix}`;
const tempDir = await mkdtemp(path.join(tmpdir(), "showroom-migrations-"));
// Prisma stores the byte-level migration checksum. Git for Windows may check
// migration SQL out as CRLF while deployed Linux releases preserve the tracked
// LF bytes that the cleanup preflight recognizes. Verify a canonical copy so
// this cross-platform gate validates the same release artifact contract.
const sourcePrismaDir = await prepareCanonicalPrismaSource();

try {
  await createDatabase(cleanName);
  await createDatabase(upgradeName);
  await createDatabase(cleanupConflictName);
  await createDatabase(appliedCoordinationName);
  await createDatabase(cleanupFenceName);
  await createDatabase(interimCoordinationName);
  await createDatabase(schemaTargetName);

  console.log("[migrations] clean database");
  await deploy(cleanName, sourcePrismaDir);
  await checkAssetCleanupMigrationState(databaseUrl(cleanName));
  await deploy(cleanName, sourcePrismaDir);
  await verifyCurrentSchema(cleanName);
  await verifyBackendHealth(cleanName);

  console.log("[migrations] R3 baseline upgrade");
  const baselinePrismaDir = await prepareBaselinePrisma();
  await deploy(upgradeName, baselinePrismaDir);
  await insertBaselineMarkers(upgradeName);
  await deploy(upgradeName, sourcePrismaDir);
  await deploy(upgradeName, sourcePrismaDir);
  await verifyUpgradeMarkers(upgradeName);
  await verifyCurrentSchema(upgradeName);

  console.log("[migrations] cleanup preflight failure is schema-clean");
  const preCleanupPrismaDir = await preparePrismaThrough("20260804154000_add_asset_presign_leases");
  await deploy(cleanupConflictName, preCleanupPrismaDir);
  await insertCleanupOperation(cleanupConflictName);
  await assertDeployFails(cleanupConflictName, sourcePrismaDir);
  await verifyCleanupPreflightLeftSchemaUntouched(cleanupConflictName);
  await query(cleanupConflictName, 'DELETE FROM "AssetCleanupOperation"');
  await resolveRolledBack(cleanupConflictName, "20260804154500_preflight_asset_cleanup_coordination");
  await deploy(cleanupConflictName, sourcePrismaDir);
  await verifyCleanupBindingColumns(cleanupConflictName);

  console.log("[migrations] historical coordination checksum forward upgrade");
  const historicalCoordinationDir = await preparePrismaThrough(
    "20260804155000_harden_asset_cleanup_coordination",
    { exclude: new Set(["20260804154500_preflight_asset_cleanup_coordination"]) },
  );
  await deploy(appliedCoordinationName, historicalCoordinationDir);
  await checkAssetCleanupMigrationState(databaseUrl(appliedCoordinationName));
  await deploy(appliedCoordinationName, sourcePrismaDir);
  await verifyCleanupBindingColumns(appliedCoordinationName);

  console.log("[migrations] cleanup registration is fenced between coordination migrations");
  const preflightOnlyDir = await preparePrismaThrough("20260804154500_preflight_asset_cleanup_coordination");
  await deploy(cleanupFenceName, preCleanupPrismaDir);
  await verifyCoordinationFenceConcurrency(cleanupFenceName);
  await deploy(cleanupFenceName, preflightOnlyDir);
  await checkAssetCleanupMigrationState(databaseUrl(cleanupFenceName));
  await assertCleanupInsertFails(cleanupFenceName);
  await query(cleanupFenceName, 'ALTER TABLE "AssetCleanupOperation" DISABLE TRIGGER "AssetCleanupOperation_coordination_upgrade_fence"');
  await assertCleanupStateCheckFails(databaseUrl(cleanupFenceName), "PREFLIGHT_FENCE_MISSING");
  await query(cleanupFenceName, 'ALTER TABLE "AssetCleanupOperation" ENABLE TRIGGER "AssetCleanupOperation_coordination_upgrade_fence"');
  await checkAssetCleanupMigrationState(databaseUrl(cleanupFenceName));
  await query(cleanupFenceName, `
    DROP TRIGGER "AssetCleanupOperation_coordination_upgrade_fence" ON "AssetCleanupOperation";
    CREATE TRIGGER "AssetCleanupOperation_coordination_upgrade_fence"
    BEFORE INSERT ON "AssetCleanupOperation"
    FOR EACH ROW WHEN (false)
    EXECUTE FUNCTION "reject_asset_cleanup_during_coordination_upgrade"()
  `);
  await assertCleanupStateCheckFails(databaseUrl(cleanupFenceName), "PREFLIGHT_FENCE_MISSING");
  await query(cleanupFenceName, `
    DROP TRIGGER "AssetCleanupOperation_coordination_upgrade_fence" ON "AssetCleanupOperation";
    CREATE TRIGGER "AssetCleanupOperation_coordination_upgrade_fence"
    BEFORE INSERT ON "AssetCleanupOperation"
    FOR EACH ROW
    EXECUTE FUNCTION "reject_asset_cleanup_during_coordination_upgrade"()
  `);
  await checkAssetCleanupMigrationState(databaseUrl(cleanupFenceName));
  await deploy(cleanupFenceName, sourcePrismaDir);
  await verifyCleanupBindingColumns(cleanupFenceName);

  console.log("[migrations] interim coordination schema forward upgrade");
  await deploy(interimCoordinationName, historicalCoordinationDir);
  await simulateInterimCoordinationSchema(interimCoordinationName);
  await checkAssetCleanupMigrationState(databaseUrl(interimCoordinationName));
  await deploy(interimCoordinationName, sourcePrismaDir);
  await checkAssetCleanupMigrationState(databaseUrl(interimCoordinationName));
  await verifyCleanupBindingColumns(interimCoordinationName);

  console.log("[migrations] target-schema and structural drift preflight");
  await query(schemaTargetName, 'CREATE SCHEMA "tenant_cleanup"');
  await deploy(schemaTargetName, sourcePrismaDir, "tenant_cleanup");
  const schemaTargetUrl = databaseUrl(schemaTargetName, "tenant_cleanup");
  await checkAssetCleanupMigrationState(schemaTargetUrl);
  await query(schemaTargetName, `
    ALTER TABLE "tenant_cleanup"."AssetRuntimeIdentity"
    ALTER COLUMN "installationId" SET DEFAULT '11111111-1111-4111-8111-111111111111'
  `);
  await assertCleanupStateCheckFails(schemaTargetUrl, "RUNTIME_IDENTITY_SCHEMA_DRIFT");
  await query(schemaTargetName, `
    ALTER TABLE "tenant_cleanup"."AssetRuntimeIdentity"
    ALTER COLUMN "installationId" SET DEFAULT gen_random_uuid()::text;
    ALTER TABLE "tenant_cleanup"."AssetRuntimeIdentity"
      DROP CONSTRAINT "AssetRuntimeIdentity_singleton_check",
      ADD CONSTRAINT "AssetRuntimeIdentity_singleton_check" CHECK ("id" = 'primary' OR true)
  `);
  await assertCleanupStateCheckFails(schemaTargetUrl, "RUNTIME_IDENTITY_SCHEMA_DRIFT");
  await query(schemaTargetName, `
    ALTER TABLE "tenant_cleanup"."AssetRuntimeIdentity"
      DROP CONSTRAINT "AssetRuntimeIdentity_singleton_check",
      ADD CONSTRAINT "AssetRuntimeIdentity_singleton_check" CHECK ("id" = 'primary')
  `);
  await checkAssetCleanupMigrationState(schemaTargetUrl);
  await query(schemaTargetName, `
    ALTER TABLE "tenant_cleanup"."AssetCleanupOperation"
    ALTER COLUMN "candidateSetDigest" DROP NOT NULL
  `);
  await assertCleanupStateCheckFails(schemaTargetUrl, "BOUND_COORDINATION_SCHEMA_DRIFT");

  console.log("[migrations] verification passed");
} finally {
  await dropDatabase(cleanName).catch(reportCleanupFailure);
  await dropDatabase(upgradeName).catch(reportCleanupFailure);
  await dropDatabase(cleanupConflictName).catch(reportCleanupFailure);
  await dropDatabase(appliedCoordinationName).catch(reportCleanupFailure);
  await dropDatabase(cleanupFenceName).catch(reportCleanupFailure);
  await dropDatabase(interimCoordinationName).catch(reportCleanupFailure);
  await dropDatabase(schemaTargetName).catch(reportCleanupFailure);
  await rm(tempDir, { recursive: true, force: true });
}

async function preparePrismaThrough(lastMigration, { exclude = new Set() } = {}) {
  const target = path.join(tempDir, `prisma-through-${lastMigration}`);
  await mkdir(path.join(target, "migrations"), { recursive: true });
  await cp(path.join(sourcePrismaDir, "schema.prisma"), path.join(target, "schema.prisma"));
  await cp(path.join(sourcePrismaDir, "migrations", "migration_lock.toml"), path.join(target, "migrations", "migration_lock.toml"));
  const names = (await readdir(path.join(sourcePrismaDir, "migrations"), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name <= lastMigration && !exclude.has(entry.name))
    .map((entry) => entry.name)
    .sort();
  for (const name of names) {
    await cp(path.join(sourcePrismaDir, "migrations", name), path.join(target, "migrations", name), { recursive: true });
  }
  return target;
}

async function prepareCanonicalPrismaSource() {
  const target = path.join(tempDir, "prisma-current");
  await cp(rawSourcePrismaDir, target, { recursive: true });
  const migrationRoot = path.join(target, "migrations");
  const migrations = await readdir(migrationRoot, { withFileTypes: true });
  await Promise.all(migrations
    .filter((entry) => entry.isDirectory())
    .map(async (entry) => {
      const migrationPath = path.join(migrationRoot, entry.name, "migration.sql");
      const sql = await readFile(migrationPath, "utf8");
      await writeFile(migrationPath, sql.replace(/\r\n/g, "\n"), "utf8");
    }));
  return target;
}

async function verifyCleanupBindingColumns(databaseName) {
  const result = await query(databaseName, `
    SELECT
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupOperation' AND column_name = 'candidateSetDigest') AS candidate_digest,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupOperation' AND column_name = 'backendDeploymentEpoch') AS deployment_epoch,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupCandidate' AND column_name = 'cleanupUnitIdentity') AS cleanup_unit
  `);
  if (!result.rows[0].candidate_digest || !result.rows[0].deployment_epoch || !result.rows[0].cleanup_unit) {
    throw new Error("Historical coordination migration did not receive forward binding columns");
  }
}

async function simulateInterimCoordinationSchema(databaseName) {
  await query(databaseName, `
    ALTER TABLE "AssetCleanupOperation" ADD COLUMN "candidateSetDigest" TEXT NOT NULL;
    ALTER TABLE "AssetCleanupCandidate" ADD COLUMN "cleanupUnitIdentity" TEXT NOT NULL;
    ALTER TABLE "AssetCleanupBarrier"
      ADD COLUMN "backendRevision" TEXT,
      ADD COLUMN "attestedAt" TIMESTAMP(3);
    UPDATE "_prisma_migrations"
    SET checksum = '${INTERIM_COORDINATION_CHECKSUM}'
    WHERE migration_name = '20260804155000_harden_asset_cleanup_coordination';
  `);
}

async function insertCleanupOperation(databaseName) {
  await query(databaseName, cleanupOperationInsertSql());
}

async function verifyCoordinationFenceConcurrency(databaseName) {
  const locker = new Client({ connectionString: databaseUrl(databaseName) });
  const writer = new Client({ connectionString: databaseUrl(databaseName) });
  await Promise.all([locker.connect(), writer.connect()]);
  try {
    await locker.query("BEGIN");
    await locker.query("SELECT pg_advisory_xact_lock(7342026080400001)");
    await locker.query('LOCK TABLE "AssetCleanupOperation" IN SHARE ROW EXCLUSIVE MODE');
    const checked = await locker.query('SELECT COUNT(*) AS count FROM "AssetCleanupOperation"');
    if (Number(checked.rows[0].count) !== 0) throw new Error("Cleanup fence concurrency fixture was not empty");
    let settled = false;
    const attemptedInsert = writer.query(cleanupOperationInsertSql())
      .then(() => ({ ok: true }), (error) => ({ ok: false, error }))
      .finally(() => { settled = true; });
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (settled) throw new Error("Cleanup insert was not blocked by the migration table lock");
    await locker.query(`
      CREATE FUNCTION "test_cleanup_upgrade_fence"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'test cleanup registration fence'; END; $$;
      CREATE TRIGGER "test_cleanup_upgrade_fence" BEFORE INSERT ON "AssetCleanupOperation"
      FOR EACH ROW EXECUTE FUNCTION "test_cleanup_upgrade_fence"();
    `);
    await locker.query("COMMIT");
    const result = await attemptedInsert;
    if (result.ok || !String(result.error?.message).includes("test cleanup registration fence")) {
      throw new Error("Blocked cleanup insert did not encounter the committed migration fence");
    }
    await query(databaseName, `
      DROP TRIGGER "test_cleanup_upgrade_fence" ON "AssetCleanupOperation";
      DROP FUNCTION "test_cleanup_upgrade_fence"();
    `);
  } finally {
    await locker.query("ROLLBACK").catch(() => {});
    await Promise.all([locker.end(), writer.end()]);
  }
}

function cleanupOperationInsertSql() {
  return `
    INSERT INTO "AssetCleanupOperation" (
      "id", "manifestId", "manifestDigest", "inventoryDigest", "targetEnvironment",
      "executionMode", "maxCleanupUnits", "approverIdentity", "executorIdentity",
      "executableDigest", "updatedAt"
    ) VALUES (
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      'staging', 'CANARY', 1, 'approver', 'executor',
      'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      CURRENT_TIMESTAMP
    )
  `;
}

async function assertCleanupInsertFails(databaseName) {
  try {
    await insertCleanupOperation(databaseName);
  } catch (error) {
    if (String(error.message).includes("fenced during coordination upgrade")) return;
    throw error;
  }
  throw new Error("Cleanup registration was not fenced between coordination migrations");
}

async function assertDeployFails(databaseName, prismaDir) {
  try {
    await deploy(databaseName, prismaDir);
  } catch {
    return;
  }
  throw new Error("Cleanup coordination migration unexpectedly accepted pre-existing operations");
}

async function verifyCleanupPreflightLeftSchemaUntouched(databaseName) {
  const result = await query(databaseName, `
    SELECT
      to_regclass('"AssetCleanupCandidate"') IS NULL AS no_candidate_table,
      NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'AssetCleanupJournalEvent' AND column_name = 'eventId'
      ) AS no_event_id
  `);
  if (!result.rows[0].no_candidate_table || !result.rows[0].no_event_id) {
    throw new Error("Cleanup preflight failure left partial coordination schema changes");
  }
}

async function prepareBaselinePrisma() {
  const target = path.join(tempDir, "prisma");
  await mkdir(path.join(target, "migrations"), { recursive: true });
  await cp(path.join(sourcePrismaDir, "schema.prisma"), path.join(target, "schema.prisma"));
  await cp(path.join(sourcePrismaDir, "migrations", "migration_lock.toml"), path.join(target, "migrations", "migration_lock.toml"));
  const names = (await readFile(path.join(import.meta.dirname, "r3-baseline-migrations.txt"), "utf8"))
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
  for (const name of names) {
    await cp(
      path.join(sourcePrismaDir, "migrations", name),
      path.join(target, "migrations", name),
      { recursive: true },
    );
  }
  return target;
}

async function insertBaselineMarkers(databaseName) {
  await query(databaseName, `
    INSERT INTO "Product" ("id", "name", "modelUrl", "status", "updatedAt")
    VALUES ('r3-migration-marker', 'R3 migration marker', 'models/r3-marker.glb', 'DRAFT', CURRENT_TIMESTAMP);
    INSERT INTO "Environment" ("id", "name", "hdrUrl", "ambientIntensity", "directionalIntensity", "directionalPosition", "isDefault", "updatedAt")
    VALUES ('r3-migration-env', 'R3 migration environment', 'hdr/r3-marker.hdr', 1, 1, '[1,2,3]', false, CURRENT_TIMESTAMP);
  `);
}

async function verifyUpgradeMarkers(databaseName) {
  const result = await query(databaseName, `
    SELECT
      (SELECT COUNT(*) FROM "Product" WHERE "id" = 'r3-migration-marker') AS products,
      (SELECT COUNT(*) FROM "Environment" WHERE "id" = 'r3-migration-env') AS environments
  `);
  if (Number(result.rows[0].products) !== 1 || Number(result.rows[0].environments) !== 1) {
    throw new Error("Baseline marker data was not preserved");
  }
}

async function verifyCurrentSchema(databaseName) {
  const result = await query(databaseName, `
    SELECT
      to_regclass('"Asset"') IS NOT NULL AS asset,
      to_regclass('"AuditEvent"') IS NOT NULL AS audit,
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'Product' AND column_name = 'modelAssetId'
      ) AS product_asset
  `);
  if (!result.rows[0].asset || !result.rows[0].audit || !result.rows[0].product_asset) {
    throw new Error("Expected R3 schema objects are missing");
  }
}

async function verifyBackendHealth(databaseName) {
  const port = await freePort();
  const output = [];
  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: backendDir,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl(databaseName),
      PORT: String(port),
      ADMIN_API_KEY: "migration-verification-key",
      STORAGE_PROVIDER: "local",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const captureOutput = (chunk) => {
    output.push(String(chunk).slice(-4_000));
    if (output.length > 20) output.shift();
  };
  child.stdout?.on("data", captureOutput);
  child.stderr?.on("data", captureOutput);
  let lastHealth = null;
  try {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const response = await fetch(`http://localhost:${port}/api/health`).catch(() => null);
      if (response?.status === 200) return;
      if (response) {
        lastHealth = `${response.status} ${await response.text().catch(() => "<unreadable>")}`;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const diagnostics = [
      lastHealth ? `last health response: ${lastHealth}` : "no health response received",
      output.length ? `server output:\n${output.join("")}` : "server produced no output",
    ].join("\n");
    throw new Error(`Backend did not become healthy after clean migration\n${diagnostics}`);
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await new Promise((resolve) => child.once("exit", resolve));
    }
  }
}

async function deploy(databaseName, prismaDir, schema = null) {
  await command(process.execPath, [
    path.join(backendDir, "node_modules", "prisma", "build", "index.js"),
    "migrate",
    "deploy",
    "--schema",
    path.join(prismaDir, "schema.prisma"),
  ], {
    DATABASE_URL: databaseUrl(databaseName, schema),
  });
}

async function resolveRolledBack(databaseName, migrationName) {
  await command(process.execPath, [
    path.join(backendDir, "node_modules", "prisma", "build", "index.js"),
    "migrate",
    "resolve",
    "--rolled-back",
    migrationName,
    "--schema",
    path.join(sourcePrismaDir, "schema.prisma"),
  ], { DATABASE_URL: databaseUrl(databaseName) });
}

async function createDatabase(name) {
  await adminQuery(`CREATE DATABASE "${name}"`);
}

async function dropDatabase(name) {
  await adminQuery(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
}

async function adminQuery(sql) {
  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

async function query(databaseName, sql) {
  const client = new Client({ connectionString: databaseUrl(databaseName) });
  await client.connect();
  try {
    return await client.query(sql);
  } finally {
    await client.end();
  }
}

function databaseUrl(name, schema = null) {
  const url = new URL(sourceUrl);
  url.pathname = `/${name}`;
  if (schema) url.searchParams.set("schema", schema);
  return url.toString();
}

async function assertCleanupStateCheckFails(connectionString, expectedCode) {
  try {
    await checkAssetCleanupMigrationState(connectionString);
  } catch (error) {
    if (String(error?.message).includes(expectedCode)) return;
    throw error;
  }
  throw new Error(`Asset cleanup migration preflight unexpectedly accepted ${expectedCode}`);
}

function command(executable, args, extraEnv) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd: backendDir,
      env: { ...process.env, ...extraEnv },
      stdio: "ignore",
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${executable} ${args.join(" ")} exited with code ${code}`));
    });
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function reportCleanupFailure(error) {
  console.error(`[migrations] temporary database cleanup failed: ${error.message}`);
}
