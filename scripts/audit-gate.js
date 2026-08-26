#!/usr/bin/env node
// Dependency vulnerability release gate (SEC-003, SEC-004).
//
// Runs `npm audit --omit=dev` for each given workspace so only the
// production dependency graph is gated. A high/critical finding fails the
// gate unless it matches an approved, unexpired entry in the canonical
// `scripts/dependency-audit-policy.json` inventory. Dev/build-only findings
// (present with `npm audit` but not with `--omit=dev`) are reported
// separately and never fail the gate.

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "..");
const GATED_SEVERITIES = new Set(["high", "critical"]);

const workspaces = process.argv.slice(2);
if (workspaces.length === 0) {
  console.error("usage: node scripts/audit-gate.js <workspace> [<workspace> ...]");
  process.exit(1);
}

const exceptions = await loadExceptions();
let unapproved = [];

for (const workspace of workspaces) {
  const [runtime, full] = await Promise.all([
    npmAuditJson(workspace, { omitDev: true }),
    npmAuditJson(workspace, { omitDev: false }),
  ]);
  const runtimeFindings = gatedFindings(runtime);
  const fullFindings = gatedFindings(full);
  const runtimeNames = new Set(runtimeFindings.map((f) => f.name));
  const devOnlyFindings = fullFindings.filter((f) => !runtimeNames.has(f.name));

  console.log(`\n[audit-gate] ${workspace}`);
  if (devOnlyFindings.length) {
    console.log(`  dev/build-only (not gated): ${devOnlyFindings.map(describe).join(", ")}`);
  }
  if (!runtimeFindings.length) {
    console.log("  production dependencies: no high/critical advisory");
    continue;
  }
  for (const finding of runtimeFindings) {
    const exception = matchException(exceptions, workspace, finding.name);
    if (exception && exception.approved === true && !isExpired(exception.expiry)) {
      console.log(`  approved exception: ${describe(finding)} (expires ${exception.expiry}, owner ${exception.owner})`);
      continue;
    }
    if (exception && exception.approved !== true) {
      console.log(`  UNAPPROVED (exception drafted, pending sign-off): ${describe(finding)}`);
    } else if (exception) {
      console.log(`  UNAPPROVED (exception expired ${exception.expiry}): ${describe(finding)}`);
    } else {
      console.log(`  UNAPPROVED (no exception on file): ${describe(finding)}`);
    }
    unapproved.push({ workspace, ...finding });
  }
}

if (unapproved.length) {
  console.error(
    `\n[audit-gate] FAILED: ${unapproved.length} unapproved high/critical production advisory(ies). ` +
      `Fix the dependency or add a reviewed temporary exception to scripts/dependency-audit-policy.json.`,
  );
  process.exit(1);
}

console.log("\n[audit-gate] ok — no unapproved high/critical production advisory");

function gatedFindings(auditJson) {
  const vulnerabilities = auditJson?.vulnerabilities ?? {};
  return Object.entries(vulnerabilities)
    .filter(([, v]) => GATED_SEVERITIES.has(v.severity))
    .map(([name, v]) => ({
      name,
      severity: v.severity,
      via: (v.via ?? []).map((entry) => (typeof entry === "string" ? entry : entry.title ?? entry.name)).filter(Boolean),
    }));
}

function describe(finding) {
  return `${finding.name} (${finding.severity}${finding.via?.length ? `, via ${finding.via.join("; ")}` : ""})`;
}

function matchException(list, workspace, packageName) {
  return list.find((entry) => entry.workspace === workspace && entry.package === packageName);
}

function isExpired(expiry) {
  if (!expiry) return true;
  return new Date(expiry).getTime() < Date.now();
}

async function loadExceptions() {
  const content = await readFile(path.join(root, "scripts", "dependency-audit-policy.json"), "utf8");
  const policy = JSON.parse(content);
  if (!Array.isArray(policy.findings)) throw new Error("dependency-audit-policy.json must contain findings");
  return policy.findings
    .filter((finding) => finding.disposition === "temporary-exception")
    .map((finding) => ({ ...finding, approved: true, expiry: finding.expiresOn }));
}

function npmAuditJson(workspace, { omitDev }) {
  return new Promise((resolve, reject) => {
    const args = ["audit", "--json"];
    if (omitDev) args.push("--omit=dev");
    const useNpmCli = Boolean(process.env.npm_execpath);
    const executable = useNpmCli ? process.execPath : "npm";
    const commandArgs = useNpmCli ? [process.env.npm_execpath, ...args] : args;
    let stdout = "";
    const child = spawn(executable, commandArgs, {
      cwd: path.join(root, workspace),
      stdio: ["ignore", "pipe", "inherit"],
      shell: !useNpmCli && process.platform === "win32",
    });
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.once("error", reject);
    // npm audit exits non-zero when vulnerabilities are found even in --json
    // mode, so completion (not exit code) is what matters here.
    child.once("exit", () => {
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`Failed to parse "npm audit --json" output for ${workspace}: ${error.message}`));
      }
    });
  });
}
