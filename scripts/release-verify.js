#!/usr/bin/env node

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, stat, unlink } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const require = createRequire(path.join(root, "backend", "package.json"));
const { Client } = require("pg");
let disposableDatabase;
let adminDatabaseUrl;
let localStorageFile;
await loadLocalDatabaseUrl();
configureNodeLocalStorage();
// Force local storage so the release gate is never affected by STORAGE_PROVIDER=r2 in backend/.env.
// dotenv/config does not override pre-set environment variables, so setting this here means all child
// processes (seed, migrate, tests) will inherit STORAGE_PROVIDER=local regardless of what .env contains.
process.env.STORAGE_PROVIDER = "local";
// Assign ephemeral free ports so the release gate works even when default ports 4100/4173 are in use.
// These are set in process.env so the Playwright webServer config picks them up via E2E_FRONTEND_PORT
// and E2E_BACKEND_PORT, and the frontend dev server uses VITE_API_BASE_URL with the backend port.
if (!process.env.E2E_BACKEND_PORT) {
  process.env.E2E_BACKEND_PORT = String(await findFreePort());
}
if (!process.env.E2E_FRONTEND_PORT) {
  process.env.E2E_FRONTEND_PORT = String(await findFreePort());
}
assertLocalDatabase();
const skipE2E = process.env.RELEASE_SKIP_E2E === "1";
const steps = [
  ["tracked-file safety", verifyTrackedFiles],
  ["git diff --check", () => run("git", ["diff", "--check"])],
  // Both audit commands read scripts/dependency-audit-policy.json so an
  // approved exception has one reviewed source of truth.
  ["dependency vulnerability audit", () => run("node", ["scripts/audit-gate.js", "backend", "frontend", "workers/asset-proxy"])],
  ["dependency audits", () => run("npm", ["run", "security:audit"])],
  ["Prisma schema", () => run("npm", ["exec", "--", "prisma", "validate"], "backend")],
  ["Prisma client", () => run("npm", ["run", "prisma:generate"], "backend")],
  ["migration readiness", () => run("node", ["scripts/verify-migrations.js"], "backend")],
  ["disposable local database", createDisposableDatabase],
  ["local database prepare", prepareLocalDatabase],
  ["backend tests", () => run("npm", ["test"], "backend")],
  ["Worker tests", () => run("npm", ["test"], "workers/asset-proxy")],
  ["staging Worker config dry-run", () => run("npm", ["run", "deploy:staging:dry-run"], "workers/asset-proxy")],
  ["staging write smoke safety", () => run("node", ["--test", "scripts/smoke-write.test.js"])],
  ["frontend unit tests", () => run("npm", ["run", "test:unit"], "frontend")],
  ["frontend component tests", () => run("npm", ["run", "test:component"], "frontend")],
  ["frontend i18n", () => run("npm", ["run", "check:i18n"], "frontend")],
  ["frontend lint", () => run("npm", ["run", "lint"], "frontend")],
  ["frontend build", () => run("npm", ["run", "build"], "frontend")],
  ["frontend bundle size", () => run("node", ["scripts/check-bundle-size.js", "frontend/dist/assets"])],
  ["frontend initial-route bundle budget", () => run("npm", ["run", "check:bundle"], "frontend")],
  ...(skipE2E ? [] : [["Playwright CI smoke", () => run("npm", ["run", "test:e2e:ci"], "frontend")]]),
];

let failed = false;
try {
  if (skipE2E) console.log("[release] Playwright CI smoke is delegated to isolated CI jobs");
  for (const [label, action] of steps) {
    process.stdout.write(`[release] ${label} ... `);
    try {
      await action();
      console.log("ok");
    } catch (error) {
      console.error("FAILED");
      console.error(error.message);
      failed = true;
      break;
    }
  }
} finally {
  await dropDisposableDatabase();
  if (localStorageFile) await unlink(localStorageFile).catch(() => {});
}

if (failed) process.exit(1);
console.log("[release] verification passed");

async function prepareLocalDatabase() {
  assertLocalDatabase();
  await run("npm", ["run", "prisma:migrate:deploy"], "backend");
  await run("npm", ["run", "seed"], "backend");
}

