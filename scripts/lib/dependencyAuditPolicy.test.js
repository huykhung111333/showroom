import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { validateDependencyAuditPolicy } from "./dependencyAuditPolicy.js";

const policy = JSON.parse(
  await readFile(new URL("../dependency-audit-policy.json", import.meta.url), "utf8"),
);

test("tracked dependency findings form a valid reachability inventory", () => {
  assert.deepEqual(validateDependencyAuditPolicy(policy), []);
  assert.deepEqual(
    [...new Set(policy.findings.map(({ workspace }) => workspace))].sort(),
    ["backend", "frontend", "workers/asset-proxy"],
  );
});

test("temporary exceptions require an owner, mitigation, and future expiry", () => {
  const invalid = structuredClone(policy);
  const exception = invalid.findings.find(
    ({ disposition }) => disposition === "temporary-exception",
  );
  assert.ok(exception, "fixture policy must exercise temporary exceptions");
  exception.owner = "";
  exception.mitigation = "";
  exception.expiresOn = "2020-01-01";

  const errors = validateDependencyAuditPolicy(invalid, {
    today: new Date("2026-07-25T00:00:00Z"),
  });
  assert.ok(errors.some((error) => error.includes("owner")));
  assert.ok(errors.some((error) => error.includes("mitigation")));
  assert.ok(errors.some((error) => error.includes("expired")));
});

test("production high and critical findings cannot be silently monitored", () => {
  const invalid = structuredClone(policy);
  const finding = invalid.findings.find(
    ({ auditScope, severity }) =>
      auditScope === "production" && ["high", "critical"].includes(severity),
  );
  assert.ok(finding, "fixture policy must contain a production high finding");
  finding.disposition = "monitor";

  assert.ok(
    validateDependencyAuditPolicy(invalid).some((error) =>
      error.includes("must be remediated or temporarily excepted"),
    ),
  );
});
