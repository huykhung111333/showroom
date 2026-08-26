#!/usr/bin/env node
/**
 * teardownE2EDatabase.js
 *
 * Drops the Playwright E2E test database (`showroom_e2e`).
 * Called by: frontend/tests/playwright-teardown.js (Playwright globalTeardown).
 */
import "dotenv/config";
import pg from "pg";
import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Match setupE2EDatabase.js: never clean the development storage directory.
const storageDirectory = process.env.TEST_LOCAL_STORAGE_DIRECTORY?.trim()
  ? path.resolve(process.env.TEST_LOCAL_STORAGE_DIRECTORY)
  : path.resolve(__dirname, "../.e2e-storage");

const ROOT_DATABASE_URL = process.env.DATABASE_URL;
if (!ROOT_DATABASE_URL) throw new Error("DATABASE_URL is required");

const E2E_DATABASE = "showroom_e2e";

const admin = new pg.Client({ connectionString: ROOT_DATABASE_URL });
await admin.connect();
try {
  await admin.query(
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1",
    [E2E_DATABASE],
  );
  await admin.query(`DROP DATABASE IF EXISTS "${E2E_DATABASE}"`);
  console.log(`E2E database '${E2E_DATABASE}' dropped`);
} finally {
  await admin.end();
}

await rm(path.join(storageDirectory, "models"), { recursive: true, force: true });
await rm(path.join(storageDirectory, "hdr"), { recursive: true, force: true });
await rm(path.join(storageDirectory, "environments"), { recursive: true, force: true });
