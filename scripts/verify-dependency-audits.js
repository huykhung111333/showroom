#!/usr/bin/env node

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  evaluateDependencyAuditReports,
} from "./lib/dependencyAuditPolicy.js";

const root = path.resolve(import.meta.dirname, "..");
const workspaces = ["backend", "frontend", "workers/asset-proxy"];
const auditAttempts = 3;
const auditTimeoutMs = 90_000;
const policy = JSON.parse(
  await readFile(
    path.join(root, "scripts", "dependency-audit-policy.json"),
    "utf8",
  ),
);

// The npm advisory endpoint can throttle concurrent requests. Keep this gate
// deterministic by completing each report before asking for the next one.
const reports = [];
for (const workspace of workspaces) {
  const production = await runNpmAudit(workspace, ["audit", "--omit=dev", "--json"]);
  const full = await runNpmAudit(workspace, ["audit", "--json"]);
  reports.push({ workspace, production, full });
}
const result = evaluateDependencyAuditReports(reports, policy);

printFindings("production", result.production);
printFindings("development", result.development);

if (result.errors.length > 0) {
  for (const error of result.errors) {
    console.error(`[audit] ERROR ${error}`);
  }
  throw new Error(
    `Dependency audit policy rejected ${result.errors.length} finding(s)`,
  );
}

console.log(
  `[audit] accepted ${result.production.length} production and ${result.development.length} development finding(s)`,
);

async function runNpmAudit(workspace, args) {
  let lastError;
  for (let attempt = 1; attempt <= auditAttempts; attempt += 1) {
    try {
      return await runNpmAuditOnce(workspace, args);
    } catch (error) {
      lastError = error;
      if (attempt === auditAttempts) break;
      console.warn(
        `[audit] ${workspace} audit transport failed (attempt ${attempt}/${auditAttempts}); retrying`,
      );
      await new Promise((resolve) => setTimeout(resolve, attempt * 1_000));
    }
  }
  throw lastError;
}

function runNpmAuditOnce(workspace, args) {
  return new Promise((resolve, reject) => {
    const useNpmCli = process.env.npm_execpath;
    const executable = useNpmCli
      ? process.execPath
      : process.platform === "win32"
        ? "npm.cmd"
        : "npm";
    const commandArgs = useNpmCli ? [process.env.npm_execpath, ...args] : args;
    const child = spawn(executable, commandArgs, {
      cwd: path.join(root, workspace),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, auditTimeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      if (timedOut) {
        reject(new Error(`${workspace} npm audit timed out after ${auditTimeoutMs / 1_000}s`));
        return;
      }
      let report;
      try {
        report = JSON.parse(stdout);
      } catch {
        reject(
          new Error(
            `${workspace} npm audit returned invalid JSON (exit ${code}): ${stderr.trim()}`,
          ),
        );
        return;
      }
      if (report.error || !report.vulnerabilities || !report.metadata) {
        reject(
          new Error(
            `${workspace} npm audit failed: ${report.error?.summary ?? stderr.trim() ?? `exit ${code}`}`,
          ),
        );
        return;
      }
      resolve(report);
    });
  });
}

function printFindings(scope, findings) {
  for (const finding of findings) {
    const exception = finding.expiresOn
      ? ` owner=${finding.owner} expires=${finding.expiresOn}`
      : "";
    console.log(
      `[audit][${scope}] ${finding.workspace} ${finding.package} ${finding.severity} ${finding.disposition}${exception}`,
    );
  }
}
