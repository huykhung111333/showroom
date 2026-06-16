#!/usr/bin/env node
/**
 * verifyR2Pilot.js
 *
 * End-to-end verification script for R2 production readiness.
 * Runs 7 checks in sequence; exits 0 if all pass, 1 if any fail.
 *
 * Required env vars (set in backend/.env or environment):
 *   STORAGE_PROVIDER=r2
 *   R2_ACCOUNT_ID=<cloudflare-account-id>
 *   R2_BUCKET_NAME=<bucket-name>
 *   R2_ACCESS_KEY_ID=<r2-access-key>
 *   R2_SECRET_ACCESS_KEY=<r2-secret-key>
 *   R2_PUBLIC_BASE_URL=https://<worker>.workers.dev
 *
 * Usage:
 *   STORAGE_PROVIDER=r2 node scripts/verifyR2Pilot.js
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";

// ── Colors ────────────────────────────────────────────────────────────────────

const RESET = "\x1b[0m";
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const BOLD = "\x1b[1m";

function ok(label) { console.log(`  ${GREEN}✓${RESET}  ${label}`); }
function fail(label, detail) { console.log(`  ${RED}✗${RESET}  ${label}${detail ? `: ${detail}` : ""}`); }
function info(msg) { console.log(`     ${YELLOW}→${RESET} ${msg}`); }

// ── Checks ────────────────────────────────────────────────────────────────────

// Must be under an allowed Worker prefix (public/, products/, hdr/)
const TEST_KEY = `public/pilot-verify-connectivity-check.txt`;
const TEST_CONTENT = `R2 pilot verification — written by verifyR2Pilot.js`;

const results = [];

async function check(label, fn) {
  process.stdout.write(`  …  ${label}`);
  try {
    const detail = await fn();
    process.stdout.write("\r");
    ok(label);
    if (detail) info(detail);
    results.push({ label, passed: true });
    return true;
  } catch (err) {
    process.stdout.write("\r");
    fail(label, err.message);
    results.push({ label, passed: false, error: err.message });
    return false;
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function run() {
  console.log(`\n${BOLD}R2 Pilot Verification${RESET}\n`);

  // 1. Check required env vars
  await check("Required env vars present", () => {
    const required = [
      "R2_ACCOUNT_ID",
      "R2_BUCKET_NAME",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
      "R2_PUBLIC_BASE_URL",
    ];
    const missing = required.filter((k) => !process.env[k]?.trim());
    if (missing.length > 0) {
      throw new Error(`missing: ${missing.join(", ")}`);
    }
    if (process.env.STORAGE_PROVIDER !== "r2") {
      throw new Error('STORAGE_PROVIDER must be "r2" (currently: ' + (process.env.STORAGE_PROVIDER ?? "unset") + ")");
    }
    return `STORAGE_PROVIDER=r2, bucket=${process.env.R2_BUCKET_NAME}`;
  });

  // Load storageProvider only after env check
  let storageProvider;
  try {
    ({ storageProvider } = await import("../src/lib/storageProvider.js"));
  } catch (err) {
    fail("Load storage provider", err.message);
    process.exit(1);
  }

  // 2. Connectivity — ensureReady (HEAD __healthcheck__)
  const connected = await check("R2 connectivity (bucket reachable)", async () => {
    await storageProvider.ensureReady();
    return `bucket ${process.env.R2_BUCKET_NAME} is accessible`;
  });
  if (!connected) {
    console.log(`\n${RED}Cannot proceed: R2 bucket is unreachable.${RESET}\n`);
    process.exit(1);
  }

  // 3. Write — upload test object
  let writeOk = false;
  await check("Write test object to R2", async () => {
    const { PutObjectCommand, S3Client } = await import("@aws-sdk/client-s3");
    const cfg = {
      accountId: process.env.R2_ACCOUNT_ID,
      bucketName: process.env.R2_BUCKET_NAME,
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    };
    const client = new S3Client({
      region: "auto",
      endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });
    await client.send(new PutObjectCommand({
      Bucket: cfg.bucketName,
      Key: TEST_KEY,
      Body: TEST_CONTENT,
      ContentType: "text/plain",
    }));
    writeOk = true;
    return `written ${TEST_KEY}`;
  });

  // 4. Read via Worker (public GET)
  const publicBaseUrl = (process.env.R2_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
  const publicUrl = `${publicBaseUrl}/${TEST_KEY}`;
  await check(`Read via Worker (GET ${publicUrl})`, async () => {
    const response = await fetch(publicUrl, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
    const body = await response.text();
    if (!body.includes("pilot verification")) throw new Error("Unexpected response body");
    return `HTTP 200 — content verified`;
  });

  // 5. CORS headers on GET
  await check("CORS header present on GET (Access-Control-Allow-Origin)", async () => {
    const response = await fetch(publicUrl, {
      headers: { Origin: "http://localhost:5173" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const acao = response.headers.get("access-control-allow-origin");
    if (!acao) throw new Error("Access-Control-Allow-Origin header missing — configure CORS on the Worker or R2 bucket");
    return `Access-Control-Allow-Origin: ${acao}`;
  });

  // 6. CORS preflight (OPTIONS)
  await check("CORS preflight (OPTIONS) allowed", async () => {
    const response = await fetch(publicUrl, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "content-type",
      },
      signal: AbortSignal.timeout(10_000),
    });
    // Some Workers return 200 for OPTIONS; 204 and 405 are also common
    if (response.status >= 500) throw new Error(`HTTP ${response.status} — server error on OPTIONS`);
    const acao = response.headers.get("access-control-allow-origin");
    if (!acao && response.status === 405) {
      throw new Error("OPTIONS not handled — add CORS preflight handling to the Worker");
    }
    return `HTTP ${response.status}${acao ? `, ACAO: ${acao}` : ""}`;
  });

  // 7. Cleanup — delete test object via S3Client directly
  // (storageProvider may be read-only when R2_PUBLIC_READ_ONLY=true)
  await check("Delete test object (cleanup)", async () => {
    if (!writeOk) throw new Error("write failed earlier — nothing to clean up");
    const { DeleteObjectCommand, S3Client } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      region: "auto",
      endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      },
    });
    await client.send(new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: TEST_KEY }));
    return `deleted ${TEST_KEY}`;
  });

  // ── Summary ───────────────────────────────────────────────────────────────

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log(`\n${"─".repeat(50)}`);
  if (failed === 0) {
    console.log(`${GREEN}${BOLD}All ${passed} checks passed.${RESET} R2 pilot is ready for production.`);
    console.log(`\nNext step: set STORAGE_PROVIDER=r2 in your production environment.`);
    console.log(`See docs/R2_PRODUCTION_SETUP.md for the full checklist.\n`);
  } else {
    console.log(`${RED}${BOLD}${failed} check(s) failed${RESET} (${passed} passed).`);
    console.log(`\nFailed checks:`);
    for (const r of results.filter((r) => !r.passed)) {
      console.log(`  ${RED}✗${RESET}  ${r.label}: ${r.error}`);
    }
    console.log(`\nSee docs/R2_PRODUCTION_SETUP.md for setup instructions.\n`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((err) => { console.error(err); process.exit(1); });
}
