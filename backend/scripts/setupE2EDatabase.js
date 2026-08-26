#!/usr/bin/env node
/**
 * setupE2EDatabase.js
 *
 * Creates and seeds the Playwright E2E test database (`showroom_e2e`).
 * Always drops and recreates the database for a clean baseline.
 *
 * Called by: frontend/tests/playwright-setup.js (Playwright globalSetup).
 *
 * Requires: DATABASE_URL pointing to a local PostgreSQL instance.
 * Does not affect the development or production database.
 */
import "dotenv/config";
import pg from "pg";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hdrFixture } from "../test-support/fixtures.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, "..");

const ROOT_DATABASE_URL = process.env.DATABASE_URL;
if (!ROOT_DATABASE_URL) throw new Error("DATABASE_URL is required");

const rootUrl = new URL(ROOT_DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(rootUrl.hostname)) {
  throw new Error("E2E setup may only run against a local PostgreSQL instance");
}
const adminUrl = new URL(rootUrl);
adminUrl.pathname = "/postgres";

const E2E_DATABASE = "showroom_e2e";
const testUrl = new URL(ROOT_DATABASE_URL);
testUrl.pathname = `/${E2E_DATABASE}`;
const E2E_DATABASE_URL = testUrl.toString();

// Keep disposable browser-test bytes separate from backend/storage, which is
// also used by local development. Teardown may safely remove this directory.
const storageDirectory = process.env.TEST_LOCAL_STORAGE_DIRECTORY?.trim()
  ? path.resolve(process.env.TEST_LOCAL_STORAGE_DIRECTORY)
  : path.resolve(backendDir, ".e2e-storage");

const admin = new pg.Client({ connectionString: adminUrl.toString() });
await admin.connect();

try {
  await admin.query(
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1",
    [E2E_DATABASE],
  );
  await admin.query(`DROP DATABASE IF EXISTS "${E2E_DATABASE}"`);
  await admin.query(`CREATE DATABASE "${E2E_DATABASE}"`);
} finally {
  await admin.end();
}

await mkdir(path.join(storageDirectory, "models"), { recursive: true });
await mkdir(path.join(storageDirectory, "images"), { recursive: true });
await mkdir(path.join(storageDirectory, "hdr"), { recursive: true });
await mkdir(path.join(storageDirectory, "environments"), { recursive: true });
await writeFile(path.join(storageDirectory, "models", "product.glb"), glbFixture());
await writeFile(path.join(storageDirectory, "models", "table.glb"), glbFixture());
// This model deliberately has no seeded Product. It allows editor E2E tests
// to exercise the real "create Product from placement" recovery path without
// making the renderer fetch a non-existent fixture URL.
await writeFile(path.join(storageDirectory, "models", "e2e-product-source.glb"), glbFixture());
for (let index = 0; index < 101; index += 1) {
  await writeFile(path.join(storageDirectory, "models", `e2e-editor-paging-${String(index).padStart(3, "0")}.glb`), glbFixture());
}
await writeFile(path.join(storageDirectory, "images", "chair-gallery.png"), pngFixture());
await writeFile(path.join(storageDirectory, "hdr", "studio.hdr"), hdrFixture());
await writeFile(path.join(storageDirectory, "hdr", "garden.hdr"), hdrFixture());
await writeFile(path.join(storageDirectory, "environments", "studio.hdr"), hdrFixture());
await writeFile(path.join(storageDirectory, "environments", "garden.hdr"), hdrFixture());

const env = {
  ...process.env,
  DATABASE_URL: E2E_DATABASE_URL,
  NODE_ENV: "test",
  STORAGE_PROVIDER: "local",
  PUBLIC_STORAGE_BASE_URL: "http://cdn.example/storage",
};

await run("npx", ["prisma", "migrate", "deploy"], backendDir, env);
await run("node", ["test-support/seedTestDatabase.js"], backendDir, env);
// Seed the SYSTEM_ADMIN (testadmin) from ADMIN_USERNAME/ADMIN_PASSWORD_HASH so
// the session login flow works in e2e, matching the login helper credentials.
await run("node", ["prisma/seedSystemAdmin.js"], backendDir, env);

console.log(`E2E database '${E2E_DATABASE}' ready: ${E2E_DATABASE_URL}`);

function glbFixture() {
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [] }],
  }), "utf8");
  const paddedLength = Math.ceil(json.length / 4) * 4;
  const buffer = Buffer.alloc(12 + 8 + paddedLength, 0x20);
  buffer.write("glTF", 0, "ascii");
  buffer.writeUInt32LE(2, 4);
  buffer.writeUInt32LE(buffer.length, 8);
  buffer.writeUInt32LE(paddedLength, 12);
  buffer.writeUInt32LE(0x4e4f534a, 16);
  json.copy(buffer, 20);
  return buffer;
}

function pngFixture() {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
    "base64",
  );
}

function run(command, args, cwd, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      shell: process.platform === "win32",
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`)),
    );
  });
}
