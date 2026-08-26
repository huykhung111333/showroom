#!/usr/bin/env node
import "dotenv/config";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { hdrFixture } from "../test-support/fixtures.js";
import pg from "pg";

const ROOT_DATABASE_URL = process.env.DATABASE_URL;
const requestedTestFiles = process.argv.slice(2);
if (!ROOT_DATABASE_URL) throw new Error("DATABASE_URL is required");

const rootUrl = new URL(ROOT_DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(rootUrl.hostname)) {
  throw new Error("Backend tests may only create a temporary database on localhost");
}

const testDatabase = `showroom_test_${process.pid}`;
const testUrl = new URL(ROOT_DATABASE_URL);
testUrl.pathname = `/${testDatabase}`;
// Keep the mutable local provider fixture outside backend/storage. Browser
// tests and a developer server may clean that shared directory at the same
// time; a per-run fixture prevents one suite from deleting another suite's
// READY assets and makes parallel `npm test` invocations safe.
const storageDirectory = await mkdtemp(path.join(tmpdir(), "showroom-backend-test-storage-"));
const environment = {
  ...process.env,
  DATABASE_URL: testUrl.toString(),
  NODE_ENV: "test",
  // Integration tests exercise the released default (V1) path. V2-specific
  // behavior is covered in focused tests and must opt in explicitly so a
  // developer's local feature flag cannot make the suite require pg-boss.
  PREVIEW_V2_ENABLED: process.env.PREVIEW_V2_ENABLED_FOR_TESTS ?? "false",
  STORAGE_PROVIDER: "local",
  TEST_LOCAL_STORAGE_DIRECTORY: storageDirectory,
  PUBLIC_STORAGE_BASE_URL: "http://cdn.example/storage",
};

const admin = new pg.Client({ connectionString: ROOT_DATABASE_URL });

try {
  await admin.connect();
  await admin.query(`CREATE DATABASE "${testDatabase}"`);
  await createFixtures(storageDirectory);
  await run("npx", ["prisma", "migrate", "deploy"], environment);
  await run("npx", ["prisma", "generate"], environment);
  await run("node", ["test-support/seedTestDatabase.js"], environment);
  await run("node", ["--test", "--test-concurrency=1", ...requestedTestFiles], environment);
} finally {
  await rm(storageDirectory, { recursive: true, force: true });
  if (admin._connected) {
    await admin.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1",
      [testDatabase],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${testDatabase}"`);
    await admin.end();
  }
}

async function createFixtures(directory) {
  await mkdir(path.join(directory, "models"), { recursive: true });
  await mkdir(path.join(directory, "hdr"), { recursive: true });
  await mkdir(path.join(directory, "environments"), { recursive: true });
  await writeFile(path.join(directory, "models", "product.glb"), glbFixture());
  await writeFile(path.join(directory, "models", "table.glb"), glbFixture());
  await writeFile(path.join(directory, "hdr", "studio.hdr"), hdrFixture());
  await writeFile(path.join(directory, "hdr", "garden.hdr"), hdrFixture());
  await writeFile(path.join(directory, "environments", "studio.hdr"), hdrFixture());
  await writeFile(path.join(directory, "environments", "garden.hdr"), hdrFixture());
}

function glbFixture() {
  const buffer = Buffer.alloc(12);
  buffer.write("glTF", 0, "ascii");
  buffer.writeUInt32LE(2, 4);
  buffer.writeUInt32LE(buffer.length, 8);
  return buffer;
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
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
