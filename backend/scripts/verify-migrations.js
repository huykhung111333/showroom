#!/usr/bin/env node

import { spawn } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import dotenv from "dotenv";
import { Client } from "pg";

const backendDir = path.resolve(import.meta.dirname, "..");
dotenv.config({ path: path.join(backendDir, ".env") });
const sourcePrismaDir = path.join(backendDir, "prisma");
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
const tempDir = await mkdtemp(path.join(tmpdir(), "showroom-migrations-"));

try {
  await createDatabase(cleanName);
  await createDatabase(upgradeName);

  console.log("[migrations] clean database");
  await deploy(cleanName, sourcePrismaDir);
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

  console.log("[migrations] verification passed");
} finally {
  await dropDatabase(cleanName).catch(reportCleanupFailure);
  await dropDatabase(upgradeName).catch(reportCleanupFailure);
  await rm(tempDir, { recursive: true, force: true });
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
  let output = "";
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
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  try {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const response = await fetch(`http://localhost:${port}/api/health`).catch(() => null);
      if (response?.status === 200) return;
      if (child.exitCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const diagnostic = output.trim().slice(-4000);
    throw new Error(
      `Backend did not become healthy after clean migration${diagnostic ? `:\n${diagnostic}` : ""}`,
    );
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await new Promise((resolve) => child.once("exit", resolve));
    }
  }
}

async function deploy(databaseName, prismaDir) {
  await command(process.execPath, [
    path.join(backendDir, "node_modules", "prisma", "build", "index.js"),
    "migrate",
    "deploy",
    "--schema",
    path.join(prismaDir, "schema.prisma"),
  ], {
    DATABASE_URL: databaseUrl(databaseName),
  });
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

function databaseUrl(name) {
  const url = new URL(sourceUrl);
  url.pathname = `/${name}`;
  return url.toString();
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