async function createDisposableDatabase() {
  assertLocalDatabase();
  const sourceUrl = new URL(process.env.DATABASE_URL);
  disposableDatabase = `showroom_release_verify_${Date.now()}_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = "/postgres";
  adminDatabaseUrl = adminUrl.toString();
  await databaseCommand(adminDatabaseUrl, `CREATE DATABASE "${disposableDatabase}"`);
  sourceUrl.pathname = `/${disposableDatabase}`;
  process.env.DATABASE_URL = sourceUrl.toString();
}

async function dropDisposableDatabase() {
  if (!disposableDatabase || !adminDatabaseUrl) return;
  process.stdout.write("[release] disposable database cleanup ... ");
  try {
    await databaseCommand(adminDatabaseUrl, `DROP DATABASE IF EXISTS "${disposableDatabase}" WITH (FORCE)`);
    console.log("ok");
  } catch (error) {
    console.error("FAILED");
    console.error(error.message);
    failed = true;
  }
}

async function databaseCommand(connectionString, sql) {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

async function verifyTrackedFiles() {
  const output = await capture("git", ["ls-files"]);
  const status = await capture("git", ["status", "--porcelain=v1", "--untracked-files=all"]);
  const changedFiles = status.split(/\r?\n/).filter(Boolean).map((line) => line.slice(3));
  const files = [...new Set([...output.split(/\r?\n/).filter(Boolean), ...changedFiles])];
  const unsafeNames = files.filter((file) =>
    /(^|\/)(\.env($|\.)|credentials?($|\.)|secrets?($|\.)|.*\.(pem|key|p12|pfx))$/i.test(file) &&
    !/\.env\.example$/i.test(file),
  );
  if (unsafeNames.length) {
    throw new Error(`Tracked credential-like files: ${unsafeNames.join(", ")}`);
  }

  const patterns = [
    /AKIA[0-9A-Z]{16}/,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  ];
  for (const file of files) {
    if (!/\.(?:c?js|mjs|jsonc?|md|prisma|sql|toml|ya?ml|sh|txt|example)$/i.test(file)) continue;
    const fileStat = await stat(path.join(root, file)).catch(() => null);
    if (!fileStat?.isFile() || fileStat.size > 1_000_000) continue;
    const content = await readFile(path.join(root, file), "utf8").catch(() => null);
    if (content && patterns.some((pattern) => pattern.test(content))) {
      throw new Error(`High-confidence secret pattern found in tracked file: ${file}`);
    }
    const databaseUrls = content?.match(/postgresql:\/\/[^<\s"']+:[^<\s"']+@[^<\s"']+/g) ?? [];
    if (databaseUrls.some((value) => !/localhost|127\.0\.0\.1|example/i.test(value))) {
      throw new Error(`Non-local credential-bearing database URL found in tracked file: ${file}`);
    }
  }
}

function assertLocalDatabase() {
  const value = process.env.DATABASE_URL;
  if (!value) throw new Error("DATABASE_URL is required for release verification");
  const url = new URL(value);
  if (!["localhost", "127.0.0.1", "::1"].includes(url.hostname)) {
    throw new Error("Release verification refuses non-local DATABASE_URL");
  }
}

async function loadLocalDatabaseUrl() {
  if (process.env.DATABASE_URL) return;
  const content = await readFile(path.join(root, "backend", ".env"), "utf8").catch(() => "");
  const match = content.match(/^\s*DATABASE_URL\s*=\s*["']?([^"'\r\n]+)["']?\s*$/m);
  if (match) process.env.DATABASE_URL = match[1];
}

function run(command, args, cwd = ".") {
  return new Promise((resolve, reject) => {
    const npmCliPath = resolveNpmCliPath(command);
    const executable = npmCliPath ? process.execPath : command;
    const commandArgs = npmCliPath ? [npmCliPath, ...args] : args;
    const child = spawn(executable, commandArgs, {
      cwd: path.join(root, cwd),
      env: process.env,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} exited with code ${code}`));
    });
  });
}

function resolveNpmCliPath(command) {
  if (command !== "npm") return null;
  if (process.env.npm_execpath) return process.env.npm_execpath;
  const bundledNpmCli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  return existsSync(bundledNpmCli) ? bundledNpmCli : null;
}

function capture(command, args) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    const executable = process.platform === "win32" ? `${command}.exe` : command;
    const child = spawn(executable, args, {
      cwd: root,
      stdio: ["ignore", "pipe", "inherit"],
    });
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} ${args.join(" ")} exited with code ${code}`));
    });
  });
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function configureNodeLocalStorage() {
  const major = Number(process.versions.node.split(".")[0]);
  if (!Number.isInteger(major) || major < 25 || /--localstorage-file(?:=|\s)/.test(process.env.NODE_OPTIONS ?? "")) {
    return;
  }
  localStorageFile = path.join(tmpdir(), `showroom-release-localstorage-${process.pid}-${Date.now()}.sqlite`);
  process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, `--localstorage-file=${localStorageFile}`]
    .filter(Boolean)
    .join(" ");
}
